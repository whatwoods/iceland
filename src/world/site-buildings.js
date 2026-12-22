import { ShapeUtils, Vector2 } from 'three';
import { harpaWall, harpaPlaza } from './harpa-quay.js';
import { finish as f } from './site-mesh.js';

const white = 0xe9e6d8,
  slate = 0x444a49,
  window = 0x3b545c,
  red = 0x983120;
function opening(m, x, y, z, w, h) {
  m.box(x, y, z, w + 0.16, h + 0.18, 0.17, white);
  m.box(x, y + 0.09, z + 0.105, w, h, 0.08, window, f.glass);
  m.box(x, y + 0.09, z + 0.17, 0.11, h, 0.07, white);
  m.box(x, y + h * 0.62, z + 0.17, w, 0.09, 0.07, white);
}
export function* architecture(m, s, detail, grade) {
  const id = s.id;
  if (s.type === 'church') {
    yield* church(m, id, detail);
    if (id === 'akureyrarkirkja') yield* stairway(m, grade);
    return;
  }
  if (id === 'reykjanesviti') {
    m.rings(
      0,
      -0.6,
      0,
      [
        [0, 4.8, 4.8],
        [1.9, 4.8, 4.8],
        [2.1, 3.9, 3.9],
        [19, 3.05, 3.05],
        [20, 3.9, 3.9],
        [21, 3.9, 3.9],
      ],
      24,
      white,
    );
    m.rings(
      0,
      20.4,
      0,
      [
        [0, 2.75, 2.75],
        [3.6, 2.75, 2.75],
      ],
      16,
      0x749395,
      f.glass,
    );
    m.rings(
      0,
      24,
      0,
      [
        [0, 3.25, 3.25],
        [1.6, 1.1, 1.1],
        [2.5, 0, 0],
      ],
      16,
      red,
    );
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      m.box(2.72 * Math.cos(a), 20.4, 2.72 * Math.sin(a), 0.18, 3.6, 0.18, slate);
      m.box(3.73 * Math.cos(a), 20.38, 3.73 * Math.sin(a), 0.10, 1.09, 0.10, slate);
    }
    for (const y of [20.86, 21.4]) m.rings(0, y, 0, [[0, 3.78, 3.78], [.09, 3.78, 3.78]], 24, slate);
    m.box(0, .3, 4.06, 1.5, 2.8, 1.34, white);
    m.box(0, .36, 4.76, 1.12, 2.46, .12, 0x474944);
    for (const y of [6.2, 11.5, 16.7]) {
      const z = 3.91 - (y - 1.5) * .048;
      m.box(0, y, z, .81, 1.36, .20, slate);
    }
    return;
  }
  if (id === 'glaumbaer') {
    yield* glaumbaer(m, grade);
    return;
  }
  if (id === 'stykkisholmskirkja') {
    yield* stykkisholm(m, grade);
    return;
  }
  if (id === 'stykkisholmur-harbour' || id === 'reykjavik-harbour') {
    yield* fleet(m);
    return;
  }
  if (id === 'husavikurkirkja') {
    yield* husavik(m, grade);
    return;
  }
  if (id === 'harpa') {
    yield* concertHall(m);
    return;
  }
  if (id === 'keflavik-airport') {
    yield* terminal(m, detail, grade);
    return;
  }
  for (let i = -2; i <= 2; i++) {
    const x = i * 20,
      z = Math.sin(i * 2.8) * 4,
      scale = 0.7 + (i % 2 === 0 ? 0.36 : 0);
    const timber = id === 'husavik-harbour' && Math.abs(i) < 2;
    m.box(x, 1, -14 + z, 14, 4.8, 11, timber ? 0x7c3a20 : i % 2 ? 0xb8afa1 : 0x965440);
    if (timber) for (const side of [-1, 1])
      m.grid(1, 1, (u, v) => [x + side * 7.3 * (1 - u), 5.8 + u * 3 + v * .25, z - 8.15], white);
    m.gable(x, 5.8, -14 + z, 14.6, 3, 11.6, slate);
    for (let j = -1; j <= 1; j++) opening(m, x + j * 3.7, 2.3, z - 8.3, 1.6, 1.7);
    const boat = z + 20,
      length = (9 + (i % 2 === 0 ? 4 : 0)) * scale;
    const beam = 2.45 * scale;
    m.grid(
      14,
      5,
      (u, v) => {
        const angle = v * Math.PI;
        return [
          x + Math.sin(angle) * beam * (1 - Math.abs(u * 2 - 1) ** 2) * (v > 0.5 ? -1 : 1),
          0.3 + Math.sin(angle) * 1.2 + Math.abs(u - 0.5) ** 2 * 1.9,
          boat + (u * 2 - 1) * length,
        ];
      },
      i % 2 ? 0x944e3e : 0x334e55,
    );
    m.rings(
      x,
      0.34,
      boat,
      [
        [0, beam * 0.58, length * 0.84],
        [1.5, beam, length],
        [1.68, beam * 0.94, length * 0.96],
        [1.68, 0.01, 0.01],
      ],
      12,
      i % 2 ? 0xb65337 : 0x375760,
    );
    m.box(x, 1.8, boat - 1, beam * 1.5, 1.6, length * 0.61, white);
    m.box(x, 2.9, boat - 1, beam * 1.53, 0.65, length * 0.62, window, f.glass);
    m.box(x, 3.55, boat - 1, beam * 1.64, 0.18, length * 0.64, white);
    m.box(x, 1.55, boat + length * 0.39, 0.2, 7.3, 0.2, slate);
    m.box(x, 6.7, boat + length * 0.39, 3, 0.12, 0.12, slate);
    for (let j = -1; j <= 1; j++) m.box(x + j * 2.6, 1.1, 7, 0.55, 1.0, 0.6, 0x474c49);
  }
  m.box(0, -1, 5, 115, 2.4, 6, 0x77736b);
  if (id === 'husavik-harbour') schooner(m, 12, 34);
}

