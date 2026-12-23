// 直接去：把车放到挑战、景点、温泉前面一小段路上，车头朝着它，剩下的自己开。
import { coursePoint } from './course.js';
import { snapRoad, trip } from '../world/navigation.js';

/** 米：挑战要留够提速的路，景点近一点。 */
export const RUN = { challenge: 400, site: 250 };
/** 地图上自己另选一处收多少克朗；下一步不收。 */
export const FARE = 250;
/** 落在哪、朝哪、导航怎么走（起点是必经点）。两头、几种距离都试，挑不用掉头的那个。 */
export function dropAt(roads, o) {
  const goal = o.stop || o.start, hit = snapRoad(roads, ...goal), to = snapRoad(roads, ...(o.stars && o.end || goal)), far = o.stars ? RUN.challenge : RUN.site;
  let best = null;
  for (const run of [far, far * 0.75, far * 0.5, far * 0.3])
    for (const dir of [1, -1]) {
      const [x, y, ux, uy] = roads.ahead(hit, -dir, run), from = snapRoad(roads, x, y), way = trip(roads, o.stars && o.end ? [from, hit, to] : [from, hit]);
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
    }
  // 起点在死角上，从哪头来都得折回：直接停在起点，车头朝终点。
  if (best?.back) {
    const way = trip(roads, [hit, to]), q = coursePoint(way, 0);
    return { x: hit.x, y: hit.y, angle: Math.atan2(q.ux, q.uy), run: 0, way, back: false };
  }
  return best;
}
