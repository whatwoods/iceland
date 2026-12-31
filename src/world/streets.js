// 认得出镇子的街面：蓝教堂外的步行道和雷克雅未克的彩虹路。
import { rainbowPaving } from './plaza-contact.js';
import { project, convergence } from './projection.js';
import { arcFrame, roadArcs } from './road-arc.js';
import { junctionClearance } from './road-junction.js';
import yards from '../generated/landuse.js';

// 车行路网没有收录的院口，在地面着色使用的三米格内找步道或车库硬地。
export function yardAccess(cells, x, y, nx, ny) {
  if (!cells) return 0;
  const step = yards.step;
  let offset = 0;
  for (const [west, south, width, height] of yards.areas) {
    const u = (x - west) / step, v = (y - south) / step;
    if (u >= 0 && v >= 0 && u < width && v < height) {
      for (let out = step; out <= 15; out += step / 2) {
        const i = Math.round(u + out * nx / step), j = Math.round(v + out * ny / step);
        if (i < 0 || i >= width || j < 0 || j >= height) break;
        const packed = cells[offset + ((j * width + i) >> 2)];
        if ((packed >> (2 * (i & 3))) & 2) return out;
      }
      break;
    }
    offset += width * height / 4;
  }
  return 0;
}

const rainbow = [0xc4343a, 0xe0782a, 0xe8c63a, 0x3f9a58, 0x3276b8, 0x74489a];
const [rx, ry] = project(64.14405, -21.92985);
// 蓝教堂门前的步道朝东南直出去（教堂朝向 125°）。
const [cx, cy] = project(65.2613, -14.0106);
const bearing = ((125 - convergence(-14.0106)) * Math.PI) / 180;
const ex = Math.sin(bearing), ey = Math.cos(bearing);

// 蓝教堂门前的油漆和灰边共用同一张铺地，接缝处每个顶点都重合。
// 前 31 米穿过草丘，越过草地边界后逐渐降至街面，两侧收进原地面。
export function rainbowWalk(m, grade) {
  function vertex(x, z) {
    const slope = Math.min(1, Math.max(0, (z - 39) / 8));
    const shoulder = Math.max(0, (Math.abs(x) - 2.16) / 1.68);
    const lift = .31 - slope * .26 - Math.max(0, z - 80) * .02;
    return [x, grade(x, z) + lift * (1 - shoulder) - shoulder * .09, z];
  }
  const edges = [-3.84, -3.16, -2.16, -1.44, -.72, 0, .72, 1.44, 2.16, 3.16, 3.84];
  // 景点网格直接读线性色，不能把街面实例的 sRGB 色值原样送进去。
  const tones = [0x38362f, 0x56534e, 0x89191b, 0xb13a10, 0xb08d10, 0x135025, 0x123977, 0x362052, 0x56534e, 0x38362f];
  for (let i = 0; i < tones.length; i++) {
    const x = u => edges[i + u];
    m.grid(1, 38, (u, v) => vertex(x(u), 8.36 + v * 76), tones[i], rainbowPaving);
    m.grid(1, 1, (u, v) => {
      const [a, h, z] = vertex(x(u), 8.36);
      return [a, h - v * .55, z];
    }, 0x77756f);
  }
}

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
// 虚构店名和门楣配色。把 8 块店牌画在路牌图集最后两行，换格时不再争用前 14 个名额。
const shops = ['KAFFI HRAFN', 'LOPI', 'BÓKIN', 'BAKARÍ SÓL', 'SKIP OG SKEL', 'HEIMA', 'PYLSUR', 'NORÐURLOPI'];
const boards = ['#1f3840', '#732724', '#e8e4d8', '#24463a', '#233858', '#3e2c26', '#962f23', '#2f5149'];
export const streetSlots = 64 - shops.length;
export function shopAtlas(ctx) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  shops.forEach((name, i) => {
    const n = i + streetSlots, x = (n % 4) * 256, y = Math.floor(n / 4) * 64;
    ctx.fillStyle = boards[i];
    ctx.fillRect(x, y, 256, 64);
    ctx.strokeStyle = ctx.fillStyle = i === 2 ? '#23282b' : '#f1ecdd';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x + 5, y + 5, 246, 54);
    ctx.font = i % 3 ? 'bold 33px Arial' : 'bold 35px Georgia, serif';
    ctx.fillText(name, x + 128, y + 34, 226);
  });
  ctx.restore();
}
/** 商业街两旁的房子：一部分刷成浅色混凝土楼，石头老屋一栋，临街挂招牌。在 drawBuilding 里调用。 */
export function shopFront(px, py, seed, roads) {
  if (Math.hypot(px - rx, py - ry) > 450) return null;
  const hit = roads.nearest(px, py, 26);
  if (!hit || !shopping(hit.s.edge.attr[1])) return null;
  const stone = Math.hypot(px - jail[0], py - jail[1]) < 16;
  const paint = stone ? { wall: 0x4f4c47, clad: 4, roof: 3 }
    : seed % 5 < 2 ? { wall: [0xdbd8cd, 0xcbc7bb, 0xe4e1d6][seed % 3], clad: 1, roof: seed % 2 ? 2 : 3 } : null;
  return { paint, stone, sign: !stone && seed % 5 < 2 };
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
  const index = seed % shops.length;
  const width = Math.min(wide - .5, .7 + shops[index].length * .34);
  if (width < 1.8) return;
  put(0, .08, 2.98, width + .09, .76, .13, 0x474640);
  add('board', x + nx * .16, y + ny * .16, z + 2.98, width, .68, 1, Math.atan2(nx, -ny), streetSlots + index);
}

