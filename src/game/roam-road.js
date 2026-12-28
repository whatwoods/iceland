// 路遇用的路和车：往前铺一条路线、找停得下车的路边、给终点起名字、让车像人在开。
import { vehicleHit } from './rival-motion.js';
import { coursePoint } from './course.js';
import { bodyOverlap, bounds } from './race.js';
import { roadDirection, roundabouts } from '../world/directions.js';
import { junctionClearance } from '../world/road-junction.js';
import traffic from '../generated/traffic.js';
import { place as longest } from './roam-text.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const everyday = Object.fromEntries(traffic.map((c) => [c.id, c]));
export const sizeOf = (model) => bounds[model] || { width: everyday[model].width * 0.46, length: everyday[model].length * 0.5 };

const open = (s, dir) => (s.half >= 2.3 || s.edge.highland) && (roadDirection(s.edge.id) || dir) === dir && !roundabouts.has(s.edge.id);
/** 从玩家脚下往前铺 length 米。route 是正在走的导航，有就照着它，没有就一直走大路；beyond 是导航到头了接着往前铺。到头了就短一点。 */
export function wayAhead(roads, hit, dir, length, route = null, beyond = false) {
  const way = { parts: [], segments: new Map(), length: 0, index: 0, progress: 0 };
  const add = (s, d, a, b) => {
    const len = Math.abs(b - a) * s.len;
    if (len < 0.01) return true;
    if (way.segments.has(s)) return false; // 绕回来了
    const p = { s, dir: d, a, b, len, start: way.length };
    way.length += len;
    way.parts.push(p);
    way.segments.set(s, p);
    return way.length < length;
  };
  if (route) {
    for (let i = route.index; i < route.parts.length; i++) {
      const p = route.parts[i], a = i === route.index ? p.a + (p.dir * clamp(route.progress - p.start, 0, p.len)) / p.s.len : p.a;
      if (!add(p.s, p.dir, a, beyond && i === route.parts.length - 1 ? (p.dir > 0 ? 1 : 0) : p.b)) return way;
    }
    if (!beyond) return way;
  }
  const end = route?.parts.at(-1);
  let at = end ? [end.s, end.dir] : [hit.s, dir];
  if (!end && !add(hit.s, dir, hit.t, dir > 0 ? 1 : 0)) return way;
  while ((at = roads.next(at[0], at[1], open)) && add(at[0], at[1], at[1] > 0 ? 0 : 1, at[1] > 0 ? 1 : 0));
  return way;
}
/** 截出一段给导航用。 */
export function cut(way, from, to) {
  const out = { parts: [], segments: new Map(), length: 0, index: 0, progress: 0 };
  for (const p of way.parts) {
    const lo = Math.max(from, p.start), hi = Math.min(to, p.start + p.len);
    if (hi - lo < 0.01) continue;
    const at = (m) => p.a + (p.dir * (m - p.start)) / p.s.len, q = { s: p.s, dir: p.dir, a: at(lo), b: at(hi), len: hi - lo, start: out.length };
    out.length += q.len;
    out.parts.push(q);
    out.segments.set(q.s, q);
  }
  return out;
}
export const partAt = (way, m) => way.parts[coursePoint(way, m).index];
/** 一段里有没有隧道、涵洞或者城里的小街。 */
export const plain = (way, lo, hi, bad = (s) => s.edge.attr[5]) => !way.parts.some((p) => p.start < hi && p.start + p.len > lo && bad(p.s));

