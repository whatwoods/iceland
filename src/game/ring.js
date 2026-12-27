import { project } from '../world/projection.js';
const centers = [
  [64.115, -21.8],
  [63.938, -21.004],
  [63.419, -19.005],
  [63.79, -18.037],
  [64.045, -16.18],
  [64.277, -15.21],
  [64.655, -14.29],
  [65.26, -14.4],
  [65.64, -16.91],
  [65.68, -18.09],
  [65.52, -19.37],
  [65.66, -20.28],
  [64.54, -21.91],
];
export const points = centers.map((v) => project(...v));

export const CELL = 80, MIN_KM = 1150;
const ALL = (1 << points.length) - 1;
const station = i => (i + points.length) % points.length;

function roadCell(s, t) {
  const { edge } = s;
  if (!(edge.length > 0) || !(edge.ringStart >= 0)) return -1;
  const along = s.along + Math.max(0, Math.min(1, t)) * s.len;
  return Math.floor((edge.ringStart + along * edge.referenceLength / edge.length) / CELL);
}

// 用同一套桩号为导航查询漏段。未接续的旧存档没有逐格数据。
export function onRingRecord(r, s, t) {
  if (!r?.road) return false;
  const cell = roadCell(s, t);
  return cell >= 0 && !!(r.road[cell >>> 5] & (1 << (cell & 31)));
}

// 1 号路同一段往返只给一次环岛资格里程。公里表与计时器仍记录实际行驶。
function markRoad(r, car) {
  if (!r.road) {
    // 首次接续旧存档。当时无桩号位图，按途经站点给历史里程设上限。
    // 最长相邻主路约 172 km，首尾两段也可能只经过一部分。
    let legs = 1;
    for (let m = r.mask & ALL; m; m &= m - 1) legs++;
    r.verified = Math.round(Math.min(r.km, legs * 180) * 1000);
    r.road = [];
  }
  const { s, t } = car.hit;
  const u = t ?? ((car.x - s.x) * s.dx + (car.y - s.y) * s.dy) / (s.len * s.len);
  const cell = roadCell(s, u);
  if (!(cell >= 0)) return;
  const index = cell >>> 5, bit = 1 << (cell & 31);
  if (r.road[index] & bit) return;
  while (r.road.length <= index) r.road.push(0);
  r.road[index] |= bit;
  r.verified += CELL;
}

export function ringStep(p, car, km, dt, now) {
  if (p.certificate || !car.hit || car.hit.s.edge.attr[0] !== '1' || !(km > 0)) return;
  if (!p.ring)
    p.ring = { x: car.x, y: car.y, started: now, km: 0, seconds: 0, mask: 0, last: null, dir: 0, verified: 0, road: [] };
  const r = p.ring;
  markRoad(r, car);
  r.seconds += dt;
  r.km += km;
  for (let i = 0; i < points.length; i++) {
    if (r.mask & (1 << i)) continue;
    const [x, y] = points[i];
    if (Math.abs(car.x - x) > 10500 || Math.hypot(car.x - x, car.y - y) > 10500) continue;
    if (r.last !== null) {
      // 回头经过已到站点不会撤章。未到站只允许沿连续站序的两端延伸。
      if (!r.dir) {
        if (i === station(r.last + 1)) r.dir = 1;
        else if (i === station(r.last - 1)) r.dir = -1;
        else continue;
      } else if (i !== station(r.last + r.dir)) {
        if (!(r.mask & (1 << station(i + r.dir)))) continue;
        r.dir = -r.dir;
      }
    }
    r.mask |= 1 << i;
    r.last = i;
  }
  if (r.mask === ALL && r.km > MIN_KM && r.verified > MIN_KM * 1000 && Math.hypot(car.x - r.x, car.y - r.y) < 120) {
    p.certificate = {
      km: r.km,
      seconds: Math.round(r.seconds),
      days: 1 + Math.max(0, Math.floor((now - r.started) / 86400000)),
      date: new Date(now).toLocaleDateString(),
    };
    p.ring = null;
  }
}
