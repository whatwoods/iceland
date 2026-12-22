// 南岸的岩石地标：雷尼斯的柱状玄武岩崖和海里的三组石柱。全部现算，不占包体。
// 表面编号沿用地标材质：85 柱状节理，81 草坡。
const column = 85, turf = 81;

function hash(i, k = 0) {
  const n = Math.sin(i * 91.17 + k * 47.63) * 41758.317;
  return n - Math.floor(n);
}
const fade = (t) => t * t * (3 - 2 * t);
function value(x, y) {
  const i = Math.floor(x), j = Math.floor(y), a = fade(x - i), b = fade(y - j);
  const h = (p, q) => hash(p * 57 + q * 131, 3);
  return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
}

// 一根六棱柱，分几节错动；顶面是断口。
function prism(m, o) {
  const { x, z, r, low, high, lean = [0, 0], tint, turn = 0, segments = 2, seed = 0, cap, open = false, shadow = -99 } = o;
  const corner = (k) => {
    const a = turn + (k + .5) * Math.PI / 3;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const cuts = [low];
  for (let s = 1; s < segments; s++) cuts.push(low + (high - low) * (s + .55 * (hash(seed, s) - .5)) / segments);
  cuts.push(high);
  const shift = (s, y) => [
    (hash(seed + s, 11) - .5) * r * .2 + lean[0] * (y - low),
    (hash(seed + s, 17) - .5) * r * .2 + lean[1] * (y - low),
  ];
  for (let s = 0; s < segments; s++) {
    const a = cuts[s], b = cuts[s + 1], shade = .9 + .2 * hash(seed + s, 23);
    for (let k = 0; k < 6; k++) {
      const [ax, az] = corner(k), [bx, bz] = corner(k + 1);
      // 背对海的两个面永远看不见。
      if (!open && az + bz < -.9 * r) continue;
      m.grid(1, 1, (u, v) => {
        const y = a + (b - a) * v, [sx, sz] = shift(s, y);
        return [x + sx + bx + (ax - bx) * u, y, z + sz + bz + (az - bz) * u];
      }, (u, v) => {
        // 洞里照不到光。
        const g = a + (b - a) * v < shadow ? .28 : 1;
        return tint.map((c) => c * shade * g);
      }, column);
    }
  }
  const [sx, sz] = shift(segments - 1, high);
  m.grid(6, 1, (u, v) => {
    const k = u * 6, [px, pz] = corner(Math.round(k));
    return [x + sx + px * v, high + (1 - v) * r * .22 * (hash(seed, 31) - .2), z + sz + pz * v];
  }, () => cap || tint.map((c) => c * 1.16), cap ? turf : column);
}

// 雷尼斯山脚：前面是高低不齐的断柱台阶，后面是二三十米的整齐柱墙，再上是斜插的乱柱和枯草顶。
export function basaltCliff(m, fine, groundAt) {
  const pitch = fine ? 1.45 : 2.9, half = 92, cave = -34, span = 11;
  const foot = [];
  for (let u = -half; u <= half; u += 4) {
    let v = 46;
    while (v > -40 && groundAt(u, v) < 2.4) v -= 1;
    foot.push(v);
  }
  const line = (u) => {
    const t = Math.min(foot.length - 1.001, Math.max(0, (u + half) / 4)), i = Math.floor(t);
    let sum = 0, n = 0;
    for (let k = -3; k <= 4; k++) if (foot[i + k] !== undefined) { sum += foot[i + k]; n++; }
    return sum / n + 2.2 * Math.sin(u * .083) + 1.1 * Math.sin(u * .31);
  };
  // 整面崖的高度沿岸起伏，两端收进山坡。
  const tall = (u) => {
    const end = Math.min(1, Math.max(0, (half - Math.abs(u)) / 34));
    return (30 + 20 * Math.exp(-(((u - 8) / 40) ** 2)) + 7 * (value(u * .06, 2) - .5)) * fade(end);
  };
  const rows = fine ? 9 : 5;
  let id = 0;
  const crest = [];
  for (let j = 0; j < rows; j++) {
    const back = j / (rows - 1);
    for (let u = -half + (j % 2) * pitch * .5; u <= half; u += pitch) {
      id++;
      const height = tall(u);
      if (height < 1.5) continue;
      const x = u + (hash(id, 1) - .5) * pitch * .22;
      const z = line(u) + 6 - j * pitch * .84 + (hash(id, 2) - .5) * pitch * .3;
      const land = groundAt(x, z);
      // 成束的柱子一起高一起低。
      const bunch = value(u * .19 + j * .7, j * .53), one = hash(id, 4);
      let rise, segments = 2, lean = [.012 * Math.sin(u * .07), -.01];
      if (back < .34) {
        rise = 1.2 + back * 21 + bunch * 6.5 + one * 1.4;
        rise *= Math.min(1, height / 22);
        segments = 1;
      } else if (back < .72) {
        rise = height * (.60 + .12 * bunch + .03 * one) + back * 2;
        segments = fine ? 3 : 1;
      } else {
        // 上层：冷却时不齐的乱柱，成组朝不同方向歪。
        const group = Math.floor((u + half) / 9);
        rise = height * (.80 + .26 * value(u * .11, j * .9) + .05 * one);
        lean = [(hash(group, 41) - .5) * .5, -.03 - .1 * hash(group, 43)];
      }
      const top = Math.max(land + .4 + one * .6, rise);
      const d = Math.abs(u - cave) / span;
      const arch = d < 1 ? 11 * Math.sqrt(1 - d * d) + one * 1.3 : 0;
      let low = Math.min(land - 2.5, top - 2), shadow = -99;
      if (arch > 1.2 && back < .5) {
        if (top < arch + 2) continue;
        low = arch;
      } else if (Math.abs(u - cave) < span && back < .9) shadow = arch;
      const shade = (.78 + .44 * hash(id, 5)) * (.88 + .24 * value(u * .07, j));
      const tint = [.325 * shade, .305 * shade, .268 * shade];
      const grassy = j === rows - 1 || (back >= .72 && hash(id, 6) < .35);
      prism(m, {
        x, z, r: pitch * .585, low, high: top, lean: back < .72 ? lean : [lean[0] * .5, lean[1]], tint, segments, seed: id, shadow,
        cap: grassy ? [.40, .35, .19] : null,
      });
      if (j === rows - 1) crest.push([u, z + lean[1] * (top - low), top]);
    }
  }
  // 崖顶的草坡接回山体。
  if (crest.length > 3) {
    const n = crest.length - 1;
    m.grid(Math.min(n, 110), 5, (u, v) => {
      const [x, z, top] = crest[Math.round(u * n)];
      const zz = z + 1 - v * 26;
      const land = groundAt(x, zz);
      return [x, (top - .4) * (1 - v) + Math.max(land - .5, top * (1 - v)) * v + 2.4 * Math.sin(v * 3.14) * value(x * .14, v * 4), zz];
    }, () => [.36, .33, .2], turf);
  }
}

// 一座海蚀尖塔：底宽顶尖，沿节理削成棱面。
function spire(m, fine, o) {
  const { x, z, h, rx, rz = rx * .75, lean = [0, 0], taper = .8, tip = .08, seed, tint } = o;
  const cols = fine ? 56 : 18, rows = fine ? 40 : 12;
  const facets = [];
  for (let k = 0; k < 7; k++) facets.push([k / 7 * Math.PI * 2 + hash(seed, k) * .9, .74 + .34 * hash(seed, k + 9)]);
  m.grid(cols, rows, (u, v) => {
    const a = u * Math.PI * 2;
    let r = 9;
    for (const [dir, dist] of facets) {
      const c = Math.cos(a - dir);
      if (c > .15) r = Math.min(r, dist / c);
    }
    r = Math.min(r, 1.25);
    const wrap = [Math.cos(a), Math.sin(a)];
    const ridge = value(wrap[0] * 5 + seed, wrap[1] * 5 + v * 1.4) - .5;
    const rough = value(wrap[0] * 2.2 + v * 6, wrap[1] * 2.2 + seed) - .5;
    const ledge = value(v * 9 + seed, wrap[0] + wrap[1]) - .5;
    const profile = tip + (1 - tip) * Math.pow(Math.max(0, 1 - v), taper);
    const k = r * profile * (1 + .34 * ridge + .42 * rough * (.35 + v) + .22 * ledge);
    const y = -2.5 + (h + 2.5) * v + (v > .7 ? 4.5 * ledge * (v - .7) / .3 : 0);
    return [x + wrap[0] * rx * k + lean[0] * v * v, y, z + wrap[1] * rz * k + lean[1] * v * v];
  }, (u, v) => {
    const s = .8 + .4 * value(u * 23 + seed, v * 5);
    // 鸟粪的白痕和顶上一点枯苔。
    const white = Math.max(0, value(u * 31, v * 4 + seed) - .68) * 2.2 * Math.max(0, 1 - Math.abs(v - .55) * 2.4);
    const moss = Math.max(0, v - .62) * Math.max(0, value(u * 17 + 3, v * 11) - .45) * 2;
    return [tint[0] * s + white * .3 + moss * .07, tint[1] * s + white * .3 + moss * .06, tint[2] * s + white * .28];
  }, column);
}

// 三组石柱：靠岸的是带锯齿双峰的大金字塔，中间一座多齿的岩堡，外面是细长的独柱。
export function seaStacks(m, fine) {
  const dark = [.205, .19, .17];
  const stacks = [
    { x: -58, z: 0, h: 52, rx: 25, rz: 19, taper: .72, tip: .1, seed: 3 },
    { x: -63, z: 2, h: 66, rx: 12, rz: 10, taper: .62, tip: .12, lean: [-3, 0], seed: 5 },
    { x: -47, z: -2, h: 57, rx: 9, rz: 8, taper: .5, tip: .14, lean: [3, 0], seed: 8 },
    { x: -74, z: 6, h: 36, rx: 11, taper: .7, seed: 13 },
    { x: -34, z: 5, h: 24, rx: 10, taper: .5, tip: .2, seed: 14 },
    { x: 8, z: 8, h: 34, rx: 15, rz: 10, taper: .42, tip: .2, seed: 21 },
    { x: 3, z: 8, h: 45, rx: 6.5, taper: .55, tip: .14, seed: 22 },
    { x: 15, z: 7, h: 39, rx: 5.5, taper: .5, tip: .16, lean: [2, 0], seed: 23 },
    { x: 66, z: -3, h: 56, rx: 8.5, rz: 6.5, taper: .42, tip: .2, lean: [-4, 0], seed: 31 },
    { x: 69, z: -2, h: 22, rx: 9, taper: .55, tip: .15, seed: 33 },
  ];
  for (const s of stacks) spire(m, fine, { ...s, tint: dark });
  for (const [x, z, r] of [[-56, 2, 33], [8, 9, 19], [67, -3, 12]])
    m.grid(46, 3, (u, v) => {
      const a = u * Math.PI * 2, radius = r * (.8 + v * .42 + .1 * Math.sin(a * 7));
      return [x + radius * Math.cos(a), .5 + .9 * Math.sin(v * Math.PI) * (.7 + .3 * Math.sin(a * 5)), z + radius * .78 * Math.sin(a)];
    }, 0xe0e6df, 7);
}

// 迪霍拉里：一道伸进海里的高崖，近海端穿一个大拱，崖顶平坦。u 沿岬角指向外海，z 是厚度方向。
export function headland(m, fine, groundAt) {
  const start = -172, end = 78, cliff = 85, cap = 84;
  // 根部往西北弯，接到地形里的岬角高地上。
  const bend = (u) => 112 * Math.pow(Math.min(1, Math.max(0, (-30 - u) / 135)), 1.3);
  const top = (u) => {
    const land = 1 - Math.min(1, Math.max(0, (u + 165) / 120));
    const saddle = Math.exp(-(((u + 18) / 30) ** 2)), prow = Math.exp(-(((u - 56) / 26) ** 2));
    return 52 + 20 * land - 10 * saddle + 9 * prow + 3.5 * (value(u * .055, 4) - .5) + 1.6 * (value(u * .21, 9) - .5);
  };
  // 拱洞：靠海一侧陡直，靠陆一侧斜着落进水里。
  const hole = (u) => {
    if (u <= -34 || u >= 34) return -4;
    const a = u < 8 ? (u + 34) / 42 : (34 - u) / 26;
    return -4 + 33 * Math.pow(Math.sin(Math.min(1, a) * Math.PI / 2), u < 8 ? .9 : .42);
  };
  const half = (u) => {
    const tip = Math.min(1, Math.max(0, (end - u) / 12));
    return (15 + 7 * (value(u * .03, 2) - .5) + 9 * Math.exp(-(((u - 52) / 22) ** 2)) + 10 * Math.max(0, (-u - 40) / 110)) * (.55 + .45 * Math.sqrt(tip));
  };
  const depth = (u, y, side) => {
    const rib = value(u * .13 + side * 7, y * .022) - .5, block = value(u * .34, y * .17 + side) - .5;
    // 近水面被浪掏进去，中段鼓出，崖顶收一点。
    const t = y / top(u);
    const profile = 1.12 - .22 * t * t - .17 * Math.exp(-(((y - 3) / 4) ** 2)) + .1 * Math.exp(-(((t - .3) / .2) ** 2));
    return bend(u) + side * (half(u) * profile + 6.5 * rib + 2.4 * block);
  };
  const cols = fine ? 150 : 56, rows = fine ? 34 : 12;
  const along = (a) => start + (end - start) * a;
  // 暖灰褐的层岩：横向岩层加顺壁淌下的深浅水痕，朝海的一头发黑。
  const tone = (u, y, k) => {
    const streak = .72 + .56 * value(u * .31, y * .02), bed = .84 + .32 * value(y * .27 + 3, u * .012);
    const dark = 1 - .42 * Math.min(1, Math.max(0, (u - 40) / 14));
    return [.44 * streak * bed * dark * k, .355 * streak * bed * dark * k, .265 * streak * bed * dark * k];
  };
  const paint = (a, v) => { const u = along(a), low = hole(u); return tone(u, low + (top(u) - low) * v, 1); };
  const shaded = (a, v) => tone(end, -4 + (top(end) + 4) * v, .85);
  for (const side of [-1, 1])
    m.grid(cols, rows, (a, v) => {
      const u = along(side > 0 ? a : 1 - a), low = hole(u), y = low + (top(u) - low) * v;
      return [u, y, depth(u, y, side)];
    }, paint, cliff);
  // 崖顶和拱腹把两面接起来。
  m.grid(cols, fine ? 8 : 4, (a, v) => {
    const u = along(a), y = top(u), z = depth(u, y, -1) + (depth(u, y, 1) - depth(u, y, -1)) * v;
    return [u, y + Math.sin(v * Math.PI) * 1.7 * value(u * .09, v * 5) , z];
  }, paint, cap);
  m.grid(fine ? 72 : 28, fine ? 8 : 3, (a, v) => {
    const u = -34 + 68 * a, y = hole(u), z = depth(u, y, 1) + (depth(u, y, -1) - depth(u, y, 1)) * v;
    return [u, y + (value(u * .2, v * 6) - .5) * 4.5 * Math.sin(v * Math.PI), z];
  }, paint, cliff);
  m.grid(fine ? 18 : 8, rows, (a, v) => {
    const y = -4 + (top(end) + 4) * v, front = depth(end, y, 1), back = depth(end, y, -1);
    return [end + Math.sin(a * Math.PI) * (6 + 3 * value(a * 7, y * .09)), y, front + (back - front) * a];
  }, shaded, cliff);
}

// 迪霍拉里灯塔：白色两层方楼，当中起方塔，红色灯笼顶。
export function lighthouse(m, x, z, ground) {
  const white = 0xe4e2da, dark = 0x2e3438, red = 0xa33a2c, y = ground - .3;
  m.box(x, y, z, 12, 6.2, 8.6, white);
  m.box(x, y + 6.2, z, 12.6, .45, 9.2, 0xbdb9ae);
  m.box(x, y + 6.6, z, 5.2, 6.4, 5.2, white);
  m.box(x, y + 13, z, 6, .4, 6, 0xbdb9ae);
  m.rings(x, y + 13.4, z, [[0, 1.9, 1.9], [2.5, 1.9, 1.9]], 12, dark, 8);
  m.rings(x, y + 15.9, z, [[0, 2.3, 2.3], [.3, 2.2, 2.2], [1.3, 1.3, 1.3], [1.9, .12, .12]], 12, red);
  for (const side of [-1, 1]) {
    for (let k = -2; k <= 2; k++) if (k) m.box(x + k * 2.3, y + 2.2, z + side * 4.32, 1.1, 1.7, .08, dark);
    m.box(x, y + 8.6, z + side * 2.62, 1, 1.6, .08, dark);
  }
  m.box(x, y, z + 4.34, 1.5, 2.6, .1, red);
}

// 阿尔纳斯塔皮的石拱：整座由玄武岩柱拼成，圆洞透海，两翼矮下去接进岸壁。
export function stapiArch(m, fine) {
  const pitch = fine ? 1.05 : 2.1;
  let id = 0;
  for (let j = 0; j < (fine ? 6 : 3); j++) for (let u = -19 + (j % 2) * pitch * .5; u <= 19; u += pitch) {
    id++;
    const top = 14.5 - 9 * Math.pow(Math.abs(u) / 19, 2.4) + 2.6 * (value(u * .33, j * .6) - .5) - .6 * Math.abs(j - 2.5);
    const open = Math.abs(u + 1) < 6.4 ? 9.2 * Math.sqrt(1 - Math.pow((u + 1) / 6.4, 2)) + .5 * hash(id, 3) : 0;
    const low = open > .8 ? open : -3;
    if (top - low < .6) continue;
    const shade = .72 + .5 * hash(id, 5);
    prism(m, {
      x: u + (hash(id, 1) - .5) * .25, z: (j - 2.5) * pitch * .84, r: pitch * .59, low, high: top,
      lean: [-.012 * u, 0], tint: [.23 * shade, .215 * shade, .19 * shade], segments: fine ? 2 : 1, seed: id, open: true,
      cap: j > 0 && j < 5 && hash(id, 7) < .6 ? [.27, .3, .13] : null,
    });
  }
}