// 屋脊横着的山墙屋顶（沿 x），用在十字形的两翼和门廊上。
function gableX(m, x, y, z, w, h, d, roof, wall) {
  for (const side of [-1, 1]) {
    m.grid(1, 1, (u, v) => [x + (v - 0.5) * w, y + h * (1 - u), z + (side * u * d) / 2], roof, f.roof);
    m.grid(1, 1, (u, v) => [x + (side * w) / 2, y + h * (1 - v), z + (u - 0.5) * d * v], wall);
  }
}
// 尖拱窗：暗玻璃、红木窗套、窗棂。(nx, nz) 是墙面外法线。
function lancet(m, x, y, z, nx, nz, w, h, frame) {
  const point = (u, v, out) => [x + nz * u + nx * out, y + v, z - nx * u + nz * out];
  const flat = (u0, u1, v0, v1, out, color, surface) =>
    m.grid(1, 1, (u, v) => point(u0 + (u1 - u0) * u, v0 + (v1 - v0) * v, out), color, surface);
  const arch = (half, base, peak, out, color, surface) =>
    m.grid(1, 1, (u, v) => point((u - 0.5) * 2 * half * (1 - v), base + v * (peak - base), out), color, surface);
  flat(-w / 2 - .14, w / 2 + .14, -.14, h, .05, frame);
  arch(w / 2 + .14, h, h + w * .72, .05, frame);
  flat(-w / 2, w / 2, 0, h, .09, window, f.glass);
  arch(w / 2, h, h + w * .55, .09, window, f.glass);
  flat(-.035, .035, 0, h + w * .4, .12, white);
  for (const at of [.34, .68]) flat(-w / 2, w / 2, h * at, h * at + .06, .12, white);
}
// 胡萨维克的木教堂：白墙红褐色线脚、绿屋顶，十字形平面，正面一座带钟面的高塔。
function* husavik(m, grade) {
  const wall = 0xeeebe0, trimRed = 0x7a2b25, roof = 0x3d6a55, stone = 0x8d8a82;
  const foot = Math.min(grade(0, -12), grade(0, 12), grade(-8, 0), grade(8, 0), 0);
  m.box(0, foot - .3, -2, 10.2, .9 - foot, 21.4, stone);
  m.box(0, foot - .3, -3, 17.2, .9 - foot, 8.2, stone);
  // 中堂与两翼。
  m.box(0, .6, -2, 9.6, 6.6, 20.8, wall);
  m.gable(0, 7.2, -2, 10.7, 4.3, 21.6, roof);
  m.box(0, .6, -3, 16.6, 6.6, 7.6, wall);
  gableX(m, 0, 7.2, -3, 17.4, 3.9, 8.8, roof, wall);
  yield;
  for (const side of [-1, 1]) {
    for (const z of [-10.6, -9.6, 3.2, 4.2, 5.2]) lancet(m, side * 4.8, 1.6, z, side, 0, .68, 1.5, trimRed);
    for (const z of [-4.4, -3, -1.6]) {
      lancet(m, side * 8.3, 1.4, z, side, 0, .85, 1.5, trimRed);
      lancet(m, side * 8.3, 4.6, z, side, 0, .85, z === -3 ? 1.9 : 1.4, trimRed);
    }
    for (const z of [-3.6, -2.4]) lancet(m, side * 8.3, 7.7, z, side, 0, .6, .9, trimRed);
    // 木桁架：腰线和墙上的竖撑。
    m.box(side * 4.86, 3.85, -2, .1, .2, 20.8, trimRed);
    m.box(side * 8.37, 3.85, -3, .1, .2, 7.6, trimRed);
    for (const z of [-7.6, 1.8, 6.9]) m.box(side * 4.85, .6, z, .08, 6.6, .18, trimRed);
    for (const z of [-5.3, -.7]) m.box(side * 8.35, .6, z, .08, 6.6, .18, trimRed);
    // 翼端山墙顶上的十字。
    m.box(side * 8.75, 11.1, -3, .12, 1.3, .12, white);
    m.box(side * 8.75, 11.9, -3, .12, .12, .7, white);
    // 线脚：墙角立柱、腰线、檐下。
    for (const [x, z] of [[4.8, 8.4], [4.8, -12.4], [8.3, .8], [8.3, -6.8]])
      m.box(side * x, .6, z, .28, 6.6, .28, trimRed);
    m.box(side * 4.86, 4.95, -2, .1, .16, 20.8, trimRed);
    m.box(side * 4.86, 7.05, -2, .14, .24, 20.8, trimRed);
    m.box(side * 8.36, 7.05, -3, .14, .24, 7.6, trimRed);
    // 两翼山墙上的交叉木架。
    for (const dir of [-1, 1])
      m.grid(1, 1, (u, v) => [side * 8.78, 7.45 + u * 3.3 + v * .17, -3 + dir * (3.7 - u * 3.7)], trimRed);
    m.box(side * 8.78, 7.3, -3, .08, .2, 7.9, trimRed);
    yield;
  }
  // 塔：三段收分，钟面、百叶窗、尖顶。
  const z = 9.6;
  m.box(0, foot - .3, z, 5.3, .9 - foot, 5.3, stone);
  m.box(0, .6, z, 4.8, 12.4, 4.8, wall);
  m.box(0, 13, z, 5.5, .3, 5.5, trimRed);
  m.box(0, 13.3, z, 4.0, 4.3, 4.0, wall);
  m.box(0, 17.6, z, 4.6, .28, 4.6, trimRed);
  for (const [nx, nz] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
    lancet(m, nx * 2.02, 14.1, z + nz * 2.02, nx, nz, .72, 1.7, trimRed);
    gableX(m, nx * 1.4, 17.88, z + nz * 1.4, nx ? 1.5 : 2.5, 1.5, nx ? 2.5 : 1.5, roof, wall);
    if (nz >= 0) {
      const at = (r, a, out) => [nx * (2.42 + out) + nz * Math.cos(a) * r, 11.3 + Math.sin(a) * r, z + nz * (2.42 + out) - nx * Math.cos(a) * r];
      m.grid(20, 1, (u, v) => at(v * .86, u * Math.PI * 2, 0), trimRed);
      m.grid(20, 1, (u, v) => at(v * .7, u * Math.PI * 2, .03), 0xf2f0e6);
      m.grid(1, 1, (u, v) => at(v * .56, Math.PI / 2 + (u - .5) * .1, .06), 0x22282a);
      m.grid(1, 1, (u, v) => at(v * .4, .5 + (u - .5) * .16, .06), 0x22282a);
    }
  }
  for (const x of [-2.4, 2.4])
    for (const dz of [-2.4, 2.4]) m.box(x, .6, z + dz, .3, 12.4, .3, trimRed);
  for (const x of [-2, 2])
    for (const dz of [-2, 2]) {
      m.box(x, 13.3, z + dz, .24, 4.3, .24, trimRed);
      m.rings(x * 1.12, 17.9, z + dz * 1.12, [[0, .28, .28], [1.7, 0, 0]], 6, roof);
    }
  m.rings(0, 18.4, z, [[0, 2.5, 2.5], [1.1, 1.55, 1.55], [8.4, 0, 0]], 8, roof, f.roof);
  m.box(0, 26.6, z, .12, 1.6, .12, white);
  m.box(0, 27.5, z, .8, .12, .12, white);
  lancet(m, 0, 6.2, z + 2.42, 0, 1, 1.0, 1.9, trimRed);
  for (const side of [-1, 1]) {
    for (const y of [4.4, 9.2]) m.box(side * 2.44, y, z, .1, .2, 4.9, trimRed);
    for (const dz of [-.55, .55]) lancet(m, side * 2.4, 6.2, z + dz, side, 0, .65, 1.6, trimRed);
  }
  for (const y of [4.4, 9.2]) m.box(0, y, z + 2.44, 4.9, .2, .1, trimRed);
  // 朝港口（西）的塔门。
  m.box(2.46, .6, z, .12, 3.0, 2.0, trimRed);
  m.box(2.54, .6, z, .08, 2.55, 1.45, 0x6a4426);
  // 正门与台阶。
  m.box(0, .6, z + 2.45, 2.2, 3.0, .12, trimRed);
  m.box(0, .6, z + 2.54, 1.6, 2.55, .08, 0x4c3426);
  gableX(m, 0, 3.7, z + 2.9, 2.8, 1.3, 1.1, roof, wall);
  for (let i = 0; i < 4; i++) m.box(0, foot - .3, z + 3 + i * .5, 3.4 - i * .1, .9 - foot - i * .18, .55, stone);
}

