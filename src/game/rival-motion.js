// 对手和路上的车共用刹车灯、车头朝向。只记演出状态，不回写赛道进度、车道或成绩。
import garage from '../generated/garage.js';
import { tell } from './bus.js';
import { coursePoint } from './course.js';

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

// 沿赛程采样，避免线性外推世界坐标把车甩出弯道。
function sample(d, race, offset, out, beforeLine) {
  const { course } = race;
  // 冲线后按 60 Hz 更新，不再需要半步补偿。
  const coast = race.phase === 'result';
  const phase = d.viewStep ? clamp(offset / d.viewStep - (coast ? 0 : .5), -1, 0) : 0;
  // 倒带刚松手还没有完整的赛事步，先从播放头里程按恢复的车速前进。
  let at = d.meters + d.speed * (Math.max(0, offset) + (race.rewindLead || 0));
  if (beforeLine) at = course.length + d.speed * beforeLine;
  else if (d.viewStep) at = coast
    ? d.meters + (d.meters - d.fromMeters) * phase
    : d.viewEnd + (d.viewEnd - d.viewStart) * phase;
  const lane = phase ? d.lane + (d.lane - d.fromLane) * phase : d.lane;
  out.meters = at;
  const p = coursePoint(course, at, out);
  let ux = p.ux, uy = p.uy;
  // 用跨过折角的切向偏移车道，避免道路法线在接缝处突然改变，让内侧的车看起来倒退。
  const span = Math.max(3, Math.abs(lane) * 1.65);
  const part = course.parts[p.index];
  if (at - span < part.start || at + span > part.start + part.len) {
    const a = coursePoint(course, at - span, d.viewBack ||= {});
    const b = coursePoint(course, at + span, d.viewFront ||= {});
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.min(course.length, at + span) - Math.max(0, at - span);
    if (length > .01) {
      ux = dx / length;
      uy = dy / length;
    }
  }
  out.x += uy * lane;
  out.y -= ux * lane;
  const path = Math.atan2(ux, uy);
  const yaw = phase && d.fromYaw != null ? d.viewYaw + wrap(d.viewYaw - d.fromYaw) * phase : d.viewYaw ?? path;
  // 车头取道路切线与滤过的行进方向的中间角，换道时保留转向，过折角时不跟着整段旋转。
  return path + clamp(wrap(yaw - path), -.24, .24) * .5;
}

export function rivalTime(race) {
  return (race.coastStart ?? race.elapsed) + (race.coastTime || 0);
}

/** 过线后沿路继续开两秒再渐隐。用冲线时刻推算，不参与碰撞、排名和终点时钟。 */
function draw(d, race, roads, offset) {
  const p = d.pose;
  if (!p) return null;
  // 音频按当前物理位置预读，不能覆盖已经分离的画面姿态。
  const out = offset == null ? (d.currentPose ||= {}) : (d.viewPose ||= {});
  out.x = p.x;
  out.y = p.y;
  out.index = p.index;
  out.pitch = null;
  out.meters = d.meters;
  const parked = d.finish === Infinity;
  let age = d.finish ? rivalTime(race) + (offset || 0) - (parked ? d.parkedAt : d.finish) : 0;
  const moving = offset != null && (!d.finish || (!parked && age < 0));
  const yaw = moving ? sample(d, race, offset, out, age) : nose(d, race.grid);
  // 画面时间先过终点时，提前接上滑行动画，避免被 coursePoint 截在终点一帧。
  if (!d.finish && offset > 0 && d.speed > 0 && out.meters > race.course.length)
    age = (out.meters - race.course.length) / d.speed;
  out.ux = Math.sin(yaw);
  out.uy = Math.cos(yaw);
  out.fade = 1;
  if (age <= 0) return out;
  if (!(age < 2.2)) return null;
  out.fade = Math.min(1, (2.2 - age) / .7);
  if (parked) return out;
  const { course } = race, end = course.parts[course.parts.length - 1];
  // 环赛终点可能恰在路口，完赛后顺着当前道路滑行。固定距离截断会让高速车在同一地点堆住。
  const travel = d.speed * age * (1 - .08 * age);
  if (roads?.ahead && end.s.edge.id >= 0) {
    const start = { s: end.s, t: end.b };
    [out.x, out.y, out.ux, out.uy] = roads.ahead(start, end.dir, travel);
    // 终点接到另一段路时，车道偏移沿最近一辆车长的弦过渡，过线首帧不能突然改法线。
    const span = Math.max(4, Math.abs(d.lane) * 2);
    const behind = travel - span;
    const [x, y] = roads.ahead(start, end.dir, Math.max(0, behind));
    const dx = out.x - x - Math.min(0, behind) * end.s.dx * end.dir / end.s.len;
    const dy = out.y - y - Math.min(0, behind) * end.s.dy * end.dir / end.s.len;
    const length = Math.hypot(dx, dy);
    if (length > .01) {
      out.ux = dx / length;
      out.uy = dy / length;
    }
  } else {
    coursePoint(course, course.length, out);
    out.x += out.ux * travel;
    out.y += out.uy * travel;
  }
  out.x += out.uy * d.lane;
  out.y -= out.ux * d.lane;
  out.index = -1;
  return out;
}

