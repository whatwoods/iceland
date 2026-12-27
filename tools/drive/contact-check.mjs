// 用驾驶内核的真实四轮状态推进胎痕和抛料。车身轴变换用 Three 复算，避免自比自。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Group, Mesh, Vector3 } from 'three';
import { cars, motion, plain, OX, OY, STEP } from './island.mjs';
import { createSkid } from '../../src/gt/skid.js';
import { roadCars } from '../../src/world/road-cars.js';
import { carGeometry } from '../../src/fleet.js';

const close = (v, ref, eps = 1e-6) => assert.ok(Math.abs(v - ref) < eps, `${v} 应接近 ${ref}`);
const origin = new Vector3(), point = new Vector3(), forward = new Vector3();
let tested = 0, worst = 0;
const meshes = process.argv.includes('--mesh'), measured = new Map();
function wheelModels(id) {
  if (measured.has(id)) return measured.get(id);
  const b = fs.readFileSync(new URL('../../public/cars/' + id + '.bin', import.meta.url)), end = 4 + b.readUInt32LE();
  const iter = carGeometry({ id, ...JSON.parse(b.subarray(4, end)), stream: b.subarray(end) });
  let result;
  do result = iter.next(); while (!result.done);
  const { wheels, wheelGeo } = result.value, geo = wheelGeo.tyre;
  const pos = geo.attributes.position;
  let min = Infinity, max = -Infinity, radius = 0;
  for (let i = 0; i < pos.count; i++) {
    min = Math.min(min, pos.getX(i)); max = Math.max(max, pos.getX(i));
    radius = Math.max(radius, Math.hypot(pos.getY(i), pos.getZ(i)));
  }
  const values = wheels.map((w) => {
    const width = Math.abs(w.scale[0]) * (max - min);
    assert.ok(width > .12 && width < .58, id + ' 胎宽');
    close((max + min) * w.scale[0] * .5, 0, .002);
    // 轮心给的是承重半径，胎块最外沿允许少量压缩。
    close(radius * w.scale[1], w.R, .026);
    return { ...w, width, geo };
  });
  measured.set(id, values);
  return values;
}
function rig(id, surface, speed, slope = 0, wet = 0) {
  const m = motion(plain(surface, slope), id);
  m.reset(OX + 2, OY, 0);
  m.settle(m.x, m.y, m.heading, speed);
  m.finish = { brakeLamp: { value: 0 } };
  const body = new Group();
  m.wheels = m.hubs.map(([x, y, z], i) => {
    const pivot = new Group();
    body.add(pivot);
    if (meshes) {
      const w = wheelModels(id)[i], spin = new Group(), tyre = new Mesh(w.geo);
      spin.add(tyre); pivot.add(spin);
      tyre.scale.set(...w.scale);
      return { ...w, pivot, spin };
    }
    return { x, y, z, R: y, pivot, front: i < 2 };
  });
  let ox = OX, oy = OY;
  const u = { daylight: { value: 1 }, wetness: { value: wet }, keyDir: { value: new Vector3(0, 1, 0) } };
  const shade = roadCars(u), skid = createSkid(u), trail = skid.marks.geometry, debris = skid.marks.children[0];
  function frame(dt = STEP, visible = true, snap = false) {
    body.position.set(m.x - ox, m.h + m.lift, oy - m.y);
    body.rotation.set(-m.pitch, Math.PI - m.heading, m.roll, 'YXZ');
    m.wheels.forEach((w, i) => {
      w.pivot.position.set(w.x, w.y + m.travel[i] - m.lift, w.z);
      w.pivot.rotation.y = w.front ? -m.steer : 0;
    });
    body.updateMatrixWorld();
    shade(m, [], ox, oy, origin, visible);
    skid.update(m, ox, oy, dt, visible, 2, snap);
    let n = 0;
    m.wheels.forEach(({ R, pivot }, i) => {
      const t = m.core.wheels[i], at = u.treadAt.value[i], axis = u.treadAxes.value[i];
      if (!visible || !m.own || m.air || !t.contact || !t.load) return assert.equal(at.w, 0);
      assert.ok(at.w > 0);
      point.set(0, -R, 0).applyMatrix4(pivot.matrixWorld);
      forward.set(0, 0, 1).transformDirection(pivot.matrixWorld);
      forward.y = 0;
      forward.normalize();
      const error = Math.hypot(at.x - point.x, at.y - point.y, at.z - point.z);
      worst = Math.max(worst, error);
      assert.ok(error < 1e-6);
      close(axis.x, forward.x);
      close(axis.y, forward.z);
      if (meshes) close(axis.w, 1 / (.056 + .62 * m.wheels[i].width));
      n++; tested++;
    });
    close(u.underCar.value.w, n * .25);
  }
  function run(steps, input = {}, inspect) {
    for (let i = 0; i < steps; i++) {
      m.mark();
      m.step(STEP, { gas: 0, brake: 0, steer: 0, ...input });
      m.beginView(.35);
      const before = trail.drawRange.count;
      frame();
      inspect?.(before);
      m.endView();
    }
  }
  function shift(dx, dz) { ox -= dx; oy += dz; skid.shift(dx, dz); }
  const count = () => trail.drawRange.count / 6;
  return { m, u, trail, debris, count, run, frame, shift };
}

