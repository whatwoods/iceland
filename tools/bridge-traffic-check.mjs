// node tools/bridge-traffic-check.mjs [--all]。单车道桥让行、车身扫掠、实车巡航。
import assert from 'node:assert/strict';
import * as T from 'three';
import { world, motion, nav, STEP, pilot, coursePoint } from './drive/island.mjs';
import fleet from '../src/generated/traffic.js';
import { bridgeTraffic } from '../src/world/single-bridge.js';
const { roadLife } = await import('../src/world/road-life.js');
const all = process.argv.includes('--all');
const { ground, roads, focus } = await world();
const spans = bridgeTraffic(roads);
const bridges = roads.edges.filter(e => spans.allows(e));
const main = bridges.filter(e => e.attr[0] === '1').length;
assert(bridges.length > 300 && main >= 20);
// 屏蔽随机生成，其余路网、跟车、让行、刹车和接触均走正式逻辑。
const quiet = Object.assign(Object.create(ground), { roads: Object.assign(Object.create(roads), { nearest: () => null }) });
const flat = { roads: quiet.roads, roadSurface: () => 0 };
const arm = (e, node) => roads.links[node].find(([q]) => q !== e);
const rough = e => e.highland || [e.a, e.b].some(node => arm(e, node)[0].highland);
function approach(e, node, distance) {
  const [edge, out] = arm(e, node), m = out > 0 ? distance : edge.length - distance;
  const s = edge.segs.find(p => p.along + p.len >= m) || edge.segs.at(-1);
  return { s, t: Math.min(1, Math.max(0, (m - s.along) / s.len)), dir: -out };
}
function add(life, e, sign, model, distance, speed, land = flat) {
  const enter = sign > 0 ? e.a : e.b;
  distance = Math.min(distance, arm(e, enter)[0].length - 3);
  const { s, t, dir } = approach(e, enter, distance), type = fleet.findIndex(c => c.id === model);
  const { width, length, kind } = fleet[type], ux = s.dx / s.len * dir, uy = s.dy / s.len * dir;
  const shift = Math.max(.42, Math.min(s.half - width * .51, s.half * .56));
  const x = s.x + s.dx * t + uy * shift, y = s.y + s.dy * t - ux * shift;
  const rows = life.list();
  const car = { id: rows.length + 1, dir, type, s, t, length, width, heavy: kind === 'heavy', ux, uy, x, y,
    h: land.roadSurface(s, t, -dir * shift), speed, target: speed, yieldOffset: 0, pullOver: 0, fade: 1,
    exit: arm(e, sign > 0 ? e.b : e.a)[0] };
  rows.push(car);
  return car;
}
// 两副车身均按自己的朝向量，长车在弯道上的前后角也在检查内。
function overlap(a, b) {
  const x = b.x - a.x, y = b.y - a.y;
  const co = Math.abs(a.ux * b.ux + a.uy * b.uy), si = Math.abs(a.ux * b.uy - a.uy * b.ux);
  return Math.min((a.length + co * b.length + si * b.width) * .5 - Math.abs(a.ux * x + a.uy * y),
    (a.width + co * b.width + si * b.length) * .5 - Math.abs(a.uy * x - a.ux * y));
}
const sample = [19287, 1316, 3914, 13581, 11085, 11810].map(id => roads.edges[id]);
const life = roadLife(new T.Scene(), flat, { u: {} }, null);
let tests = 0, arrived = 0, stopped = 0;
function meeting(e, queue) {
  life.clear();
  life.reset();
  const start = e.segs[0], driver = { id: 'D', x: start.x + 120, y: start.y + 130, h: 0, heading: 0, vx: 0, vy: 0, speed: 0 };
  life.step(driver, STEP, 0);
  const sign = queue ? -1 : 1, dirt = rough(e);
  function send(dir, model, d, speed) {
    const edge = arm(e, dir > 0 ? e.a : e.b)[0];
    // 短引道上的生成点要留得出刹车距离。
    const room = Math.min(d, edge.length - 3) - 36;
    add(life, e, dir, model, d, Math.min(speed, Math.sqrt(Math.max(2, room * 7.6))));
  }
  send(sign, dirt ? 'pickup' : 'bus', dirt ? 94 : 99, dirt ? 10 : 18);
  send(-sign, dirt ? 'cruiser' : 'camry', dirt ? 99 : 104, dirt ? 10 : 21);
  if (queue) {
    send(sign, dirt ? 'pickup' : 'civic', 147, dirt ? 10 : 19);
    send(-sign, dirt ? 'cruiser' : 'truck', 151, dirt ? 10 : 18);
  }
  const actors = life.list().slice();
  for (let t = 0; t < Math.max(66, e.length / 4 + 23); t += STEP) {
    life.step(driver, STEP, 0);
    let dir = 0;
    const active = life.list();
    for (let i = 0; i < actors.length; i++) {
      const v = actors[i];
      if (!active.includes(v)) { assert(v.passed, '过桥前退场 ' + e.id); continue; }
      if (v.finished && !v.passed) assert.fail('误判断头路 ' + e.id);
      if (v.s.edge === e) {
        if (dir && dir !== v.dir) assert.fail('双向同时进入窄桥 ' + e.id);
        dir = v.dir;
        v.entered = true;
        const x = v.x - v.s.x - v.t * v.s.dx, y = v.y - v.s.y - v.t * v.s.dy;
        if (Math.abs(x * v.uy - y * v.ux) + v.width * .5 > v.s.half + .02) assert.fail('车身超出桥面 ' + e.id);
      }
      if (v.s.edge === v.exit && v.entered) v.passed = true;
      if (v.speed < .4 && !v.passed && v.brake) stopped++;
      for (let j = 0; j < i; j++) {
        const w = actors[j];
        if (!active.includes(w)) continue;
        if (Math.abs(v.x - w.x) > 16 || Math.abs(v.y - w.y) > 16) continue;
        if (Math.min(overlap(v, w), overlap(w, v)) > .005) assert.fail('会车时车身重叠 ' + e.id);
      }
    }
    if (actors.every(v => v.passed)) break;
  }
  assert(actors.every(v => v.passed), '桥头队列未清空 ' + e.id);
  tests++;
  arrived += actors.length;
}
for (const e of all ? bridges : sample) {
  meeting(e, false);
  if ([e.a, e.b].every(node => arm(e, node)[0].length >= 165)) meeting(e, true);
}
assert(stopped > 100);
console.log({ bridges: bridges.length, main, tests, arrived, stopped });