// 斯蒂基斯霍尔米的新教堂：门前一片收顶的高墙挂三口钟，后面是向上翘起的白色大屋面。
function* stykkisholm(m, grade) {
  const white_ = 0xecebe4, roof = 0xd5d6d0, dark = 0x2c3336;
  const foot = Math.min(grade(0, -18), grade(0, 18), grade(-11, 0), grade(11, 0), 0);
  // 本堂：两侧墙向后张开，屋面沿纵向翘成弧。
  const half = (t) => 6.4 + 4.6 * Math.sin(t * Math.PI * .72);
  const top = (t) => 7.2 + 8.4 * t * t;
  const zAt = (t) => 9 - t * 26;
  for (const side of [-1, 1]) {
    m.grid(14, 1, (t, v) => [side * half(t), foot + v * (top(t) - foot), zAt(t)], white_);
    m.grid(14, 6, (t, v) => [side * half(t) * (1 - v), top(t) + Math.sin(v * Math.PI / 2) * 2.4, zAt(t)], roof);
    for (let i = 1; i < 6; i++) {
      const t = i / 6.4, x = side * (half(t) + .06), z = zAt(t);
      m.box(x, 1.6, z, .14, top(t) - 3.6, .5, dark, f.glass);
    }
    yield;
  }
  for (const t of [0, 1]) {
    m.grid(12, 1, (u, v) => {
      const x = (u * 2 - 1) * half(t);
      return [x, foot + v * (top(t) + Math.sin((1 - Math.abs(u * 2 - 1)) * Math.PI / 2) * 2.4 - foot), zAt(t)];
    }, white_);
  }
  m.box(0, 0, 9.08, 3.4, 3.2, .1, dark, f.glass);
  // 钟墙。
  const wz = 13.2, width = (y) => 4.6 * (1 - .55 * (y / 24) ** 2);
  for (const side of [-1, 1])
    m.grid(1, 16, (u, v) => {
      const y = foot + v * (24 - foot);
      return [side * (width(y) - u * 1.25), y, wz + .45];
    }, white_);
  for (const side of [-1, 1]) {
    m.grid(1, 16, (u, v) => {
      const y = foot + v * (24 - foot);
      return [side * (width(y) - u * 1.25), y, wz - .45];
    }, white_);
    m.grid(1, 16, (u, v) => {
      const y = foot + v * (24 - foot);
      return [side * width(y), y, wz - .45 + u * .9];
    }, white_);
  }
  for (const y of [9, 13.6, 18.2, 22.6]) m.box(0, y, wz, width(y) * 2, .55, .9, white_);
  m.rings(0, 24, wz, [[0, width(24), .45], [1.1, width(24) * .62, .4], [1.7, 0, 0]], 16, white_);
  for (const y of [11.6, 16.2, 20.7]) {
    m.rings(0, y - .6, wz, [[0, .72, .72], [.4, .5, .5], [1.0, .34, .34], [1.15, 0, 0]], 10, 0x6b5a32, f.metal);
    m.box(0, y + .5, wz, .1, 1.5, .1, dark);
  }
  m.box(0, 25.5, wz, .12, 1.5, .12, white_);
  m.box(0, 26.35, wz, .7, .12, .12, white_);
  for (let i = 0; i < 7; i++) m.box(0, foot - .3, 14.6 + i * .75, 9 - i * .2, .65 - foot - i * .17, .8, 0x9b988f);
}
// 渔港：两道浮桥两侧泊着小渔船，外档靠一条渡轮。海面在 y=0 附近（基准抬了 0.35）。
function* fleet(m) {
  const hulls = [0xe9e8e0, 0xe9e8e0, 0x2b5584, 0xe9e8e0, 0xb3372c, 0xe9e8e0, 0xd9a127];
  const trims = [0xbc3a2c, 0x24507e, 0xe9e8e0, 0xd86a22, 0xe9e8e0, 0x2f6b4f, 0x2d3032];
  const lift = .5;
  function boat(x, z, along, n) {
    const L = 7.6 + (n % 4) * 1.1, B = 2.7 + (n % 3) * .25, hull = hulls[n % 7], trim = trims[(n * 3) % 7];
    const at = (u, v) => (along ? [x + v, z + u] : [x + u, z + v]);
    const beam = (s) => (B / 2) * (s > .55 ? Math.max(0, 1 - ((s - .55) / .45) ** 2) : 1);
    for (const side of [-1, 1]) {
      for (const [y0, y1, color] of [[-.5, .62, hull], [.62, .86, trim]])
        m.grid(8, 1, (s, v) => {
          const [px, pz] = at((s - .5) * L, side * beam(s) * (y0 < 0 && v === 0 ? .72 : 1));
          return [px, y0 + v * (y1 - y0) + s * s * .34 + lift, pz];
        }, color);
    }
    m.grid(8, 1, (s, v) => {
      const [px, pz] = at((s - .5) * L, (v * 2 - 1) * beam(s));
      return [px, .82 + s * s * .34 + lift, pz];
    }, 0xa9aaa2);
    const block = (u, y, w, h, d, color, surface) => {
      const [px, pz] = at(u, 0);
      m.box(px, y + lift, pz, along ? d : w, h, along ? w : d, color, surface);
    };
    block(L * .08, .8, L * .26, 1.45, B * .66, 0xe9e8e0);
    block(L * .09, 1.55, L * .262, .46, B * .67, window, f.glass);
    block(L * .06, 2.25, L * .3, .14, B * .74, trim);
    block(L * .05, 2.35, .09, 2.2 + (n % 3) * .7, .09, 0x8a8e8c);
    block(-L * .36, .9, .7, .55, .9, n % 2 ? 0xd8641f : 0x2f5f9a);
  }
  let n = 0;
  for (const px of [-13, 9]) {
    m.box(px, -.3, -2, 2.2, 1.2, 40, 0x77736a);
    for (let i = 0; i < 6; i++) {
      for (const side of [-1, 1]) {
        n++;
        if (n % 9 === 4) continue;
        boat(px + side * 6, -19 + i * 6.6 + (side > 0 ? 1.4 : 0), false, n);
      }
      yield;
    }
  }
  // 渡轮 Baldur。
  const fx = 34, fz = -4;
  m.box(fx, -.6, fz, 9.5, 3.6, 40, 0xe9e8e0);
  m.box(fx, 3.0, fz, 9.6, .7, 40.1, 0xd86a22);
  m.box(fx, 3.7, fz - 3, 8.4, 2.7, 23, 0xe9e8e0);
  m.box(fx, 4.6, fz - 3, 8.5, .9, 22, window, f.glass);
  m.box(fx, 6.4, fz + 3, 7.2, 2.3, 8, 0xe9e8e0);
  m.box(fx, 7.3, fz + 3, 7.3, .9, 7.4, window, f.glass);
  m.box(fx, 8.7, fz + 3, 7.5, .25, 8.4, 0xd86a22);
  m.box(fx, 8.9, fz + 2, .25, 6.5, .25, 0x8a8e8c);
  m.box(fx, 6.4, fz - 10, 2.6, 2.8, 3, 0x2d3032);
}

