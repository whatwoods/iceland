// node tools/view-check.mjs。三维相机走同一条弯、同一次撞击、交车和倒带。
// --measure 只输出测量值，便于把脚本复制到旧版本里对照。
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { chaseView } from '../src/view/chase.js';
import { around, director } from '../src/view/director.js';
import { SPECS } from '../src/drive/specs.js';
import garage from '../src/generated/garage.js';
import { OX, OY } from '../src/drive/terrain.js';
import { buildCourse, coursePoint } from '../src/game/course.js';
import { opening } from '../src/game/opening.js';
import graph from '../src/generated/roads.js';
import events from '../src/generated/events.js';
import { Roads } from '../src/world/roads.js';

const flat = { height: () => 0, contact: () => ({ h: 0 }) };
const empty = () => [[], []], deg = 180 / Math.PI, dt = 1 / 60;
const wrap = (v) => Math.atan2(Math.sin(v), Math.cos(v));
const forward = (camera) => { const d = camera.getWorldDirection(new Vector3()); return Math.atan2(d.x, -d.z); };
const makeEye = () => new PerspectiveCamera(58, 16 / 9, .15, 2000);
const metrics = {};
const measured = (k, v) => { metrics[k] = +v.toFixed(3); return v; };
const check = (condition, title) => { if (!process.argv.includes('--measure')) assert(condition, title + ' ' + JSON.stringify(metrics)); };

function rig(id = 'D', ground = flat, near = empty) {
  const camera = makeEye(), chase = chaseView(ground, near), spec = SPECS[id][2], film = director(ground, near);
  const tel = { hit: 0, impact: 0, az: 0, ax: 0, speed: 0, heading: Math.PI, beta: 0, yawRate: 0, contacts: [] };
  const car = {
    id, x: OX, y: OY, h: 0, heading: 0, speed: 0, body: { quaternion: camera.quaternion.clone() },
    lift: 0, eye: [.33, 1.17, .35], eyeLift: 0, core: { spec, tel, wheels: [{ left: true, load: 5 }, { left: false, load: 5 }] },
  };
  const opt = { mode: 'chase', snap: true, shake: 1 };
  let ox = OX, oy = OY;
  const shift = (dx, dz) => {
    ox -= dx;
    oy += dz;
    camera.position.x += dx;
    camera.position.z += dz;
    film.shift(dx, dz);
  };
  const step = (seconds = dt) => {
    tel.heading = Math.PI - car.heading;
    tel.speed = car.speed;
    car.body.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), tel.heading);
    chase.step(car.core);
    const view = film.frame(camera, ox, oy, seconds);
    if (view && film.cut) opt.snap = true;
    camera.fov = view || film.blend(camera, chase.update(camera, car, ox, oy, seconds, opt), seconds);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    opt.snap = false;
  };
  const run = (frames, seconds = dt) => { for (let n = 0; n < frames; n++) step(seconds); };
  const at = () => new Vector3(camera.position.x + ox - car.x, camera.position.y - car.h, camera.position.z - oy + car.y);
  const project = (x = car.x, y = car.y, h = car.h + spec.size[1] / 2) => new Vector3(x - ox, h, oy - y).project(camera);
  return { camera, chase, film, tel, car, opt, shift, step, run, at, project };
}

function bend(dir = 1) {
  const points = [[OX, OY - 40], [OX, OY]];
  for (let n = 0; n <= 26; n++) {
    const t = n / 20;
    points.push([OX + dir * 105 * (1 - Math.cos(t)), OY + 14 + 105 * Math.sin(t)]);
  }
  const path = buildCourse(null, { points });
  path.progress = 40;
  return path;
}

for (const mode of ['chase', 'near', 'hood', 'cockpit']) {
  const r = rig('super'), path = bend(), apex = coursePoint(path, path.progress + 58);
  r.car.speed = 36;
  r.opt.mode = mode;
  r.run(90);
  const old = r.project(apex.x, apex.y).x;
  r.opt.route = path;
  r.run(90);
  const angle = measured(mode + '预瞄度', forward(r.camera) * deg);
  check(angle > 1 && angle < 10 && Math.abs(r.project(apex.x, apex.y).x) < Math.abs(old), '右弯没有把弯心带入视野');
  check(path.progress === 40 && path.index === 0, '镜头更改了导航进度');
  r.opt.route = bend(-1);
  r.run(100);
  check(Math.abs(angle + forward(r.camera) * deg) < .1, '左右弯不对称');
  r.car.speed = -6;
  r.run(100);
  check(Math.abs(forward(r.camera)) < .01, '倒车时仍跟着导航转');
}
{
  const r = rig();
  r.car.speed = 1;
  r.tel.yawRate = 1.1;
  r.tel.beta = 2.9;
  r.run(120);
  check(measured('低速残余角度', Math.abs(forward(r.camera)) * deg) < .2, '低速滑移扰动');
  r.tel.yawRate = r.tel.beta = 0;
  r.opt.look = 1;
  r.run(120);
  r.opt.look = 0;
  r.run(30);
  check(measured('松开环顾半秒后偏角', Math.abs(forward(r.camera)) * deg) < 2, '低速回正慢');
  r.car.speed = 30;
  r.tel.az = 9;
  r.run(150);
  const throttle = r.at().z;
  r.tel.az = -9;
  r.run(150);
  const travel = measured('加速至重刹纵移米', throttle - r.at().z);
  check(travel > .28 && travel < .72, '动力反馈过大或消失');
}

