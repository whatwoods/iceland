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
export function cliff(m, groundAt, points, { fine, seed = 0, fall = 13, ledge = 1, scale = 1, wall = 80, cap = 81, undercut = [.18, .82], hump = 1, plunge = 0, capTint = [1, 1, 0] }) {
  const path = curve(points), cols = Math.round(path.span / Math.max(scale, .4) / (fine ? 1.7 : 6)), rows = fine ? 58 : 16;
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
    // plunge：崖脚取到前方这么远处的最低地面，陡坎下面挖深过的河床接得上。
    const foot = Math.min(groundAt(c.x, c.z), groundAt(c.x + c.nx * plunge, c.z + c.nz * plunge)) - 2.5;
    const rough = 1 - .72 * near;
    const tie = ease(0, .07, Math.min(u, 1 - u));
    const rim = mix(foot + 3, c.top, tie) + tie * rough * scale * (2.2 * fbm(s * .043, seed) + 1.1 * fbm(s * .17, seed + 5));
    const y = foot + (rim - foot) * v, h = y - foot;
    // 近水平的熔岩层挑出、凝灰层凹进，竖向冲沟把它们切断。
    const yy = y / scale;
    const layer = yy * .118 + .9 * fbm(s * .014, seed + 2) + .25 * fbm(s * .05, yy * .04);
    const step = layer - Math.floor(layer);
    // 层面是直立的，只在层顶留窄台；每层里石块进退不一。
    const bench = ledge * (ease(.0, .08, step) * (1 - ease(.82, 1, step))) * (1.3 + 1.5 * fbm(s * .045, Math.floor(layer) * 3.1));
    const block = lattice(Math.floor(s * .29 + Math.floor(layer) * .37 + .8 * fbm(s * .11, yy * .02)), Math.floor(layer) + seed);
    const gully = Math.pow(Math.abs(fbm(s * .038, yy * .008 + seed)), .7);
    let out = scale * rough * (bench + 1.7 * block + 7 * gully + 5 * fbm(s * .019, yy * .013 + seed + 9) + 1.1 * fbm(s * .16, yy * .13) - 4.6);
    out += c.hang * (ease(undercut[0], undercut[1], v) - 1) * (1 + .22 * fbm(s * .08, seed + 3)) + c.skirt * Math.pow(1 - v, 2.6);
    out *= mix(1, .35, ease(.9, 1, v) * near) * mix(.2, 1, tie);
    lastU = u;
    lastV = v;
    return last = [c.x + c.nx * out, y, c.z + c.nz * out, h, near, bench, gully, c];
  };
  m.grid(cols, rows, (u, v) => face(u, v).slice(0, 3), (u, v) => {
    const [, y, , h, near, bench, gully, c] = face(u, v);
    const cave = c.hang > 0 ? (1 - ease(undercut[0], undercut[1], v)) * Math.min(1, c.hang / 9) : 0;
    return [
      (.50 + .50 * ease(0, .5, .35 * bench + .9 * gully)) * (1 - .66 * cave) * mix(.72, 1, ease(0, 9 * scale, h)),
      Math.min(1, c.skirt * .16) * Math.pow(1 - v, 1.6),
      Math.max(near, .75 * (1 - ease(10, 62, Math.hypot(c.x, c.z)))),
    ];
  }, wall);
  // 崖顶草皮：崖沿略微卷下，外沿埋进原来的山坡。
  m.grid(cols, fine ? 12 : 6, (u, v) => {
    const p = face(u, 1), c = p[7], s = u * path.span;
    const x = mix(p[0], c.ox, v), z = mix(p[2], c.oz, v), end = groundAt(c.ox, c.oz) - 1.5;
    const swell = hump * Math.sin(Math.PI * Math.min(1, v * 1.4)) * (1 - p[4]) * scale * (2.4 + 2.2 * fbm(s * .03, v * 3 + seed));
    const y = mix(p[1], end, ease(0, 1, v)) + swell;
    return [x, v && v < 1 ? Math.max(y, groundAt(x, z) + .5) : y - .15, z];
  }, () => capTint, cap);
  return { path, face };
}

// 贴地的砂石步道，可在一侧立木桩和绳。
export function trail(m, groundAt, points, { width = 2.6, rail = 0, lift = .16 } = {}) {
  const path = curve(points), n = Math.ceil(path.span / 1.1);
  const at = (u, side) => {
    const [x, z] = path(u), [x0, z0] = path(u - .004), [x1, z1] = path(u + .004);
    const len = Math.max(.001, Math.hypot(x1 - x0, z1 - z0));
    const px = x - (z1 - z0) / len * side, pz = z + (x1 - x0) / len * side;
    return [px, groundAt(px, pz) + lift, pz];
  };
  m.grid(n, 3, (u, v) => at(u, (v - .5) * width * (1 + .2 * fbm(u * path.span * .2, v * 3))), 0x5f574a, 10);
  if (!rail) return;
  const posts = Math.floor(path.span / 3.2);
  const post = (i) => at(i / posts, rail * (width * .5 + .25));
  for (let i = 0; i <= posts; i++) {
    const [x, y, z] = post(i);
    m.box(x, y - .3, z, .14, 1.35, .14, 0x55432f);
    if (i < posts) {
      const [a, b, c] = post(i + 1);
      m.grid(1, 1, (u, v) => [mix(x, a, u), mix(y, b, u) + .82 + v * .09, mix(z, c, u)], 0x6a5a42);
    }
  }
}

// 崖脚的草坡：从崖面低处缓缓搭到地面，离水帘近的地方让开。
export function apron(m, face, groundAt, { from, to, height, reach, clear, seed = 0, fine }) {
  const rise = (u) => {
    const p = face(u, 0), c = p[7];
    const k = ease(clear, clear * 1.9, Math.abs(c.x)) * ease(0, .05, Math.min(u - from, to - u));
    return Math.max(0, k * height * (.9 + .4 * fbm(u * 9, seed)));
  };
  m.grid(fine ? 150 : 50, fine ? 12 : 6, (u, v) => {
    const at = mix(from, to, u), h = rise(at), base = face(at, 0);
    const c = base[7], top = base[1] + 2.5 + h, level = Math.min(.45, h / Math.max(1, c.top - base[1]));
    const p = face(at, level), far = reach * (.45 + h / Math.max(1, height)) * (1 + .5 * fbm(at * 34, seed + 4));
    const start = [p[0] - c.nx * 2.5, p[2] - c.nz * 2.5];
    const x = start[0] + c.nx * (far + 2.5) * v, z = start[1] + c.nz * (far + 2.5) * v, g = groundAt(x, z);
    const slope = (1 - v) ** 2.1;
    const lumps = (1.5 * fbm(x * .075, z * .075) + .7 * fbm(x * .27, z * .27)) * Math.sin(Math.PI * Math.min(1, v * 1.1)) * Math.min(1, h / 3);
    return [x, h < .1 ? g - .4 : Math.max(g - .3, mix(g - .3, top, slope) + lumps), z];
  }, () => [1, 1, 0], 81);
}

