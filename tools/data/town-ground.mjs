import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { project } from '../../src/world/projection.js';
import { Roads } from '../../src/world/roads.js';
import { encodeLine } from '../../src/world/line-codec.js';
import { scan } from './osm.mjs';

// 细化建成区中有明确 OSM 标注的公共用地与小路。空值交回原有地类和卫星颜色。
const step = 3;
const towns = [
  [64.125, -21.892, 2560, 1920],
  [63.4176, -19.006, 448, 256],
  [65.6817, -18.09, 640, 768],
  [63.936, -21.001, 448, 384],
  [64.0017, -22.552, 512, 512],
  [63.997, -22.621, 512, 384],
].map(([lat, lon, w, h]) => {
  const [cx, cy] = project(lat, lon);
  return {
    x: Math.round(cx / step - w / 2) * step,
    y: Math.round(cy / step - h / 2) * step,
    w,
    h,
    lat,
    lon,
    // 带上边界外的点，保留跨出栅格的绿地多边形和步道。
    latRadius: (h * step / 2 + 1200) / 110000,
    lonRadius: (w * step / 2 + 1200) / (110000 * Math.cos(lat * Math.PI / 180)),
    area: new Uint8Array(w * h),
  };
});
const greens = new Set(['grass', 'meadow', 'village_green', 'recreation_ground', 'cemetery', 'allotments']);
// 先画车库地脚和入户车道。后画的实测绿地、停车场和步道优先。
const garage = -2, driveway = -1;
const paved = new Set([
  'asphalt',
  'concrete',
  'concrete:plates',
  'paving_stones',
  'sett',
  'cobblestone',
  'paved',
]);
function classify(tags, closed) {
  const hard = paved.has(tags.surface);
  if (
    closed &&
    (greens.has(tags.landuse) ||
      tags.natural === 'wood' ||
      tags.surface === 'grass' ||
      ['park', 'garden'].includes(tags.leisure) ||
      (tags.leisure === 'pitch' && !hard))
  )
    return 1;
  if (tags.tunnel || (tags.layer && Number(tags.layer) !== 0)) return 0;
  if (closed && ['garage', 'garages', 'carport'].includes(tags.building)) return garage;
  if (tags.building) return 0;
  if (tags.highway === 'service' && tags.service === 'driveway' && !tags.bridge && (!tags.surface || hard))
    return driveway;
  if (closed && (tags.amenity === 'parking' || tags.landuse === 'construction')) return 2;
  if (closed && (tags.area === 'yes' || tags.place === 'square') && (tags.highway || hard)) return 3;
  return ['footway', 'cycleway', 'pedestrian', 'path'].includes(tags.highway) &&
    (hard || tags.highway !== 'path')
    ? 4
    : 0;
}
const lamps = [], coords = new Map(),
  features = [];
