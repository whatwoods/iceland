// 直接去：把车放到挑战、景点、温泉前面一小段路上，车头朝着它，剩下的自己开。
import { coursePoint } from './course.js';
import { snapRoad, trip } from '../world/navigation.js';
import { roadDirection } from '../world/directions.js';

/** 米：挑战要留够提速的路，景点近一点。 */
export const RUN = { challenge: 400, site: 250 };
/** 地图上自己另选一处收多少克朗；下一步不收。 */
export const FARE = 250;
/** 赶到营地附近，保留最后一段路。公路可能绕回来，直线太近时再向后退。 */
export function campApproach(roads, car, camp, away) {
  const to = snapRoad(roads, ...camp.start), dir = roadDirection(to.s.edge.id);
  // 营地触发圈半径 100 米，另留 200 米接手。跨峡湾时按导航里程算，若强求直线
  // 也有三公里的七成半，阿库雷里最后三公里会被拉长成五点六公里。
  const room = Math.min(away * .75, 300);
  // 双幅公路要从营地所在的一侧过来。沿首赛方向继续开，会先在对面触发营地，导航却还剩近两公里。
  if (dir) {
    const [x, y] = roads.ahead(to, -dir, away, (s, sign) => roadDirection(s.edge.id) !== sign);
    if (Math.hypot(x - to.x, y - to.y) >= room) {
      const approach = trip(roads, [snapRoad(roads, x, y), to]);
      if (Math.abs(approach.length - away) < 10) return coursePoint(approach, 0);
    }
  }
  const way = trip(roads, [snapRoad(roads, car.x, car.y), to]);
  let back = Math.max(0, way.length - away), q = coursePoint(way, back);
  while (back > 0 && Math.hypot(q.x - camp.start[0], q.y - camp.start[1]) < room) q = coursePoint(way, (back = Math.max(0, back - 200)));
  return q;
}
/** 落在哪、朝哪、导航怎么走（起点是必经点）。两头、几种距离都试，挑不用掉头的那个。 */
export function dropAt(roads, o) {
  const goal = o.stop || o.start, hit = snapRoad(roads, ...goal), end = o.stars && o.end;
  // 测速点和跳台的终点就是起点。单向路先试顺行，避免为逆向的备选点绕远路。
  const to = end && (end[0] !== goal[0] || end[1] !== goal[1]) ? snapRoad(roads, ...end) : hit;
  const far = o.stars ? RUN.challenge : RUN.site, first = roadDirection(hit.s.edge.id) || 1;
  let best = null;
  for (const run of [far, far * 0.75, far * 0.5, far * 0.3])
    for (const dir of [first, -first]) {
      const [x, y, ux, uy] = roads.ahead(hit, -dir, run), from = snapRoad(roads, x, y), way = trip(roads, to === hit ? [from, hit] : [from, hit, to]);
      if (!way.parts.length) continue;
      let near = Infinity, at = 0;
      for (let m = 0; m <= Math.min(way.length, run * 1.6); m += 5) {
        const q = coursePoint(way, m), d = Math.hypot(q.x - hit.x, q.y - hit.y);
        if (d < near) [near, at] = [d, m];
      }
      const q = coursePoint(way, 0), face = -(q.ux * ux + q.uy * uy);
      // 过了起点要接着往前，不能原路折回（发卡弯不算）。
      const a = coursePoint(way, Math.max(0, at - 30)), b = coursePoint(way, Math.min(way.length, at + 30)), back = at + 30 < way.length && Math.hypot(a.x - b.x, a.y - b.y) < 4;
      // 不经过的、车头反的罚得最重；再是离得太近。
      const bad = (near > 8 ? 4000 + near : 0) + (face < 0.9 ? 2000 : 0) + (back ? 3000 : 0) + Math.abs(at - far);
      if (!best || bad < best.bad) best = { x, y, angle: Math.atan2(-ux, -uy), run: at, way, back, bad };
      // 各项罚分都非负。找到足距、顺向又不用掉头的位置就出发，不再重复求七次最短路。
      if (bad === 0) return best;
    }
  // 起点在死角上，从哪头来都得折回：直接停在起点，车头朝终点。
  if (best?.back) {
    const way = trip(roads, [hit, to]), q = coursePoint(way, 0);
    return { x: hit.x, y: hit.y, angle: Math.atan2(q.ux, q.uy), run: 0, way, back: false };
  }
  return best;
}
