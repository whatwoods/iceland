// 同一高程格里的桥、地面路和短下穿需要分层。沿连通路网放坡，
// 从不同方向进入同一节点时必须取得相同的高差。
const reach = 128;
function ramps(roads, starts, key) {
  const nodes = new Map(), queue = [];
  function visit(node, d) {
    if (d >= reach || d >= (nodes.get(node) ?? Infinity)) return;
    nodes.set(node, d);
    queue.push(node);
  }
  for (const node of starts) visit(node, 0);
  while (queue.length) {
    const node = queue.pop(), d = nodes.get(node);
    for (const [edge, dir] of roads.links[node]) {
      const ramp = edge[key] ??= [Infinity, Infinity];
      ramp[dir > 0 ? 0 : 1] = d;
      if (!edge.spiral) visit(dir > 0 ? edge.b : edge.a, d + edge.length);
    }
  }
}

function rampWeight(ramp, length, at) {
  if (!ramp) return 0;
  const [a, b] = ramp;
  if (a === 0 && b === 0) return 1;
  let d = Math.min(a + at, b + length - at);
  // 两侧引道相遇时在相交点两边接一段抛物线，保留端点高度和坡度。
  const peak = (a + b + length) / 2, start = Math.max(a, b);
  if (d > start && peak < reach) d -= (d - start) ** 2 / (2 * (peak - start));
  if (d >= reach) return 0;
  const t = 1 - d / reach;
  return t * t * (3 - 2 * t);
}

export function roadOffset(edge, at) {
  if (edge.spiral) {
    const t = edge.spiral > 0 ? at / edge.length : 1 - at / edge.length;
    return 5.9 * t * t * (3 - 2 * t);
  }
  return 5.9 * rampWeight(edge.lift, edge.length, at) - 6.5 * rampWeight(edge.cut, edge.length, at);
}

export function* separateLevels(roads) {
  const high = new Set(), low = new Set();
  for (const edge of roads.edges) {
    const bridge = edge.attr[4];
    if (!bridge && (!edge.attr[5] || edge.length > 200)) continue;
    for (const s of edge.segs) {
      for (const q of roads.segments(s.x + .5 * s.dx, s.y + .5 * s.dy, s.len / 2)) {
        const other = q.edge;
        if (other.attr[5] || (bridge && other.attr[4])) continue;
        const det = q.dx * s.dy - q.dy * s.dx;
        if (Math.abs(det) < .01) continue;
        const dx = s.x - q.x, dy = s.y - q.y;
        const t = (dx * q.dy - dy * q.dx) / det, u = (dx * s.dy - dy * s.dx) / det;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const a = edge.a === other.a || edge.a === other.b, b = edge.b === other.a || edge.b === other.b;
        if (a || b) {
          // 停车楼的螺旋引桥与底层共用一端，绕回入口上方后才进入上层。
          if (bridge && a !== b && t > 1e-5 && t < 1 - 1e-5 && u > 1e-5 && u < 1 - 1e-5) {
            edge.spiral = a ? 1 : -1;
            high.add(a ? edge.b : edge.a);
          }
          continue;
        }
        const starts = bridge ? high : low;
        starts.add(edge.a);
        starts.add(edge.b);
      }
      yield;
    }
  }
  ramps(roads, high, 'lift');
  ramps(roads, low, 'cut');
  // 只给交叠的路段存候选。桥头和跨路处可能分别处在节点两边。
  const layered = e => e.lift || e.cut || e.attr[5];
  for (const edge of roads.edges) if (layered(edge)) {
    for (const s of edge.segs) {
      const x = s.x + s.dx * .5, y = s.y + s.dy * .5;
      for (const q of roads.segments(x, y, s.len / 2 + 18)) {
        if (q.edge === edge || (layered(q.edge) && q.edge.id < edge.id)) continue;
        const r = s.half + q.half + 2;
        if (Math.abs(x - q.x - q.dx * .5) > .5 * (Math.abs(s.dx) + Math.abs(q.dx)) + r ||
            Math.abs(y - q.y - q.dy * .5) > .5 * (Math.abs(s.dy) + Math.abs(q.dy)) + r) continue;
        const t = Math.max(0, Math.min(1, ((q.x + q.dx * .5 - s.x) * s.dx + (q.y + q.dy * .5 - s.y) * s.dy) / (s.len * s.len)));
        const u = Math.max(0, Math.min(1, ((x - q.x) * q.dx + (y - q.y) * q.dy) / (q.len * q.len)));
        if (edge.attr[5] === q.edge.attr[5] &&
            Math.abs(roadOffset(edge, s.along + t * s.len) - roadOffset(q.edge, q.along + u * q.len)) < 2) continue;
        (s.otherLevel ??= []).push(q);
        (q.otherLevel ??= []).push(s);
      }
      yield;
    }
  }
}

// 桥拱只负责排水。桥下净空由引道和下穿分别提供，不能让每一小节桥都拱高 1.6 米。
function smoothDeck(edge) {
  return edge.attr[4] && edge.length < 130;
}

// 跨线桥不能把地形抬到桥面，水面上的短桥仍需削低河岸。
export function lowArch(edge) {
  return smoothDeck(edge) && !edge.lift && !edge.segs.some(s => s.otherLevel);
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
    if (smoothDeck(next)) {
      const other = -dir * face * (ends.h1 - ends.h0) / next.length;
      return jointSlope(grade, other);
    }
    const rise = face * (ends.h1 - ends.h0) + (next.attr[4] ? Math.PI * 1.6 : 0);
    // 长桥保留原桥拱。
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
      if (smoothDeck(edge)) {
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
