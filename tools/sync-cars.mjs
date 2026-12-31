// 从车模库按车型目录取车，重编码成 public/cars/<id>.bin（近）、<id>-far.bin（对手和遗车）、
// <id>-cabin.bin 和 .jpg（舱内视角，原样照搬），尺寸写进 src/generated/garage.js。
// 只改座舱细节时追加 --cabin-only，眼位或车身改变仍须整车同步。
// 环境变量 ZOPFLI=1 试跑时快些。
// 用法：node tools/sync-cars.mjs [车模库目录] [只重做哪几台，逗号分隔]。车模库里改了车就重跑。
// 文件：4 字节头长、JSON 头（chunks）、deflate 流。
import { fileURLToPath } from 'node:url';
import { tailLights } from './rear-lamps.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { decodeVertex, decodeIndex, walk, readChunks, GRID, COLOR, MIRROR, SEEN, FRONT, UPSIDE } from '../src/car-mesh.js';
const zopfli = createRequire(import.meta.url)('@gfx/zopfli');
const library = path.resolve(process.argv[2] || fileURLToPath(new URL('../../car-models', import.meta.url)));
// 和车模库共用同版 meshopt 编码器。
const { MeshoptEncoder } = await import(createRequire(path.join(library,'package.json')).resolve('meshoptimizer'));
await MeshoptEncoder.ready;
// tyre：换大轮胎的倍数；lift：车身抬高（米）
const roster = {
  D: 'suzuki-jimny', C: 'golf-gti-mk1', box: 'land-rover-defender', open: 'mazda-mx5', pickup: 'kia-tasman', camper: 'toyota-hiace',
  awd: 'subaru-22b', B: 'hummer-h1', coupe: 'nissan-240z', gt: 'aston-vantage', buggy: 'ford-raptor-r', ev: 'tesla-model-3',
  classic: 'audi-quattro-s1', super: 'lamborghini-huracan',
  mini: 'mini-cooper-cenobyte', giulia: 'giulia-meireles', delta: 'delta-tarantula', rx7: 'rx7-wallon',
  s14: 'nissan-s14-lexyc16', stratos: 'stratos-slater', duster: 'duster-razor24', civic: 'honda-civic-dhiru',
  m3: 'm3-meireles', a45: 'a45-lexyc16', f150: 'f150-djackson', wrangler: 'jeep-wrangler-3dfu',
  testa: 'testarossa-lexyc16', p959: '959-apokaukos', r8: 'r8-ipfuentes', baja: 'subaru-desert-racer',
  turbo: 'turbo-fewdd', raid: 'colorado-dakar',
};
const change = {
  wrangler: { openWheels:true }, p959: { tyre:1.085, lift:.069 }, a45: { tyre:1.035, lift:.042 },
  stratos: { tyre:1.045, lift:.038 }, f150: { tyre:1.095, lift:.065 },
  baja: { openWheels: true, plate: [1.14, 1.18] }, C: { plate: [.48, .64] }, pickup: { plate: [.6, .74] }, B: { tyre: 1.12, lift: .05 },
};
// 平整区域的上方还可能有备胎、保险杠和行李架。正后方及两档俯视的测量修正。
const plateOffsets = { D:[-.074,-.066], C:[-.03,0], open:[-.01,0], camper:[-.032,0],
  gt:[-.04,0], wrangler:[.01,0], testa:[0,-.005] };