for (const id of Object.keys(cars)) {
  const r = rig(id, 1, 17, .08);
  r.run(18, { steer: .44 });
  const pos = r.trail.attributes.position;
  assert.ok(r.count() > 45, id);
  for (let j = 0; j < r.count() * 4; j++) {
    close(pos.getY(j), -.08 * pos.getZ(j) + .006, 1e-4);
  }
}
console.log(Object.keys(cars).length, '台在 8% 坡转向，四轮胎痕贴地');
if (meshes) {
  const widths = [...measured.values()].flat().map((w) => Math.round(1000 * w.width));
  console.log(widths.length, '个近模轮胎，胎宽', Math.min(...widths), '至', Math.max(...widths), 'mm');
}

{
  const r = rig('s14', 0, 23);
  r.run(60);
  assert.equal(r.count(), 0, '柏油滑行无胎印');
  r.run(158, { brake: 1, pilot: true });
  assert.ok(r.count() > 110);
  assert.ok(Math.abs(r.m.speed) < .38);
  const parked = r.count();
  r.run(60, { brake: 1, pilot: true });
  assert.equal(r.count(), parked);
  assert.equal(r.debris.visible, false);
  console.log('柏油重刹', parked, '段，停稳不再写入');
}
{
  const r = rig('wrangler', 1, 0);
  r.run(180, { brake: 1 });
  assert.ok(r.m.speed < -7);
  assert.ok(r.count() > 60);
  const { velocity } = r.debris.geometry.attributes;
  let thrown = 0;
  for (let i = 0; i < velocity.count; i++) {
    if (velocity.getW(i) <= 0) continue;
    assert.ok(velocity.getZ(i) < 0, '倒车向车头抛料');
    thrown++;
  }
  assert.ok(thrown > 8);
  console.log('倒车向车头抛出', thrown, '颗砂石');
}
{
  const r = rig('baja', 1, 19, 0, .8);
  r.run(30);
  const pos = r.trail.attributes.position, { born } = r.debris.geometry.attributes;
  const x = pos.getX(0), z = pos.getZ(0), rock = born.getZ(0), before = r.count();
  r.shift(1024, -1024);
  close(pos.getX(0), x + 1024, .0001);
  close(pos.getZ(0), z - 1024, .0001);
  close(born.getZ(0), rock - 1024, .0001);
  r.run(2);
  assert.equal(r.count(), before + 8);
  r.m.vz = 6;
  let flight = 0, landed = 0;
  r.run(122, {}, prev => {
    if (r.m.air) { assert.equal(prev, r.trail.drawRange.count); flight++; }
    else if (flight) landed++;
  });
  assert.ok(flight > 30 && landed > 10 && r.debris.visible);
  for (let j = 0; j < r.count() * 4; j += 4) assert.ok(Math.abs(pos.getZ(j) - pos.getZ(j + 2)) < 1);
  console.log('原点平移 1024 m，越野腾空', flight, '帧，无跨接');
}
{
  const r = rig('raid', 1, 24);
  r.run(28);
  const { m, frame, count, debris } = r;
  const n = count();
  m.water = .14;
  m.y += .4;
  frame();
  assert.equal(count(), n);
  m.water = 0;
  m.y += .4;
  frame();
  assert.equal(count(), n);
  m.core.wheels[0].load = 0;
  m.y += .4;
  frame();
  assert.equal(count(), n + 3);
  m.y += .4;
  frame(0);
  assert.equal(count(), n + 3);
  m.y += 100;
  frame(STEP, true, true);
  assert.equal(count(), n + 3);
  assert.equal(debris.visible, false);
  m.y += .4;
  frame(STEP, false);
  assert.equal(count(), n + 3);
  m.own = false;
  frame(36);
  assert.equal(count(), 0);
  console.log('涉水、单轮卸载、暂停、传送和隐藏时断开相应胎痕，旧痕到期清理');
}
{
  const r = rig('baja', 1, 48);
  r.run(15);
  const { m, frame, count } = r, n = count();
  const hump = y => .09 * Math.sin(Math.PI * (y - m.y + 2.4) / 2.4);
  m.ground.contact = (x, y, h, out) => { out.h = hump(y); return out; };
  m.y += 2.4;
  frame(3 * STEP);
  assert.equal(count() - n, 12);
  const pos = r.trail.attributes.position;
  for (let i = n * 4 + 2; i < count() * 4; i += 4) {
    const y = OY - (pos.getZ(i) + pos.getZ(i + 1)) * .5;
    close((pos.getY(i) + pos.getY(i + 1)) * .5, hump(y) + .006, 1e-5);
  }
  console.log('高速跨路拱，每轮补两个中间点');
}
{
  const r = rig('stratos', 0, 21, 0, .7);
  r.run(6);
  for (const w of r.m.core.wheels) Object.assign(w, { surface: 0, other: 5, mix: .4 });
  for (let i = 0; i < 390; i++) { r.m.y += .35; r.frame(); }
  const { age, stripe, position } = r.trail.attributes;
  assert.equal(r.count() * 4, position.count);
  assert.equal(r.debris.visible, true);
  for (let i = 0; i < position.count; i++) {
    close(age.getZ(i), .4);
    close(stripe.getW(i), .4);
    assert.ok(stripe.getZ(i) > 0 && Number.isFinite(position.getY(i)));
  }
  console.log('湿路叠 40% 雪，胎痕环形覆盖', r.count(), '段，材质连续');
}
console.log(tested, '个承重点与轮胎变换比对通过，最大误差', worst.toExponential(2), 'm');
