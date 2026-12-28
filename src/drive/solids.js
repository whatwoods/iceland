import { createObstacles } from '../core/collide.js';
import { OX, OY } from './terrain.js';
// 车走出 32 m 或数据换了就重建一小份。cx,cy：建的时候的车位。
export function buildSolids(ground, objects, x, y, R = 90) {
  const o = createObstacles({ friction: .2, restitution: .3, maxBounce: 8 });
  let n = 0; o.decks = []; o.over = []; const tubes = [];
  const wall = (ax, ay, bx, by, y0, y1, material) => { o.wall(ax - OX, OY - ay, bx - OX, OY - by, { material, y0, y1 }); n++; };
  function box(cx, cy, p, q, c, s, y0, y1, material) {
    const at = (u, v) => [cx + u * c - v * s, cy + u * s + v * c];
    const k = [at(-p, -q), at(p, -q), at(p, q), at(-p, q)];
    for (let i = 0; i < 4; i++) wall(...k[i], ...k[(i + 1) & 3], y0, y1, material);
  }
  for (const [cx, cy, w, d, angle] of objects.nearBuildings(x, y)) {
    if (Math.abs(cx - x) > R + w || Math.abs(cy - y) > R + d) continue;
    const z = ground.geo.base(cx, cy);
    box(cx, cy, w * .46, d * .46, Math.cos(angle), Math.sin(angle), z - 6, z + 14, 'concrete');
  }
  // 模型没到或没画出来的车不在这里。跳过车顶不会碰到一堵看不见的高墙。
  o.parked = ground.parked;
  if (o.parked) for (const v of o.parked) {
    if (Math.abs(v.x - x) > R + v.radius || Math.abs(v.y - y) > R + v.radius) continue;
    box(v.x, v.y, v.length * .49, v.width * .46, v.ux, v.uy, v.z - .25, v.z + v.height, 'rail');
  }
  // 露出不到三十五厘米的石头轮子碾得过去，不挡车。
  for (const [rx, ry, r, high] of objects.rocks?.(x, y, 48) || []) {
    if (high < .35) continue;
    const z = ground.geo.base(rx, ry);
    o.post(rx - OX, OY - ry, r * .82, { material: 'concrete', y0: z - 1, y1: z + high }); n++;
  }
  const segs = [...ground.roads.segments(x, y, R)];
  for (const s of segs) {
    if (s.edge.attr[4]) o.decks.push(s); else if (!s.edge.attr[5]) o.over.push(s);
    const tunnel = s.edge.attr[5], count = Math.ceil(s.len / 12);
    for (const sign of [-1, 1]) {
      const off = (s.half + (tunnel ? .6 : .85)) * sign;
      for (let i = 0; i < count; i++) {
        const t = (i + .5) / count, mx = s.x + s.dx * t, my = s.y + s.dy * t;
        if (Math.abs(mx - x) > R || Math.abs(my - y) > R) continue;
        if (tunnel) { tubes.push([s, i / count, (i + 1) / count, off]); continue; }
        const span = objects.railSpan(ground, s, t, sign);
        if (span) for (const beam of span.parts || [span])
          wall(beam.ax, beam.ay, beam.bx, beam.by, span.bottom, span.top, 'rail');
      }
    }
  }
  // 隧道壁：上面有路横过时墙顶压到那条路面以下，否则会拦住上面的车
  for (const [s, t0, t1, off] of tubes) {
    const t = (t0 + t1) / 2, h = ground.roadHeight(s, t), mx = s.x + s.dx * t, my = s.y + s.dy * t; let roof = h + 4.6;
    for (const q of [...o.decks, ...o.over]) {
      const u = Math.max(0, Math.min(1, ((mx - q.x) * q.dx + (my - q.y) * q.dy) / (q.len * q.len)));
      if (Math.hypot(q.x + q.dx * u - mx, q.y + q.dy * u - my) < 16) { const z = ground.roadHeight(q, u); roof = z > h + 1 ? Math.min(roof, z - .5) : -1e9; if (roof < h) break; }
    }
    if (roof < h) continue;
    const nx = -s.dy / s.len * off, ny = s.dx / s.len * off;
    wall(s.x + s.dx * t0 + nx, s.y + s.dy * t0 + ny, s.x + s.dx * t1 + nx, s.y + s.dy * t1 + ny, h - 1, roof, 'concrete');
  }
  o.count = n; o.cx = x; o.cy = y; o.version = ground.geo.version;
  return o;
}
