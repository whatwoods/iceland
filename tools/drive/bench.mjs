// 平地台架：各车加速、极速、刹车、各路面侧向加速度。车库性能条的数取自这里（--sheet 打印）。
import { cars, motion, plain, run, OX, OY } from './island.mjs';
const K = 3.6, only = process.argv.slice(2).filter((a) => !a.startsWith('-')), rows = {};
const make = (id, surface, kmh = 0) => {
  const m = motion(plain(surface), id);
  m.settings.steeringAssist = true;
  m.reset(OX, OY, 0);
  m.settle(OX, OY, 0, kmh / K);
  return m;
};
function lateral(id, surface) {
  const m = make(id, surface, 60), win = [];
  let best = 0;
  run(m, 7, (t) => {
    win.push(m.core.tel.ax / 9.81);
    if (win.length > 30) win.shift();
    if (win.length === 30) best = Math.max(best, Math.abs(win.reduce((a, b) => a + b) / 30));
    return { gas: Math.max(0, Math.min(1, .3 + (60 / K - m.speed) * .4)), steer: Math.min(1, t / 3) };
  });
  return best;
}
for (const id of only.length ? only : Object.keys(cars)) {
  const row = (rows[id] = {});
  let m = make(id, 0);
  run(m, 70, (t) => { if (!row.百 && m.speed * K > 100) row.百 = +t.toFixed(1); return { gas: 1 }; });
  row.极速 = Math.round(m.speed * K);
  m = make(id, 0, 100);
  run(m, 12, () => m.speed > .2 && { brake: 1 });
  row.刹停 = Math.round(m.y - OY);
  ['柏油', '砂石', '黑沙', '苔藓', '熔岩', '雪'].forEach((n, i) => { row[n] = +lateral(id, i).toFixed(2); });
}
console.table(rows);
if (process.argv.includes('--sheet'))
  for (const [id, r] of Object.entries(rows)) console.log(`  ${id}: [${r.百}, ${r.极速}, ${r.柏油}, ${((r.砂石 + r.黑沙 + r.苔藓 + r.熔岩) / 4).toFixed(2)}],`);
