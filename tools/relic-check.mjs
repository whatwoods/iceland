// 遗车的搜寻圈不是车位。先从本区营地导航到圈旁，再检查回营路线和停放处。--drive 实际驾驶最后一段。
// node tools/relic-check.mjs [--drive] [--list]
import assert from 'node:assert/strict';
import records from '../docs/data/landmarks.json' with { type: 'json' };
import { events, motion, nav, STEP, world } from './drive/island.mjs';
import { landmarkPosition, relicRewards } from '../src/game/discovery-models.js';

const { roads, ground, geo, focus } = await world();
const { sites } = await import('../src/world/landmarks.js');
const relics = records.filter((s) => s.kind === 'relic');
const drive = process.argv.includes('--drive'), list = process.argv.includes('--list');
const clip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const failed = [];
let paths = 0, length = 0;
const home = (s) => events.camps.find((c) => c.id === s.region);
const snap = (at) => nav.snapRoad(roads, ...at);
function run(start, x, y) {
  const car = motion(ground, 'D'), distance = () => Math.hypot(car.x - x, car.y - y);
  const dir = Math.atan2(x - start.x, y - start.y);
  car.reset(start.x, start.y, dir);
  car.settle(start.x, start.y, dir, 4);
  const limit = distance() / 7 + 12;
  let impact = 0, t = 0, near = distance();
  for (; t < limit && near > 25; t += STEP) {
    const bearing = Math.atan2(x - car.x, y - car.y) - car.heading;
    const steer = clip(Math.sin(bearing) * 1.8, -1, 1);
    const v = clip((near - 20) / 3, 5, 12);
    car.step(STEP, { pilot: true, steer, gas: clip((v - car.speed) / 2.5, 0, 1), brake: clip((car.speed - v) / 4, 0, 1) });
    impact = Math.max(impact, car.impact);
    near = Math.min(near, distance());
  }
  return { seconds: Math.round(t), left: Math.round(near), drive: near < 30, hit: +impact.toFixed(2), water: +car.depthMax.toFixed(2), reset: car.recoveries };
}

assert.equal(relics.length, relicRewards.size);
for (const [i, s] of relics.entries()) {
  const [x, y] = landmarkPosition(s), pos = sites.find((r) => r.id === s.id);
  assert.deepEqual([pos.x, pos.y], [x, y], s.id + ' 模型和发现点不一致');
  assert(relicRewards.has(s.id));
  await focus(x, y);
  const centre = [x + Math.sin(i * 2.1) * 180, y + Math.cos(i * 2.1) * 180];
  const start = snap(centre), camp = snap(home(s).start);
  const route = nav.trip(roads, [camp, start]), back = nav.trip(roads, [snap([x, y]), camp]);
  assert(route.length > 0 && back.length > 0, s.id);
  paths += 2;
  const gap = Math.round(Math.hypot(start.x - x, start.y - y));
  assert(gap > 30 && snap([x, y]).d > 30, s.id + ' 留在路上就捡到了');
  length += gap;
  let wet = 0;
  for (const dx of [-3, 0, 3]) for (const dy of [-3, 0, 3])
    wet += +(geo.waterDepth(x + dx, y + dy) > .02 || geo.type(x + dx, y + dy) < 2);
  const result = drive ? run(start, x, y) : null;
  if (list) console.log(s.id, start.s.edge.id, gap, wet, JSON.stringify(result));
  if (wet || result && (!result.drive || result.reset)) failed.push(s.id);
}
assert.deepEqual(failed, []);
console.log(relics.length + ' 处遗车全部可搜寻，来回导航 ' + paths + ' 条，最后一段合计 ' + length + ' 米' + (drive ? '，Jimny 全部驶入发现圈' : ''));