// 格伦拜尔草皮屋：一排朝前的白色板山墙，黄边框，之间是人字纹草皮墙，屋顶长草。
function* glaumbaer(m, grade) {
  const white_ = 0xe4e3da, yellow = 0xc99a35, turf = 0x5a4330, turfLine = 0x8a6c48, grass = 0x74863c, dark = 0x1d1b18;
  const units = [[-15.2, 4.6, 4.3], [-9.4, 6.2, 5.6], [-2.4, 4.4, 4.2], [3.6, 6.6, 5.8], [10.6, 4.8, 4.5], [16.2, 3.8, 3.6]];
  let i = 0;
  for (const [x, w, h] of units) {
    const eave = h * .5, depth = 13, foot = Math.min(grade(x, 0), grade(x, -12), grade(x, 4)) - .3;
    // 前山墙：竖向木板。
    m.box(x, foot, -.15, w, eave - foot, .3, white_);
    m.grid(1, 1, (u, v) => [x + (u - .5) * w * (1 - v), eave + v * (h - eave), 0], white_);
    for (let k = -w / 2 + .35; k < w / 2; k += .42)
      m.box(x + k, 0, .02, .035, eave + (h - eave) * (1 - Math.abs(k) / (w / 2)) - .08, .03, 0xbdbcb2);
    for (const side of [-1, 1]) {
      // 封檐板。
      m.grid(1, 1, (u, v) => [x + side * (w / 2 + .16) * (1 - u), eave - .12 + u * (h - eave + .12) + v * .3, .14], yellow);
      // 草皮屋面，从山墙一直盖到后面。
      m.grid(1, 4, (u, v) => [x + side * (w / 2 + .55) * (1 - u), eave - .45 + u * (h - eave + .75) + Math.sin(v * 9 + x) * .12 * u, -v * depth],
        grass, f.grass);
      m.grid(1, 1, (u, v) => [x + side * (w / 2 + .5), foot + v * (eave - .45 - foot), -u * depth], turf);
    }
    // 后端人字纹草皮。
    m.grid(1, 1, (u, v) => [x + (u - .5) * (w + 1) * (1 - v), eave - .4 + v * (h - eave + .5), -depth], turf);
    m.box(x, foot, -depth, w + 1, eave - .4 - foot, .2, turf);
    for (let row = 0; row < 6; row++) {
      const y = .25 + row * .36;
      for (let k = -w / 2; k < w / 2; k += .5)
        m.grid(1, 1, (u, v) => [x + k + u * .42, y + (row % 2 ? u : 1 - u) * .26 + v * .06, -depth - .12], turfLine);
    }
    // 窗与门。
    const window_ = (cx, cy, ww, wh) => {
      m.box(x + cx, cy, .1, ww + .24, wh + .24, .1, yellow);
      m.box(x + cx, cy + .12, .17, ww, wh, .04, window, f.glass);
      m.box(x + cx, cy + .12, .2, .07, wh, .03, white_);
      m.box(x + cx, cy + .12 + wh * .5, .2, ww, .07, .03, white_);
    };
    window_(0, h - 2.0, .55, .7);
    if (w > 6) {
      window_(-1.7, .9, .85, 1.0);
      window_(-.4, .9, .85, 1.0);
    }
    const door = w > 6 ? 1.75 : 0;
    m.box(x + door, 0, .1, 1.24, 2.24, .08, yellow);
    m.box(x + door, 0, .16, .96, 2.08, .04, i % 3 ? dark : 0x3a2a1c);
    // 屋脊两头交叉的博风板。
    if (i === 1 || i === 3)
      for (const side of [-1, 1])
        m.grid(1, 1, (u, v) => [x + side * (u * .55 - .18), h - .1 + u * .75 + v * .18, .18], yellow);
    i++;
    yield;
  }
  // 山墙之间的厚草皮墙。
  for (let k = 0; k + 1 < units.length; k++) {
    const a = units[k][0] + units[k][1] / 2, b = units[k + 1][0] - units[k + 1][1] / 2;
    const x = (a + b) / 2, w = b - a + .9, foot = grade(x, 0) - .3;
    m.grid(1, 1, (u, v) => [x + (u - .5) * w * (1 - .45 * v), foot + v * (2.5 - foot), .06], turf);
    for (let row = 0; row < 6; row++)
      for (const side of [-1, 1])
        m.grid(1, 1, (u, v) => [x + side * u * w * .3, .2 + row * .36 + u * .28 + v * .05, .1], turfLine);
    m.grid(1, 3, (u, v) => [x + (u - .5) * w * .7, 2.45 + Math.sin(u * Math.PI) * .4, .1 - v * 12], grass, f.grass);
    yield;
  }
  // 门前石板路。
  for (let k = -18; k < 19; k += 1.1)
    m.box(k, grade(k, 2.6) - .12, 2.6 + Math.sin(k * 2.3) * .2, 1.0, .18, 1.5 + Math.cos(k * 1.7) * .3, 0x8d877a);
}

