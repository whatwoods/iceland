import fs from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import graph from '../src/generated/roads.js';
import data from '../src/generated/events.js';
import { Roads } from '../src/world/roads.js';
import { buildCourse, coursePoint } from '../src/game/course.js';
import { Race, advanceDriver, bodyOverlap } from '../src/game/race.js';
import { Challenges, Combo } from '../src/game/activities.js';
import { dailyBook, award, newProgress, settleRace, levelOf } from '../src/game/progress.js';
import { claimRelic } from '../src/game/discovery-models.js';
import { RoadSurvey } from '../src/game/road-survey.js';
import { validate, fresh } from '../src/store.js';
import { project } from '../src/world/projection.js';
import { ringStep } from '../src/game/ring.js';
import { waypoint } from '../src/world/itineraries.js';
import { trip } from '../src/world/navigation.js';
import { ringCoverage } from './m3-coverage.mjs';
import { roundaboutTraffic } from '../src/world/roundabout.js';
import { cars } from '../src/drivetrain.js';

const roads = new Roads();
for (const _ of roads.build(graph)) {
}
const sites = JSON.parse(fs.readFileSync('docs/data/landmarks.json'));
// 海拉入口有车辆并到等待中的巴士前面时，队首必须能进入环岛。
{
  const edge = roads.edges[17077];
  const segment = edge.segs.at(-1);
  const lane = roundaboutTraffic(roads);
  const bus = { s: segment, t: 0.2, dir: 1, length: 10.4 };
  const car = { hit: null, heading: Math.atan2(segment.dx, segment.dy) };
  lane.update(car, [bus]);
  car.hit = { s: segment, t: 0.85 };
  lane.update(car, [bus]);
  assert.equal(lane.limit(), Infinity);
  assert(Number.isFinite(bus.stopSpeed));
}