for (const shake of [0, 1]) {
  const r = rig();
  r.opt.shake = shake;
  r.car.speed = 26;
  r.run(90);
  const p = r.at(), q = r.camera.quaternion.clone();
  r.tel.hit = 6;
  r.tel.worldImpulseX = 6 * r.car.core.spec.mass;
  r.car.core.wheels[0].load = 1;
  let move = 0, angle = 0;
  for (let n = 0; n < 24; n++) {
    r.step();
    r.tel.hit = r.tel.worldImpulseX = 0;
    move = Math.max(move, p.distanceTo(r.at()));
    angle = Math.max(angle, q.angleTo(r.camera.quaternion));
  }
  measured('碰撞位移米' + shake, move);
  measured('碰撞转角度' + shake, angle * deg);
  check(shake ? move > .02 && move < .45 && angle * deg < 3 : move < .001 && angle < .0001, '晃动设置不符');
}

// 倒带时内核的上一次过弯读数已过期。松开时 main 会再发一个 snap。
{
  const r = rig('super');
  r.car.speed = 34;
  r.tel.beta = .37;
  r.tel.yawRate = .75;
  r.tel.az = 8;
  r.run(80);
  r.opt.rewind = true;
  r.run(80);
  const d = measured('倒带残余角度', Math.abs(forward(r.camera)) * deg);
  const before = r.camera.quaternion.clone();
  r.opt.rewind = false;
  r.opt.snap = true;
  r.step();
  const jump = measured('恢复瞬间转角度', before.angleTo(r.camera.quaternion) * deg);
  check(d < .1 && jump < 1, '倒带没有解除过弯偏置');
}

for (const hz of [30, 60, 120]) {
  const r = rig('super');
  r.car.speed = 27;
  r.step();
  const prev = r.camera.quaternion.clone();
  let jerk = 0, far = 0, done = 0;
  r.film.play([around(() => r.car, { opening: true, near: 6.2, height: .95, fov: 46, bearing: 160, sweep: 26, seconds: 2.6 })],
    { hold: false, then() { done++; r.film.release(r.camera, .8); } });
  for (let n = 0; n < hz * 4; n++) {
    r.car.y += r.car.speed / hz;
    if (n === 3 * hz) r.shift(64, -96);
    r.step(1 / hz);
    if (n > hz * 2.4) {
      jerk = Math.max(jerk, prev.angleTo(r.camera.quaternion) * deg * hz);
      far = Math.max(far, r.at().length());
      check(Math.abs(r.project().x) < .25 && Math.abs(r.project().y) < .8, '交车时丢了车');
    }
    prev.copy(r.camera.quaternion);
  }
  measured('接管峰值度每秒' + hz, jerk);
  measured('接管最远距离米' + hz, far);
  check(done === 1 && jerk < 34 && far < 8, '开场切镜或交车时机位停在原地');
}

{
  const houses = [], marks = [], r = rig('box', flat, () => [houses, marks]);
  r.step();
  houses.push([OX, OY - 4, 12, 1, .2]);
  r.step();
  check(measured('突遇近墙后退米', r.at().z) < 3.2, '追车镜头穿墙');
  const blocked = r.at().z;
  houses.length = 0;
  r.step();
  check(r.at().z > blocked && r.at().z < blocked + .4, '离墙后瞬间拉远');
  r.run(120);
  marks.push([OX, OY - 5, 1.5]);
  r.step();
  check(r.at().z < 3.5, '地标避让失效');
}

{
  const s = { x: OX, y: OY - 50, dx: 0, dy: 100, len: 100, half: 2.2, edge: { attr: [0, 0, 0, 0, 0, 1] } };
  const mountain = { height: () => 118, contact: () => ({ h: 0 }), roadHit: () => ({ s, t: .5 }), roadHeight: () => 0 };
  const r = rig('box', mountain);
  r.car.hit = { s, t: .5, d: .9 };
  r.car.x += .9;
  Object.assign(r.opt, { count: true, high: true });
  let high = 0;
  for (const look of [0, 1.5, -1.5, 0]) {
    r.opt.look = look;
    for (let n = 0; n < 80; n++) {
      r.step();
      high = Math.max(high, r.at().y);
      check(Math.abs(r.at().x + .9) < 2.8 && r.at().y > .55 && r.at().y < 4.55, '镜头越过洞壁或顶棚');
    }
  }
  measured('隧道最高机位米', high);
  r.film.play([around(() => r.car, { finish: true, rank: 1, success: true })]);
  for (let n = 0; n < 360; n++) {
    r.step();
    check(Math.abs(r.at().x + .9) < 2.8 && r.at().y < 4.55, '演出镜头越过洞壁或顶棚');
  }
}