// 物理盒略收窄以容许擦肩。显示按近模、车轮和中模实测外沿，保留 6 毫米量化和简化余量。
export const viewBounds = {};
for (const [id, { width, height, length }] of Object.entries(garage)) {
  const half = { f150: 1.185, raid: 1.134 }[id] ?? width / 2;
  const tail = { pickup: .206, wrangler: .013, civic: .01 }[id] ?? 0;
  viewBounds[id] = { width: half + .006, height: height / 2, length: id === 'baja' ? 2.43 : length / 2 + .006, tail };
}

// 车模原点在地面。将绕车身原点侧倾、俯仰后的包围盒投影到路面。
function footprint(p, id, roll = 0, pitch = 0) {
  const b = viewBounds[id];
  const sr = Math.sin(roll), cr = Math.cos(roll), sp = Math.sin(pitch), cp = Math.cos(pitch);
  const across = sr * b.height, along = -b.tail * cp - sp * cr * b.height;
  p.cx = p.uy * across + p.ux * along;
  p.cy = -p.ux * across + p.uy * along;
  p.width = Math.abs(cr) * b.width + Math.abs(across);
  p.length = Math.abs(cp) * b.length + Math.abs(sp) * (Math.abs(sr) * b.width + Math.abs(cr) * b.height);
  // 远车不采样路面，仅按平面轮廓判定。
  if (p.h == null) {
    p.bottom = -Infinity;
    p.top = Infinity;
    return;
  }
  // 立交上下行在俯视图里会重叠。俯仰、侧倾后仍在相交高度内才分离。
  const middle = p.h + cr * cp * b.height - sp * b.tail;
  const radius = Math.abs(cp) * (Math.abs(sr) * b.width + Math.abs(cr) * b.height) + Math.abs(sp) * b.length;
  p.bottom = middle - radius;
  p.top = middle + radius;
}

