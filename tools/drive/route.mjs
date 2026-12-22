// 自动驾驶跑预设路线：node tools/drive/route.mjs <路线> <车,车> [公里] [起点公里]
import { world, motion, itinerary, pilot, nav, STEP } from './island.mjs';
const [name = 'airport-vik', ids = 'D', km = 20, from = 0] = process.argv.slice(2);
const w = await world(), { ground, roads } = w;
let failed = false;
for (const id of ids.split(',')) {
  const r = itinerary(roads, name), start = from * 1000, end = Math.min(r.length - 30, start + km * 1000);
  r.progress = start;
  r.index = Math.max(0, r.parts.findIndex((p) => p.start + p.len > start));
  const [x, y, ux, uy] = nav.aheadOnRoute(r, 0), m = motion(ground, id);
  await w.focus(x, y);
  m.reset(x, y, Math.atan2(ux, uy));
  let t = 0, spent = 0, still = 0, off = 0, top = 0, sx = x, sy = y;
  while (r.progress < end && t < 3600 && still < 12) {
    if (Math.hypot(m.x - sx, m.y - sy) > 200) { await w.focus(m.x, m.y); sx = m.x; sy = m.y; }
    const c = pilot(m, r), t0 = performance.now();
    m.step(STEP, c);
    spent += performance.now() - t0;
    t += STEP;
    still = m.speed < 1 ? still + STEP : 0;
    off = Math.max(off, roads.nearest(m.x, m.y, 40)?.d ?? 40);
    top = Math.max(top, m.speed);
  }
  if (still >= 12) failed = true;
  console.log(JSON.stringify({ 车: id, 公里: +((r.progress - start) / 1000).toFixed(1), 秒: Math.round(t), 最高: Math.round(top * 3.6), 每步微秒: Math.round(spent / t * STEP * 1e6 / 1000), 最大离中线: +off.toFixed(1), 碰: m.collisions, 扶正: m.righted, ...(still >= 12 ? { 卡在: [Math.round(m.x), Math.round(m.y)] } : {}) }));
}
process.exit(failed ? 1 : 0);
