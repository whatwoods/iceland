// 自动驾驶跑预设路线：node tools/drive/route.mjs <路线> <车,车> [公里] [起点公里] [--batch]
// --batch 多车分段轮流跑，共享当前段的地形加载。各车的驾驶、路程、速度和计时保持独立。
import { world, motion, itinerary, pilot, nav, STEP } from './island.mjs';
const args = process.argv.slice(2), batch = args.includes('--batch');
const [name = 'airport-vik', ids = 'D', km = 20, from = 0] = args.filter((a) => a !== '--batch');
const w = await world(), { ground, roads } = w;
const route = itinerary(roads, name), start = from * 1000, end = Math.min(route.length - 30, start + km * 1000);
if (!(start >= 0 && start < end)) throw Error('起点或里程不在路线内');
route.progress = start;
route.index = Math.max(0, route.parts.findIndex((p) => p.start + p.len > start));
const [x, y, ux, uy] = nav.aheadOnRoute(route, 0);
let failed = false;

function drive(id) {
  const r = { ...route }, m = motion(ground, id);
  m.reset(x, y, Math.atan2(ux, uy));
  let t = 0, spent = 0, still = 0, off = 0, top = 0, sx = x, sy = y;
  async function advance(limit) {
    while (r.progress < limit && t < 3600 && still < 12) {
      if (!batch && Math.hypot(m.x - sx, m.y - sy) > 200) { await w.focus(m.x, m.y); sx = m.x; sy = m.y; }
      const c = pilot(m, r), t0 = performance.now();
      m.step(STEP, c);
      spent += performance.now() - t0;
      t += STEP;
      still = m.speed < 1 ? still + STEP : 0;
      off = Math.max(off, roads.nearest(m.x, m.y, 40)?.d ?? 40);
      top = Math.max(top, m.speed);
    }
  }
  function report() {
    const stuck = r.progress < end;
    if (stuck) failed = true;
    console.log(JSON.stringify({ 车: id, 公里: +((r.progress - start) / 1000).toFixed(1), 秒: Math.round(t), 最高: Math.round(top * 3.6), 每步微秒: Math.round(spent / t * STEP * 1000), 最大离中线: +off.toFixed(1), 碰: m.collisions, 扶正: m.righted, ...(stuck ? { 卡在: [Math.round(m.x), Math.round(m.y)] } : {}) }));
  }
  return { advance, report };
}
const all = ids.split(',');
if (batch) {
  await w.focus(x, y);
  const drivers = all.map(drive);
  for (let at = start; at < end; at += 180) {
    if (at > start) {
      const [cx, cy] = nav.aheadOnRoute(route, at - start);
      await w.focus(cx, cy);
    }
    for (const d of drivers) await d.advance(Math.min(end, at + 180));
  }
  for (const d of drivers) d.report();
} else {
  for (const id of all) {
    await w.focus(x, y);
    const d = drive(id);
    await d.advance(end);
    d.report();
  }
}
process.exit(failed ? 1 : 0);
