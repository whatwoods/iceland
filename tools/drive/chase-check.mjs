// 驾驶镜头的数值验收。--mesh 读 32 台正式车身，逐顶点检查横屏构图。
// --all 用驾驶内核分别跑柏油、砂石和冰面。--tunnels 检查真岛隧道的近裁面。无需 WebGL。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Group, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import garage from '../../src/generated/garage.js';
import { carGeometry, loadCar } from '../../src/fleet.js';
import { liftBy } from '../../src/drive/parts.js';
import { makeSpec } from '../../src/drive/specs.js';
import { mirrorGlass } from '../../src/world/rear-mirror.js';
import { chaseView } from '../../src/view/chase.js';
import { motion, plain, STEP, OX, OY, world } from './island.mjs';

const ids = Object.keys(garage), deg = 180 / Math.PI, vec = new Vector3();
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const number = n => +n.toFixed(3);
const result = {};
function rig(id = 'rx7', mode = 'near', houses = [], real = null, ground = { height: () => 0 }) {
  const c = new PerspectiveCamera(61, 16 / 9, .22, 62000);
  const chase = chaseView(ground, () => [houses, []]);
  const g = garage[id], opt = { mode, snap: true, shake: 1, far: 1 };
  const car = real || {
    id, x: OX, y: OY, h: 0, lift: 0, pitch: 0, roll: 0, heading: 0, speed: 0, eye: g.eye, eyeLift: g.lift,
    core: {
      spec: makeSpec(id, g.hubs), wheels: [{ left: true, load: 5 }, { left: false, load: 5 }],
      tel: { hit: 0, impact: 0, heading: Math.PI, contacts: [], beta: 0, vLat: 0 },
    },
  };
  car.body = new Group();
  function tick(dt = STEP) {
    car.body.rotation.set(-car.pitch, Math.PI - car.heading, car.roll, 'YXZ');
    chase.step(car.core);
    c.fov = chase.update(c, car, OX, OY, dt, opt);
    opt.snap = false;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    assert.ok(Number.isFinite(c.fov + c.position.lengthSq() + c.quaternion.w));
  }
  function run(n = 120, dt = STEP) { for (let i = 0; i < n; i++) tick(dt); }
  const direction = () => c.getWorldDirection(vec);
  const yaw = () => Math.atan2(direction().x, -vec.z);
  const pitch = () => Math.asin(direction().y);
  const distance = () => Math.hypot(c.position.x + OX - car.x, c.position.z - OY + car.y);
  const center = () => vec.set(car.x - OX, car.h + g.height * .5, OY - car.y).project(c).y;
  return { c, car, opt, tel: car.core.tel, tick, run, yaw, pitch, distance, center };
}

// 物理方向与屏幕方向必须一致，包括座舱和马群表演的转头叠加。
let flick = 0;
for (const mode of ['chase', 'near', 'hood', 'cockpit']) for (const sign of [1, -1]) {
  const r = rig('rx7', mode);
  r.run();
  const horizon = r.pitch();
  r.opt.look = sign * .5;
  r.opt.tilt = sign * .2;
  r.run();
  assert.ok(Math.abs(r.yaw() - sign * .5) < .001 && (horizon - r.pitch()) * sign > .08, mode + ' 环顾方向');
  r.opt.turn = sign * .35;
  r.opt.look = sign * 2.78;
  r.run();
  const from = r.yaw();
  r.opt.look = sign * 2.81;
  r.tick();
  flick = Math.max(flick, Math.abs(wrap(r.yaw() - from)) * deg);
}
assert.ok(flick < 1);
result.环顾越过正后方单帧度 = number(flick);
const byRate = [];
for (const hz of [12, 30, 60, 144]) {
  const r = rig();
  r.run();
  r.opt.look = 1.8;
  r.run(hz / 6, 1 / hz);
  byRate.push(r.yaw() * deg);
}
assert.ok(Math.max(...byRate) - Math.min(...byRate) < .01);
result.环顾六分之一秒度 = byRate.map(number);