function schooner(m, x, z) {
  const wood = 0x8a4a1e, black = 0x1f2224;
  const half = (s) => 3.1 * Math.max(.04, 1 - Math.abs(s * 2 - 1) ** 2.6);
  const sheer = (s) => .9 * (s * 2 - 1) ** 2;
  for (const side of [-1, 1])
    for (const [y0, y1, color, k0] of [[-.4, .9, black, .7], [.9, 1.5, white, 1], [1.5, 2.3, wood, 1]])
      m.grid(14, 1, (s, v) => [x + (s - .5) * 22, y0 + v * (y1 - y0) + sheer(s), z + side * half(s) * (v ? 1 : k0)], color);
  m.grid(14, 1, (s, v) => [x + (s - .5) * 22, 2.0 + sheer(s), z + (v * 2 - 1) * half(s)], 0xa07a50);
  m.box(x + 5, 2.0, z, 4.2, 1.8, 3.0, white);
  for (const [at, h] of [[-4.5, 17], [2, 14.5]]) {
    m.box(x + at, 2, z, .28, h, .28, wood);
    m.box(x + at, 2 + h * .62, z, .14, .14, 6, wood);
  }
  m.rings(x - 4.5, 15.6, z, [[0, .62, .62], [1.2, .7, .7]], 10, 0xb0762c);
  m.grid(1, 1, (u, v) => [x + 11 + u * 4.5, 2.6 + u * 1.5 + v * .16, z], wood);
}

// 阿库雷里教堂门前顺坡下到街上的长台阶：中间有平台，两侧矮墙。
function* stairway(m, grade) {
  const step = 1.05;
  for (let i = 0; i < 52; i++) {
    const z = 15.5 + i * step, landing = i % 13 === 12;
    const top = Math.max(grade(0, z), grade(0, z + step * .5)) + .85;
    const wide = landing ? 9.4 : 6.6;
    m.box(0, top - 1.7, z, wide, 1.7, step + .12, 0xa6a39a);
    m.box(0, top, z - step * .42, wide, .05, .2, 0xc9c6bc);
    for (const side of [-1, 1]) m.box(side * (wide / 2 + .3), top - 1.7, z, .6, 2.35, step + .08, 0x77746c);
    if (i % 13 === 12) yield;
  }
}
const harpaGlass = 50, terminalGlass = 51, recessedGlass = 52;
const trim = 0xd7d8cc, concrete = 0xbdbab0;

// 玻璃留在墙面，窗框和窗洞侧壁向外伸出，侧视也能看到窗深。
function reveal(m, x, y, z, nx, nz, w, h, depth, tint, pointed = false) {
  const arch = pointed ? Math.min(w * .46, h * .23) : 0;
  const head = 1 - arch / h;
  const corners = [[-.5, 0], [.5, 0], [.5, head]];
  if (pointed) corners.push([0, 1]);
  corners.push([-.5, head]);
  const jamb = Math.min(.16, w * .085);
  const point = (u, v, d) => [x + nz * u + nx * d, y + v, z - nx * u + nz * d];
  m.grid(1, 1, (u, v) => point((u - .5) * w, h * head * v, 0), window, recessedGlass);
  if (pointed)
    m.grid(1, 1, (u, v) => point((u - .5) * w * (1 - v), h * head + v * arch, 0), window, recessedGlass);
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i], b = corners[(i + 1) % corners.length];
    const edge = (u, padding, d) => point(
      (a[0] + u * (b[0] - a[0])) * (w + 2 * padding),
      (a[1] + u * (b[1] - a[1])) * (h + 2 * padding) - padding, d,
    );
    m.grid(1, 1, (u, v) => edge(u, 0, depth * v), 0x696d68);
    m.grid(1, 1, (u, v) => edge(u, jamb * v, depth), tint);
  }
  const bar = (lo, hi, bottom, top) =>
    m.grid(1, 1, (u, v) => point(lo + (hi - lo) * u, bottom + (top - bottom) * v, .024), tint);
  bar(-w * .025, w * .025, 0, h - arch * .1);
  bar(-w * .5, w * .5, .58 * h, .58 * h + Math.min(.085, h * .045));
}

function clock(m, nx) {
  const place = (u, v, d) => [nx * (4.75 + d), 52.6 + v, 9 - nx * u];
  for (const [radius, depth, tint] of [[1.86, 0, 0x616564], [1.69, .025, 0xe1dfd3]])
    m.grid(24, 1, (u, v) => place(Math.cos(2 * Math.PI * u) * v * radius, Math.sin(2 * Math.PI * u) * v * radius, depth), tint);
  function hand(angle, inner, outer, width, depth) {
    m.grid(1, 1, (u, v) => {
      const r = inner + (outer - inner) * v, a = angle;
      return place(Math.sin(a) * r + Math.cos(a) * (u - .5) * width, Math.cos(a) * r - Math.sin(a) * (u - .5) * width, depth);
    }, 0x343a39);
  }
  for (let hour = 0; hour < 12; hour++) hand(hour * Math.PI / 6, 1.31, 1.54, .10, .048);
  hand(0, -.16, 1.12, .12, .056);
  hand(Math.PI * .5, -.12, .82, .13, .061);
}

export function churchMaterial(id, kind, normalZ, z) {
  const blue = id === 'seydisfjardarkirkja', vik = id === 'vikurkirkja';
  if ((blue || vik) && (kind === 27 || kind === 30) && Math.abs(normalZ) > .97) {
    const w = blue ? 8.4 : 8.8;
    if (Math.abs(z-w*.81)<.09 || Math.abs(z+w*1.33)<.09) return blue ? 71 : 72;
  }
  return kind === 22 || kind === 27 || (kind >= 29 && kind <= 32) ? kind + 40 : kind;
}

