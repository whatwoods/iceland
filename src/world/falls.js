import { noise } from './site-mesh.js';

// 瀑布和它的崖壁都在开机时按当地地形长出来：崖顶、崖脚取自高程，和草坡没有接缝。
const mix = (a, b, t) => a + (b - a) * t;
const ease = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lattice = (i, j) => noise(i + 57 * j, 3);
function value(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return mix(mix(lattice(i, j), lattice(i + 1, j), a), mix(lattice(i, j + 1), lattice(i + 1, j + 1), a), b) * 2 - 1;
}
export const fbm = (x, y) => value(x, y) * .57 + value(x * 2.1 + 7, y * 2.1) * .28 + value(x * 4.3, y * 4.3 + 3) * .15;

// 控制点等弧长取样，经过每一点的切线连续。
function curve(points) {
  const at = (t) => {
    const last = points.length - 1, i = Math.min(last - 1, Math.floor(t)), f = t - i;
    const [a, b, c, d] = [-1, 0, 1, 2].map((k) => points[Math.min(last, Math.max(0, i + k))]);
    return b.map((p, k) => .5 * (2 * p + (c[k] - a[k]) * f + (2 * a[k] - 5 * p + 4 * c[k] - d[k]) * f * f +
      (3 * p - a[k] - 3 * c[k] + d[k]) * f * f * f));
  };
  const n = 160, rows = Array.from({ length: n + 1 }, (_, i) => at(i / n * (points.length - 1)));
  const run = [0];
  for (let i = 1; i <= n; i++) run.push(run[i - 1] + Math.hypot(rows[i][0] - rows[i - 1][0], rows[i][1] - rows[i - 1][1]));
  const sample = (u) => {
    const s = Math.min(1, Math.max(0, u)) * run[n];
    let lo = 0, hi = n;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (run[m] > s) hi = m; else lo = m; }
    const t = (s - run[lo]) / Math.max(.001, run[hi] - run[lo]);
    return rows[lo].map((p, k) => mix(p, rows[hi][k], t));
  };
  return Object.assign(sample, { span: run[n] });
}

