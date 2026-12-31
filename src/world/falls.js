import { fellPool } from './hero-kirkjufell.js';
import { noise } from './site-mesh.js';
import { canyon, canyonBank } from './falls-floor.js';
export { canyon };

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
export function cliff(m, groundAt, points, { fine, seed = 0, fall = 13, ledge = 1, scale = 1, wall = 80, cap = 81, undercut = [.18, .82], hump = 1, plunge = 0, capTint = [1, 1, 0], join }) {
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
    if (!v) return [x, y, z];
    const ground = groundAt(x, z);
    return [x, join ? join(x, z, y, ground, v) : v < 1 ? Math.max(y, ground + .5) : y - .15, z];
  }, () => capTint, cap);
  return { path, face };
}

// 贴地的砂石步道，可在一侧立木桩和绳。
export function trail(m, groundAt, points, { width = 2.6, rail = 0, lift = .16, fine = true } = {}) {
  const path = curve(points), n = Math.ceil(path.span / 1.1);
  const at = (u, side) => {
    const [x, z] = path(u), [x0, z0] = path(u - .004), [x1, z1] = path(u + .004);
    const len = Math.max(.001, Math.hypot(x1 - x0, z1 - z0));
    const px = x - (z1 - z0) / len * side, pz = z + (x1 - x0) / len * side;
    return [px, groundAt(px, pz) + lift, pz];
  };
  m.grid(n, 3, (u, v) => at(u, (v - .5) * width * (1 + .2 * fbm(u * path.span * .2, v * 3))), 0x5f574a, 10);
  if (!rail) return;
  const posts = Math.max(1, Math.floor(path.span / 3.2));
  const post = u => at(u, rail * (width * .5 + .25));
  // 陡岸上的下一根桩可能低六米。绳索中点靠地或离地太远时，在坡折处补桩。
  const links = [post(0)];
  for (let i = 1; i <= posts; i++) {
    const a = links.at(-1), b = post(i / posts), mid = post((i - .5) / posts);
    if (Math.abs(mid[1] - (a[1] + b[1]) * .5) > .22 || Math.abs(b[1] - a[1]) > 2.6) links.push(mid);
    links.push(b);
  }
  for (let i = 0; i < links.length; i++) {
    const [x, y, z] = links[i];
    if (fine) {
      // 立木的深浅顺纹路走。桩头削斜，绳索从下面的金属箍穿过。
      const face = (side, u, r) => side < 2 ? [r * (2 * u - 1), side ? r : -r] : [side > 2 ? r : -r, r * (2 * u - 1)];
      for (let side = 0; side < 4; side++) {
        m.grid(4, 1, (u, v) => {
          const [dx, dz] = face(side, u, .071);
          return [x + dx, y + v * 1.3 - .30, z + dz];
        }, (u, v) => {
          const shade = .71 + .28 * noise(i * 19 + side * 5 + u * 4, 77) + .12 * v;
          return [.39 * shade, .33 * shade, .25 * shade];
        });
        m.grid(1, 1, (u, v) => {
          const [dx, dz] = face(side, u, .071 - v * .024);
          return [x + dx, y + 1 + .036 * v, z + dz];
        }, 0x9c805e);
      }
      m.grid(1, 1, (u, v) => [x + .094 * (u - .5), y + 1.036, z + .094 * (v - .5)], 0xac946e, 1);
      m.box(x, y + .806, z, .156, .084, .156, 0x5e5e54, 3);
    } else m.box(x, y - .3, z, .14, 1.34, .14, 0x726148);
    if (!i) continue;
    m.barrier(links[i - 1], links[i], -.3, 1.036, 'post', .071);
    const [a, b, c] = links[i - 1];
    const span = Math.hypot(x - a, z - c) || 1;
    m.grid(3, fine ? 4 : 2, (u, v) => {
      const angle = u * 2 * Math.PI, r = .026 * Math.cos(angle) / span;
      const h = .846 + .026 * Math.sin(angle) - span * .137 * v * (1 - v);
      return [mix(a, x, v) + (z - c) * r, mix(b, y, v) + h, mix(c, z, v) - (x - a) * r];
    }, 0x9b8f76, 3);
  }
}

// 崖脚的草坡：从崖面低处缓缓搭到地面，离水帘近的地方让开。
export function apron(m, face, groundAt, { from, to, height, reach, clear, seed = 0, fine, surface = 81 }) {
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
  }, () => [1, 1, 0], surface);
}

