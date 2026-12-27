// 实岛路网，固定速度与滑移。node tools/challenge-road-check.mjs
// 双向、分隔带、错向、倒带、老成绩和每周任务都用生产的判定与发奖。
import assert from 'node:assert/strict';
import graph from '../src/generated/roads.js';
import data from '../src/generated/events.js';
import { Roads } from '../src/world/roads.js';
import { roadDirection } from '../src/world/directions.js';
import { dropAt } from '../src/game/drop.js';
import { coursePoint } from '../src/game/course.js';
import { Challenges } from '../src/game/activities.js';
import { challengeMeter, challengeResult } from '../src/game/challenge-score.js';
import { newProgress } from '../src/game/progress.js';
import { bond, listen } from '../src/game/mastery.js';
import { EPOCH, clock, has, thisWeek, weekOf } from '../src/game/week.js';

const roads = new Roads();
for (const _ of roads.build(graph)) {}
const segments = data.challenges.filter((c) => c.length);
const car = { id: 'D', bank: [], slip: .33, speed: 27 };
function point(q, shift = 0) {
  car.x = q.x + q.uy * shift;
  car.y = q.y - q.ux * shift;
  car.heading = Math.atan2(q.ux, q.uy);
  car.vx = car.speed * q.ux;
  car.vy = car.speed * q.uy;
}
function go(trial, c, route, shift = 0, approach = null) {
  const enter = [];
  let done = 0;
  for (let d = 0; d < route.length + 1; d++) {
    const running = trial.active, n = trial.finished;
    point(coursePoint(route, d), shift);
    trial.step(1 / car.speed, car, [c], approach);
    if (!running && trial.active) enter.push(d);
    if (trial.finished !== n) done++;
  }
  return { enter, done };
}

const pair = new Challenges(newProgress(), () => {}, roads);
let two = 0, runs = 0, locked = 0;
for (const c of segments) {
  const q = dropAt(roads, c), line = pair.road(c, false), reverse = pair.road(c, true);
  // 以前 drift-22 两个门顺序与单行道相反，导航会绕 1307 米。
  assert(Math.abs(line.length - c.length) < 4, c.id + ' 门距 ' + line.length);
  assert(Math.abs(q.way.length - q.run - line.length) < 4, c.id + ' 助跑与门距');
  const oneway = line.parts.some((p) => roadDirection(p.s.edge.id));
  assert.equal(!!reverse, !oneway);
  if (oneway) {
    const test = new Challenges(newProgress(), () => assert.fail('逆行误领奖'), roads);
    const last = coursePoint(line, line.length);
    point({ ...last, ux: -last.ux, uy: -last.uy });
    test.step(.01, car, [c]);
    assert(!test.active && !test.meter(car, [c]));
    locked++;
  } else two++;
  for (const back of reverse ? [false, true] : [false]) {
    // 每次从真车道迎面穿过起点，沿外侧车道回头也要能计分。
    for (const shift of [-2, 0, 1.5, 2.5]) {
      const p = newProgress(), receipts = [];
      const trial = new Challenges(p, (...args) => receipts.push(args), roads);
      const { enter, done } = go(trial, c, back ? reverse : q.way, shift, back ? null : c.id);
      assert.equal(enter.length, 1, c.id + ' 开计次数');
      assert(Math.abs(enter[0] - (back ? 0 : q.run)) <= 10, c.id + ' 在邻近车道提前触发');
      assert.equal(done, 1, c.id + ' 结算次数');
      assert.equal(receipts.length, 1);
      assert(p.best[c.id].stars >= 2 && receipts[0][0].includes('★'));
      if (c.type === 'zone') assert.equal(p.best[c.id].score, car.speed * 3.6);
      assert.equal(Object.keys(p.best).length, 1);
      runs++;
    }
  }
}
assert.equal(runs, 428);
console.log('实路', segments.length, '段，双向', two, '段，单向', locked, '段，四条车辙', runs, '次，均只结一次');

const drift = segments.find((c) => c.id === 'drift-1'), forward = pair.road(drift, false), back = pair.road(drift, true);
for (const mode of ['停稳', '驶离', '回头', '复位', '原地刷分']) {
  const p = newProgress(), trial = new Challenges(p, () => assert.fail(mode), roads);
  const tick = (d, shift) => {
    point(coursePoint(forward, d), shift);
    trial.step(1 / 27, car, [drift]);
  };
  for (let d = 0; d < 101; d++) tick(d, 0);
  const earned = trial.active.score;
  if (mode === '停稳') car.speed = 0;
  if (mode === '复位') car.bank = [];
  for (let i = 0; i < 220; i++) {
    if (mode === '回头') tick(Math.max(10, 100 - i), 0);
    else tick(100, mode === '驶离' ? i : 0);
  }
  if (mode === '原地刷分') assert.equal(trial.active.score, earned);
  else assert(!trial.active, mode);
  assert(!p.best[drift.id]);
  car.speed = 27;
}

