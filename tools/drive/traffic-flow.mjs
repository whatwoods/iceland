// 普通道路交通的封闭场景。使用正式车身、寻路、制动、接触和让行，模拟路段与玩家轨迹。
import './hooks.mjs';
import * as T from 'three';
import fleet from '../../src/generated/traffic.js';
import garage from '../../src/generated/garage.js';
import { roundabouts } from '../../src/world/directions.js';
const { roadLife } = await import('../../src/world/road-life.js');
const measure = process.argv.includes('--measure'), dt = 1/60;
let count = 0, failed = 0;
const report = {};
function check(ok, label, details) {
  count++;
  if (ok) return;
  failed++;
  if (!measure) process.exitCode = 1;
  if (failed < 20) console.error(label, JSON.stringify(details));
}
const n = v => +v.toFixed(3);
const roads = { edges: [], links: [], nearest: () => null, next: () => null,
  ahead(v, dir, d) { return [v.s.x, v.y + dir * d, 0, dir]; },
};
for (const id of roundabouts) {
  roads.edges[id] = { id, a: id, b: id };
  roads.links[id] = [];
}
const ground = { roads, roadSurface: (s, t) => s.height(t * s.len), geo: { type: () => 0 } };
const life = roadLife(new T.Scene(), ground, { u: {} }, null);
function line(id = -1, x = 0, half = 3.3, height = () => 0) {
  const s = { x, y: 0, dx: 0, dy: 5000, len: 5000, i: 0, half, height, along: 0 };
  s.edge = { id, a: id * 2, b: id * 2 - 1, attr: ['1','',0,2,0,0], length: s.len, segs: [s] };
  return s;
}
const lane = (s, width) => Math.max(.42, Math.min(s.half - width * .51, s.half * .56));
function setup(s = line(), y = 1060) {
  life.clear();
  life.reset();
  const car = { id: 'rx7', x: s.x + lane(s, 1.8), y, h: s.height(y), heading: 0, vx: 0, vy: 0,
    speed: 0, impact: 0, hit: { s, t: y / s.len } };
  life.step(car, dt, 1);
  const add = (y, speed = 20, dir = 1, name = 'yaris', road = s) => {
    const type = fleet.findIndex(c => c.id === name), { width, length, kind } = fleet[type];
    const v = { id: life.list().length + 1, type, width, length, heavy: kind === 'heavy', ux: 0, uy: dir,
      x: road.x + dir * lane(road, width), y, h: road.height(y), s: road, t: y / road.len, dir,
      speed, target: speed, yieldOffset: 0, pullOver: 0, fade: 1 };
    life.list().push(v);
    return v;
  };
  const step = () => {
    car.y += car.vy * dt;
    car.hit.t = car.y / car.hit.s.len;
    car.h = car.hit.s.height(car.y);
    life.step(car, dt, 1);
  };
  return { car, s, add, step };
}
const assist = c => life.assist(c, { gas: 1, brake: 0 });
{
  const { car, add, step } = setup();
  const v = add(car.y + 1, 0);
  v.cover = 0;
  car.vy = car.speed = 21;
  const perceived = assist(car);
  step();
  check(!life.metrics.collisions && perceived.gas && !perceived.brake, '车模尚未到达时不能有隐形墙', life.metrics);
  car.x = v.x + 2.3; car.y = v.y;
  check(!life.closePass(car), '未装载车不能发擦身奖励');
  v.cover = 1;
  check(!!life.closePass(car), '可见车辆保留擦身');
  car.h = 8;
  check(!life.closePass(car), '桥上桥下不发擦身奖励');
  car.x = v.x; car.h = 0;
  const before = life.metrics.collisions;
  step();
  check(life.metrics.collisions === before + 1, '可见车辆接触生效');
}
{
  const { car, add, step } = setup();
  car.x = 30;
  const v = add(1000, 19), pending = add(1034, 0);
  pending.cover = 0;
  let speed = Infinity;
  for (let i = 0; i < 190; i++) {
    step();
    speed = Math.min(speed, v.speed);
  }
  check(speed > 18 && life.list().length === 1 && !v.brake, '等模型期间不能让可见前车凭空刹停', speed);
}
{
  const { car, add, step } = setup();
  car.hit.s = line(-2, 0, 3.3, () => 6);
  car.heading = Math.PI;
  const v = add(1010);
  for (let i = 0; i < 150; i++) step();
  check(Math.abs(v.yieldOffset) < .01 && !life.metrics.collisions, '桥下车不能让桥上反向玩家', v.yieldOffset);
}
{
  const { car, s, add, step } = setup();
  const v = add(1020, 18, 1, 'bus');
  car.x = v.x + 2.43;
  car.hit.s = line(-3, car.x - 1, 2);
  let min = v.speed;
  for (let i = 0; i < 180; i++) { step(); min = Math.min(min, v.speed); }
  check(min > 16 && !life.metrics.collisions, '公交车不因隔壁辅路停车而误刹', min);
  car.y = v.y - 19; car.vy = car.speed = 22;
  car.hit.t = car.y / s.len;
  const command = assist(car);
  check(command.gas && !command.brake, '玩家的自动巡航也应区分辅路', command);
  report.service = n(min);
}
{
  const { car, add, step } = setup(line(-1, 0, 3.3, y => .13 * (y - 1000)));
  const v = add(car.y - 47, 21);
  let light = 0;
  for (let i = 0; i < 285; i++) {
    step();
    if (!light && v.brake) light = car.y - v.y;
  }
  check(light > 32 && !life.metrics.collisions, '同坡前车要提前看见', { light, ...life.metrics });
  report.slope = n(light);
}
{
  const { car, add, step } = setup(line(), 4972);
  car.x += 30;
  const v = add(4900, 22);
  let light = 0, peak = 0;
  for (let i = 0; i < 800; i++) {
    const speed = v.speed;
    step();
    if (!light && v.brake) light = 5000 - v.y;
    peak = Math.max(peak, (speed - v.speed) / dt);
  }
  check(v.finished && v.brake && !v.speed && light > 25 && peak <= 8, '路尽头先亮灯再停稳', { light, peak, y: v.y });
  check(v.y + v.length / 2 < 5000, '车头不能冲出路尽头', v.y);
  report.end = { light: n(light), peak: n(peak) };
}
{
  const { car, s, add, step } = setup(line(), 4975);
  s.edge.street = true;
  const v = add(car.y - 65);
  for (let i = 0; i < 780; i++) step();
  check(!v.speed && v.brake && !v.finished, '断头路上的排队车辆不能提前退场');
  car.x += 15;
  for (let i = 0; i < 780; i++) step();
  check(v.finished && !v.speed && v.y > 4995, '让开车道后开到路头再停', v.y);
}
{
  const { car, add, s, step } = setup();
  s.edge.street = true;
  const v = add(car.y - 75, 20), w = add(car.y - 120, 21, 1, 'camry');
  let dark = 0, creep = 0;
  for (let i = 0; i < 1350; i++) {
    step();
    if (i > 1200) {
      if (!(v.brake && w.brake)) dark++;
      creep += (v.speed + w.speed) * dt;
    }
  }
  check(!life.metrics.collisions && !dark && creep < .001, '静止排队稳定亮灯，不蠕动', { dark, creep, ...life.metrics });
  car.speed = car.vy = 12;
  let go = -1;
  for (let i = 0; i < 420; i++) {
    step();
    if (go < 0 && v.speed > .01) go = i * dt;
  }
  check(go >= 0 && go < .5 && w.speed > 7 && !v.brake && !w.brake, '头车开走后队列恢复', { go, rear: w.speed });
  report.queue = { dark, creep: n(creep), go: n(go) };
}
const passes = {};
for (const test of ['parked', 'tractor', 'oncoming', 'town', 'bridge', 'bend', 'crest', 'rear', 'narrow']) {
  const { car, add, s, step } = setup();
  if (test === 'town') s.edge.street = true;
  if (test === 'bridge') s.edge.attr[4] = 1;
  if (test === 'narrow') { s.half = 2.5; car.x = lane(s, 1.8); }
  if (test === 'bend') roads.ahead = (v, dir, d) => [v.x + d * .6, v.y + d * .8, .6, .8];
  if (test === 'crest') s.height = y => Math.max(0, 5 - Math.abs(y - 1100) * .08);
  const v = add(1000);
  let lead = car, other = null;
  if (test === 'oncoming') other = add(1190, 19, -1, 'bus');
  if (test === 'tractor' || test === 'rear') {
    lead = add(1050, 9, 1, 'tractor');
    car.x = test === 'rear' ? -lane(s, 1.9) : 28;
    car.y = test === 'rear' ? 985 : 950;
    car.speed = car.vy = test === 'rear' ? 28 : 0;
  }
  let left = 0, side = Infinity, block = 0, rear = 0, start = -1;
  const length = (v.length + (lead.length || garage.rx7.length)) / 2;
  const width = (v.width + (lead.width || garage.rx7.width * .92)) / 2;
  for (let i = 0; i < 1200; i++) {
    step();
    if (v.yieldOffset < -.15 && start < 0) start = i * dt;
    left = Math.max(left, -v.yieldOffset);
    if (Math.abs(v.y - lead.y) < length) side = Math.min(side, Math.abs(v.x - lead.x) - width);
    if (other && other.y + other.length > v.y) block = Math.max(block, -v.yieldOffset);
    if (test === 'rear' && car.y < v.y + 10) rear = Math.max(rear, -v.yieldOffset);
  }
  roads.ahead = (v, dir, d) => [v.s.x, v.y + dir * d, 0, dir];
  passes[test] = { left: n(left), side: n(side), block: n(block), rear: n(rear), start: n(start), lead: n(v.y - lead.y) };
  if (['parked','tractor','oncoming','rear'].includes(test)) {
    check(v.y - lead.y > 14 && side > .2 && Math.abs(v.yieldOffset) < .05 && !life.metrics.collisions, '让开慢车再安全回右侧 ' + test, passes[test]);
    check(block < .05 && rear < .05, '先等迎面或后侧快车通过 ' + test, passes[test]);
  } else check(!left && !v.speed && v.brake === 1 && !life.metrics.collisions, '禁超和盲区等待 ' + test, passes[test]);
}
report.passes = passes;
{
  const { car, s, add, step } = setup();
  const v = add(1120, 20, -1), oncoming = add(920, 18, 1, 'bus');
  car.x = -lane(s, 1.8);
  car.heading = Math.PI;
  let early = 0, space = Infinity;
  for (let i = 0; i < 1200; i++) {
    step();
    if (oncoming.y - v.y < oncoming.length) early = Math.max(early, -v.yieldOffset);
    if (Math.abs(v.y - car.y) < .5 * (v.length + garage.rx7.length)) space = Math.min(space, v.x - car.x);
  }
  check(early < .05 && space > 2.3 && v.y < car.y - 15 && Math.abs(v.yieldOffset) < .05 && !life.metrics.collisions,
    '反向里程也要等迎面大车通过再绕车', { early, space, y: v.y });
}
{
  const { car, add, step } = setup();
  const v = add(1000);
  let match = -1, returned = -1, min = Infinity;
  for (let i = 0; i < 1080; i++) {
    if (match < 0 && v.y > car.y + 8) {
      match = i;
      car.vy = car.speed = 21.7;
    }
    step();
    if (Math.abs(v.y - car.y) < .5 * (v.length + garage.rx7.length)) min = Math.min(min, Math.abs(v.x - car.x));
    if (returned < 0 && match >= 0 && !v.passing && Math.abs(v.yieldOffset) < .05) returned = i;
  }
  check(match > 0 && returned > match && (returned - match) * dt < 9 && min > 2.3 &&
    car.y - v.y > 8 && !life.metrics.collisions, '右车突然加速时主动落后回到本车道', { match, returned, min });
  report.aborted = n((returned - match) * dt);
}
{
  const { s, car, add, step } = setup(line(-1, 0, 3.0), 1100);
  const v = add(1000, 16, 1, 'bus');
  car.x = 0; car.heading = Math.PI; car.speed = 15; car.vy = -15;
  const p = { x: 4.83, y: 1040, z: 0, width: 1.9, length: 4.5, ux: 0, uy: 1 };
  ground.parked = [p];
  let space = Infinity;
  for (let i = 0; i < 750; i++) {
    step();
    if (Math.abs(v.y - p.y) < (v.length + p.length) / 2) space = Math.min(space, p.x - v.x - (v.width + p.width) / 2);
  }
  ground.parked = null;
  check(space > .15 && v.y > p.y + 10 && !life.metrics.collisions, '客车避让时让开路边已经停好的车', { space, ...life.metrics });
  report.curb = n(space);
}
{
  const { s, car, add, step } = setup();
  car.x = 25; car.y = 960;
  const v = add(1000), lead = add(1050, 9, 1, 'tractor');
  let frame = 0, min = Infinity;
  for (; frame < 900 && v.y < lead.y + 3; frame++) step();
  // 玩家在慢车前方的右车道，不给并线空隙。
  for (let i = 0; i < 120; i++) {
    car.x = lane(s, 1.8);
    car.y = v.y + 8;
    car.speed = car.vy = v.speed;
    step();
    min = Math.min(min, -v.yieldOffset);
  }
  check(min > 2.7 && !life.metrics.collisions, '右侧并行时保持车道', min);
  car.speed = car.vy = 34;
  for (let i = 0; i < 420; i++) step();
  check(!v.passing && Math.abs(v.yieldOffset) < .05 && !life.metrics.collisions, '并线空隙打开后平顺归位');
}
let headOn = 0, minSide = Infinity;
for (const kind of fleet) for (const half of [2.15, 3.3]) {
  const { s, car, add, step } = setup(line(-1, 0, half), 1100);
  s.edge.highland = half < 2.5;
  const v = add(1000, half < 2.5 ? 10 : 19, 1, kind.id);
  car.x = -lane(s, 1.8); car.heading = Math.PI; car.speed = 17; car.vy = -17;
  let room = Infinity;
  for (let i = 0; i < 430; i++) {
    step();
    if (Math.abs(v.y - car.y) < (v.length + garage.rx7.length) * .5)
      room = Math.min(room, v.x - car.x - (v.width + garage.rx7.width * .92) * .5);
  }
  check(!life.metrics.collisions && room > .1 && v.y > car.y + 10 && Math.abs(v.yieldOffset) < .1, '实车会车 ' + kind.id + ' ' + half, { room, shift: v.yieldOffset });
  headOn++;
  minSide = Math.min(minSide, room);
}
report.headOn = { count: headOn, minSide: n(minSide) };

