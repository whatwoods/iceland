// node tools/drive/harbour-road.mjs。逐港复核围堤附近所有道路的纵断面接缝。
// 再在最近的沿岸车道对比三角网格、车轮接地和导航，按两个方向驾驶吉姆尼。
import assert from 'node:assert/strict';
import { buildCourse, coursePoint, motion, nav, pilot, STEP, world } from './island.mjs';
import { roadMesh } from './road-mesh.mjs';
import { harbours } from '../../src/world/harbours.js';

const { geo, ground, roads, focus } = await world();
function joints(h) {
  const x = h.x + h.calm[0], y = h.y + h.calm[1], r = h.calm[2] * 1.35 + 16;
  let total = 0, step = 0;
  const check = (a, b) => {
    total++;
    step = Math.max(step, Math.abs(a - b));
  };
  for (const s of roads.segments(x, y, r)) {
    const edge = s.edge;
    if (Math.hypot(s.x - x, s.y - y) <= r && s.i > 0)
      check(ground.roadHeight(s, 0), ground.roadHeight(edge.segs[s.i - 1], 1));
    for (const [node, k, t] of [[edge.a, 0, 0], [edge.b, edge.segs.length - 1, 1]]) {
      if (s.i !== k || Math.hypot(s.x + t * s.dx - x, s.y + t * s.dy - y) > r) continue;
      for (const [other, dir] of roads.links[node]) {
        if (other.id <= edge.id) continue;
        const next = dir > 0 ? other.segs[0] : other.segs.at(-1);
        check(ground.roadHeight(s, t), ground.roadHeight(next, dir > 0 ? 0 : 1));
      }
    }
  }
  assert.ok(total && step < .002, '港区纵断面接缝 ' + step);
  return { total, step };
}
function ribbon(edge, from, to) {
  const path = buildCourse(roads, { edges: [[edge.id, 0, edge.referenceLength]] });
  const height = roadMesh(ground, path, from, to);
  let samples = 0, wet = 0, error = 0, gap = Infinity, marks = 0;
  for (let d = from; d <= to; d += .5) {
    const q = coursePoint(path, d);
    for (const side of [-1.25, 0, 1.25]) {
      const x = q.x - q.uy * side, y = q.y + q.ux * side, c = ground.contact(x, y);
      const { deck, line } = height({ x, y });
      assert.ok(c.hit && Number.isFinite(deck), edge.id + ' 车道缺口 ' + d);
      if (geo.waterDepth(x, y) > .05) wet++;
      samples++;
      error = Math.max(error, Math.abs(deck - c.h));
      gap = Math.min(gap, deck - ground.height(x, y));
      if (!side && Number.isFinite(line)) {
        marks++;
        assert.ok(line - deck > .005 && line - deck < .14, edge.id + ' 引导带错位 ' + d);
      }
    }
  }
  assert.ok(error < .04 && gap > .10 && marks > (to - from) * 1.8,
    edge.id + ' 轮面、地形或导航异常 ' + [error, gap, marks].join(' '));
  return { samples, wet, error, gap };
}
function drive(edge, from, to) {
  const k = edge.referenceLength / edge.length;
  const path = buildCourse(roads, { edges: [[edge.id, k * from, k * to]] });
  const q = coursePoint(path, 3), heading = Math.atan2(q.ux, q.uy);
  const car = motion(ground, 'D');
  car.reset(q.x, q.y, heading);
  car.settle(q.x, q.y, heading, 6);
  let maxStep = 0;
  for (let t = 0; t < 48 && path.progress < path.length - 4; t += STEP) {
    const cmd = pilot(car, path), z = car.h;
    cmd.gas = Math.min(cmd.gas, Math.max(0, (7.5 - car.speed) * .6));
    cmd.brake = Math.max(cmd.brake, Math.min(1, (car.speed - 7.5) * .4));
    car.step(STEP, cmd);
    maxStep = Math.max(maxStep, Math.abs(z - car.h));
    assert.ok(!car.air && !car.water && car.hit && !car.collisions && !car.recoveries,
      edge.id + ' 车辆接地或涉水异常，里程 ' + path.progress);
    nav.follow(path, car.x, car.y);
  }
  assert.ok(path.progress >= path.length - 4 && maxStep < .03, edge.id + ' 行驶中断或路面冲击');
  return maxStep;
}
for (const [id, h] of Object.entries(harbours)) {
  const near = roads.nearest(h.x, h.y, 420), edge = near.s.edge;
  const d = near.s.along + near.t * near.s.len;
  const lo = Math.max(1, d - 120), hi = Math.min(edge.length - 1, d + 120);
  await focus(near.x, near.y);
  const { total, step } = joints(h);
  const { samples, wet, error, gap } = ribbon(edge, lo, hi);
  const up = Math.max(drive(edge, lo, hi), drive(edge, hi, lo));
  console.log(id, edge.id, '接缝数 / 最大高差 mm', total, (step * 1000).toFixed(4),
    '车道采样 / 落入水域格', samples, wet, '路面误差 / 地形净空 / 双向单步起伏 mm',
    ...[error, gap, up].map(v => (v * 1000).toFixed(2)));
}
