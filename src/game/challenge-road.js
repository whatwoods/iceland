// 两扇门之间沿真路计程。使用与导航相同的车道和单行规则，不能把发卡弯当成一条弦。
import { follow, snapRoad, trip } from '../world/navigation.js';
import { roadDirection } from '../world/directions.js';
import { buildCourse, coursePoint } from './course.js';

export function challengeRoads(roads, c) {
  const track = (line) => ({
    parts: line.parts, length: line.length, gate: coursePoint(line, 0),
  });
  // 不载入地理数据的直线驾驶台架。
  if (!roads) return [track(buildCourse(null, { points: [c.start, c.end] }))];
  const a = snapRoad(roads, ...c.start), b = snapRoad(roads, ...c.end), route = trip(roads, [a, b]);
  const pair = [track(route)];
  // 只在整条路都双向时开另一端的门，不引导玩家逆行或绕一圈走另一条支路。
  if (route.parts.every((p) => !roadDirection(p.s.edge.id))) {
    const parts = route.parts.map((p) => ({
      ...p, a: p.b, b: p.a, dir: -p.dir, start: route.length - p.start - p.len,
    })).reverse();
    pair.push(track({ parts, length: route.length }));
  }
  return pair;
}

export function incoming(car, line) {
  const g = line.gate;
  if (Number.isFinite(car.vx) && Number.isFinite(car.vy)) return car.vx * g.ux + car.vy * g.uy > .55 * Math.hypot(car.vx, car.vy);
  return Math.sign(car.speed) * (Math.sin(car.heading) * g.ux + Math.cos(car.heading) * g.uy) > .55;
}

export function crossed(car, line) {
  const g = line.gate, x = car.x - g.x, y = car.y - g.y;
  // 双幅路最近一处另一幅仅隔 8 米。过起点断面才开始计时，不在 15 米圆的边沿偷跑。
  return x * x + y * y < 7.5 ** 2 && x * g.ux + y * g.uy >= -.5 && Math.abs(x * g.uy - y * g.ux) < 6.5;
}

export function advanceRun(run, car, speed, dt) {
  const gap = follow(run, car.x, car.y), gain = run.progress - run.peak;
  run.peak = Math.max(run.peak, run.progress);
  run.lost = gap > 23 || gain < -20 ? run.lost + dt : 0;
  run.stopped = speed < .5 ? run.stopped + dt : 0;
  // 对着终点的新里程才算漂移。保留大角度横滑的空间，在路边转圈不涨分。
  if (run.item.type === 'drift' && speed > 5 && gap < 18 && gain > 0)
    run.score += Math.min(speed * dt, gain * 1.7) * car.slip * 6;
  if (gap > 50 || run.lost > 1 || run.stopped > 6 || run.time > 90) return -1;
  return run.progress >= run.length - 1.5 && gap < 10 ? 1 : 0;
}
