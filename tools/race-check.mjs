// 比赛的检查：熔岩第一道、越野线、对手守不守自己车的本事、杯赛限车、极光、旧成绩作废、首赛。node tools/race-check.mjs，约一分钟。
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { drive, events, island } from './play-lib.mjs';
const { Race, GLOW, bounds, bodyOverlap } = await import('../src/game/race.js');
const { buildCourse, coursePoint } = await import('../src/game/course.js');
const { won } = await import('../src/game/career.js');
const { newProgress, retire, settleRace, PHYS } = await import('../src/game/progress.js');
const { weekOf } = await import('../src/game/week.js');
const { LEVEL, FIELD, pull } = await import('../src/game/rivals.js');
const { seat } = await import('../src/game/locals.js');
const { cars } = await import('../src/drivetrain.js');
const { SPECS } = await import('../src/drive/specs.js');
const { motion, plain, run, STEP } = await import('./drive/island.mjs');
let failed = 0, passed = 0;
const ok = (name, good, note = '') => { good ? passed++ : failed++; if (!good) console.log('不过  ' + name + (note !== '' ? '：' + note : '')); };
const { ground } = await island(), all = events.events, by = (id) => all.find((e) => e.id === id);
const make = (e, level) => new Race(e, buildCourse(ground.roads, e), e.class, level);

// ===== 阵容：和游戏一样，先排阵容再请当地人入场。静音海岸是指定同款赛。 =====
const seen = new Set(), ids = Object.keys(cars), ordinary = new Map();
function grid(r, label) {
  const models = r.grid.map((d) => d.model);
  ok('至少四种车身 ' + label, new Set(models).size >= 4, models);
  ok('发车时车身分开 ' + label, r.grid.every((a, i) => r.grid.slice(i + 1).every((b) => !bodyOverlap(a.pose, b.pose))), models);
}
for (const e of all) {
  const r = make(e);
  if (!e.elite && !e.special && r.ai.length) ordinary.set(e, r.ai.map(d => d.model).join());
  seat(r, newProgress());
  const models = r.ai.map((d) => d.model);
  for (const id of models) seen.add(id);
  if (e.id === 'elite-03') ok('静音海岸只开电车', models.every((id) => id === 'ev'));
  else ok('对手车型不重样 ' + e.id, new Set(models).size === models.length, models);
  if (models.length < 3 || e.id === 'elite-03') continue;
  if (e.elite) grid(r, e.id);
  else for (const id of ids) for (const won of [0, 1]) {
    const race = new Race(e, r.course, cars[id].grade, 'normal', null, id);
    seat(race, { career: { duels: { [e.region]: { w: won } } } });
    const label = e.id + ' ' + id + ' 已赢 ' + won, line = race.ai.map(d => d.model);
    grid(race, label);
    ok('有同级对手 ' + label, line.some(model => cars[model].grade === e.class), line);
    if (e.type === 'cross') ok('穿越只开砂石或越野车 ' + label, line.every(model => cars[model].discipline !== 'road'), line);
    else if (!e.intro) ok('公路、环赛越野车至多两台 ' + label, line.filter(model => cars[model].discipline === 'offroad').length <= 2, line);
  }
}
for (const id of ids) {
  ok('能在赛事里见到 ' + id, seen.has(id));
  ok('车身和物理都有数据 ' + id, bounds[id]?.width > 0 && bounds[id]?.length > 0 && !!SPECS[id]);
}
console.log('全岛赛事中可见 ' + seen.size + '/' + ids.length + ' 款对手车');

// ===== 接触时仍分开车身，冲击看两台车在碰撞方向上接近得有多快。 =====
function touch(dx, dy, vx, vy, impact = 0) {
  const r = new Race(by('duel-01'), buildCourse(null, { points: [[0, 0], [5000, 0]] }));
  r.phase = 'running';
  const q = r.ai[0].pose, car = { x: q.x + dx, y: q.y + dy, heading: Math.PI / 2, speed: Math.hypot(vx, vy), vx, vy, impact };
  r.step(1 / 30, car);
  ok('接触后车身分开', !bodyOverlap(r.auto.pose, r.ai[0].pose));
  return car.impact;
}
const brush = touch(0, 1, 20, 0);
ok('并排轻擦算接触但不断连段', brush > 0.12 && brush < 0.48, brush);
ok('追尾和横撞仍断连段', touch(-3, 0, 22, 0) > 0.48 && touch(0, 1, 2, -11) > 0.48);
ok('同帧轻擦不能冲掉之前的重撞', touch(0, 1, 20, 0, 0.9) >= 0.9);

// ===== 越野线 =====
const wild = all.filter(e => e.points);
const lines = spawnSync(process.execPath, [fileURLToPath(new URL('./race-lines.mjs', import.meta.url)), '--check', wild.map(e => e.id).join(',')], { encoding: 'utf8' });
ok('所有越野线无深水、房屋和过陡横坡', lines.status === 0, lines.stdout.trim());
for (const e of wild) ok('发车点在线头上 ' + e.id, Math.hypot(e.start[0] - e.points[0][0], e.start[1] - e.points[0][1]) < 2);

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
const flat = make(by('road-04'));
for (const id of ids) {
  const d = { model: id, speed: 0, q: { index: 0 } };
  let t = 0;
  while (d.speed * 3.6 < 50 && t < 30) {
    d.speed += pull(d, flat) / 30;
    t += 1 / 30;
  }
  ok('每款对手车起步受实测数据约束 ' + id, t < 30 && t >= real(id) - 0.15, t);
}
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
for (let i = 0; i < 191; i++) {
  const w = weekOf(i), eligible = ids.filter(w.rule.fits);
  ok('杯赛可凑齐四台 ' + w.rule.name, eligible.length >= 4);
  for (const e of w.races) {
    const key = i + ' ' + w.rule.name + ' ' + e.id;
    const course = buildCourse(ground.roads, e);
    for (const id of eligible) {
      const r = new Race(e, course, cars[id].grade, 'normal', null, id), was = r.ai.map((d) => d.model).join();
      r.only(w.rule.fits);
      swapped += was !== r.ai.map((d) => d.model).join();
      ok('杯赛对手合规 ' + key, r.ai.every((d) => w.rule.fits(d.model)), r.ai.map((d) => d.model));
      grid(r, key + ' ' + id);
    }
  }
}
ok('确实有要换车的场次', swapped > 0);
// 普通场按赛道、级别和地形选车。逐场比对参加杯赛之前的出场次序，避免限车规则污染普通阵容。
for (const [e, models] of ordinary)
  ok('杯赛后普通阵容不变 ' + e.id, make(e).ai.map(d => d.model).join() === models);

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
  ok('只有六场挪过', all.filter((v) => v.rev).map((v) => v.id).join() === 'cross-02,cross-03,cross-04,cross-06,cross-08,cross-09');
}

// ===== 牌线和首赛 =====
for (const e of all) ok('铜银金依次变快 ' + e.id, e.medals[0] > e.medals[1] && e.medals[1] > e.medals[2]);
for (const level of ['easy', 'normal']) { const r = await drive(by('road-01'), { car: 'D', skill: 0.45, level, met: 0 }); ok('首赛水平 0.45 拿第一 ' + level, r.ok && r.rank === 1, r.rank + ' ' + r.first); }
console.log(failed ? failed + ' 项不过' : passed + ' 项全过');
process.exit(failed ? 1 : 0);
