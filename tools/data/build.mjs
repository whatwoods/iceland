import { mountainTiles, mountainWeight, mountainResidual } from './mountain-detail.mjs';
import { corridorDistances, compactResidual } from './compact-corridor.mjs';
import { riverFlow } from './river-flow.mjs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile, rename, rm, stat } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import { clean, coastline } from './island.mjs';
import { Roads } from '../../src/world/roads.js';
import { itinerary } from '../../src/world/itineraries.js';
import { packSurface } from './pack-surface.mjs';
import { blocks } from './places.mjs';
import { sites } from './sites.mjs';
import { sources, root, raw } from './download.mjs';
import { joinRoads } from './join-roads.mjs';
import { cachedOSM } from './cache-osm.mjs';
import { mosaic, masks, west, south, east, north, width, height } from './raster.mjs';
import { png } from './png.mjs';
import { decodeLine } from '../../src/world/line-codec.js';
import { project, unproject } from '../../src/world/projection.js';
import { bilinear, residual, tilesPerSide } from '../../src/world/grid.js';
import { onFjordCoast } from '../../src/world/shore-ground.js';

if (!process.argv.includes('--cached')) await sources();
const { graph: segments, areas, buildings, fords } = await cachedOSM();
const graph = joinRoads(decodeLine(segments.nodes), segments.edges, segments.attrs);
const { land, overlay } = masks(areas),
  { dist, outline } = coastline(areas, land);
const rivers = riverFlow(areas, [west, south, east, north], overlay);
areas.length = 0;
const dest = path.join(root, 'public/data'),
  staging = await mkdtemp(path.join(raw, 'out-'));
const manifest = { bounds: [west, south, east, north], outline, core: [], detail: [], lengths: {} };
const dem = await mosaic('dem', 1, 0),
  cover = await mosaic('cover', 3, 3);
const cw = width / 2,
  ch = height / 2,
  bw = cw / 4,
  bh = ch / 4,
  coarse = new Float32Array(cw * ch),
  base = new Uint16Array(bw * bh);
const source = new Uint8Array(width * height);
const classes = { 10: 6, 20: 5, 30: 6, 40: 7, 50: 8, 60: 3, 70: 9, 80: 1, 90: 6, 95: 6, 100: 5 };
for (let y = 0; y < height; y++)
  for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (!land[i]) continue;
    const ll = unproject(west + x * 100, south + y * 100);
    source[i] = overlay[i] || classes[cover(...ll)] || 3;
    if (!(x % 2 || y % 2)) {
      const h = dem(...ll);
      coarse[(y / 2) * cw + x / 2] = h;
      if (!(x % 8 || y % 8)) base[(y / 8) * bw + x / 8] = Math.round((h + 100) * 2);
    }
  }
const surface = clean(source);
function baseHeight(i, j) {
  const v = base[Math.min(bh - 1, j) * bw + Math.min(bw - 1, i)];
  return v ? v / 2 - 100 : 0;
}
const levels = Array.from({ length: 255 }, (_, i) => residual(i + 1));
function code(delta, step) {
  let a = 0,
    b = 254;
  const value = delta / step;
  while (a < b) {
    const m = (a + b) >> 1;
    if (levels[m] < value) a = m + 1;
    else b = m;
  }
  if (a && value - levels[a - 1] < levels[a] - value) a--;
  return a + 1;
}
async function core(name, w, h, read, channels = 1) {
  const pageW = name === 'surface' ? 768 : 512,
    pageH = name === 'surface' ? 512 : 384;
  for (let y = 0; y < h; y += pageH)
    for (let x = 0; x < w; x += pageW) {
      const sw = Math.min(pageW, w - x),
        sh = Math.min(pageH, h - y),
        data = Buffer.alloc(sw * sh * channels);
      for (let j = 0; j < sh; j++)
        for (let i = 0; i < sw; i++) read(x + i, y + j, data, (j * sw + i) * channels);
      if (!data.some(Boolean)) continue;
      const packed = name === 'surface' ? packSurface(data) : null;
      const iw = packed ? 256 : sw,
        ih = packed ? packed.length / iw : sh;
      const { bytes, pixelsCRC } = png(
        packed || data,
        iw,
        ih,
        packed ? 'raw' : channels === 3 ? 'rgb' : 'gray',
      );
      const id = manifest.core.length;
      await writeFile(path.join(staging, name + '-' + id + '.png'), bytes);
      manifest.core.push([name, x, y, iw, ih, pixelsCRC, ...(packed ? [sw, sh] : [])]);
    }
}
await core(
  'base',
  bw,
  bh,
  (x, y, b, k) => {
    const v = base[y * bw + x];
    b[k] = v >> 8;
    b[k + 1] = v & 255;
  },
  3,
);
await core('height', cw, ch, (x, y, b, k) => {
  const predicted = bilinear(baseHeight, x / 4, y / 4);
  const c = land[y * 2 * width + x * 2] ? code(coarse[y * cw + x] - predicted, 2) : 0;
  b[k] = c;
  coarse[y * cw + x] = c ? predicted + 2 * residual(c) : 0;
});
await core('surface', cw, height, (x, y, b, k) => {
  const i = y * width + x * 2;
  b[k] = surface[i] * 16 + surface[i + 1];
});
await core('coast', cw, ch, (x, y, b, k) => {
  b[k] = dist[y * cw + x] - 1;
});
const sampleCoarse = (i, j) => coarse[j * cw + i];
const coarseStep = 200;
const cells = 128,
  detailStep = 30,
  span = cells * detailStep,
  masksByTile = new Map();