// 只在 Motion.beginView 和 endView 之间调用。30 Hz 结算追尾前，先挡住 60 Hz 玩家往前探出的半步。
export function playerView(race, roads, offset) {
  const car = race.viewer, me = race.viewPlayer ||= {};
  // 暂停期间可能连续重画同一帧，侧向挤压只能分摊一次。
  if (race.viewAt === offset && car.x === me.rawX && car.y === me.rawY && car.h === me.h &&
      car.heading === me.heading && car.pitch === me.pitch && car.roll === me.roll) {
    car.x = me.x;
    car.y = me.y;
    return;
  }
  me.heading = car.heading;
  me.pitch = car.pitch;
  me.roll = car.roll;
  me.speed = Math.abs(car.speed);
  me.h = car.h;
  me.x = me.rawX = car.x;
  me.y = me.rawY = car.y;
  me.ux = Math.sin(car.heading);
  me.uy = Math.cos(car.heading);
  footprint(me, race.auto.model, car.roll, car.pitch);
  const time = rivalTime(race) + (race.ai[0]?.viewStep ? offset : Math.max(0, offset));
  const dt = time - me.time;
  // 倒带停在已经画过的播放头时，先沿用分离后的坐标，避免把同一侧擦再分一次。
  if (me.contact && dt === 0 && !race.ai[0]?.viewStep) {
    me.x = me.lastX;
    me.y = me.lastY;
  }
  layout(race, roads, offset, me);
  // 高速碰撞有时会把玩家一帧侧推一米多。限制显示追赶速度，救援传送则直接就位。
  if (me.contact && dt >= 0) {
    const dx = me.x - me.lastX, dy = me.y - me.lastY;
    const limit = (me.speed + 5) * dt;
    const length = Math.hypot(dx, dy);
    if (length > limit && length < 6) {
      me.x = me.lastX + dx * limit / length;
      me.y = me.lastY + dy * limit / length;
      for (const v of race.ai) if (!v.finish) separate(me, v.viewPose, true, true);
    }
  }
  me.time = time;
  me.contact = Math.abs(car.x - me.x) + Math.abs(car.y - me.y) > .001;
  car.x = me.lastX = me.x;
  car.y = me.lastY = me.y;
}

// 同一帧内统一演算所有车辆，以同一时刻的车身和方向约束贴身并线。
export function rivalView(d, race, roads, offset) {
  // 救援复位时内核会按车型校准车心，代驾重新起步前保留这个位置。
  if (offset == null || (d === race.auto && d.viewYaw == null && race.phase === 'running')) return draw(d, race, roads);
  if (d.finish) return draw(d, race, roads, offset);
  if (race.viewAt !== offset) layout(race, roads, offset);
  return d.viewPose;
}

// 三个落点各自找路，不能把上一辆车或另一根轴的路段当作上一帧。
function heightAt(ground, hit, p, along, level) {
  hit.nearest.s = null;
  return ground.contact(p.x + along * p.ux, p.y + along * p.uy, level, hit).h;
}

// 立交按赛程选层。运动与画面必须从同一路段取高程。
export function rivalLevel(course, index, meters, ground) {
  const part = course.parts[index];
  return part?.s.otherLevel
    ? ground.roadHeight(part.s, clamp(part.a + part.dir * (meters - part.start) / part.s.len, 0, 1))
    : Infinity;
}

// 分离车身后只对挪动过的车重采样，方向在 draw 中更新时已清掉俯仰。
export function rivalSurface(race, p, ground, tilt = true) {
  if (p.pitch != null && p.x === p.surfaceX && p.y === p.surfaceY && p.surfaceVersion === ground.geo?.version) return;
  const level = rivalLevel(race.course, p.index, p.meters, ground);
  const hit = race.viewContact ||= { nearest: {} };
  p.h = heightAt(ground, hit, p, 0, level);
  p.pitch = tilt ? Math.atan2(heightAt(ground, hit, p, 1.7, level) - heightAt(ground, hit, p, -1.7, level), 3.4) : null;
  p.surfaceX = p.x;
  p.surfaceY = p.y;
  p.surfaceVersion = ground.geo?.version;
}

