// node tools/drive/impact-combo.mjs。用真实驾驶内核验证首触、碰撞余震和连段结算。
import assert from 'node:assert/strict';
import { motion, plain, STEP, OX, OY, cars } from './island.mjs';
import { createObstacles } from '../../src/core/collide.js';
import { Combo, tricks } from '../../src/game/activities.js';
import { bond, GAIN, listen, NONE } from '../../src/game/mastery.js';
import { newProgress } from '../../src/game/progress.js';
import { rewinder } from '../../src/game/rewind.js';
import { on } from '../../src/game/bus.js';

function drive(id = 'D', speed = 22, angle = 0) {
  const car = motion(plain(0), id), combo = new Combo(), p = newProgress(id);
  car.reset(OX, OY, angle);
  car.settle(OX, OY, angle, speed);
  const set = car.set = createObstacles();
  function tick(n, tape) {
    for (let i = 0; i < n; i++) {
      car.mark();
      car.step(STEP, { gas: 0, brake: 0, steer: 0 });
      combo.step(STEP, car, p);
      tape?.record(STEP, car, null, combo);
    }
  }
  return { car, combo, p, set, tick };
}

for (const id of Object.keys(cars)) {
  const { combo, set, tick } = drive(id);
  set.breakaway(0, -7, .075, 4, { propMaterial: 'plastic' });
  set.breakaway(0, -11, .06, 18, { propMaterial: 'metal' });
  set.breakawayBox(0, -15, 4.1, .1, 16, { propMaterial: 'wood' });
  tick(44);
  assert(set.props.every(p => p.released), id);
  assert.deepEqual(combo.kinds, { 撞飞: 2, 横扫: 1 }, id);
  assert.equal(combo.points, 100 + 125 + 300, id);
  assert.equal(combo.multiplier, 1.5);
  assert.equal(combo.bonus.points, 525);
  assert.equal(combo.bonus.kind, '横扫');
}
console.log(Object.keys(cars).length, '台车连撞反光桩、路牌杆、围栏，均为 525 分 ×1.5 档');

{
  const { car, combo, set, p, tick } = drive();
  const stop = listen({ car: () => car.id });
  const bank = [], off = on('chain', event => bank.push(event));
  for (let i = 0; i < 30; i++) set.breakaway(0, -7 - i * 4, .06, 4, { propMaterial: 'wood' });
  tick(400);
  assert(set.props.every(p => p.released));
  assert.equal(bank.length, 1);
  assert.equal(p.topChain, 525);
  assert.equal(p.xp, Math.ceil(525 / 22));
  assert.equal(bond(p, car.id).points, GAIN.chain(525));
  assert.equal(combo.points, 0, '长围栏不能在入账后接着刷');
  assert.deepEqual(bank[0].kinds, { 撞飞: 2, 横扫: 1 });
  tick(70);
  set.breakaway(0, OY - car.y - 5, .075, 4, { propMaterial: 'plastic' });
  tick(19);
  assert.equal(combo.points, 100, '离开后再撞新桩');
  off(); stop();
}

for (const material of ['rail', 'concrete', 'post', 'car']) {
  const { combo, set, tick } = drive('D', 22, material === 'post' ? .03 : .06);
  if (material === 'post') set.post(1.275, -10, .18, { material });
  else set.wall(1.45, 8, 1.45, -160, { material });
  tick(80);
  assert.equal(combo.points, material === 'car' ? 0 : 75, material);
}
{
  const { combo, set, tick } = drive('D', 2);
  set.breakaway(0, -2.5, .075, 4, { propMaterial: 'plastic' });
  tick(60);
  assert.equal(set.props[0].released, true);
  assert.equal(combo.points, 0);
}
for (const guard of [0, 1]) {
  const { combo, set, tick } = drive();
  combo.perks = { ...NONE, guard };
  set.breakaway(0, -6, .075, 4, { propMaterial: 'plastic' });
  set.post(0, -12, .25, { material: 'post' });
  tick(45);
  assert.equal(combo.points, guard ? 100 : 0, '重撞按天赋保分，不能额外得分');
  assert.equal(combo.saved, guard);
}
console.log('整排围栏、经验和熟练入账、擦边、低速、重撞和保护天赋通过');

{
  const { car, combo, p } = drive();
  const tel = car.core.tel;
  car.hit = true;
  const contact = () => ({ prop: true, first: true, closing: 18, material: 'plastic' });
  combo.add(tricks.drift, 40);
  tel.contacts.push(contact(), contact());
  combo.step(STEP, car, p);
  assert.equal(combo.points, 40 + 125 + 150);
  assert.equal(combo.bonus.points, 275);
  combo.step(STEP, car, p);
  assert.equal(combo.points, 315, '同一物理步只能读取一次');
  tel.contacts.length = 0;
  combo.step(2.6, car, p);
  tel.contacts.push(contact());
  combo.step(STEP, car, p);
  assert.equal(combo.kind, '撞飞', '间隔太久不能横扫');
  tel.contacts.length = 0;
  for (let i = 0; i < 350; i++) {
    tel.contacts[0] = { material: 'rail', first: true, closing: 1, slip: 19 };
    combo.step(STEP, car, p);
  }
  assert.equal(combo.points, 0, '持续擦过接缝不能跨结算重复算');
  assert.equal(p.xp, Math.ceil((315 + 175 + 150) / 22));
}
{
  const { car, combo, set, p, tick } = drive();
  const tape = rewinder();
  for (const z of [-12, -22, -43]) set.breakaway(0, z, .075, 4, { propMaterial: 'plastic' });
  tick(135, tape);
  assert.equal(combo.points, 525);
  function back() {
    assert(tape.start(car, null, combo));
    for (let i = 0; i < 10; i++) tape.play(.04, true, car);
    tape.finish(car, null, combo);
  }
  back();
  assert.equal(combo.points, 225);
  assert.deepEqual(combo.kinds, { 撞飞: 2 });
  assert.equal(combo.bonus, null);
  car.set = set;
  tick(50, tape);
  assert.equal(combo.points, 225, '已倒伏的第三件不能再得分');
  set.breakaway(0, OY - car.y - 6, .075, 4, { propMaterial: 'plastic' });
  tick(23, tape);
  assert.equal(combo.kind, '横扫');
  assert.equal(combo.points, 525);
  tick(215, tape);
  assert.equal(p.xp, 24);
  back();
  assert.equal(combo.points, 0, '已入账的连段不能倒带领两次');
  tick(65);
  assert.equal(p.xp, 24);
}
console.log('同一步多件、过期、护栏接缝、倒带恢复和防重复入账通过');
