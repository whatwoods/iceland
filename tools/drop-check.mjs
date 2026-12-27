// “直接去”：每个挑战、景点、温泉都真能落到跟前，顺着导航开过去会经过它。node tools/drop-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import data from '../src/generated/events.js';
import graph from '../src/generated/roads.js';
import { place } from '../src/game/arrive.js';
import { coursePoint } from '../src/game/course.js';
import { RUN, campApproach, dropAt } from '../src/game/drop.js';
import { project } from '../src/world/projection.js';
import { Roads } from '../src/world/roads.js';
import { snapRoad, trip } from '../src/world/navigation.js';
const roads = new Roads();
for (const _ of roads.build(graph)) {}
const sites = JSON.parse(fs.readFileSync(new URL('../docs/data/landmarks.json', import.meta.url))).filter((s) => s.kind !== 'relic').map((s) => ({ ...s, start: project(s.lat, s.lon) }));
for (const s of sites) {
  if (s.kind === 'sight') s.view = project(s.camera.lat, s.camera.lon);
  place(roads, s);
}
const bad = [];
let still = 0, long = 0, slow = 0;
for (const o of [...data.challenges, ...sites]) {
  const t0 = performance.now(), q = dropAt(roads, o);
  slow = Math.max(slow, performance.now() - t0);
  const way = q.way, goal = o.stop || o.start, want = o.stars ? RUN.challenge : RUN.site;
  if (!way.parts.length) { bad.push(o.id + ' 落在原地'); continue; }
  let near = Infinity, at = 0;
  for (let m = 0; m <= Math.min(way.length, 1500); m += 3) { const p = coursePoint(way, m), d = Math.hypot(p.x - goal[0], p.y - goal[1]); if (d < near) [near, at] = [d, m]; }
  const road = snapRoad(roads, ...goal), off = Math.hypot(road.x - goal[0], road.y - goal[1]), p = coursePoint(way, 0), turn = Math.cos(q.angle - Math.atan2(p.ux, p.uy));
  long = Math.max(long, at);
  if (!q.run) still++;
  if (near > off + (o.stars ? 13 : 20)) bad.push(o.id + ' 开过去不经过，差 ' + near.toFixed(0) + ' 米');
  if (at > want * 1.6) bad.push(o.id + ' 还要开 ' + at + ' 米');
  if (at < 60 && q.run) bad.push(o.id + ' 落得太近 ' + at + ' 米');
  if (q.back) bad.push(o.id + ' 到了起点要掉头');
  if (turn < 0.9) bad.push(o.id + ' 车头不对');
}
if (bad.length) console.log(bad.join('\n'));
assert(still <= 3, '停在起点的太多：' + still);
assert(!bad.length, bad.length + ' 处不对');
console.log(data.challenges.length + ' 个挑战、' + sites.length + ' 个景点温泉都落得准，其中 ' + still + ' 处直接停在起点；最远再开 ' + long + ' 米，最慢算 ' + slow.toFixed(0) + ' 毫秒');

// 进区路的「抄近路」保留最后三公里。特别检查从东峡湾绕水开进阿库雷里，途中不应提前收掉营地。
for (let i = 1; i < data.camps.length; i++) {
  const prev = data.camps[i - 1], camp = data.camps[i];
  const q = campApproach(roads, { x: prev.start[0], y: prev.start[1] }, camp, 3000);
  const way = trip(roads, [snapRoad(roads, q.x, q.y), snapRoad(roads, ...camp.start)]);
  const p = coursePoint(way, 0);
  assert(Math.abs(way.length - 3000) < 10, camp.id + ' 抄近路要开 ' + Math.round(way.length) + ' 米');
  assert(q.ux * p.ux + q.uy * p.uy > .99, camp.id + ' 抄近路车头反了');
  for (let m = 0; m < way.length - 180; m += 5) {
    const at = coursePoint(way, m);
    assert(Math.hypot(at.x - camp.start[0], at.y - camp.start[1]) >= 100, camp.id + ' 会在对面提前开营');
  }
}
console.log('相邻营地抄近路均为三公里，车头与开营时机正确');

// 先算跨岛导航，再取反向和零距离，重算原线路。搜索表复用不能改动导航中的分段。
const [a, b] = [data.camps[0], data.camps[5]].map(c => snapRoad(roads, ...c.start));
const describe = r => [r.length, r.parts.map(p => [p.s.edge.id, p.s.i, p.start, p.a, p.b, p.dir, p.len])];
const active = trip(roads, [a, b]), saved = describe(active);
assert(active.length > 100000 && trip(roads, [b, a]).length > 100000);
assert.deepEqual(describe(trip(roads, [a, a])), [0, []]);
assert.deepEqual(describe(active), saved);
assert.deepEqual(describe(trip(roads, [a, b])), saved);