const result = { laps: [], races: [], showcases: [], challenges: [], economy: [], notes: [], errors: [] };
const verify = (ok, message) => {
  if (!ok) result.errors.push(message);
};
// 代驾不走真物理，和牌线、对手配速的尺子（tools/play-lib.mjs 的驾驶员）对不上：普通赛事的胜负和牌线只记下来，不算错。
// 真正的依据是 tools/race-tune.mjs 和 tools/play-race.mjs；名路没换尺子，照旧算错。
const note = (e, ok, message) => {
  if (e.elite) verify(ok, message);
  else if (!ok) result.notes.push(message);
};
function simulate(e, factor, win = true) {
  const course = buildCourse(roads, e),
    q = coursePoint(course, 0),
    race = new Race(e, course, e.class, 'normal');
  const car = {
    ...q,
    heading: Math.atan2(q.ux, q.uy),
    reset(x, y, h) {
      this.x = x;
      this.y = y;
      this.heading = h;
    },
  };
  race.auto.factor = factor;
  let minGap = Infinity,
    overlaps = 0,
    playerOverlaps = 0,
    packed = false,
    reverse = 0,
    previous = 0;
  const dt = 1 / 30;
  for (let i = 0; i < (e.length / 2 + 120) / dt && race.phase !== 'result'; i++) {
    race.step(dt, car, {
      autopilot: true,
      combo: win ? 2 : 0,
      hour: 18 + (1.3 * race.elapsed) / race.limit,
    });
    for (const a of race.ai) {
      if (!a.pose) continue;
      if (!a.finish && !race.auto.finish && bodyOverlap(a.pose,race.auto.pose)) playerOverlaps++;
      if (!packed && race.phase === 'running' && a.speed > 5) {
        const group = race.grid.filter(d => !d.finish && Math.abs(d.meters-a.meters) < a.speed);
        packed = group.length>=3 && group.some(d => d!==a && Math.abs(d.meters-a.meters)<3.5 && Math.abs(d.lane-a.lane)>2);
      }
      for (const b of race.ai)
        if (b.index > a.index && b.pose && !b.finish && !a.finish) {
          if (bodyOverlap(a.pose, b.pose)) overlaps++;
          minGap = Math.min(minGap, Math.hypot(a.pose.x - b.pose.x, a.pose.y - b.pose.y));
        }
    }
    if (race.auto.meters < previous - 10) reverse++;
    previous = race.auto.meters;
  }
  const time = race.elapsed;
  for (let i = 0; i < 120000 && race.ai.some((v) => !v.finish); i++) {
    for (const d of race.ai) advanceDriver(d, race, dt, null, race.ai);
    race.elapsed += dt;
  }
  const times = race.ai.map((a) => a.finish),
    stuck = race.ai.filter((a) => !a.finish || a.maxStopped > 15).length;
  return {
    time: +time.toFixed(1),
    rank: race.rank,
    medal: race.medal,
    success: race.success,
    finished: race.phase === 'result',
    min: times.length ? +Math.min(...times).toFixed(1) : null,
    max: times.length ? +Math.max(...times).toFixed(1) : null,
    minGap: Number.isFinite(minGap) ? +minGap.toFixed(2) : null,
    stuck,
    overlaps, playerOverlaps, packed,
    recovery: reverse,
  };
}
{
  const event = data.events.find(e => e.id === 'duel-01');
  for (const angle of [0, Math.PI / 2, Math.PI]) {
    const race = new Race(event, buildCourse(roads, event));
    race.phase = 'running';
    const q = race.ai[0].pose;
    const car = { x: q.x, y: q.y, heading: Math.atan2(q.ux, q.uy) + angle, speed: 20, vx: 1, vy: 1 };
    race.step(1 / 30, car);
    verify(car.impact > 0 && !bodyOverlap(race.auto.pose, race.ai[0].pose), '手动车接触未推离');
  }
}
for (const e of data.events) {
  const skilled = simulate(e, 1.18 + 0.035 * 'DCBAS'.indexOf(e.class));
  if (e.special) {
    const slow = simulate(e, e.special === 'aurora' ? 1.2 : 0.46, false);
    // 极光跑完就算过：不连段是铜牌，连段够亮才有金牌。
    if (e.special === 'aurora') {
      result.showcases.push({ id: e.id, time: skilled.time, win: skilled.medal === 3, lose: slow.medal === 1 });
      verify(skilled.success && skilled.medal === 3 && slow.success && slow.medal === 1, '奇景胜负 ' + e.id);
      continue;
    }
    result.showcases.push({ id: e.id, time:skilled.time, win: skilled.success, lose: slow.finished && !slow.success });
    if(e.special==='sunset') { const plain = simulate(e, 1).time; verify(plain>=240 && plain<=360,'日落时长'); };
    verify(skilled.success && slow.finished && !slow.success, '奇景胜负 ' + e.id);
  } else {
    const novice = simulate(e, 0.77);
    result.races.push({ id: e.id, ...skilled, novice: novice.time, medals: e.medals });
    verify(skilled.finished && !skilled.stuck && !skilled.recovery, '赛事未完成或折返 ' + e.id);
    note(e, skilled.rank===1 && skilled.medal===3, '熟练参照夺冠拿金 ' + e.id);
    verify(!skilled.playerOverlaps, '玩家车身重叠 ' + e.id);
    // 慢车容易在折角处挤成一团，也要查。
    verify(novice.finished && !novice.stuck && !novice.overlaps && !novice.playerOverlaps, '慢速参照堵死或重叠 ' + e.id);
    if (['road','circuit','cross'].includes(e.type)) verify(skilled.packed, '缺少并排车群 '+e.id);
    if (skilled.min !== null) note(e, e.medals[2] <= skilled.min, '金牌慢于最快对手 '+e.id);
    verify(!skilled.overlaps, 'AI 车身重叠 ' + e.id);
    verify(skilled.minGap === null || skilled.minGap >= 1.74, 'AI 车身中心过近 ' + e.id);
    note(e, novice.time <= e.medals[0] && skilled.time <= e.medals[2], '奖牌门槛 ' + e.id);
  }
}
const p = newProgress();
for (const c of data.challenges) {
  const ch = new Challenges(p, () => {}),
    [x, y] = c.start,
    [ex, ey] = c.end;
  const dt = 0.05,
    speed = 37,
    car = { x, y, air: false, slip: 0, speed };
  ch.step(dt, car, [c]);
  if (c.type === 'jump')
    for (let i = 0; i < 13; i++) {
      car.x += speed * dt;
      car.air = i < 12;
      ch.step(dt, car, [c]);
    }
  if (c.length) {
    const count = Math.ceil(c.length / (speed * dt));
    for (let i = 1; i <= count; i++) {
      car.x = x + ((ex - x) * i) / count;
      car.y = y + ((ey - y) * i) / count;
      car.slip = c.type === 'drift' ? 0.45 : 0;
      ch.step(dt, car, [c]);
    }
  }
  const stars = p.best[c.id]?.stars || 0;
  result.challenges.push([c.id, stars]);
  verify(stars === 3, '挑战 ' + c.id);
}
const ringPoints = [...data.events, ...data.challenges, ...data.camps]
  .map((o) => o.start)
  .concat(sites.map((s) => project(s.lat, s.lon)));
