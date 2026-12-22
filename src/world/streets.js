// 认得出镇子的街面：彩虹路和停满车的商业街。占地之外的东西，没有碰撞。
import { project, convergence } from './projection.js';

const rainbow = [0xc4343a, 0xe0782a, 0xe8c63a, 0x3f9a58, 0x3276b8, 0x74489a];
const parkedPaint = [0xd8dcda, 0x2b3033, 0x8d9499, 0xa62f28, 0xd8dcda, 0x2f4f7d, 0x565b5e, 0xc2c6c4];
// 路边车的批次名按车号分；没有分车号的版本只有 parked 一批。
const parkedCars = ['yaris', 'camry', 'ev', 'cruiser', 'D', 'camper'];
const [rx, ry] = project(64.14405, -21.92985);
// 蓝教堂门前的步道朝东南直出去（教堂朝向 125°）。
const [cx, cy] = project(65.2613, -14.0106);
const bearing = ((125 - convergence(-14.0106)) * Math.PI) / 180;
const ex = Math.sin(bearing), ey = Math.cos(bearing);
const walk = { from: [cx + ex * 9, cy + ey * 9], to: [cx + ex * 84, cy + ey * 84] };

export function onWalk(x, y) {
  const along = (x - cx) * ex + (y - cy) * ey, across = (y - cy) * ex - (x - cx) * ey;
  return along > -12 && along < 95 && Math.abs(across) < 15;
}
/** 步道本身（含灰边），草丛要让开。 */
export function onPath(x, y) {
  const along = (x - cx) * ex + (y - cy) * ey, across = (y - cy) * ex - (x - cx) * ey;
  return along > 6 && along < 86 && Math.abs(across) < 4;
}
/** 蓝教堂步道两旁的老木屋：资料里没有这几栋的轮廓。[x, y, 长, 进深, 朝向, 外观] */
export const walkHouses = [
  [30, -1, 9, 0xd8c06a, 0, 2], [31, 1, 8, 0xdcdad1, 2, 2], [44, -1, 8, 0x8c332b, 3, 0], [46, 1, 10, 0x4f7f9a, 2, 0],
  [59, -1, 10, 0xdcdad1, 0, 0], [60, 1, 8, 0x6f8a63, 0, 2], [73, -1, 8, 0x39414a, 0, 0], [75, 1, 9, 0xc9a04a, 3, 2],
].map(([along, side, length, wall, roof, clad]) => [
  cx + ex * along - ey * side * 9.5, cy + ey * along + ex * side * 9.5, length, 6.5, Math.atan2(ey, ex), { wall, roof, clad },
]);

export function dressStreets({ x, y, tier, ground, add }, batches) {
  function strip(px, py, qx, qy, offset, width, lift, color) {
    const long = Math.hypot(qx - px, qy - py);
    // 长条按地形分段铺。
    if (long > 3.01) {
      const mx = (px + qx) / 2, my = (py + qy) / 2;
      strip(px, py, mx, my, offset, width, lift, color);
      strip(mx, my, qx, qy, offset, width, lift, color);
      return;
    }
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
  if (Math.hypot(x - cx, y - cy) < 900) {
    strip(...walk.from, ...walk.to, 0, 6.4, 0.13, 0x8d8a82);
    bands(...walk.from, ...walk.to, 0.17, 0.72);
  }
  if (Math.hypot(x - rx, y - ry) > 700) return;
  const cars = [];
  for (const s of ground.roads.segments(rx, ry, 330)) {
    if (s.edge.attr[1] !== 'Skólavörðustígur' && s.edge.attr[1] !== 'Laugavegur') continue;
    const main = s.edge.attr[1] === 'Skólavörðustígur';
    const mx = s.x + s.dx / 2, my = s.y + s.dy / 2;
    if (main && Math.hypot(mx - rx, my - ry) < 85) bands(s.x, s.y, s.x + s.dx, s.y + s.dy, 0.04, (s.half * 1.7) / 6);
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
        cars.push({ px, py, heading: yaw + (side > 0 ? 0 : Math.PI), seed: k + n, far: Math.hypot(px - x, py - y) });
      }
    }
  }
  // 车模小样每辆约 4.6 千面，只给眼前几辆用，远处的用两个盒子。
  cars.sort((a, b) => a.far - b.far);
  const models = batches['parked-yaris'] ? [0, 6, 10][tier] : 0;
  cars.forEach(({ px, py, heading, seed }, i) => {
    const h = ground.contact(px, py).h, paint = parkedPaint[seed % 8];
    if (i < models) add('parked-' + parkedCars[seed % 5], px, py, h - 0.02, 1, 1, 1, heading, paint);
    else {
      add('box', px, py, h + 0.62, 1.8, 0.62, 4.2, heading, paint);
      add('box', px, py, h + 1.2, 1.62, 0.56, 2.1, heading, 0x262b2e);
      add('box', px, py, h + 0.24, 1.7, 0.34, 3.2, heading, 0x17181a);
    }
  });
}
