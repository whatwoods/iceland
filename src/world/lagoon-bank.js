import { rings, points, water, bank } from '../generated/lagoon.js';

export const centre = [330800, 379800];
export const lagoonArea = (x, y) => Math.abs(x - centre[0]) < 520 && Math.abs(y - centre[1]) < 350;

const decode = data => Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer;
let mesh;
export function lagoonGeometry() {
  if (mesh) return mesh;
  const vertices = new Int16Array(decode(points)), rows = new Map(), edges = [];
  // 各环水在左侧。按横条索引，射线奇偶判定同时处理岛和凹湾。
  for (const count of rings) {
    const start = edges.length;
    for (let i = 0; i < count; i++) {
      const a = (start + i) * 3, b = (start + (i + 1) % count) * 3;
      const x = vertices[a] / 50, y = vertices[a + 1] / 50;
      const dx = vertices[b] / 50 - x, dy = vertices[b + 1] / 50 - y;
      const edge = { x, y, dx, dy, length: Math.hypot(dx, dy) };
      edges.push(edge);
      for (let j = Math.floor((Math.min(y, y + dy) - 10) / 10); j <= (Math.max(y, y + dy) + 10) / 10; j++) {
        if (!rows.has(j)) rows.set(j, []);
        rows.get(j).push(edge);
      }
    }
  }
  return mesh = { vertices, rows, edges, water: new Uint16Array(decode(water)), bank: new Uint16Array(decode(bank)) };
}

// 车轮水深在岸内 9 米已饱和。
export function lagoonInset(x, y) {
  x -= centre[0];
  y -= centre[1];
  let inside = false, d2 = 100;
  for (const e of lagoonGeometry().rows.get(Math.floor(y / 10)) ?? []) {
    const u = x - e.x, v = y - e.y;
    if ((v < 0) !== (v < e.dy) && u < e.dx * v / e.dy) inside = !inside;
    if (Math.abs(u) > 15) continue;
    const t = Math.max(0, Math.min(1, (u * e.dx + v * e.dy) / (e.length * e.length)));
    d2 = Math.min(d2, (u - t * e.dx) ** 2 + (v - t * e.dy) ** 2);
  }
  return (inside ? 1 : -1) * Math.sqrt(d2);
}

export function bankPoint(s, d) {
  const { edges } = lagoonGeometry(), t = s * edges.length, e = edges[Math.floor(t)];
  return [centre[0] + e.x + e.dx * (t % 1) + d * e.dy / e.length,
    centre[1] + e.y + e.dy * (t % 1) - d * e.dx / e.length];
}