function* church(m, id, fine) {
  if (id === 'hallgrimskirkja') {
    for (const side of [-1, 1]) {
      clock(m, side);
      for (const axis of [0,1]) {
        // 塔冠的四面开口顺着上窄下宽的壁面，檐下的暗部保留深度。
        for (let k=-1;k<=1;k++) m.grid(1,1,(u,v)=>{
          const h=55.65+4.64*v;
          const along=k*1.53+(u-.5)*.79*(1-Math.max(0,(v-.80)*4.95));
          const outward=side*(4.96-(h-55)*.087+.04);
          return [axis ? outward : along, h, 9+(axis ? along : outward)];
        },0x414747);
      }
      for (let i = 0; i < 7; i++) {
        const z = -38.3 + 6.2 * i;
        reveal(m, side * 9.02, 4.4, z, side, 0, 2.45, 11.7, .52, concrete, true);
        m.box(side * 9.15, 0, z + 2.95, 1.16, 18.1, .55, concrete);
      }
      m.box(side * 2.14, .78, 14.61, .42, 6.58, 1.05, concrete);
      yield;
    }
    m.box(0, 7.05, 14.48, 4.94, .41, 1.34, concrete);
    m.box(0, 6.57, 14.45, 4.12, .25, .64, 0x7a7972);
    for (const side of [-1,1])
      for (let i=0;i<3;i++)
        m.grid(1,1,(u,v)=>[side*(2.42-i*.19)*u,8.97-i*.39-u*1.95-v*.24,14.71+i*.066],i===1?0xa5a397:trim);
    return;
  }
  if (id === 'akureyrarkirkja') {
    for (const side of [-1, 1]) {
      const tx = side * 7.4;
      m.box(tx, 16.85, 10, 5.88, .32, 5.89, concrete);
      for (let i = -1; i <= 1; i++) {
        reveal(m, side * 10.23, 12, 10 + i * 1.11, side, 0, .53, 4.0, .18, concrete);
        if (fine) for (let y = 12.65; y < 16; y += .51) m.box(tx + i, y, 12.98, .54, .10, .18, 0x686a62);
      }
      for (let i = 0; i < 5; i++) {
        const z = -17.5 + i * 4.48;
        reveal(m, side * 9.02, 2.65, z, side, 0, 1.36, 5.5, .28, concrete);
      }
      yield;
    }
    m.box(0, 3.41, 10.55, 4.75, .36, 1.46, concrete);
    return;
  }
  const black = id === 'budakirkja', blue = id === 'seydisfjardarkirkja';
  const w = black ? 5.8 : blue ? 8.4 : 8.8, h = black ? 8 : blue ? 13 : 18;
  const boards = black ? 0x333835 : blue ? 0x8aaeb8 : 0xd4d3c9;
  m.box(0, -.28, -w * .26, w * 1.045, .54, w * 2.09, black ? 0x756f63 : 0x99998d);
  for (const side of [-1, 1]) {
    m.box(side * w * .54, w * .64, -w * .26, w * .045, w * .032, w * 2.15, black ? slate : trim);
    for (const end of [-1, 1])
      m.grid(1, 1, (u, v) => [side * u * w * .553, w * (1.17 - .51 * u - .035 * v), w * (-.26 + end * 1.074)], black ? slate : trim);
    for (let i = 0; i < 4; i++)
      reveal(m, side * (w * .505 + .20), w * .22, (i * .43 - .92) * w, side, 0, w * .126, w * .35, w * .015, trim, !black);
    if (blue) {
      reveal(m, side*w*.355, w*.208, w*.777, 0,1, w*.101,w*.315,.12,trim,true);
      m.box(side*w*.49,0,w*.774, w*.032,w*.59,w*.041,trim);
      m.box(side*w*.49,0,-w*1.28, w*.035,w*.59,w*.044,trim);
    }
    m.box(side * w * .183, 0, w * .985, w * .025, h * .615, w * .034, black ? boards : trim);
    if (fine || !black)
      reveal(m, side * (w * .196 + .025), h * .404, w * .79, side, 0, w * .131, h * .153, .1, trim, !black);
    yield;
  }
  if (id === 'vikurkirkja') {
    // 门前的旗杆和冰岛国旗。
    const x = -w * 1.75, z = w * .9;
    m.box(x, -.6, z, .14, 9.6, .14, 0xe4e4de);
    m.box(x + .9, 7.5, z, 1.66, 1.18, .05, 0x22457f);
    for (const side of [-.035, .035]) {
      m.box(x + .9, 7.95, z + side, 1.67, .28, .02, 0xf0efe8);
      m.box(x + .62, 7.5, z + side, .28, 1.19, .02, 0xf0efe8);
      m.box(x + .9, 8.02, z + side * 1.4, 1.68, .14, .02, 0xb22d2a);
      m.box(x + .62, 7.5, z + side * 1.4, .14, 1.2, .02, 0xb22d2a);
    }
  }
  if (blue || id === 'vikurkirkja') {
    m.box(0,h*.945,w*.79,.09,.058*h,.09,slate);
    m.box(0,h*.985,w*.79,.037*h,.064,.068,slate);
    m.box(0,.20,w*1.029,.065,w*.278,.055,0x4b4841);
    m.box(0,w*.327,w*1.020,w*.154,.065,.15,trim);
  }
  m.box(0, h * .598, w * .79, w * .424, h * .021, w * .424, black ? slate : trim);
  m.box(0, .02, w * 1.045, w * .35, .19, w * .24, 0x908d82);
  if (!black) {
    const z = w * 1.05;
    m.gable(0, w * .348, z, w * .36, w * .12, w * .17, blue ? slate : red);
    for (const side of [-1, 1]) {
      m.box(side * w * .152, .2, z, w * .024, w * .34 - .2, w * .105, trim);
      m.grid(1, 1, (u, v) => [side * w * .182 * u, w * (.468 - .12 * u - .018 * v), z + w * .087], trim);
    }
  }
}

function* polygon(m, boundary, height, tint, material, steps) {
  const triangles = ShapeUtils.triangulateShape(boundary.map(([x,z]) => new Vector2(x,z)), []);
  for (const triangle of triangles) {
    const [a,b,c] = triangle.map(i => boundary[i]);
    // 相邻三角形的公共边取相同采样点，起伏的铺面不会露出水色细缝。
    m.grid(steps, steps, (u,v) => {
      const x = a[0] + (b[0]-a[0])*u*(1-v) + (c[0]-a[0])*v;
      const z = a[1] + (b[1]-a[1])*u*(1-v) + (c[1]-a[1])*v;
      return [x, height(x,z), z];
    }, tint, material);
    yield;
  }
}
export function* plaza(m, elev, base) {
  const level = (x,z) => Math.max(.12, elev(x,z)-base)+.10;
  yield* polygon(m, harpaPlaza, level, 0x898783, 55, 8);
  for (const [x,z] of [[-26,78],[10,65],[27,62]]) {
    const y=level(x,z);
    m.box(x,y,z,3.6,.34,.98,0x747570);
    m.box(x,y+.34,z,3.74,.12,1.06,0x9a8a73);
  }
}
function* concertHall(m) {
  // 南面两翼错进近二十米。斜墙转角与屋冠用同一组实测建筑轮廓构建。
  const top = harpaWall.map(([x,z]) => [
    x*1.035 + (z+15)*.036, 36.7+.100*x+.043*z+3.0*Math.max(0,1-Math.abs(x+9)/38),
    z*1.11 + x*.043,
  ]);
  for (let i=0; i<harpaWall.length; i++) {
    const j=(i+1)%harpaWall.length, a=harpaWall[i], b=harpaWall[j];
    const edge=(u,v) => [
      (1-v)*(a[0]+u*(b[0]-a[0])) + v*(top[i][0]+u*(top[j][0]-top[i][0])),
      v*(top[i][1]+u*(top[j][1]-top[i][1])),
      (1-v)*(a[1]+u*(b[1]-a[1])) + v*(top[i][2]+u*(top[j][2]-top[i][2])),
    ];
    m.grid(1,1,edge,0x4c6772,harpaGlass);
    const dx=b[0]-a[0], dz=b[1]-a[1], len=Math.hypot(dx,dz);
    m.grid(1,1,(u,v)=>{
      const p=edge(u,1);p[0]+=.08*dz/len;p[2]-=.08*dx/len;p[1]-=v*.27;return p;
    },metalRoof);
    yield;
  }
  const roof = top.map(p=>[p[0],p[2]]);
  const triangles = ShapeUtils.triangulateShape(roof.map(([x,z])=>new Vector2(x,z)),[]);
  for(const [i,j,k] of triangles)
    m.grid(1,1,(u,v)=>top[i].map((n,axis)=>
      n+(top[j][axis]-n)*u*(1-v)+(top[k][axis]-n)*v),metalRoof);
  m.box(-18,.26,26.6,26.5,4.85,2.1,0x35464a);
  m.box(-18,5.11,27.3,28,.42,4.3,0x7b8484);
  for(let i=-3;i<=3;i++) m.box(-18+i*3.52,.30,27.71,3.17,4.47,.14,window,terminalGlass);
}
const metalRoof=0x677172;

