// 试玩：对手有没有超出自己那台车的本事。每场量对手起步、过弯、极速，和同一台车真物理全力起步比。
// 另查「追赶」：同一场让玩家快、慢、不动各跑一遍，对手的用时该一样。node tools/play-rivals.mjs [赛事号,…]
import { events, island, SPECS } from './play-lib.mjs';
import { motion, Race, buildCourse, coursePoint, plain, run, STEP } from './drive/island.mjs';
import { advice } from '../src/world/advice.js';
const w = await island(), only = (process.argv[2] || 'road-02,road-05,road-10,circuit-01,duel-01,duel-04,expedition-01,cross-03,elite-01,elite-02,elite-06,elite-08,elite-10').split(',');
const times = {};
function own(id) { // 平路全力：到 50、80 公里时速各几秒
  if (times[id]) return times[id];
  const m = motion(plain(0), id), out = {}; m.reset(500000, 492000, 0); let t = 0;
  run(m, 20, () => { t += STEP; for (const v of [50, 80]) if (m.speed * 3.6 >= v) out[v] ??= t; return { pilot: true, gas: 1 }; });
  return (times[id] = out);
}
function solo(e, factor) { // 玩家一直领先或一直落后，对手跑成什么样
  const course = buildCourse(w.ground.roads, e), race = new Race(e, course, e.class, 'normal'), q = {}, h = {};
  if (e.rule === 'catch') race.stage();
  race.count = 0; const top = race.ai.map(() => ({ v: 0, side: 0, over: 0 })), to = {}; let t = 0, s = 0;
  while (t < 900 && race.ai.some((d) => !d.finish) && race.phase !== 'result') {
    s = Math.min(course.length - 30, s + factor / 30); coursePoint(course, s, q);
    race.next = 0; race.missed = 0; race.checks = [1e9]; race.gate = { x: 1e9, y: 1e9, ux: 0, uy: 1 }; course.progress = s;
    race.step(1 / 30, { x: q.x, y: q.y + 0, heading: Math.atan2(q.ux, q.uy), speed: factor, vx: 0, vy: 0 }, {}); t += 1 / 30;
    race.ai.forEach((d, i) => {
      if (d.finish) return;
      const o = top[i]; o.v = Math.max(o.v, d.speed);
      for (const v of [50, 80]) if (d.speed * 3.6 >= v) (to[v] ||= {})[i] ??= t;
      const want = advice(course, d.meters); if (d.speed > want * 1.25) o.over += 1 / 30;
    });
  }
  return { race, top, to, end: race.ai.map((d) => d.finish) };
}
for (const e of events.events.filter((e) => only.includes(e.id) && e.type !== 'rally')) {
  const c = coursePoint(buildCourse(w.ground.roads, e), 0); await w.focus(c.x, c.y);
  const slow = solo(e, 3), fast = solo(e, 45);
  const rows = slow.race.ai.map((d, i) => { const o = own(d.model); return `${d.model} 到50：${slow.to[50]?.[i]?.toFixed(1)}秒（真车${o[50]?.toFixed(1)}） 到80：${slow.to[80]?.[i]?.toFixed(1) ?? '到不了'}（真车${o[80]?.toFixed(1)}） 最快${Math.round(slow.top[i].v * 3.6)}（车能到${SPECS[d.model][1]}） 过弯超建议25%共${slow.top[i].over.toFixed(0)}秒 用时：玩家慢${slow.end[i]?.toFixed(0)}/玩家快${fast.end[i]?.toFixed(0)}`; });
  console.log(e.id, e.class + '\n  ' + rows.join('\n  '));
}
process.exit(0);