// 控制点 [x, z, 崖顶高, 外伸 x, 外伸 z, 悬挑, 坡脚]。外伸点落在原地形上，崖顶的草皮从崖沿铺到那里。
export function cliff(m, groundAt, points, { fine, seed = 0, fall = 13, ledge = 1, scale = 1, wall = 80, cap = 81 }) {
  const path = curve(points), cols = Math.round(path.span / Math.max(scale, .4) / (fine ? 2.3 : 6)), rows = fine ? 40 : 16;
  const column = (u) => {
    const [x, z, top, ox, oz, hang, skirt] = path(u);
    const [x0, z0] = path(u - .006), [x1, z1] = path(u + .006);
    const len = Math.max(.001, Math.hypot(x1 - x0, z1 - z0));
    return { x, z, top, ox, oz, hang, skirt, nx: -(z1 - z0) / len, nz: (x1 - x0) / len };
  };
  let lastU, lastV, last;
  const face = (u, v) => {
    if (u === lastU && v === lastV) return last;
    const c = column(u), s = u * path.span / scale, near = 1 - ease(fall * .5, fall * 1.5, Math.hypot(c.x, c.z * .7));
    const foot = groundAt(c.x, c.z) - 2.5;
    const rough = 1 - .72 * near;
    const tie = ease(0, .07, Math.min(u, 1 - u));
    const rim = mix(foot + 3, c.top, tie) + tie * rough * scale * (2.2 * fbm(s * .043, seed) + 1.1 * fbm(s * .17, seed + 5));
    const y = foot + (rim - foot) * v, h = y - foot;
    // 近水平的熔岩层挑出、凝灰层凹进，竖向冲沟把它们切断。
    const yy = y / scale;
    const layer = yy * .118 + .9 * fbm(s * .014, seed + 2) + .25 * fbm(s * .05, yy * .04);
    const step = layer - Math.floor(layer);
    const bench = ledge * (ease(.0, .16, step) * (1 - ease(.55, 1, step))) * (2.1 + 2.4 * fbm(s * .045, Math.floor(layer) * 3.1));
    const gully = Math.pow(Math.abs(fbm(s * .038, yy * .008 + seed)), .7);
    let out = scale * rough * (bench + 8.5 * gully + 7 * fbm(s * .019, yy * .013 + seed + 9) + 1.3 * fbm(s * .16, yy * .13) - 5);
    out += c.hang * (ease(.18, .82, v) - 1) + c.skirt * Math.pow(1 - v, 2.6);
    out *= mix(1, .35, ease(.9, 1, v) * near) * mix(.2, 1, tie);
    lastU = u;
    lastV = v;
    return last = [c.x + c.nx * out, y, c.z + c.nz * out, h, near, bench, gully, c];
  };
  m.grid(cols, rows, (u, v) => face(u, v).slice(0, 3), (u, v) => {
    const [, y, , h, near, bench, gully, c] = face(u, v);
    const cave = c.hang > 0 ? (1 - ease(.2, .75, v)) * Math.min(1, c.hang / 9) : 0;
    return [
      (.50 + .50 * ease(0, .5, .35 * bench + .9 * gully)) * (1 - .55 * cave) * mix(.72, 1, ease(0, 9 * scale, h)),
      Math.min(1, c.skirt * .16) * Math.pow(1 - v, 1.6),
      Math.max(near, .75 * (1 - ease(10, 62, Math.hypot(c.x, c.z)))),
    ];
  }, wall);
  // 崖顶草皮：崖沿略微卷下，外沿埋进原来的山坡。
  m.grid(cols, fine ? 12 : 6, (u, v) => {
    const p = face(u, 1), c = p[7], s = u * path.span;
    const x = mix(p[0], c.ox, v), z = mix(p[2], c.oz, v), end = groundAt(c.ox, c.oz) - 1.5;
    const swell = Math.sin(Math.PI * Math.min(1, v * 1.4)) * (1 - p[4]) * scale * (2.4 + 2.2 * fbm(s * .03, v * 3 + seed));
    const y = mix(p[1], end, ease(0, 1, v)) + swell;
    return [x, v && v < 1 ? Math.max(y, groundAt(x, z) + .5) : y - .15, z];
  }, () => [1, 1, 0], cap);
  return { path, face };
}

// 水帘：每层一张网，u 沿瀑唇，v 自上而下。颜色三个分量存落差、出水厚度和泥沙。
export function sheet(m, lip, { drop, layers = 3, fine, throwOut = 2.4, spread = .12, silt = 0, volume = 1 }) {
  for (let k = 0; k < layers; k++) {
    m.grid(fine ? 30 : 10, fine ? 18 : 8, (u, v) => {
      const [x, y, z, nx = 0, nz = 1] = lip(u);
      const tau = Math.sqrt(v), q = 2 * u - 1;
      const out = throwOut * tau + k * (.35 + 1.15 * v) + .5 * fbm(u * 7 + k * 3, v * 1.6);
      const [ax] = lip(0), [bx] = lip(1);
      const side = q * Math.abs(bx - ax) * .5 * spread * v * (1 + .3 * k) * Math.sign(bx - ax);
      return [x + nx * out + side * nz, y - drop * v + .12, z + nz * out - side * nx];
    }, () => [drop / 128, volume * (1 - .16 * k), silt], 90 + k);
  }
  return m;
}

// 落水处的翻滚白沫，贴着水面向外散。
export function boil(m, x, z, rx, rz, level, fine) {
  m.grid(fine ? 28 : 12, 6, (u, v) => {
    const a = u * Math.PI * 2, r = .12 + .88 * v;
    return [x + Math.cos(a) * rx * r, level + .5 * (1 - v) * (1 - v) * (1 + .5 * Math.sin(a * 5)), z + Math.sin(a) * rz * r];
  }, () => [1, 1, 1], 93);
}

