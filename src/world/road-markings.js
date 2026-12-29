import { roadDirection, roundabouts } from './directions.js';

export const dashPeriod = 12;

// 市中心有些三车道的断面在两排建筑之间收窄。以铺出来的宽度为准，不在窄街上画出挤不下车的车道。
export function laneCount(edge) {
  if (edge.highland || roundabouts.has(edge.id)) return 1;
  return Math.max(1, Math.min(edge.attr[3], Math.floor(edge.half * 2 / 2.55)));
}

export function centerLine(edge) {
  const a = edge.attr;
  if (a[2] || laneCount(edge) < 2) return false;
  return a[4] || a[5] || /^(trunk|primary|secondary|tertiary)(_link)?$/.test(a[6]) || laneCount(edge) > 2;
}

export function edgeLine(edge) {
  const a = edge.attr;
  if (a[2] || edge.street || roundabouts.has(edge.id)) return false;
  return a[4] || a[5] || /^(trunk|primary|secondary)(_link)?$/.test(a[6]) ||
    (a[6] === 'tertiary' && ((a[0] && edge.half >= 3) || roadDirection(edge.id) || laneCount(edge) > 2));
}

export function warningBend(s) {
  const segs = s.edge.segs;
  const a = segs[Math.max(0, s.i - 3)], b = segs[Math.min(segs.length - 1, s.i + 3)];
  const turn = Math.abs(Math.atan2(a.dx * b.dy - a.dy * b.dx, a.dx * b.dx + a.dy * b.dy));
  return turn / Math.max(60, b.along + b.len - a.along) > 1 / 420;
}

// 高字节每格 5 cm。低字节存车道数、分隔线样式、边线、桥面和纹理朝向。每顶点两个字节。
export function roadLayout(edge, s) {
  const a = edge.attr;
  let line = 0;
  if (centerLine(edge)) {
    line = 1;
    if (!roadDirection(edge.id) && laneCount(edge) === 2) {
      if (a[5]) line = 3;
      else if (s && !edge.street && warningBend(s)) line = 2;
    }
  }
  return Math.round(edge.half * 20) * 256 + laneCount(edge) + line * 8 +
    (edgeLine(edge) ? 32 : 0) + (a[4] ? 64 : 0) + (edge.runDir < 0 ? 128 : 0);
}

// OSM 在桥头、路名或限速变化处分边。沿双臂节点累计纹理里程，反向存储的边同样连续。
// 按数据顺序定起点，不能由视野第一次碰到哪条边决定。隧道另按灯列的里程铺装。
export function* connectRuns(roads) {
  for (const edge of roads.edges) {
    if (!(edge.id % 512)) yield;
    if (edge.runDir) continue;
    edge.runDir = 1;
    edge.runStart = 0;
    if (!edge.segs.length || edge.attr[5] || roundabouts.has(edge.id)) continue;
    for (const dir of [1, -1]) {
      let e = edge, node = dir > 0 ? e.b : e.a, at = dir > 0 ? e.length : 0;
      while (roads.links[node].length === 2) {
        const links = roads.links[node];
        const [next, sign] = links[links[0][0] === e ? 1 : 0];
        if (next.runDir || next.attr[5] || next.attr[2] !== e.attr[2] || roundabouts.has(next.id)) break;
        next.runDir = sign * dir;
        next.runStart = sign > 0 ? at : at + dir * next.length;
        at += dir * next.length;
        node = sign > 0 ? next.b : next.a;
        e = next;
      }
    }
  }
}

export function runStation(edge, along) {
  return edge.runStart + edge.runDir * along;
}
