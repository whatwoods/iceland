// 普通车流沿路段中心线行驶。相邻辅路、折返弯和上下层不能只看车头前方的矩形。
import { roadDirection, roundabouts } from './directions.js';
const station = p => p.s.along + p.t * p.s.len;
const endSegment = (edge, dir) => edge.segs[dir > 0 ? edge.segs.length - 1 : 0];
function offset(v, s, dir) {
  if (v.lateral !== undefined) return v.lateral * dir;
  const h = v.hit;
  if (h?.s === s && h.nx !== undefined) return -((v.x - h.x) * h.nx + (v.y - h.y) * h.ny) * dir;
  return ((v.x - s.x) * s.dy - (v.y - s.y) * s.dx) * dir / s.len;
}
export const remaining = v => v.dir > 0 ? v.s.edge.length - station(v) : station(v);
export function deadEnd(v, roads, allowed) {
  const gap = remaining(v) - v.length * .5 - .9;
  if (gap > 88 || roads.next(endSegment(v.s.edge, v.dir), v.dir, allowed)) return Infinity;
  return gap;
}

// 靠右让车也要给路边停好的车留空间。斜停的车按整副车身在当前道路法线上的投影计算。
export function shoulder(v, parked) {
  const s = v.s, edge = s.edge;
  let room = v.pullOver;
  if (edge.street || edge.attr[4] || edge.attr[5]) {
    const center = offset(v, s, v.dir) - v.yieldOffset;
    room = Math.min(room, s.half - center - v.width * .5 - .08);
  }
  if (parked) for (const p of parked) {
    const dx = p.x - v.x, dy = p.y - v.y;
    if (Math.abs(dx) > 50 || Math.abs(dy) > 50 || Math.abs(v.h - p.z) > 2.4) continue;
    const along = dx * v.ux + dy * v.uy, side = dx * v.uy - dy * v.ux + v.yieldOffset;
    if (side < 0 || along < -(p.length + v.length) * .5 - 2) continue;
    const cos = Math.abs(p.ux * v.ux + p.uy * v.uy), sin = Math.abs(p.ux * v.uy - p.uy * v.ux);
    const space = side - (p.length * sin + p.width * cos + v.width) * .5 - .25;
    if (space >= room) continue;
    const gap = along - (p.length * cos + p.width * sin + v.length) * .5;
    if (gap > 2 && v.speed * v.speed < 15 * (gap - 2)) {
      // 车位旁没有同时通过的宽度，在车位之前让对向车走完，再有足够距离回正。
      slowFor(v, Math.max(0, gap - 5), 0);
    } else room = Math.min(room, space);
  }
  return Math.max(0, room);
}

function slowFor(v, gap, speed) {
  v.target = Math.min(v.target, speed);
  const need = (v.speed * v.speed - speed * speed) / (2 * Math.max(.1, gap));
  v.decel = Math.max(v.decel, Math.min(v.heavy ? 8 : 10.5, need * 1.15));
}