// 溪床沿 z 向外流，两岸散着卵石。
export function creek(m, groundAt, { from, reach, fine, center, width, calm = 0 }) {
  m.grid(fine ? 20 : 8, fine ? 80 : 36, (u, v) => {
    const z = from + v * reach, x = center(z) + (u - .5) * width(z), bank = Math.min(1, 7 * Math.min(u, 1 - u));
    return [x, groundAt(x, z) + .07 + bank * (1 - ease(.8, 1, v)) * (.46 + .06 * Math.sin(x * .61 + z * .23)), z];
  }, () => [.2, .28, .3 * (1 - calm)], 47);
  for (let i = 0; i < (fine ? 74 : 24); i++) {
    const z = from + 6 + noise(i, 2) * reach, side = i % 2 ? 1 : -1, x = center(z) + side * (width(z) * .46 + noise(i) * 9);
    const r = .14 + noise(i, 4) ** 3 * .8;
    m.ellipsoid(x, groundAt(x, z) + r * .22, z, r, r * .56, r * .8, 0x77766a, 34, 6);
  }
}

const mirror = (points) => points.slice(1).reverse().map(([x, z, h, ox, oz, a, b]) => [-x, z, h, -ox, oz, a, b]);

export function skogafoss(m, s, fine, groundAt) {
  const h = s.size.height_m;
  const right = [
    [0, -3, h, 0, -58, 0, 0], [13, -3, h + .4, 18, -60, 0, 0], [20, 2, h + 9, 46, -62, 1, 1],
    [29, 13, h + 14, 84, -66, 2, 3], [37, 29, h + 11, 128, -50, 1, 5], [50, 43, h - 1, 138, -8, 0, 8],
    [70, 58, h - 18, 142, 28, 0, 10], [92, 76, h - 34, 144, 62, 0, 9], [116, 98, h - 47, 146, 96, 0, 4],
  ];
  const left = mirror([
    [0, -3, h, 0, -58, 0, 0], [13, -3, h + .4, 18, -60, 0, 0], [19, 1, h + 7, 46, -62, 1, 1],
    [33, 9, h + 15, 84, -66, 2, 3], [47, 21, h + 13, 130, -50, 1, 4], [60, 38, h + 7, 140, -8, 0, 7],
    [76, 57, h - 3, 144, 28, 0, 10], [94, 74, h - 20, 146, 62, 0, 10], [116, 98, h - 40, 146, 100, 0, 4],
  ]);
  cliff(m, groundAt, [...left, ...right], { fine, seed: 11 });
  sheet(m, (u) => {
    const x = (u - .5) * 25;
    return [x, h + .5 * fbm(u * 6, 2), -.6 + .8 * fbm(u * 5, 8)];
  }, { drop: h - .4, fine, throwOut: 3.2 });
  m.grid(8, 14, (u, v) => {
    const x = (u - .5) * mix(24.6, 17, v), z = mix(-1.2, -56, v);
    return [x, mix(h + .2, groundAt(0, -58) + .2, ease(0, 1, v)), z];
  }, 0x789094, 47);
  boil(m, 0, 5, 21, 13, groundAt(0, 6) + .62, fine);
  // 流出水潭就并进地形里那条斯科加河，不另开一条。
  creek(m, groundAt, { from: 3, reach: 78, fine, center: (z) => -18 * ease(8, 70, z), width: (z) => 31 + 3 * Math.sin(z * .056) });
}