const knock = [];
for (const shake of [0, .01, .1, .25, .5, .75, 1]) {
  const r = rig();
  r.car.speed = 26;
  r.opt.shake = shake;
  r.run();
  const q = r.c.quaternion.clone();
  let angle = 0;
  for (let i = 0; i < 100; i++) {
    r.tel.hit = i ? 0 : 12;
    r.tel.worldImpulseX = i ? 0 : r.car.core.spec.mass * 7;
    r.tick();
    angle = Math.max(angle, q.angleTo(r.c.quaternion) * deg);
  }
  if (knock.length) assert.ok(angle > knock.at(-1));
  knock.push(angle);
}
assert.ok(knock[0] < .0001 && knock[1] < .01 && knock.at(-1) < 2);
result.侧撞偏角度 = knock.map(number);

for (const mode of ['near', 'chase']) {
  const r = rig('rx7', mode);
  const speeds = [];
  for (const v of [0, 10, 20, 30, 45, 65, 80]) {
    r.car.speed = v;
    r.run();
    if (speeds.length) assert.ok(r.c.fov > speeds.at(-1)[0] && r.distance() > speeds.at(-1)[1]);
    speeds.push([number(r.c.fov), number(r.distance())]);
  }
  result[mode] = speeds;
  r.car.speed = 30;
  r.run(240);
  const fov = r.c.fov, base = r.distance();
  for (const beta of [.36, .72, 1.2]) {
    r.car.speed = 30 * Math.cos(beta);
    r.tel.vLat = 30 * Math.sin(beta);
    r.tel.beta = beta;
    r.run();
    assert.ok(Math.abs(r.c.fov - fov) < .01 && r.distance() > base && r.yaw() < -.15);
  }
  r.car.speed = 30;
  r.tel.vLat = r.tel.beta = 0;
  r.tel.airTime = .4;
  r.run();
  assert.ok(r.distance() > base + .5);
  const high = r.distance();
  r.tel.airTime = 0;
  r.tick();
  assert.ok(r.distance() < high && r.distance() > high - .05);
}

// 车尾距墙 5 厘米，墙体和碰撞用同一份 0.46 倍半宽。机位和车身中心都要看得见。
let wall = 0;
for (const id of ids) for (const mode of ['near', 'chase']) {
  const gap = garage[id].length / 2 + .05;
  const r = rig(id, mode, [[OX, OY - gap - 6 * .46, 30, 6, 0]]);
  r.run(2);
  assert.ok(r.distance() < gap - .22);
  wall = Math.max(wall, Math.abs(r.center()));
}
assert.ok(wall < .75);
result.贴墙时最大中心偏移 = number(wall);

if (process.argv.includes('--tunnels')) {
  const island = await world(), { ground, roads } = island;
  const tubes = roads.edges.filter(e => e.attr[5] && e.length > 70);
  const arch = [[0, 4.92], [.45, 4.72], [.75, 4.15], [.93, 3.35], [1, 2.3]];
  function roof(u) {
    for (let i = 1; i < arch.length; i++) {
      const [a, h] = arch[i-1], [b, k] = arch[i];
      if (u <= b) return h + (k - h) * (u - a) / (b - a);
    }
    return 2.3;
  }
  let shots = 0, checked = 0, wall = Infinity, ceiling = Infinity;
  for (const e of tubes) {
    const mid = e.segs[e.segs.length >> 1];
    await island.focus(mid.x, mid.y);
    for (const s of [e.segs[1], mid, e.segs.at(-2)].filter(Boolean)) for (const dir of [1, -1]) {
      const sn = dir * s.dx / s.len, cs = dir * s.dy / s.len;
      for (const d of [0, Math.min(1.45, s.half * .54), s.half - .75]) {
        for (const [aspect, wide] of [[16/9, 0], [2.16, 12], [4/3, -12]]) {
          const r = rig('wrangler', 'chase', [], null, ground);
          r.c.aspect = aspect;
          Object.assign(r.car, { speed: 32, x: s.x + s.dx * .5 + d * cs, y: s.y + s.dy * .5 - d * sn,
            heading: Math.atan2(sn, cs), h: ground.roadHeight(s, .5) + .04, hit: { s, t: .5, d } });
          for (const look of [0, .22, .53, .94, 1.57, -1.57, -.35]) {
            Object.assign(r.opt, { snap: true, wide, look, high: true });
            r.run(6, .09);
            assert.ok(Math.abs(r.center()) < 1);
            shots++;
            for (const u of [-1, 1]) for (const v of [-1, 1]) {
              vec.set(u, v, -1).unproject(r.c);
              const hit = roads.nearest(vec.x + OX, OY - vec.z, 20);
              if (!hit?.s.edge.attr[5]) continue;
              const width = hit.s.half + (hit.s.edge.street || hit.s.edge.access ? 0 : .85);
              const floor = ground.roadHeight(hit.s, hit.t) + .04;
              wall = Math.min(wall, width - hit.d);
              ceiling = Math.min(ceiling, floor + roof(hit.d / width) - vec.y, vec.y - floor);
              assert.ok(wall > 0 && ceiling > 0, [e.id, dir, s.i, d, aspect, look, wall, ceiling].join(' '));
              checked++;
            }
          }
        }
      }
    }
  }
  assert.ok(checked > 3 * shots && shots > 7000);
  result.隧道 = [tubes.length, shots, checked, number(wall), number(ceiling)];
}