function* terminal(m, fine, grade) {
  const metal = 0x858a87, fascia = 0x535957, brick = 0x886654;
  m.box(0, -.35, -11, 260, 13.0, 48, brick);
  m.box(0, 12.6, -11, 261.1, .58, 49.1, metal);
  // 首层后退形成柱廊，雨棚把首层入口与楼上的连续带窗分开。
  m.box(-23, .06, 14.2, 196, 5.65, 5.4, 0x48504e, terminalGlass);
  m.box(-23, 6.26, 15.3, 202, 5.9, 4.55, 0x4c646a, terminalGlass);
  m.box(-23, 5.38, 18.8, 204, .86, 9.6, fascia);
  m.box(-23, 6.13, 18.9, 204.5, .22, 9.9, 0xb7b6ac);
  m.box(-23, 11.98, 15.45, 202.6, .62, 5.22, metal);
  for (let i = -8; i <= 8; i++) {
    const x = i * 12.04 - 23;
    m.box(x, .04, 22.1, .64, 5.48, .64, 0xb3b0a4);
    m.box(x, 6.34, 17.76, .32, 5.63, .42, fascia);
    if (i % 5 === 0) {
      m.box(x, .06, 18.53, 8.3, 3.92, 3.35, metal);
      m.box(x, .1, 20.25, 7.76, 3.56, .14, window, terminalGlass);
    }
  }
  for (let i = 0; i < 5; i++) {
    const x = i * 32 - 96;
    m.gable(x, 13.03, -10, 32.8, 5.9, 45.9, 0x87948f);
    m.grid(1, 1, (u, v) => [x + (u - .5) * 30.6 * (1 - v), 13.08 + v * 5.33, 13.02], 0x55666a, terminalGlass);
    m.box(x, 13.06, 13.16, .34, 5.2, .26, metal);
    m.box(x, 12.89, 13.02, 32.7, .28, .58, fascia);
    const bridge = i * 45 - 95;
    m.box(bridge, 5.85, -46, 6, 3.96, 28, 0x9b9e97);
    m.box(bridge, 6.65, -63, 5.1, 2.85, 9.0, 0x76838a);
    m.box(bridge, 6.84, -68, 5.8, 3.05, 2.85, fascia);
    if (fine) m.box(bridge, .13, -62, 1.25, 6.59, 2.3, slate);
    yield;
  }
  for (let i = 0; i < 4; i++) {
    const x = 86 + i * 11;
    m.box(x, .10, 13.16, 7.72, 4.36, .55, fascia);
    m.box(x, 4.52, 13.20, 8.6, .46, 1.46, metal);
    m.box(x, 7.6, 13.18, 7.9, 2.12, .42, window, terminalGlass);
  }
  // 路缘和油漆随真实场地标高，车辆接近时不会沉入接机道。
  const stripe = (x,z,w,d,tint) => {
    m.grid(Math.ceil(w/7), Math.ceil(d/7), (u,v) => {
      const px=x+(u-.5)*w, pz=z+(v-.5)*d;
      return [px,grade(px,pz)+.387,pz];
    }, tint);
  };
  for (const lane of [41.5,53.5,83.5])
    for (let i=-10;i<=10;i++) stripe(i*13,lane,5,.19,0xd0cfc4);
  for (let i=-10;i<=10;i++) stripe(i*5.8,68, .12,9,0xc4c3b9);
  for (let i=0;i<7;i++) stripe(5.6+i,37.8,.53,10.1,0xdbd9cb);
  for (const x of [-78,50]) {
    const w=48,z=34.2,d=2.45;
    m.grid(12,1,(u,v)=>{
      const px=x+(u-.5)*w, pz=z+(v-.5)*d;
      return [px,grade(px,pz)+.48,pz];
    }, 0x93928a);
    for(const side of [-1,1]) m.grid(12,1,(u,v)=>{
      const px=x+(u-.5)*w,pz=z+side*d*.5;
      return [px,grade(px,pz)+.31+.17*v,pz];
    },0x7c7c73);
  }
  for (let i = -4; i <= 4; i++) {
    const x=i*29,y=grade(x,34)+.30;
    m.box(x, y, 34, .22, 9.3, .22, slate);
    m.box(x + .6, y+9.1, 34, 1.55, .19, .48, 0xc6c8bf);
  }
}