result.baseCoverage = ringCoverage(roads, ringPoints);
result.coverage = ringCoverage(roads, ringPoints.concat(data.surveys.map((s) => s.start)));
verify(!result.coverage.gaps.length, '环线存在空档');
const combo = new Combo();
combo.add('漂移', 160);
combo.step(4, { speed: 0 }, p);
assert.equal(combo.points, 0);
const journal = newProgress();
for (const day of ['2026-11-21', '2026-11-22']) {
  const tasks = dailyBook(journal, day).tasks;
  assert.equal(tasks.length, 1);
  for (const t of tasks) journal[t.key] += t.target;
  assert(dailyBook(journal, day).done);
  const paid = journal.money;
  dailyBook(journal, day);
  assert.equal(journal.money, paid);
}
assert.equal(journal.streak, 2);
dailyBook(journal, '2026-11-24');
assert.equal(journal.streak, 0);
// 从北部任意点起步，两种方向各跑一次，途中序列化后继续。
const loopStops = [
  [65.68, -18.09],
  [65.52, -19.37],
  [65.66, -20.28],
  [64.54, -21.91],
  [64.115, -21.8],
  [63.938, -21.004],
  [63.419, -19.005],
  [63.79, -18.037],
  [64.045, -16.18],
  [64.277, -15.21],
  [64.655, -14.29],
  [65.26, -14.4],
  [65.64, -16.91],
];
for (const direction of [loopStops, [...loopStops].reverse()]) {
  const stops = [...direction, direction[0]].map((ll) => waypoint(roads, [...ll, '1']));
  const route = trip(
    { links: roads.links.map((list) => list.filter(([edge]) => edge.attr[0] === '1')) },
    stops,
  );
  let traveler = newProgress();
  const start = Date.UTC(2026, 10, 21);
  let last = 0;
  for (let d = 0; d < route.length + 50; d += 50) {
    const sample = coursePoint(route, d),
      seg = route.parts[sample.index].s;
    ringStep(
      traveler,
      { ...sample, hit: { s: seg } },
      Math.max(0.00001, (Math.min(d, route.length) - last) / 1000),
      2,
      start + d * 40,
    );
    last = Math.min(d, route.length);
    if (d === 500000) traveler = JSON.parse(JSON.stringify(traveler));
  }
  verify(traveler.certificate?.km > 1150, '环岛证书');
  result.laps.push(traveler.certificate);
}
const legacy = { ...fresh(roads.edges.length), version: 1, car: 'C', at: [64, -21, 90] };
delete legacy.progress;
const legacyBits = Uint8Array.from(atob(legacy.visited), (c) => c.charCodeAt(0));
legacyBits[0] |= 1;
legacy.visited = btoa(Array.from(legacyBits, (v) => String.fromCharCode(v)).join(''));
const migrated = validate(legacy, roads.edges.length);
assert(migrated.progress.owned.includes('C'));
assert.deepEqual(migrated.at, legacy.at);
const inherited = new RoadSurvey(roads, data.collections, migrated.progress);
assert(inherited.driven(roads.edges[0], roads.edges[0].length * 0.75));
const save = fresh(roads.edges.length),
  survey = new RoadSurvey(roads, data.collections, save.progress);
