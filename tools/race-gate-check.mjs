// node tools/race-gate-check.mjs [--all]。检查门和终点门的实际位姿、可见性和地形接缝。
import assert from 'node:assert/strict';
import * as T from 'three';
import { buildCourse, events, Race, world, coursePoint, objects } from './drive/island.mjs';
import { eventFixtures } from '../src/game/event-fixtures.js';
import { gatePlacement, gateTargets, raceGates } from '../src/game/race-gates.js';
import { roundabouts } from '../src/world/directions.js';
const { ground, roads, focus } = await world();
const all = process.argv.includes('--all'), measure = process.argv.includes('--measure');
const check = (ok, why) => { if (!ok) { if (measure) console.warn(why); else assert.fail(why); } };
const stats = { gates: 0, ends: 0, spans: 0, circles: 0, posts: 0, gap: Infinity, lane: Infinity, hall: Infinity, highest: 0, walls: 0 };
const targets = [];
for (const event of events.events) {
  if (!all && !['road-01', 'road-11', 'cross-02', 'circuit-07', 'circuit-03'].includes(event.id)) continue;
  const course = buildCourse(roads, event), race = new Race(event, course, event.class);
  for (const [i, at] of race.checks.entries()) {
    const q = coursePoint(course, at);
    targets.push({ race, q, i, at });
  }
}
targets.sort((a, b) => Math.floor(a.q.x / 16000) - Math.floor(b.q.x / 16000) || a.q.y - b.q.y);
const fixtures = eventFixtures(ground, 'raceProps', { value:0 });
const batches = [], transforms = [];
const draw = raceGates(ground, (geo, max) => {
  geo.computeBoundingBox();
  const record = { geo, max, used: 0 };
  batches.push(record);
  return record;
}, (mesh, matrix) => {
  assert(++mesh.used <= mesh.max);
  transforms.push({ mesh, box: mesh.geo.boundingBox.clone().applyMatrix4(matrix) });
});
const [post, marker, finish] = batches;
for (const { race, q, i, at } of targets) {
  const { event, course, checks } = race, last = i === checks.length - 1;
  const label = event.id + '#' + i;
  await focus(q.x, q.y);
  const point = gatePlacement(ground, course, at), edge = course.parts[q.index].s.edge;
  stats.gates++;
  if (last) stats.ends++;
  if (edge.attr[4]) stats.spans++;
  if (roundabouts.has(edge.id)) stats.circles++;
  const height = ground.contact(q.x, q.y).h;
  const near = objects.nearBuildings(q.x, q.y);
  const clearance = point.top - .15 - height;
  stats.hall = Math.min(stats.hall, clearance);
  stats.highest = Math.max(stats.highest, clearance);
  check(clearance > 4.8 && clearance < 7, label + ' 横梁净高 ' + clearance);
  race.next = i;
  course.progress = at - 20;
  for (const m of batches) m.used = 0;
  transforms.length = 0;
  fixtures.begin(race);
  draw(race, coursePoint(course, course.progress), q.x, q.y, fixtures);
  fixtures.commit();
  check(ground.raceProps.length === transforms.length, label + ' 碰撞数量与实物不一致');
  const bar = transforms.find(t => t.mesh === (last ? finish : marker));
  check(bar && Math.abs(bar.box.min.y - (point.top - .15)) < .001, label + ' 门型或横梁高度不对');
  check(ground.raceProps.some(p => p.bx !== undefined && Math.abs(p.bottom - bar.box.min.y) < .001 &&
    Math.abs(p.top - bar.box.max.y) < .001), label + ' 横梁碰撞高度');
  for (const side of [-1, 1]) {
    const off = side * point.halfWidth;
    const x = q.x + q.uy * off, y = q.y - q.ux * off;
    const placed = transforms.find(t => t.mesh === post && t.box.containsPoint(new T.Vector3(x - q.x, point.top, q.y - y)));
    check(placed, label + ' 立柱错位');
    check(ground.raceProps.some(p => p.bx === undefined && Math.hypot(p.x-x, p.y-y)<.001 &&
      p.r === .26 && Math.abs(p.bottom - placed.box.min.y) < .001), label + ' 柱脚碰撞错位');
    const h = edge.attr[4] ? height : Math.min(ground.contact(x, y).h, ground.height(x, y));
    stats.posts++;
    const gap = h - placed.box.min.y;
    stats.gap = Math.min(gap, stats.gap);
    check(gap > .07, label + ' 门柱没有落地 ' + gap);
    if (!event.points) {
      const lane = Math.abs(off) - q.half - .25;
      stats.lane = Math.min(lane, stats.lane);
      check(lane > .2, label + ' 门柱占用行车道 ' + lane);
    }
    if (objects.buildingHit(x, y, near)) {
      stats.walls++;
      check(false, label + ' 门柱进入建筑 ' + [side, point.halfWidth, edge.id, edge.street]);
    }
  }
  // 中途门判定提前 17/45 米，终点恰在线上。车头越线后，不能在追车镜头前消失。
  race.next++;
  for (const delta of [last ? 0 : 1 - race.radius, 0, 5]) {
    course.progress = at + delta;
    const car = { x: q.x + delta * q.ux, y: q.y + delta * q.uy }, seen = [];
    gateTargets(race, car, (where, end) => seen.push([where, end]));
    check(seen.length <= 2 && seen.some(([d, end]) => d === at && end === last), label + ' 过门时闪退');
  }
  const away = { x: q.x + 135 * q.ux, y: q.y + 135 * q.uy };
  gateTargets(race, away, d => check(d !== at, label + ' 已过的门未退场'));
}
fixtures.begin(null);
fixtures.commit();
assert.equal(ground.raceProps, null, '赛事离场仍有碰撞');
check(stats.gates > (all ? 700 : 40) && stats.posts === stats.gates * 2 && stats.ends >= 5 && stats.spans >= 2 && stats.circles > 0, '门架测试覆盖不足');
console.log(JSON.stringify(stats));