/** 用里程和各自的道路法线看弯道上的前车。岔道里只对即将进入同一交叉口的车退回世界坐标。 */
export function sight(a, from, b, to, roads, allowed, out) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const horizon = b.ux == null ? 115 : 80;
  // 两辆车可以各自在交叉口外 80 m，此时它们的直线距离可能已超过普通跟车视距。
  if (Math.abs(dx) > 165 || Math.abs(dy) > 165) return false;
  const ax = a.ux ?? Math.sin(a.heading), ay = a.uy ?? Math.cos(a.heading);
  const bx = b.ux ?? Math.sin(b.heading), by = b.uy ?? Math.cos(b.heading);
  let ux = ax, uy = ay, crossingLimit = .65;
  let along = dx * ax + dy * ay, side = dx * ay - dy * ax;
  const stacked = Math.abs(a.h - b.h) > 2.4;
  if (stacked && (a.air || b.air)) return false;
  if (from?.s && to?.s) {
    const s = from.s, t = to.s;
    const dir = a.dir || (ax * s.dx + ay * s.dy < 0 ? -1 : 1);
    let way = dir, edge = s.edge, distance = dir > 0 ? -station(from) : station(from) - edge.length;
    // 同一公路可能每隔几米就在路口被分成另一条边。只向前追到本次视距。
    for (let i = 0; edge !== t.edge && i < 10 && distance + edge.length <= horizon; i++) {
      const next = roads.next(endSegment(edge, way), way, allowed);
      if (!next) break;
      distance += edge.length;
      edge = next[0].edge;
      way = next[1];
    }
    if (edge === t.edge) {
      const meters = distance + (way > 0 ? station(to) : edge.length - station(to));
      if (meters < -16 || meters > horizon || (stacked && Math.abs(meters) < 14)) return false;
      if (Math.abs(ax * s.dx + ay * s.dy) > s.len * .77) {
        along = meters;
        side = offset(b, t, way) - offset(a, s, dir);
        ux = t.dx * way / t.len;
        uy = t.dy * way / t.len;
      }
    } else {
      if (stacked) return false;
      const node = dir > 0 ? s.edge.b : s.edge.a;
      // 分处不同道路时也要判断斜交路口。夹角小于 15° 时才视为平行辅路。
      crossingLimit = .966;
      if (Math.abs(ax * bx + ay * by) >= crossingLimit) {
        const first = dir > 0 ? s.edge.length - station(from) : station(from);
        const last = t.edge.a === node ? station(to) : t.edge.b === node ? t.edge.length - station(to) : Infinity;
        if (first + last > Math.hypot(dx, dy) * 1.5 + 10) return false;
      }
    }
  } else if (stacked) return false;
  const align = ux * bx + uy * by;
  out.junction = Math.abs(align) < crossingLimit;
  if (!out.junction && (along < -14 || along > horizon || Math.abs(side) > 7)) return false;
  out.along = along;
  out.side = side;
  out.align = align;
  out.cross = uy * bx - ux * by;
  out.lead = Math.max(0, b.ux == null ? b.vx * ux + b.vy * uy : out.align * b.speed);
  return true;
}

// 两条行进方向相交，先比较整车占用冲突区的时段。后到车辆在停止线前调速，
// 同时到达按固定顺序通行，已进入交叉口的一方先走。玩家保留通行权。
export function crossing(v, other, seen, width, length, priority) {
  const { side, cross, along, align } = seen;
  const across = -side / cross, ahead = along + across * align;
  const span = .5 / Math.abs(cross), c = Math.abs(align);
  const reach = v.length * .5 + span * (width + v.width * c) + .7;
  const extent = length * .5 + span * (v.width + width * c) + .7;
  if (across < -extent || ahead < 0 || ahead > 80 || across > 80) return;
  if (across > extent && (priority || ahead < reach || other.speed < .6)) return;
  const speed = Math.max(.25, other.speed), own = Math.max(2, v.speed);
  const exit = (across + extent) / speed;
  const gap = Math.max(0, ahead - reach - 1.2), wait = exit + .65;
  // 松刹后最多以 2 m/s² 加速，按这段时间能走的最远距离判断，避免反复松刹又急停。
  if ((ahead + reach) / own + .55 < (across - extent) / speed || gap > (own + wait) * wait) return;
  slowFor(v, gap, gap / wait);
}

