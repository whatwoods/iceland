// 认得出镇子的街面：两条彩虹路。占地之外的东西，没有碰撞。
import { project, convergence } from './projection.js';

const rainbow = [0xc4343a, 0xe0782a, 0xe8c63a, 0x3f9a58, 0x3276b8, 0x74489a];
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

const shopping = (name) => name === 'Skólavörðustígur' || name === 'Laugavegur' || name === 'Bankastræti';
// 3×5 点阵字母，招牌用盒子拼，不占贴图。店名都是编的。
const glyphs = {
  A: '25755', B: '65656', D: '65556', F: '74644', H: '55755', I: '72227', K: '55655', L: '44447', N: '57775',
  O: '75557', P: '75744', R: '65655', S: '74717', U: '55557', V: '55552', Y: '55222', E: '74647', M: '57755',
};
const shops = ['KAFFI HRAFN', 'LOPI', 'BOKIN', 'BAKARI SOL', 'SKIP OG SKEL', 'HEIMA', 'PYLSUR', 'NORDURLOPI'];
const boards = [0x1f2a30, 0x6e2320, 0xe8e4d8, 0x24463a, 0x1d1d1f];
/** 商业街两旁的房子：一部分刷成浅色混凝土楼，石头老屋一栋，临街挂招牌。在 drawBuilding 里调用。 */
export function shopFront(px, py, seed, roads) {
  if (Math.hypot(px - rx, py - ry) > 450) return null;
  const hit = roads.nearest(px, py, 26);
  if (!hit || !shopping(hit.s.edge.attr[1])) return null;
  const stone = Math.hypot(px - jail[0], py - jail[1]) < 16;
  const paint = stone ? { wall: 0x4f4c47, clad: 4, roof: 3 }
    : seed % 5 < 2 ? { wall: [0xdbd8cd, 0xcbc7bb, 0xe4e1d6][seed % 3], clad: 1, roof: seed % 2 ? 2 : 3 } : null;
  return { paint, stone, sign: !stone && seed % 3 !== 0 };
}
const jail = project(64.1459, -21.9312);
/** face：立面中点 (x, y)，外法线 (nx, ny)，立面宽 wide，地面高 z。 */
export function shopDetail(shop, { x, y, nx, ny, wide, z }, seed, add) {
  const tx = -ny, ty = nx, yaw = Math.atan2(ty, tx);
  const put = (along, out, up, w, h, d, color) =>
    add('box', x + tx * along + nx * out, y + ty * along + ny * out, z + up, w, h, d, yaw, color);
  if (shop.stone) {
    // 一块块深浅不一的毛石。
    for (let row = 0; row < 9; row++)
      for (let u = -wide / 2 + (row % 2) * .35; u < wide / 2 - .6; u += .72) {
        const k = (row * 7 + Math.round(u * 3) + seed) & 3;
        put(u + .33, .04, .2 + row * .33, .66, .27, .08, [0x6b665d, 0x57534c, 0x7a7469, 0x46433e][k]);
      }
    return;
  }
  if (!shop.sign) return;
  const name = shops[seed % shops.length];
  const cell = Math.min(.085, (wide - .8) / (name.length * 4));
  if (cell < .045) return;
  const color = boards[seed % boards.length], ink = color === 0xe8e4d8 ? 0x23282b : 0xece9df;
  const long = name.length * 4 * cell;
  put(0, .09, 2.98, long + .3, cell * 5 + .22, .1, color);
  [...name].forEach((letter, i) => {
    const rows = glyphs[letter];
    if (!rows) return;
    // 一行里连着的格子并成一条。
    for (let r = 0; r < 5; r++)
      for (let c = 0; c < 3; c++) {
        if (!(+rows[r] & (4 >> c))) continue;
        let end = c + 1;
        while (end < 3 && +rows[r] & (4 >> end)) end++;
        put(long / 2 - (i * 4 + (c + end) / 2) * cell, .15, 2.98 + (2 - r) * cell, cell * (end - c), cell, .03, ink);
        c = end;
      }
  });
}

export function dressStreets({ x, y, ground, add }) {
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
  for (const s of ground.roads.segments(rx, ry, 260)) {
    if (!shopping(s.edge.attr[1])) continue;
    if (s.edge.attr[1] === 'Skólavörðustígur' && Math.hypot(s.x + s.dx / 2 - rx, s.y + s.dy / 2 - ry) < 85)
      bands(s.x, s.y, s.x + s.dx, s.y + s.dy, 0.04, (s.half * 1.7) / 6);
    // 人行道边的石路桩和黑色路灯，按路线里程排；路口处让开。
    const ux = s.dx / s.len, uy = s.dy / s.len, yaw = -Math.atan2(ux, uy);
    const place = (gap, off, visit) => {
      for (let along = (gap - (s.along % gap)) % gap; along < s.len; along += gap) {
        const px = s.x + ux * along - uy * off, py = s.y + uy * along + ux * off;
        const near = ground.roads.nearest(px, py, 6);
        if (near && near.s.edge !== s.edge && near.d < near.s.half + .8) continue;
        visit(px, py, ground.contact(px, py).h);
      }
    };
    for (const side of [-1, 1])
      place(3.2, side * (s.half + .28), (px, py, h) => add('box', px, py, h + .38, .2, .78, .2, yaw, 0x6d6a63));
    place(22, s.half + .5, (px, py, h) => {
      add('box', px, py, h + 2.1, .11, 4.2, .11, yaw, 0x25292b);
      add('box', px, py, h + 4.3, .46, .22, .46, yaw, 0x25292b);
      add('box', px, py, h + 4.15, .3, .12, .3, yaw, 0xf1e3b4);
    });
  }
}
