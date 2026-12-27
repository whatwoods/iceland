// 让每台车经过听者，检查可听范围、换挡滞环、转速与完赛滑行。
import assert from 'node:assert/strict';
import { createNear } from '../src/audio/near.js';
import { makeSpec } from '../src/drive/specs.js';
import garage from '../src/generated/garage.js';
import { OX, OY } from '../src/drive/terrain.js';
const near = createNear(), dt = 1 / 60;
const pose = { x: OX + 3, y: OY, ux: 0, uy: 1 };
const d = { pose, speed: 0 };
const race = { ai: [d] };
const step = () => near.update(dt, OX, OY, race, []);
let shifts = 0, sounds = 0;
for (const [id, data] of Object.entries(garage)) {
  const car = makeSpec(id, data.hubs);
  d.model = id;
  d.speed = 0;
  const [entry] = step();
  assert.equal(entry.tel.rpm, car.engine.electric ? 0 : car.engine.idle, id);
  if (car.engine.electric) { assert(!entry.spec); continue; }
  sounds++;
  assert.deepEqual(entry.spec.engine, car.engine, id);
  let gear = 0;
  for (let f = 0; f <= 1200; f++) {
    d.speed = f * .09;
    const [e] = step();
    assert.equal(e, entry);
    assert(e.tel.rpm >= car.engine.idle && e.tel.rpm <= car.engine.redline);
    assert(e.state.gear >= gear && e.state.gear <= gear + 1, id);
    if (e.state.gear > gear) shifts++;
    gear = e.state.gear;
  }
  assert.equal(gear, car.gearbox.ratios.length - 1, id);
  d.speed = 0;
  for (let i = 0; i < 120; i++) step();
  assert(Math.abs(entry.tel.rpm - car.engine.idle) < .1);
}
d.finish = 9;
assert.equal(step().length, 0);
race.rivalView = () => ({ ...pose, x: OX - 6, y: OY + 4 });
assert.equal(step()[0].body.x, -6);
assert.equal(step()[0].body.z, -4);
race.rivalView = () => null;
assert.equal(step().length, 0);
const v = { ...pose, speed: 18, target: 20, heavy: true };
const pass = () => near.update(dt, OX, OY, null, [v]);
assert(pass()[0].heavy);
v.electric = true;
assert(!pass()[0].spec);
v.x -= 150;
assert(!pass().length);
// 绘制先于声源激活。事件车辆有 model、meters，普通车流有 fade，尚无 cover 时两者都在等首帧。
const actor = { ...pose, speed: 0, model: 'D', meters: 350, flash: 1.6 };
const entry = () => near.update(dt, OX, OY, null, [actor])[0];
assert.equal(entry(), undefined, '路遇车辆还没画过');
actor.cover = 0;
assert.equal(entry(), undefined, '解码未完成，闪灯也不能占引擎声道');
actor.cover = .25;
actor.parked = true;
assert.equal(entry(), undefined, '停在路边的空车已熄火');
actor.parked = false;
const idle = entry();
assert.deepEqual(idle.spec.engine, makeSpec(actor.model, garage[actor.model].hubs).engine, '临时等候仍有实际车型的怠速');
assert.equal(idle.cover, .25);
actor.speed = actor.want = 18;
actor.cover = 1;
assert.equal(entry(), idle, '渐入期间不重建声道');
assert.equal(idle.cover, 1);
for (const [id,data] of Object.entries(garage)) {
  actor.model = id;
  const car = makeSpec(id, data.hubs), visitor = entry();
  assert.equal(visitor.model, id);
  if (car.engine.electric) assert.equal(visitor.spec, null, id);
  else assert.deepEqual(visitor.spec.engine, car.engine, '路遇车型 ' + id);
}
actor.model = 'ev';
const electric = entry();
assert.equal(electric.spec, null, '路遇电车不发出四缸声');
assert.equal(electric.body.vz, -18, '自己静止时仍保留另一台车的速度');
actor.cover = 0;
assert.equal(entry(), undefined, '完全淡出');
assert.equal(near.update(dt, OX, OY, null, [{ ...pose, speed: 18, fade: .02 }]).length, 0, '普通车流也要等首帧');
assert.equal(near.update(dt, OX, OY, null, [{ ...pose, id: 'D', cover: 1 }]).length, 0, '静态路旁车位没有速度与声源');
race.rivalView = () => ({ ...pose, fade: .32 });
assert.equal(step()[0].cover, .32);
race.rivalView = () => ({ ...pose, fade: 0 });
assert.equal(step().length, 0, '冲线后淡出');
console.log(Object.keys(garage).length, '台', sounds, '种引擎配置', shifts, '次升挡，电车、重型车、完赛滑行、路遇渐隐、停车熄火通过');