function layout(race, roads, offset, me) {
  race.viewAt = offset;
  const car = race.viewer, grid = car ? race.ai : race.grid;
  for (const v of grid) if (!v.finish) {
    const p = draw(v, race, roads, offset);
    p.bounds = v.pose.bounds;
    p.speed = v.speed;
    p.h = undefined;
    if (car?.ground && Math.abs(p.x - car.x) < 8 && Math.abs(p.y - car.y) < 8) rivalSurface(race, p, car.ground);
    footprint(p, v.model, 0, p.pitch ?? 0);
    p.rawX = p.x;
    p.rawY = p.y;
    const time = rivalTime(race) + (v.viewStep ? offset : Math.max(0, offset));
    if (Math.abs(p.shiftX) > .0001 || Math.abs(p.shiftY) > .0001) {
      const keep = Math.exp(-4 * (v.viewStep ? Math.max(0, time - p.shiftTime) : Math.abs(time - p.shiftTime)));
      p.x += p.shiftX * keep;
      p.y += p.shiftY * keep;
    }
    p.shiftTime = time;
  }
  for (let pass = 0; pass < 10; pass++) {
    let touched = false;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i].finish) continue;
      const p = grid[i].viewPose;
      // 追尾先挡住玩家多走的半步。若前后同时受挤，下一轮由车辆共同分摊。
      if (me && separate(me, p, pass === 0)) touched = true;
      for (let j = 0; j < i; j++)
        if (!grid[j].finish && separate(p, grid[j].viewPose)) touched = true;
    }
    if (!touched) break;
  }
  for (const v of grid) if (!v.finish) {
    const p = v.viewPose;
    p.shiftX = p.x - p.rawX;
    p.shiftY = p.y - p.rawY;
  }
}

function separate(a, b, player = false, clipped = false) {
  const dx = a.x - b.x + a.cx - b.cx, dy = a.y - b.y + a.cy - b.cy;
  if (Math.abs(dx) > 7 || Math.abs(dy) > 7) return false;
  if (a.top < b.bottom || b.top < a.bottom) return false;
  const c = Math.abs(a.ux * b.ux + a.uy * b.uy), s = Math.abs(a.ux * b.uy - a.uy * b.ux);
  const aw = a.width, al = a.length, bw = b.width, bl = b.length;
  const ax = Math.abs(dx * a.uy - dy * a.ux), ay = Math.abs(dx * a.ux + dy * a.uy);
  const bx = Math.abs(dx * b.uy - dy * b.ux), by = Math.abs(dx * b.ux + dy * b.uy);
  const side = ax - aw - bw * c - bl * s, front = ay - al - bl * c - bw * s;
  const otherSide = bx - bw - aw * c - al * s, otherEnd = by - bl - al * c - aw * s;
  const gap = Math.max(side, front, otherSide, otherEnd);
  if (gap >= 0) return false;
  const lateral = gap === side || gap === otherSide;
  if (clipped && !lateral && (dx || dy)) {
    const scale = Math.min((.001 - side) / ax, (.001 - front) / ay, (.001 - otherSide) / bx, (.001 - otherEnd) / by);
    a.x += dx * scale;
    a.y += dy * scale;
    return true;
  }
  // 让行中的静止车少分摊位移，避免前车转向带得后车反复倒退。
  let share = 1;
  if (!player) share = (1 + a.speed) / (2 + a.speed + b.speed);
  // 并车时按两车方向分摊侧向挤压，避免对手跟着玩家大幅摆动。
  else if (!clipped && gap === otherSide) share = 1 - .25 * c * c * Math.min(1, .10 / -gap);
  const axis = gap === side || gap === front ? a : b;
  const nx = lateral ? axis.uy : axis.ux;
  const ny = lateral ? -axis.ux : axis.uy;
  const correction = (.001 - gap) * Math.sign(dx * nx + dy * ny || 1);
  // 追尾沿自己的车头方向停住，避免被对手并线的车尾拉向两侧。
  if (player && !lateral && c > .7) {
    const forward = correction / (a.ux * nx + a.uy * ny);
    a.x += forward * a.ux;
    a.y += forward * a.uy;
    return true;
  }
  a.x += correction * share * nx;
  a.y += correction * share * ny;
  b.x -= correction * (1 - share) * nx;
  b.y -= correction * (1 - share) * ny;
  return true;
}
