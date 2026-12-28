// node tools/weather-check.mjs  检查逐轮烟尘、湿地水雾、雪粉和雨雪跟随。
// 加 --cars 读取 public/cars/*.bin，抽查每台车的玻璃面和雨滴。
import assert from 'node:assert/strict';
import * as T from 'three';
import garage from '../src/generated/garage.js';
import { wake } from '../src/world/wake.js';
import { precipitation } from '../src/world/precipitation.js';

if (process.argv.includes('--views')) {
  const coast = '63.523132,-19.538381,104.51', north = '65.656377,-16.978229,32.545791';
  console.log([
    `rainRoad|${coast}|14|rain|summer|hood|D`,
    `rainCabin|${coast}|14|rain|summer|cockpit|D`,
    `rainLowGlass|${coast}|14|rain|summer|cockpit|super`,
    'rainNight|64.140142,-21.927842,-31.410743|0|rain|autumn|cockpit|D',
    'rainMirror|64.140142,-21.927842,-31.410743|0|rain|autumn|cockpit|mini',
    `snowRoad|${north}|13|snow|winter|chase|D`,
    `snowNight|${north}|0|snow|winter|hood|D`,
    `fogRoad|${north}|0|fog|winter|chase|D`,
  ].join(';'));
  process.exit(0);
}

const climate = { u: { wetness: { value: 0 }, winter: { value: 0 }, wind: { value: .2 } } };
const scene = new T.Scene(), update = wake(scene, climate);
const [{ geometry, material }] = scene.children;
const { born, speed: v, force, shape, tone } = geometry.attributes;
const empty = [0, 0, 0, 0];
function simulate({
  model = garage.D, surface = 0, other = 0, mix = 0, wet = 0, winter = 0,
  speed = 24, spin = 0, slip = 0, tunnel = false, air = false,
  wheel = () => ({}), tier = 2, fps = 60,
} = {}) {
  climate.u.wetness.value = wet;
  climate.u.winter.value = winter;
  const wheels = model.hubs.map(([x, R, z], i) => ({ x, z, R, front: i < 2 }));
  const car = {
    x: 45, y: 91, h: 1, water: 0, air, surface, speed, splashes: 0, wheels,
    heading: 0, roll: 0, pitch: 0, steer: 0,
    hit: tunnel ? { s: { edge: { attr: { 5: 1 } } } } : null,
    core: {
      spec: { mass: 1600 },
      wheels: wheels.map(({ R }, i) => ({
        contact: true, load: 3924, surface, other, mix, nx: 0, ny: 1, nz: 0,
        vLong: speed, vLat: slip, omega: (speed + (i >= 2 ? spin : 0)) / R, ...wheel(i),
      })),
    },
  };
  update(car, [], 45, 91, 0, true, tier, true);
  for (let i = 0; i < fps; i++) update(car, [], 45, 91, 1 / fps, true, tier, false);
  const counts = [...empty];
  let rear = 0, left = 0, total = 0;
  for (let i = 0; i < born.count; i++) {
    if (born.getW(i) < 0) continue;
    assert.equal(force.getW(i), 0);
    assert(Number.isFinite(born.getX(i) + born.getY(i) + born.getZ(i) + v.getX(i) + v.getY(i) + v.getZ(i)));
    assert(shape.getZ(i) > 0 && shape.getZ(i) <= 1);
    counts[tone.getW(i)]++;
    if (born.getZ(i) > 0) rear++;
    if (born.getX(i) < 0) left++;
    total++;
  }
  return { counts, rear, left, total };
}

// 雪粉由轮下积雪决定。冬季的净柏油和裸冰均不扬雪。
for (const options of [{}, { winter: 1 }, { surface: 6, winter: 1 }, { wet: 1, tunnel: true },
  { wet: 1, speed: 4 }, { air: true, surface: 1 }, { surface: 1, wheel: () => ({ load: 0 }) }]) {
  assert.deepEqual(simulate(options).counts, empty);
}
for (const id in garage) {
  const model = garage[id];
  const split = simulate({ model, surface: 1, wheel: (i) => ({ contact: model.hubs[i][0] > 0 }) });
  assert(split.total > 0 && split.left === split.total);
}
const forward = simulate({ surface: 1, speed: 13 }), reverse = simulate({ surface: 1, speed: -13 });
assert(forward.rear > 2 * (forward.total - forward.rear));
assert(reverse.rear === forward.total - forward.rear && reverse.total === forward.total);
const split = simulate({ surface: 0, other: 1, mix: .5, spin: 13 });
assert(split.counts[0] > 0 && split.counts[3] > 0);
console.log(Object.keys(garage).length, '台车，单侧接地、倒车、隧道与混合材质通过');