export const architectureSurface = `
float architectureJoint(float p,float width){
  float d=abs(fract(p+.5)-.5),aa=max(fwidth(p),.001);
  return (1.-smoothstep(width-aa*.48,width+aa*.48,d))*(1.-smoothstep(.24,.85,aa));
}
vec3 buildingGlass(float kind,vec2 face,vec3 N,vec3 V,float sunshine){
  vec3 tangent=normalize(cross(N,vec3(0.,1.,.0001)));
  vec2 sight=vec2(dot(V,tangent),V.y)/max(.26,dot(N,V));
  vec3 ray=reflect(-V,N);
  vec3 light=illuminate(vec3(1.),max(0.,dot(N,sun)),sunshine);
  if(kind==50.){
    // 两组交错的中心点填满整片六角幕墙。整数格号避免摄像机移动时反射片杂闪。
    vec2 p=face/1.89,period=vec2(1.73205,3.);
    vec2 a=mod(p+period*.5,period)-period*.5,b=mod(p,period)-period*.5;
    vec2 h=dot(a,a)<dot(b,b)?a:b;
    vec2 id=floor((p-h)/vec2(.866025,1.5)+.5);
    float seed=fract(sin(dot(id,vec2(19.17,71.61)))*1678.41);
    vec2 edge=abs(h);
    float border=.866025-max(edge.x,dot(edge,vec2(.5,.866025)));
    float aa=clamp(fwidth(p.x)+fwidth(p.y),.009,.24);
    float frame=1.-smoothstep(.026-aa*.37,.026+aa*.37,border);
    float roof=step(abs(h.x)*.57735,h.y);
    float flank=(1.-roof)*sign(h.x);
    vec3 paneNormal=normalize(N+tangent*(flank*.106+.025*(seed-.5))+vec3(0.,roof*.13-.03,0.));
    ray=reflect(-V,paneNormal);
    vec2 back=face-sight*4.2;
    float deck=fract((back.y+.4)/6.3);
    float pier=architectureJoint((back.x+floor(back.y/6.3)*.3)/8.6,.023);
    float diagonal=architectureJoint((back.x+back.y*.65)/13.8,.018);
    float ceiling=smoothstep(.69,.98,deck);
    vec3 hall=mix(vec3(.114,.165,.171),vec3(.43,.43,.37),ceiling);
    hall=mix(hall,vec3(.089,.108,.116),max(pier,diagonal)*.71);
    hall*=.78+.22*smoothstep(.008,.12,deck);
    float backing=.5+.5*sin(back.x*.072+floor(back.y/6.3)*.96);
    hall=mix(hall,vec3(.082,.144,.162),backing*.5);
    vec3 sky=skyColor(normalize(vec3(ray.x,max(.014,ray.y),ray.z)),sunshine);
    vec3 glass=mix(hall*light,sky,.24+.19*roof+.14*smoothstep(-.25,.2,ray.y)+.10*seed);
    glass*=mix(vec3(.83,1.01,1.04),vec3(1.),seed);
    glass=mix(glass,vec3(.38,.47,.245)*light,.44*smoothstep(.924,.96,seed));
    glass=mix(glass,vec3(.222,.443,.476)*light,.48*(1.-smoothstep(.035,.070,seed)));
    float fold=1.-smoothstep(0.,.015+aa*.43,min(abs(h.y-.57735*abs(h.x)),h.y<0.?abs(h.x):1.));
    return mix(glass*(1.-fold*.09)*vec3(.62,.70,.72),vec3(.09,.115,.12)*light,frame*.78);
  }
  float fres=pow(1.-max(0.,dot(V,N)),3.);
  vec3 glass=mix(vec3(.133,.197,.213)*light,horizonColor(ray),.18+.26*fres);
  if(kind==51.){
    vec2 back=face-2.8*sight;
    float story=fract((back.y-.22)/5.8),office=floor(back.x/6.85);
    float partitions=architectureJoint(back.x/6.85,.028);
    vec3 interior=mix(vec3(.24,.25,.235),vec3(.52,.49,.41),smoothstep(.54,.93,story));
    interior*=.77+.23*cos(office*2.1)*cos(office*.37);
    interior=mix(interior,vec3(.148,.165,.16),max(partitions,(1.-smoothstep(.015,.085,story))*.8));
    float fixture=architectureJoint(back.y/5.8-.83,.021)*(1.-smoothstep(.28,.46,abs(fract(back.x/6.85)-.5)));
    interior+=vec3(.28,.248,.178)*fixture;
    vec3 reflected=skyColor(normalize(vec3(ray.x,max(.042,.085+.52*ray.y),ray.z)),sunshine);
    reflected=mix(horizonColor(ray),reflected,.64);
    glass=mix(interior*light,reflected,.31+.26*fres);
    float frame=max(architectureJoint(face.x/2.42,.021),architectureJoint(face.y/1.84,.025));
    return mix(glass,vec3(.148,.164,.161)*light,frame*.9);
  }
  return glass;
}
vec3 forecourt(float kind,vec3 tint,vec2 uv,float grain){
  float sand=texture2D(field,uv*.92).a-.5;
  if(kind==55.){
    vec3 stone=texture(photoGround,vec3(uv*.59,11.)).rgb;
    float grit=dot(stone,vec3(.25,.60,.15));
    float weathering=texture2D(field,uv*vec2(.073,.042)).g;
    return tint*(.731+.55*grit+.052*weathering+.045*sand);
  }
  if(kind==54.){
    float lane=exp(-pow((uv.y-45.)*.22,2.))+.73*exp(-pow((uv.y-57.)*.24,2.));
    return tint*(.825+.084*grain+.12*sand-.052*lane);
  }
  vec2 tile=uv*vec2(.82,1.52);
  tile.x+=.5*mod(floor(tile.y),2.);
  float seam=max(architectureJoint(tile.x,.014),architectureJoint(tile.y,.026));
  float tone=fract(sin(dot(floor(tile),vec2(9.3,28.17)))*340.61);
  return tint*(.91+.044*grain+.042*tone+.057*sand-.14*seam);
}
vec3 buildingLight(float k,vec2 face){
  if(k==62.){
    float column=cos(face.x*.73);
    float spill=exp(-max(local.y-3.,0.)*.027)*(.65+.35*column);
    return vec3(.242,.217,.167)*(.22+spill)*(1.-abs(normalize(objectNormal).y));
  }
  if(k==50.){
    vec2 bay=floor(face/vec2(3.5,3.0));
    float wave=sin(bay.x*.31+bay.y*.48)+.35*cos(bay.x*.72-bay.y*.93);
    return mix(vec3(.035,.085,.087),vec3(.154,.272,.283),smoothstep(.33,1.28,wave));
  }
  if(k==51.){
    float bay=floor(face.x/7.26);
    return vec3(.165,.127,.072)*(.68+.32*cos(bay*2.52))*(1.-.65*smoothstep(4.,14.,local.y));
  }
  return vec3(.17,.128,.076)*(.66+.34*cos(floor(face.x*.45)*2.3));
}
vec3 churchFinish(float k,vec2 face,vec3 N,vec3 V,float grain){
  if(k==62.){
    float streak=texture2D(field,face*vec2(.27,.028)).g;
    float aggregate=texture2D(field,face*3.8).r;
    return vec3(.76,.748,.709)*(.924+.065*streak+.039*grain+.023*aggregate);
  }
  vec3 tint=k==67.?vec3(.45,.095,.105):k==70.?vec3(.144,.155,.150):
    k==71.?vec3(.523,.696,.735):vec3(.824,.832,.799);
  if(abs(objectNormal.y)>.19){
    float seam=architectureJoint(local.z*1.68,.028);
    vec3 paint=tint*(.965+.045*grain-.09*seam);
    return mix(paint,vec3(.825,.843,.852),winter*smoothstep(.23,.83,N.y)*.77);
  }
  // 维克教堂是白灰抹面，没有板缝。
  if(k!=70.&&k!=71.)return tint*(.95+.05*grain+.035*texture2D(field,face*vec2(.31,.11)).g);
  float boards=face.y*4.25;
  float joint=architectureJoint(boards,.052);
  float edge=architectureJoint(boards-.13,.087);
  float course=floor(boards);
  float grainOfWood=texture2D(field,face*vec2(.21,.77)).r;
  return tint*(.906+.044*grain+.047*grainOfWood+.028*cos(course*1.87)-.21*joint+.071*edge);
}
`;