for (const [success, rank] of [[true, 1], [true, 3], [false, 1]]) {
  const r = rig('super');
  r.run(30);
  r.film.play([around(() => r.car, { finish: true, success, rank, seconds: 9 })]);
  r.run(600);
  const p = r.at();
  check(success && rank === 1 ? p.z < 0 : p.z > 0, '冲线机位没有区分胜负');
  r.run(600);
  check(r.at().distanceTo(p) < .001, '结算页一直转圈');
}

// 用车身盒的八个角做构图回归。平板横屏、16:9 和宽屏从领车开始扫满一圈，
// 不仅采最后一帧。无遮挡，故无需贴墙收镜。
{
  const prize = { bearing: 40, sweep: 64, near: 4.9, height: .62, look: .6, fov: 42, seconds: 11 };
  const finish = { finish: true, near: 6, height: .8, look: .4, fov: 44, seconds: 9, side: 1.3 };
  let high = 0, worst = '';
  for (const id of Object.keys(SPECS)) for (const aspect of [4 / 3, 16 / 9, 2.15]) {
    const { width: w, height: h, length: l } = garage[id];
    for (const shot of [{ ...prize, side: .7 }, prize, finish, { ...finish, rank: 3 }]) {
      const r = rig(id);
      r.camera.aspect = aspect;
      r.film.play([around(() => r.car, shot)]);
      const sweep = shot.finish ? 4.5 : 360 / shot.sweep * shot.seconds;
      for (let i = 0; i <= 36; i++) {
        r.step(i ? sweep / 36 : 0);
        for (const dx of [-w / 2, w / 2]) for (const dy of [-l / 2, l / 2]) for (const z of [0, h]) {
          const p = r.project(OX + dx, OY + dy, z);
          if (Math.max(Math.abs(p.x), Math.abs(p.y)) > high) {
            high = Math.max(Math.abs(p.x), Math.abs(p.y));
            worst = [id, aspect, shot.finish ? '冲线' : '领车', i, p.x, p.y].join(' ');
          }
        }
      }
    }
  }
  check(measured('车身最外点', high) < 1, '无遮挡时车身出画 ' + worst);
}
{
  // 离开预览后的第一段追车过渡也要能暂停。
  const r = rig();
  r.opt.count = true;
  r.film.play([around(() => r.car, { bearing: 128, near: 6.3, height: 1.48, fov: 46, seconds: 6 })]);
  r.run(20);
  r.film.release(r.camera, 1.3);
  r.run(13);
  const p = r.at(), q = r.camera.quaternion.clone(), fov = r.camera.fov;
  r.run(140, 0);
  check(r.at().distanceTo(p) < 1e-6 && r.camera.quaternion.angleTo(q) < 1e-6 && r.camera.fov === fov,
    '暂停时预览转追车仍在移动');
}
console.log(JSON.stringify(metrics));

if (!process.argv.includes('--measure')) {
  const roads = new Roads();
  for (const _ of roads.build(graph)) {}
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function intro(skipAt) {
    const cars = [], auto = [], film = director(flat), camera = makeEye();
    let car, nav, done = 0, complete = 0, touched = false;
    const story = opening({
      roads, events: events.events, film, car: () => car,
      switchCar: async (id) => {
        cars.push(id);
        if (id === 'super') await pause(10);
        car = { id, h: 0, settle() {} };
      },
      put(x, y, heading) { Object.assign(car, { x, y, heading }); },
      setNav: (v) => { nav = v; }, ready: async () => {}, auto: (v) => auto.push(v),
      release: () => film.release(camera), done: () => done++, finish: () => complete++,
      words: () => '', touched: () => touched, caption() {}, curtain() {}, uncover() {}, title() {}, climate() {},
    });
    const running = story.start();
    const until = async (condition) => {
      for (let n = 0; n < 150 && !condition(); n++) await pause(10);
      assert(condition(), '开场等待超时');
    };
    if (skipAt === 'load') {
      await until(() => cars.length);
      story.skip();
    } else {
      for (let i = 0; i < 3; i++) {
        const before = nav;
        await until(() => nav && nav !== before && film.on);
        touched = i === 1;
        story.step(.1);
        if (touched) assert(!film.on && !auto.at(-1), '主动接管仍被代驾控制');
        else {
          film.frame(camera, OX, OY, 2.7);
          assert(!film.on && auto.at(-1), '没有输入却丢了代驾');
        }
        nav.progress = nav.length;
        story.step(.1);
      }
      await until(() => complete && film.on);
      if (skipAt === 'title') story.skip();
      else film.frame(camera, OX, OY, 7.1);
    }
    await running;
    await until(() => done);
    story.skip();
    assert.equal(done, 1);
    assert.equal(complete, 1);
    assert.deepEqual(cars, skipAt === 'load' ? ['super', 'D'] : ['super', 'awd', 'box', 'D']);
  }
  for (const skip of ['load', 'title', 'none']) await intro(skip);
  console.log('镜头、交车、低晃动、隧道、冲线、倒带和三段真实路线通过');
}
