import { rainbowWalk } from './streets.js';
import { terminal } from './airport-terminal.js';
import { ShapeUtils, Vector2 } from 'three';
import { harpaWall, harpaWalk, harpaIsland, harpaLamps } from './harpa-quay.js';
import { harbours, fishStores, loadingDepth, gangway, quayBase, quayProfile } from './harbours.js';
import { finish as f } from './site-mesh.js';
import { approachStone } from './plaza-contact.js';
import { stairBeds, stepStone } from './meadow-flowers.js';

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
export function* architecture(m, s, detail, grade, geo) {
  const id = s.id;
  if (s.type === 'church') {
    yield* church(m, id, detail, grade);
    if (id === 'seydisfjardarkirkja') rainbowWalk(m, grade);
    if (id === 'hallgrimskirkja') forecourt(m, grade);
    if (id === 'akureyrarkirkja') yield* stairway(m, grade, detail);
    return;
  }
  if (id === 'reykjanesviti') {
    m.rings(
      0,
      -0.6,
      0,
      [
        [-.6, 4.8, 4.8],
        [1.9, 4.8, 4.8],
        [2.1, 3.9, 3.9],
        [19, 3.05, 3.05],
        [20, 3.9, 3.9],
        [21, 3.9, 3.9],
      ],
      24,
      white, f.lime,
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
    yield* harbour(m, s, geo);
    return;
  }
  if (id === 'husavikurkirkja') {
    yield* husavik(m, grade);
    return;
  }
  if (id === 'harpa') {
    yield* concertHall(m, grade);
    return;
  }
  if (id === 'keflavik-airport') {
    yield* terminal(m, detail, grade);
    return;
  }
  if (!harbours[id]) throw new Error('缺少地标建筑或港池数据 ' + id);
  const sheds = fishStores(id), lifts = quayProfile(id,geo).rise;
  for (const [i, [x, z, w, d]] of sheds.entries()) {
    const tall = i % 2 === 0 ? 4.8 : 3.8, front = z + d/2;
    const color = [0xd8d4c6, 0x7c3a20, 0x8a3f22, 0x7c3a20, 0x4a6272][i];
    const roof = [0x384344, 0x393938, 0x616872, 0x363b43, 0x852f28][i];
    // 胡萨维克门前是斜坡，各库按当地岸面定高。台板与墙基仍一直伸入潮下。
    const rise = lifts[i];
    m.box(x, -2.6, z, w + .32, 3.6+rise, d + .32, 0x656363);
    // 两档都有装卸台和防撞条，前沿与碰撞用同一进深。
    m.box(x, -1.8, front+.63, w-.4, 2.74+rise, 1.19, 0x85847e);
    m.box(x, rise+.64, front+loadingDepth-.04, w-.4, .2, .08, 0x41403b);
    m.box(x, rise+1, z, w, tall, d, color);
    m.gable(x, rise + 1 + tall, z, w + .6, 3, d + .6, roof);
    // 两头同色的木山墙。深色檐口垂到雨槽。
    for (const side of [-1, 1]) {
      const end = z + side*(d/2 + .33);
      m.grid(1, 1, (u,v) => [x + (u-.5)*w*(1-v), rise+1+tall+2.9*v, end], color);
      m.box(x + side*w/2, rise+1, front, .14, tall+.1, .18, white);
      m.box(x + side*(w/2+.25), rise+.94+tall, z, .15, .18, d+.8, 0x353b39, f.metal);
      const wx = x+side*w*.326;
      opening(m, wx, rise+2.4, front+.11, 1.85, 1.31);
      if (detail) {
        m.box(wx, rise+2.49, front+.28, .084, 1.31, .07, white);
        m.box(wx, rise+3.16, front+.28, 1.85, .072, .07, white);
        m.box(wx, rise+2.36, front+.24, 2.14, .1, .46, 0xc3c5ba);
        m.box(x+side*(w/2-.28), rise+.84, front+.2, .13, tall+.12, .13, 0x959999, f.metal);
      }
    }
    const door = i%2 ? 0x404846 : 0x777e80, lintel = Math.min(3.38, tall-.37);
    m.box(x, rise+1, front+.13, 3.6, lintel+.22, .23, white);
    m.box(x, rise+1, front+.25, 3.28, lintel, .18, door, f.metal);
    m.box(x, rise+1+tall+.42, front+.39, 1.88, .72, .06, white);
    m.box(x, rise+1+tall+.52, front+.44, 1.66, .53, .06, window, f.glass);
    if (detail) {
      for (let k = 1; k < 8; k++)
        m.box(x, rise+1+lintel*k/8, front+.35, 3.25, .026, .04, 0x22292c);
      m.box(x, rise+1+tall+.51, front+.5, .066, .54, .07, white);
      m.box(x, rise+1+lintel+.36, front+.32, .56, .11, .38, 0x3a4041, f.metal);
      m.box(x, rise+1+lintel+.29, front+.39, .49, .07, .26, 0xffdea4);
      for (const side of [-1,1]) m.box(x+side*2.29, rise+.91, front+.81, .18, .84, .18, 0xda9529);
      for (const side of [-1,1]) {
        const wall=x+side*(w/2+.04);
        for (let j=-1; j<=1; j++) {
          m.box(wall, rise+2.24, z+j*3.1, .17, 1.56, 1.93, white);
          m.box(wall+side*.10, rise+2.36, z+j*3.1, .065, 1.31, 1.7, window, f.glass);
          m.box(wall+side*.145, rise+2.36, z+j*3.1, .04, 1.31, .082, white);
        }
      }
    }
    yield;
  }
  yield* harbour(m, s, geo);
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
  const white_ = 0xecebe4, dark = 0x23292c, bronze = 0x6b5a32;
  const foot = Math.min(grade(0, -24), grade(0, 24), grade(-12, 0), grade(12, 0), 0);
  // 一段沿进深方向的体块：[z, 半宽, 顶高]，两端封口，屋面也是白色混凝土。
  const mass = (from, to, steps = 1) => {
    const [z0, w0, h0] = from, [z1, w1, h1] = to;
    const z = (t) => z0 + (z1 - z0) * t, w = (t) => w0 + (w1 - w0) * t, h = (t) => h0 + (h1 - h0) * t ** 1.7;
    for (const side of [-1, 1])
      m.grid(steps, 1, (t, v) => [side * w(t), foot + v * (h(t) - foot), z(t)], white_);
    m.grid(steps, 1, (t, v) => [(v * 2 - 1) * w(t), h(t), z(t)], white_);
    for (const t of [0, 1]) m.grid(1, 1, (u, v) => [(u * 2 - 1) * w(t), foot + v * (h(t) - foot), z(t)], white_);
  };
  mass([25, 12, 5.6], [17, 9.5, 6.2]);
  mass([17, 8.5, 7.6], [8, 7.6, 11.6], 8);
  mass([9, 7.6, 15.6], [-4, 7.6, 15.6]);
  mass([13, 11, 5.6], [-15, 11, 5.6]);
  mass([-15, 10, 8.4], [-27, 10, 7]);
  yield;
  // 正面向两侧张开的弧形翼墙。
  for (const side of [-1, 1])
    m.grid(10, 1, (t, v) => [side * (12.2 - 3.4 * t), foot + v * (5.4 + 9 * t * t - foot), 23 - 15 * t], white_);
  // 后面的圆顶大圆筒。
  m.rings(0, foot, -10, [[0, 7, 7], [17 - foot, 7, 7], [19.6 - foot, 6.3, 6.3], [21.6 - foot, 4.9, 4.9],
    [22.8 - foot, 2.8, 2.8], [23.3 - foot, 0, 0]], 28, white_);
  // 小方窗和竖缝窗。
  for (const side of [-1, 1]) {
    for (const z of [6, 1.5, -3, -7.5, -12]) m.box(side * 11.02, 2.2, z, .08, 1.7, 2.2, dark, f.glass);
    for (const z of [-18, -22]) m.box(side * 10.03, 2.6, z, .08, 1.9, 2.4, dark, f.glass);
    for (const y of [2, 6.6, 11.2]) m.box(side * 7.64, y, -2.6, .08, 2.8, 1.0, dark, f.glass);
  }
  m.box(0, 0, 25.05, 3.4, 3.2, .1, dark, f.glass);
  yield;
  // 钟墙顺着进深立在屋面上：两根墙垛、几道横梁、顶上两个尖角，前缘向屋面扫下一道弧。
  const thick = 2;
  for (const [z, w] of [[5.3, 1.2], [1.9, 1.2]]) m.box(0, 12, z, thick, 13.8, w, white_);
  for (const [y, h] of [[15.4, 1.2], [20.2, .8], [24.6, 1.2]]) m.box(0, y, 3.6, thick * .98, h, 4.6, white_);
  for (const z of [5.5, 1.6]) m.grid(4, 1, (u, v) => [
    Math.cos(u * Math.PI * 2) * thick / 2 * (1 - v * .4), 25.7 + v * 1.7, z + Math.sin(u * Math.PI * 2) * .5 * (1 - v * .7),
  ], white_);
  // 拱洞的圆角。
  for (const y of [20.2, 24.6]) for (const [z, dir] of [[4.7, -1], [2.5, 1]])
    for (const side of [-1, 1])
      m.grid(1, 1, (u, v) => [side * thick * .45, y - v * (1 - u) * 1.3, z + dir * u * 1.1], white_);
  const flare = (t) => 5.8 + 7.4 * (1 - t) ** 2.3;
  for (const side of [-1, 1])
    m.grid(1, 12, (u, v) => [side * thick / 2, 14 + v * 10, 5.5 + u * (flare(v) - 5.5)], white_);
  m.grid(1, 12, (u, v) => [(u - .5) * thick, 14 + v * 10, flare(v)], white_);
  for (const y of [17.4, 22.2]) {
    m.rings(0, y - .5, 3.6, [[0, .8, .8], [.45, .55, .55], [1.1, .38, .38], [1.3, 0, 0]], 10, bronze, f.metal);
    m.box(0, y + .7, 3.6, .1, 1.4, .1, dark);
  }
  for (let i = 0; i < 7; i++) m.box(0, foot - .3, 25.6 + i * .75, 9 - i * .2, .65 - foot - i * .17, .8, 0x9b988f);
}
// 渔港：岸边抛石护坡、石堤、木桩码头，船贴着码头停。海面在 y=0 附近（基准抬了 0.35）。
function* harbour(m, s, geo) {
  const h = harbours[s.id];
  // 港内米制坐标换到地标的局部坐标。
  const local = ([e, n]) => {
    const dx = h.x + e - s.x, dy = h.y + n - s.y;
    return [dx * s.cs + dy * s.sn, dx * s.sn - dy * s.cs];
  };
  const noise = (i, k) => Math.abs(Math.sin(i * 91.7 + k * 37.3) * 4375.85) % 1;
  const stones = [0x76756e, 0x8b8a81, 0x63635d, 0x9a988e, 0x57564f, 0x827d70];
  let rocks = 0;
  function rock(e, n, y, r) {
    // 先取序号和偏移再避让公路，保留其余石块的原位与轮廓。
    const i = rocks++;
    e += (noise(i, 1) - .5) * 2.6;
    n += (noise(i, 2) - .5) * 2.6;
    if (h.streets) for (const [a, b] of h.streets) {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.min(1, Math.max(0, ((e - a[0]) * dx + (n - a[1]) * dy) / (dx * dx + dy * dy)));
      if ((e - a[0] - t * dx) ** 2 + (n - a[1] - t * dy) ** 2 < 6.5 ** 2) return;
    }
    const [x, z] = local([e, n]);
    const turn = noise(i, 3) * 6.3, size = r * (.45 + 1.1 * noise(i, 7) ** 2), tall = size * (.55 + .6 * noise(i, 4));
    m.grid(6, 3, (u, v) => {
      const k = Math.round(u * 6) % 6, row = Math.round(v * 3), a = turn + (k / 6) * Math.PI * 2 + row * .35;
      const reach = size * [.8, 1.05, .72, .05][row] * (.7 + .6 * noise(i + k + row * 7, 5));
      return [x + Math.cos(a) * reach, y + (row / 3) * tall * (.75 + .5 * noise(i + k, 6)), z + Math.sin(a) * reach];
    }, stones[Math.floor(noise(i, 8) * stones.length)]);
  }
  // 抛石护坡沿真实岸线铺。
  const [ce, cn, reach] = h.calm, step = 2.4, sea = (e, n) => geo.type(h.x + e, h.y + n) === 0;
  const R = Math.min(reach, 165);
  for (let n = cn - R; n < cn + R; n += step) {
    for (let e = ce - R; e < ce + R; e += step) {
      if (sea(e, n) || Math.hypot(e - ce, n - cn) > R) continue;
      if (sea(e + step, n) || sea(e - step, n) || sea(e, n + step) || sea(e, n - step)) {
        rock(e, n, -.8, 1.6);
        rock(e + 1.1, n - .8, -.55, 1.2);
      }
    }
    yield;
  }
  const along = (from, to, gap, visit) => {
    const de = to[0] - from[0], dn = to[1] - from[1], len = Math.hypot(de, dn);
    for (let d = 0, i = 0; d <= len; d += gap, i++)
      visit(from[0] + (de * d) / len, from[1] + (dn * d) / len, de / len, dn / len, i, d / len);
  };
  for (const line of h.moles)
    for (let k = 0; k + 1 < line.length; k++) {
      along(line[k], line[k + 1], 1.6, (e, n, ue, un) => {
        for (const side of [-1, 0, 1]) rock(e - un * side * 2.4, n + ue * side * 2.4, side ? -.9 : .2, side ? 2.0 : 2.3);
      });
      yield;
    }
  // 摆在任意方位的木梁，给引桥两端分别定高。
  const bar = (e0, n0, e1, n1, width, y, thick, color, end = y) => {
    const de=e1-e0, dn=n1-n0, len=Math.hypot(de,dn);
    const point = (u,v,down=0) => {
      const [x,z]=local([e0+de*u-dn*width*v/len,n0+dn*u+de*width*v/len]);
      return [x,y+u*(end-y)-down,z];
    };
    m.grid(1,1,(u,v)=>point(u,v-.5),color);
    for (const side of [-.5,.5]) m.grid(1,1,(u,v)=>point(u,side,thick*v),color);
    if (width>1) for (const t of [0,1]) m.grid(1,1,(u,v)=>point(t,u-.5,thick*v),color);
  };
  for (const path of quayProfile(s.id,geo).paths) {
    const [[e,n],[e1,n1]]=path;
    const de=e1-e, dn=n1-n, len=Math.hypot(de,dn);
    const at=(t,side=0)=>[e+t*de-side*dn/len,n+t*dn+side*de/len];
    const spans=Array.from(gangway(path));
    for (const [a,b,top,end] of spans) {
      bar(...at(a),...at(b),3.7,top-quayBase,.48,0x746354,end-quayBase);
      for (const side of [-1.78,1.78])
        bar(...at(a,side),...at(b,side),.13,top-quayBase+.12,.2,0x4a4036,end-quayBase+.12);
    }
    // 桩帽与引桥面一起升降。接上栈桥前最后一跨同样有支承。
    const count=Math.ceil(len/4);
    for (let i=0;i<=count;i++) {
      const t=i/count, [a,b,y0,y1]=spans.find(q=>q[1]>=t-1e-6);
      const top=y0+(y1-y0)*(t-a)/(b-a)-quayBase;
      for (const side of [-1.46,1.46]) {
        const [x,z]=local(at(t,side));
        m.pillar(x, -1.6, z, .14, 1.64 + top);
        m.box(x,-1.6,z,.28,1.64+top,.28,0x464039);
      }
    }
    yield;
  }
  for (const [from, to] of h.piers) {
    bar(...from, ...to, 3.2, 1.05, .35, 0x8a7a66);
    along(from, to, 3.6, (e, n, ue, un) => {
      bar(e - un * 1.7, n + ue * 1.7, e + un * 1.7, n - ue * 1.7, .22, 1.08, .12, 0x6b5e4e);
      for (const side of [-1.5, 1.5]) {
        const [x, z] = local([e - un * side, n + ue * side]);
        m.pillar(x, -1.6, z, .17, 3.3);
        m.box(x, -1.6, z, .34, 3.3, .34, 0x4a4035);
      }
    });
    yield;
  }
  if (h.schooner) {
    const [a, b] = h.schooner.map(local);
    schooner(m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, a[0] - b[0], a[1] - b[1]);
  }
  if (h.ferry) {
    // 渡轮贴着泊位停。
    const [a, b] = h.ferry, len = Math.hypot(b[0] - a[0], b[1] - a[1]), ue = (b[0] - a[0]) / len, un = (b[1] - a[1]) / len;
    const slab = (u0, u1, width, y, tall, color, surface) => {
      const at = (u, v, up) => {
        const [x, z] = local([a[0] + ue * u - un * v, a[1] + un * u + ue * v]);
        return [x, up, z];
      };
      for (const side of [-.5, .5])
        m.grid(1, 1, (s_, v) => at(u0 + (u1 - u0) * s_, side * width, y + v * tall), color, surface);
      for (const u of [u0, u1]) m.grid(1, 1, (s_, v) => at(u, (s_ - .5) * width, y + v * tall), color, surface);
      m.grid(1, 1, (s_, v) => at(u0 + (u1 - u0) * s_, (v - .5) * width, y + tall), color, surface);
    };
    slab(0, len, 8.6, -.6, 3.4, 0xe9e8e0);
    slab(0, len, 8.7, 2.8, .6, 0xd86a22);
    slab(len * .12, len * .72, 7.6, 3.4, 2.6, 0xe9e8e0);
    slab(len * .13, len * .71, 7.7, 4.3, .8, window, f.glass);
    slab(len * .52, len * .7, 6.6, 6.0, 2.1, 0xe9e8e0);
    slab(len * .525, len * .695, 6.7, 6.8, .8, window, f.glass);
    slab(len * .2, len * .28, 2.6, 6.0, 2.4, 0x2d3032);
    slab(len * .6, len * .61, .3, 8.1, 5.5, 0x8a8e8c);
  }
}

function schooner(mesh, ox, oz, ax, az) {
  // 先按船长沿 x 搭好，再整体转到泊位的朝向。
  const x = 0, z = 0, len = Math.hypot(ax, az), c = ax / len, sn = az / len;
  const m = Object.create(mesh);
  m.grid = (cols, rows, point, ...rest) => mesh.grid(cols, rows, (u, v) => {
    const [px, py, pz] = point(u, v);
    return [ox + px * c - pz * sn, py, oz + px * sn + pz * c];
  }, ...rest);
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

// 格伦拜尔草皮屋：一整道长草的土丘，朝前露出几面白色板山墙；旁边是黄色木屋和白教堂。
function* glaumbaer(m, grade) {
  const white_ = 0xe4e3da, yellow = 0xc99a35, turf = 0x5a4330, turfLine = 0x8a6c48, grass = 0x7d8438, dark = 0x1d1b18;
  // [中心, 宽, 高]：山墙小，土丘厚。
  const units = [[-13.8, 3.5, 3.5], [-8.4, 4.6, 4.5], [-3, 3.3, 3.4], [2.6, 4.9, 4.7], [8.6, 3.7, 3.7], [13.4, 2.9, 2.9]];
  const clamp01 = (t) => Math.max(0, Math.min(1, t));
  const edge = (x) => clamp01((x + 20) / 3.5) * clamp01((19.5 - x) / 3.5);
  // 土丘沿正面的轮廓：每间一道脊，脊和脊之间是半人多高的厚墙。
  const crest = (x) => {
    let h = 2.1 * edge(x);
    for (const [cx, w, top] of units)
      h = Math.max(h, top + .5 - Math.max(0, Math.abs(x - cx) - .25) * (top - 1.7) / (w / 2 + .35));
    return h;
  };
  const height = (x, z) => {
    const back = clamp01((z + 15) / 6), t = back * back * (3 - 2 * back);
    // 往后脊谷慢慢抹平，连成一座丘。
    const flat = clamp01(-z / 11), mean = Math.max(2.6, crest(x) * .85) * edge(x);
    const lumps = Math.sin(x * 1.7 + z * .9) * .16 + Math.sin(x * .53 - z * 1.3) * .22;
    return Math.max(0, (crest(x) * (1 - flat) + mean * flat + lumps) * t);
  };
  m.grid(130, 22, (u, v) => {
    const x = -20 + u * 39.5, z = -.18 - v * 15;
    return [x, grade(x, z) - .1 + height(x, z), z];
  }, grass, f.grass);
  m.grid(130, 1, (u, v) => {
    const x = -20 + u * 39.5;
    return [x, grade(x, 0) - .3 + v * (height(x, -.18) + .3), -.18];
  }, turf);
  yield;
  // 正面土墙的人字纹。
  for (let row = 0; row < 7; row++)
    for (let k = 0; k < 68; k++) {
      const x = -19 + k * .55, y = .12 + row * .34;
      if (y + .34 > crest(x + .25) - .25 || units.some(([cx, w]) => Math.abs(x + .25 - cx) < w / 2 + .1)) continue;
      m.grid(1, 1, (u, v) => [x + u * .46, grade(x, 0) + y + (row % 2 ? u : 1 - u) * .22 + v * .06, -.1], turfLine);
    }
  let i = 0;
  for (const [x, w, h] of units) {
    const eave = h * .46, ground = grade(x, 0), k0 = i;
    m.box(x, ground - .3, -.05, w, eave + .3, .2, white_);
    m.grid(1, 1, (u, v) => [x + (u - .5) * w * (1 - v), ground + eave + v * (h - eave), .05], white_);
    for (let k = -w / 2 + .3; k < w / 2; k += .36)
      m.box(x + k, ground, .09, .03, eave + (h - eave) * (1 - Math.abs(k) / (w / 2)) - .08, .03, 0xbdbcb2);
    for (const side of [-1, 1]) {
      m.grid(1, 1, (u, v) => [x + side * (w / 2 + .14) * (1 - u), ground + eave - .1 + u * (h - eave + .1) + v * .24, .18], yellow);
      // 檐上翻出来的一条草边。
      m.grid(1, 3, (u, v) => [x + side * (w / 2 + .2) * (1 - u), ground + eave + .14 + u * (h - eave + .12) + v * .22, .16 - v * .9],
        grass, f.grass);
    }
    const pane = (cx, cy, ww, wh) => {
      m.box(x + cx, ground + cy, .12, ww + .2, wh + .2, .1, yellow);
      m.box(x + cx, ground + cy + .1, .19, ww, wh, .04, window, f.glass);
      m.box(x + cx, ground + cy + .1, .22, .06, wh, .03, white_);
      m.box(x + cx, ground + cy + .1 + wh * .5, .22, ww, .06, .03, white_);
    };
    pane(0, h - 1.55, .42, .55);
    const wide = w > 4.2;
    if (wide) for (const cx of [-1.35, -.35]) pane(cx, .8, .7, .85);
    const door = wide ? 1.3 : 0, tall = Math.min(1.9, eave + .3);
    m.box(x + door, ground, .12, 1.04, tall + .1, .08, yellow);
    m.box(x + door, ground, .18, .8, tall, .04, k0 % 3 ? dark : 0x3a2a1c);
    if (k0 === 1 || k0 === 3)
      for (const side of [-1, 1])
        m.grid(1, 1, (u, v) => [x + side * (u * .45 - .14), ground + h - .1 + u * .62 + v * .15, .22], yellow);
    i++;
    yield;
  }
  // Áshús 黄色木屋。
  cottage(m, grade, -29, -2, 8.5, 6.5, 3.2, 0xd2a63a, 0x4b3a2e, white_);
  // 白墙红顶的小教堂和塔尖。
  cottage(m, grade, 31, -9, 8, 13, 3.6, 0xe9e8e1, 0xa8302a, white_);
  const tower = grade(31, -1);
  m.box(31, tower, -1.2, 2.6, 6.4, 2.6, 0xe9e8e1);
  m.rings(31, tower + 6.4, -1.2, [[0, 1.6, 1.6], [3.6, 0, 0]], 4, 0xa8302a);
  yield;
  // 门前石板小径和通向远处的碎石路。
  for (let k = 0; k < 41; k++) {
    const x0 = -17 + k * .85;
    for (const off of [-.35, .4]) {
      const z = 2.3 + Math.sin(x0 * .31) * .5 + off + Math.sin(x0 * 7.3 + off * 9) * .12;
      m.box(x0 + off * .3, grade(x0, z) - .06, z, .72, .12, .62, Math.sin(x0 * 5 + off) > 0 ? 0x8d877a : 0x7d776b);
    }
  }
  for (const [shift, width, color] of [[0, 2.2, 0x77746d], [-1.55, .85, 0x8d877a]])
    m.grid(3, 90, (u, v) => {
      const z = 3 + v * 36, x = 2 + Math.sin(v * 3.6) * 5 + shift + (u - .5) * width;
      return [x, grade(x, z) + .2, z];
    }, color);
}
// 平房：墙身加坡屋顶（脊沿 z），朝 +z 的一面开门窗。
function cottage(m, grade, x, z, w, d, h, wall, roof, frame) {
  const y = Math.min(grade(x - w / 2, z), grade(x + w / 2, z), grade(x, z + d / 2), grade(x, z - d / 2));
  m.box(x, y - .3, z, w, h + .3, d, wall);
  m.gable(x, y + h, z, w + .5, w * .34, d + .4, roof);
  for (const end of [-1, 1])
    m.grid(1, 1, (u, v) => [x + (u - .5) * w * (1 - v), y + h + v * w * .32, z + end * d / 2], wall);
  const front = z + d / 2;
  for (const side of [-1, 1]) {
    m.box(x + side * w * .29, y + 1, front + .04, 1.3, 1.4, .08, frame);
    m.box(x + side * w * .29, y + 1.1, front + .09, 1.06, 1.18, .04, window, f.glass);
  }
  m.box(x, y, front + .05, 1.2, 2.3, .08, frame);
  m.box(x, y, front + .1, .96, 2.15, .04, 0x4a2e22);
  for (let k = -d / 2 + 1.6; k < d / 2 - 1; k += 2.6)
    for (const side of [-1, 1]) m.box(x + side * (w / 2 + .03), y + 1.1, z + k, .08, 1.5, 1.0, window, f.glass);
}

// 从门槛到街口的四段长阶。西侧长屋的东墙贴着最后一段，花台在屋角之前收住。
function* stairway(m, grade, fine) {
  const step = 1.05, first = 15.5 - step * .5, bay = step * 13, foot = first + bay * 4;
  const width = (z, side) => {
    const d = (z - first) / bay;
    const flare = Math.max(0, 1 - Math.abs(d - Math.round(d)) * 4.16);
    return 3.3 + (side < 0 && z > 50 ? 0 : 1.42 * flare);
  };
  const at = (u, z) => width(z, 1) * u - width(z, -1) * (1 - u);
  // 踏面与立面分开算光，浅色石条在朝街的前缘。
  function tread(z0, z1, y, drop) {
    m.grid(1, 1, (u, v) => {
      const z = z0 + (z1 - z0) * v;
      return [at(u, z), y, z];
    }, 0x999891, stepStone);
    if (drop > 0) {
      const lip = Math.min(drop, .044);
      m.grid(1, 1, (u, v) => [at(u, z1), y - lip * v, z1], 0xe3ddd0, stepStone);
      m.grid(1, 1, (u, v) => [at(u, z1), y - lip - v * (drop - lip), z1], 0x77736c, stepStone);
    }
  }
  function rail(x, start, stop, top, bottom, count) {
    const span = stop - start, down = bottom - top;
    m.barrier([x, top, start], [x, bottom, stop], -.04, .98, 'rail', .05);
    m.grid(4, 1, (u, v) => {
      const a = u * Math.PI * 2;
      return [x + .05 * Math.cos(a), top + v * down + .93 + .05 * Math.sin(a), start + v * span];
    }, 0x9b9284, f.metal);
    for (let i = 0; i <= count; i++)
      m.box(x, top + down * i / count - .04, start + span * i / count, .066, .98, .066, 0x555955, f.metal);
  }
  const wall = [];
  function run(start, stop, top, bottom, n) {
    const dz = (stop - start) / n, dy = (top - bottom) / n;
    for (let j = 0; j < n; j++) {
      const z = start + j * dz, y = top - j * dy;
      tread(z, z + dz, y, dy);
      wall.push([z, y]);
    }
    if (dy > 0) {
      const posts = Math.ceil((stop - start) / 2.1);
      rail(0, start, stop, top, bottom, posts);
      if (fine) for (const x of [-3.03, 3.03]) rail(x, start, stop, top, bottom, posts);
    }
  }
  const tiers = [[first, .09]];
  let y = .09;
  run(10.3, 19.9, y, y, 8);
  for (let i = 0; i < 4; i++) {
    const z = first + (i + 1) * bay;
    const target = grade(0, z) + [1.06, .99, .88, .32][i];
    const next = Math.min(y, target), end = z - (i === 3 ? 0 : 1.16);
    run(i === 0 ? 19.9 : z - bay + 1.16, end, y, next, [10, 18, 15, 12][i]);
    if (i < 3) run(end, z + 1.16, next, next, 4);
    tiers.push([z, next]);
    y = next;
    yield;
  }
  wall.push([foot, y]);
  for (const side of [-1, 1]) {
    for (const edge of [0, 1, 2]) m.grid(1, wall.length - 1, (u, v) => {
      const [z, h] = wall[Math.round(v * (wall.length - 1))];
      const t = edge + u;
      const x = side * (width(z, side) + (t >= 2 ? .51 : 0));
      return [x, t === 0 || t === 3 ? h - 2.45 : h + .62, z];
    }, edge === 1 ? 0xd2cfc5 : 0x929087, stepStone);
    for (const [z, h] of tiers) {
      const x = side * (width(z, side) + .255);
      m.box(x, h - 2.45, z, .72, 3.19, .72, 0x85817a, stepStone);
      m.box(x, h + .74, z, .81, .115, .81, 0xcdc9bc, stepStone);
      // 深色铸铁灯柱和磨砂玻璃灯罩。沿平台排布，底端一对照着街口。
      const pole = z === foot ? 2.06 : 1.45;
      m.pillar(x, h - 2.45, z, .38, 3.305, 'concrete');
      m.pillar(x, h + .85, z, .09, pole + .69, 'rail');
      m.rings(x, h + .85, z, [[0,.19,.19],[.19,.13,.13],[.29,.07,.07],[pole,.052,.052],[pole+.09,.25,.25]], 8, 0x43484a);
      m.rings(x, h + .94 + pole, z, [[0,.19,.19],[.39,.246,.246]], 8, 0xffdfa5, 78);
      m.rings(x, h + 1.32 + pole, z, [[0,.32,.32],[.12,.13,.13],[.22,0,0]], 8, 0x414749);
    }
    yield;
  }
  // 石路的下沿顺着街边斜切，最后一级落到人行道上。靠长屋一侧留出窄肩。
  const path = (s, v) => {
    const flare = Math.max(0, 1 - 6 * v);
    const x = s * (2.45 + flare * (width(foot, Math.sign(s)) - 2.45));
    const z = foot + v * (116.4 - 1.58 * x - foot);
    const pavement = grade(x, z) + .135 - .36 * Math.max(0, (v - .84) / .16);
    return [x, pavement + Math.max(0, 1 - 27 * v) * (y - pavement), z];
  };
  for (const [a, b, color] of [[-1,-.90,0x635f59],[-.90,.90,0xb0aaa0],[.90,1,0x635f59]])
    m.grid(a < 0 && b > 0 ? 6 : 1, 33, (u, v) => path(a + (b - a) * u, v), color, approachStone);
  for (const side of [-1, 1]) m.grid(1, 33, (u, v) => {
    const p = path(side, v);
    p[1] -= .66 * u;
    return p;
  }, 0x756f64, stepStone);
  yield* stairBeds(m, grade, step, fine);
}

const harpaGlass = 50, terminalGlass = 51, recessedGlass = 52;
const trim = 0xd7d8cc, concrete = 0xbdbab0;
// 阿库雷里教堂的暖灰抹面：模型面用 73，程序面用 74（不吃模型的烘焙贴图）。
const warmStone = 74;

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

function clock(m, nx = 0) {
  // 阿库雷里的钟设在正门上方，盘径只有 2.1 米。刻度缩短，表针仍需从街口读得出。
  const place = nx
    ? (u, v, d) => [nx * (4.75 + d), 52.6 + v, 9 - nx * u]
    : (u, v, d) => [u * .565, 12.7 + v * .565, 10.4 + d];
  for (const [radius, depth, tint] of [[1.86, 0, 0x616564], [1.69, .025, 0xe1dfd3]])
    m.grid(24, 1, (u, v) => place(Math.cos(2 * Math.PI * u) * v * radius, Math.sin(2 * Math.PI * u) * v * radius, depth), tint);
  function hand(angle, inner, outer, width, depth) {
    m.grid(1, 1, (u, v) => {
      const r = inner + (outer - inner) * v, a = angle;
      return place(Math.sin(a) * r + Math.cos(a) * (u - .5) * width, Math.cos(a) * r - Math.sin(a) * (u - .5) * width, depth);
    }, 0x343a39);
  }
  for (let hour = 0; hour < 12; hour += nx ? 1 : 3)
    hand(hour * Math.PI / 6, nx ? 1.31 : 1.19, 1.54, nx ? .10 : .20, .048);
  hand(0, -.16, 1.12, nx ? .12 : .32, .056);
  hand(Math.PI * .5, -.12, .82, nx ? .13 : .35, .061);
}

export function churchMaterial(id, kind, normalZ, z) {
  if (id === 'akureyrarkirkja' && kind === 22) return warmStone - 1;
  const blue = id === 'seydisfjardarkirkja', vik = id === 'vikurkirkja';
  if ((blue || vik) && (kind === 27 || kind === 30) && Math.abs(normalZ) > .97) {
    const w = blue ? 8.4 : 8.8;
    if (Math.abs(z-w*.81)<.09 || Math.abs(z+w*1.33)<.09) return blue ? 71 : 72;
  }
  return kind === 22 || kind === 27 || (kind >= 29 && kind <= 32) ? kind + 40 : kind;
}

// 莱夫雕像前的广场按周围巷口收边。每排给出纵向位置、左右边界。
// 用各边内法线上的距离定坡度，避免两排交界处的石板高低不齐。
function forecourt(m, grade) {
  const rows = [[-1, -25, 33], [4, -33, 37], [38, -51, 21], [47, -54, 14],
    [54, -56, 5], [69, -56, 3], [80, -54, -2], [86, -50, -10], [91, -38, -20]];
  const sides = [];
  for (let i = 1; i < rows.length; i++) for (const axis of [1, 2]) {
    const a = rows[i - 1], b = rows[i], k = (b[axis] - a[axis]) / (b[0] - a[0]);
    sides.push({ z: a[0], x: a[axis], k, span: b[0] - a[0] });
  }
  for (let i = 1; i < rows.length; i++) {
    const [z0, a, b] = rows[i - 1], [z1, c, d] = rows[i];
    m.grid(27, Math.ceil((z1 - z0) / 2), (u, v) => {
      const z = z0 + (z1 - z0) * v, left = a + (c - a) * v, right = b + (d - b) * v;
      const x = left + (right - left) * u;
      let margin = Math.min(z - rows[0][0], rows[rows.length - 1][0] - z);
      for (const edge of sides) {
        const dx = x - edge.x, dz = z - edge.z;
        const t = Math.max(0, Math.min(edge.span, (dx * edge.k + dz) / (1 + edge.k * edge.k)));
        margin = Math.min(margin, Math.hypot(dx - t * edge.k, dz - t));
      }
      const slope = Math.max(0, 1 - margin / 5.5);
      return [x, grade(x, z) + .20 - .46 * slope, z];
    }, 0x928e84, 53);
  }
}

function* church(m, id, fine, grade) {
  // 主体用水平楼板，坡地下侧沿原构件外缘延长基座，保持建筑和车道位置。
  function foundation(x, z, w, d, top, color) {
    let floor = top;
    for (const i of [-.5, 0, .5]) for (const j of [-.5, 0, .5])
      floor = Math.min(floor, grade(x + w * i, z + d * j));
    floor -= .84;
    m.box(x, floor, z, w, top - floor, d, color ?? 0x79776f, color ? f.solid : f.rock);
  }
  if (id === 'hallgrimskirkja') {
    foundation(0, -18.55, 18.10, 47.98, -.38);
    foundation(-5, 42, 5.06, 6.06, .015);
    foundation(0, 17.85, 9.04, 4.54, -.04);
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
        m.box(side * 9.15, -2.6, z + 2.95, 1.16, 20.7, .55, concrete);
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
    foundation(0, -5, 18.06, 30.06, -.38);
    foundation(0, 10.17, 9.22, .44, .085);
    // 塔由一组细扶壁拼成，越靠中间越高；模型里的方塔在 landmarks.js 里剔掉。
    for (const side of [-1, 1]) {
      const tx = side * 6.9;
      foundation(tx, 10.2, 4.75, 5.61, -.08);
      m.box(tx, -.1, 10.1, 4.4, 19, 4.3, 0x5d584e);
      for (let k = -2; k <= 2; k++) {
        const tall = [29, 25.6, 21.8][Math.abs(k)];
        m.box(tx + k * .96, -.1, 10.2, .8, tall, 5.5 - Math.abs(k) * .45, concrete, warmStone);
        m.box(tx + k * .96, tall - .1, 10.2, .9, .22, 5.6 - Math.abs(k) * .45, concrete, warmStone);
      }
      m.box(tx, 9.5, 12.97, .16, 14, .05, 0x23272a);
      m.box(tx, 29, 10.2, .1, 2.6, .1, 0x4a4c4a);
      m.box(tx, 30.6, 10.2, .7, .1, .1, 0x4a4c4a);
      for (let i = 0; i < 5; i++) {
        const z = -17.5 + i * 4.48;
        reveal(m, side * 9.02, 2.65, z, side, 0, 1.36, 5.5, .28, concrete);
      }
      yield;
    }
    m.box(0, 3.41, 10.55, 4.75, .36, 1.46, concrete, warmStone);
    // 中间的山墙是浅色的，顶上一个十字。
    m.grid(2, 1, (u, v) => [(u - .5) * 9.2, 10.3 + v * 4.55 * (1 - Math.abs(u - .5)), 10.34], concrete, warmStone);
    m.box(0, 14.8, 10.2, .16, 1.5, .16, 0x8d8a80);
    m.box(0, 15.7, 10.2, .84, .16, .16, 0x8d8a80);
    clock(m);
    return;
  }
  const black = id === 'budakirkja', blue = id === 'seydisfjardarkirkja';
  const w = black ? 5.8 : blue ? 8.4 : 8.8, h = black ? 8 : blue ? 13 : 18;
  const boards = black ? 0x333835 : blue ? 0x8aaeb8 : 0xd4d3c9;
  foundation(0, -w * .26, w * 1.045, w * 2.09, .26, black ? 0x756f63 : 0x99998d);
  foundation(0, w * .88, w * .406, w * .267, .015);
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
    m.pillar(x, -1.5, z, .07, 10.5, 'rail');
    m.box(x, -1.5, z, .14, 10.5, .14, 0xe4e4de);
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
  foundation(0, w * 1.045, w * .35, w * .24, blue ? .33 : .21, 0x908d82);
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
  // 水边和临街的切面压到实地以下，接驳车道低头看也不会透过薄面。
  for (let i = 0; i < boundary.length; i++) {
    const a = boundary[i], b = boundary[(i + 1) % boundary.length];
    m.grid(steps, 1, (u, v) => {
      const x = a[0] + (b[0] - a[0]) * u, z = a[1] + (b[1] - a[1]) * u;
      return [x, height(x, z) - .96 * v, z];
    }, 0x62635f, material + .25);
  }
}
export function* plaza(m, elev, base) {
  // 东翼的路床抬高了临街人行道。把石板上沿顺坡接上路边石。
  const level = (x, z) => Math.max(.12, elev(x, z) - base) + .14 +
    Math.min(.24, Math.max(0, (x - 10) * .026)) * Math.min(1, Math.max(0, (52 - z) / 5));
  for (const part of harpaWalk) yield* polygon(m, part, level, 0x908e8a, 55, 8);
  yield* polygon(m, harpaIsland, (x, z) => level(x, z) + .045, 0x797a76, 55, 5);
  // 两列矮灯与木条石凳分列步行区两侧，中间留出宽阔的迎宾视线。
  for (const [x, z, side] of harpaLamps) {
    const h = level(x, z);
    m.pillar(x, h - .45, z, .14, 3.23, 'rail');
    m.box(x, h - .45, z, .48, .58, .46, 0x434944);
    m.box(x, h + .12, z, .24, 2.58, .18, 0x354649);
    m.box(x, h + 1.67, z + .04, .158, .91, .22, 0xffdaa5, 78);
    m.box(x, h + 2.7, z, .31, .08, .27, 0x526066);
    const bx = x + side * 1.41, by = level(bx, z);
    m.barrier([bx, by, z - 1.46], [bx, by, z + 1.46], -.47, .46, 'concrete', .43);
    m.box(bx, by - .47, z, .79, .82, 3.6, 0x686862);
    m.box(bx, by + .29, z, .86, .066, 3.78, 0x383831);
    for (let i = -2; i <= 2; i++)
      m.box(bx + i * .173, by + .355, z, .158, .105, 3.78, 0xa28768);
    m.box(bx - side * .398, by + .21, z, .06, .046, 3.4, 0xd49d67, 78);
    yield;
  }
}

function* concertHall(m, grade) {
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
  // 门前地势比海边高一米多。雨棚留在两翼之间，玻璃自铺地向上接住灯带。
  const sill = Math.max(grade(-29, 28), grade(-18, 28), grade(-7, 28)) + .13;
  const cap = sill + 4.98;
  m.box(-18, sill - .7, 26.6, 26.5, 5.68, 2.1, 0x293338);
  m.box(-18, cap, 27.72, 28.4, .38, 4.94, 0x627273);
  m.grid(1, 1, (u, v) => [-32.2 + u * 28.4, cap, 25.25 + v * 4.94], 0x66563f);
  m.box(-18, cap - .155, 30.1, 27.82, .13, .1, 0xffcd89, 78);
  for (let i = -3; i <= 3; i++) {
    const x = -18 + i * 3.65;
    m.grid(1, 1, (u, v) => [x + (u - .5) * 3.48, sill - .58 + v * 5.5, 27.71], window, terminalGlass);
    m.box(x, sill - .58, 27.74, .075, 3.6, .11, 0x364043);
    m.box(x, sill + 3, 27.74, 3.54, .105, .11, 0x292f32);
    for (const k of [-1, 1]) m.box(x + k * .19, sill + .81, 27.81, .06, .81, .12, 0xceb189);
    m.box(x, cap - .1, 29, 2.61, .10, .31, 0xffda96, 78);
  }
}

const metalRoof=0x677172;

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
    // 夜间灯光按白天同一组准砖的三片玻璃分区，海蓝色的光缓缓掠过琴房。
    float night=1.-smoothstep(.04,.60,daylight);
    float wave=.5+.5*sin(.29*id.x+.54*id.y+.10*seconds+.91*cos(.36*id.x-.27*id.y));
    vec3 led=mix(vec3(.074,.181,.37),vec3(.094,.529,.492),smoothstep(.10,.86,wave));
    led*=.26+.49*wave+.39*seed+.22*roof+.11*flank;
    float line=architectureJoint((back.y+.4)/6.3-.88,.027);
    float foyer=(.22+.41*ceiling+.36*line)*(.58+.42*backing)*(1.-.92*max(pier,diagonal));
    float lobby=1.-smoothstep(4.,18.,face.y+id.x*.11);
    glass+=night*(led*(1.-.75*lobby)+vec3(.86,.576,.32)*foyer*(.12+.89*lobby));
    return mix(harpaPane(glass,light,face,back,seed,fold),vec3(.09,.115,.12)*light,frame*.81);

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
    vec3 reflected=skyColor(normalize(vec3(ray.x,max(.042,.085+.52*ray.y),ray.z)),sunshine);
    reflected=mix(horizonColor(ray),reflected,.64);
    glass=mix(interior*light,reflected,.31+.26*fres);
    float shade=1.-smoothstep(3.3,6.1,face.y);
    glass*=mix(vec3(.79,.94,1.),vec3(.78,.81,.82),shade);
    glass+=vec3(.30,.259,.178)*fixture*(1.-.64*daylight);
    if(st.z<51.1){
      // 入口从檐下看进暖色前厅，门扇上的竖梃用真实几何。
      float belt=architectureJoint(back.y/5.8-.75,.022);
      float spill=(.54+.35*story+.24*belt)*(.78+.22*cos(back.x*.73));
      glass+=vec3(1.,.69,.376)*spill*(1.-.67*partitions)*(1.-.92*daylight);
      return glass;
    }

    if(st.z>51.1){
      // 候机楼内的横向灯槽、服务台和区域告示牌，按后墙视差移动。
      float lit=1.-smoothstep(.04,.73,daylight);
      float bay=abs(fract((back.x+.56)/12.)-.5);
      float room=1.-smoothstep(.32,.44,bay);
      float desk=room*(1.-smoothstep(.18,.24,story));
      float sign=room*smoothstep(.42,.45,story)*(1.-smoothstep(.525,.56,story));
      vec3 hall=vec3(.27,.222,.158)*(.67+.33*sin(office*2.42));
      glass+=hall*(.14+.81*lit)*(.8+.32*story)*(.42+.58*shade)*(1.-.88*partitions);
      glass=mix(glass,vec3(.128,.142,.129)*(.48+.52*daylight),desk*.63);
      glass=mix(glass,vec3(.042,.117,.151)+vec3(.47,.35,.17)*architectureJoint(back.y-.06,.094),sign*.77);
      glass*=.73+.27*smoothstep(-.04,.56,face.y);
    }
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
    vec2 slab=vec2((uv.x+18.5)/1.55,(uv.y-28.)/.9);
    float band=architectureJoint(slab.x/5.,.039);
    float seam=max(architectureJoint(slab.x,.011),architectureJoint(slab.y,.018));
    float tone=fract(39.32*fract(dot(floor(slab),vec2(.191,.307))));
    float salt=texture2D(field,uv*.041).g;
    vec3 basalt=tint*(.568+.74*grit+.080*salt+.062*sand+.13*tone);
    return basalt*(1.-.46*seam)*(1.-.28*band);

  }
  if(kind==54.){
    vec2 brick=uv/vec2(.44,.195);
    brick.x+=.5*mod(floor(brick.y),2.);
    float seam=max(architectureJoint(brick.x,.016),architectureJoint(brick.y,.034));
    float tone=fract(39.32*fract(dot(floor(brick),vec2(.1391,.2417))));
    float salt=texture2D(field,uv*vec2(.21,.034)).g;
    float fade=1.-smoothstep(.18,.73,fwidth(brick.y));
    vec3 clay=tint*(.838+.095*grain+.19*salt+.071*sand+.22*(tone-.5)*fade);
    return mix(clay,vec3(.65,.56,.48),seam*.59);
  }
  vec2 tile=uv*vec2(.82,1.52);
  tile.x+=.5*mod(floor(tile.y),2.);
  float seam=max(architectureJoint(tile.x,.014),architectureJoint(tile.y,.026));
  float tone=fract(sin(dot(floor(tile),vec2(9.3,28.17)))*340.61);
  return tint*(.91+.044*grain+.042*tone+.057*sand-.14*seam);
}
// 灯距、门洞和凳脚均按地标本地坐标计，不跟着相机移动。
vec3 plazaLight(vec2 uv,vec3 lit,vec3 stone,vec3 V){
  vec2 d=vec2(abs(uv.x+18.5)-15.5,uv.y-58.);
  d.y-=clamp(floor(d.y/18.+.5),-1.,1.)*18.;
  vec2 base=max(abs(d-vec2(1.41,0.))-vec2(.38,1.78),vec2(0.));
  float shade=1.-.55*exp(-4.*length(base))-.43*exp(-4.*length(d));
  float door=length(vec2(max(abs(uv.x+18.)-11.,0.),max(uv.y-29.,0.)));
  float glow=1./(1.+.14*dot(d,d));
  float strip=1.-smoothstep(1.55,2.20,abs(d.y));
  float seat=strip*exp(-4.*abs(d.x-.86));
  float entry=1./(1.+.032*door*door);
  float night=1.-smoothstep(.05,.67,daylight);
  vec3 spill=vec3(.59,.366,.186)*(glow+.53*seat+.69*entry);
  float sea=1.-smoothstep(37.,96.,uv.y);
  spill+=vec3(.042,.130,.164)*(.42+sea)*(.7+.3*sin(uv.x*.49+uv.y*.09));
  // 抛光玄武岩在掠射角拖出短反光，接缝和石粒仍透出来。
  float grazed=1.-smoothstep(.12,.52,V.y);
  float sheen=exp(-1.9*abs(d.x))*(1.-smoothstep(.1,7.2,abs(d.y)));
  spill+=vec3(.276,.188,.102)*(sheen+.19*entry)*grazed;
  return (lit+night*spill*stone*1.57)*shade;
}

vec3 buildingLight(float k,vec2 face){
  if(k==62.){
    float column=cos(face.x*.73);
    float spill=exp(-max(local.y-3.,0.)*.027)*(.65+.35*column);
    return vec3(.242,.217,.167)*(.22+spill)*(1.-abs(normalize(objectNormal).y));
  }
  if(k==50.)return vec3(0.);
  if(k==51.){
    float bay=floor(face.x/7.26);
    return vec3(.165,.127,.072)*(.68+.32*cos(bay*2.52))*(1.-.65*smoothstep(4.,14.,local.y));
  }
  return vec3(.17,.128,.076)*(.66+.34*cos(floor(face.x*.45)*2.3));
}
vec3 churchFinish(float k,vec2 face,vec3 N,vec3 V,float grain){
  if(k==73.||k==74.)return vec3(.74,.668,.56)*(.93+.05*grain+.05*texture2D(field,face*vec2(.6,.02)).g);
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
