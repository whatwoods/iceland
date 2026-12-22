// 认得出镇子的街面：彩虹路和停满车的商业街。占地之外的东西，没有碰撞。
import { project, convergence } from './projection.js';

const rainbow = [0xc4343a, 0xe0782a, 0xe8c63a, 0x3f9a58, 0x3276b8, 0x74489a];
const parkedPaint = [0xd8dcda, 0x2b3033, 0x8d9499, 0xa62f28, 0xd8dcda, 0x2f4f7d, 0x565b5e, 0xc2c6c4];
const [rx, ry] = project(64.14405, -21.92985);
// 蓝教堂门前的步道朝东南直出去（教堂朝向 125°）。
const [cx, cy] = project(65.2613, -14.0106);
const bearing = ((125 - convergence(-14.0106)) * Math.PI) / 180;
const ex = Math.sin(bearing), ey = Math.cos(bearing);
const walk = { from: [cx + ex * 9, cy + ey * 9], to: [cx + ex * 84, cy + ey * 84] };

export function dressStreets({ x, y, tier, ground, add }) {
  function strip(px, py, qx, qy, offset, width, lift, color) {
    const dx = qx - px, dy = qy - py, len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;
    const ax = px + nx * offset, ay = py + ny * offset, bx = qx + nx * offset, by = qy + ny * offset;
    const a = ground.contact(ax, ay).h, b = ground.contact(bx, by).h;
    add('box', (ax + bx) / 2, (ay + by) / 2, (a + b) / 2 + lift, width, 0.05, Math.hypot(len, b - a) + 0.04,
      -Math.atan2(dx, dy), color, Math.atan2(b - a, len));
  }
  function bands(px, py, qx, qy, lift, width) {
    const len = Math.hypot(qx - px, qy - py), n = Math.max(1, Math.ceil(len / 3));
    for (let i = 0; i < n; i++)
      rainbow.forEach((color, j) =>
        strip(px + ((qx - px) * i) / n, py + ((qy - py) * i) / n, px + ((qx - px) * (i + 1)) / n, py + ((qy - py) * (i + 1)) / n,
          (j - 2.5) * width, width, lift, color));
  }
  if (Math.hypot(x - cx, y - cy) < 900) bands(...walk.from, ...walk.to, 0.02, 0.72);
  if (Math.hypot(x - rx, y - ry) > 700) return;
  for (const s of ground.roads.segments(rx, ry, 330)) {
    if (s.edge.attr[1] !== 'Skólavörðustígur' && s.edge.attr[1] !== 'Laugavegur') continue;
    const main = s.edge.attr[1] === 'Skólavörðustígur';
    const mx = s.x + s.dx / 2, my = s.y + s.dy / 2;
    if (main && Math.hypot(mx - rx, my - ry) < 85) bands(s.x, s.y, s.x + s.dx, s.y + s.dy, 0.012, (s.half * 1.7) / 6);
    // 两侧车位按路线里程排，隔一段空一个。
    const ux = s.dx / s.len, uy = s.dy / s.len, yaw = -Math.atan2(ux, uy);
    for (let along = (6.4 - (s.along % 6.4)) % 6.4; along < s.len; along += 6.4) {
      const k = Math.round((s.along + along) / 6.4);
      for (const side of [-1, 1]) {
        const n = (k * 7 + side * 3 + s.edge.id) % 11;
        if (n < 3 || (tier === 0 && n % 2)) continue;
        const off = side * (s.half + 0.55);
        const px = s.x + ux * along - uy * off, py = s.y + uy * along + ux * off;
        const near = ground.roads.nearest(px, py, 6);
        if (near && near.s.edge !== s.edge && near.d < near.s.half + 1.4) continue;
        add('parked', px, py, ground.contact(px, py).h - 0.02, 1, 1, 1, yaw + (side > 0 ? 0 : Math.PI), parkedPaint[(k + n) % 8]);
      }
    }
  }
}