// 水帘：每层一张网，u 沿瀑唇，v 自上而下。颜色三个分量存落差、出水厚度和泥沙。
export function sheet(m, lip, { drop, layers = 3, fine, throwOut = 2.4, spread = .12, silt = 0, volume = 1, width = 1 }) {
  for (let k = 0; k < layers; k++) {
    m.grid(Math.round((fine ? 30 : 10) * width), fine ? 18 : 8, (u, v) => {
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
export function creek(m, groundAt, { from, reach, fine, center, width, calm = 0, soft = false }) {
  m.grid(fine ? 20 : 8, fine ? 80 : 36, (u, v) => {
    const z = from + v * reach, x = center(z) + (u - .5) * width(z), bank = Math.min(1, 7 * Math.min(u, 1 - u));
    return [x, groundAt(x, z) + .07 + bank * (1 - ease(.8, 1, v)) * (.46 + .06 * Math.sin(x * .61 + z * .23)), z];
  }, () => [soft ? .4 : .2, .28, .3 * (1 - calm)], 47);
  for (let i = 0; i < (fine ? 74 : 24); i++) {
    const z = from + 6 + noise(i, 2) * reach, side = i % 2 ? 1 : -1, x = center(z) + side * (width(z) * .46 + noise(i) * 9);
    const r = .1 + noise(i, 4) ** 3 * .55;
    m.ellipsoid(x, groundAt(x, z) + r * .22, z, r, r * .56, r * .8, 0x77766a, 34, 6);
  }
}

const mirror = (points) => points.slice(1).reverse().map(([x, z, h, ox, oz, a, b]) => [-x, z, h, -ox, oz, a, b]);

// 崖面上的木梯：控制点是 [x, 崖面高度比]，沿崖面找到对应位置后贴在外侧。
function stair(m, face, marks) {
  const find = (x, v) => {
    let lo = .5, hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (face(mid, v)[0] < x) lo = mid; else hi = mid;
    }
    const p = face(lo, v), c = p[7];
    return [p[0] + c.nx * 1.3, p[1] + .5, p[2] + c.nz * 1.3];
  };
  for (let k = 0; k < marks.length - 1; k++) {
    const [x0, v0] = marks[k], [x1, v1] = marks[k + 1];
    const a = find(x0, v0), b = find(x1, v1), n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / .8);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = find(mix(x0, x1, i / n), mix(v0, v1, i / n));
      m.box(x, y - .5, z, 1.7, .6, 1.3, 0x77634a);
      if (i % 4 === 0) m.box(x, y, z + .7, .12, 1.15, .12, 0x3f3327);
      if (i % 4 === 0 && i + 4 <= n) {
        const [u, w, t] = find(mix(x0, x1, (i + 4) / n), mix(v0, v1, (i + 4) / n));
        m.grid(1, 1, (p, q) => [mix(x, u, p), mix(y, w, p) + 1.05 + q * .12, mix(z, t, p) + .7], 0x9a8b70);
      }
    }
  }
}

export function skogafoss(m, s, fine, groundAt) {
  const h = s.size.height_m;
  const right = [
    [0, -3, h, 0, -58, 0, 0], [16.5, -3, h + .4, 21, -60, 0, 0], [23, 1, h + 6, 48, -62, 1, 1],
    [30, 13, h + 9, 84, -66, 2, 4], [40, 29, h + 7, 128, -50, 1, 7], [53, 43, h - 1, 138, -8, 0, 10],
    [70, 58, h - 18, 142, 28, 0, 10], [92, 76, h - 34, 144, 62, 0, 9], [116, 98, h - 47, 146, 96, 0, 4],
  ];
  const left = mirror([
    [0, -3, h, 0, -58, 0, 0], [16.5, -3, h + .4, 21, -60, 0, 0], [23, 0, h + 5, 48, -62, 1, 1],
    [34, 7, h + 9, 84, -66, 2, 3], [49, 19, h + 9, 130, -50, 1, 4], [63, 36, h + 6, 140, -8, 0, 7],
    [76, 57, h - 3, 144, 28, 0, 10], [94, 74, h - 20, 146, 62, 0, 10], [116, 98, h - 40, 146, 100, 0, 4],
  ]);
  const { face } = cliff(m, groundAt, [...left, ...right], { fine, seed: 11, wall: 88, ledge: .7 });
  apron(m, face, groundAt, { from: .03, to: .97, height: 9, reach: 15, clear: 24, seed: 9, fine });
  // 水帘两侧和坡腰露出的岩头：一簇簇平卧的黑褐岩块，每块贴着自己那一处崖面。
  const atX = (x) => {
    let best = 0, near = 1e9;
    for (let i = 0; i <= 300; i++) { const q = face(i / 300, .6), d = Math.abs(q[0] - x) + Math.max(0, q[2] - 80); if (d < near) { near = d; best = i / 300; } }
    return best;
  };
  for (const [x, v, wide, tall, seed] of [[-19, .86, 6, 9, 1], [-21, .6, 4, 8, 2], [-28, .76, 10, 9, 3], [19.5, .9, 5, 8, 4], [21, .62, 4, 9, 5],
    [28, .82, 9, 7, 6], [-41, .55, 12, 7, 7], [43, .42, 10, 6, 8], [-20, .34, 5, 6, 9]]) {
    const u0 = atX(x);
    for (let k = 0; k < (fine ? 60 : 10); k++) {
      const q = face(u0 + (noise(seed * 97 + k, 51) - .5) * wide / 300, v + (noise(seed * 97 + k, 52) - .5) * tall / 60), c = q[7];
      const r = .5 + .9 * noise(seed * 97 + k, 53) ** 2, g = .17 + .16 * noise(seed * 97 + k, 54), out = r * .5 + .9 * noise(seed * 97 + k, 55) ** 2;
      chunk(m, q[0] + c.nx * out, q[1], q[2] + c.nz * out, r, r * (1.6 + 2 * noise(seed * 97 + k, 56)),
        Math.atan2(c.nx, -c.nz), (noise(seed * 97 + k, 57) - .5) * .35, noise(seed * 97 + k, 58) * 6.283, [g * 1.1, g, g * .82]);
    }
  }
  // 落水到路口这一段是灰色卵石滩。
  m.grid(fine ? 40 : 14, fine ? 60 : 24, (u, v) => {
    const z = -1 + v * 170, half = mix(30, 44, ease(0, 40, z)) * (1 + .22 * fbm(z * .06, u < .5 ? 3 : 8)) * (1 - .55 * ease(110, 170, z));
    const x = (u - .5) * 2 * half + 8 * ease(30, 110, z) - 4;
    return [x, groundAt(x, z) + .3 * Math.min(1, 8 * Math.min(u, 1 - u)) - .04, z];
  }, () => [1, 0, 0], 89);
  // 卵石滩两侧是踩实的草地，盖住高程里那一片裸地。
  for (const side of [-1, 1]) m.grid(fine ? 26 : 10, fine ? 50 : 20, (u, v) => {
    const z = 36 + v * 214, inner = side > 0 ? 30 : -34;
    const x = inner + side * u * (side > 0 ? 58 : 26) + 6 * fbm(z * .07, side) * (1 - u);
    return [x, groundAt(x, z) + .36 * Math.min(1, 6 * Math.min(u + .25, 1 - u)) - .03, z];
  }, () => [1, 1, 0], 81);
  for (let i = 0; i < (fine ? 260 : 60); i++) {
    const z = 4 + noise(i, 11) ** 1.3 * 130, x = (noise(i, 12) - .5) * 62 - 6 * ease(10, 90, z);
    const r = .12 + noise(i, 13) ** 4 * .75, tone = noise(i, 14);
    m.ellipsoid(x, groundAt(x, z) + r * .2, z, r, r * .55, r * .75, tone > .6 ? 0x8d897f : tone > .25 ? 0x66645d : 0x45443f, 10, 5);
  }
  if (fine) {
    stair(m, face, [[82, .06], [70, .34], [60, .50], [52, .72], [43, .86], [34, 1]]);
    trail(m, groundAt, [[36, 190], [48, 130], [66, 92], [84, 66], [88, 52]], { width: 2.2 });
    for (let x = 24; x <= 72; x += 3.4) {
      const z = 56 + (x - 24) * .2, y = groundAt(x, z);
      m.box(x, y - .2, z, .14, 1.2, .14, 0x55432f);
      m.grid(1, 1, (u, v) => [x + u * 3.4, y + .75 + v * .07 + u * (groundAt(x + 3.4, z + .68) - y), z + u * .68], 0x6a5a42);
    }
  }
  sheet(m, (u) => {
    const x = (u - .5) * 32;
    return [x, h + .5 * fbm(u * 6, 2), -.6 + .8 * fbm(u * 5, 8)];
  }, { drop: h - .4, fine, throwOut: 3.2, spread: .08, volume: 1.12 });
  m.grid(8, 14, (u, v) => {
    const x = (u - .5) * mix(31.6, 20, v), z = mix(-1.2, -56, v);
    return [x, mix(h + .2, groundAt(0, -58) + .2, ease(0, 1, v)), z];
  }, 0x789094, 47);
  boil(m, 0, 5, 24, 13, groundAt(0, 6) + .62, fine);
  // 流出水潭就并进地形里那条斯科加河，不另开一条。
  creek(m, groundAt, { from: 3, reach: 78, fine, center: (z) => -18 * ease(8, 70, z), width: (z) => 31 + 3 * Math.sin(z * .056) });
}

export function seljalandsfoss(m, s, fine, groundAt) {
  const h = s.size.height_m;
  // 崖顶几乎是一条平线；崖体下部向里掏空，水从檐口自由落下，人能从后面走过去。
  const right = [
    [0, 0, h, 2, -56, 15, 0], [9, 0, h + .5, 16, -58, 15, 0], [18, 1, h + 2.5, 30, -60, 13, 0],
    [32, 4, h + 1.5, 48, -60, 9, 1], [48, 5, h + 3.5, 66, -58, 4, 5], [66, 3, h + 2, 88, -56, 1, 9],
    [84, 4, h + 4, 126, -50, 0, 12], [102, 12, h + 2, 134, -8, 0, 10], [121, 36, h, 146, 30, 0, 2],
  ];
  const left = mirror([
    [0, 0, h, 2, -56, 15, 0], [9, 0, h + .5, 16, -58, 15, 0], [17, 1, h + 2, 30, -60, 13, 0],
    [31, 3, h + 3.5, 48, -58, 11, 1], [48, 6, h + 1.5, 66, -56, 6, 4], [68, 5, h + 3, 92, -56, 1, 9],
    [88, 5, h + 1, 134, -46, 0, 12], [104, 14, h - 8, 140, 0, 0, 9], [122, 34, h - 28, 146, 30, 0, 2],
  ]);
  const { face } = cliff(m, groundAt, [...left, ...right], { fine, seed: 31, fall: 9, undercut: [.48, .90] });
  apron(m, face, groundAt, { from: .04, to: .96, height: 6.5, reach: 30, clear: 32, seed: 5, fine });
  const lip = (width, shift, back) => (u) => {
    const x = shift + (u - .5) * width;
    return [x, h + .3 * fbm(x * .4, 2), .5 - back + .5 * fbm(x * .3, 8)];
  };
  sheet(m, lip(11, 0, 0), { drop: h - .4, fine, throwOut: 4.4, spread: .48, volume: 1 });
  // 主瀑两侧拖着几缕细水，左边三十米外另有一股。
  sheet(m, lip(2.2, -7.6, .3), { drop: h - .4, fine, layers: 1, throwOut: 2.4, spread: .5, volume: .42 });
  sheet(m, lip(3.6, -31, -1.6), { drop: h - .4, fine, layers: 2, throwOut: 1.8, spread: .42, volume: .68 });
  sheet(m, lip(1.5, -39, -1.8), { drop: h - .4, fine, layers: 1, throwOut: 1.3, spread: .6, volume: .36 });
  if (fine) trail(m, groundAt, [[-44, 150], [-37, 100], [-34, 62], [-33.5, 34], [-31.5, 15], [-26, 2], [-18, -6], [-8, -9.8], [3, -10.4], [14, -9], [23, -5], [29, 2], [32, 12], [31, 28], [25, 46]], { rail: 1 });
  // 檐下的内坡是长着苔草的乱石，一直铺进内壁脚下。
  m.grid(fine ? 80 : 30, fine ? 12 : 5, (u, v) => {
    const x = (u - .5) * 68, front = -11 + 9 * ease(16, 33, Math.abs(x)), z = front - v * (15 - 6 * ease(20, 34, Math.abs(x)));
    const lumps = (.55 * fbm(x * .21, z * .21) + .25 * fbm(x * .7, z * .7)) * ease(0, .25, v);
    return [x, groundAt(x, z) + .34 + 2.2 * v * v + lumps, z];
  }, () => [1, .5, 0], 81);
  for (let i = 0; i < (fine ? 240 : 50); i++) {
    const x = (noise(i, 91) - .5) * 62, back = noise(i, 92), z = -12 - back * 7 + 7 * ease(18, 32, Math.abs(x));
    const r = .18 + noise(i, 93) ** 3 * .95, tone = Math.round(150 + 80 * noise(i, 94));
    m.ellipsoid(x, groundAt(x, z) + 2 * back * back + r * .2, z, r * (1 + noise(i, 95)), r * (.5 + .4 * noise(i, 96)), r, tone * 65536, 87, 5);
  }
  boil(m, 0, 5.2, 14, 10, groundAt(0, 6) + .5, fine);
  boil(m, -31, 3, 3.2, 2.2, groundAt(-31, 4) + .2, fine);
  // 崖脚水潭，出口正对步道一侧流向来路。
  m.grid(36, 14, (u, v) => {
    const a = u * Math.PI * 2, r = v * (1 + .10 * Math.sin(a * 3) + .06 * Math.sin(a * 7));
    const x = -1 + Math.cos(a) * 30 * r, z = 14 + Math.sin(a) * 19 * r;
    return [x, groundAt(x, z) + .1 + .28 * (1 - v * v), z];
  }, 0x789094, 94);
  creek(m, groundAt, { from: 26, reach: 150, fine, calm: 1, soft: true, center: (z) => -3 - z * .10 - 5 * Math.sin(z * .031), width: (z) => 6.5 + 1.8 * Math.sin(z * .09) });
}

// 三股水从草坡间的岩阶落下。
export function kirkjufellsfoss(m, s, fine, groundAt) {
  const b = groundAt(0, 0), h = 5.4;
  const right = [
    [0, -6, b + h, 0, -34, 0, 0], [4, -6, b + h, 5, -34, 0, 0], [10, -5, b + h + .1, 15, -34, 0, 1],
    [19, -1, b + 3.4, 30, -30, 0, 3], [28, 6, b + .4, 38, -14, 0, 3],
  ];
  const left = mirror([
    // 公路贴着左岸过（u≈-26），崖体和崖顶都收在路肩以里。
    [0, -6, b + h, 0, -34, 0, 0], [6, -5.6, b + h, 7, -36, 0, 0], [11, -4, b + h + .8, 14, -36, 0, 1],
    [15, 1, b + 7, 19, -22, 0, 2], [17, 9, b + 6, 20, -6, 0, 2], [17, 18, b + 4, 19.5, 10, 0, 1], [14, 28, b + 2, 17, 26, 0, 0],
  ]);
  const { face } = cliff(m, groundAt, [...left, ...right], { fine, seed: 47, fall: 4, scale: .3, ledge: 1.5 });
  // 一道水帘由几股宽窄、前后、高低都不同的水拼成，边缘自然参差。
  const strand = (x, z, width, volume, seed) => {
    for (let k = 0; k < (fine ? 7 : 3); k++) {
      const at = x + (noise(seed + k, 31) - .5) * width * .95, w = width * (.16 + .34 * noise(seed + k, 32) ** 1.5);
      const step = z + 1.5 * (noise(seed + k, 33) - .4), top = b + h - .15 - .55 * noise(seed + k, 34) ** 2;
      sheet(m, (u) => [at + (u - .5) * w, top + .16 * fbm(u * 6 + at, 2), step + .35 * fbm(u * 3 + at, 8) - .25 * (2 * u - 1) ** 2],
        { drop: top - groundAt(at, step + 2), fine, layers: 1, throwOut: .7 + 1.5 * noise(seed + k, 35), spread: .9, volume: volume * (.75 + .45 * noise(seed + k, 36)),
          silt: .3, width: .35 });
    }
    boil(m, x + .4 * (noise(seed, 37) - .5), z + 2.6, width * .8, 2.2, groundAt(x, z + 3) + .42, fine);
  };
  strand(-7.6, -4.6, 3.8, .9, 310);
  strand(-.8, -5.2, 5.8, 1.15, 330);
  strand(6.4, -4.7, 4.4, .95, 350);
  // 股与股之间顶出来的黑石，和两侧土崖露出的平卧岩层。
  for (const [x, z, r, up] of [[-4.6, -4.6, .9, .65], [3.1, -4.9, 1.1, .8], [-10.2, -4.2, 1, .7], [9.3, -4, 1.2, .55], [.9, -3.3, .6, .2], [-5.8, -2.4, .7, .1]]) {
    crag(m, groundAt, fine, x, z, r, r * 1.1, b + h * up, x * 7, .15);
  }
  for (let i = 0; i < (fine ? 260 : 60); i++) {
    const u = .05 + .9 * noise(i, 41), band = Math.floor(noise(i, 42) * 3), q = face(u, .16 + .25 * band + .06 * noise(i, 43));
    const c = q[7], r = .18 + .3 * noise(i, 44) ** 2, g = .15 + .12 * noise(i, 45);
    chunk(m, q[0] + c.nx * r * .2, q[1], q[2] + c.nz * r * .2, r, r * (2.6 + 3 * noise(i, 46)), Math.atan2(c.nx, -c.nz), (noise(i, 47) - .5) * .12,
      noise(i, 48) * 6.283, [g * 1.12, g, g * .84]);
  }
  m.grid(12, 14, (u, v) => {
    const x = (u - .5) * mix(18, 10, v) - .8, z = mix(-5.2, -36, v);
    return [x, Math.max(groundAt(x, z) + .1, mix(b + h + .1, groundAt(0, -34) + .2, v)), z];
  }, 0x789094, 47);
  boil(m, -.8, -1, 10, 4.5, groundAt(0, 2) + .3, fine);
  creek(m, groundAt, { calm: .72, from: -2, reach: 34, fine, center: (z) => -1 + 22 * ease(2, 34, z), width: (z) => mix(20, 11, ease(0, 22, z)) });
}

// 峡谷在高程数据里切出来（tools/heroes/carve_dettifoss.py），中线和半宽两边要一致。
export const canyon = (v) => ({
  centre: 22 * Math.sin(Math.max(0, v) / 170) * ease(20, 140, v),
  half: 68 - 8 * ease(30, 160, v),
});
export function dettifoss(m, s, fine, groundAt) {
  const b = groundAt(0, 0), h = s.size.height_m, lipY = b + h;
  // 一侧崖线：[沿下游的距离]，从远端走到瀑布脚下。
  const along = [405, 370, 330, 290, 250, 210, 170, 135, 105, 78, 54, 32, 12, -8];
  const wall = (side) => along.map((v, k) => {
    const c = canyon(v), x = c.centre + side * (c.half + 1.5 * fbm(k * 2.3, side + 3)), ox = x + side * 24;
    return [x, v, lipY + 1.6 * fbm(k * 1.7, side + 9), ox, v - (v < 0 ? 14 : 0), 0, 3 + 4 * Math.max(0, fbm(k * 1.3, side + 5))];
  });
  const left = wall(-1), right = wall(1).reverse();
  // 瀑布背后的横崖：水就从它的沿上下来。
  const back = [-44, -20, 0, 20, 44].map((x) => [x, -15, lipY - .5, x * 1.15, -34, 0, 0]);
  const { face } = cliff(m, groundAt, [...left, ...back, ...right], { fine, seed: 71, fall: 30, ledge: .55, wall: 83, cap: 84, hump: 0 });
  const half = canyon(0).half;
  sheet(m, (u) => {
    const x = (u - .5) * (half * 2 - 7);
    return [x, lipY + .9 * fbm(x * .09, 2), -11.5 + 5.5 * fbm(x * .03, 8) + 2 * fbm(x * .15, 4)];
  }, { drop: h - .8, fine, throwOut: 8, silt: .35, volume: 1.4, width: 2.5 });
  m.grid(20, 14, (u, v) => {
    const x = (u - .5) * mix(half * 2 + 6, 60, v), z = mix(-12, -88, v);
    // 岸上的地面高过水面时水面埋在地下，不顺着坡爬上台地。
    return [x, Math.max(lipY + .1, Math.min(groundAt(x, z) + .3, lipY + .6)), z];
  }, () => [.85, 0, 0], 47);
  boil(m, 0, 8, half - 4, 26, b + (fine ? 1.2 : 2.7), fine);
  m.grid(fine ? 26 : 10, fine ? 90 : 36, (u, v) => {
    const z = -6 + v * 411, c = canyon(z), x = c.centre + (u - .5) * (c.half * 2 + 5);
    // 低画质的地形格子粗，河床会从水里冒出来，水面抬高些。
    return [x, b + (fine ? .35 : 2.2) + .25 * Math.sin(x * .3 + z * .19), z];
  }, () => [.85, 0, 0], 47);
  // 崖脚的崩塌碎石堆。
  for (let i = 0; i < (fine ? 900 : 160); i++) {
    const side = i % 2 ? 1 : -1, z = 4 + noise(i, 91) ** 1.25 * 390, c = canyon(z);
    const inward = noise(i, 92) ** 2 * 17, x = c.centre + side * (c.half - 2 - inward);
    const r = .7 + noise(i, 93) ** 3 * 3.2 * (1 - inward / 24), tone = Math.round(88 + 46 * noise(i, 94));
    m.ellipsoid(x, b + .2 + Math.max(0, 7 - inward * .55) * noise(i, 95) + r * .1, z, r, r * (.55 + .35 * noise(i, 96)), r * .85,
      tone * 65536 + (tone - 4) * 256 + tone - 12, 34, 5);
  }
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

// 众神瀑布：黑色熔岩河阶弯成马蹄，两股大水夹着一座石墩，边上再挂几缕细流，下面是青绿色深潭。
// 一块不规则的礁石：几档起伏叠在底圆上，顶面长草。
function crag(m, groundAt, fine, x, z, rx, rz, top, seed, grass = .62, base = groundAt(x, z) - 1.2) {
  const radius = (a, v) => (1 - .30 * v ** 4) * (1 + .34 * fbm(Math.cos(a) * 2.3 + seed, Math.sin(a) * 2.3 + v * 1.7) +
    .20 * fbm(Math.cos(a) * 6 + v * 4, Math.sin(a) * 6 + seed) + .09 * fbm(a * 13, v * 17 + seed));
  const ring = (a, v) => {
    const r = radius(a, v);
    return [x + Math.cos(a) * rx * r, base + (top - base) * v + .9 * v * fbm(a * 3.1 + seed, v * 5), z + Math.sin(a) * rz * r];
  };
  m.grid(fine ? 40 : 12, fine ? 14 : 6, (u, v) => ring(u * Math.PI * 2, v), () => [.9, 0, .5], 87);
  m.grid(fine ? 40 : 12, 5, (u, v) => {
    const [px, py, pz] = ring(u * Math.PI * 2, 1), k = 1 - v;
    return [x + (px - x) * k, mix(py, top + .7 + .5 * fbm(seed, u * 7), Math.sin(v * Math.PI / 2)) + .5 * fbm(px * .9, pz * .9) * k * v * 4, z + (pz - z) * k];
  }, () => [1, grass, 0], 81);
}
export function godafoss(m, s, fine, groundAt) {
  const h = 9.5;
  const points = [
    [-44, 110, 6, -100, 112, 0, 1], [-41, 62, 7, -100, 66, 0, 2], [-37, 26, 7.5, -98, 26, 0, 3],
    [-33, 2, 8.4, -96, -4, 0, 2], [-27, -13, 9, -40, -18, 1, 1], [-15, -22, h, -16, -24, 2, 1],
    [0, -24, h - .4, 0, -25.5, 2, 1], [15, -21, h, 16, -23, 2, 1], [27, -12, 9, 40, -17, 1, 1],
    [33, 3, 8.4, 96, -2, 0, 2], [37, 28, 7.5, 98, 30, 0, 3], [40, 64, 7, 100, 68, 0, 2], [44, 110, 6, 102, 112, 0, 1],
  ];
  const { face, path } = cliff(m, groundAt, points, { fine, seed: 63, fall: 16, wall: 87, ledge: 1.3, scale: .55, capTint: [1, .52, 0] });
  // 控制点的下标换成弧长参数。
  const along = (x, z) => {
    let best = 0, near = 1e9;
    for (let i = 0; i <= 600; i++) {
      const p = path(i / 600), d = (p[0] - x) ** 2 + (p[1] - z) ** 2;
      if (d < near) { near = d; best = i / 600; }
    }
    return best;
  };
  const feet = [];
  const chute = (a, b, volume, layers, throwOut) => {
    const u0 = along(...a), u1 = along(...b);
    const lip = (t) => {
      const c = face(mix(u0, u1, t), 1)[7];
      const out = 1.6 - c.hang * 0;
      return [c.x + c.nx * out, c.top - .5 + .35 * fbm(t * 9 + u0 * 40, 2), c.z + c.nz * out, c.nx, c.nz];
    };
    sheet(m, lip, { drop: h - .7, fine, layers, throwOut, spread: .1, volume });
    for (let i = 0; i <= 8; i++) {
      const [fx, , fz, fnx, fnz] = lip(i / 8);
      feet.push([fx + fnx * throwOut, fz + fnz * throwOut, Math.min(1, volume)]);
    }
    const [x, , z, nx, nz] = lip(.5);
    const w = Math.hypot(lip(1)[0] - lip(0)[0], lip(1)[2] - lip(0)[2]);
    boil(m, x + nx * (throwOut + 1), z + nz * (throwOut + 1), w * .62 + 1.5, w * .45 + 2, groundAt(x + nx * 4, z + nz * 4) + .5, fine);
  };
  // 两道宽水帘占了河阶大半，中间石墩缝里一股，两岸几缕。
  chute([-27, -13], [-8, -23], 1.55, 3, 4.2);
  chute([5, -23.5], [25, -14], 1.5, 3, 3.6);
  chute([-3, -24], [0, -24], .9, 2, 2.4);
  chute([-33, 0], [-31, -6], .7, 1, 1.6);
  chute([31, -4], [33, 4], .7, 2, 2);
  chute([37, 24], [37.5, 30], .8, 2, 1.8);
  // 两股主瀑之间的两座石岛和右侧的石墩。
  crag(m, groundAt, fine, 3.4, -20, 4, 5.4, h + 1.5, 3);
  crag(m, groundAt, fine, -5.8, -20.8, 3.8, 5.2, h + 1.1, 11);
  crag(m, groundAt, fine, 28, -9, 3.8, 4.2, h, 23, .45);
  // 潭里带草的礁石和散在周围的小石。
  for (const [x, z, rx, rz, top, seed] of [[3, 26, 4.6, 3, 1.7, 31], [8.5, 28, 2.2, 1.8, 1, 37], [-13, 9, 2.2, 1.6, .9, 41], [-2, 46, 1.6, 1.3, .7, 43]]) {
    crag(m, groundAt, fine, x, z, rx, rz, groundAt(x, z) + top, seed, .5);
    boil(m, x, z - rz * .5, rx * 1.7, rz * 1.8, groundAt(x, z) + .36, fine);
  }
  for (let i = 0; i < (fine ? 26 : 8); i++) {
    const x = -16 + noise(i, 61) * 34, z = -2 + noise(i, 62) * 52, r = .25 + noise(i, 63) ** 2 * .7;
    m.ellipsoid(x, groundAt(x, z) + .28, z, r, r * .55, r * .8, 0x45432f, 34, 6);
  }
  // 两岸崖顶露着裸岩和碎石，不是一整块草坪。
  for (let i = 0; i < (fine ? 420 : 90); i++) {
    const side = i % 2 ? 1 : -1, z = -16 + noise(i, 64) * 100, back = noise(i, 65) ** 1.7 * 26;
    const [fx, fy, fz] = face(along(side * 38, z), 1);
    const x = fx + side * (back + .4), r = .25 + noise(i, 66) ** 3 * (back < 5 ? 1.2 : .7), tone = Math.round(190 + 60 * noise(i, 67));
    m.ellipsoid(x, Math.max(fy - .25 - back * .12, groundAt(x, fz)) + r * .2, fz, r * (1 + noise(i, 68)), r * (.45 + .4 * noise(i, 69)), r,
      tone * 65536, 87, 5);
  }
  // 上游河面铺在熔岩台地上，岸边压着低矮的石块。
  m.grid(fine ? 24 : 10, fine ? 40 : 16, (u, v) => {
    const z = mix(-22.5, -170, v ** 1.3), half = 31 + 10 * ease(0, .5, v) + 4 * fbm(z * .05, u < .5 ? 1 : 5);
    const x = (u - .5) * 2 * half, lip = face(along(x * .8, -23), 1)[1];
    return [x, Math.max(mix(Math.min(lip - .25, h - .5), h - .9, ease(0, .15, v)), groundAt(x, z) + .25), z];
  }, () => [.2, .28, .35], 47);
  // 深潭。两边一直伸进崖脚里，不留直边；顶点色的绿是脚下白水的强弱，蓝是离岸的远近（0 在岸上）。
  const wall = (z) => z < 3 ? mix(27, 33, ease(-13, 3, z)) : z < 28 ? mix(33, 37, ease(3, 28, z)) : z < 64 ? mix(37, 40, ease(28, 64, z)) : mix(40, 44, ease(64, 110, z));
  const spot = (u, v) => {
    const z = mix(-22, 140, v ** 1.25), x = (u - .5) * 2 * (wall(z) + 7);
    return [x, z];
  };
  m.grid(fine ? 64 : 24, fine ? 70 : 24, (u, v) => {
    const [x, z] = spot(u, v);
    return [x, groundAt(x, z) + (fine ? .28 : 1.3), z];
  }, (u, v) => {
    const [x, z] = spot(u, v);
    let churn = 0;
    for (const [fx, fz, k] of feet) churn = Math.max(churn, k * Math.exp(-Math.hypot(x - fx, (z - fz) * .75) / 7.5));
    return [.1, churn, ease(0, 9, wall(z) - Math.abs(x))];
  }, 95);

  for (let i = 0; i < (fine ? 170 : 40); i++) {
    const side = i % 2 ? 1 : -1, z = -4 + noise(i, 21) * 90, x = side * (30 + noise(i, 22) * 8 + z * .06);
    const r = .25 + noise(i, 23) ** 3 * 1.1;
    m.ellipsoid(x, groundAt(x, z) + r * .25, z, r, r * .62, r * .82, noise(i, 24) > .5 ? 0x4a4842 : 0x2f2e2b, 34, 6);
  }
}

// 一根六棱柱：只出朝着圆谷里的几个面，两头各一个断口。
function column(m, x, z, r, y0, y1, nx, nz, turn, shade, under) {
  const corner = (k) => [Math.cos(turn + k * Math.PI / 3), Math.sin(turn + k * Math.PI / 3)];
  for (let k = 0; k < 6; k++) {
    const [ax, az] = corner(k), [bx, bz] = corner(k + 1);
    if ((ax + bx) * nx + (az + bz) * nz < -.7) continue;
    m.grid(1, 1, (s, t) => [x + r * (bx + (ax - bx) * s), mix(y0, y1, t), z + r * (bz + (az - bz) * s)],
      (s, t) => shade.map((c) => c * (under ? .9 + .16 * t : .62 + .46 * t)), 85);
  }
  for (const [y, side] of under ? [[y1, 1], [y0, -1]] : [[y1, 1]]) {
    m.grid(6, 1, (s, t) => {
      const a = turn + side * s * Math.PI * 2;
      return [x + r * t * Math.cos(a), y + side * .07 * (1 - t), z + r * t * Math.sin(a)];
    }, () => shade.map((c) => c * (side > 0 ? 1.1 : .42)), 85);
  }
}

// 斯瓦蒂瀑布：半圆的柱状玄武岩崖，上段的柱子断了脚悬在外面，水从正中的缺口落下。
// 崩落的断柱：长轴任意倒向的六棱柱，端面不齐。
function chunk(m, x, y, z, r, len, yaw, pitch, turn, shade) {
  const d = [Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch)];
  const a = [-Math.sin(yaw), 0, Math.cos(yaw)];
  const b = [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]];
  const at = (k, end) => {
    const c = Math.cos(turn + k * Math.PI / 3) * r, q = Math.sin(turn + k * Math.PI / 3) * r;
    const along = len * end * (.5 + .14 * Math.sin((k % 6) * 2.4 + turn * 7 + end));
    return [x + d[0] * along + a[0] * c + b[0] * q, y + d[1] * along + a[1] * c + b[1] * q, z + d[2] * along + a[2] * c + b[2] * q];
  };
  const lerp = (p, q, t) => p.map((v, i) => mix(v, q[i], t));
  for (let k = 0; k < 6; k++) {
    m.grid(1, 1, (u, v) => lerp(lerp(at(k + 1, -1), at(k, -1), u), lerp(at(k + 1, 1), at(k, 1), u), v), () => shade, 85);
  }
  for (const end of [-1, 1]) {
    m.grid(6, 1, (u, v) => lerp([x + d[0] * len * .5 * end, y + d[1] * len * .5 * end, z + d[2] * len * .5 * end],
      at((end > 0 ? u : 1 - u) * 6, end), v), () => shade.map((c) => c * 1.14), 85);
  }
}
export function svartifoss(m, s, fine, groundAt) {
  const h = s.size.height_m;
  const path = curve([[-30, 44], [-27, 20], [-22, 3], [-13, -7], [0, -10.5], [13, -7], [21, 2], [26, 18], [31, 42]]);
  const pitch = fine ? .62 : 1.6, n = Math.floor(path.span / pitch);
  const at = (u) => {
    const [x, z] = path(u), [x0, z0] = path(u - .006), [x1, z1] = path(u + .006);
    const len = Math.max(.001, Math.hypot(x1 - x0, z1 - z0));
    return [x, z, -(z1 - z0) / len, (x1 - x0) / len];
  };
  const rim = (u) => {
    const [x] = at(u);
    return mix(h - .4 + 2 * fbm(u * 8, 4) + 1.1 * fbm(u * 29, 6) + 1.2 * ease(8, 26, Math.abs(x)), h - .3, 1 - ease(1.4, 5, Math.abs(x))) -
      13 * (1 - ease(0, .3, Math.min(u, 1 - u)));
  };
  // 悬挑段的下沿：瀑布两侧高、往外越压越低。
  const hang = (u) => h * (.46 + .16 * fbm(u * 7, 9)) + 2 * ease(10, 2, Math.abs(at(u)[0]));
  const jut = (u) => 1.5 + 1.9 * (fbm(u * 13, 2) * .5 + .5);
  // 挑檐的下缘分成几段拱。
  const arc = (u) => Math.sqrt(Math.max(0, 1 - (((u * 5.3 + .35 * fbm(u * 5, 21)) % 1) * 2 - 1) ** 2));
  for (let i = 0; i < n; i++) {
    const u = (i + .5) / n, [x, z, nx, nz] = at(u), foot = groundAt(x, z) - 2;
    const top = rim(u), turn = Math.atan2(nz, nx) + Math.PI / 6 + .5 * (noise(i, 31) - .5);
    const tone = (k) => {
      const g = .18 + .17 * noise(i + k * 977, 32), warm = noise(i + k * 977, 33) ** 2;
      return [g * (1 + .34 * warm), g * (1 + .15 * warm), g];
    };
    const r = pitch * .6, bundle = Math.floor(i / 3);
    // 下段退在里面，上段挑出两排。
    column(m, x - nx * 2.1, z - nz * 2.1, r, foot, Math.min(top, hang(u) + 1.5), nx, nz, turn, tone(0).map((c) => c * 1.05), false);
    const out = jut(u) + .8 * noise(i, 34);
    const low = hang(u) + 4.5 * (noise(bundle, 35) - .5) + 3.4 * (noise(i, 48) - .5) ** 3 * 4 + 1.6 * (noise(i, 49) - .5) +
      5.5 * (arc(u) - .55) * ease(3, 8, Math.abs(x));
    const mid = mix(low, top, .42 + .2 * noise(i, 36));
    if (top - low > 1.5 && Math.abs(x) > 2.4) {
      column(m, x + nx * (out - 1), z + nz * (out - 1), r, mid - .5, top - .4 * noise(i, 37), nx, nz, turn, tone(1).map((c) => c * .72), false);
      column(m, x + nx * out * .72, z + nz * out * .72, r * .94, low, mid + .4, nx, nz, turn, tone(2).map((c) => c * .9), true);
      if (i % 2) column(m, x + nx * out * 1.25, z + nz * out * 1.25, r * .9, low + 1.1 + 3 * noise(i, 38), mid - .3 + noise(i, 39), nx, nz, turn, tone(3).map((c) => c * .85), true);
    }
  }
  // 最上面一层向外挑的短柱檐：长短参差，下缘拱成一段段弧，颜色更黑。
  for (let i = 0; i < Math.floor(n * 1.6); i++) {
    const u = (i + .5) / Math.floor(n * 1.6), [x, z, nx, nz] = at(u);
    if (Math.abs(x) < 2.6 || u < .08 || u > .92) continue;
    const top = rim(u) - .25 - .5 * noise(i, 39), arch = arc(u);
    const low = top - (7.2 - 4.6 * arch + 2.4 * (noise(i, 40) - .5) + (noise(i, 51) > .86 ? 1.8 : 0)) * ease(2.6, 6, Math.abs(x));
    const out = jut(u) + 1 + .55 * noise(i, 52) + .9 * (1 - arch), turn = Math.atan2(nz, nx) + Math.PI / 6 + .6 * (noise(i, 53) - .5);
    const g = .10 + .09 * noise(i, 54) ** 2, warm = noise(i, 55) ** 3;
    column(m, x + nx * out, z + nz * out, pitch * (.42 + .2 * noise(i, 56)), Math.min(low, top - .8), top, nx, nz, turn, [g * (1 + .3 * warm), g * (1 + .1 * warm), g], true);
  }
  m.grid(fine ? 150 : 44, 8, (u, v) => {
    const [x, z, nx, nz] = at(.01 + .98 * u), foot = groundAt(x, z) - 2, low = hang(u) + 1, top = rim(u) - .9;
    const y = v < .5 ? mix(foot, low, v * 2) : mix(low, top, v * 2 - 1);
    const off = v < .5 ? -2.3 : -.5;
    return [x + nx * off, y, z + nz * off];
  }, (u, v) => [.17, .15, .125], 85);
  // 崖顶：厚草皮从柱头上垂下来一截，往后隆成缓坡再接回山体。
  const turf = (u, v) => {
    const [x, z, nx, nz] = at(u), back = 13 * v * v;
    const lump = .9 * fbm(u * 41, v * 5 + 3) + .45 * fbm(u * 113, v * 11);
    // 前沿盖住挑出来的柱头。
    const front = mix(jut(u) + 2.3, -.4, ease(.12, .55, v)) - back;
    const px = x + nx * front, pz = z + nz * front;
    const crest = rim(u) + (2.6 + 1.3 * fbm(u * 9, 13)) * Math.sin(Math.min(1, v * 1.35) * Math.PI / 2) * ease(1.5, 7, Math.abs(x));
    const y = v === 0 ? rim(u) - .7 - 1.2 * Math.max(0, fbm(u * 37, 17)) * ease(2, 6, Math.abs(x)) : mix(crest + lump, groundAt(px, pz) - .4, ease(.62, 1, v));
    return [px, y, pz];
  };
  m.grid(fine ? 160 : 44, fine ? 14 : 6, turf, () => [1, 1, 0], 81);
  // 两侧和崖顶的桦树灌丛：一丛是几百片朝向随机的小叶。
  const leaf = [0x4c6422, 0x61782a, 0x768a32, 0x8c9a3c];
  const shrub = (cx, cy, cz, rx, ry, seed, tones = leaf) => {
    const count = fine ? Math.round(300 * rx) : Math.round(60 * rx), size = fine ? .145 : .34;
    // 叶丛里垫一团暗绿的芯，看过去不透底。
    if (tones === leaf) for (let k = 0; k < (fine ? 70 * rx : 0); k++) {
      const a = noise(seed + k, 67) * 6.283, q = .6 * noise(seed + k, 68) ** .5, c = noise(seed + k, 69) * 1.3 - .7;
      const px = cx + Math.cos(a) * q * rx, py = cy + c * ry * .8, pz = cz + Math.sin(a) * q * rx;
      const ax = Math.cos(a * 3) * size * 1.3, az = Math.sin(a * 3) * size * 1.3;
      m.grid(1, 1, (i, j) => [px + (i - .5) * ax - (j - .5) * az, py + (j - .5) * size * 2.4, pz + (i - .5) * az + (j - .5) * ax], 0x34431a, 10);
    }
    for (let k = 0; k < count; k++) {
      const a = noise(seed + k, 61) * Math.PI * 2, c = noise(seed + k, 62) * 2 - 1, d = .45 + .55 * noise(seed + k, 63) ** .4;
      const q = Math.sqrt(1 - c * c) * d;
      const px = cx + Math.cos(a) * q * rx, py = cy + c * d * ry, pz = cz + Math.sin(a) * q * rx;
      const t = noise(seed + k, 64) * 6.283, tilt = noise(seed + k, 65) - .5;
      const ax = Math.cos(t) * size, az = Math.sin(t) * size;
      m.grid(1, 1, (i, j) => [px + (i - .5) * ax - (j - .5) * az, py + (j - .5) * size * tilt * 2 + (i - .5) * size * .5,
        pz + (i - .5) * az + (j - .5) * ax], tones[Math.min(3, Math.floor((c + 1) * 1.3 + noise(seed + k, 66) * 1.6))], 10);
    }
  };
  // 前沿挂着的苔草和矮枝，打散草皮的下缘。
  const moss = [0x3f4a1c, 0x55561f, 0x6b6526, 0x6f7a2c];
  for (let i = 0; i < (fine ? 150 : 44); i++) {
    const u = .06 + .88 * ((i + noise(i, 81)) / (fine ? 150 : 44)), [x, y, z] = turf(u, .04 + .2 * noise(i, 82) ** 2);
    if (Math.abs(x) < 3.2) continue;
    const rx = .35 + .6 * noise(i, 83);
    shrub(x, y - .35 * noise(i, 84), z, rx, rx * (.6 + .7 * noise(i, 85)), 140000 + i * 977, moss);
  }
  for (let i = 0; i < (fine ? 58 : 26); i++) {
    const side = i % 2 ? 1 : -1, z = -1 + noise(i, 71) * 40;
    const x = side * (8 + 3 * ease(0, 30, z) + noise(i, 72) ** 1.5 * 12 - (side > 0 ? 2 : 0)) - z * .14;
    const rx = .9 + noise(i, 73) * 1.5, ry = rx * (.7 + .4 * noise(i, 74));
    shrub(x, groundAt(x, z) + ry * .75, z, rx, ry, 1000 + i * 977);
  }
  // 溪两边靠前的矮灌，把近处的坡填满。
  for (let i = 0; i < (fine ? 34 : 12); i++) {
    const side = i % 2 ? 1 : -1, z = 8 + noise(i, 78) * 34, x = side * (6.5 + noise(i, 79) * 9) - z * .14 + 1.5 * side;
    const rx = .6 + noise(i, 80) * .9;
    shrub(x, groundAt(x, z) + rx * .4, z, rx, rx * .7, 210000 + i * 977);
  }
  for (let i = 0; i < (fine ? 46 : 16); i++) {
    const u = .08 + .84 * noise(i, 75), v = .22 + .4 * noise(i, 76), [x, y, z] = turf(u, v);
    if (Math.abs(x) < 4) continue;
    const rx = .7 + noise(i, 77);
    shrub(x, y + rx * .4, z, rx, rx * .65, 70000 + i * 977);
  }
  sheet(m, (u) => {
    const x = (u - .5) * 3.4;
    return [x, h - .2 + .15 * fbm(u * 7, 2), -8.6 + .3 * fbm(u * 5, 8), 0, 1];
  }, { drop: h - .6, fine, throwOut: 2.2, spread: .28, volume: 1.05 });
  boil(m, 0, -4.8, 5.5, 4, groundAt(0, -5) + .45, fine);
  m.grid(18, 8, (u, v) => {
    const a = u * Math.PI * 2, x = Math.cos(a) * 9 * v, z = -3 + Math.sin(a) * 6.5 * v;
    return [x, groundAt(x, z) + .12, z];
  }, 0x789094, 94);
  creek(m, groundAt, { from: 2, reach: 64, fine, calm: .85, center: (z) => -z * .14 + 2.4 * Math.sin(z * .13), width: (z) => 4.2 + Math.sin(z * .3) });
  // 崩下来的断柱碎块堆在崖脚和溪里：大的半埋着横躺，小的填缝。
  for (let i = 0; i < (fine ? 900 : 170); i++) {
    const near = i % 5 < 3, side = i % 2 ? 1 : -1, z = -6 + noise(i, 41) ** 1.2 * 52;
    const creekX = -z * .14 + 2.4 * Math.sin(z * .13);
    const x = near ? creekX + side * (1.7 + noise(i, 42) ** 1.5 * 8) : -z * .14 + side * (3 + noise(i, 42) * 16);
    const r = .12 + noise(i, 43) ** 3 * (near ? .5 : .4), len = r * (1.6 + 2.6 * noise(i, 45));
    const g = .17 + .15 * noise(i, 44), warm = noise(i, 46) ** 2;
    chunk(m, x, groundAt(x, z) + r * (.35 + .5 * noise(i, 47)), z, r, len, noise(i, 48) * 6.283, (noise(i, 49) - .5) * .9,
      noise(i, 50) * 6.283, [g * (1 + .16 * warm), g * (1 + .07 * warm), g * .96]);
  }
}

