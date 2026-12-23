// “直接去”：每个挑战、景点、温泉都真能落到跟前，顺着导航开过去会经过它。node tools/drop-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import data from '../src/generated/events.js';
import graph from '../src/generated/roads.js';
import { place } from '../src/game/arrive.js';
import { coursePoint } from '../src/game/course.js';
import { RUN, dropAt } from '../src/game/drop.js';
import { project } from '../src/world/projection.js';
import { Roads } from '../src/world/roads.js';
import { snapRoad } from '../src/world/navigation.js';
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
