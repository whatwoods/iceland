// 自动驾驶用真物理跑完整场赛事，看奖牌和名次。水平：.55 新手，.8 普通，1 熟练。
// 环境变量 LOCAL=0 或 1 时让当地人上场（1：已经赢过一回，对手会快一点），多报一栏当地人的名次和差几秒。
// node tools/drive/race.mjs <水平> [i/n 分片] [赛事号,赛事号] [车号] [改装 JSON]：指定车和改装时，对手强度按改装后的车级给。
import { world, motion, events, Race, buildCourse, coursePoint, STEP } from './island.mjs';
const [skill = '0.8', part = '0/1', only = '', carId = '', fitted = '{}'] = process.argv.slice(2), setup = JSON.parse(fitted);
const { gradeOf, rivalStrength } = await import('../../src/drive/parts.js');
const { SPECS } = await import('../../src/drive/specs.js');
const { lead, seat } = await import('../../src/game/locals.js');
const [pi, pn] = part.split('/').map(Number), sk = +skill, w = await world(), { ground } = w;
const wrap = (v) => Math.atan2(Math.sin(v), Math.cos(v));
const wild = ['cross', 'rally', 'expedition'];
// 每个级别拿玩家多半会开的车。
const pick = (e) => ({ D: 'D', C: wild.includes(e.type) ? 'C' : 'open', B: e.type === 'rally' ? 'awd' : wild.includes(e.type) ? 'B' : 'coupe', A: wild.includes(e.type) ? 'buggy' : 'gt', S: wild.includes(e.type) ? 'classic' : 'super' })[e.class];
let k = -1;
for (const e of events.events) {
  if (e.special || (only === 'elite' ? !e.elite : only && !only.split(',').includes(e.id))) continue;
  if (++k % pn !== pi) continue;
  const id = carId || pick(e), course = buildCourse(ground.roads, e), race = new Race(e, course, carId ? gradeOf(id, setup) : e.class), start = coursePoint(course, 0);
  if (carId) race.strength = rivalStrength(id, setup);
  if (e.rule === 'catch') race.stage();
  const local = process.env.LOCAL ? seat(race, { career: { duels: { [e.region]: { w: +process.env.LOCAL, l: 0 } } } }) : null;
  await w.focus(start.x, start.y);
  const m = motion(ground, id);
  m.build(setup);
  const reset = m.reset.bind(m);
  // 高级赛：冲出去一次，再到那儿就慢一点，过了再放开。
  let resets = 0, spun = 0, care = 1;
  m.reset = (...a) => { if (race.phase === 'running') { resets++; spun = Math.max(spun, course.progress); care *= .92; } reset(...a); };
  reset(start.x, start.y, Math.atan2(start.ux, start.uy));
  // 目标车速：曲率定过弯，再倒推刹车。
  const D = 5, n = Math.ceil(course.length / D) + 1, v = new Float64Array(n), q = {}, a = {}, b = {}, spec = m.core.spec, mu = spec.tire.mu * 1.2;
  const loose = (s) => e.points ? .5 * (spec.adapt[3] || 1) : s.edge.attr[2] ? .66 * (spec.adapt[1] || 1) : 1;
  // 高级赛的直道够长，车能跑多快就按多快。
  const top = e.points ? 27 * sk + 3 : e.elite ? SPECS[id][1] / 3.6 * Math.min(1, sk + .1) : 62 * Math.min(1, sk + .1);
  for (let i = 0; i < n; i++) {
    coursePoint(course, i * D, q); coursePoint(course, i * D - 9, a); coursePoint(course, i * D + 9, b);
    const turn = Math.abs(wrap(Math.atan2(b.ux, b.uy) - Math.atan2(a.ux, a.uy)));
    v[i] = Math.min(top, Math.sqrt(mu * loose(course.parts[q.index].s) * 7.85 * sk * 18 / Math.max(.02, turn)), q.half < 2 ? 32 * sk : 99);
  }
  for (let i = n - 2; i >= 0; i--) {
    coursePoint(course, i * D, q);
    v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * D * mu * loose(course.parts[q.index].s) * 6.1 * sk));
  }
  let fast = 0, drop = 0; const seen = new Set();
  let t = 0, stuck = 0, sx = start.x, sy = start.y;
  race.count = 0;
  while (race.phase !== 'result' && t < e.medals[0] * 2) {
    if (Math.hypot(m.x - sx, m.y - sy) > 200) { await w.focus(m.x, m.y); sx = m.x; sy = m.y; }
    const s = course.progress, look = Math.max(6, Math.min(26, 4 + Math.abs(m.speed) * .45));
    coursePoint(course, s + look, q);
    const err = wrap(Math.atan2(q.x - m.x, q.y - m.y) - m.heading);
    // 前面是陡坡往下：看得见，先松一点。原来的赛事照旧。
    if (e.elite) { coursePoint(course, s + 45, a); drop = Math.max(0, (m.h - ground.contact(a.x, a.y).h) / 45 - .06); }
    const target = Math.min(v[Math.min(n - 1, Math.floor((s + Math.abs(m.speed) * .12) / D))] * (1 - Math.min(.3, drop * 1.8)) * (e.elite && s < spun + 150 ? care : 1), Math.abs(err) > 1 ? 5 : 99);
    if (s > spun + 150) care = 1;
    stuck = Math.abs(m.speed) < .7 ? stuck + STEP : 0;
    if (stuck > 6) { race.rescue(m); stuck = 0; }
    m.step(STEP, { pilot: true, steer: Math.max(-1, Math.min(1, Math.atan(5.4 * Math.sin(err) / look) / .53)), gas: Math.max(0, Math.min(1, (target - m.speed) / 1.5)), brake: Math.max(0, Math.min(1, (m.speed - target) / 3)) });
    race.step(STEP, m, {});
    t += STEP;
    fast = Math.max(fast, m.speed);
    for (const d of race.ai) if (d.meters < course.progress) seen.add(d);
  }
  const T = race.elapsed, medal = race.phase !== 'result' ? '未完' : race.dropout ? '出局' : T <= e.medals[2] ? '金' : T <= e.medals[1] ? '银' : T <= e.medals[0] ? '铜' : '无';
  console.log([sk, e.type, e.class, id, medal, '名次', race.rank + '/' + race.fieldSize, '÷金', (T / e.medals[2]).toFixed(2), '复位', resets, ...(e.elite ? ['用时', T.toFixed(1), '线', e.medals.join('/'), '最高', (fast * 3.6).toFixed(0), race.dropout ? '出局' : '', '超车', seen.size] : []), e.id, ...(local ? [local.name, '第' + (race.grid.filter((d) => d !== local && (d === race.auto ? lead(race, local) > 0 : (d.finish || Infinity) < (local.finish || Infinity) || (!local.finish && !d.finish && d.meters > local.meters))).length + 1), '晚', lead(race, local).toFixed(1) + ' 秒'] : [])].join(' '));
}
process.exit(0);