await scan((o) => {
  if (o.type === 'node') {
    if (o.tags?.highway === 'street_lamp') lamps.push(project(o.lat, o.lon));
    if (towns.some((r) => Math.abs(r.lat - o.lat) < r.latRadius && Math.abs(r.lon - o.lon) < r.lonRadius))
      coords.set(o.id, project(o.lat, o.lon));
  } else if (o.type === 'way' && o.tags && o.refs.some((i) => coords.has(i))) {
    const closed = o.refs[0] === o.refs.at(-1);
    const kind = classify(o.tags, closed);
    if (!kind || o.refs.some((i) => !coords.has(i))) return;
    const points = o.refs.map((i) => coords.get(i));
    const width = Number.parseFloat(o.tags.width);
    features.push({ kind, points, width: Number.isFinite(width) ? Math.min(7, Math.max(1, width)) : 2.5 });
  }
});
// 城内小街已有灯具。把岛上其余干道旁的实测灯位按街区分组，运行时只展开附近几格。
const output = path.resolve(process.argv[2] || 'src/generated');
const { default: graph } = await import(pathToFileURL(path.join(output, 'roads.js')));
const roads = new Roads(), lightCells = new Map();
for (const _ of roads.build(graph)) {}
for (const [x, y] of lamps) {
  const hit = roads.nearest(x, y, 14);
  if (!hit) continue;
  const { street, attr } = hit.s.edge;
  if (street || attr[2] || attr[4] || attr[5] || !['trunk', 'primary', 'secondary'].includes(attr[6])) continue;
  const side = hit.d - hit.s.half;
  if (side < .85 || side > 7) continue;
  const k = Math.floor(x / 256) + Math.floor(y / 256) * 8192;
  if (!lightCells.has(k)) lightCells.set(k, []);
  const list = lightCells.get(k), px = Math.round(4 * x), py = Math.round(4 * y);
  if (!list.some(([a, b]) => (px-a)**2 + (py-b)**2 < 16**2)) list.push([px, py]);
}
function paintArea(tile, points, value) {
  const ymin = Math.max(0, Math.ceil(Math.min(...points.map((p) => p[1]))));
  const ymax = Math.min(tile.h - 1, Math.floor(Math.max(...points.map((p) => p[1]))));
  for (let y = ymin; y <= ymax; y++) {
    const cuts = [];
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1],
        [bx, by] = points[i];
      if (ay > y !== by > y) cuts.push(ax + ((bx - ax) * (y - ay)) / (by - ay));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const a = Math.max(0, Math.ceil(cuts[i])),
        b = Math.min(tile.w, Math.ceil(cuts[i + 1]));
      if (a < b) tile.area.fill(value, y * tile.w + a, y * tile.w + b);
    }
  }
}
function paintLine(tile, points, width, value) {
  const radius = Math.max(0.58, width / (2 * step));
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1],
      [bx, by] = points[i],
      dx = bx - ax,
      dy = by - ay;
    const len = Math.max(0.00001, dx * dx + dy * dy);
    const left = Math.max(0, Math.ceil(Math.min(ax, bx) - radius)),
      right = Math.min(tile.w - 1, Math.floor(Math.max(ax, bx) + radius));
    const low = Math.max(0, Math.ceil(Math.min(ay, by) - radius)),
      high = Math.min(tile.h - 1, Math.floor(Math.max(ay, by) + radius));
    for (let y = low; y <= high; y++)
      for (let x = left; x <= right; x++) {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len));
        if ((x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2 <= radius * radius)
          tile.area[x + y * tile.w] = value;
      }
  }
}
features.sort((a, b) => a.kind - b.kind);
for (const tile of towns) {
  // 百米地类把小镇归进了周边牧场。先铺住宅街两侧的院子，再由实测步道、车位和车库覆盖。
  const { x, y, w, h } = tile;
  for (const s of roads.segments(x + w*step/2, y + h*step/2, Math.max(w,h)*step/2)) {
    if (!s.edge.street || !['residential', 'living_street'].includes(s.edge.attr[6])) continue;
    const u = (s.x-x)/step, v = (s.y-y)/step;
    paintLine(tile, [[u,v], [u+s.dx/step,v+s.dy/step]], 2*(s.half+25), 1);
  }
  for (const { kind, points, width } of features) {
    if (
      !points.some(
        ([x, y]) =>
          x >= tile.x - 200 &&
          x < tile.x + tile.w * step + 200 &&
          y >= tile.y - 200 &&
          y < tile.y + tile.h * step + 200,
      )
    )
      continue;
    const local = points.map(([x, y]) => [(x - tile.x) / step, (y - tile.y) / step]);
    if (kind === garage) {
      // 建筑按外接盒的 92% 生成，多铺半格，让地脚露出墙根。
      paintArea(tile, local, 2);
      paintLine(tile, local, step, 2);
    } else if (kind === driveway) paintLine(tile, local, width, 2);
    else if (kind === 4) paintLine(tile, local, width, 3);
    else paintArea(tile, local, kind);
  }
}
const raw = [];
for (const { area } of towns)
  for (let i = 0; i < area.length; i += 4)
    raw.push(area[i] | (area[i + 1] << 2) | (area[i + 2] << 4) | (area[i + 3] << 6));
const stream = [];
for (let i = 0; i < raw.length;) {
  const start = i++;
  while (i < raw.length && raw[i] === raw[start] && i - start < 128) i++;
  if (i - start >= 3) {
    stream.push(127 + i - start, raw[start]);
    continue;
  }
  while (i < raw.length && i - start < 128 && !(raw[i] === raw[i + 1] && raw[i] === raw[i + 2])) i++;
  stream.push(i - start - 1, ...raw.slice(start, i));
}
const data = {
  step,
  areas: towns.map(({ x, y, w, h }) => [x, y, w, h]),
  cells: Buffer.from(stream).toString('base64'),
  lamps: Object.fromEntries(Array.from(lightCells, ([k, points]) => [k, encodeLine(points)])),
};
await writeFile(
  path.join(output, 'landuse.js'),
  '// © OpenStreetMap contributors, ODbL 1.0\nexport default ' + JSON.stringify(data) + ';\n',
);
console.log(
  towns.map((t) => [t.lat, (t.area.reduce((n, v) => n + (v > 0), 0) / t.area.length).toFixed(2)]),
  stream.length,
);