survey.bits.fill(255);
save.progress.coverage = survey.serialize();
save.progress.best = p.best;
save.progress.discoveries = [...sites, ...data.surveys].map((s) => s.id);
save.progress.owned = Object.keys(cars);
for (const e of data.events) {
  settleRace(save.progress, e, 200, 1, 3, true);
  if (e.type === 'rally')
    save.progress.ghosts[e.id] = {
      step: 4,
      points: Array.from({ length: 960 }, (_, i) => (i % 2 ? 120 : i * 40)),
    };
}
save.progress.feats = { got: { 'road-km': 3 }, n: {}, last: [], fresh: [], wait: [] };
save.progress.roads = data.collections.map((r) => r.id);
save.progress.camps = data.camps.map((c) => c.id);
for (const s of sites) if (s.kind === 'relic') claimRelic(save.progress, s.id);
save.progress.certificate = result.laps[0];
for (const id of save.progress.owned)
  save.progress.setup[id] = {
    power: 3,
    lift: 2,
    tyres: 2,
    finish: 2,
    color: 11,
    stripe: 6,
    parts: {
      power: [0, 1, 2, 3],
      lift: [0, 1, 2],
      tyres: [0, 1, 2],
      finish: [0, 1, 2],
      color: Array.from({ length: 12 }, (_, i) => i),
      stripe: [0, 1, 2, 3, 4, 5, 6],
    },
  };
const stored = JSON.stringify(save);
assert.deepEqual(validate(JSON.parse(stored), roads.edges.length), save);
result.saveBytes = Buffer.byteLength(stored);
verify(result.saveBytes <= 200000, '存档体积');
const player = newProgress();
const firstAprice = Math.min(...Object.values(cars).filter((c) => c.source === 'shop' && c.grade === 'A').map((c) => c.price));
let firstA = null;
for (let minute = 1; minute <= 1200; minute++) {
  if (minute % 5 === 0) award(player, 'road', 1);
  if (minute % 4 === 0 && minute <= 600) {
    const n = minute / 4;
    award(player, n <= 60 ? 'speed' : n <= 90 ? 'jump' : n <= 120 ? 'zone' : 'drift');
  } else if (minute > 600 && minute % 12 === 0) award(player, 'rally', 0.75);
  if (minute % 12 === 0) award(player, minute % 24 === 0 && minute <= 960 ? 'sight' : 'roadBook');
  player.xp += 18;
  if (!firstA && player.money >= firstAprice) firstA = minute;
  if (minute === 15 || minute % 60 === 0)
    result.economy.push({ minute, money: player.money, xp: player.xp, level: levelOf(player.xp) });
}
result.firstA = firstA;
assert.equal(result.races.length, 48 + data.events.filter((e) => e.elite).length);
assert.equal(result.showcases.length, 6);
assert.equal(result.challenges.length, 150);
assert.equal(data.camps.length, 8);
assert.equal(data.collections.length, 120);
fs.mkdirSync('data-raw', { recursive: true });
fs.writeFileSync('data-raw/m3-check.json', JSON.stringify(result, null, 2));
console.log({
  races: result.races.length,
  challenges: result.challenges.length,
  showcases: result.showcases,
  firstA,
  saveBytes: result.saveBytes,
  errors: result.errors,
});
if (result.errors.length) process.exitCode = 1;

if (!result.errors.length && !process.argv.includes('--simulate')) {
  const online = async () => {
    try {
      return (await fetch('http://127.0.0.1:' + (process.env.LONGROAD_PORT || '5351') + '/dist/index.html')).ok;
    } catch {
      return false;
    }
  };
  let server;
  try {
    if (!process.argv.includes('--reuse-build')) execFileSync('pnpm', ['build'], { stdio: 'inherit' });
    if (!(await online())) {
      server = spawn('pnpm', ['dev', '--port', (process.env.LONGROAD_PORT || '5351'), '--strictPort'], { stdio: 'ignore' });
      for (let i = 0; i < 80 && !(await online()); i++) await new Promise((r) => setTimeout(r, 100));
      if (!(await online())) throw Error((process.env.LONGROAD_PORT || '5351') + ' 开发服务器不可用');
    }
    const all = process.argv.includes('--all');
    execFileSync(process.execPath, ['tools/m3-play.mjs', ...(all ? [] : ['portrait', 'only=intro'])], {
      stdio: 'inherit',
    });
    if (all)
      for (const script of ['tools/m3-drive-check.mjs', 'tools/m3-perf.mjs'])
        execFileSync(process.execPath, [script], { stdio: 'inherit' });
  } finally {
    server?.kill();
  }
}
