// 短桥只有几米到几十米。先排除桥下另有道路的跨线桥，保留其既有净空。
// 路网不随地形分块加载改变，同一座桥只查一次。
const lowArches = new WeakMap();
export function lowArch(roads, edge) {
  // 130 米时平缓桥拱的拱高已接近长桥的 1.6 米。
  if (!edge.attr[4] || edge.length >= 130) return false;
  if (!lowArches.has(edge)) lowArches.set(edge, !crossesRoad(roads, edge));
  return lowArches.get(edge);
}
function crossesRoad(roads, edge) {
  for (const s of edge.segs) {
    const n = Math.ceil(s.len / 4);
    for (const q of roads.segments(s.x + s.dx * .5, s.y + s.dy * .5, s.len * .5 + 32)) {
      const e = q.edge;
      if (e === edge) continue;
      const nearA = e.a === edge.a || e.b === edge.a, nearB = e.a === edge.b || e.b === edge.b;
      // 接近桥头的岔路可能离桥很近，但路幅投影完全在桥头以外。
      const a = (q.x - s.x) * s.dx + (q.y - s.y) * s.dy;
      const b = a + q.dx * s.dx + q.dy * s.dy;
      const pad = (q.half + .5) * s.len;
      if (Math.max(a, b) < -pad || Math.min(a, b) > s.len * s.len + pad) continue;
      const room = q.half + s.half + 2;
      for (let i = 0; i <= n; i++) {
        // 桥头接线本身不算下穿，绕回桥下的环形匝道仍需保留净空。
        const along = s.along + s.len * i / n;
        if ((nearA && along < room) || (nearB && edge.length - along < room)) continue;
        const x = s.x + s.dx * i / n - q.x, y = s.y + s.dy * i / n - q.y;
        const u = Math.max(0, Math.min(1, (x * q.dx + y * q.dy) / (q.len * q.len)));
        if ((x - q.dx * u) ** 2 + (y - q.dy * u) ** 2 < room * room) return true;
      }
    }
  }
  return false;
}

function intervals(edge) {
  const spacing = edge.street || edge.village ? 16 : edge.attr[2] ? 20 : 32;
  return Math.ceil(edge.length / spacing);
}

function terrainAt(geo, segment, station) {
  const segments = segment.edge.segs;
  while (segment.i && station < segment.along) segment = segments[segment.i - 1];
  while (segment.i + 1 < segments.length && station > segment.along + segment.len)
    segment = segments[segment.i + 1];
  const t = Math.max(0, Math.min(1, (station - segment.along) / segment.len));
  return geo.base(segment.x + segment.dx * t, segment.y + segment.dy * t);
}

function deckEnds(geo, edge, pair) {
  const a = edge.segs[0], b = edge.segs[edge.segs.length - 1];
  pair.h0 = geo.base(a.x, a.y);
  pair.h1 = geo.base(b.x + b.dx, b.y + b.dy);
}

// 两条连续的道路在节点共用纵坡；三岔口的高程由各入口和路口面共同确定。
const jointSlope = (a, b) => a * b > 0 ? 2 * a * b / (a + b) : 0;
function endGrade(ground, edge, dir, height, grade) {
  const arms = ground.roads.links[dir > 0 ? edge.a : edge.b];
  if (arms.length !== 2) return grade;
  const [next, face] = arms[arms[0][0] === edge && arms[0][1] === dir ? 1 : 0];
  const a = dir > 0 ? edge.segs[0] : edge.segs[edge.segs.length - 1];
  const b = face > 0 ? next.segs[0] : next.segs[next.segs.length - 1];
  if ((a.dx * b.dx + a.dy * b.dy) * dir * face > -.38 * a.len * b.len) return grade;
  if (next.attr[4] || next.attr[5]) {
    const ends = {};
    deckEnds(ground.geo, next, ends);
    if (lowArch(ground.roads, next)) {
      const other = -dir * face * (ends.h1 - ends.h0) / next.length;
      return jointSlope(grade, other);
    }
    const rise = face * (ends.h1 - ends.h0) + (next.attr[4] ? Math.PI * 1.6 : 0);
    // 长桥和跨线桥仍需保留原桥拱和桥下道路净空。
    const deckGrade = -dir * rise / next.length;
    return grade * deckGrade > 0 ? Math.sign(grade) * Math.min(2 * Math.abs(grade), Math.abs(deckGrade)) : 0;
  }
  const step = next.length / intervals(next);
  const other = -dir * (terrainAt(ground.geo, b, face > 0 ? step : next.length - step) - height) / step;
  // 在坡顶、坡底给两侧同一条水平切线；其余连接取两侧坡度的调和平均。
  return jointSlope(grade, other);
}

export function roadElevation(ground, s, t) {
  const edge = s.edge, geo = ground.geo;
  const span = edge.attr[4] || edge.attr[5];
  const count = span ? 1 : intervals(edge), step = edge.length / count;
  const station = Math.max(0, Math.min(edge.length, s.along + t * s.len));
  const k = Math.min(count - 1, Math.floor(station / step));
  const f = Math.max(0, Math.min(1, station / step - k));
  const pair = ground.profiles[(edge.id * 53 + k) & 1023];
  if (pair.key !== edge || pair.k !== k || pair.version !== geo.version) {
    pair.key = edge;
    pair.k = k;
    pair.version = geo.version;
    if (span) {
      deckEnds(geo, edge, pair);
      pair.arch = 0;
      if (lowArch(ground.roads, edge)) {
        // 桥面和引道共享坡度。四次拱在两端的切线为零，拱高和跨度平方成正比，
        // 限制坡顶曲率，避免短桥一律抬高 1.6 米，把正常行驶的车弹飞。
        const rise = pair.h1 - pair.h0;
        const m0 = step * endGrade(ground, edge, 1, pair.h0, rise / step);
        const m1 = step * endGrade(ground, edge, -1, pair.h1, rise / step);
        pair.m = m0;
        pair.b = 3 * rise - 2 * m0 - m1;
        pair.c = m0 + m1 - 2 * rise;
        pair.arch = .0015 * step * step;
      }
    } else {
      // 等里程取样的三次 B 样条平顺栅格地形，平面弯道的分段不会重置竖曲线。
      const p = terrainAt(geo, s, k * step), q = terrainAt(geo, s, (k + 1) * step);
      const before = k ? terrainAt(geo, s, (k - 1) * step) : 2 * p - q;
      const after = k + 1 < count ? terrainAt(geo, s, (k + 2) * step) : 2 * q - p;
      const z0 = p + (before - 2 * p + q) / 6;
      const z1 = q + (p - 2 * q + after) / 6;
      const m0 = k ? (q - before) / 2 : step * endGrade(ground, edge, 1, p, (q - p) / step);
      const m1 = k + 1 < count ? (after - p) / 2 : step * endGrade(ground, edge, -1, q, (q - p) / step);
      pair.h0 = z0;
      pair.m = m0;
      pair.b = 3 * (z1 - z0) - 2 * m0 - m1;
      pair.c = m0 + m1 - 2 * (z1 - z0);
    }
  }
  if (span && !pair.arch) return pair.h0 + (pair.h1 - pair.h0) * f + .12 + (edge.attr[4] ? 1.6 * Math.sin(Math.PI * f) : 0);
  const arch = span ? pair.arch * f * f * (1 - f) * (1 - f) : 0;
  return pair.h0 + f * (pair.m + f * (pair.b + f * pair.c)) + .12 + arch;
}