// 彩虹街总在同一条街上。只缓存贴在路面、人行道上的部分，地形升级后重采样。
const furnishings = new WeakMap();
export function* dressStreets({ x, y, ground, add, street }) {
  let parts, fixed;
  function draw({ args, solid }) {
    if (add(...args) && solid) street.push(solid);
  }
  function placePart(solid, ...args) {
    const part = { args, solid };
    parts.push(part);
    draw(part);
  }
  function height(x, y) {
    const q = ground.contact(x, y);
    if (!q.hit && !q.sidewalk) fixed = false;
    return q.h;
  }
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
    const a = height(ax, ay), b = height(bx, by);
    placePart(null, 'box', (ax + bx) / 2, (ay + by) / 2, (a + b) / 2 + lift, width, 0.05, Math.hypot(len, b - a) + 0.04,
      -Math.atan2(dx, dy), color, Math.atan2(b - a, len));
  }
  function bands(px, py, qx, qy, lift, width) {
    const len = Math.hypot(qx - px, qy - py), n = Math.max(1, Math.ceil(len / 3));
    for (let i = 0; i < n; i++)
      rainbow.forEach((color, j) =>
        strip(px + ((qx - px) * i) / n, py + ((qy - py) * i) / n, px + ((qx - px) * (i + 1)) / n, py + ((qy - py) * (i + 1)) / n,
          (j - 2.5) * width, width, lift, color));
  }
  if (Math.hypot(x - rx, y - ry) > 700) return;
  let cache = furnishings.get(ground);
  if (!cache || cache.version !== ground.geo.version) {
    cache = { version: ground.geo.version, sections: new Map() };
    furnishings.set(ground, cache);
  }
  for (const s of ground.roads.segments(rx, ry, 260)) {
    if (!shopping(s.edge.attr[1])) continue;
    yield;
    const known = cache.sections.get(s);
    if (known) {
      for (const part of known) draw(part);
      continue;
    }
    parts = [];
    fixed = true;
    if (s.edge.attr[1] === 'Skólavörðustígur' && Math.hypot(s.x + s.dx / 2 - rx, s.y + s.dy / 2 - ry) < 85)
      bands(s.x, s.y, s.x + s.dx, s.y + s.dy, 0.04, (s.half * 1.7) / 6);
    // 人行道边的石路桩和黑色路灯，按路线里程排；路口处让开。
    const arcs = roadArcs(ground.roads, s), p = {};
    const place = (gap, off, visit) => {
      for (let along = (gap - (s.along % gap)) % gap; along < s.len; along += gap) {
        arcFrame(s, along / s.len, arcs, p);
        const px = p.x + p.nx * off, py = p.y + p.ny * off;
        const near = ground.roadHit(px, py, 12, {});
        if (near && near.d < near.s.half + (near.s.edge !== s.edge ? .8 : .15)) continue;
        if (junctionClearance(ground.roads, s, px, py) < .12) continue;
        visit(px, py, height(px, py), -Math.atan2(p.ny, -p.nx));
      }
    };
    function pole(x, y, z, w, h, yaw, color, material) {
      placePart({ x, y, r: w / 2, bottom: z - h / 2, top: z + h / 2, material }, 'box', x, y, z, w, h, w, yaw, color);
    }
    for (const side of [-1, 1])
      place(3.2, side * (s.half + .28), (px, py, h, yaw) => pole(px, py, h + .38, .2, .78, yaw, 0x6d6a63, 'concrete'));
    place(22, s.half + .5, (px, py, h, yaw) => {
      pole(px, py, h + 2.1, .11, 4.2, yaw, 0x25292b, 'rail');
      placePart(null, 'box', px, py, h + 4.3, .46, .22, .46, yaw, 0x25292b);
      placePart(null, 'box', px, py, h + 4.15, .3, .12, .3, yaw, 0xf1e3b4);
    });
    if (fixed) cache.sections.set(s, parts);
  }
}
