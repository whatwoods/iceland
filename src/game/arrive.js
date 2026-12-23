// 算不算“到了”：景点和温泉各有几个圈，进了任何一个就算，不看车头朝哪儿。
// 拍照机位（landmarks.json 的 camera）只用来出明信片；导航带到离路最近的地方，那里也有一个圈。
import { snapRoad } from '../world/navigation.js';

/** 米：温泉的圈；景点的圈按大小走，最小最大各多少。 */
export const RING = { spring: 55, least: 45, most: 180 };
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const roadBy = (roads, at) => { const h = snapRoad(roads, ...at); return [h.x, h.y]; };
/** 给景点、温泉补上：rings 几个圈的中心，reach 圈多大，stop 导航停在哪。 */
export function place(roads, s) {
  if (s.kind === 'relic') return s;
  const road = roadBy(roads, s.start);
  if (s.kind === 'hotspring') return Object.assign(s, { reach: RING.spring, rings: [s.start, road], stop: road });
  const view = roadBy(roads, s.view);
  return Object.assign(s, {
    reach: Math.min(RING.most, Math.max(RING.least, s.size.width_m * 0.25)),
    rings: [s.start, s.view, road, view],
    // 机位、图标哪个离路近就停在哪个旁边。
    stop: gap(s.view, view) < gap(s.start, road) ? view : road,
  });
}
export const arrived = (s, x, y) => s.rings.some((at) => Math.hypot(at[0] - x, at[1] - y) < s.reach);
