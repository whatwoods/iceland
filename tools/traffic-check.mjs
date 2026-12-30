// 车流、并线、制动和冲线的确定性回归。node tools/traffic-check.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { on } from '../src/game/bus.js';
import { Race, advanceDriver, bodyOverlap } from '../src/game/race.js';
import { feedback, rivalView, viewBounds } from '../src/game/rival-motion.js';
import { signalGeometry, signals } from '../src/game/rival-material.js';
import { buildCourse, coursePoint } from '../src/game/course.js';
import './drive/hooks.mjs';
import { roadCars } from '../src/world/road-cars.js';
import { roundabouts } from '../src/world/directions.js';
import { carGeometry, farGeometry, loadCar } from '../src/fleet.js';
import fleet from '../src/generated/traffic.js';
import garage from '../src/generated/garage.js';
import events from '../src/generated/events.js';

const { roadLife } = await import('../src/world/road-life.js');
const measure = process.argv.includes('--measure');
const dt = 1 / 60, details = {};
const test = (ok, label) => { if (!measure) assert.ok(ok, label); };
const near = (a, b) => Math.abs(a - b) < 1e-5;
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));

// 直道假路网，偏置正好 1.68m。只用实际车流的移动、接触、绘制逻辑。
const off = 3 * .56;
const roads = {
  edges: [], links: [], nearest: () => null, next: () => null,
  ahead(v, dir, d) { return [v.x, v.y + dir * d, 0, dir]; },
};
for (const id of roundabouts) {
  roads.edges[id] = { id, a: id, b: id };
  roads.links[id] = [];
}
const scene = new T.Scene(), ground = { roads, roadSurface: () => 0, geo: { type: () => 0 } };
const life = roadLife(scene, ground, { u: {} }, {
  async add(gen) { let n; do n = gen.next(); while (!n.done); return n.value; },
});
function fixture() {
  const s = { x: 0, y: 0, dx: 0, dy: 5000, len: 5000, i: 0, half: 3, along: 0 };
  s.edge = { id: -1, attr: ['1','',0,2,0,0], a: -1, b: -2, length: s.len, segs: [s] };
  life.clear();
  life.reset();
  roads.nearest = () => null;
  const car = { x: off, y: 1000, h: 0, vx: 0, vy: 16.2, speed: 16.2, heading: 0, impact: 0 };
  life.step(car, dt, 1);
  function add(y, speed = 16, dir = 1, type = 0) {
    const v = { id: life.list().length + 1, heavy: fleet[type].kind === 'heavy', x: dir * off, y, h: 0, s, t: y / s.len, dir,
      speed, target: speed, ux: 0, uy: dir, yieldOffset: 0, pullOver: 0, fade: 1, type,
      width: fleet[type].width, length: fleet[type].length, shade: 0xacd4eb };
    life.list().push(v);
    return v;
  }
  return { car, add };
}
function tap(speed, lateral = 0, impact = 0) {
  const { car, add } = fixture();
  const v = add(car.y + (4 + fleet[0].length) * .5 - .075 - speed * dt, speed);
  car.x += lateral;
  car.impact = impact;
  life.step(car, dt, 1);
  const out = { player: +car.vy.toFixed(2), lead: +v.speed.toFixed(2), impact: +car.impact.toFixed(2) };
  test(life.metrics.collisions === 1 && !life.metrics.penetrations, '接触后脱离');
  return out;
}
// 额外把大车放到通常仅出越野车的窄路，检查会车时车头、车尾都让得开。
const id = name => fleet.findIndex(c => c.id === name);
const truck = id('truck'), bus = id('bus'), tractor = id('tractor'), suv = id('cruiser');
const pairs = [[0,0],[0,tractor],[truck,truck],[tractor,tractor],[truck,bus],[bus,tractor],[suv,suv],[suv,id('bronco')]];
let clearance = Infinity, meetings = 0;
for (const half of [2.15, 2.5, 2.75, 3, 3.3, 3.7]) for (const [a, b] of pairs) {
  const { car, add } = fixture();
  car.y = 200; car.speed = car.vy = 0;
  const v = add(1000, half < 2.5 ? 10 : 20, 1, a), w = add(1090, v.speed, -1, b);
  v.s.half = half;
  v.s.edge.highland = half < 2.5;
  for (let i = 0; i < 600 && v.y - w.y < 15; i++) {
    life.step(car, dt, 1);
    if (Math.abs(v.y - w.y) < .5 * (v.length + w.length))
      clearance = Math.min(clearance, Math.abs(v.x - w.x) - .5 * (v.width + w.width));
  }
  test(v.y - w.y >= 15, '会车不能卡死');
  meetings++;
}
test(clearance > .1, '窄路会车全车身有余量');
details.meetings = { count: meetings, clearance: +clearance.toFixed(2) };
let following = 0, stops = 0, avoidable = 0;
for (const range of [25, 35, 45, 55, 65, 75, 85])
  for (const lead of [0, 6, 12, 16])
    for (const kind of [0, bus]) {
      const { car, add } = fixture();
      car.y = 200; car.speed = car.vy = 0;
      const v = add(1000, 22), w = add(1000 + range, lead, 1, kind);
      const room = range - (v.length + w.length) / 2;
      const enough = room > (v.speed ** 2 - lead ** 2) / (2 * 7) + 6;
      let hard = false;
      for (let i = 0; i < 15 / dt; i++) {
        const before = v.speed;
        w.speed = w.target = lead;
        life.step(car, dt, 1);
        if (before - v.speed > 11 * dt) hard = true;
        test(w.y - v.y >= (v.length + w.length) / 2, '追上慢车不能穿车');
      }
      if (hard) {
        stops++;
        if (enough) avoidable++;
      }
      following++;
    }