// 水帘：每层一张网，u 沿瀑唇，v 自上而下。颜色三个分量存落差、出水厚度和泥沙。
export function sheet(m, lip, { drop, layers = 3, fine, throwOut = 2.4, spread = .12, silt = 0, volume = 1, width = 1 }) {
  const cols = Math.round((fine ? 30 : 10) * width), rim = [];
  const span = lip(1)[0] - lip(0)[0];
  // 同一道瀑唇的深槽供给厚水柱，外层薄水在柱间露出空隙。各层共用槽位。
  const streams = Array.from({ length: cols + 1 }, (_, i) => {
    const t = i / cols * width;
    return ease(-.48, .42, fbm(t * 8.4, 31) + .38 * fbm(t * 18, 13));
  });
  for (let k = 0; k < layers; k++) {
    m.grid(cols, fine ? 18 : 8, (u, v) => {
      const i = Math.round(u * cols), flow = streams[i];
      const [x, y, z, nx = 0, nz = 1] = rim[i] ??= lip(u);
      const tau = Math.sqrt(v), q = 2 * u - 1;
      const out = throwOut * tau * (.75 + .43 * flow) + k * (.18 + v * (.62 + flow)) + .44 * fbm(u * 7 + k * 3, v * 1.6);
      const side = q * span * .5 * spread * v * (1 + .3 * k) + Math.min(.9, Math.abs(span) * .05) * v * fbm(u * 4, 9 + 2 * v);
      return [x + nx * out + side * nz, y - drop * v + .12, z + nz * out - side * nx];
    }, (u) => {
      const flow = streams[Math.round(u * cols)];
      return [drop / 128, volume * (1 - .16 * k) * mix(k ? .27 : .62, 1.15, flow), silt];
    }, 90 + k);
  }
  return m;
}