function mount(id, plate) {
  if (plate.length!==3 || plate.some(v=>!Number.isFinite(v))) throw Error(id+' 找不到车牌位置');
  return plate.map((v,k)=>+(v+(plateOffsets[id]?.[k] || 0)).toFixed(3));
}
const lin = (c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
const zig = (d) => ((d << 1) ^ (d >> 31)) & 0xffff;
const lampGroups = /^(lamp|lampFace|lampLight|bowl|reflector|tailLamp|tailFace|turnF)$/;

function slot(part, group, mat, corner) {
  if (part === 'caliper') return 'cal' + corner;
  if (part === 'wheel') return group === 'tyre' || group === 'lodWheel' ? 'tyre' : 'rim';
  if (group === 'paint') return 'paint';
  if (group === 'glass' || group === 'windshield') return 'glass';
  if (group === 'brake') return 'brake';
  return mat.transparent ? 'lens' : 'detail';
}
function read(def) {
  const raw = inflateRawSync(Buffer.from(def.data, 'base64')), list = [];
  let at = 0;
  const take = (n) => raw.subarray(at, at += n);
  for (const [part, group, corner, flags, nv, ni, ns, lp, ln, lc, li] of def.g) {
    const sp = take(lp), sn = take(ln), sc = take(lc), si = take(li), mat = def.mats[group];
    if (part === 'steer') continue;
    const pb = new Uint8Array(nv * 8), nb = new Uint8Array(nv * ns), cb = new Uint8Array(nv * 4), idx = new Uint32Array(ni);
    decodeVertex(pb, nv, 8, sp); decodeVertex(nb, nv, ns, sn); decodeIndex(idx, ni, si);
    if (flags & 1) decodeVertex(cb, nv, 4, sc);
    const p = new Int16Array(pb.buffer), n = ns === 4 ? new Int8Array(nb.buffer) : new Int16Array(nb.buffer);
    const tint = mat.color === undefined ? [1, 1, 1] : [16, 8, 0].map((s) => lin((mat.color >> s & 255) / 255));
    // 蜂窝网不单独画，压成平均色
    if (mat.hex) tint.forEach((v, k) => { tint[k] = v * .9; });
    const lamp = group === 'glow' ? 255 : lampGroups.test(group) ? 128 : 0;
    list.push({
      part: slot(part, group, mat, corner), flags: (flags & 1 ? COLOR : 0) | (flags & 2 ? MIRROR : 0) | (group === 'windowLining' && mat.front ? FRONT : 0), nv, ni, idx, si,
      pos: Int32Array.from({ length: nv * 3 }, (_, i) => Math.round(p[(i / 3 | 0) * 4 + i % 3] * def.grid / GRID)),
      nor: Int32Array.from({ length: nv * 2 }, (_, i) => { const o = (i >> 1) * 4; return Math.round(n[o + (i & 1)] / n[o + 2] * UPSIDE); }),
      ao: Uint8Array.from({ length: nv }, (_, i) => p[i * 4 + 3] >> 1),
      rgb: Uint8Array.from({ length: nv * 3 }, (_, i) => cb[(i / 3 | 0) * 4 + i % 3]),
      look: [mat.rough ?? .5, mat.metal ?? 0].map((v) => Math.round(v * 255)).concat(lamp, tint.map((v) => Math.round(v * 255)), Math.round((mat.opacity ?? 1) * 255)),
    });
  }
  // 从驾驶位看得到的面，只有近景车身有
  if (def.cockpit) {
    let k = 0;
    for (const [part, , , flags, , ni] of def.g) if (part !== 'steer') {
      const m = list[k++];
      if (part !== 'body') continue;
      const n = Math.ceil(ni / 3 * (flags & 2 ? 2 : 1) / 8);
      m.seen = take(2 * n).subarray(0, n);
      m.flags |= SEEN;
    }
  }
  return list;
}
// H1 的矩形镜原本收在 A 柱正后方。沿原来的双支臂向侧窗展开，内端仍焊在门框。
// 同步两侧外壳在驾驶位的可见标记，远模不画内饰。
function extendHummer(list) {
  for (const m of list) {
    if (m.part !== 'paint' && m.part !== 'detail') continue;
    const points = new Set();
    for (let i=0; i<m.idx.length; i+=3) {
      for (let k=i;k<i+3;k++) {
        const j=m.idx[k]*3;
        if (Math.abs(m.pos[j])<1061 || m.pos[j+1]<1280 || m.pos[j+2]<690) continue;
        for (let p=i; p<i+3; p++) {
          const q=m.idx[p]*3;
          if (Math.abs(m.pos[q])>1032 && m.pos[q+2]>730) points.add(q);
        }
        if (m.seen) {
          const t=i/3;
          m.seen[t>>3] |= 1 << (t&7);
          if (m.flags & MIRROR) {
            const n=t+m.idx.length/3;
            m.seen[n>>3] |= 1 << (n&7);
          }
        }
        break;
      }
    }
    for (const j of points) m.pos[j+2]-=188;
  }
}
async function pack(list) {
  const P = [], N = [], A = [], C = [], I = [], meta = [];
  for (const m of list) {
    const { nv, pos, nor, ao, rgb } = m, used = new Uint8Array(nv);
    for (const v of m.idx) used[v] = 1;
    for (let v = 0; v < nv; v++) if (!used[v]) { pos.fill(0, v * 3, v * 3 + 3); nor.fill(0, v * 2, v * 2 + 2); rgb.fill(0, v * 3, v * 3 + 3); ao[v] = 0; }
    const p = [0, 1, 2, 3, 4, 5].map(() => Buffer.alloc(nv)), n = [Buffer.alloc(nv), Buffer.alloc(nv)], a = Buffer.alloc(nv), c = [0, 1, 2].map(() => Buffer.alloc(nv));
    let i = 0;
    for (const _ of walk(m.idx, nv, (v, x, y, far) => {
      for (let k = 0; k < 3; k++) {
        const base = x < 0 ? 0 : far < 0 ? (pos[x * 3 + k] + pos[y * 3 + k]) >> 1 : pos[x * 3 + k] + pos[y * 3 + k] - pos[far * 3 + k];
        const d = zig(pos[v * 3 + k] - base);
        p[k * 2][i] = d; p[k * 2 + 1][i] = d >> 8;
        c[k][i] = zig(rgb[v * 3 + k] - (x < 0 ? 0 : rgb[x * 3 + k]));
      }
      for (let k = 0; k < 2; k++) n[k][i] = zig(nor[v * 2 + k] - (x < 0 ? 0 : (nor[x * 2 + k] + nor[y * 2 + k]) >> 1));
      a[i] = zig(ao[v] - (x < 0 ? 0 : (ao[x] + ao[y]) >> 1));
      i++;
    })) { /* 走完 */ }
    P.push(...p); N.push(...n); A.push(a); I.push(m.si);
    if (m.flags & COLOR) C.push(...c);
    meta.push([m.part, m.flags, nv, m.ni, m.si.length, ...m.look]);
  }
  const raw = Buffer.concat([...P, ...N, ...A, ...C, ...I, ...list.filter((m) => m.seen).map((m) => m.seen)]);
  let step; const it = readChunks(raw, meta);
  do step = it.next(); while (!step.done);
  step.value.forEach((r, k) => {
    for (const key of ['idx', 'pos', 'nor', 'ao']) if (Buffer.compare(Buffer.from(r[key].buffer), Buffer.from(list[k][key].buffer))) throw Error('解出来不一样 ' + key);
    if (r.rgb && Buffer.compare(Buffer.from(r.rgb), Buffer.from(list[k].rgb))) throw Error('解出来不一样 rgb');
  });
  return file({ size: raw.length, chunks: meta }, await zopfli.deflateAsync(raw, { numiterations: +process.env.ZOPFLI || 15 }));
}
function file(head, body) {
  const json = Buffer.from(JSON.stringify(head)), size = Buffer.alloc(4);
  size.writeUInt32LE(json.length);
  return Buffer.concat([size, json, body]);
}
// 车牌挂在车尾最平的一块：把车尾投成高度图，在每个高度拟合一块 46×13 厘米的平面，取最平、最靠外的。
function plateSpot(list, lift, [low, high] = [0, 9]) {
  const W = 61, H = 100, X0 = -.305, Y0 = .3, C = .01, map = new Float32Array(W * H).fill(9);
  for (const m of list) if (m.part === 'paint' || m.part === 'detail') for (const side of m.flags & MIRROR ? [1, -1] : [1]) for (let t = 0; t < m.idx.length; t += 3) {
    const v = [0, 1, 2].map((k) => { const i = m.idx[t + k] * 3; return [m.pos[i] * GRID * side, m.pos[i + 1] * GRID, m.pos[i + 2] * GRID]; });
    if (v.every((q) => q[2] > 0)) continue;
    const [a, b, c] = v, area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-9) continue;
    const box = [0, 1].map((k) => [Math.min(a[k], b[k], c[k]), Math.max(a[k], b[k], c[k])]);
    for (let j = Math.max(0, Math.ceil((box[1][0] - Y0) / C)); j < H && Y0 + j * C <= box[1][1]; j++) for (let i = Math.max(0, Math.ceil((box[0][0] - X0) / C)); i < W && X0 + i * C <= box[0][1]; i++) {
      const x = X0 + i * C, y = Y0 + j * C;
      const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area, w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area;
      if (u < 0 || w < 0 || u + w > 1) continue;
      map[j * W + i] = Math.min(map[j * W + i], a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]));
    }
  }
  const tail = Math.min(...map);
  let best = [1e9];
  for (let j = 7; j < H - 7; j++) {
    let n = 0, sz = 0, szy = 0, syy = 0, miss = 0;
    for (let y = -6; y <= 6; y++) for (let i = 7; i < W - 7; i += 2) { const z = map[(j + y) * W + i]; if (z > 5) { miss++; continue; } n++; sz += z; szy += z * y * C; syy += (y * C) ** 2; }
    if (miss > 6 || Y0 + j * C < low || Y0 + j * C > high) continue;
    const mean = sz / n, tilt = szy / syy;
    let err = 0, front = 9;
    for (let y = -6; y <= 6; y++) for (let i = 7; i < W - 7; i += 2) { const z = map[(j + y) * W + i], e = z - mean - tilt * y * C; if (z < 5) { err += e * e; front = Math.min(front, e); } }
    if (Math.abs(tilt) > .45) continue;
    const score = Math.sqrt(err / n) + (mean - tail) * .02 + Math.abs(Y0 + j * C - .75) * .004;
    if (score < best[0]) best = [score, Y0 + j * C + lift, mean + Math.max(front, -.03), tilt];
  }
  return best.slice(1).map((v) => +v.toFixed(3));
}
// 车库的内衬有几处顶穿了引擎盖和门板：俯视高度图上高出外壳不到 12 厘米的顶点压到外壳下面，大三角中间还顶出来的整片往下挪。敞篷车没有这层壳，不会误伤。
function tuck(lining, shell) {
  const C = .015, map = new Map(), P = (m, i, side) => [m.pos[i * 3] * GRID * side, m.pos[i * 3 + 1] * GRID, m.pos[i * 3 + 2] * GRID];
  for (const m of shell) for (const side of m.flags & MIRROR ? [1, -1] : [1]) for (let t = 0; t < m.idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => P(m, m.idx[t + k], side));
    const area = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
    if (Math.abs(area) < 1e-8) continue;
    for (let i = Math.ceil(Math.min(a[0], b[0], c[0]) / C); i * C <= Math.max(a[0], b[0], c[0]); i++) for (let j = Math.ceil(Math.min(a[2], b[2], c[2]) / C); j * C <= Math.max(a[2], b[2], c[2]); j++) {
      const x = i * C, z = j * C, u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / area, w = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / area;
      if (u < -.01 || w < -.01 || u + w > 1.01) continue;
      const y = a[1] + u * (b[1] - a[1]) + w * (c[1] - a[1]), k = i * 4096 + j;
      if (!(map.get(k) > y)) map.set(k, y);
    }
  }
  let moved = 0;
  for (const m of lining) for (let i = 0; i < m.pos.length / 3; i++) {
    const [x, y, z] = P(m, i, 1), top = map.get(Math.round(x / C) * 4096 + Math.round(z / C));
    if (top > .5 && y > top - .02 && y < top + .12) { m.pos[i * 3 + 1] = Math.round((top - .025) / GRID); moved++; }
  }
  const spots = [[1/3, 1/3, 1/3], [.5, .5, 0], [0, .5, .5], [.5, 0, .5], [.7, .15, .15], [.15, .7, .15], [.15, .15, .7]];
  for (let turn = 0; turn < 4; turn++) for (const m of lining) {
    const drop = new Float32Array(m.pos.length / 3);
    for (let t = 0; t < m.idx.length; t += 3) {
      const v = [0, 1, 2].map((k) => P(m, m.idx[t + k], 1));
      let most = 0;
      for (const w of spots) {
        const [x, y, z] = [0, 1, 2].map((k) => v[0][k] * w[0] + v[1][k] * w[1] + v[2][k] * w[2]), top = map.get(Math.round(x / C) * 4096 + Math.round(z / C));
        if (top > .5 && y > top - .004 && y < top + .12) most = Math.max(most, y - top + .012);
      }
      if (most) for (let k = 0; k < 3; k++) drop[m.idx[t + k]] = Math.max(drop[m.idx[t + k]], most);
    }
    drop.forEach((d, i) => { if (d) { m.pos[i * 3 + 1] -= Math.round(d / GRID); moved++; } });
  }
  return moved;
}
// 有些车的外壳自带一个方向盘，车内视角换成座舱里那个，外壳上的不画。
function dropWheel(shell, [cx, cy, cz]) {
  let n = 0;
  for (const m of shell) if (m.seen && m.part === 'detail') {
    m.seen = Buffer.from(m.seen);
    const T = m.idx.length / 3;
    for (let t = 0; t < T * (m.flags & MIRROR ? 2 : 1); t++) {
      const side = t < T ? 1 : -1, at = (t % T) * 3;
      if (![0, 1, 2].every((k) => { const i = m.idx[at + k] * 3, x = m.pos[i] * GRID * side - cx, y = m.pos[i + 1] * GRID - cy, z = m.pos[i + 2] * GRID - cz; return Math.abs(x) < .27 && Math.abs(y) < .27 && z > -.3 && z < .16; })) continue;
      if (m.seen[t >> 3] >> (t & 7) & 1) n++;
      m.seen[t >> 3] &= ~(1 << (t & 7));
    }
  }
  return n;
}
const target = new URL('../public/cars/', import.meta.url), table = new URL('../src/generated/garage.js', import.meta.url);
fs.mkdirSync(target, { recursive: true });
const load = async (file) => (await import('file://' + path.join(library, 'cars', file + '.js'))).default;
const extent = (list) => {
  let x = 0, z0 = 9, z1 = -9, y = 0;
  for (const m of list) if (!/^(tyre|rim|cal)/.test(m.part)) for (let i = 0; i < m.pos.length; i += 3) {
    x = Math.max(x, Math.abs(m.pos[i])); y = Math.max(y, m.pos[i + 1]); z0 = Math.min(z0, m.pos[i + 2]); z1 = Math.max(z1, m.pos[i + 2]);
  }
  return [x * 2, y, z1 - z0].map((v) => +(v * GRID).toFixed(3));
};
// 路上的车流：[编号, 车模, 类别, 常见程度]。类别 car 轿车，suv 越野车（高地公路只有它们），heavy 大车。中模 <编号>-far.bin，小模 <编号>-dot.bin。
const roadside = [
  ['yaris', 'toyota-gr-yaris', 'car', 5], ['camry', 'toyota-camry', 'car', 4], ['ev', 'tesla-model-3', 'car', 6], ['mini', roster.mini, 'car', 2], ['civic', roster.civic, 'car', 2],
  ['cruiser', 'toyota-land-cruiser', 'suv', 7], ['D', 'suzuki-jimny', 'suv', 5], ['box', 'land-rover-defender', 'suv', 4], ['pickup', 'kia-tasman', 'suv', 3], ['bronco', 'ford-bronco', 'suv', 2],
  ['camper', 'toyota-hiace', 'car', 5], ['truck', 'box-truck', 'heavy', 4], ['tractor', 'man-tgx', 'heavy', 2], ['bus', 'town-bus', 'heavy', 3],
];
function writeCabin(id, driver) {
  const { g, mats, steer, atlasGroups, grainRects, grid, display, n } = driver;
  fs.writeFileSync(new URL(id + '-cabin.bin', target), file({ size: n, grid, g, mats, steer, atlasGroups, grainRects, display, meters:driver.meters }, Buffer.from(driver.data, 'base64')));
  fs.writeFileSync(new URL(id + '-cabin.jpg', target), Buffer.from(driver.atlas.split(',')[1], 'base64'));
}
const only = process.argv[3]?.split(','), out = {};
if (only) for (const id of only) {
  if (!Object.hasOwn(roster, id) && !roadside.some(item => item[0] === id)) throw Error('车号不存在 '+id);
}
if (process.argv.includes('--plates-only')) {
  const known = (await import(table)).default;
  for (const id of only || Object.keys(roster)) {
    const car=known[id], { lift=0,plate }=change[id] || {};
    car.plate=mount(id,plateSpot(read(await load(roster[id])),lift,plate));
    console.log('车牌',id,car.plate);
  }
  fs.writeFileSync(table, 'export default ' + JSON.stringify(known,null,1) + ';\n');
  process.exit(0);
}
if (process.argv.includes('--cabin-only')) {
  for (const id of only || Object.keys(roster)) {
    if (!Object.hasOwn(roster, id)) throw Error('这台车没有座舱 '+id);
    writeCabin(id, await load(roster[id] + '/driver'));
    console.log('重建座舱', id);
  }
  process.exit(0);
}
await Promise.all(Object.entries(roster).filter(([id]) => !only || only.includes(id)).map(async ([id, name]) => {
  const [def, far, cabin, driver] = await Promise.all([load(name), load(name + '/lod1'), load(name + '/silhouette'), load(name + '/driver')]);
  const outside = read(def), lining = read(cabin).map((m) => ({ ...m, part: 'cabin' })), moved = tuck(lining, outside), rings = dropWheel(outside, driver.steer.pos), body = [...outside, ...lining], { tyre = 1, lift = 0, plate } = change[id] || {};
  const [shellWidth, height, length] = extent(body), rear = def.wheel.rear || [1, 1];
  const radius = [0, 1, 2, 3].map((i) => (def.wheel.radii?.[i] ?? def.wheel.r) * tyre);
  // 裸露车轮的原型车，碰撞宽度量到胎肩。
  const width = change[id]?.openWheels ? +Math.max(shellWidth, ...def.wheel.pos.map((h, i) => Math.abs(h[0]) * 2 + (def.wheel.widths?.[i] ?? def.wheel.w) * tyre)).toFixed(3) : shellWidth;
  if (id === 'B') extendHummer(outside);
  const [near, low] = await Promise.all([pack(tailLights(id,body,MeshoptEncoder,false)), pack(tailLights(id,read(far),MeshoptEncoder,true))]);
  fs.writeFileSync(new URL(id + '.bin', target), near);
  fs.writeFileSync(new URL(id + '-far.bin', target), low);
  writeCabin(id, driver);
  out[id] = {
    source: name, width, height: +(height + lift).toFixed(3), length, lift, tyre, rear: rear.map((v) => +v.toFixed(4)),
    hubs: def.wheel.pos.map(([x, , z], i) => [+x.toFixed(4), +radius[i].toFixed(4), +z.toFixed(4)]),
    eye: def.cockpit.eye, paint: def.paint, plate: mount(id,plateSpot(outside, lift, plate)),
  };
  console.log('内衬压低', String(moved).padEnd(5), '去掉的方向盘面', String(rings).padEnd(5), id.padEnd(8), name.padEnd(20), `${width}×${height}×${length}`, '轴距', (def.wheel.pos[0][2] - def.wheel.pos[2][2]).toFixed(2), 'KB', near.length >> 10, low.length >> 10, '漆 0x' + def.paint.toString(16), '牌', out[id].plate.join(','));
}));
// 可以分几路同时跑：写之前重读一遍，只换自己做的那几台
const flow = await Promise.all(roadside.map(async ([id, name, kind, share]) => {
  if (roster[id] && roster[id] !== name) throw Error('车流和车库来源不一致 '+id);
  const own = !roster[id], [def, mid, dot] = await Promise.all([load(name), load(name + '/lod1'), load(name + '/lod2')]);
  if (!only || only.includes(id)) {
    if (own) fs.writeFileSync(new URL(id + '-far.bin', target), await pack(read(mid)));
    fs.writeFileSync(new URL(id + '-dot.bin', target), await pack(read(dot).filter((m) => m.part !== 'brake')));
  }
  const [width, height, length] = extent(read(def)), radius = [0, 1, 2, 3].map((i) => def.wheel.radii?.[i] ?? def.wheel.r);
  return { id, kind, share, width: +(width * .93).toFixed(3), height, length, ...own && { lift: 0, tyre: 1, rear: def.wheel.rear || [1, 1], hubs: def.wheel.pos.map(([x, , z], i) => [+x.toFixed(4), +radius[i].toFixed(4), +z.toFixed(4)]) } };
}));
fs.writeFileSync(new URL('../src/generated/traffic.js', import.meta.url), 'export default ' + JSON.stringify(flow) + ';\n');
const known = fs.existsSync(table) ? (await import(table + '?' + Date.now())).default : {};
fs.writeFileSync(table, 'export default ' + JSON.stringify(Object.fromEntries(Object.keys(roster).map((id) => [id, out[id] || known[id]])), null, 1) + ';\n');
