// 算不算“到了”：景点和温泉各有几个圈，进了任何一个就算，不看车头朝哪儿。
// 拍照机位（landmarks.json 的 camera）只用来出明信片；导航带到离路最近的地方，那里也有一个圈。
// 最近的路预先算好在 generated/stops.js（现场算要两百多毫秒），挪了地标跑 node tools/arrive-check.mjs --write。
import { trails } from '../world/wild-trails.js';
import { snapRoad } from '../world/navigation.js';
import stops from '../generated/stops.js';

/** 米：温泉的圈；景点的圈按大小走，最小最大各多少。 */
export const RING = { spring: 55, least: 45, most: 180, walk: 1000 };
// 这两处在百米水域格里，原 55 米圈内没有可停车的岸。保留原圈，同时允许停在临近干岸。
const banks = { seljavallalaug: trails.seljavallalaug.at(-1), strutslaug: trails.strutslaug.at(-1) };
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const roadBy = (roads, at) => { const h = snapRoad(roads, ...at); return [h.x, h.y]; };
/** 给景点、温泉补上：rings 几个圈的中心，reach 圈多大，stop 导航停在哪。 */
export function place(roads, s, ready = stops[s.id]) {
  if (s.kind === 'relic') return s;
  const road = ready ? ready.slice(0, 2) : roadBy(roads, s.start);
  // 离路太远的温泉（walk 米以外）得真开到泉边，停在路上不算；“下一步”也不往那儿指。
  if (s.kind === 'hotspring') {
    const far = gap(s.start, road) > RING.walk;
    const extra = far ? banks[s.id] : road;
    return Object.assign(s, { reach: RING.spring, rings: extra ? [s.start, extra] : [s.start], stop: road, far });
  }
  const view = ready ? ready.slice(2) : roadBy(roads, s.view);
  return Object.assign(s, {
    reach: Math.min(RING.most, Math.max(RING.least, s.size.width_m * 0.25)),
    rings: [s.start, s.view, road, view],
    // 机位、图标哪个离路近就停在哪个旁边。
    stop: gap(s.view, view) < gap(s.start, road) ? view : road,
  });
}
export const arrived = (s, x, y) => s.rings.some((at) => Math.hypot(at[0] - x, at[1] - y) < s.reach);
