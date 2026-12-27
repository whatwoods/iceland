import * as T from 'three';
import { coursePoint } from './island.mjs';
const { pavement } = await import('../../src/world/pavement.js');

// 从实际送到 GPU 的三角形采样，在引导带正下方取最高一层可见路面。
// 只比对控制点会漏掉上下坡中段、路口重叠、人行道和被路拱盖住的导向带。
export function roadMesh(ground, course, start, end, detailLevel = 1) {
  const origin = coursePoint(course, (start + end) / 2);
  const jobs = { add(iterator) { for (const _ of iterator) {} } };
  const road = pavement(new T.Scene(), ground, jobs, { u: { detailLevel: { value: detailLevel } } });
  road.navigate(course);
  road.update(origin.x, origin.y, origin.x, origin.y, 0, 0);
  const { geometry, position, material } = road.mesh;
  const { position: v, section } = geometry.attributes, ids = geometry.index.array;
  const rows = [];
  for (let n = 0; n < ids.length; n += 3) {
    const a = ids[n], b = ids[n + 1], c = ids[n + 2], kind = section.getZ(a);
    if (kind > 1.5 && kind < 6) continue;
    const x = v.getX(a), y = v.getZ(a);
    if (Math.hypot(x + position.x, y + position.z) > (end - start) / 2 + 84) continue;
    const ux = v.getX(b) - x, uy = v.getZ(b) - y, vx = v.getX(c) - x, vy = v.getZ(c) - y;
    const den = ux * vy - vx * uy;
    if (Math.abs(den) < 1e-8) continue;
    rows.push({ a, b, c, x, y, ux, uy, vx, vy, den, kind });
  }
  geometry.dispose();
  material.dispose();
  return (q, station) => {
    const px = q.x - origin.x - position.x, py = origin.y - q.y - position.z;
    let deck = -Infinity, line = -Infinity;
    for (const { a, b, c, x, y, ux, uy, vx, vy, den, kind } of rows) {
      const u = ((px - x) * vy - (py - y) * vx) / den;
      const w = ((py - y) * ux - (px - x) * uy) / den;
      if (u < -1e-4 || w < -1e-4 || w + u > 1.0001) continue;
      const h = (1 - u - w) * v.getY(a) + u * v.getY(b) + w * v.getY(c);
      if (kind < 6) deck = Math.max(deck, h);
      else {
        if (station !== undefined) {
          const at = (1 - u - w) * section.getY(a) + u * section.getY(b) + w * section.getY(c);
          let d = at - station;
          if (course.lapLength) d -= Math.round(d / course.lapLength) * course.lapLength;
          if (Math.abs(d) > .25) continue;
        }
        line = Math.max(line, h);
      }
    }
    return { line, deck };
  };
}
