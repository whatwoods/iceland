// 真岛短程车流验收。复用玩家自动巡航、内核和完整车流，不用浏览器或 GPU。
import * as T from 'three';
import { world, motion, itinerary, pilot, nav, STEP } from './island.mjs';
const { roadLife } = await import('../../src/world/road-life.js');
const island = await world(), { ground, roads } = island;
const life = roadLife(new T.Scene(), ground, { u: {} }, null);
const cases = [['airport-vik', 'D', 0, 1.5], ['golden-circle', 'rx7', 0, 1.5], ['f35', 'raid', 25, 1], ['airport-vik', 'civic', 35, 1.5]];
for (const [name, id, offset, km] of cases) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) continue;
  const route = itinerary(roads, name), start = offset * 1000, end = start + km * 1000;
  route.progress = start;
  route.index = route.parts.findIndex(p => p.start + p.len > start);
  const [x, y, ux, uy] = nav.aheadOnRoute(route, 0);
  await island.focus(x, y);
  const car = motion(ground, id);
  car.reset(x, y, Math.atan2(ux, uy));
  life.clear();
  life.reset();
  let sx = x, sy = y, still = 0, seconds = 0, wait = 0, max = 0, prev = 0, contacts = 0;
  while (route.progress < end && seconds < 360 && still < 20) {
    if (Math.hypot(car.x - sx, car.y - sy) > 195) {
      await island.focus(car.x, car.y); sx = car.x; sy = car.y;
    }
    const command = life.assist(car, pilot(car, route));
    car.step(STEP, command);
    life.step(car, STEP, 1);
    if (command.waitingForTraffic) wait += STEP;
    still = Math.abs(car.speed) < .6 ? still + STEP : 0;
    seconds += STEP;
    const all = life.list();
    for (const v of all) {
      if (!Number.isFinite(v.x + v.y + v.h + v.speed + v.ux + v.uy + v.yieldOffset)) throw Error('车流位置或速度无效');
      if (Math.hypot(car.x - v.x, car.y - v.y) > 150) continue;
      for (const w of all) {
        if (w.id >= v.id || Math.abs(v.x - w.x) > 12 || Math.abs(v.y - w.y) > 12 || Math.abs(v.h - w.h) > 2.4) continue;
        let overlap = Infinity;
        for (const a of [v, w]) {
          const b = a === v ? w : v, dx = b.x - a.x, dy = b.y - a.y;
          const cos = Math.abs(a.ux * b.ux + a.uy * b.uy), sin = Math.abs(a.ux * b.uy - a.uy * b.ux);
          overlap = Math.min(overlap,
            (a.length + b.length * cos + b.width * sin) / 2 - Math.abs(dx * a.ux + dy * a.uy),
            (a.width + b.width * cos + b.length * sin) / 2 - Math.abs(dx * a.uy - dy * a.ux));
        }
        if (overlap > .02) { max = Math.max(max, overlap); contacts++; }
      }
    }
    if (life.metrics.collisions > prev && process.env.DIAG) console.log('碰撞', route.progress, car.x, car.y, car.speed, car.heading, car.hit?.s.edge.id, life.nearby(car));
    prev = life.metrics.collisions;
  }
  console.log(JSON.stringify({ id, name, offset, meters: Math.round(route.progress - start), seconds: +seconds.toFixed(1), wait: +wait.toFixed(1), contacts, max, ...life.metrics }));
  if (route.progress < end || !life.metrics.spawned || life.metrics.penetrations || life.metrics.collisions || contacts) {
    process.exitCode = 1;
    if (process.env.DIAG) console.log(life.nearby(car));
  }
}