// 落水处的翻滚白沫，贴着水面向外散。
export function boil(m, x, z, rx, rz, level, fine) {
  m.grid(fine ? 28 : 12, 6, (u, v) => {
    // 只在落水区翻涌，中心闭合，外缘落回潭面。
    const a = u * Math.PI * 2, rim = .085 * Math.sin(a * 3) + .052 * Math.sin(a * 7 + 2);
    const r = v * (1 + v * rim), crest = (1 - v) ** 2 * (1 + .55 * Math.sin(a * 5) * Math.min(1, 4 * v));
    return [x + Math.cos(a) * rx * r, level + .5 * crest, z + Math.sin(a) * rz * r];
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

// 崖面上的观景梯。先求每段的首尾标高，然后把踏步接成连续梯段。
// 逐级向崖壁投影会在玄武岩层的断口处把相邻两级拉开几米。
function stair(m, face, grade, fine) {
  const find = (x, v, reach = 2.35) => {
    let lo = .5, hi = 1;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (face(mid, v)[0] < x) lo = mid; else hi = mid;
    }
    const p = face(lo, v), c = p[7];
    const anchor = face(lo, v - .046);
    return [p[0] + c.nx * reach, p[1] + .5, p[2] + c.nz * reach,
      [anchor[0] - c.nx * 1.75, anchor[1], anchor[2] - c.nz * 1.75]];
  };
  // 路旁的草坡高出地表数米，底段绕过坡脚与砂石路共用端点。
  const x = 66, z = 92, low = grade(x, z) + .16;
  const start = find(76, .20);
  start[2] += 2;
  const knots = [
    [x, low, z], [70.5, mix(low, start[1], .6), 84], start,
    find(70, .34), find(65, .42), find(60, .50), find(56, .61, 8.7),
    find(52, .72), find(47.5, .79), find(43, .86), find(38.5, .93), find(34, 1),
  ];
  // 顶部挑台用底面接住草坡，草皮不会冒到踏面上。
  knots.at(-1)[1] += .28;
  // 每两段设水平休息台。中段的转角伸出陡壁，斜撑下端锚进崖体。
  const sections = [];
  for (let i = 0; i < knots.length; i++) {
    const [a, h, b, anchor] = knots[i], last = i === knots.length - 1;
    const p = knots[Math.max(0, i - 1)], q = knots[last ? i : i + 1];
    const len = Math.hypot(q[0] - p[0], q[2] - p[2]);
    const tx = (q[0] - p[0]) / len, tz = (q[2] - p[2]) / len;
    const section = (d, w) => sections.push({ x: a + tx * d, z: b + tz * d, h, nx: -tz * w, nz: tx * w });
    if (last) { section(0, 1.75); section(4.5, 2.5); }
    else if (i > 1 && i % 2) { section(-.75, 1.41); section(.75, 1.41); }
    else section(0, .94);
    if (anchor) {
      const edge = sections.at(-1);
      m.grid(4, 1, (u, v) => {
        const d = u === .5 || u === .75 ? .09 : -.09;
        return [
          mix(edge.x - edge.nx, anchor[0], v) + tx * d,
          mix(h - .18, anchor[1], v) + (u > 0 && u <= .5 ? .115 : -.115),
          mix(edge.z - edge.nz, anchor[2], v) + tz * d,
        ];
      }, 0x535249, 3);
    }
  }
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1], b = sections[i];
    const rise = b.h - a.h, n = fine ? Math.max(0, Math.ceil(rise / .18)) : 0;
    const at = (t, side, dy) => [
      mix(a.x, b.x, t) + mix(a.nx, b.nx, t) * side,
      mix(a.h, b.h, t) + dy,
      mix(a.z, b.z, t) + mix(a.nz, b.nz, t) * side,
    ];
    if (n) m.grid(1, 2 * n, (u, v) => {
      const row = Math.round(v * n * 2);
      return at(Math.floor(row / 2) / n, 2 * u - 1, (row % 2) * rise / n);
    }, 0x90836c, 1);
    else m.grid(1, 1, (u, v) => at(v, 2 * u - 1, 0), 0x8d8575, 1);
    m.grid(1, 1, (u, v) => at(v, 2 * u - 1, -.28), 0x59534d);
    const posts = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2);
    for (const side of [-1, 1]) {
      m.barrier(at(0, side, 0), at(1, side, 0), -.28, 1.165);
      m.grid(1, 1, (u, v) => at(v, side, -.28 + u * .47), 0x4d4d49, 3);
      m.grid(1, 1, (u, v) => at(v, side, 1.06 + u * .105), 0xc8c3ad, 3);
      if (!fine) m.box(...at(0, side, -.27), .11, 1.43, .11, 0x676966, 3);
      else {
        m.grid(1, 1, (u, v) => at(v, side, .58 + u * .064), 0x8a8c82, 3);
        for (let j = 0; j < posts; j++) m.box(...at(j / posts, side, -.27), .086, 1.43, .086, 0x676966, 3);
      }
    }
  }
  const deck = sections.at(-1);
  const end = (u, h) => [deck.x + deck.nx * u, deck.h + h, deck.z + deck.nz * u];
  m.barrier(end(-1, 0), end(1, 0), -.28, 1.165);
  for (const [h, w] of [[-.28, .31], [.58, .064], [1.06, .105]])
    m.grid(1, 1, (u, v) => end(2 * u - 1, h + w * v), 0x828681, 3);
  for (let i = -2; i <= 2; i++) m.box(...end(i / 2, -.27), .10, 1.43, .10, 0x626563, 3);
  return [x, z];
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
  // 草皮在最后一段埋入实测山坡，边缘随天然冲沟起伏。
  const join = (x, z, y, g, v) => {
    const fade = ease(.52 + .21 * fbm(x * .04, z * .03), 1, v);
    return mix(Math.max(y, g + .44), g - 2.1, fade);
  };
  const { face } = cliff(m, groundAt, [...left, ...right], {
    fine, seed: 11, wall: 88, ledge: .7, cap: 81.15, capTint: [1, .78, 0], join,
  });
  apron(m, face, groundAt, { from: .03, to: .97, height: 9, reach: 15, clear: 24, seed: 9, fine, surface: 81.25 });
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
        Math.atan2(c.nx, -c.nz), (noise(seed * 97 + k, 57) - .5) * .35, noise(seed * 97 + k, 58) * 6.283, [g * 1.1, g, g * .82], false, 85.3);
    }
  }
  // 落水到路口这一段是灰色卵石滩。
  m.grid(fine ? 40 : 14, fine ? 60 : 24, (u, v) => {
    const z = -1 + v * 218, half = mix(30, 49, ease(0, 65, z)) * (1 + .17 * fbm(z * .06, u < .5 ? 3 : 8));
    const x = (u - .5) * 2 * half + 8 * ease(30, 110, z) - 4;
    return [x, groundAt(x, z) + (.33 + .14 * fbm(x * .22, z * .26)) * Math.min(1, 8 * Math.min(u, 1 - u), 7 * (1 - v)) - .19, z];
  }, () => [1, 0, 0], 89);
  // 卵石滩两侧的草地直接画到地表，避免遮住贴地的草根和步道。
  for (let i = 0; i < (fine ? 260 : 60); i++) {
    const z = 4 + noise(i, 11) ** 1.3 * 190, x = (noise(i, 12) - .5) * 62 + 21 * ease(96, 178, z);
    const r = .12 + noise(i, 13) ** 4 * (z > 118 ? .18 : .75), tone = noise(i, 14);
    m.ellipsoid(x, groundAt(x, z) + r * .2 + .08, z, r, r * .55, r * .75, tone > .6 ? 0x8d897f : tone > .25 ? 0x66645d : 0x45443f, 10, 5);
  }
  const landing = stair(m, face, groundAt, fine);
  trail(m, groundAt, [[36, 190], [48, 130], landing], { width: 2.2 });
  if (fine) {
    for (let x = 24; x <= 72; x += 3.4) {
      const z = 56 + (x - 24) * .2, y = groundAt(x, z);
      m.barrier([x, y, z], [x + 3.4, groundAt(x + 3.4, z + .68), z + .68], -.2, 1, 'post', .07);
      m.box(x, y - .2, z, .14, 1.2, .14, 0x55432f);
      m.grid(1, 1, (u, v) => [x + u * 3.4, y + .75 + v * .07 + u * (groundAt(x + 3.4, z + .68) - y), z + u * .68], 0x6a5a42);
    }
  }
  sheet(m, (u) => {
    const x = (u - .5) * 32;
    return [x, h + .5 * fbm(u * 6, 2), -.6 + .8 * fbm(u * 5, 8)];
  }, { drop: h - .4, fine, throwOut: 3.2, spread: .15, layers: 2, volume: 1.46 });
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
  const { face } = cliff(m, groundAt, [...left, ...right], { fine, seed: 31, fall: 9, wall: 82, undercut: [.48, .90] });
  apron(m, face, groundAt, { from: .04, to: .96, height: 6.5, reach: 30, clear: 32, seed: 5, fine });
  const lip = (width, shift, back) => (u) => {
    const x = shift + (u - .5) * width;
    return [x, h + .3 * fbm(x * .4, 2), .5 - back + .5 * fbm(x * .3, 8)];
  };
  sheet(m, lip(11, 0, 0), { drop: h - .4, fine, layers: 2, throwOut: 4.4, spread: .48, volume: 1 });
  // 主瀑两侧拖着几缕细水，左边三十米外另有一股。
  sheet(m, lip(2.2, -7.6, .3), { drop: h - .4, fine, layers: 1, throwOut: 2.4, spread: .5, volume: .42 });
  sheet(m, lip(3.6, -31, -1.6), { drop: h - .4, fine, layers: 2, throwOut: 1.8, spread: .42, volume: .68 });
  sheet(m, lip(1.5, -39, -1.8), { drop: h - .4, fine, layers: 1, throwOut: 1.3, spread: .6, volume: .36 });
  trail(m, groundAt, [[-44, 150], [-37, 100], [-34, 62], [-33.5, 34], [-31.5, 15], [-26, 2], [-18, -6], [-8, -9.8], [3, -10.4], [14, -9], [23, -5], [29, 2], [32, 12], [31, 28], [25, 46]], { width: 2.85, lift: .23, rail: 1, fine });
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
    return [x, Math.max(groundAt(x, z) + .1, mix(b + h + .1, groundAt(0, -34) + .2, v)) - 2 * ease(.43, 1, v) - 1.1 * ease(.33, .50, Math.abs(u - .5)), z];
  }, 0x789094, 82);
  fellPool(m, groundAt);
}

