import { separateLevels } from './road-grade.js';
import { connectRuns } from './road-markings.js';
import { roadDirection, roundabouts } from './directions.js';
import { project } from './projection.js';
import { townStreet } from './urban.js';
import { decodeLine, decodePoints } from './line-codec.js';
import { roadCurve, roadJoins } from './road-curves.js';

export function foot(s, x, y) {
  const t = Math.max(0, Math.min(1, ((x - s.x) * s.dx + (y - s.y) * s.dy) / (s.len * s.len)));
  const px = s.x + s.dx * t,
    py = s.y + s.dy * t;
  return { s, t, x: px, y: py, d: Math.hypot(px - x, py - y) };
}
const cell = 256, cellMargin = 14;
const vik = project(63.419, -19.006);
const vikChurch = project(63.42052, -19.00291);
const empty = [];
function indexSegment(grid, segment, x, y, dx, dy) {
  const x0 = Math.floor((Math.min(x, x + dx) - cellMargin) / cell), x1 = Math.floor((Math.max(x, x + dx) + cellMargin) / cell);
  const y0 = Math.floor((Math.min(y, y + dy) - cellMargin) / cell), y1 = Math.floor((Math.max(y, y + dy) + cellMargin) / cell);
  for (let j = y0; j <= y1; j++)
    for (let i = x0; i <= x1; i++) {
      const key = j * 8192 + i;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(segment);
    }
}