export function seljalandsfoss(m, s, fine, groundAt) {
  const h = s.size.height_m;
  // 崖体自上而下向里凹，水从悬挑的崖沿自由落下，人能从后面走过去。
  const right = [
    [0, 0, h, 2, -56, 13, 0], [9, 0, h + .5, 16, -58, 13, 0], [18, 2, h + 5, 30, -60, 12, 0],
    [32, 5, h + 6, 48, -60, 8, 1], [48, 5, h + 8, 66, -58, 3, 5], [66, 2, h + 12, 88, -56, 0, 10],
    [84, 3, h + 13, 126, -50, 0, 13], [102, 12, h + 9, 134, -8, 0, 10], [121, 36, h + 8, 146, 30, 0, 2],
  ];
  const left = mirror([
    [0, 0, h, 2, -56, 13, 0], [9, 0, h + .5, 16, -58, 13, 0], [17, 2, h + 6, 30, -60, 12, 0],
    [31, 7, h + 9, 48, -58, 7, 1], [48, 9, h + 10, 66, -56, 2, 6], [68, 6, h + 6, 92, -56, 0, 11],
    [88, 5, h - 2, 134, -46, 0, 13], [104, 14, h - 10, 140, 0, 0, 9], [122, 34, h - 30, 146, 30, 0, 2],
  ]);
  cliff(m, groundAt, [...left, ...right], { fine, seed: 31, fall: 9 });
  const lip = (width, shift, back) => (u) => {
    const x = shift + (u - .5) * width;
    return [x, h + .4 * fbm(x * .4, 2), .5 - back + .5 * fbm(x * .3, 8)];
  };
  sheet(m, lip(9.5, 0, 0), { drop: h - .4, fine, throwOut: 3.6, spread: .42, volume: .95 });
  sheet(m, lip(2.4, 8.4, .4), { drop: h - .4, fine, layers: 1, throwOut: 2.2, spread: .5, volume: .5 });
  boil(m, 0, 4.5, 13, 9, groundAt(0, 6) + .5, fine);
  // 崖脚水潭，出口在左前方。
  m.grid(26, 12, (u, v) => {
    const a = u * Math.PI * 2, r = v * (1 + .10 * Math.sin(a * 3) + .06 * Math.sin(a * 7));
    const x = 2 + Math.cos(a) * 33 * r, z = 15 + Math.sin(a) * 23 * r;
    return [x, groundAt(x, z) + .1 + .28 * (1 - v * v), z];
  }, 0x789094, 94);
  creek(m, groundAt, { from: 26, reach: 150, fine, center: (z) => -4 - z * .22 - 7 * Math.sin(z * .031), width: (z) => 9 + 2 * Math.sin(z * .09) });
}

// 三股水从草坡间的岩阶落下。
export function kirkjufellsfoss(m, s, fine, groundAt) {
  const b = groundAt(0, 0), h = 5.4;
  const right = [
    [0, -6, b + h, 0, -34, 0, 0], [4, -6, b + h, 5, -34, 0, 0], [10, -5, b + h + .1, 15, -34, 0, 1],
    [19, -1, b + 3.4, 30, -30, 0, 3], [28, 6, b + .4, 38, -14, 0, 3],
  ];
  const left = mirror([
    [0, -6, b + h, 0, -34, 0, 0], [6, -5.6, b + h, 8, -36, 0, 0], [12, -4, b + h + .8, 20, -38, 0, 1],
    [21, 4, b + 8.2, 40, -16, 0, 4], [27, 14, b + 8.6, 43, 6, 0, 4], [28, 25, b + 6.4, 41, 26, 0, 4], [24, 37, b + 4, 34, 46, 0, 2],
  ]);
  cliff(m, groundAt, [...left, ...right], { fine, seed: 47, fall: 4, scale: .3 });
  const strand = (x, z, width, volume) => sheet(m, (u) => [x + (u - .5) * width, b + h + .06 * fbm(u * 5 + x, 2), z + .5 * fbm(u * 3 + x, 8)],
    { drop: h - groundAt(x, z + 2) + b, fine, layers: 2, throwOut: 1.1, spread: .22, volume });
  strand(-7.6, -4.6, 3.6, .85);
  strand(-.8, -5.2, 5.6, 1.05);
  strand(6.4, -4.7, 4.2, .9);
  m.grid(12, 14, (u, v) => {
    const x = (u - .5) * mix(18, 10, v) - .8, z = mix(-5.2, -36, v);
    return [x, Math.max(groundAt(x, z) + .1, mix(b + h + .1, groundAt(0, -34) + .2, v)), z];
  }, 0x789094, 47);
  boil(m, -.8, -1.4, 11, 4, groundAt(0, 2) + .35, fine);
  creek(m, groundAt, { calm: .72, from: -2, reach: 34, fine, center: (z) => -1 + 22 * ease(2, 34, z), width: (z) => mix(20, 11, ease(0, 22, z)) });
}