export function dettifoss(m, s, fine, groundAt) {
  const b = groundAt(0, 0), h = s.size.height_m, lipY = b + h;
  // 一侧崖线：[沿下游的距离]，从远端走到瀑布脚下。
  const along = [405, 370, 330, 290, 250, 210, 170, 135, 105, 78, 54, 32, 12, -8];
  // 高程中，水线外四米仍是河床，再过十一米才到台地。大弯西侧的露头贴到坡中，
  // 保留谷底和岩壁之间的碎石滩，避免整道岩壁横在实际河床上。
  const wall = (side) => along.map((v, k) => {
    const c = canyon(v), x = c.centre + side * (c.half + canyonBank(v, side) + 1.5 * fbm(k * 2.3, side + 3)), ox = x + side * 24;
    return [x, v, lipY + 1.6 * fbm(k * 1.7, side + 9), ox, v - (v < 0 ? 14 : 0), 0, 3 + 4 * Math.max(0, fbm(k * 1.3, side + 5))];
  });
  const left = wall(-1), right = wall(1).reverse();
  // 瀑布背后的横崖：水就从它的沿上下来。
  const back = [-44, -20, 0, 20, 44].map((x) => [x, -15, lipY - .5, x * 1.15, -34, 0, 0]);
  cliff(m, groundAt, [...left, ...back, ...right], { fine, seed: 71, fall: 30, ledge: .55, wall: 83, cap: 84, hump: 0, plunge: 12 });
  const half = canyon(0).half;
  const lip = (u) => {
    const x = (u - .5) * (half * 2 - 7);
    return [x, lipY + .9 * fbm(x * .09, 2), -9.8 + 5.5 * fbm(x * .03, 8) + 2 * fbm(x * .15, 4)];
  };
  // 冰川急流越过十米宽的高程过渡带，再没入下游水面。上游第一排与内侧水帘共用瀑唇。
  sheet(m, lip, { drop: h + 1.05, fine, throwOut: 17.5, spread: .068, layers: 1, silt: .41, volume: 1.84, width: 2.5 });
  m.grid(fine ? 75 : 25, fine ? 12 : 6, (u, v) => {
    const [lx, ly, lz] = lip(u), x = mix(lx, (u - .5) * 60, v), z = mix(lz + .5 * fbm(u * 7, 0), -88, v);
    // 岸上的地面高过水面时水面埋在地下，不顺着坡爬上台地。
    const height = Math.max(lipY + .1, Math.min(groundAt(x, z) + .3, lipY + .6));
    return [x, mix(ly + .12, height, ease(0, .27, v)), z];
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
    m.ellipsoid(x, groundAt(x, z) + r * .18, z, r, r * (.55 + .35 * noise(i, 96)), r * .85,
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
  const islands = [[3, 26, 4.6, 3, 1.7, 31], [8.5, 28, 2.2, 1.8, 1, 37], [-13, 9, 2.2, 1.6, .9, 41], [-2, 46, 1.6, 1.3, .7, 43]];
  for (const [x, z, rx, rz, top, seed] of islands) {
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
  // 深潭。两边一直伸进崖脚里，不留直边。顶点色依次是礁后尾流、瀑脚翻白、离岸深度。
  const wall = (z) => z < 3 ? mix(27, 33, ease(-13, 3, z)) : z < 28 ? mix(33, 37, ease(3, 28, z)) : z < 64 ? mix(37, 40, ease(28, 64, z)) : mix(40, 44, ease(64, 110, z));
  const spot = (u, v) => {
    const z = mix(-22, 140, v ** 1.25), x = (u - .5) * 2 * (wall(z) + 7);
    return [x, z];
  };
  m.grid(fine ? 64 : 24, fine ? 70 : 24, (u, v) => {
    const [x, z] = spot(u, v);
    // 出潭后河床转陡，十米地形格的对角线会高过双线性高程，左岸最大偏差约 .65 米。
    // 只为下游和两岸留余量，主瀑和潭中礁石沿用原有的吃水深度。
    const edge = ease(16, 32, Math.abs(x));
    const margin = .28 + .12 * edge + ease(17, 62, z) * (.18 + .23 * edge);
    return [x, groundAt(x, z) + (fine ? margin : 1.3), z];
  }, (u, v) => {
    const [x, z] = spot(u, v);
    let churn = 0;
    for (const [fx, fz, k] of feet) churn = Math.max(churn, k * Math.exp(-Math.hypot(x - fx, (z - fz) * .75) / 7.5));
    let wake = 0;
    for (const [cx, cz, rx, rz] of islands) {
      const dz = z - cz;
      if (dz < -rz || dz > 20) continue;
      const side = Math.abs(x - cx) - rx * .82 - dz * .14;
      wake = Math.max(wake, (1 - ease(.2, 2.2 + .08 * dz, Math.abs(side))) * (1 - ease(0, 20, dz)));
    }
    return [wake, churn, ease(0, 9, wall(z) - Math.abs(x))];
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
  // 材质号的小数部分给同一根石柱的各个侧面共用，断块和端面不刻横向节理。
  const joints = 85.01 + .20 * noise(x + 2.1 * z, y0);
  for (let k = 0; k < 6; k++) {
    const [ax, az] = corner(k), [bx, bz] = corner(k + 1);
    if ((ax + bx) * nx + (az + bz) * nz < -.7) continue;
    m.grid(1, 1, (s, t) => [x + r * (bx + (ax - bx) * s), mix(y0, y1, t), z + r * (bz + (az - bz) * s)],
      (s, t) => shade.map((c) => c * (under ? .9 + .16 * t : .62 + .46 * t)), joints);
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
function chunk(m, x, y, z, r, len, yaw, pitch, turn, shade, chipped = false, surface = 85) {
  const d = [Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch)];
  const a = [-Math.sin(yaw), 0, Math.cos(yaw)];
  const b = [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]];
  const at = (k, end, rim = false) => {
    const wear = chipped ? .17 + .10 * Math.sin(k % 6 * 2.7 + turn + end) : 0;
    const radius = rim ? r * (1 - wear) : r;
    const c = Math.cos(turn + k * Math.PI / 3) * radius, q = Math.sin(turn + k * Math.PI / 3) * radius;
    const along = end * (len * (.5 + .14 * Math.sin((k % 6) * 2.4 + turn * 7 + end)) - (rim ? 0 : wear * r));
    return [x + d[0] * along + a[0] * c + b[0] * q, y + d[1] * along + a[1] * c + b[1] * q, z + d[2] * along + a[2] * c + b[2] * q];
  };
  const lerp = (p, q, t) => p.map((v, i) => mix(v, q[i], t));
  for (let k = 0; k < 6; k++) {
    m.grid(1, 1, (u, v) => lerp(lerp(at(k + 1, -1), at(k, -1), u), lerp(at(k + 1, 1), at(k, 1), u), v), () => shade, surface);
  }
  for (const end of [-1, 1]) {
    // 大块的断面先剥落一圈。两个端面各用自己的崩角，长边仍与原六棱柱共边。
    if (chipped) m.grid(6, 1, (u, v) => at((end > 0 ? u : 1 - u) * 6, end, v === 0), () => shade, surface);
    m.grid(6, 1, (u, v) => lerp([x + d[0] * len * .5 * end, y + d[1] * len * .5 * end, z + d[2] * len * .5 * end],
      at((end > 0 ? u : 1 - u) * 6, end, true), v), () => shade.map((c) => c * 1.14), surface);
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
  // 溪边桦丛从根部向外分叉。叶片绕着枝头生长，冬季落叶后还有连到地面的细枝。
  const leaf = [0x4d5f2c, 0x617333, 0x798743, 0x919850];
  const shrub = (cx, cy, cz, rx, ry, seed, tones = leaf) => {
    const size = fine ? .19 : .37;
    const foliage = (x, y, z, k, tint, kind) => {
      const t = noise(k, 64) * 6.283, tilt = noise(k, 65) - .5;
      const w = size * (.71 + .63 * noise(k, 92));
      const ax = Math.cos(t) * w, az = Math.sin(t) * w;
      m.grid(1, 1, (i, j) => [x + (i - .5) * ax - (j - .5) * az,
        y + (j - .5) * w * tilt * 2 + (i - .5) * w * .5, z + (i - .5) * az + (j - .5) * ax], tint, kind);
    };
    if (tones !== leaf) {
      const count = Math.round((fine ? 210 : 52) * rx);
      for (let k = 0; k < count; k++) {
        const a = noise(seed + k, 61) * 6.283, c = noise(seed + k, 62) * 2 - 1;
        const d = .45 + .55 * noise(seed + k, 63) ** .4, q = Math.sqrt(1 - c * c) * d;
        foliage(cx + Math.cos(a) * q * rx, cy + c * d * ry, cz + Math.sin(a) * q * rx, seed + k,
          tones[Math.min(3, Math.floor((c + 1) * 1.3 + noise(seed + k, 66) * 1.6))], 76);
      }
      return;
    }
    const branches = Math.ceil((fine ? 18 : 7) * rx);
    for (let i = 0; i < branches; i++) {
      const k = seed + i * 29, a = i * 2.4 + 5.67 * noise(seed, 64) + .46 * noise(k, 67);
      const dx = Math.cos(a), dz = Math.sin(a), high = noise(k, 68);
      const r = rx * Math.sqrt(1 - high * high) * (.63 + .35 * noise(k, 69));
      const h = ry * (.65 + 1.14 * high);
      const stem = (u, t) => {
        const out = r * (fine ? .795 * t + .41 * Math.max(0, t - .5) : t), w = (u - .5) * (.026 + .011 * rx) * (1 - .81 * t);
        return [cx + dx * out - dz * w, cy - .94 * ry + h * t, cz + dz * out + dx * w];
      };
      m.grid(1, fine ? 2 : 1, stem, i % 3 ? 0x695345 : 0x644f3f, 77);
      for (let j = 0; j < (fine ? 3 : 2); j++) {
        const twig = k + j * 6, row = j ? .32 + j * .19 : 1;
        const [x, y, z] = stem(.5, row);
        const side = (j % 2 ? -1 : 1) * rx * (.12 + .12 * noise(twig, 70));
        const endX = dx * .12 - dz * side, endZ = dz * .12 + dx * side;
        const rise = .12 + ry * (.08 + .13 * noise(twig, 71));
        m.grid(1, 1, (u, t) => {
          const w = (u - .5) * .015 * (1 - .74 * t);
          return [x + endX * t + dx * w, y + rise * t, z + endZ * t + dz * w];
        }, 0x62503e, 77);
        for (let f = 0; f < (fine ? 4 : 2); f++) {
          const t = fine ? .16 + f * .29 : .12 + f * .84;
          const sx = size * (noise(twig + f, 72) - .5), sz = size * (noise(twig + f, 73) - .5);
          const tint = leaf[Math.min(3, Math.floor(row * high * 2 + noise(twig + f, 74) * 2.3))];
          foliage(x + endX * t + sx, y + rise * t, z + endZ * t + sz, twig + f, tint, 75);
        }
      }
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
  }, { drop: h - .18, fine, throwOut: 2.2, spread: .36, volume: 1.05 });
  const pool = groundAt(0, -5) + .12;
  m.grid(18, 8, (u, v) => {
    const a = u * Math.PI * 2, x = Math.cos(a) * 9 * v, z = -3 + Math.sin(a) * 6.5 * v;
    return [x, mix(pool, groundAt(x, z) + .12, ease(.76, 1, v)), z];
  }, 0x789094, 94);
  // 透明水面不写深度，最后画泡沫，让它压在潭面上。
  boil(m, 0, -4.8, 5.5, 4, pool + .012, fine);
  creek(m, groundAt, { from: 2, reach: 64, fine, calm: .85, center: (z) => -z * .14 + 2.4 * Math.sin(z * .13), width: (z) => 4.2 + Math.sin(z * .3) });
  // 崩下来的断柱碎块堆在崖脚和溪里：大的半埋着横躺，小的填缝。
  for (let i = 0; i < (fine ? 900 : 170); i++) {
    const near = i % 5 < 3, side = i % 2 ? 1 : -1, z = -6 + noise(i, 41) ** 1.2 * 52;
    const creekX = -z * .14 + 2.4 * Math.sin(z * .13);
    const x = near ? creekX + side * (1.7 + noise(i, 42) ** 1.5 * 8) : -z * .14 + side * (3 + noise(i, 42) * 16);
    const r = .12 + noise(i, 43) ** 3 * (near ? .5 : .4), len = r * (1.6 + 2.6 * noise(i, 45));
    const g = .17 + .15 * noise(i, 44), warm = noise(i, 46) ** 2;
    chunk(m, x, groundAt(x, z) + r * (.35 + .5 * noise(i, 47)), z, r, len, noise(i, 48) * 6.283, (noise(i, 49) - .5) * .9,
      noise(i, 50) * 6.283, [g * (1 + .16 * warm), g * (1 + .07 * warm), g * .96], fine && r > .24);
  }
}

// 急流一段：沿 z 的若干断面 [z, 左岸, 右岸]，水面从 level 起顺着几道不齐的小坎一级级跌下去。
// steps 是 [坎的位置(x), 落差]。顶点色为离岸距离占河宽的比例、翻白量、退成缓水的程度。
function rapids(m, fine, rows, level, steps, ends, calm, plunge = false) {
  // 把两岸放在同一张沿水流铺开的网格里。直接横移边缘顶点会在急弯处翻面，窄河尤甚。
  const nx = fine ? 96 : 30, nz = (rows.length - 1) * (fine ? 26 : 8);
  let minimum = Infinity, maximum = -Infinity;
  const sections = Array.from({ length: nz + 1 }, (_, i) => {
    const v = i / nz, t = v * (rows.length - 1), j = Math.min(rows.length - 2, Math.floor(t));
    const [z, l, r] = rows[j].map((value, k) => mix(value, rows[j + 1][k], t - j));
    const left = l + 9 * fbm(v * 17, 3) + 3 * fbm(v * 61, 9);
    const right = r + 9 * fbm(v * 17, 7) + 3 * fbm(v * 61, 4);
    minimum = Math.min(minimum, left);
    maximum = Math.max(maximum, right);
    return { z, left, right };
  });
  // 沿一列，坎的位置和坡长是固定的，按列缓存。
  const columns = [];
  const column = (x) => ({
    x, from: ends?.[0](x), to: ends?.[1](x),
    ridges: steps.map(([where, drop]) => ({
      drop,
      start: where(x) + 7 * fbm(x * .12, drop * 7) + 2.7 * fbm(x * .48, drop * 5),
      loose: ease(-.39, .44, fbm(x * .059, drop * 9 + 3) + .3 * fbm(x * .21, drop)),
    })),
  });
  let bank, foam;
  m.grid(nx, nz, (u, v) => {
    const { z, left, right } = sections[Math.round(v * nz)];
    const { x, from, to, ridges } = columns[Math.round(u * nx)] ??= column(mix(minimum, maximum, u));
    const zz = ends ? mix(from, to, v) : z;
    let y = level + .55 * fbm(x * .13, zz * .11) + .25 * fbm(x * .41, zz * .37);
    bank = Math.min(x - left, right - x) / (right - left);
    // 上阶冲击区卷起的水舌向第二道坎逐渐摊平。
    foam = plunge ? 1 - ease(.02, .35 + .24 * fbm(x * .095, 8), v) : 0;
    for (const { start, drop, loose } of ridges) {
      const past = zz - start;
      // 总落差固定，缓坡把同一股水摊开，只有短陡坎下游翻白。
      const span = 2.2 + 10 * loose;
      y -= drop * ease(-.38 * span, .62 * span, past);
      const impact = ease(.095, .43, drop / span);
      foam = Math.max(foam, impact * ease(-.3 * span, .38 * span, past) * (1 - ease(.54 * span, 7 + 8 * impact, past)));
    }
    y += foam * (.46 + 1.52 * fbm(x * .23, zz * .36));
    return [x, y, zz];
  }, (u, v) => [bank, foam, calm ? calm(v) : 0], 96);
}

// 上层一道斜坎，下层横着跌进窄缝：水从视线里消失，缝口起雾。高程里的缝和对面台地见 tools/heroes/carve_gullfoss.py。
export function gullfoss(m, s, fine, groundAt) {
  const top = 31, middle = 20, floor = .8;
  const step = (x) => -52 + .38 * x + 9 * fbm(x * .045, 3) + 4.5 * fbm(x * .16, 4) + 2.4 * fbm(x * .43, 6);
  const lip = (x) => .06 * x + 1.2 + 5 * fbm(x * .05, 9) + 3 * fbm(x * .2, 2) + 1.6 * fbm(x * .51, 7);
  // 上游两道矮坎，中间一段两道；末端正好落到两级瀑唇的高度。
  const ridge = (z0, slant, seed) => (x) => z0 + slant * x + 6 * fbm(x * .045, seed) + 2.5 * fbm(x * .17, seed + 1);
  // 翻白的起点随浅滩斜穿上游。变化沿顺流方向衰减，到瀑唇处仍与水帘逐点吻合。
  const shoal = (x) => -190 + .1 * x + 17 * fbm(x * .036, 25) + 6 * fbm(x * .14, 29);
  rapids(m, fine, [[-190, -124, 42], [-150, -112, 48], [-95, -96, 62], [-52, -74, 68]], top + 3.4,
    [[ridge(-118, .28, 11), 1.6], [ridge(-84, .36, 13), 1.8]], [shoal, step], (v) => 1 - ease(.05, .55, v));
  rapids(m, fine, [[-52, -74, 66], [-26, -70, 66], [0, -64, 64]], middle + 2.4,
    [[ridge(-36, .3, 17), 1.2], [ridge(-17, .14, 19), 1.2]], [(x) => step(x) + 2, lip], null, true);
  sheet(m, (u) => {
    const x = mix(-74, 68, u);
    return [x, top, step(x)];
  }, { drop: top - middle - .1, fine, layers: 1, throwOut: 6.3, spread: .024, silt: .3, volume: 1.58, width: 4 });
  sheet(m, (u) => {
    const x = mix(-61, 64, u);
    return [x, middle + .05, lip(x)];
  }, { drop: middle - floor, fine, layers: 1, throwOut: 7.6, spread: .03, silt: .25, volume: 1.7, width: 4 });
  // 缝底和向下游拐出去的水。
  rapids(m, fine, [[0, -68, 90], [23, -68, 90]], floor, [], [(x) => lip(x) - 1, (x) => lip(x) + 22]);
  rapids(m, fine, [[20, 52, 90], [55, 58, 96], [86, 66, 104]], floor - .2, []);
  boil(m, -2, 8, 60, 8, floor + .6, fine);
  // 缝的对壁、两端和瀑唇下的崖面是同一条折线。
  const out = (x, z, y, ox, oz, skirt = 1) => [x, z, y, ox, oz, 0, skirt];
  // 东岸十米格在 x=85~90 处抬升二十余米。沿坡向内取一段支撑，
  // 让地形三角面跨过双线性地形的凸脊时也不穿出草皮。
  const join = (x, z, y, g, v) => {
    const lip = ease(58, 76, x) * (1 - ease(104, 123, x)) * (1 - ease(22, 51, Math.abs(z - 8)));
    const bank = lip > 0 ? Math.max(0, groundAt(x + 1.9, z - .5) - g) : 0;
    const cover = Math.max(y, g + .50 + lip * (.84 + .87 * bank));
    return mix(cover, g - 1.58, ease(.80, 1, v));
  };
  cliff(m, groundAt, [
    out(86, 90, 25, 58, 94), out(66, 42, 25, 36, 100), out(52, 24, 24.5, 34, 115),
    out(30, 22.5, 24, 24, 128), out(0, 21, 23.6, 0, 130), out(-30, 20, 24, -30, 128), out(-56, 19, 26, -68, 112),
    out(-69, 8, 30, -100, 12), out(-64, -4, middle + 1, -84, -16), out(-42, -5, middle - .6, -42, -16, 0),
    out(0, -3, middle - .6, 0, -14, 0), out(40, 0, middle - .6, 40, -12, 0), out(68, 2, middle, 70, -12, 0),
    out(81, 8, 32, 105, -4), out(84, 16, 34, 114, 9),
    out(89, 28, 30, 121, 23), out(98, 42, 33, 130, 36), out(112, 90, 32, 146, 86),
  ], { fine: false, seed: 79, fall: 12, wall: 87, ledge: .9, scale: .55, hump: 0, plunge: 8, capTint: [1, .6, 0], join });
  // 瀑唇上劈开水流的黑石墩。
  for (const [x, z, rx, rz, y, seed, base] of [[-16, lip(-16) - 3, 6, 4, middle + 2.6, 51, middle - 6],
    [-7, lip(-7) - 6, 3, 2.5, middle + 1.4, 53, middle - 4], [18, step(18) - 2, 4, 3, top + 1.6, 57, middle - 1],
    [-44, step(-44) - 1, 3, 2.6, top + 1, 59, middle - 1]]) crag(m, groundAt, fine, x, z, rx, rz, y, seed, .25, base);
  trail(m, groundAt, [[-97, 92], [-90, 52], [-76, 36], [-52, 30], [-10, 31], [28, 33], [46, 42], [52, 70], [62, 120]], { width: 3, rail: 1, fine });
  // 两级瀑唇上和两岸水边咬进来的岩头。
  for (let i = 0; i < 26; i++) {
    const upper = i % 2, x = upper ? -70 + noise(i, 87) * 130 : -60 + noise(i, 87) * 120, side = i % 6 < 2;
    const at = side ? (i % 12 < 6 ? -66 : 63) + 4 * noise(i, 88) : x;
    const z = side ? -48 + noise(i, 89) * 44 : (upper ? step(x) : lip(x)) - 1.5;
    const y = (upper && !side ? top : middle) + .4 + 1.3 * noise(i, 90) ** 2, r = side ? 2.2 + 2 * noise(i, 91) : .9 + 1.8 * noise(i, 91) ** 2;
    crag(m, groundAt, false, at, z, r, r * (.7 + .5 * noise(i, 92)), y, i * 5 + 61, .2, y - 5);
  }
  // 缝口两岸的落石。
  for (let i = 0; i < (fine ? 155 : 75); i++) {
    const far = i % 3 > 0, x = -60 + noise(i, 81) * 108;
    const z = far ? 24 + noise(i, 82) ** 2 * 26 : lip(x) + 19 - noise(i, 82) * 3;
    const r = .25 + noise(i, 83) ** 3 * 1.4, tone = Math.round(180 + 60 * noise(i, 84));
    m.ellipsoid(x, (far ? groundAt(x, z) : floor) + r * .2, z, r * (1 + noise(i, 85)), r * (.5 + .4 * noise(i, 86)), r, tone * 65536, 87, 5);
  }
}