// 赛事起终点、收藏里程及已保存的探索位图均使用首发道路的桩号。
function stationing(points) {
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i],
      a = points[i - 1],
      b = points[i + 1],
      l = Math.hypot(p[0] - a[0], p[1] - a[1]),
      r = Math.hypot(b[0] - p[0], b[1] - p[1]);
    if (!l || !r) continue;
    const ux = (p[0] - a[0]) / l,
      uy = (p[1] - a[1]) / l,
      vx = (b[0] - p[0]) / r,
      vy = (b[1] - p[1]) / r;
    const bend = Math.hypot(vx - ux, vy - uy);
    if (bend < 0.09) {
      out.push(p);
      continue;
    }
    const d = Math.min(l * 0.32, r * 0.32, 23, 2.6 / bend);
    const steps = Math.max(2, Math.ceil(Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy))) / 0.24));
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      out.push([p[0] + d * (t * t * vx - (1 - t) ** 2 * ux), p[1] + d * (t * t * vy - (1 - t) ** 2 * uy)]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}
// 相邻路段共享端点。边内坐标相对起点存储，避免大地坐标直接转单精度时丢失厘米级细节。
class RoadSegment {
  constructor(edge, i) {
    this.edge = edge;
    this.i = i;
  }
  get x() {
    return this.edge.originX + this.edge.coords[this.i * 4];
  }
  get y() {
    return this.edge.originY + this.edge.coords[this.i * 4 + 1];
  }
  get along() {
    return this.edge.coords[this.i * 4 + 2];
  }
  get len() {
    return this.edge.coords[this.i * 4 + 3];
  }
  get dx() {
    const k = this.i * 4,
      coords = this.edge.coords;
    return coords[k + 4] - coords[k];
  }
  get dy() {
    const k = this.i * 4,
      coords = this.edge.coords;
    return coords[k + 5] - coords[k + 1];
  }
  get half() {
    return this.edge.half;
  }
}
export class Roads {
  constructor() {
    this.grid = new Map();
    this.localSegments = new Map();
    this.lastCell = null;
    this.lastList = empty;
    this.trails = new Map();
    this.links = [];
    this.edges = [];
  }
  *build(graph, events = []) {
    const nodes = [];
    for (const p of decodePoints(graph.nodes)) {
      nodes.push(p);
      this.links.push([]);
      if (nodes.length % 64 === 0) yield;
    }
    const joins = yield* roadJoins(graph, nodes);
    let ringStart = 0; // 仅累计 1 号路的首发桩号，车道修形不改变在途存档的里程格。
    for (let e = 0; e < graph.edges.length; e++) {
      const [a, b, k, line] = graph.edges[e];
      let attr = graph.attrs[k];
      const survey = [nodes[a], ...decodeLine(line, ...nodes[a]), nodes[b]];
      const stations = stationing(survey);
      const highland = /^F/.test(attr[0]) || (attr[0] === '35' && attr[1] === 'Kjalvegur' && !!attr[2]);
      const middle = stations[stations.length >> 1];
      const village = Math.hypot(middle[0] - vik[0], middle[1] - vik[1]) < 1000;
      const street = townStreet(...middle, attr);
      const access = village && attr[2] && attr[1] === 'Hátún';
      let half = highland ? 2.15 : Math.min(11, Math.max(1.9, attr[3] * (attr[2] ? 1.45 : 1.65)));
      if (street) {
        if (attr[0] === '1') half = Math.min(4, Math.max(3, attr[3] * 1.65));
        else if (['residential', 'living_street', 'service'].includes(attr[6])) half = 2.75;
        else if (attr[6] === 'unclassified') half = 3;
        else half = 3.5;
      }
      if (village) {
        if (roundabouts.has(e)) half = 2.25;
        else if (attr[0] === '1') half = 4;
        else if (access) half = 1.65;
      }
      // 维克教堂脚下的几条小路实地是窄的碎石道。
      if (village && ['residential', 'service', 'unclassified'].includes(attr[6]) &&
          Math.hypot(middle[0] - vikChurch[0], middle[1] - vikChurch[1]) < 115) {
        half = Math.min(half, 1.9);
        attr = Object.assign([...attr], { 2: 1 });
      }
      let referenceLength = 0;
      for (let i = 1; i < stations.length; i++)
        referenceLength += Math.hypot(stations[i][0]-stations[i-1][0], stations[i][1]-stations[i-1][1]);
      const points = roadCurve(survey, joins[a], joins[b], half, attr[2]);
      // 单向匝道和小环岛只留一车宽。曲线采样仍使用原宽，避免改变既有赛道和存档的段号。
      if (street && !village && attr[3] === 1 && roadDirection(e)) half = 2.15;
      const [originX, originY] = points[0];
      const coords = new Float32Array(points.length * 4);
      // 热路径重复查询端点和里程，跨桥、下穿和普通道路使用相同的字段布局。
      const edge = { id: e, a, b, attr, highland, street, village, access, half, originX, originY,
        referenceLength, coords, segs: new Array(points.length - 1), length: 0,
        ringStart: -1, runStart: 0, runDir: 0, lift: null, cut: null, spiral: 0 };
      if (attr[0] === '1') {
        edge.ringStart = ringStart;
        ringStart += referenceLength;
      }
      this.edges[e] = edge;
      let distance = 0,
        count = 0;
      for (let i = 1; i < points.length; i++) {
        const [x, y] = points[i - 1],
          dx = points[i][0] - x,
          dy = points[i][1] - y,
          len = Math.hypot(dx, dy);
        if (!len) continue;
        if (i % 32 === 0) yield;
        const k = count * 4;
        coords[k] = x - originX;
        coords[k + 1] = y - originY;
        coords[k + 2] = distance;
        coords[k + 3] = len;
        const s = new RoadSegment(edge, count);
        edge.segs[count++] = s;
        distance += len;
        indexSegment(this.grid, s, x, y, dx, dy);
      }
      const end = points[points.length - 1];
      coords[count * 4] = end[0] - originX;
      coords[count * 4 + 1] = end[1] - originY;
      edge.segs.length = count;
      edge.length = distance;
      if (edge.segs.length) {
        this.links[a].push([edge, 1]);
        this.links[b].push([edge, -1]);
      }
      if (!(e % 8)) yield;
    }
    yield* connectRuns(this);
    yield* separateLevels(this);
    // 越野赛也要给楼房留出退让范围。单独索引，避免把赛道加入导航、铺装和轮胎接触。
    for (const { points } of events) if (points) {
      for (let i = 1; i < points.length; i++) {
        const [x, y] = points[i - 1], [bx, by] = points[i], dx = bx - x, dy = by - y;
        const trail = { x, y, dx, dy };
        indexSegment(this.trails, trail, x, y, dx, dy);
        // 高架引道和越野线平行时，用挡墙接替贴线一侧的宽路堤。
        const hit = this.nearest(bx, by, 14);
        if (!hit || !hit.s.edge.lift || hit.s.edge.attr[4]) continue;
        const { s } = hit;
        if (Math.abs(dx * s.dx + dy * s.dy) > .9 * Math.hypot(dx, dy) * s.len)
          s.retaining = Math.sign(s.dx * (by - hit.y) - s.dy * (bx - hit.x));
      }
      yield;
    }
  }
  segments(x, y, r, grid = this.grid) {
    const x0 = Math.floor((x - r) / cell),
      x1 = Math.floor((x + r) / cell);
    const y0 = Math.floor((y - r) / cell),
      y1 = Math.floor((y + r) / cell);
    return x0 === x1 && y0 === y1 ? grid.get(y0 * 8192 + x0) || empty : this.segmentsInCells(grid, x0, y0, x1, y1);
  }
  *segmentsInCells(grid, x0, y0, x1, y1) {
    // 路段横跨多个格子时，只从查询范围与其包围盒相交的首格返回。
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const bucket = grid.get(j * 8192 + i);
        if (!bucket) continue;
        for (const s of bucket) {
          const firstX = Math.floor((s.x + Math.min(0, s.dx) - cellMargin) / cell);
          const firstY = Math.floor((s.y + Math.min(0, s.dy) - cellMargin) / cell);
          if (i === Math.max(x0, firstX) && j === Math.max(y0, firstY)) yield s;
        }
      }
    }
  }
  nearby(x, y, r) {
    const set = new Set();
    for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++)
      for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++) {
        const bucket = this.grid.get(j * 8192 + i);
        if (bucket) for (const s of bucket) set.add(s);
      }
    return set;
  }
  // 同一组轮胎和悬挂反复采样车身周围的十几个点。只在途经的 16 米小格展开路段，
  // 按原桶顺序保留所有可能进入查询半径的候选，接缝等距时仍选同一段。
  local(x, y) {
    const i = Math.floor(x / 16), j = Math.floor(y / 16), key = j * 131072 + i;
    if (key === this.lastCell) return this.lastList;
    this.lastCell = key;
    let list = this.localSegments.get(key);
    if (list) return this.lastList = list;
    const bucket = this.grid.get(Math.floor(y / cell) * 8192 + Math.floor(x / cell));
    if (!bucket) return this.lastList = empty;
    const left = i * 16 - cellMargin, right = (i + 1) * 16 + cellMargin;
    const bottom = j * 16 - cellMargin, top = (j + 1) * 16 + cellMargin;
    list = [];
    for (const s of bucket) {
      const x = s.x, y = s.y, dx = s.dx, dy = s.dy;
      if (x + Math.max(0, dx) < left || x + Math.min(0, dx) > right ||
          y + Math.max(0, dy) < bottom || y + Math.min(0, dy) > top) continue;
      list.push({ s, x, y, dx, dy, len2: s.len * s.len });
    }
    if (this.localSegments.size >= 2048) this.localSegments.clear();
    this.localSegments.set(key, list);
    return this.lastList = list;
  }
  nearest(x, y, r = 18, result = {}, segments) {
    const cached = segments == null && r <= cellMargin;
    const candidates = segments ?? (cached ? this.local(x, y) : this.segments(x, y, r));
    const list = Array.isArray(candidates) ? candidates : Array.from(candidates);
    let best = null, distance = r * r, along = 0;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const u = x - s.x, v = y - s.y, dx = s.dx, dy = s.dy;
      if (!cached && (u < Math.min(0, dx) - r || u > Math.max(0, dx) + r ||
          v < Math.min(0, dy) - r || v > Math.max(0, dy) + r)) continue;
      const t = Math.max(0, Math.min(1, (u * dx + v * dy) / (cached ? s.len2 : s.len * s.len)));
      const squared = (u - t * dx) ** 2 + (v - t * dy) ** 2;
      if (squared < distance) {
        distance = squared;
        best = s;
        along = t;
      }
    }
    if (!best) return null;
    result.s = cached ? best.s : best;
    result.t = along;
    result.x = best.x + best.dx * along;
    result.y = best.y + best.dy * along;
    result.d = Math.sqrt(distance);
    return result;
  }
  next(s, dir, allowed) {
    const edge = s.edge,
      next = edge.segs[s.i + dir];
    if (next) return [next, dir];
    let best = null,
      score = -Infinity;
    for (const [e, sign] of this.links[dir > 0 ? edge.b : edge.a]) {
      if (e === edge) continue;
      const candidate = e.segs[sign > 0 ? 0 : e.segs.length - 1];
      if (allowed && !allowed(candidate, sign)) continue;
      const dot = ((s.dx * candidate.dx + s.dy * candidate.dy) * dir * sign) / (s.len * candidate.len);
      const a = e.attr,
        b = edge.attr;
      const weight = dot + (a[0] && a[0] === b[0] ? 3 : 0) + (a[1] && a[1] === b[1] ? 1 : 0);
      if (weight > score) {
        score = weight;
        best = [candidate, sign];
      }
    }
    return best;
  }
  ahead(hit, dir, meters, allowed) {
    let { s, t } = hit;
    while (Number.isFinite(meters)) {
      const available = (dir > 0 ? 1 - t : t) * s.len;
      if (meters <= available) {
        t += (dir * meters) / s.len;
        break;
      }
      meters -= available;
      const next = this.next(s, dir, allowed);
      if (!next) {
        t = dir > 0 ? 1 : 0;
        break;
      }
      [s, dir] = next;
      t = dir > 0 ? 0 : 1;
    }
    return [s.x + s.dx * t, s.y + s.dy * t, (s.dx * dir) / s.len, (s.dy * dir) / s.len];
  }
}
