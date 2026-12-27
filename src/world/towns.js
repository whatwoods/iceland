import { towns } from './itineraries.js';
import { snapRoad } from './navigation.js';
import { project } from './projection.js';

// 从车头前方的端点出发，只允许经过一次当前边；同时得到最近两个不同城镇。
export function townSigns(roads) {
  const targets = new Map();
  for (const [name, lat, lon] of towns) {
    const hit = snapRoad(roads, ...project(lat, lon)),
      e = hit.s.edge,
      along = hit.s.along + hit.t * hit.s.len;
    for (const [node, d] of [
      [e.a, along],
      [e.b, e.length - along],
    ]) {
      if (!targets.has(node)) targets.set(node, []);
      targets.get(node).push([name, d]);
    }
  }
  return function* distances(hit, dir) {
    const e = hit.s.edge,
      at = hit.s.along + hit.t * hit.s.len;
    const start = dir > 0 ? e.b : e.a, first = dir > 0 ? e.length - at : at;
    const queue = [[first, start]], found = new Map();
    // 只把更短的路径入队。每块路牌有自己的距离表，前后向分帧交错时不会相互覆盖。
    const best = new Float64Array(roads.links.length).fill(Infinity);
    best[start] = first;
    let count = 0, second = Infinity;
    while (queue.length) {
      const [d, node] = queue.pop();
      if (d > best[node]) continue;
      if (++count % 20 === 0) yield;
      const signs = targets.get(node);
      if (signs) {
        for (const [name, more] of signs)
          found.set(name, Math.min(found.get(name) ?? Infinity, d + more));
        if (found.size >= 2) second = [...found.values()].sort((a, b) => a - b)[1];
      }
      if (d > second) break;
      for (const [edge, sign] of roads.links[node]) {
        const n = sign > 0 ? edge.b : edge.a;
        const cost = d + edge.length;
        if (edge === e || cost >= best[n]) continue;
        best[n] = cost;
        let l = 0,
          r = queue.length;
        while (l < r) {
          const m = (l + r) >> 1;
          if (queue[m][0] > cost) l = m + 1;
          else r = m;
        }
        queue.splice(l, 0, [cost, n]);
      }
    }
    return [...found].sort((a, b) => a[1] - b[1]).slice(0, 2);
  };
}