test(!avoidable, '刹距足够时提前减速，不能最后一帧骤停');
details.following = { count: following, stops, avoidable };
const impacts = [], stopListening = on('bump', e => impacts.push(e));
details.tap = tap(16);
details.crash = tap(0);
tap(0, .5);
stopListening();
test(impacts.length === 2 && impacts.every(e=>e.closing>15) && impacts[1].left > .4, '轻擦、正撞与左侧追尾的声音事件');
test(details.tap.player > 15.8 && details.tap.lead > 15.8, '同向追尾不能瞬间刹停前车，玩家不倒弹');
test(details.tap.impact >= .12 && details.tap.impact < .48, '轻擦算接触，不断连段');
test(details.crash.player < 1 && details.crash.impact > .48, '高速撞停着的车仍会停下、断连段');
test(tap(16, 0, .91).impact >= .91, '轻擦不抹掉同帧更重的碰撞');
for (const [id, body] of Object.entries(garage)) {
  const { car, add } = fixture();
  car.id = id;
  const v = add(car.y + (body.length + fleet[0].length) * .5 + .04, 0);
  life.step(car, dt, 1);
  test(!life.metrics.collisions, '车头尚未碰到 ' + id);
  car.y += .08;
  life.step(car, dt, 1);
  test(life.metrics.collisions === 1 && !life.metrics.penetrations, '车头接触位置 ' + id);
  car.y = v.y;
  car.x = v.x + body.width * .46 + v.width * .5 + .04;
  v.touch = false;
  life.step(car, dt, 1);
  test(life.metrics.collisions === 1, '留出后视镜 ' + id);
  car.x -= .08;
  life.step(car, dt, 1);
  test(life.metrics.collisions === 2 && !life.metrics.penetrations, '车侧接触位置 ' + id);
}
{
  const { car, add } = fixture();
  const v = add(car.y + 21, 18);
  v.target = 0;
  life.step(car, dt, 1);
  test(v.brake === 1, '前车减速立即亮灯');
  v.target = 23;
  for (let i = 0; i < 5; i++) life.step(car, dt, 1);
  test(v.brake === 1, '松开踏板不会闪烁');
  for (let i = 0; i < 38; i++) life.step(car, dt, 1);
  test(v.brake === 0, '松刹后灯熄灭');
}
{
  const { car, add } = fixture();
  car.y = 4987;
  car.speed = car.vy = 0;
  const v = add(4999.96, 12);
  for (let i = 0; i < 90; i++) life.step(car, dt, 1);
  test(v.finished && v.fade === 1 && v.brake === 1 && !v.speed, '断头路到头时近车停稳，不凭空消失');
  car.y = 4997;
  car.vy = car.speed = 15;
  life.step(car, dt, 1);
  test(life.metrics.collisions === 1 && !life.metrics.penetrations, '路尽头停靠车辆不可穿过');
  car.y = 4700;
  for (let i = 0; i < 5; i++) life.step(car, dt, 1);
  test(v.fade > 0 && v.fade < 1, '驶远才逐步退场');
  for (let i = 0; i < 55; i++) life.step(car, dt, 1);
  test(!life.list().includes(v), '释放远处已停靠的车辆');
}
{
  const { car, add } = fixture();
  const far = add(1700);
  for (let i = 0; i < 6; i++) add(1440 + 32 * i);
  const front = add(1017);
  roads.nearest = () => front;
  life.step(car, dt, 0);
  test(life.list().includes(front) && !life.list().includes(far), '换低画质先退最远车辆');
}
{
  const v = { x: 0, y: 0, ux: 0, uy: 1, speed: 20 };
  for (let i = 0; i < 18; i++) {
    v.x += 3 * dt; v.y += 20 * dt;
    feedback(v, 20, v.x - 3 * dt, v.y - 20 * dt, dt);
  }
  test(v.viewYaw > .13 && v.viewYaw < .16 && !v.brake, '并线车头跟随行进方向');
  Object.assign(v, { viewYaw: Math.PI - .01, ux: -.01, uy: -1 });
  feedback(v, 20, v.x, v.y + 20 * dt, dt);
  test(Math.abs(wrap(v.viewYaw - Math.PI)) < .02, '过正负 π 不掉头');
}
// 同一段直路以 30 Hz 更新对手，60 Hz 更新玩家，按不同显示频率逐帧核对位移。
details.rivalStepError = {};
for (const hz of [30, 60, 120, 144]) {
  const course = buildCourse(null, { points: [[0,0],[5000,0]] });
  const race = new Race(events.events.find(e => e.id === 'duel-01'), course), d = race.ai[0];
  race.phase = 'running';
  d.meters = 500;
  d.speed = 55;
  Object.assign(d.pose, coursePoint(course, d.meters));
  let tick = 0, last, error = 0;
  for (let frame = 1; frame <= hz; frame++) {
    const t = frame / hz;
    while (tick < Math.floor(t / dt + 1e-8)) {
      tick++;
      race.pendingTime += dt;
      if (tick % 2) continue;
      advanceDriver(d, race, race.pendingTime, null, []);
      race.pendingTime = 0;
    }
    if (tick < 2) continue;
    const x = race.rivalView(d, null, race.viewOffset(t - tick * dt, dt)).x;
    if (last != null) error = Math.max(error, Math.abs(x - last - d.speed / hz));
    last = x;
    test(near(d.pose.x, d.meters) && near(race.rivalView(d).x, d.meters), '显示不改变碰撞与计分位置');
  }
  details.rivalStepError[hz] = +error.toFixed(5);
  test(error < .01, hz + ' Hz 高速跟车位移误差小于一厘米');
}
{
  const course = buildCourse(null, { points: [[0,0],[50,0],[50,50]] });
  const race = new Race(events.events.find(e => e.id === 'duel-01'), course), d = race.ai[0];
  Object.assign(d, { meters: 50 - 20 * dt, lane: -2, speed: 10 });
  Object.assign(d.pose, coursePoint(course, d.meters), { y: -d.lane });
  advanceDriver(d, race, 2 * dt, null, race.grid);
  const { x, y } = race.rivalView(d, null, -dt);
  const after = race.rivalView(d, null, dt);
  test(after.x + after.y > x + y && Math.hypot(after.x - x, after.y - y) < .4, '内侧车道越过直角接缝不倒退');
}
{
  const course = buildCourse(null, { points: [[0,0],[0,50],[50,50]] });
  const race = new Race(events.events.find(e => e.id === 'duel-01'), course), d = race.ai[0];
  race.phase = 'running';
  Object.assign(d, { meters: 49.1, lane: 2, speed: 15 });
  Object.assign(race.auto, { meters: 48, lane: -1.5 });
  for (const v of race.grid) Object.assign(v.pose, coursePoint(course, v.meters), { x: v.lane });
  advanceDriver(d, race, dt * 2, null, race.grid);
  const { x, y } = race.rivalView(d, null, dt);
  advanceDriver(d, race, dt * 2, null, race.grid);
  const stopped = race.rivalView(d, null, -dt);
  test(!d.speed && d.meters === d.fromMeters && near(x, stopped.x) && near(y, stopped.y) &&
      !bodyOverlap(stopped, race.auto.viewPose),
    '急弯处三个车道候选都被挡住，取消前进的物理步不应显示先前推再回撤');
}
// road-01 在 4086 米处上跨支路。用同一俯视位置分别检验桥上、桥下和同层碰撞。
for (const height of [17.63, 24.80, 31.9]) {
  const course = buildCourse(null, { points: [[0, 0], [0, 500]] });
  course.parts[0].s.otherLevel = [{}];
  const race = new Race(events.events.find(e => e.id === 'duel-01'), course), d = race.ai[0];
  Object.assign(d, { meters: 50, lane: 0, speed: 4, viewYaw: 0 });
  Object.assign(d.pose, coursePoint(course, d.meters));
  const ground = { roadHeight: () => 24.76, contact: (x, y, level) => ({ h: level + .04 }) };
  const car = race.viewer = { x: 0, y: 50, heading: Math.PI / 2, h: height, speed: 6, vx: 6, vy: 0, ground };
  const same = height === 24.80;
  race.phase = 'running';
  race.playerView(null, 0);
  const shown = race.rivalView(d, null, 0);
  test((Math.hypot(car.x, car.y - 50) + Math.hypot(shown.x, shown.y - 50) > .01) === same, '立交显示只分离同层车辆');
  car.x = 0; car.y = 50;
  race.step(1 / 30, car);
  test((Math.hypot(car.x, car.y - 50) > .01) === same && !!car.impact === same, '立交碰撞和冲击只作用于同层车辆');
}
{
  // 侧擦时双方要分摊横移。暂停后音频按物理位置预读，不能让画面再推一次。
  const course = buildCourse(null, { points: [[0, 0], [0, 500]] });
  const race = new Race(events.events.find(e => e.id === 'duel-01'), course), d = race.ai[0];
  Object.assign(d, { meters: 50, lane: 0, viewYaw: 0 });
  Object.assign(d.pose, coursePoint(course, d.meters));
  const car = race.viewer = { x: 1.4, y: 49, speed: 12, heading: -.1 };
  race.playerView(null, 0);
  const { x, y } = race.rivalView(d, null, 0), playerX = car.x, playerY = car.y;
  test(x !== d.pose.x && playerX !== 1.4, '两车分摊侧擦位移');
  for (let frame = 0; frame < 10; frame++) {
    car.x = 1.4;
    car.y = 49;
    if (frame % 2) test(race.rivalView(d).x === d.pose.x, '音频预读物理坐标');
    race.playerView(null, 0);
    const p = race.rivalView(d, null, 0);
    test(p.x === x && p.y === y && car.x === playerX && car.y === playerY, '暂停重画时车身不漂移');
  }
}
{
  // 玩家贴着房车过直角弯。物理车道仍平行，画面上的房车已提前转向。
  const course = buildCourse(null, { points: [[0,0],[0,50],[50,50]] });
  const race = new Race(events.events.find(e => e.id === 'circuit-01'), course), [a, b] = race.ai;
  const me = race.viewer = { x: 0, y: 43.5, heading: 0, ux: 0, uy: 1, speed: 3, bounds: race.auto.pose.bounds };
  race.phase = 'running';
  Object.assign(a, { meters: 46.5, speed: 6, lane: 1.8, viewYaw: 0 });
  Object.assign(a.pose, coursePoint(course, a.meters), { x: a.lane });
  let prev;
  for (let frame = 0; frame < 80; frame++) {
    const t = frame / 240;
    me.x = 0;
    me.y = frame < 45 ? 43.5 + 3 * t : 40;
    race.playerView(null, t);
    const p = race.rivalView(a, null, t);
    test(!bodyOverlap(me, p) && (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) < .06),
      '手动贴车转弯不穿模，脱离后平稳回正');
    prev = { ...p };
  }
  test(a.pose.y === 46.5 && a.meters === 46.5, '贴车修正不能改变物理位置');
  // 前后两台对手夹紧时，解开一对不能把中间的车再挤回玩家车身。
  me.y = 20;
  Object.assign(a, { meters: me.y + me.bounds.length + a.pose.bounds.length - .5, speed: 0, lane: 0 });
  Object.assign(b, { meters: a.meters + a.pose.bounds.length + b.pose.bounds.length + .15, lane: 0 });
  race.playerView(null, 5);
  const p = race.rivalView(a, null, 5), q = race.rivalView(b, null, 5);
  test(!bodyOverlap(p, me) && !bodyOverlap(p, q), '三车贴身时玩家和对手都分离');
}
{
  const course = buildCourse(null, { points: [[0,0],[5000,0]] });
  const race = new Race(events.events.find(e => e.id === 'duel-01'), course);
  const d = race.ai[0];
  race.phase = 'result'; race.elapsed = 70;
  d.meters = 4990; d.speed = 20; d.lane = 0;
  Object.assign(d.pose, coursePoint(course, d.meters));
  for (let i = 0; i < 90 && !d.finish; i++) race.coast(dt);
  const at = race.rivalView(d);
  test(d.finish > race.elapsed + .25 && at.x >= 5000 && at.x < 5001, '玩家先完赛，对手冲线当帧无跳跃');
  const x = at.x;
  race.pendingTime = dt;
  const prev = race.rivalView(d, null, race.viewOffset(0, dt));
  test(near(prev.x, d.fromMeters), '滑行镜头按物理步插值，过线当帧能显示线前位置');
  race.coast(.2);
  test(race.rivalView(d).x > x && d.pose.x === 5000 && race.elapsed === 70, '冲线继续前进但不改计时和判定位置');
  race.coast(1.5);
  test(race.rivalView(d)?.fade > 0 && race.rivalView(d).fade < 1, '渐隐');
  race.coast(.6);
  test(!race.rivalView(d), '收起冲线车和反光');
}
{
  const course = buildCourse(null, { points: [[0, 0], [5000, 0]] });
  const race = new Race(events.events.find(e => e.id === 'road-01'), course);
  const [lead, tail] = race.ai;
  Object.assign(race, { phase: 'running', elapsed: 50, prev: { x: 4999.9, y: 0 }, next: race.checks.length - 1 });
  race.aim();
  course.progress = 4999.9;
  Object.assign(lead, { meters: 5000, finish: 49.7, speed: 45, lane: 0 });
  Object.assign(tail, { meters: 4998, speed: 45, lane: 2 });
  for (const d of [lead, tail]) Object.assign(d.pose, coursePoint(course, d.meters), { y: -d.lane });
  const x = race.rivalView(lead, null, dt / 2).x;
  race.step(2 * dt, { x: 5001.4, y: 0, vx: 45, vy: 0, speed: 45, heading: Math.PI / 2 });
  test(near(race.elapsed, 50 + .1 / 45) && race.rivalView(lead, null, -dt).x > x, '成绩校正到过线瞬间不回拨前车');
  const left = course.length - tail.meters;
  race.coast(dt);
  test(near(tail.finish, 50 + 2 * dt + left / tail.speed), '滑行中的后车从整步末尾计时');
}
{
  const course = buildCourse(null, { points: [[0, 0], [5000, 0]] });
  const race = new Race({ ...events.events.find(e => e.id === 'duel-01'), leg: 1 }, course), d = race.ai[0];
  race.strength = 1;
  Object.assign(d, { meters: 4998.4, lane: 0, speed: 45, factor: 1.5 });
  Object.assign(d.pose, coursePoint(course, d.meters));
  advanceDriver(d, race, 2 * dt, null, race.grid);
  const shown = race.rivalView(d, null, dt / 2);
  test(Math.abs(shown.x - 5000.275) < .001 && !d.finish && d.pose.x < 5000, '提前采样跨过终点时连续滑行，不提前记成绩');
}
{
  const u = { daylight: { value: 0 }, wetness: { value: .7 } }, paint = roadCars(u);
  const { car, add } = fixture(), v = add(car.y + 10);
  const draw = () => {
    paint(car, [v], car.x, car.y, { x: 0, z: 3 }, false);
    return u.wetLamp.value[0].w;
  };
  const idle = draw();
  v.brake = 1;
  test(idle > 0 && draw() > idle * 3, '湿路红色反光随刹车变亮');
}
{
  // 两车之间只有 2 cm 净空，车头转角必须随之收窄。
  const course = buildCourse(null, { points: [[0,0],[5000,0]] });
  const race = new Race(events.events.find(e => e.id === 'road-01'), course);
  const [a, b] = race.ai;
  race.grid = [a, b];
  a.viewYaw = Math.PI / 2 + .24;
  b.viewYaw = Math.PI / 2 - .24;
  b.pose.x = a.pose.x;
  b.pose.y = a.pose.y + a.pose.bounds.width + b.pose.bounds.width + .02;
  const box = d => Object.assign(race.rivalView(d), { bounds: d.pose.bounds });
  test(!bodyOverlap(box(a), box(b)), '并线转向不能让车尾穿过邻车');
  b.pose.y += 10;
  test(near(box(a).uy, -Math.sin(.24)), '旁边有空间时恢复并线转角');
}
{
  const { car, add } = fixture();
  const v = add(car.y + 65);
  const draw = () => life.render(car, 0, 0, dt, 1, true, 'winter');
  const layers = () => scene.children[0].children
    .filter(m => m.count && m.geometry.attributes.roadSignal)
    .map(m => m.geometry.attributes.roadSignal.getY(0));
  const fetch = globalThis.fetch;
  try {
    globalThis.fetch = async url => new Response(readFileSync(new URL('../public/' + url, import.meta.url)));
    draw();
    // 原生解压由异步流完成。等同一对已发出的请求，再检查切档首帧。
    await Promise.all(['-dot', '-far'].map(lod => loadCar(fleet[v.type].id, lod)));
    await new Promise(resolve => setImmediate(resolve));
    draw();
    test(layers().length === 1 && layers()[0] < 1 && layers()[0] > 0, '解码后的第一帧从远车渐入');
    for (let i = 0; i < 25; i++) draw();
    test(layers().length === 1 && layers()[0] === 1, '远车画满');
    for (const distance of [48, 61]) {
      v.y = car.y + distance;
      draw();
      const [far, close] = layers();
      test(far > 0 && far < 1 && close < 0 && near(far, -close), '远近车型换档用互补覆盖率');
      for (let i = 0; i < 20; i++) draw();
      test(layers().length === 1 && layers()[0] === 1, '完成换档后恢复单次绘制');
    }
    // 模拟资源到达时玩家已经占住生成点。真实网格已就绪，不能突然显形并将玩家挤开。
    const late = fixture(), c = late.car, arriving = late.add(c.y, 0);
    const drawLate = () => life.render(c, 0, 0, dt, 1, true, 'winter');
    drawLate();
    life.step(c, dt, 1);
    test(!layers().length && !life.list().length && !life.metrics.collisions && c.y === 1000, '占住车位时不显形、无接触和尾灯残影');
    arriving.y = c.y + 9;
    drawLate();
    test(!layers().length && !life.list().length, '即将追上时也不突然生成');
    arriving.y = c.y + 35;
    drawLate();
    test(layers().length === 1 && life.list()[0] === arriving, '留够反应距离后再呈现车体和信号');
    arriving.y = c.y;
    arriving.t = c.y / arriving.s.len;
    drawLate();
    life.step(c, dt, 1);
    test(layers().length === 1 && life.metrics.collisions === 1, '已经见过的车不会在接触前消失');
    const opposite = fixture();
    opposite.add(opposite.car.y + 5, 16, -1);
    life.render(opposite.car, 0, 0, dt, 1, true, 'winter');
    test(layers().length === 1 && life.list().length === 1, '正常车道上的对向来车保持可见');
    const convoy = fixture(), a = convoy.add(1029), b = convoy.add(1029);
    life.render(convoy.car, 0, 0, dt, 1, true, 'winter');
    test(life.list().length === 1 && life.list()[0] === a, '后到的模型不和可见车体重叠');
    b.y = 1040;
    life.render(convoy.car, 0, 0, dt, 1, true, 'winter');
    test(life.list().length === 2, '车距充足后同车型恢复显示');
  } finally { globalThis.fetch = fetch; }
}
function file(name) {
  const bytes = readFileSync(new URL('../public/cars/' + name + '.bin', import.meta.url));
  const n = bytes.readUInt32LE(0);
  return { id: name.replace(/-(dot|far)$/, ''), ...JSON.parse(bytes.subarray(4, n + 4)), stream: bytes.subarray(n + 4) };
}
let lens = 0, panel = 0;
const ids = new Set([...Object.keys(garage), ...fleet.map(v => v.id)]);
function checkEnvelope(id, geometry, wheel) {
  const box = viewBounds[id], p = geometry.attributes.position.array;
  for (let i = 0; i < p.length; i += 3) {
    const x = wheel ? wheel.x + p[i] * wheel.scale[0] : p[i];
    const z = wheel ? wheel.z + p[i + 2] * wheel.scale[2] : p[i + 2];
    if (Math.abs(x) > box.width + 1e-6 || Math.abs(z + box.tail) > box.length + 1e-6)
      test(false, id + ' 的显示盒未覆盖实际网格');
  }
}
for (const id of Object.keys(garage)) {
  const gen = carGeometry(file(id));
  let next;
  do next = gen.next(); while (!next.done);
  const { geo, wheelGeo, wheels } = next.value;
  for (const g of Object.values(geo)) checkEnvelope(id, g);
  for (const wheel of wheels) for (const g of [wheelGeo.tyre, wheelGeo.rim]) checkEnvelope(id, g, wheel);
}
for (const name of [...Array.from(ids, id => id + '-far'), ...fleet.map(v => v.id + '-dot')]) {
  const body = file(name), gen = farGeometry(body);
  let next;
  do next = gen.next(); while (!next.done);
  if (garage[body.id] && name.endsWith('-far')) checkEnvelope(body.id, next.value.geometry);
  const g = signalGeometry(next.value.geometry, body, 4);
  const attr = g.attributes.roadSignal, parts = g.attributes.bodyPaint;
  const has = body.chunks.some(c => c[0] === 'brake');
  test(parts.array.includes(2) === has && (attr.getZ(0) > 0) === has, '原车尾灯标记 ' + name);
  test(Math.abs(attr.getZ(0)) > .4 && attr.getW(0) > .9, '尾灯位置 ' + name);
  if (has) {
    lens++;
    for (let i = 0; i < parts.count; i++) if (parts.getX(i) === 2)
      test(g.attributes.color.array[i * 3] === 120, '无串色 ' + name);
  } else panel++;
  signals({ geometry: g, count: 0 }, .46, -.25);
  test(near(attr.getX(0), .46) && attr.getY(0) === -.25 && attr.getY(1) === 1, '每台车独立刹车、覆盖率');
  g.dispose();
}
// 后车比前车稍靠外，想换道时横向距离先减小再增大。这一步不能把后车锁死在前车尾后。
for (const side of [-1, 1]) for (const blocked of [false, true]) {
  const course = buildCourse(null, { points: [[0, 0], [5000, 0]] });
  course.parts[0].s.half = 3.3;
  course.parts[0].s.edge.attr[2] = 0;
  const event = { ...events.events.find(e => e.id === 'road-05'), rivals: ['pickup', 'awd', 'box', 's14', 'rx7', 'C'] };
  const race = new Race(event, course, 'C', 'normal', null, 'open');
  const [a, b, c] = race.ai;
  const at = (d, meters, lane, factor, preference = side) => {
    Object.assign(d, { meters, lane, preference, factor, speed: 29 });
    Object.assign(d.pose, coursePoint(course, meters));
    d.pose.x += d.pose.uy * lane;
    d.pose.y -= d.pose.ux * lane;
  };
  at(a, 220, side * 1.44, .78);
  at(b, 214.4, side * 1.95, 1.15);
  at(c, 214.4, -side * 1.95, .78, -side);
  const traffic = blocked ? [a, b, c] : [a, b];
  let passed = Infinity;
  for (let tick = 0; tick < 360; tick++) {
    const prev = b.lane;
    for (const d of traffic) advanceDriver(d, race, 1 / 30, null, traffic);
    test(!bodyOverlap(a.pose, b.pose) && !(blocked && bodyOverlap(b.pose, c.pose)), '超车时车身不相穿');
    test(Math.abs(b.lane - prev) < .12, '超车不能瞬移到另一车道');
    if (b.meters > a.meters + 6) passed = Math.min(passed, tick / 30);
  }
  test(passed < 12 && (blocked ? passed > 4 : passed < 4), '空车道及时超车，并行车挡住则等待');
}