if (process.argv.includes('--mesh')) {
  // 右舵内镜在近处，4:3 到宽屏都要看到左右边缘。其余驾驶位保留原有眼点和视野。
  let bound = 0;
  for (const id of ids) {
    const r = rig(id, 'cockpit'), g = garage[id];
    const adjusted = id === 'awd' || id === 'coupe';
    let mirror;
    if (adjusted) {
      const file = await readFile(new URL('../../public/cars/' + id + '-cabin.bin', import.meta.url));
      const { steer } = JSON.parse(file.subarray(4, 4 + file.readUInt32LE()));
      r.car.body.position.y = g.lift;
      mirror = mirrorGlass(id, steer.pos, 0, r.car.body);
    }
    for (const aspect of [4 / 3, 16 / 10, 16 / 9, 832 / 414, 21 / 9]) {
      r.c.aspect = aspect;
      r.opt.wide = 0;
      r.tick();
      const base = r.c.fov;
      assert.ok(base >= 54 && base <= 75);
      if (mirror) {
        const pos = mirror.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          mirror.localToWorld(vec.fromBufferAttribute(pos, i)).project(r.c);
          bound = Math.max(bound, Math.abs(vec.x), Math.abs(vec.y));
          assert.ok(bound < .97 && Math.abs(vec.z) < 1, id + ' 内镜出画 ' + aspect);
        }
      } else {
        assert.equal(base, 54);
        vec.fromArray(g.eye); vec.y += g.lift;
        assert.ok(r.c.position.distanceTo(vec.applyQuaternion(r.car.body.quaternion)) < 1e-6);
      }
      for (const wide of [-12, 12]) {
        r.opt.wide = wide;
        r.tick();
        assert.equal(r.c.fov, base + wide);
      }
    }
    mirror?.material.dispose();
    mirror?.geometry.dispose();
  }
  result.右舵内镜最小边距百分比 = number(50 * (1 - bound));

  // 按 Vehicle.draw 的局部变换放置车身和轮子。各视角用 4:3 检查最小横向余量。
  globalThis.fetch = async name => new Response(await readFile(new URL('../../public/' + name, import.meta.url)));
  const matrix = new Matrix4(), world = new Matrix4();
  const frames = [
    {}, { high: true }, { high: true, count: true }, { rear: true },
    { speed: 50 }, { speed: 23, beta: .5 }, { look: Math.PI }, { look: Math.PI / 2 },
    { far: .8, wide: -12 }, { far: .8, wide: -12, lifted: true },
    { far: .8, wide: -12, look: Math.PI / 2 }, { far: .8, wide: -12, speed: 7, beta: .6 },
  ];
  let extent = 0, worst, shots = 0;
  for (const id of ids) {
    const decoding = carGeometry(await loadCar(id));
    let next;
    do { next = decoding.next(); } while (!next.done);
    const { geo, lift, wheels, wheelGeo } = next.value;
    const points = [];
    for (const g of Object.values(geo)) points.push([g, 0, lift, 0, 1, 1, 1, true]);
    for (const w of wheels) {
      for (const g of [wheelGeo.tyre, wheelGeo.rim]) if (g) points.push([g, w.x, w.y, w.z, ...w.scale]);
      if (w.cal) points.push([w.cal, w.x, w.y, w.z, 1, 1, 1]);
    }
    const factory = makeSpec(id, garage[id].hubs), raised = makeSpec(id, garage[id].hubs, { lift: 2 });
    for (const mode of ['near', 'chase']) {
      const r = rig(id, mode);
      r.c.aspect = 4 / 3;
      for (const [i, f] of frames.entries()) {
        Object.assign(r.opt, { snap: true, far: 1, wide: 0, high: false, count: false, rear: false, look: 0 }, f);
        r.car.lift = f.lifted ? liftBy(2) : 0;
        r.car.core.spec = f.lifted ? raised : factory;
        r.car.speed = f.speed || 0;
        r.tel.beta = f.beta || 0;
        r.tel.vLat = r.car.speed * Math.tan(r.tel.beta);
        r.run(60, 1 / 30);
        world.makeRotationFromQuaternion(r.car.body.quaternion);
        matrix.multiplyMatrices(r.c.projectionMatrix, r.c.matrixWorldInverse).multiply(world);
        const m = matrix.elements;
        let edge = 0;
        for (const [g, dx, dy, dz, sx, sy, sz, body] of points) {
          const p = g.attributes.position.array, h = dy + (body ? r.car.lift : 0);
          for (let k = 0; k < p.length; k += 3) {
            const x = dx + sx * p[k], y = h + sy * p[k + 1], z = dz + sz * p[k + 2];
            const w = m[3]*x + m[7]*y + m[11]*z + m[15];
            const u = m[0]*x + m[4]*y + m[8]*z + m[12], v = m[1]*x + m[5]*y + m[9]*z + m[13];
            edge = w > r.c.near ? Math.max(edge, Math.abs(u / w), Math.abs(v / w)) : Infinity;
          }
        }
        if (edge > extent) { worst = [id, mode, i]; extent = edge; }
        assert.ok(edge < 1, id + ' ' + mode + ' ' + JSON.stringify(f) + ' 车身出画 ' + edge);
        shots++;
      }
    }
  }
  result.车模 = [shots, number(extent), ...worst];
}