// 环线 250 米长桥、943 号路短桥和 F35 砂石桥。两端轮流先到，低画质开启巡航。
const actual = roadLife(new T.Scene(), quiet, { u: {} }, null);
let runs = 0, held = 0;
async function cruise(id, driver, dir, first) {
  const e = roads.edges[id], enter = dir > 0 ? e.a : e.b, exit = dir > 0 ? e.b : e.a;
  const start = approach(e, enter, first ? 90 : 135), end = approach(e, exit, 115);
  const route = nav.trip(roads, [start, end]), p = coursePoint(route, 0);
  await focus(p.x, p.y);
  const car = motion(ground, driver), lane = Math.min(1.7, Math.max(.4, p.half - 1.2));
  const pose = [p.x + p.uy * lane, p.y - p.ux * lane, Math.atan2(p.ux, p.uy)];
  car.reset(...pose);
  car.settle(...pose, rough(e) ? 12 : 21);
  actual.clear();
  actual.reset();
  actual.step(car, STEP, 0);
  const npc = add(actual, e, -dir, rough(e) ? 'cruiser' : 'bus', first ? 129 : 77, rough(e) ? 10 : 18, ground);
  let x = car.x, y = car.y, wait = 0, entered = false;
  for (let t = 0; t < 75 && route.progress < route.length - 12; t += STEP) {
    if (Math.hypot(car.x - x, car.y - y) > 162) {
      x = car.x;
      y = car.y;
      await focus(x, y);
    }
    const command = actual.assist(car, pilot(car, route));
    car.step(STEP, command);
    actual.step(car, STEP, 0);
    if (command.waitingForTraffic) wait += STEP;
    if (car.hit?.s.edge === e) {
      entered = true;
      assert.notEqual(npc.s.edge, e, '巡航与来车挤在同一桥面 ' + id);
    }
  }
  assert(entered && route.progress >= route.length - 12 && !npc.finished, '巡航未能通过 ' + id + ' ' + driver);
  assert(!(car.depthMax || car.collisions || car.recoveries || actual.metrics.collisions), '桥口误触 ' + id + ' ' + driver);
  if (wait > 1) held++;
  runs++;
}
for (const id of all ? [19287, 13581, 11085] : [13581]) {
  for (const plan of [['D', 1, true], ['f150', -1, false], ['camper', 1, false], ['rx7', -1, true]])
    await cruise(id, ...plan);
}
assert(held > 0 && held < runs);
console.log({ runs, held });