details.meshes = { lens, panel };
console.log(JSON.stringify(details));

// 可选的全赛历重放，包含真实发车倒计时和追逐赛的先行阶段。复测道路折角与交叉口。
if (process.argv.includes('--races')) {
  const { Roads } = await import('../src/world/roads.js');
  const { rivalStrength } = await import('../src/drive/parts.js');
  const { default: graph } = await import('../src/generated/roads.js');
  const roads = new Roads();
  for (const _ of roads.build(graph, events.events)) {}
  const { motion, plain, OX, OY, STEP } = await import('./drive/island.mjs');
  const { rewinder } = await import('../src/game/rewind.js');
  // 连续追尾时玩家每隔一个物理步才被碰撞推回。显示间距不能跟着一帧近、一帧远。
  {
    const e = { ...events.events.find(e => e.id === 'duel-01'), rivals: ['camper'], leg: 1 };
    const course = buildCourse(null, { points: [[OX, OY], [OX, OY + 2300]] });
    const race = new Race(e, course, 'S', 'normal', null, 'super'), d = race.ai[0];
    const car = motion(plain(0), 'super');
    car.reset(OX, OY + 500, 0);
    car.settle(OX, OY + 500, 0, 63);
    Object.assign(race, { phase: 'running', strength: 1, viewer: car });
    Object.assign(d, { meters: 508.5, lane: 0, speed: 12, factor: .4, viewYaw: 0 });
    Object.assign(d.pose, coursePoint(course, d.meters));
    let last;
    for (let tick = 1; tick <= 16; tick++) {
      car.mark();
      car.step(STEP, { steer: 0, gas: 0, brake: 0 });
      race.pendingTime += STEP;
      if (!(tick % 2)) {
        race.step(race.pendingTime, car);
        race.pendingTime = 0;
      }
      const x = car.x, y = car.y, offset = race.viewOffset(0, STEP);
      car.beginView(0);
      race.playerView(null, offset);
      const p = race.rivalView(d, null, offset), gap = p.y - car.y;
      if (tick >= 8) test(Math.abs(car.x - x) < .01 && Math.abs(gap - last) < .04, '追尾接触期间玩家和对手间距不反复跳变');
      last = gap;
      car.endView();
      test(car.x === x && car.y === y, '手动贴车显示不能回写驾驶内核');
    }
  }
  // 短按倒带 2.5 秒，松手时对手正在过直角弯。覆盖最后一帧倒放和首个新赛事步。
  for (const [id, mode, tick, index] of [['circuit-01', 'hard', 412, 1], ['circuit-07', 'normal', 3016, 0]]) {
    const e = events.events.find(e => e.id === id);
    const race = new Race(e, buildCourse(roads, e), e.class, mode), d = race.ai[index];
    const car = motion(plain(0), 'D'), tape = rewinder(), combo = { restore() {} };
    const start = race.auto.pose;
    car.reset(start.x, start.y, Math.atan2(start.ux, start.uy));
    race.strength = rivalStrength(race.auto.model);
    function advance() {
      car.mark();
      race.pendingTime += STEP;
      if (race.pendingTime < 2 * STEP) return;
      race.step(race.pendingTime, car, { autopilot: true });
      race.pendingTime = 0;
    }
    for (let i = 0; i < tick * 2; i++) {
      advance();
      if (race.phase === 'running') tape.record(STEP, car, race, combo);
    }
    test(tape.start(car, race, combo), '弯道有足够的倒带记录 ' + id);
    while (!tape.play(1 / 120, false, car, race)) {
      car.mark();
      race.rivalView(d, roads, 0);
    }
    let prev = { ...race.rivalView(d, roads, 0) };
    tape.finish(car, race, combo);
    for (let f = 0; f <= 16; f++) {
      if (f && f % 4 === 0) advance();
      const p = race.rivalView(d, roads, race.viewOffset((f % 4) / 240, STEP));
      test(Math.hypot(p.x - prev.x, p.y - prev.y) < .1 && p.ux * prev.ux + p.uy * prev.uy > Math.cos(.1),
        '弯中松开倒带，位置和车头不跳 ' + id + ' 帧 ' + f);
      prev = { ...p };
    }
  }
  // 困难模式近车并行和环赛直角弯，物理步边界不应出现「停一帧、再补两帧」或车头瞬转。
  for (const [id, index, at] of [['road-11', 0, 848], ['circuit-01', 1, 113]]) {
    const e = events.events.find(e => e.id === id);
    const race = new Race(e, buildCourse(roads, e), e.class, 'hard'), d = race.ai[index];
    race.strength = rivalStrength(race.auto.model);
    const player = {};
    let prev, frames = 0;
    for (let i = 0; i < 1800 && d.meters < at + 2; i++) {
      race.step(1 / 30, player, { autopilot: true });
      if (d.meters < at - 2) continue;
      for (let f = -2; f < 2; f++) {
        const p = race.rivalView(d, roads, f / 120);
        if (prev) {
          const move = (p.x - prev.x) * p.ux + (p.y - prev.y) * p.uy;
          if (id === 'road-11') test(Math.abs(move - d.speed / 120) < .01, '并行不误判前车刹停');
          test(p.ux * prev.ux + p.uy * prev.uy > Math.cos(.1), '弯道相邻画面车头方向连续');
        }
        prev = { ...p };
        frames++;
      }
    }
    test(frames > 8, '已到达复测路段 ' + id);
  }
  const dt = 1 / 30, totals = { races: 0, views: 0, leaps: 0, physical: 0, visual: 0, samples: 0, reverse: 0, brakes: 0, suddenStops: 0 };
  for (const e of events.events.filter(e => e.rivals?.length || ['road','duel','cross','circuit'].includes(e.type))) {
    const race = new Race(e, buildCourse(roads, e), e.class);
    if (!e.special) race.strength = rivalStrength(race.auto.model);
    if (e.rule === 'catch') race.stage();
    // 同车道前后 0.4 秒冲线，核对滑行直到渐隐。终点恰好在路口时也不能退回去。
    const { course } = race, pose = coursePoint(course, course.length), lane = 1.4;
    pose.x += pose.uy * lane;
    pose.y -= pose.ux * lane;
    for (const speed of [30, 45, 60]) {
      const first = { lane, speed, pose, finish: 70 }, next = { lane, speed, pose, finish: 70.4 };
      const finish = { course, elapsed: 70 }, last = { ...pose };
      for (let i = 1; i < 66; i++) {
        finish.coastTime = i * dt;
        const q = rivalView(first, finish, roads);
        const dx = q.x - last.x, dy = q.y - last.y;
        test(dx * last.ux + dy * last.uy > 0, '冲线不停顿、不倒退 ' + e.id);
        if (i > 12) {
          const b = rivalView(next, finish, roads);
          test(Math.hypot(b.x - q.x, b.y - q.y) > 4.8, '冲线滑行队列不重合 ' + e.id);
        }
        Object.assign(last, q);
      }
    }
    const player = { x: 0, y: 0, heading: 0, speed: 0, vx: 0, vy: 0 };
    const before = race.ai.map(d => d.lane), speed = race.ai.map(d => d.speed);
    const last = race.grid.map(() => ({}));
    for (let t = 0; t < Math.max(90, e.medals[0] * 1.5) && race.phase !== 'result'; t += dt) {
      race.step(dt, player, { autopilot: true });
      for (let i = 0; i < race.ai.length; i++) {
        const d = race.ai[i];
        if (d.finish) continue;
        if (Math.abs(d.lane - before[i]) > 3.501 * dt) totals.leaps++;
        before[i] = d.lane;
        if (speed[i] - d.speed > 4) totals.suddenStops++;
        speed[i] = d.speed;
        const shown = race.rivalView(d, roads);
        shown.bounds = d.pose.bounds;
        totals.views++;
        if (d.brake > .5) totals.brakes++;
        for (let j = 0; j < i; j++) {
          const other = race.ai[j];
          if (other.finish) continue;
          if (bodyOverlap(d.pose, other.pose)) totals.physical++;
          if (bodyOverlap(shown, other.currentPose)) totals.visual++;
        }
      }
      // 120 Hz 下检查每个半步和四分之一步，允许窄弯礼让时主动倒车。
      if (race.phase !== 'running') continue;
      for (let f = -2; f < 2; f++) for (const [i, d] of race.grid.entries()) {
        if (d.finish) continue;
        const p = race.rivalView(d, roads, dt * f / 4), prev = last[i];
        p.bounds = d.pose.bounds;
        if (prev.x != null && d.meters >= d.fromMeters &&
            (p.x - prev.x) * p.ux + (p.y - prev.y) * p.uy < -.03) totals.reverse++;
        prev.x = p.x;
        prev.y = p.y;
        totals.samples++;
        for (let j = 0; j < i; j++) {
          const other = race.grid[j];
          if (!other.finish && bodyOverlap(p, other.viewPose)) totals.visual++;
        }
      }
    }
    test(race.phase === 'result', '超时 ' + e.id);
    totals.races++;
  }
  console.log(JSON.stringify(totals));
  test(!totals.reverse, '正常前进时显示位置单帧回退不超过三厘米');
  test(!totals.leaps && !totals.physical && !totals.visual && totals.brakes > 0, '所有对手守换道速度上限，车身不重叠');
}
