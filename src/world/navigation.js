import { roadDirection } from './directions.js';
import { foot } from './roads.js';

class Heap {
  constructor() {
    this.items = [];
  }
  push(node, distance) {
    const a = this.items,
      p = [node, distance];
    let i = a.length;
    while (i) {
      const j = (i - 1) >> 1;
      if (a[j][1] <= distance) break;
      a[i] = a[j];
      i = j;
    }
    a[i] = p;
  }
  pop() {
    const a = this.items,
      top = a[0],
      last = a.pop();
    if (a.length) {
      let i = 0;
      while (2 * i + 1 < a.length) {
        let j = 2 * i + 1;
        if (j + 1 < a.length && a[j + 1][1] < a[j][1]) j++;
        if (last[1] <= a[j][1]) break;
        a[i] = a[j];
        i = j;
      }
      a[i] = last;
    }
    return top;
  }
}
export function snapRoad(roads, x, y) {
  for (const radius of [12, 100, 500, 2500, 12000]) {
    const hit = roads.nearest(x, y, radius);
    if (hit) return hit;
  }
  let best = null;
  for (const e of roads.edges)
    if (e)
      for (const s of e.segs) {
        const q = foot(s, x, y);
        if (!best || q.d < best.d) best = q;
      }
  return best;
}
// 一个落点有时需要试几个来车方向。每次寻路同步完成，同一路网可共用搜索表。
// 只重置距离，父节点和道路仅在本次距离已写入时访问。返回的路线持有自己的分段。
const searches = new WeakMap();
function workspace(roads) {
  const n = roads.links.length;
  let w = searches.get(roads);
  if (!w || w.cost.length !== n) {
    w = { cost: new Float64Array(n), parents: new Int32Array(n), arcs: new Array(n), dirs: new Int8Array(n) };
    searches.set(roads, w);
  }
  w.cost.fill(Infinity);
  return w;
}
const position = (h) => h.s.along + h.t * h.s.len;
export function shortest(roads, start, finish) {
  const a = start.s.edge,
    b = finish.s.edge,
    u = position(start),
    v = position(finish);
  const startDir = roadDirection(a.id),
    endDir = roadDirection(b.id);
  let best = a === b && (!startDir || (v - u) * startDir >= 0) ? Math.abs(u - v) : Infinity,
    end = -1;
  const enterA = endDir === -1 && v > 0 ? Infinity : v;
  const enterB = endDir === 1 && v < b.length ? Infinity : b.length - v;
  const { parents, arcs, dirs, cost } = workspace(roads),
    heap = new Heap();
  function insert(node, distance, from, edge, dir) {
    if (distance >= cost[node]) return;
    cost[node] = distance;
    parents[node] = from;
    arcs[node] = edge;
    dirs[node] = dir;
    heap.push(node, distance);
  }
  if (startDir !== 1 || u === 0) insert(a.a, u, -1, a, -1);
  if (startDir !== -1 || u === a.length) insert(a.b, a.length - u, -1, a, 1);
  while (heap.items.length) {
    const [n, d] = heap.pop();
    if (d > best) break;
    if (d !== cost[n]) continue;
    if (n === b.a && d + enterA < best) { best = d + enterA; end = n; }
    if (n === b.b && d + enterB < best) { best = d + enterB; end = n; }
    for (const [e, dir] of roads.links[n]) {
      if (roadDirection(e.id) === -dir) continue;
      insert(dir > 0 ? e.b : e.a, d + e.length, n, e, dir);
    }
  }
  if (!Number.isFinite(best)) throw Error('这两个路点之间没有连通的道路');
  let edges = [];
  if (end < 0) edges.push([a, u, v]);
  else {
    edges.push([b, end === b.a ? 0 : b.length, v]);
    for (let n = end; n !== -1; ) {
      const from = parents[n], e = arcs[n], dir = dirs[n];
      edges.push([e, from === -1 ? u : dir > 0 ? 0 : e.length, dir > 0 ? e.length : 0]);
      n = from;
    }
    edges.reverse();
  }
  const parts = [];
  for (const [e, from, to] of edges) {
    const dir = Math.sign(to - from);
    if (!dir) continue;
    for (let i = dir > 0 ? 0 : e.segs.length - 1; i >= 0 && i < e.segs.length; i += dir) {
      const s = e.segs[i],
        l = Math.max(0, Math.min(from, to) - s.along),
        r = Math.min(s.len, Math.max(from, to) - s.along);
      if (r - l > 0.001)
        parts.push({ s, dir, a: (dir > 0 ? l : r) / s.len, b: (dir > 0 ? r : l) / s.len, len: r - l });
    }
  }
  return { parts, length: best };
}
export function trip(roads, hits) {
  let total = 0;
  const parts = [],
    segments = new Map();
  for (let i = 1; i < hits.length; i++) {
    for (const p of shortest(roads, hits[i - 1], hits[i]).parts) {
      p.start = total;
      total += p.len;
      parts.push(p);
      segments.set(p.s, p);
    }
  }
  return { parts, segments, length: total, index: 0, progress: 0 };
}
export function follow(route, x, y) {
  const { parts } = route;
  if (!parts.length) return;
  let best = Infinity;
  let selected = route.index;
  const limit = route.progress + 65;
  for (let i = route.index; i < parts.length; i++) {
    const p = parts[i];
    if (i > route.index + 1 && p.start > limit) break;
    const s = p.s,
      along = ((x - s.x) * s.dx + (y - s.y) * s.dy) / (s.len * s.len);
    const t = Math.max(Math.min(p.a, p.b), Math.min(Math.max(p.a, p.b), along));
    const distance = Math.hypot(p.s.x + p.s.dx * t - x, p.s.y + p.s.dy * t - y);
    if (distance < best) {
      best = distance;
      selected = i;
      route.progress = p.start + Math.abs(t - p.a) * p.s.len;
    }
  }
  route.index = selected;
  return best;
}
export function aheadOnRoute(route, distance) {
  const { parts } = route;
  let i = route.index;
  const at = Math.min(route.length, route.progress + distance);
  while (i < parts.length - 1 && parts[i].start + parts[i].len < at) i++;
  const p = parts[i],
    s = p.s,
    t = p.a + (p.dir * Math.min(p.len, Math.max(0, at - p.start))) / s.len;
  return [s.x + s.dx * t, s.y + s.dy * t, (p.dir * s.dx) / s.len, (p.dir * s.dy) / s.len];
}
