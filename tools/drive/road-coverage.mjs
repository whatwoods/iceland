// node tools/drive/road-coverage.mjs [--all]。取正式网格的平面投影，检查路口缺铺、步道和边坡越界。
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { world } from './island.mjs';
import { arcFrame, roadArcs } from '../../src/world/road-arc.js';
import { edgeLine } from '../../src/world/road-markings.js';
import { profiledRoad } from '../../src/world/road-section.js';
import { junctionEnd, junctionStation } from '../../src/world/road-junction.js';
const { pavement } = await import('../../src/world/pavement.js');

const { ground, roads } = await world(), all = process.argv.includes('--all');
const local = Object.create(ground);
local.geo = Object.create(ground.geo);
local.roads = Object.create(roads);
let selection;
local.roads.segments = (x, y, r) => r >= 1250 ? selection : roads.segments(x, y, r);
const jobs = { add(g) { for (const _ of g) {} } };
const view = pavement(new Scene(), local, jobs, { u: { detailLevel: { value: 2 } } });
const groups = new Map();
function group(x, y) {
  x = Math.round(x / 256) * 256;
  y = Math.round(y / 256) * 256;
  const key = x + ',' + y;
  if (!groups.has(key)) groups.set(key, { x, y, segments: new Set(), arms: [] });
  return groups.get(key);
}

// 同一窗口内用 8 米格索引三角形，不能把路口旁边的土坡或抬高的人行道当作路面。
function coverage(x, y, distance) {
  local.geo.focusX = x;
  local.geo.focusY = y;
  local.geo.version++;
  view.update(x + distance, y, x, y, 0, 0);
  const { geometry, position } = view.mesh;
  const { position: p, section } = geometry.attributes, ids = geometry.index.array;
  const grid = new Map(), cell = d => Math.floor(d / 8);
  for (let k = 0; k < ids.length; k += 3) {
    const a = ids[k], b = ids[k + 1], c = ids[k + 2], type = section.getZ(a);
    const x0 = position.x + p.getX(a), y0 = -position.z - p.getZ(a);
    const ux = p.getX(b) - p.getX(a), uy = p.getZ(a) - p.getZ(b);
    const vx = p.getX(c) - p.getX(a), vy = p.getZ(a) - p.getZ(c);
    const det = ux * vy - vx * uy;
    if (type === -1 || type > 4.5 && type < 5) {
      if ((distance && type !== -1) || Math.abs(det) < .002) continue;
      const px = x + x0 + (ux + vx) / 3, py = y + y0 + (uy + vy) / 3;
      const h = roads.nearest(px, py, 8, hit);
      if (!h || h.s.edge.attr[4] || h.s.edge.attr[5]) continue;
      assert(h.d >= h.s.half - .24, (type === -1 ? '人行道' : '边坡') + '越界 ' + h.s.edge.id + '/' + h.s.i);
      verges++;
      continue;
    }
    if (type > 1.5 || Math.abs(det) < 1e-7) continue;
    const tri = { x0, y0, ux, uy, vx, vy, det };
    const right = cell(x0 + Math.max(0, ux, vx) + .001), top = cell(y0 + Math.max(0, uy, vy) + .001);
    for (let i = cell(x0 + Math.min(0, ux, vx) - .001); i <= right; i++)
      for (let j = cell(y0 + Math.min(0, uy, vy) - .001); j <= top; j++) {
        const key = i * 10000 + j;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(tri);
      }
  }
  return (px, py) => {
    const list = grid.get(cell(px) * 10000 + cell(py));
    if (!list) return false;
    for (const { x0, y0, ux, uy, vx, vy, det } of list) {
      const u = ((px - x0) * vy - (py - y0) * vx) / det, v = (ux * (py - y0) - uy * (px - x0)) / det;
      if (u >= -.00003 && v >= -.00003 && u + v <= 1.00003) return true;
    }
    return false;
  };
}

const nodes = new Set([68, 1102, 1781, 1928, 2182, 4147, 4414, 4581, 8678, 11178,
  11315, 11552, 12821, 13205, 14076, 14952, 15489, 17175, 17708, 18837, 22983]);