// 过山脊、窄道、弯道、岔路、桥隧都禁止借对向车道。按预计用时给对向车留出完整制动余量。
function openRoad(v, length, ground) {
  const edge = v.s.edge;
  if (remaining(v) < length + 25 || edge.attr[3] > 2 || roadDirection(edge.id) || roundabouts.has(edge.id) ||
      edge.street || edge.village || edge.highland || edge.attr[2] || edge.attr[4] || edge.attr[5] || v.s.half < 3) return false;
  const at = station(v), lane = offset(v, v.s, v.dir);
  let i = v.s.i, prev = v.h, high = -Infinity;
  for (let j = 1; j <= 8; j++) {
    const d = j * length / 8, m = at + d * v.dir;
    let s = edge.segs[i];
    while (s && (m < s.along || m > s.along + s.len)) s = edge.segs[i += v.dir];
    if (!s || s.half < 3) return false;
    const [x, y, ux, uy] = ground.roads.ahead(v, v.dir, d);
    if (ux * v.ux + uy * v.uy < .988 || Math.abs((x - v.x) * v.uy - (y - v.y) * v.ux + lane) > 2.25) return false;
    const h = ground.roadSurface(s, (m - s.along) / s.len, 0);
    if (!Number.isFinite(h) || Math.abs(h - prev) > length * .009) return false;
    if (j === 8 && high > (h - v.h) / length) return false;
    high = Math.max(high, (h - v.h - 1.05) / d);
    prev = h;
  }
  return true;
}

function clearLeft(v, lead, all, distance, seconds = 0) {
  for (const o of all) {
    if (o === v || o === lead) continue;
    const hit = o.s ? o : o.hit;
    let along, side;
    if (hit?.s.edge === v.s.edge) {
      along = (station(hit) - station(v)) * v.dir;
      side = offset(o, hit.s, v.dir) - offset(v, v.s, v.dir);
    } else {
      const dx = o.x - v.x, dy = o.y - v.y;
      along = dx * v.ux + dy * v.uy;
      side = dx * v.uy - dy * v.ux;
    }
    if (side > 2.4 || side < -7 || along < -60) continue;
    const speed = o.ux == null ? o.vx * v.ux + o.vy * v.uy : o.speed * (o.ux * v.ux + o.uy * v.uy);
    if (along > distance + Math.max(26, -speed) * seconds) continue;
    // 后视镜里正在超车的玩家有优先权，前方的车队也不连续跨越。
    if (along < -10 && (speed <= v.speed || along < -10 - (speed - v.speed) * 4)) continue;
    if (along > 22 && speed > Math.max(v.speed, v.target) + 1) continue;
    return false;
  }
  return true;
}

export function canPass(v, lead, car, still, all, ground, gap, ahead) {
  if (v.heavy || v.yieldOffset > .1 || v.stopSpeed < Infinity || gap < 5 || gap > 45 ||
      Math.abs(car.x - v.x) > 300 || Math.abs(car.y - v.y) > 300) return false;
  if (lead === car) {
    if (still < 1.25 || car.hit?.s.edge !== v.s.edge) return false;
  } else if (lead.s.edge !== v.s.edge || !lead.heavy || lead.finished || lead.stopSpeed < Infinity ||
      lead.speed < 3 || lead.speed > v.target - 6 || lead.brake > .2) return false;
  const seconds = 2.3 + (ahead + 23) / Math.max(6, v.target - lead.speed);
  const length = Math.max(130, seconds * v.target + 30);
  return clearLeft(v, lead, all, length, seconds) && openRoad(v, length, ground);
}

/** 车尾越过慢车后先看右后方。另一台正并行的车过了再回原车道。 */
export function canMerge(v, lead, all, reach) {
  const gap = (v.x - lead.x) * v.ux + (v.y - lead.y) * v.uy;
  // 对方也突然加速，或左车道新出现对向车。尚在车尾外时可以放弃超车。
  if (gap < -reach - 4 && (lead.speed >= v.target - 2 || !clearLeft(v, lead, all, 140))) return true;
  if (gap < reach + Math.max(5, lead.speed * .8)) {
    // 被超车的玩家加速到与本车同速时，不要长时间在对向车道并排。
    if (v.passingTime > 6 && lead.speed >= v.target - 2) v.target = Math.max(0, v.target - 5);
    return false;
  }
  for (const o of all) {
    if (o === v || o === lead) continue;
    const dx = o.x - v.x, dy = o.y - v.y, side = dx * v.uy - dy * v.ux;
    if (side < .5 || side > 6) continue;
    const along = dx * v.ux + dy * v.uy;
    if (along < 16 && along > -12 - Math.max(0, o.speed - v.speed) * 2.5) return false;
  }
  return true;
}