/** 路边能不能停一台车：离开路面、四个轮子差不多平、没有护栏石头房子水。sign：1 右边，-1 左边。返回空就是不行。 */
export function shoulder(way, m, sign, size, land) {
  const q = coursePoint(way, m), p = way.parts[q.index], s = p.s, e = s.edge;
  if (e.attr[4] || e.attr[5] || e.street || roundabouts.has(e.id)) return null;
  const t = p.a + (p.dir * (m - p.start)) / s.len, left = p.dir * sign < 0 ? 1 : -1;
  for (const d of [-9, 0, 9]) {
    const u = clamp(t + d / s.len, 0, 1);
    if (land.rail(s, u, left)) return null;
  }
  // 先试离路远的；路基往下斜就往路边靠，左轮压着边线停，车身才不歪。
  let best = null;
  for (const out of [0.35, 0.05, -0.25, -0.45]) {
    const at = stand(way, m, q, s, sign * (s.half + size.width + out), size, land);
    if (at && (!best || at.rough + (at.tilt > 0.09 ? 1 : 0) < best.rough + (best.tilt > 0.09 ? 1 : 0) - 0.02)) best = at;
    if (best && best.tilt < 0.07) break;
  }
  return best;
}
function stand(way, m, q, s, off, size, land) {
  const x = q.x + q.uy * off, y = q.y - q.ux * off, e = s.edge;
  if (junctionClearance(land.roads, s, x, y) < 9) return null;
  const road = land.height(q.x, q.y), h = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const px = x + q.ux * size.length * 0.62 * a + q.uy * size.width * 0.85 * b, py = y + q.uy * size.length * 0.62 * a - q.ux * size.width * 0.85 * b;
    if (land.blocked(px, py)) return null;
    h.push(land.height(px, py));
  }
  const spread = Math.max(...h) - Math.min(...h), mean = (h[0] + h[1] + h[2] + h[3]) / 4, tilt = Math.abs(h[1] + h[3] - h[0] - h[2]) / (3.4 * size.width);
  // 别的路从旁边过也不行。
  const other = land.roads.nearest(x, y, s.half + size.width * 2 + 6);
  if (other && other.s.edge !== e && other.d < other.s.half + size.width + 1) return null;
  if (spread > 0.62 || tilt > 0.17 || Math.abs(mean - road) > 0.75) return null;
  return { m, off, tilt, rough: spread + Math.abs(mean - road) * 0.5 };
}
/** 在 lo–hi 里找一处最平的路边。 */
export function parking(way, lo, hi, sign, size, land, gap = 22) {
  let best = null;
  for (let m = lo; m <= Math.min(hi, way.length - 20); m += gap) {
    const at = shoulder(way, m, sign, size, land);
    if (at && (!best || at.rough < best.rough)) best = at;
    if (best?.rough < 0.2) break;
  }
  return best;
}

/** lo–hi 之间挑个说得出名字的地方当终点：景点、桥、有编号的岔口；都没有就说旗子。 */
export function landmarkOn(way, lo, hi, sites, roads) {
  const found = [];
  let was = null, bridge = false;
  for (const p of way.parts) {
    const e = p.s.edge, on = p.start >= lo && p.start <= hi;
    if (on && e.attr[4] && !bridge && !was?.attr[4]) found.push({ m: p.start, name: '前面那座桥', rank: 2 });
    bridge = !!e.attr[4];
    if (on && was && e !== was) {
      const cross = roads.links[p.dir > 0 ? e.a : e.b].map(([o]) => o.attr[0]).find((ref) => ref && ref !== e.attr[0] && ref !== was.attr[0]);
      if (cross) found.push({ m: p.start, name: cross + ' 号路口', rank: 3 });
      else if (e.attr[0] && e.attr[0] !== was.attr[0]) found.push({ m: p.start, name: e.attr[0] + ' 号路口', rank: 3 });
    }
    was = e;
  }
  for (const s of sites) {
    if (!s.name_zh || s.name_zh.length > longest) continue;
    let best = null;
    for (let m = lo; m <= hi; m += 60) {
      const q = coursePoint(way, m), d = Math.hypot(q.x - s.start[0], q.y - s.start[1]);
      if (d < 420 && (!best || d < best.d)) best = { d, m };
    }
    if (best) found.push({ m: best.m, name: s.name_zh, rank: 1 });
  }
  found.sort((a, b) => a.rank - b.rank);
  return found[0] || { m: (lo + hi) / 2, name: '前面的旗子', rank: 9 };
}

