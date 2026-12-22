import { createObstacles } from '../core/collide.js';
import { OX, OY } from './terrain.js';
// 车走出 32 m 或数据换了就重建一小份。cx,cy：建的时候的车位。
export function buildSolids(ground, objects, join, x, y, R = 90) {
  const o = createObstacles({ friction: .2, restitution: .3, maxBounce: 8 });
  let n = 0; o.decks = []; o.over = []; const tubes = [];
  const wall = (ax, ay, bx, by, y0, y1, material) => { o.wall(ax - OX, OY - ay, bx - OX, OY - by, { material, y0, y1 }); n++; };
  for (const [cx, cy, w, d, angle] of objects.nearBuildings(x, y)) {
    if (Math.abs(cx - x) > R + w || Math.abs(cy - y) > R + d) continue;
    const c = Math.cos(angle), s = Math.sin(angle), p = w * .46, q = d * .46, z = ground.geo.base(cx, cy);
    const at = (u, v) => [cx + u * c - v * s, cy + u * s + v * c];
    const k = [at(-p, -q), at(p, -q), at(p, q), at(-p, q)];
    for (let i = 0; i < 4; i++) wall(...k[i], ...k[(i + 1) & 3], z - 6, z + 14, 'concrete');
  }
  // 露出不到三十五厘米的石头轮子碾得过去，不挡车。
  for (const [rx, ry, r, high] of objects.rocks?.(x, y, 48) || []) {
    if (high < .35) continue;
    const z = ground.geo.base(rx, ry);
    o.post(rx - OX, OY - ry, r * .82, { material: 'concrete', y0: z - 1, y1: z + high }); n++;
  }
  const segs = [...ground.roads.segments(x, y, R)];
  // 匝道和短桥的护栏常伸进旁边那条路的车道：落在别的路面里的整段不建
  const inRoad = (self, px, py, h) => segs.some((q) => {
    if (q.edge === self.edge || q.edge.attr[5]) return false;
    const u = ((px - q.x) * q.dx + (py - q.y) * q.dy) / (q.len * q.len);
    return u > 0 && u < 1 && Math.abs((px - q.x) * q.dy - (py - q.y) * q.dx) / q.len < q.half + .2 && Math.abs(ground.roadHeight(q, u) - h) < 1.6;
  });
  for (const s of segs) {
    if (s.edge.attr[4]) o.decks.push(s); else if (!s.edge.attr[5]) o.over.push(s);
    const e = s.edge, tunnel = e.attr[5], left = [-s.dy / s.len, s.dx / s.len], count = Math.ceil(s.len / 12);
    for (const sign of [-1, 1]) {
      const off = (s.half + (tunnel ? .6 : .85)) * sign;
      for (let i = 0; i < count; i++) {
        const t = (i + .5) / count, mx = s.x + s.dx * t, my = s.y + s.dy * t;
        if (Math.abs(mx - x) > R || Math.abs(my - y) > R) continue;
        if (tunnel) { tubes.push([s, i / count, (i + 1) / count, off]); continue; }
        if (!objects.rail(ground, s, t, sign)) continue;
        const t0 = i / count, t1 = (i + 1) / count;
        const a = i === 0 ? join(ground.roads, s, false, left) : left, b = i + 1 === count ? join(ground.roads, s, true, left) : left;
        const h = ground.roadHeight(s, t), X = (k, n) => s.x + s.dx * k + n[0] * off, Y = (k, n) => s.y + s.dy * k + n[1] * off;
        if (inRoad(s, X(t0, a), Y(t0, a), h) || inRoad(s, X(t, left), Y(t, left), h) || inRoad(s, X(t1, b), Y(t1, b), h)) continue;
        let y0 = h + (e.attr[4] ? .5 : -.4);
        // 桥下净空常只有 2.3 m：桥护栏墙的下沿抬过下面那条路上的高车
        if (e.attr[4]) for (const q of segs) { if (q.edge === e) continue; const u = Math.max(0, Math.min(1, ((mx - q.x) * q.dx + (my - q.y) * q.dy) / (q.len * q.len))); if (Math.hypot(q.x + q.dx * u - mx, q.y + q.dy * u - my) < q.half + 8) { const z = ground.roadHeight(q, u); if (h - z > 1.2) y0 = Math.max(y0, z + 2.75); } }
        if (y0 >= h + .95) continue;
        wall(s.x + s.dx * t0 + a[0] * off, s.y + s.dy * t0 + a[1] * off, s.x + s.dx * t1 + b[0] * off, s.y + s.dy * t1 + b[1] * off, y0, h + .95, 'rail');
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
