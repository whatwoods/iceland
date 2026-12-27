// 平地台架：--sheet 打印峰值，--rivals 打印对手的 0–50 和 0–100 秒数。
// --profile 量原厂中段加速、砂石起步与转向反应，末尾可加车号。车库性能表由 parts-sheet.mjs 写出。
import { cars, motion, plain, run, OX, OY, STEP } from './island.mjs';
const K = 3.6, only = process.argv.slice(2).filter((a) => !a.startsWith('-')), rows = {};
const make = (id, surface, kmh = 0) => {
  const m = motion(plain(surface), id);
  m.settings.assist = 'easy';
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
const ids = only.length ? only : Object.keys(cars);
for (const id of ids) if (!Object.hasOwn(cars, id)) throw Error('找不到车号 ' + id);
if (process.argv.includes('--profile')) {
  // 从静止持续给油，线性内插越过 60、100 km/h 的时刻。中段包括自动变速箱实际换挡时间。
  function pull(id, surface) {
    const m = make(id, surface), times = [], targets = surface ? [60] : [60, 100];
    let prev = 0;
    run(m, 40, (t) => {
      const now = m.speed * K, goal = targets[times.length];
      if (now >= goal) times.push(t - STEP * (now - goal) / (now - prev));
      prev = now;
      return times.length < targets.length && { gas: 1 };
    });
    if (times.length !== targets.length) throw Error(id + ' 未达到目标车速');
    return times;
  }
  for (const id of ids) {
    const [start, end] = pull(id, 0), [gravel] = pull(id, 1);
    const m = make(id, 0, 60), s = m.core.spec;
    // 同样的模拟舵量，记半秒后车头转过的角度和一秒半内最大侧倾，单位都是度。
    const deg = 180 / Math.PI;
    let yaw = 0, roll = 0;
    run(m, 1.5, (t) => {
      if (t < .5 + STEP / 2) yaw = m.heading * deg;
      roll = Math.max(roll, Math.abs(m.roll) * deg);
      return { steer: .45, gas: .2, analog: true, analogPedals: true };
    });
    const r = (v) => +v.toFixed(2);
    rows[id] = { 级: cars[id].grade, 驱动: s.drive, kW: s.engine.power, kg: s.mass,
      '0–60 s': r(start), '60–100 s': r(end - start), '砂石 0–60 s': r(gravel), '半秒转向°': r(yaw), '侧倾°': r(roll) };
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows));
  else console.table(rows);
  process.exit(0);
}
if (process.argv.includes('--rivals')) {
  for (const id of ids) {
    const m = motion(plain(0), id), times = [];
    m.reset(OX, OY, 0);
    run(m, 40, (t) => {
      if (m.speed * K >= (times.length + 1) * 50) times.push(+(t + STEP).toFixed(1));
      return times.length < 2 && { pilot: true, gas: 1 };
    });
    if (times.length !== 2) throw Error(id + ' 不能加速至 100 km/h');
    console.log(`  ${id}: [${times.join(', ')}],`);
  }
  process.exit(0);
}
for (const id of ids) {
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
