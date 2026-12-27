// 路边挑战和倒带必须用同一根时间轴。node tools/challenge-rewind-check.mjs
// 真实录带、运动对象、计奖，固定速度和滑移输入便于与不倒带的分数逐项核对。
import assert from 'node:assert/strict';
import { motion, plain, STEP, OX, OY } from './drive/island.mjs';
import { rewinder } from '../src/game/rewind.js';
import { Challenges, Combo } from '../src/game/activities.js';
import { newProgress, PHYS, settleRace } from '../src/game/progress.js';
import data from '../src/generated/events.js';

const car = motion(plain(0), 'D'), speed = 42;
const same = (a, b) => assert(Math.abs(a - b) < 1e-6, a + ' ≠ ' + b);
function run(type, rewind) {
  const tape = rewinder(), p = newProgress(), combo = new Combo();
  let paid = 0;
  const trial = new Challenges(p, () => paid++);
  combo.challenges = trial;
  const base = data.challenges.find((o) => o.type === type);
  const c = { ...base, start: [OX, OY], end: [OX, OY + base.length] };
  car.reset(OX, OY, 0);
  let i = type === 'speed' ? -60 : 0;
  function tick() {
    Object.assign(car, { y: OY + i * STEP * speed, speed, air: type === 'jump' && i > 0 && i < 60, slip: .38 });
    trial.step(STEP, car, [c]);
    tape.record(STEP, car, null, combo);
    i++;
  }
  function back(quick) {
    const time = trial.active?.time || 0;
    assert(tape.start(car, null, combo));
    if (quick) tape.play(.3125, true, car);
    else for (let j = 0; j < 100 && !tape.play(.05, false, car); j++) {}
    const seconds = tape.back;
    tape.finish(car, null, combo);
    i -= Math.round(seconds / STEP);
    if (trial.active) {
      same(trial.active.time, time - seconds);
      if (type === 'jump') same(trial.active.air, (time - seconds) * speed);
      if (type === 'drift') same(trial.active.score, (time - seconds) * speed * .38 * 6);
    }
  }
  if (rewind && type !== 'speed') {
    const jump = type === 'jump';
    for (let n = 0; n < (jump ? 52 : 217); n++) tick();
    assert(trial.active && !paid);
    back(jump);
    assert(trial.active && !paid);
  }
  while (!paid && i < 1300) tick();
  assert.equal(paid, 1);
  const earned = { score: p.best[c.id], money: p.money, xp: p.xp };
  assert(earned.score.stars > 0);
  if (rewind) {
    // 倒回终点前，再开过一次。测速点要先开远，让正常的 80 米触发保护已经解除。
    for (let n = 0; n < (type === 'speed' ? 141 : 30); n++) tick();
    const stop = i;
    back(false);
    assert(!trial.active);
    while (i < stop) tick();
    assert.equal(paid, 1, type + ' 不应重复结算或加熟练度');
    assert.deepEqual({ score: p.best[c.id], money: p.money, xp: p.xp }, earned);
  }
  return earned;
}
for (const type of ['speed', 'zone', 'drift', 'jump']) {
  const a = run(type, false), b = run(type, true);
  assert.deepEqual(b, a);
  console.log(type, '不倒带与倒带重跑均为', b.score.score, '结算均为一次');
}

for (const c of data.challenges.filter((o) => o.type !== 'speed')) {
  const p = newProgress(), trial = new Challenges(p, () => assert.fail('复位误结算 ' + c.id));
  car.reset(...c.start, 0);
  car.settle(...c.start, 0, speed);
  trial.step(STEP, car, [c]);
  assert(trial.active);
  car.reset(...c.end, 0);
  trial.step(STEP, car, [c]);
  assert(!trial.active && !p.best[c.id]);
}

for (const event of data.events) {
  // 第一次用倒带拿金牌可解锁，之后干净成绩即使较慢也能成为 PB。
  const p = newProgress();
  const first = settleRace(p, event, 120, 1, 3, true, true);
  const f = () => p.finishes[event.id];
  assert(!first.pb && first.money > 0 && f().medal === 3 && f().phys !== PHYS);
  assert(settleRace(p, event, 150, 2, 2, true, false).pb);
  assert(!settleRace(p, event, 100, 1, 3, true, true).pb);
  assert(f().seconds === 150 && f().medal === 3 && f().place === 1 && f().phys === PHYS);
  assert(settleRace(p, event, 142, 1, 3, true, false).pb);
}
console.log('90 处复位不跨段，' + data.events.length + ' 场倒带正常发奖、只记干净用时');