// ===== 开车 =====
/** 一台路遇里的车。meters 沿路线，lane 往右为正。 */
export function vehicle(model, tint, way, meters, lane, speed = 0) {
  const a = { model, tint, meters, lane, speed, want: speed, side: lane, hazard: 0, flash: 0, parked: false, back: 1, shown: 1 };
  pose(a, way);
  return a;
}
const q0 = {}, q1 = {};
export function pose(a, way, swing = 0) {
  // 前后轴各取一点连成车头方向，折线接缝处不会一顿。
  const f = coursePoint(way, a.meters + 1.3, q0), fx = f.x, fy = f.y, r = coursePoint(way, a.meters - 1.3, q1);
  let ux = fx - r.x, uy = fy - r.y;
  const n = Math.hypot(ux, uy) || 1;
  ux /= n;
  uy /= n;
  a.x = (fx + r.x) / 2 + uy * a.lane;
  a.y = (fy + r.y) / 2 - ux * a.lane;
  // 换道时车头跟着偏；back 是 -1 就是朝着玩家开。
  const c = Math.cos(swing), s = Math.sin(swing);
  a.ux = (ux * c + uy * s) * a.back;
  a.uy = (uy * c - ux * s) * a.back;
  return a;
}
const at = {}, next = {};
/** 前面的弯最多能开多快：能提前刹住才算数。 */
export function bendSpeed(way, meters, dir, grip) {
  let v = Infinity, was = coursePoint(way, meters, at);
  let ux = was.ux, uy = was.uy;
  for (const d of [12, 26, 42, 62, 90, 125]) {
    const q = coursePoint(way, meters + d * dir, next), step = d < 27 ? 13 : d < 63 ? 18 : 31;
    const turn = Math.abs(Math.atan2(ux * q.uy - uy * q.ux, ux * q.ux + uy * q.uy));
    if (turn > 0.015) v = Math.min(v, Math.sqrt((grip * step) / turn + 2 * 4.5 * Math.max(0, d - step)));
    ux = q.ux;
    uy = q.uy;
  }
  return v;
}
/** 路上别的车投到这条路线上：{ m, lane, v }，v 是沿路线的速度。 */
export function others(way, list, out = []) {
  out.length = 0;
  for (const v of list) {
    const p = v.s && way.segments.get(v.s);
    if (!p) continue;
    const same = v.dir === p.dir ? 1 : -1, m = p.start + Math.abs(v.t - p.a) * v.s.len;
    const q = coursePoint(way, m, at);
    out.push({ m, lane: (v.x - q.x) * q.uy - (v.y - q.y) * q.ux, v: v.speed * same, half: v.length / 2, wide: v.width / 2, ref: v });
  }
  return out;
}
/** 走一步。a.want 想开多快，a.side 想走哪条线（空就靠右）；around 是 others 的结果，me 是玩家在路线上的 { m, lane, v }。 */
export function drive(a, way, dt, around, me, grip = 6.5) {
  const dir = a.back, q = coursePoint(way, a.meters, at), s = way.parts[q.index].s, size = sizeOf(a.model);
  const width = Math.max(0, q.half - size.width - 0.25), keep = Math.min(width, Math.max(0.5, q.half * 0.5)) * dir;
  let lane = a.side ?? keep, want = Math.min(a.want, bendSpeed(way, a.meters, dir, grip) * (s.edge.attr[2] ? 0.86 : 1));
  const block = (o, slow) => {
    const gap = (o.m - a.meters) * dir - o.half - size.length;
    return gap > -2 && gap < slow ? gap : Infinity;
  };
  let left = true, front = null;
  for (const o of around) {
    const gap = (o.m - a.meters) * dir;
    // 对面来车：一百七十米内不借道。
    if (o.v * dir < -1 && gap > -6 && gap < 90 + a.speed * 5) left = false;
    if (o.v * dir > -1 && gap > 0 && gap < 60 && (!front || gap < front.gap)) front = { gap, o };
    if (Math.abs(gap) < 9 && Math.abs(o.lane - a.lane) < 3) left = left && o.lane * dir > a.lane * dir;
  }
  if (me && (me.m - a.meters) * dir > 0 && (me.m - a.meters) * dir < 45 && (!front || (me.m - a.meters) * dir < front.gap)) front = { gap: (me.m - a.meters) * dir, o: { ...me, half: 2.1, wide: 0.9 } };
  if (!a.parked && front && front.o.v * dir < want - 1) {
    const o = front.o, near = Math.abs(o.lane - lane) < o.wide + size.width + 0.35;
    if (near) {
      // 前车慢：左边空着就从左边过，不空就跟着。
      const pass = o.lane * dir > 0 ? -1 : 1, room = q.half - size.width > o.wide + size.width + 0.2 - Math.abs(o.lane);
      if (pass > 0 || left) if (room && q.half > 2.8) lane = pass * width * dir;
      if (Math.abs(o.lane - a.lane) < o.wide + size.width + 0.25) {
        const gap = block(o, 60);
        if (gap < 60) want = Math.min(want, Math.max(0, o.v * dir + (gap - 6) * 0.55));
      }
    }
  }
  // 玩家就在旁边：不往玩家身上靠。
  if (me && Math.abs(me.m - a.meters) < 6.5 && Math.abs(me.lane - lane) < 2.3) lane = Math.abs(me.lane - a.lane) > 2.3 ? me.lane + Math.sign(a.lane - me.lane) * 2.4 : a.lane;
  a.speed = Math.max(0, a.speed + clamp(want - a.speed, -dt * (a.speed > want + 6 ? 8 : 5), dt * a.pull || dt * 3.6));
  const was = a.lane, reach = a.side === undefined || a.side === null ? width : Infinity, rate = Math.min(2.6, 0.12 * a.speed + (a.parked ? 0.5 : 0.1));
  a.lane += clamp(clamp(lane, -reach, reach) - a.lane, -dt * rate, dt * rate);
  a.meters = clamp(a.meters + a.speed * dt * dir, 0, way.length);
  a.yaw = (a.yaw || 0) + (Math.atan2(a.lane - was, Math.max(0.6, a.speed) * dt) * dir - (a.yaw || 0)) * Math.min(1, dt * 7);
  return pose(a, way, a.yaw * dir);
}
/** 身后的车流不许从它身上穿过去：压住速度，让它们跟着。 */
export function hold(around, meters, dir, length, speed, lane = null) {
  for (const o of around) {
    if (o.v * dir < -0.5 || (lane !== null && Math.abs(o.lane - lane) > o.wide + 1.4)) continue;
    const gap = (meters - o.m) * dir - o.half - length - 3;
    if (gap < -3 || gap > 45) continue;
    const most = Math.max(0, speed + gap * 0.5);
    o.ref.target = Math.min(o.ref.target ?? most, most);
    if (o.ref.speed > most) o.ref.speed = Math.max(most, o.ref.speed - 0.13);
  }
}
/** 夹在玩家和前面那台中间的同向车：靠边慢下来，让玩家过去。用的是车流自己让路的那一套。 */
export function giveWay(around, from, to) {
  for (const o of around) {
    if (o.v < -0.5 || o.m < from + 3 || o.m > to) continue;
    o.ref.pullOver = 1.5;
    o.ref.target = Math.min(o.ref.target ?? 9, 9);
  }
}
/** 玩家的车和它碰上：把玩家推开。返回撞上时的相对速度，没碰是 0。 */
const mine = { bounds: null }, its = { bounds: null };
export function bump(car, a) {
  if (a.cover === 0 || Math.abs(car.x - a.x) > 8 || Math.abs(car.y - a.y) > 8 || Math.abs(car.h - a.h) > 2.4) return 0;
  mine.x = car.x;
  mine.y = car.y;
  mine.ux = Math.sin(car.heading);
  mine.uy = Math.cos(car.heading);
  mine.bounds = sizeOf(car.id);
  Object.assign(its, { x: a.x, y: a.y, ux: a.ux, uy: a.uy, bounds: sizeOf(a.model) });
  if (!bodyOverlap(mine, its)) return 0;
  const dx = car.x - a.x, dy = car.y - a.y, side = dx * a.uy - dy * a.ux, front = dx * a.ux + dy * a.uy;
  const c = Math.abs(mine.ux * a.ux + mine.uy * a.uy), s = Math.abs(mine.ux * a.uy - mine.uy * a.ux);
  const across = its.bounds.width + mine.bounds.width * c + mine.bounds.length * s - Math.abs(side);
  const along = its.bounds.length + mine.bounds.length * c + mine.bounds.width * s - Math.abs(front);
  const lateral = across < along, k = lateral ? Math.sign(side || 1) : Math.sign(front || -1);
  const nx = k * (lateral ? a.uy : a.ux), ny = k * (lateral ? -a.ux : a.uy), deep = (lateral ? across : along) + 0.01;
  car.x += nx * deep;
  car.y += ny * deep;
  const into = (car.vx - a.ux * a.speed) * nx + (car.vy - a.uy * a.speed) * ny;
  if (into >= 0) return 0.01;
  vehicleHit(car, a, -into);
  car.vx -= 1.12 * into * nx;
  car.vy -= 1.12 * into * ny;
  if (into < -1.5) car.impact = Math.min(1, -into / 9);
  return -into;
}