// 高程里只剩二十五米落差（实地四十四米），崖沿跟着峡谷缘走。
export function dettifoss(m, s, fine, groundAt) {
  const b = groundAt(0, 0), h = 25;
  const right = [
    [0, -14, b + h, 0, -66, 0, 0], [50, -14, b + h, 50, -70, 0, 0], [60, -11, b + h + 5, 66, -66, 0, 2],
    [84, -5, b + 37, 108, -64, 0, 6], [114, 8, b + 49, 178, -34, 0, 9], [130, 44, b + 53, 192, 34, 0, 10], [134, 92, b + 50, 194, 100, 0, 8],
  ];
  const left = mirror([
    [0, -14, b + h, 0, -66, 0, 0], [50, -14, b + h, 52, -66, 0, 0], [62, -10, b + h + 6, 76, -66, 0, 2],
    [92, -4, b + 46, 124, -62, 0, 7], [118, 10, b + 57, 182, -34, 0, 9], [132, 44, b + 58, 190, 30, 0, 10], [138, 88, b + 54, 192, 96, 0, 8],
  ]);
  cliff(m, groundAt, [...left, ...right], { fine, seed: 71, fall: 52, wall: 83, cap: 84 });
  sheet(m, (u) => {
    const x = (u - .5) * 104;
    return [x, b + h + 1.1 * fbm(x * .09, 2), -11.4 + 5 * fbm(x * .035, 8) + 1.2 * fbm(x * .2, 4)];
  }, { drop: h - 1, fine, throwOut: 4.4, silt: .85, volume: 1.12 });
  m.grid(20, 14, (u, v) => {
    const x = (u - .5) * mix(103, 60, v), z = mix(-13, -84, v);
    return [x, Math.max(b + h + .1, groundAt(x, z) + .3), z];
  }, () => [.85, 0, 0], 47);
  boil(m, 0, 6, 60, 22, b + .7, fine);
  m.grid(fine ? 26 : 10, fine ? 40 : 16, (u, v) => {
    const z = -4 + v * 105, x = (u - .5) * mix(112, 74, v) - 26 * v * v;
    return [x, groundAt(x, z) + .6 + .16 * Math.sin(x * .3 + z * .19), z];
  }, () => [.85, 0, 0], 47);
}

// 玄武岩层之间夹着红色古土壤，横贯整面圆谷。
export function hengifoss(m, s, fine, groundAt) {
  const b = groundAt(0, 0), h = 104;
  const right = [
    [0, -20, b + h, 0, -86, 0, 0], [12, -19, b + h + 1, 16, -90, 0, 1], [28, -12, b + h + 8, 48, -100, 0, 6],
    [62, 0, b + 116, 80, -106, 0, 14], [108, 16, b + 114, 150, -98, 0, 18], [160, 34, b + 92, 236, -56, 0, 20], [196, 84, b + 54, 250, 64, 0, 14],
  ];
  const left = mirror([
    [0, -20, b + h, 0, -86, 0, 0], [12, -19, b + h + 1, 16, -90, 0, 1], [30, -10, b + h + 9, 50, -100, 0, 6],
    [66, 2, b + 117, 84, -106, 0, 14], [112, 18, b + 120, 156, -100, 0, 18], [162, 36, b + 98, 238, -56, 0, 20], [196, 84, b + 58, 246, 64, 0, 14],
  ]);
  cliff(m, groundAt, [...left, ...right], { fine, seed: 93, fall: 12, wall: 82 });
  sheet(m, (u) => [(u - .5) * 9, b + h + .4 * fbm(u * 6, 2), -17.6 + .8 * fbm(u * 5, 8)], { drop: h - 2, fine, throwOut: 5, spread: .35, volume: .92 });
  boil(m, 0, -8, 15, 10, groundAt(0, -10) + .6, fine);
  creek(m, groundAt, { from: -12, reach: 150, fine, center: (z) => 5 * Math.sin(z * .05), width: () => 7 });
}
