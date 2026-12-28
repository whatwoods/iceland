// 用固定轨迹复现玩家接近两处环岛时，前方和后视方向的路车跨段位移。
// 60 Hz 取景，每帧两个物理步。玩家保持原轨迹，故意不避让，接触单列。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Scene } from 'three';
import { world, itinerary, events, buildCourse, coursePoint } from './island.mjs';
import fleet from '../../src/generated/traffic.js';
import { loadCar } from '../../src/fleet.js';
const { roadLife } = await import('../../src/world/road-life.js');

const { ground, roads, focus } = await world();
const dt = 1 / 60, seconds = { value: 0 };
const traffic = roadLife(new Scene(), ground, { u: { seconds } }, {
  async add(generator) {
    let step;
    do step = generator.next(); while (!step.done);
    return step.value;
  },
});
globalThis.fetch = async url => new Response(await readFile(new URL('../../public/' + url, import.meta.url)));
await Promise.all(fleet.flatMap(v => ['-far', '-dot'].map(suffix => loadCar(v.id, suffix))));
for (const id of ['golden-circle', 'road-01', 'road-06']) {
  const course = id === 'golden-circle' ? itinerary(roads, id) : buildCourse(roads, events.events.find(e => e.id === id));
  const start = coursePoint(course, 0), car = { id: 'D', impact: 0 };
  await focus(start.x, start.y);
  traffic.clear();
  traffic.reset();
  const stats = { id, seen: 0, rear: 0, front: 0, touching: 0, jumps: 0, farJumps: 0, worst: 0 };
  const last = new WeakMap();
  const p = {};
  for (let frame = 0; frame < Math.min(course.length, 9400) * 3; frame++) {
    const { x, y, ux, uy } = coursePoint(course, frame / 3, p);
    Object.assign(car, { x:x + uy * 1.75, y:y - ux * 1.75, h:ground.height(x, y), speed:20,
      heading:Math.atan2(ux, uy), vx:20 * ux, vy:20 * uy });
    car.hit = roads.nearest(car.x, car.y, 8);
    traffic.step(car, dt / 2, 2);
    traffic.step(car, dt / 2, 2);
    seconds.value += dt;
    traffic.render(car, x, y, dt, 2, true, 'winter');
    if (frame % 30 === 0) await new Promise(resolve => setImmediate(resolve));
    for (const v of traffic.list()) {
      const dx = v.x - car.x, dy = v.y - car.y, prev = last.get(v);
      if (prev?.frame === frame - 1) {
        const excess = Math.hypot(v.x-prev.x, v.y-prev.y) - dt * Math.max(prev.speed, v.speed);
        if (dx * dx + dy * dy >= 160 * 160) {
          if (excess > .23) stats.farJumps++;
        } else {
          stats.seen++;
          const ahead = dx * ux + dy * uy, side = Math.abs(dx * uy - dy * ux);
          if (side < -.7 * ahead) stats.rear++;
          if (side < .85 * ahead) stats.front++;
          if (v.touch || prev.touch) stats.touching++;
          else {
            if (excess > stats.worst) {
              stats.worst = excess;
              stats.track = [frame/3, prev.edge, v.s.edge.id];
            }
            if (excess > .23) stats.jumps++;
          }
        }
      }
      const sample = prev || {};
      sample.frame = frame;
      sample.x = v.x;
      sample.y = v.y;
      sample.speed = v.speed;
      sample.touch = v.touch;
      sample.edge = v.s.edge.id;
      last.set(v, sample);
    }
  }
  console.log(JSON.stringify({ ...stats, collisions:traffic.metrics.collisions }));
  assert.ok(stats.front > 100 && stats.rear > 100);
  if (!process.argv.includes('--measure')) assert.equal(stats.jumps + stats.farJumps + traffic.metrics.penetrations, 0);
}
