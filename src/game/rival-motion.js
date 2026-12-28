// 对手和路上的车共用刹车灯、车头朝向。只记演出状态，不回写赛道进度、车道或成绩。
import { tell } from './bus.js';

// 交通车不在驾驶内核的刚体集合里，给出与内核接触点相同的左向坐标。
export function vehicleHit(car, other, closing) {
  if (closing <= .82) return;
  const left = (car.x - other.x) * Math.cos(car.heading) - (car.y - other.y) * Math.sin(car.heading);
  tell('bump', { car, closing, left });
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** 真实减速才亮灯。松刹后留一小段，避免跟车时每步明灭。 */
export function feedback(v, previous, x, y, dt) {
  if (!(dt > 0)) return;
  const p = v.pose || v;
  const stop = v.speed < .35 && (v.target < .35 || v.stopped > 0 || v.touch);
  v.brakeHold = stop || previous - v.speed > 1.35 * dt ? .18 : Math.max(0, (v.brakeHold || 0) - dt);
  const on = v.brakeHold > 0;
  v.brake = on ? 1 : (v.brake || 0) * Math.exp(-dt * 16);
  if (v.brake < .005) v.brake = 0;
  const dx = p.x - x, dy = p.y - y, along = dx * p.ux + dy * p.uy, side = dx * p.uy - dy * p.ux;
  // 车道变化时车头先转向行进方向；路网折角、静止和避让倒车不能把车头甩到另一侧。
  const heading = Math.atan2(p.ux, p.uy);
  const turn = along > 0 ? clamp(Math.atan2(side, Math.max(along, dt * 7)), -.24, .24) : 0;
  const from = v.viewYaw ?? heading;
  v.viewYaw = from + wrap(heading + turn - from) * (1 - Math.exp(-dt * 13));
}

// 两台车贴着并线时，偏转车头会让车尾扫到邻车。按碰撞盒法向间隙各分一半给车身转动。
function nose(d, grid) {
  const a = d.pose, heading = Math.atan2(a.ux, a.uy);
  if (d.viewYaw == null || !grid || !a.bounds) return d.viewYaw ?? heading;
  let turn = wrap(d.viewYaw - heading);
  const { width, length } = a.bounds;
  for (const other of grid) {
    if (other === d || other.finish || !other.pose?.bounds) continue;
    const b = other.pose, dx = b.x - a.x, dy = b.y - a.y;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) continue;
    const c = Math.abs(a.ux * b.ux + a.uy * b.uy);
    const s = Math.abs(a.ux * b.uy - a.uy * b.ux);
    const gap = Math.max(
      Math.abs(dx * a.uy - dy * a.ux) - width - b.bounds.width * c - b.bounds.length * s,
      Math.abs(dx * a.ux + dy * a.uy) - length - b.bounds.length * c - b.bounds.width * s,
    );
    const room = Math.max(0, gap * .48 / (width + length));
    turn = clamp(turn, -room, room);
  }
  return heading + turn;
}

/** 过线后沿路继续开两秒再渐隐。用冲线时刻推算，不参与碰撞、排名和终点时钟。 */
export function rivalView(d, race, roads) {
  const p = d.pose;
  if (!p) return null;
  const out = d.viewPose || (d.viewPose = {});
  out.x = p.x;
  out.y = p.y;
  const yaw = nose(d, race.grid);
  out.ux = Math.sin(yaw);
  out.uy = Math.cos(yaw);
  out.fade = 1;
  if (!d.finish) return out;
  const parked = d.finish === Infinity;
  const age = Math.max(0, race.elapsed + (race.coastTime || 0) - (parked ? d.parkedAt : d.finish));
  if (!(age < 2.2)) return null;
  out.fade = Math.min(1, (2.2 - age) / .7);
  if (parked || !age) return out;
  const { course } = race, end = course.parts[course.parts.length - 1];
  // 环赛终点可能恰在路口，完赛后顺着当前道路滑行。固定距离截断会让高速车在同一地点堆住。
  const travel = d.speed * age * (1 - .08 * age);
  if (roads?.ahead && end.s.edge.id >= 0) {
    [out.x, out.y, out.ux, out.uy] = roads.ahead({ s: end.s, t: end.b }, end.dir, travel);
  } else {
    out.x += p.ux * travel;
    out.y += p.uy * travel;
    return out;
  }
  out.x += out.uy * d.lane;
  out.y -= out.ux * d.lane;
  return out;
}