const hit = {};
let junctions = 0, verges = 0, probes = 0, samples = 0, maxStep = 0;
// 沿车身中心和两侧轮迹跨过裁剪边，轮胎不应在平交处遇到台阶。
function checkGrade(arm) {
  const length = Math.min(arm.edge.length, arm.cut + 1), n = Math.ceil(length / .45);
  for (const offset of [-.86, 0, .86]) {
    let prev;
    for (let i = 0; i <= n; i++) {
      const { s, t } = junctionStation(arm, length * i / n);
      const h = local.roadSurface(s, t, offset);
      const step = i ? Math.abs(h - prev) : 0;
      assert(Number.isFinite(h) && step < .18, '路口台阶 ' + arm.edge.id + '/' + s.i + ' 横距 ' + offset + ' 高差 ' + step);
      maxStep = Math.max(maxStep, step);
      samples++;
      prev = h;
    }
  }
}
for (const [node, links] of roads.links.entries()) {
  if (links.length < 2 || (!all && !nodes.has(node))) continue;
  const first = junctionEnd(roads, ...links[0]);
  if (!first.cut) continue;
  const p = junctionStation(first, 0), batch = group(p.x, p.y);
  for (const [edge, dir] of links) {
    batch.arms.push(junctionEnd(roads, edge, dir));
    for (let i = 0; i < edge.segs.length; i++) {
      const s = edge.segs[dir > 0 ? i : edge.segs.length - 1 - i];
      if ((dir > 0 ? s.along : edge.length - s.along - s.len) > 53) break;
      batch.segments.add(s);
    }
  }
  junctions++;
}
for (const id of [11396, 25628, 19233, 13543, 6737, 339]) {
  for (const s of roads.edges[id].segs) group(s.x + s.dx / 2, s.y + s.dy / 2).segments.add(s);
}
for (const { x, y, segments, arms } of groups.values()) {
  selection = [...segments];
  for (const distance of arms.length ? [0, 768] : [0]) {
    const inside = coverage(x, y, distance);
    for (const arm of arms) {
      if (!distance) checkGrade(arm);
      const n = Math.ceil(arm.cut / .42);
      for (let j = 0; j < n; j++) {
        const q = junctionStation(arm, arm.cut * (j + .5) / n), s = q.s;
        for (const sign of [0, -.5, .5]) {
          const d = sign * arm.half / s.len;
          assert(inside(q.x - x - d * s.dy, q.y - y + d * s.dx), '路口缺铺 ' + arm.edge.id + '/' + s.i + ' 距离 ' + distance);
          probes++;
        }
      }
    }
  }
}
// 短段接长段的内侧会越过角平分线，检查内侧轮迹、白线和距路缘五厘米处。
let bends = 0, bendSamples = 0;
for (const edge of roads.edges) {
  if ((!all && ![9247, 6429, 11463, 18802].includes(edge.id)) || !edgeLine(edge)) continue;
  const start = junctionEnd(roads, edge, 1)?.cut || 0;
  const end = edge.length - (junctionEnd(roads, edge, -1)?.cut || 0);
  for (const s of edge.segs) {
    const a = roadArcs(roads, s)?.end, at = s.along + s.len;
    if (!a?.tight || a.other.edge !== edge || !profiledRoad(s) || at < start || at > end || a.turn >= 1.85) continue;
    const extent = (s.half + .85) * a.turn / Math.sqrt(4 - a.turn * a.turn);
    if (extent <= a.span) continue;
    const x = s.x + s.dx, y = s.y + s.dy;
    selection = edge.segs.filter(q => q.along + q.len >= at - extent - 2 && q.along <= at + extent + 2);
    const inside = coverage(x, y, 0);
    for (const q of selection) {
      const lo = Math.max(0, at - extent - 1 - q.along, start - q.along);
      const hi = Math.min(q.len, at + extent + 1 - q.along, end - q.along);
      if (hi <= lo) continue;
      const n = Math.ceil((hi - lo) / .16), arcs = roadArcs(roads, q);
      for (let i = 0; i <= n; i++) {
        const p = arcFrame(q, (lo + i * (hi - lo) / n) / q.len, arcs, {});
        for (const d of [0, .76, 1.55, q.half - .26, q.half - .12, q.half - .05]) {
          const off = d * Math.sign(a.inside);
          assert(inside(p.x - x + p.nx * off, p.y - y + p.ny * off), '内弯缺铺 ' + edge.id + '/' + q.i + ' 横距 ' + off);
          bendSamples++;
        }
      }
    }
    bends++;
  }
}
assert(junctions && probes && verges && samples && bends && bendSamples);
console.log({ junctions, probes, verges, samples, maxStep, bends, bendSamples });
