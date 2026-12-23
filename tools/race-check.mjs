// 比赛的检查：熔岩第一道、越野线、对手守不守自己车的本事、杯赛限车、极光、旧成绩作废、首赛。node tools/race-check.mjs，约一分钟。
import { spawnSync } from 'node:child_process';
import { drive, events, island } from './play-lib.mjs';
const { Race, GLOW, entrants } = await import('../src/game/race.js');
const { buildCourse, coursePoint } = await import('../src/game/course.js');
const { won } = await import('../src/game/career.js');
const { newProgress, retire, settleRace, PHYS } = await import('../src/game/progress.js');
const { weekOf } = await import('../src/game/week.js');
const { LEVEL, FIELD } = await import('../src/game/rivals.js');
const { SPECS } = await import('../src/drive/specs.js');
const { motion, plain, run, STEP } = await import('./drive/island.mjs');
let failed = 0, passed = 0;
const ok = (name, good, note = '') => { good ? passed++ : failed++; if (!good) console.log('不过  ' + name + (note !== '' ? '：' + note : '')); };
const { ground } = await island(), all = events.events, by = (id) => all.find((e) => e.id === id);
const make = (e, level) => new Race(e, buildCourse(ground.roads, e), e.class, level);

// ===== 越野线 =====
const lines = spawnSync(process.execPath, [new URL('./race-lines.mjs', import.meta.url).pathname, '--check'], { encoding: 'utf8' });
ok('五场越野的线是干的、离房子够远', lines.status === 0, lines.stdout.trim());
for (const e of all.filter((e) => e.points)) ok('发车点在线头上 ' + e.id, Math.hypot(e.start[0] - e.points[0][0], e.start[1] - e.points[0][1]) < 2);

// ===== 熔岩：Jimny、水平 0.6、路中间 =====
ok('第一道封口在三百米以后', make(by('lava')).closures[0] >= 300);
for (const [car, skill] of [['D', 0.45], ['D', 0.6], ['C', 0.6], ['camper', 0.6], ['box', 0.6]]) {
  const r = await drive(by('lava'), { car, skill, lane: 0, limit: 0.2 });
  ok(`熔岩第一道过得去 ${car} ${skill}`, r.at > 340, r.at);
}

for (const [car, skill] of [['D', 0.45], ['D', 0.6]]) {
  const r = await drive(by('lava'), { car, skill });
  ok(`熔岩整场靠右能跑完，有铜牌 ${car} ${skill}`, r.ok && r.medal >= 1, r.at + ' ' + r.medal);
}

// ===== 对手只用自己车的本事 =====
const own = {};
const real = (id) => {
  if (own[id]) return own[id];
  const m = motion(plain(0), id); let t = 0, at = 20;
  m.reset(500000, 492000, 0);
  run(m, 20, () => { t += STEP; if (m.speed * 3.6 >= 50) at = Math.min(at, t); return { pilot: true, gas: 1 }; });
  return (own[id] = at);
};
for (const id of Object.keys(FIELD)) for (const e of all.filter((e) => e.type === id && !e.elite)) {
  const r = make(e, 'hard'), to = [], top = r.ai.map(() => 0);
  r.count = 0; r.strength = 1.2;
  const car = { x: 0, y: 0, heading: 0, speed: 0, vx: 0, vy: 0 };
  for (let t = 0; t < 40; t += 1 / 30) { r.step(1 / 30, car, { autopilot: true }); r.ai.forEach((d, i) => { top[i] = Math.max(top[i], d.speed); if (d.speed * 3.6 >= 50) to[i] ??= t; }); }
  r.ai.forEach((d, i) => { ok(`起步不比真车快 ${e.id} ${d.model}`, (to[i] ?? 99) >= real(d.model) - 0.15, to[i]); ok(`不超极速 ${e.id} ${d.model}`, top[i] * 3.6 <= SPECS[d.model][1]); });
}
ok('难度三档依次变快', LEVEL.easy < LEVEL.normal && LEVEL.normal < LEVEL.hard);

// ===== 杯赛 =====
let swapped = 0;
for (let i = 0; i < 80; i++) { const w = weekOf(i); for (const e of w.races) { const r = make(e), was = r.ai.map((d) => d.model).join(); r.only(w.rule.fits); swapped += was !== r.ai.map((d) => d.model).join(); ok(`第 ${i} 周 ${w.rule.name} ${e.id} 对手合规矩`, r.ai.every((d) => w.rule.fits(d.model)), r.ai.map((d) => d.model).join()); } }
ok('确实有要换车的场次', swapped > 0);
ok('平时的阵容没动', make(by('road-04')).ai.map((d) => d.model).sort().join() === entrants.C.slice().sort().join());

// ===== 极光、沙尘 =====
{
  const cap = (special, medal, success = true) => won({ success, fieldSize: 1, ai: [], medal, rank: 1, event: { special } });
  ok('计时的压轴铜牌就过，没到铜牌、没跑完不过', ['aurora', 'storm', 'lava', 'sunset'].every((s) => cap(s, 1) && !cap(s, 0) && !cap(s, 1, false)));
  const run = (combo) => { const r = make(by('aurora')), car = {}; for (let i = 0; i < 30 * 900 && r.phase !== 'result'; i++) r.step(1 / 30, car, { autopilot: true, combo }); return r; };
  const dark = run(0), mid = run(1.25), bright = run(2);
  ok('没连段是铜牌，算跑完', dark.success && dark.medal === 1, dark.medal);
  ok('一直挂着小连段是银牌', mid.medal === 2, mid.glow);
  ok('大连段是金牌', bright.medal === 3, bright.glow);
  ok('亮度线从低到高', GLOW[0] < GLOW[1]);
}

// ===== 赛道挪过的，旧成绩不比 =====
{
  const p = newProgress(), e = by('cross-03'), other = by('cross-01');
  for (const v of [e, other]) { p.finishes[v.id] = { seconds: 100, phys: PHYS, medal: 3, place: 1 }; p.ghosts[v.id] = { step: 2, points: [0, 0] }; }
  retire(p, all);
  ok('旧用时作废，奖牌留着', p.finishes[e.id].phys === 0 && p.finishes[e.id].medal === 3 && p.finishes[e.id].place === 1 && !p.ghosts[e.id]);
  ok('没挪过的不动', p.finishes[other.id].phys === PHYS && !!p.ghosts[other.id]);
  const got = settleRace(p, e, 300, 2, 1, true);
  ok('新跑的算个人最佳，奖牌不降', got.pb && p.finishes[e.id].seconds === 300 && p.finishes[e.id].medal === 3 && p.finishes[e.id].phys === PHYS);
  retire(p, all);
  ok('再读一次不重复作废', p.finishes[e.id].phys === PHYS);
  ok('只有五场挪过', all.filter((v) => v.rev).map((v) => v.id).join() === 'cross-02,cross-03,cross-06,cross-08,cross-09');
}

// ===== 牌线和首赛 =====
for (const e of all) ok('铜银金依次变快 ' + e.id, e.medals[0] > e.medals[1] && e.medals[1] > e.medals[2]);
for (const level of ['easy', 'normal']) { const r = await drive(by('road-01'), { car: 'D', skill: 0.45, level, met: 0 }); ok('首赛水平 0.45 拿第一 ' + level, r.ok && r.rank === 1, r.rank + ' ' + r.first); }
console.log(failed ? failed + ' 项不过' : passed + ' 项全过');
process.exit(failed ? 1 : 0);