const scenarios = [
  ['砂尘', { surface: 1 }],
  ['水雾', { wet: 1, slip: 10 }],
  ['雪粉', { surface: 5, winter: 1 }],
  ['胎烟', { speed: 0, spin: 11 }],
];
for (const [k, [name, options]] of scenarios.entries()) {
  let last = 0;
  for (const tier of [0, 1, 2]) {
    const counts = [24, 60, 120].map((fps) => {
      const row = simulate({ ...options, tier, fps });
      assert.equal(row.total, row.counts[k]);
      assert.equal(row.left * 2, row.total);
      return row.total;
    });
    assert(Math.min(...counts) > last && Math.max(...counts) <= 100);
    assert(Math.max(...counts) - Math.min(...counts) <= 4);
    last = Math.max(...counts);
    if (tier === 2) console.log(name, '高档 24/60/120 Hz 产生', counts.join('/'), '个粒子');
  }
}

// 无 id 的赛事对手各有独立的左右轮。退场和隧道内的车不该在湿路上继续喷水。
const driver = { x: 45, y: 91, h: 0, water: 0, air: true, core: {} };
const rivals = [37, 53, 67, 74].map((x) => ({ x, y: 94, h: 0, ux: 0, uy: 1, speed: 24, width: 2, length: 5 }));
rivals[2].fade = 0;
rivals[3].s = { edge: { attr: { 5: 1 } } };
climate.u.wetness.value = 1;
for (const fps of [24, 60, 120]) {
  update(driver, [], 45, 91, 0, true, 2, true);
  for (let i = 0; i < fps; i++) update(driver, rivals, 45, 91, 1 / fps, true, 2, false);
  const sides = [0, 0, 0, 0];
  for (let i = 0; i < born.count; i++) {
    if (born.getW(i) < 0) continue;
    const x = born.getX(i), center = x < 0 ? -8 : 8;
    assert(Math.abs(Math.abs(x - center) - .82) < 1e-5);
    assert.equal(tone.getW(i), 1);
    sides[(center > 0 ? 2 : 0) + (x > center ? 1 : 0)]++;
  }
  assert.deepEqual(sides, [11, 12, 11, 12]);
}
// 长途行驶的局部时钟归零仍保留空中的粒子，换车时应清空。
const clock = material.uniforms.clock;
update(driver, [], 45, 91, 899.90 - clock.value, true, 2, true);
update(driver, rivals, 45, 91, .05, true, 2, false);
const recent = Array.from({ length: born.count }, (_, i) => i).filter(i => born.getW(i) > 899);
assert.equal(recent.length, 2);
update(driver, [], 45, 91, .06, true, 2, false);
assert.equal(clock.value, 0);
for (const i of recent) assert(Math.abs(-born.getW(i) - .0682) < .001);
assert(scene.children[0].visible);
update({ ...driver, core: {} }, [], 45, 91, 0, true, 2, false);
assert(!scene.children[0].visible);
console.log('无编号对手逐车轮换、退场、长途时钟与换车清空通过');