// 急流一段：沿 z 的若干断面 [z, 左岸, 右岸]，水面从 level 起顺着几道不齐的小坎一级级跌下去。
// steps 是 [坎的位置(x), 落差]；顶点色的绿分量是翻白的程度，蓝分量是退成缓水的程度。
function rapids(m, fine, rows, level, steps, ends, calm) {
  const at = (v) => {
    const t = v * (rows.length - 1), j = Math.min(rows.length - 2, Math.floor(t)), k = t - j;
    return rows[j].map((value, i) => mix(value, rows[j + 1][i], k));
  };
  const point = (u, v) => {
    const [z, left, right] = at(v), edge = (.5 - u) * 2;
    // 两岸进进出出，咬着岸石走。
    const x = mix(left, right, u) + ease(.72, 1, Math.abs(edge)) * (9 * fbm(v * 17, edge > 0 ? 3 : 7) + 3 * fbm(v * 61, edge > 0 ? 9 : 4));
    const zz = ends ? mix(ends[0](x), ends[1](x), v) : z;
    let y = level + .55 * fbm(x * .13, zz * .11) + .25 * fbm(x * .41, zz * .37), foam = 0;
    for (const [where, drop] of steps) {
      // 坎沿碎成一截截：有的地方陡着跌，有的地方摊成斜坡，白水拖得长短不一。
      const past = zz - where(x) - 5 * fbm(x * .19, drop * 7) - 2.2 * fbm(x * .61, drop * 5);
      const loose = Math.max(0, Math.min(1, .5 + 1.3 * fbm(x * .083, drop * 9 + 3)));
      y -= drop * ease(-1.5 * loose, 2 + 8 * loose, past);
      foam = Math.max(foam, ease(-1 - 2 * loose, .8 + 3 * loose, past) * (1 - ease(2 + 3 * loose, 9 + 14 * loose, past)) * (1 - .45 * loose));
    }
    return [x, y, zz, foam];
  };
  m.grid(fine ? 96 : 30, fine ? (rows.length - 1) * 26 : (rows.length - 1) * 8, (u, v) => point(u, v).slice(0, 3),
    (u, v) => [0, point(u, v)[3], calm ? calm(v) : 0], 96);
}