function corridor(a, b) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    len = dx * dx + dy * dy;
  const radius = 1000 + detailStep;
  const lo = a.map((v, k) => Math.floor((Math.min(v, b[k]) - radius) / detailStep));
  const hi = a.map((v, k) => Math.ceil((Math.max(v, b[k]) + radius) / detailStep));
  for (let j = lo[1]; j <= hi[1]; j++)
    for (let i = lo[0]; i <= hi[0]; i++) {
      const u = i * detailStep - a[0],
        v = j * detailStep - a[1],
        t = len ? Math.max(0, Math.min(1, (u * dx + v * dy) / len)) : 0;
      if ((u - t * dx) ** 2 + (v - t * dy) ** 2 > radius * radius) continue;
      const tx = Math.floor(i / cells),
        ty = Math.floor(j / cells),
        key = tx + ',' + ty;
      let mask = masksByTile.get(key);
      if (!mask) {
        mask = new Uint8Array(cells * cells);
        masksByTile.set(key, mask);
      }
      mask[(j - ty * cells) * cells + i - tx * cells] = 1;
    }
}

const nodes = decodeLine(graph.nodes),
  refs = new Set(
    '1 35 36 365 41 43 54 574 92 939 862 85 F35 F26 F208 26 208 F224 427 425 443 218 215 221 998 242 862 844 572 578 870 848 518 550 52'.split(
      ' ',
    ),
  );
const roadIndex = new Roads();
for (const step of roadIndex.build(graph)) {
}
const tourEdges = new Set(),
  tours = {};
for (const name of ['airport-vik', 'golden-circle', 'f35']) {
  const tour = itinerary(roadIndex, name);
  tours[name] = tour.length / 1000;
  for (const part of tour.parts) tourEdges.add(part.s.edge.id);
}
manifest.tours = tours;
const centers = sites.map(([, lat, lon, r]) => [...project(lat, lon), r + 1500]);
for (const [id, [a, b, k, line]] of graph.edges.entries()) {
  const ref = graph.attrs[k][0],
    named = ref.split(/[; ]+/).some((v) => refs.has(v));
  const points = [nodes[a], ...decodeLine(line, ...nodes[a]), nodes[b]];
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1],
      q = points[i];
    if (
      !named &&
      !tourEdges.has(id) &&
      !centers.some(([x, y, r]) => Math.abs(x - p[0]) < r && Math.abs(y - p[1]) < r)
    )
      continue;
    corridor(p, q);
    const key = named ? ref : tourEdges.has(id) ? 'connections' : 'access';
    manifest.lengths[key] = (manifest.lengths[key] || 0) + Math.hypot(p[0] - q[0], p[1] - q[1]) / 1000;
  }
}
let atlas,
  slot = 0,
  atlasId = 0;