// 用同一条直线轨迹穿过 192 米原点边界。雨丝的相对速度不应把原点跳变算进去。
Object.assign(climate.u, {
  rain: { value: 1 }, flakes: { value: 0 }, sand: { value: 0 }, windTravel: { value: 0 },
});
const shot = new T.Scene(), rain = precipitation(shot, climate), camera = new T.PerspectiveCamera();
const car = { h: 1 };
const [rainMesh] = shot.children, u = rainMesh.material.uniforms;
for (const fps of [24, 60, 120]) {
  for (let i = 0; i <= fps; i++) {
    const offset = i > fps / 2 ? 192 : 0;
    camera.position.set(3 - offset, 1.9, 2 - i * 24 / fps + offset);
    climate.u.windTravel.value = (4.2 + 10.8 * climate.u.wind.value) * i / fps;
    rain(camera, car, 2, true, 503040 + offset, 393216 + offset, 1 / fps, i === 0);
  }
  assert(Math.abs(u.eyeVelocity.value.z + 24) < 1e-5);
  assert.equal(u.eyeVelocity.value.x, 0);
  assert.equal(u.gust.value.x, material.uniforms.gust.value.x);
  assert(Math.abs(u.windOffset.value.x - u.gust.value.x) < 1e-5);
}
// 0 → 97.2 km/h 用三秒，随后三秒减到静止。雨丝速度允许半米每秒的阻尼滞后。
const deviation = [];
for (const fps of [24, 60, 120]) {
  let worst = 0;
  for (let i = 0; i <= 6 * fps; i++) {
    const t = i / fps, offset = t > 2 ? 192 : 0, rate = Math.min(t, 6 - t);
    const distance = t <= 3 ? 4.5 * t * t : 81 - 4.5 * rate * rate;
    camera.position.set(3 - offset, 1.9, 2 - distance + offset);
    rain(camera, car, 2, true, 503040 + offset, 393216 + offset, 1 / fps, i === 0);
    worst = Math.max(worst, Math.abs(u.eyeVelocity.value.z + 9 * rate));
    assert.equal(u.eyeVelocity.value.x, 0);
  }
  assert(worst < .53);
  deviation.push(worst.toFixed(3));
}
console.log('24/60/120 Hz 以 ±9 m/s² 加减速，雨丝视速最大偏差', deviation.join('/'), '米每秒');
const phase = u.windOffset.value.clone();
const sandPhase = u.sandOffset.value.clone();
climate.u.wind.value = 1;
rain(camera, car, 2, true, 0, 0, 0, true);
assert(u.windOffset.value.equals(phase));
assert(u.sandOffset.value.equals(sandPhase));
assert.equal(u.eyeVelocity.value.lengthSq(), 0);
for (const fraction of [0, .009, .011, .5, 1]) {
  climate.u.sand.value = fraction;
  climate.u.rain.value = .84 * (1 - fraction);
  rain(camera, car, 2, true, 0, 0, 0, true);
  assert(u.windOffset.value.equals(phase));
  assert(u.sandOffset.value.equals(sandPhase));
}
climate.u.sand.value = 0;
climate.u.rain.value = .84;
for (const tier of [0, 1, 2]) {
  rain(camera, car, tier, true, 0, 0, 1 / 60, false);
  assert(rainMesh.visible);
  assert.equal(rainMesh.geometry.instanceCount, [260, 640, 1300][tier]);
}
car.hit = { s: { edge: { attr: { 5: 1 } } } };
rain(camera, car, 2, true, 0, 0, 1 / 60, false);
assert(!rainMesh.visible);
console.log('24/60/120 Hz 相机速度、原点切换、风向、隧道和三档雨雪数量通过');
if (process.argv.includes('--cars')) {
  // 从每台车的实际玻璃面取样，检查换车、画质、室外镜头和隧道过渡。
  const { readFile } = await import('node:fs/promises');
  const { carGeometry } = await import('../src/fleet.js');
  const actor = { h: 0, heading: 0, speed: 27, inside: true, body: new T.Group(), panels: {} };
  actor.body.rotation.set(-.1, .35, -.06);
  actor.body.position.set(8, 14, -5);
  let least = Infinity, most = 0, previous = 0;
  for (const id in garage) {
    const path = new URL(`../public/cars/${id}.bin`, import.meta.url);
    const file = await readFile(path), end = 4 + file.readUInt32LE(0);
    const steps = carGeometry({ id, ...JSON.parse(file.toString('utf8', 4, end)), stream: file.subarray(end) });
    let step;
    do step = steps.next(); while (!step.done);
    const { eye, lift, geo, wheelGeo } = step.value;
    actor.id = id;
    actor.eye = eye;
    // 在实车玻璃上交替插入、移走一块测试镜片，确保换车后不会遗留上一车的遮挡距离。
    const withMirror = !!(previous & 1);
    const target = new T.Vector3(...eye).add(new T.Vector3(-.33, .18, .72));
    actor.cockpit = withMirror ? { mirror: { position: target } } : {};
    actor.panels.glass = new T.Mesh(geo.glass);
    actor.panels.glass.position.y = lift;
    const view = (tier, snap = false) => rain(camera, actor, tier, true, 0, 0, 1 / 60, snap);
    view(2, true);
    assert.equal(shot.children.length, 3);
    assert(shot.getObjectByName('wipers').visible, id);
    const drops = shot.children[1], { point, face } = drops.geometry.attributes;
    assert(drops.visible && drops.geometry.instanceCount === 720);
    assert.equal(drops.material.depthTest, true);
    assert.equal(drops.material.depthWrite, false);
    const depth = drops.material.uniforms.cabinDepth.value;
    if (withMirror) assert(depth >= target.distanceTo(new T.Vector3(...eye)) + .13);
    else assert.equal(depth, 0);
    assert(point.version > previous);
    previous = point.version;
    const p = new T.Vector3(), n = p.clone(), seat = p.clone().fromArray(eye);
    assert(drops.position.equals(actor.panels.glass.position.clone().applyQuaternion(actor.body.quaternion).add(actor.body.position)));
    assert(drops.quaternion.equals(actor.body.quaternion));
    let front = 0;
    for (let i = 0; i < point.count; i++) {
      p.fromBufferAttribute(point, i).sub(seat);
      n.fromBufferAttribute(face, i);
      assert(Number.isFinite(p.lengthSq()));
      assert(Math.abs(n.length() - 1) < 1e-6 && n.dot(p) > -.001, id);
      if (p.z > .25 && n.z > .25 && p.y > -.22 && p.y < .34) front++;
      if (id === 'D' && p.z > .12 && p.y < -.12) assert(n.y > -.18 || n.z < .7, '水珠落到了仪表罩');
    }
    assert(front > 20, id + ' 前风挡没有水珠');
    least = Math.min(least, front);
    most = Math.max(most, front);
    view(1);
    assert.equal(drops.geometry.instanceCount, 360);
    assert.equal(point.version, previous);
    view(0);
    assert(!drops.visible);
    actor.inside = false;
    view(2);
    assert(!drops.visible);
    actor.inside = true;
    actor.body.visible = false;
    view(2);
    assert(!drops.visible);
    actor.body.visible = true;
    view(2, true);
    actor.hit = car.hit;
    view(2);
    assert(!rainMesh.visible && drops.visible, '刚进隧道仍应有残留水珠');
    view(2, true);
    assert(!drops.visible);
    actor.hit = null;
    if (id === 'D') for (const hz of [24, 60, 120]) {
      // 车头朝北。先急加速、松油、硬制动，再向东侧滑。中途转头并跨越浮动原点。
      const wind = u.gust.value, { dropForce, film } = drops.material.uniforms;
      const force = dropForce.value;
      let head = 0;
      const move = (east, north, offset = 0, snap = false) => {
        actor.vx = east; actor.vy = north; actor.vz = 0;
        actor.speed = north;
        camera.position.set(.7 + head - offset, 2, -12 + offset);
        rain(camera, actor, 2, true, offset, offset, 1 / hz, snap);
        assert.equal(point.version, previous);
        assert(film.value.x >= 0 && film.value.x < 256);
        assert(Math.abs(force.y + .76) < 1e-6);
      };
      move(0, 0, 0, true);
      const start = film.value.x;
      for (let j = 1; j <= hz; j++) move(0, 9 * j / hz, j < hz / 2 ? 0 : 192);
      const forward = (wind.z + 9) * .058;
      assert(Math.abs(force.z - forward - .76 * 9 / 9.81) < .001);
      assert(film.value.x > start, '急加速后水珠仍应持续流动');
      head = .32;
      camera.rotateY(1.2);
      for (let j = 1; j <= hz; j++) move(0, 9);
      assert(Math.abs(force.z - forward) < .001);
      for (let j = 1; j <= hz; j++) move(0, 9 * (1 - j / hz));
      assert(Math.abs(force.z - wind.z * .058 + .76 * 9 / 9.81) < .001);
      for (let j = 1; j <= hz; j++) move(7 * j / hz, 0);
      assert(Math.abs(force.x - (wind.x - 7) * .058 + .76 * 7 / 9.81) < .001);
      move(0, -12, 192, true);
      assert(Math.abs(force.z - (wind.z - 12) * .058) < .001, '传送不应沿用原车惯性');
      assert(film.value.y > .8);
    }
    for (const g of [...Object.values(geo), ...Object.values(wheelGeo)]) g.dispose();
    actor.panels.glass.material.dispose();
  }
  console.log(Object.keys(garage).length, '台车的真实玻璃，前方取样点', least, '至', most);
  console.log('24/60/120 Hz 车窗加速、减速、侧滑及传送复位通过');
  for (const mesh of shot.children.slice(1)) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
}
rainMesh.geometry.dispose();
rainMesh.material.dispose();
geometry.dispose();
material.dispose();