if (process.argv.includes('--all')) {
  let peakFov = 0, peakAngle = 0, drift = 0, headings = 0;
  for (const id of ids) for (const road of [0, 1, 6]) {
    const car = motion(plain(road), id);
    car.settings.assist = 'sport';
    car.reset(OX, OY, 0);
    car.settle(OX, OY, 0, 28);
    const r = rig(id, 'near', [], car), last = r.c.quaternion.clone();
    let count = 0, sum = 0, max = 0, low = Infinity;
    for (let i = 0; i < 300; i++) {
      const t = i / 60;
      car.step(STEP, { gas: t < .9 ? .25 : .9, brake: 0, hand: t > .5 && t < 1.02,
        steer: t < .35 ? 0 : t < 1.2 ? .84 : t < 1.88 ? -.62 : 0, analog: true });
      last.copy(r.c.quaternion);
      const old = r.c.fov;
      r.tick();
      assert.ok(Math.abs(r.center()) < .9);
      if (i) {
        peakAngle = Math.max(peakAngle, last.angleTo(r.c.quaternion) * deg);
        peakFov = Math.max(peakFov, Math.abs(old - r.c.fov));
      }
      if (Math.abs(r.tel.beta) > .35 && car.speed > 5 && r.tel.groundSpeed > 14) {
        const error = Math.abs(wrap(Math.atan2(car.vx, car.vy) - r.yaw())) * deg;
        count++;
        max = Math.max(max, error);
        sum += error;
        low = Math.min(low, r.c.fov);
      }
    }
    drift += count;
    headings += sum;
    if (id === 'rx7' && road === 1) {
      assert.ok(count > 150 && sum / count < 36 && max < 58 && low > 63);
      result.RX7砂石 = [count, ...[sum / count, max, low].map(number)];
    }
  }
  assert.ok(drift > 3000 && peakAngle < 4 && peakFov < .08);
  result.漂移 = [drift, ...[headings / drift, peakAngle, peakFov].map(number)];
}
console.log(JSON.stringify(result));