// 核验实际显示方向的四条车身分离轴。净空为负表示车体穿插。
function viewGap(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dx) > 18 || Math.abs(dy) > 18) return 14;
  const ax = Math.sin(a.viewYaw), ay = Math.cos(a.viewYaw), bx = Math.sin(b.viewYaw), by = Math.cos(b.viewYaw);
  const c = Math.abs(ax * bx + ay * by), s = Math.abs(ay * bx - ax * by);
  return Math.max(
    Math.abs(dx * ax + dy * ay) - .5 * (a.length + b.length * c + b.width * s),
    Math.abs(dx * ay - dy * ax) - .5 * (a.width + b.width * c + b.length * s),
    Math.abs(dx * bx + dy * by) - .5 * (b.length + a.length * c + a.width * s),
    Math.abs(dx * by - dy * bx) - .5 * (b.width + a.width * c + a.length * s),
  );
}
// 两条直路相交，同时抵达和前后错开，交换通行顺序。既要看重叠也要查单步急停。
const ahead = roads.ahead;
roads.ahead = (v, dir, d) => [v.x + d * v.ux, v.y + d * v.uy, v.ux, v.uy];
let junctions = 0, peakBrake = 0, crossingGap = Infinity;
function junction(dir, phase, swap, angle) {
  const { car, add, step } = setup(line(), 1050);
  car.x = 150;
  const road = line(-7), rad = angle * Math.PI / 180, ux = Math.sin(rad), uy = Math.cos(rad);
  Object.assign(road, { x: -1000 * ux, y: 1000 - 1000 * uy, dx: 5000 * ux, dy: 5000 * uy });
  const a = add(1000 - dir * 70, 20, dir), b = add(930 + phase, 20, 1, 'camry', road);
  const lateral = lane(road, b.width);
  Object.assign(b, { x: (phase - 70) * ux + uy * lateral, y: 1000 + (phase - 70) * uy - ux * lateral, ux, uy });
  if (swap) [a.id, b.id] = [b.id, a.id];
  let least = Infinity, peak = 0;
  for (let i = 0; i < 720; i++) {
    const av = a.speed, bv = b.speed;
    step();
    peak = Math.max(peak, (av - a.speed) / dt, (bv - b.speed) / dt);
    least = Math.min(least, viewGap(a, b));
  }
  check((a.y - 1000) * dir > 20 && b.t * road.len > 1020 && least > .3 && peak < 9 && !life.metrics.npcYields,
    '交叉口提前判断，不互穿或单步骤停', { dir, phase, swap, angle, least, peak });
  junctions++;
  crossingGap = Math.min(crossingGap, least);
  peakBrake = Math.max(peakBrake, peak);
}
for (const dir of [1, -1]) for (const phase of [-8, -4, -2, 0, 2, 4, 8])
  for (const swap of [false, true]) junction(dir, phase, swap, 90);
for (const angle of [20, 30, 40, 45, 50, 60, 75, 90, 105, 120, 130, 135, 140, 150, 160])
  for (const phase of [-5, 0, 5]) for (const swap of [false, true]) junction(1, phase, swap, angle);
roads.ahead = ahead;
report.junctions = { count: junctions, gap: n(crossingGap), peak: n(peakBrake) };

console.log(JSON.stringify({ count, failed, ...report }));