const atlasPixels = cells * tilesPerSide;
const tileKeys = [...masksByTile.keys()].sort((a, b) => {
  const [x, y] = a.split(',').map(Number),
    [u, v] = b.split(',').map(Number);
  return (
    (Math.floor(y / tilesPerSide) - Math.floor(v / tilesPerSide)) * 100000 +
    (Math.floor(x / tilesPerSide) - Math.floor(u / tilesPerSide)) * 1000 +
    (y - v) * tilesPerSide +
    x -
    u
  );
});
const slopesByTile = mountainTiles(span);
for (const key of slopesByTile.keys()) {
  if (!masksByTile.has(key)) tileKeys.push(key);
}
const detailDistances = corridorDistances(roadIndex,tileKeys);
for (const key of tileKeys) {
  const mask = masksByTile.get(key),
    [tx, ty] = key.split(',').map(Number),
    x = tx * span,
    y = ty * span,
    data = Buffer.alloc(cells * cells, 128);
  const distances = detailDistances.get(tx + 1024 * ty);
  const slope = slopesByTile.get(key);
  for (let k = 0; k < data.length; k++) {
    const px = x + (k % cells) * 30, py = y + Math.floor(k / cells) * 30;
    // 距离平方以 3 米计。海侧带宽取普通走廊的 2/3，前 60 米保真，至 156 米渐隐。
    const fjordRoad = distances[k] < (156 / 3) ** 2 && onFjordCoast(px, py);
    if (!slope && !mask[k] && !fjordRoad) continue;
    const coarseH = bilinear(sampleCoarse, (px - west) / coarseStep, (py - south) / coarseStep);
    const hill = slope ? mountainWeight(slope, px, py, coarseH) : 0;
    const isLand = land[Math.round((py - south) / 100) * width + Math.round((px - west) / 100)];
    if (!isLand) {
      // 峡湾路旁的陡岸会抬高海侧粗格；保留真实低水位的负残差，避免相邻陆格插值出假岸脊。
      if (fjordRoad && coarseH > .5) {
        const seaHeight = Math.max(0, dem(...unproject(px, py)));
        data[k] = Math.min(128, compactResidual(code(seaHeight - coarseH, 1), distances[k] * 2.25));
      }
      continue;
    }
    if (!mask?.[k] && !hill) continue;
    const sample = code(dem(...unproject(px, py)) - coarseH, 1);
    const road = mask?.[k] ? compactResidual(sample, distances[k]) : 128;
    data[k] = hill ? mountainResidual(road, sample, hill) : road;
  }
  if (!slot) atlas = Buffer.alloc(atlasPixels * atlasPixels, 128);
  for (let j = 0; j < cells; j++)
    data.copy(
      atlas,
      (Math.floor(slot / tilesPerSide) * cells + j) * atlasPixels + (slot % tilesPerSide) * cells,
      j * 128,
      (j + 1) * 128,
    );
  const rgba = Buffer.alloc(cells * cells * 4, 255);
  for (let i = 0; i < data.length; i++) rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = data[i];
  manifest.detail.push(tx + 1024 * ty, crc32(rgba));
  slot++;
  if (slot === tilesPerSide ** 2 || key === tileKeys.at(-1)) {
    await writeFile(
      path.join(staging, 'detail-' + atlasId++ + '.png'),
      png(atlas, atlasPixels, atlasPixels, 'gray').bytes,
    );
    slot = 0;
  }
}
const indexDir = path.join(root, 'src/generated');
const stagedIndex = await mkdtemp(path.join(raw, 'index-'));
for (const [name, data] of Object.entries({ manifest, rivers, roads: graph, places: blocks(buildings, fords) }))
  await writeFile(path.join(stagedIndex, name + '.js'), 'export default ' + JSON.stringify(data) + ';\n');

// 车模、岩块和局部地形由单独的工具生产，也随目录一起原子切换。
for (const name of ['garage.js', 'traffic.js', 'fine.js', 'outcrop.js', 'surf.json', 'relief.json'])
  await copyFile(path.join(indexDir, name), path.join(stagedIndex, name));
await cp(path.join(dest, 'fine'), path.join(staging, 'fine'), { recursive: true });
const patches = JSON.parse(await readFile(path.join(stagedIndex, 'relief.json'), 'utf8'));
for (const patch of patches) {
  const name = 'relief-' + patch.name + '.png';
  await copyFile(path.join(dest, name), path.join(staging, name));
}
for (const script of ['settlements.mjs', 'building-uses.mjs', 'traffic-directions.mjs', 'town-ground.mjs', 'woodland.mjs'])
  execFileSync(process.execPath, [path.join(root, 'tools/data', script), stagedIndex], { cwd: root, stdio: 'inherit' });

// 基础图和道路图集重新生成相同像素时，保留更小的无损编码。
const previous = (await import('../../src/generated/manifest.js')).default;
for (const [i, entry] of manifest.core.entries()) {
  const old = previous.core[i];
  if (!old || old.length !== entry.length || !entry.every((v, k) => v === old[k])) continue;
  const name = entry[0] + '-' + i + '.png';
  if ((await stat(path.join(dest, name))).size < (await stat(path.join(staging, name))).size)
    await copyFile(path.join(dest, name), path.join(staging, name));
}
const entries = tilesPerSide ** 2 * 2;
for (let a = 0; a < atlasId; a++) {
  const start = a * entries;
  const section = manifest.detail.slice(start, start + entries);
  const old = previous.detail.slice(start, start + entries);
  if (old.length === section.length && section.every((item, i) => item === old[i])) {
    const file = 'detail-' + a + '.png';
    if ((await stat(path.join(dest, file))).size < (await stat(path.join(staging, file))).size)
      await copyFile(path.join(dest, file), path.join(staging, file));
  }
}

// 先写全瓦片与索引，任一目录切换失败时一起还原。
const moves = [
  { target: dest, incoming: staging, backup: path.join(raw, 'previous-public') },
  { target: indexDir, incoming: stagedIndex, backup: path.join(raw, 'previous-index') },
];
for (const m of moves) {
  await mkdir(path.dirname(m.target), { recursive: true });
  if (await stat(m.backup).catch(() => null)) {
    if (await stat(m.target).catch(() => null)) await rm(m.backup, { recursive: true });
    else await rename(m.backup, m.target);
  }
}
try {
  for (const m of moves) {
    if (await stat(m.target).catch(() => null)) {
      await rename(m.target, m.backup);
      m.saved = true;
    }
    await rename(m.incoming, m.target);
    m.installed = true;
  }
} catch (error) {
  for (const m of moves.slice().reverse()) {
    if (m.installed) await rename(m.target, m.incoming);
    if (m.saved) await rename(m.backup, m.target);
  }
  throw error;
}
for (const m of moves) if (m.saved) await rm(m.backup, { recursive: true });

console.log('实际走廊 km', manifest.lengths, '瓦片', tileKeys.length, '图集', atlasId);