// 上层一道斜坎，下层横着跌进窄缝：水从视线里消失，缝口起雾。高程里的缝和对面台地见 tools/heroes/carve_gullfoss.py。
export function gullfoss(m, s, fine, groundAt) {
  const top = 31, middle = 20, floor = .8;
  const step = (x) => -52 + .38 * x + 9 * fbm(x * .045, 3) + 4.5 * fbm(x * .16, 4) + 2.4 * fbm(x * .43, 6);
  const lip = (x) => .06 * x + 1.2 + 5 * fbm(x * .05, 9) + 3 * fbm(x * .2, 2) + 1.6 * fbm(x * .51, 7);
  // 上游两道矮坎，中间一段两道；末端正好落到两级瀑唇的高度。
  const ridge = (z0, slant, seed) => (x) => z0 + slant * x + 6 * fbm(x * .045, seed) + 2.5 * fbm(x * .17, seed + 1);
  rapids(m, fine, [[-190, -124, 42], [-150, -112, 48], [-95, -96, 62], [-52, -74, 68]], top + 3.4,
    [[ridge(-118, .28, 11), 1.6], [ridge(-84, .36, 13), 1.8]], [(x) => -190 + .1 * x, step], (v) => 1 - ease(.05, .55, v));
  rapids(m, fine, [[-52, -74, 66], [-26, -70, 66], [0, -64, 64]], middle + 2.4,
    [[ridge(-36, .3, 17), 1.2], [ridge(-17, .14, 19), 1.2]], [(x) => step(x) + 2, lip]);
  sheet(m, (u) => {
    const x = mix(-74, 68, u);
    return [x, top, step(x)];
  }, { drop: top - middle - .1, fine, layers: 2, throwOut: 4.5, spread: .02, silt: .3, volume: 1.35, width: 3 });
  sheet(m, (u) => {
    const x = mix(-61, 64, u);
    return [x, middle + .05, lip(x)];
  }, { drop: middle - floor, fine, throwOut: 6, spread: .03, silt: .25, volume: 1.5, width: 3 });
  // 缝底和向下游拐出去的水。
  rapids(m, fine, [[0, -68, 90], [23, -68, 90]], floor, [], [(x) => lip(x) - 1, (x) => lip(x) + 22]);
  rapids(m, fine, [[20, 52, 90], [55, 58, 96], [86, 66, 104]], floor - .2, []);
  boil(m, -2, 8, 60, 8, floor + .6, fine);
  // 缝的对壁、两端和瀑唇下的崖面是同一条折线。
  const out = (x, z, y, ox, oz, skirt = 1) => [x, z, y, ox, oz, 0, skirt];
  cliff(m, groundAt, [
    out(86, 90, 25, 58, 94), out(66, 42, 25, 36, 100), out(52, 24, 24.5, 34, 115),
    out(30, 22.5, 24, 24, 128), out(0, 21, 23.6, 0, 130), out(-30, 20, 24, -30, 128), out(-56, 19, 26, -68, 112),
    out(-69, 8, 30, -100, 12), out(-64, -4, middle + 1, -84, -16), out(-42, -5, middle - .6, -42, -16, 0),
    out(0, -3, middle - .6, 0, -14, 0), out(40, 0, middle - .6, 40, -12, 0), out(68, 2, middle, 70, -12, 0),
    out(84, 12, 30, 112, 2), out(98, 42, 33, 130, 36), out(112, 90, 32, 146, 86),
  ], { fine, seed: 79, fall: 12, wall: 87, ledge: .9, scale: .55, hump: 0, plunge: 8, capTint: [1, .6, 0] });
  // 瀑唇上劈开水流的黑石墩。
  for (const [x, z, rx, rz, y, seed, base] of [[-16, lip(-16) - 3, 6, 4, middle + 2.6, 51, middle - 6],
    [-7, lip(-7) - 6, 3, 2.5, middle + 1.4, 53, middle - 4], [18, step(18) - 2, 4, 3, top + 1.6, 57, middle - 1],
    [-44, step(-44) - 1, 3, 2.6, top + 1, 59, middle - 1]]) crag(m, groundAt, fine, x, z, rx, rz, y, seed, .25, base);
  if (fine) trail(m, groundAt, [[-97, 92], [-90, 52], [-76, 36], [-52, 30], [-10, 31], [28, 33], [46, 42], [52, 70], [62, 120]], { width: 3, rail: 1 });
  // 两级瀑唇上和两岸水边咬进来的岩头。
  for (let i = 0; i < 26; i++) {
    const upper = i % 2, x = upper ? -70 + noise(i, 87) * 130 : -60 + noise(i, 87) * 120, side = i % 6 < 2;
    const at = side ? (i % 12 < 6 ? -66 : 63) + 4 * noise(i, 88) : x;
    const z = side ? -48 + noise(i, 89) * 44 : (upper ? step(x) : lip(x)) - 1.5;
    const y = (upper && !side ? top : middle) + .4 + 1.3 * noise(i, 90) ** 2, r = side ? 2.2 + 2 * noise(i, 91) : .9 + 1.8 * noise(i, 91) ** 2;
    crag(m, groundAt, fine, at, z, r, r * (.7 + .5 * noise(i, 92)), y, i * 5 + 61, .2, y - 5);
  }
  // 缝口两岸的落石。
  for (let i = 0; i < (fine ? 420 : 90); i++) {
    const far = i % 3 > 0, x = -60 + noise(i, 81) * 108;
    const z = far ? 24 + noise(i, 82) ** 2 * 26 : lip(x) + 19 - noise(i, 82) * 3;
    const r = .25 + noise(i, 83) ** 3 * 1.4, tone = Math.round(180 + 60 * noise(i, 84));
    m.ellipsoid(x, (far ? groundAt(x, z) : floor) + r * .2, z, r * (1 + noise(i, 85)), r * (.5 + .4 * noise(i, 86)), r, tone * 65536, 87, 5);
  }
}