// 旧成绩可高于新制下的合法上限。两头都是同一个挑战，只发新增的星。
const p = newProgress(), rewards = [], trial = new Challenges(p, (a, b) => rewards.push([a, b]), roads);
p.best[drift.id] = { score: 2400, stars: 3 };
const week = thisWeek(p);
week.done = 0xffff;
const stop = listen({ car: () => car.id }), cash = p.money;
go(trial, drift, back);
assert.deepEqual(p.best[drift.id], { score: 2400, stars: 3 });
assert(rewards[0][1].includes('距纪录') && !rewards[0][1].includes('克朗'));
assert.equal(p.money, cash);
assert.equal(bond(p, car.id).points, 3);
point(coursePoint(forward, 0));
trial.step(.01, car, [drift]);
assert(!trial.active, '终点掉头不能立刻重领');

// 一次长倒带，播放头已退回触发圈 200 米外。
const speed = data.challenges.find((c) => c.type === 'speed'), q = new Challenges(newProgress(), () => {}, roads);
const before = q.capture();
function pass() {
  for (let d = -210; d <= 130; d++) {
    car.x = speed.start[0] + d;
    car.y = speed.start[1];
    q.step(1 / 27, car, [speed]);
  }
}
pass();
q.restore(car, before, before, 0);
pass();
assert.equal(q.finished, 1, '倒带后经过不能重复领熟练');
pass();
assert.equal(q.finished, 2, '正常折返仍可再试');
stop();

const now = clock.now;
try {
  let i = 0;
  while (i < 191 && !weekOf(i).spots.some((s) => s.item.id === drift.id)) i++;
  assert(i < 191);
  clock.now = () => EPOCH + i * 7 * 86400e3 + 3600e3;
  const save = newProgress(), w = thisWeek(save), n = weekOf(i).spots.findIndex((s) => s.item.id === drift.id);
  assert.equal(w.i, i);
  const twice = new Challenges(save, () => {}, roads);
  go(twice, drift, back);
  assert(has(w, 'spot', n));
  const paid = save.money, x = save.xp;
  twice.cancel();
  go(twice, drift, forward);
  assert.equal(twice.finished, 2);
  assert.equal(save.money, paid);
  assert.equal(save.xp, x);
  assert.equal(Object.keys(save.best).length, 1);
} finally { clock.now = now; }

for (const c of data.challenges) {
  const best = { score: c.stars[2], stars: 3 };
  for (const mile of [false, true]) {
    const record = challengeMeter(c, best, null, 95, mile);
    assert(record.name.includes('纪录') && !record.name.includes('NaN'));
    assert(challengeMeter(c, best, null, 98, mile, 2).name.includes('二星'));
    const short = challengeResult(c, c.stars[2] - .1, 2, best, 0, mile);
    const first = challengeResult(c, c.stars[1], 2, null, 733, mile);
    const pb = challengeResult(c, c.stars[2] + .1, 3, best, 0, mile);
    assert(short.name.includes('★★☆') && short.text.includes('距纪录'));
    assert(first.text.includes('三星') && first.text.includes('733 克朗'));
    assert(pb.text.includes('新纪录') && !pb.text.includes('克朗'));
    if (c.type === 'zone') assert(first.name.includes(mile ? 'mph' : 'km/h'));
    if (c.type === 'jump') assert(first.name.includes(mile ? '英尺' : '米'));
  }
}
console.log('中止、原地刷分、旧档双向、长倒带、周任务与', data.challenges.length, '处两套单位计分通过');

// 可选 --drive。驾驶内核实测隔离带、弯道、两处零助跑和测速，实岛无车流。
// 自动循迹只控制方向、油门与脚刹。另在漂移段按周期拉手刹以检查手动输入的得分。
if (process.argv.includes('--drive')) {
  const { world, pilot, motion, STEP, nav } = await import('./drive/island.mjs');
  const island = await world();
  const m = motion(island.ground, 'C');
  for (const id of ['drift-19', 'drift-21', 'drift-22', 'drift-23', 'drift-1', 'drift-3', 'drift-6', 'zone-1', 'zone-30']) {
    const c = segments.find((v) => v.id === id), q = dropAt(island.roads, c), route = q.way;
    await island.focus(...c.start);
    m.reset(q.x, q.y, q.angle);
    const run = new Challenges(newProgress(), () => {}, island.roads);
    let entered = -1;
    for (let i = 0; i < 100 / STEP && !run.finished; i++) {
      m.mark();
      const command = pilot(m, route);
      if (c.type === 'drift' && run.active && m.speed > 8 && i * STEP % 1.8 < .98)
        Object.assign(command, { pilot: false, hand: 1, analog: true, analogPedals: true });
      m.step(STEP, command);
      nav.follow(route, m.x, m.y);
      run.step(STEP, m, [c], c.id);
      if (entered < 0 && run.active) entered = route.progress;
    }
    const result = run.p.best[id];
    console.log(id, '助跑', Math.round(entered), '成绩', result?.score, '星级', result?.stars, '碰撞', m.collisions);
    assert(result?.stars >= 2 && Math.abs(entered - q.run) < 7 && !m.collisions, id);
  }
}
