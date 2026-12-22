// 在 Node 里载入真岛：高程、路网、房屋和浏览器里同一套代码。局部崖壁补丁要浏览器解码，这里不加载。
import './hooks.mjs';
import fs from 'node:fs';
import zlib from 'node:zlib';
const S = new URL('../../src/', import.meta.url), at = (p) => import(new URL(p, S));
const { default: manifest } = await at('generated/manifest.js');
const { default: graph } = await at('generated/roads.js');
const { Geography } = await at('world/data.js');
const { Jobs } = await at('world/jobs.js');
const { Roads } = await at('world/roads.js');
const { Ground } = await at('world/ground.js');
const { default: touring } = await at('generated/touring.js');
const { default: fleet } = await at('generated/fleet.js');
export const { cars } = await at('drivetrain.js');
export const { Motion, STEP } = await at('drive/motion.js');
export const { OX, OY } = await at('drive/terrain.js');
export const objects = await at('world/objects.js');
export const nav = await at('world/navigation.js');
export const { itinerary, waypoint } = await at('world/itineraries.js');
export const { project, unproject } = await at('world/projection.js');
export const { pilot } = await at('world/pilot.js');
export const { default: events } = await at('generated/events.js');
export const { Race } = await at('game/race.js');
export const { buildCourse, coursePoint } = await at('game/course.js');

const png = new Map();
function decode(name) {
  if (png.has(name)) return png.get(name);
  const b = fs.readFileSync(new URL('../../public/data/' + name, import.meta.url)), idat = [];
  let i = 8, w, h, ct, pal;
  while (i < b.length) {
    const n = b.readUInt32BE(i), t = b.toString('latin1', i + 4, i + 8), d = b.subarray(i + 8, i + 8 + n);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; }
    if (t === 'PLTE') pal = d;
    if (t === 'IDAT') idat.push(d);
    i += n + 12;
  }
  const c = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct], raw = zlib.inflateSync(Buffer.concat(idat)), row = w * c, px = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const a = x >= c ? px[y * row + x - c] : 0, u = y ? px[(y - 1) * row + x] : 0, q = x >= c && y ? px[(y - 1) * row + x - c] : 0;
      let p = 0;
      if (f === 1) p = a;
      else if (f === 2) p = u;
      else if (f === 3) p = (a + u) >> 1;
      else if (f === 4) {
        const pa = Math.abs(u - q), pb = Math.abs(a - q), pc = Math.abs(a + u - 2 * q);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? u : q;
      }
      px[y * row + x] = raw[y * (row + 1) + 1 + x] + p;
    }
  }
  const data = new Uint8Array(w * h * 4);
  for (let k = 0; k < w * h; k++) {
    const s = k * c;
    if (ct === 3) data.set([pal[px[s] * 3], pal[px[s] * 3 + 1], pal[px[s] * 3 + 2], 255], k * 4);
    else data.set(c < 3 ? [px[s], px[s], px[s], 255] : [px[s], px[s + 1], px[s + 2], 255], k * 4);
  }
  const out = { w, data };
  png.set(name, out);
  return out;
}
Geography.prototype.pixels = async function (f, consume) {
  const im = decode(f.name), out = new Uint8Array(f.w * f.h * 4), sx = f.sx || 0, sy = f.sy || 0;
  for (let y = 0; y < f.h; y++) {
    const from = ((sy + y) * im.w + sx) * 4;
    out.set(im.data.subarray(from, from + f.w * 4), y * f.w * 4);
  }
  consume(out, 0);
};
export async function world() {
  const jobs = new Jobs(), geo = new Geography(manifest, jobs), roads = new Roads();
  geo.relief.stream = () => {};
  const drain = () => { while (jobs.queue.length) jobs.run(1e9); };
  jobs.wake = () => queueMicrotask(drain);
  await geo.start(() => {}, null);
  for (const _ of roads.build(graph));
  const ground = new Ground(geo, roads, jobs);
  const { prepareSettlements } = await at('world/settlement-data.js');
  for (const _ of prepareSettlements(ground));
  const idle = async (busy) => { while (busy()) { drain(); await new Promise((r) => setImmediate(r)); } };
  const focus = async (x, y) => {
    geo.stream(x, y);
    await idle(() => geo.pending.size || jobs.queue.length);
    ground.update(x, y);
    await idle(() => jobs.queue.length);
  };
  return { geo, roads, ground, focus };
}
export function motion(ground, id, extra = {}) {
  const m = new Motion();
  m.settings = { steeringAssist: true, brakeAssist: false };
  m.setupMotion({ ground, id, hubs: (touring[id] || fleet[id]).hubs, ...extra });
  return m;
}
export const run = (m, sec, f) => {
  for (let t = 0; t < sec; t += STEP) {
    const c = f ? f(t) : {};
    if (!c) return t;
    m.step(STEP, { gas: 0, brake: 0, steer: 0, ...c });
  }
  return sec;
};
/** 无限大的平地或斜坡，路面取台面下标。 */
export function plain(surface, slope = 0) {
  const s = { edge: { attr: ['1', '', 0, 2, 0, 0] }, half: 1e3 };
  return {
    geo: { type: () => [8, 0, 4, 6, 3, 2][surface], waterDepth: () => 0 },
    contact(x, y, h, r) {
      r.h = (y - OY) * slope;
      r.gravelFraction = +(surface === 1);
      r.hit = surface < 2 ? Object.assign(r.nearest, { s, d: 0 }) : null;
      return r;
    },
  };
}
