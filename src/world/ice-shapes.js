import * as T from 'three';

// 冰山外形在开机后按需现算，不占包体。单位空间：水平半径约 1，y=0 是水线。
function hash3(x, y, z, s) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fade = (t) => t * t * (3 - 2 * t);
function noise(x, y, z, s) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const a = fade(x - i), b = fade(y - j), c = fade(z - k);
  let sum = 0;
  for (let n = 0; n < 8; n++) {
    const u = n & 1, v = (n >> 1) & 1, w = n >> 2;
    sum += hash3(i + u, j + v, k + w, s) * (u ? a : 1 - a) * (v ? b : 1 - b) * (w ? c : 1 - c);
  }
  return sum * 2 - 1;
}
// 胞状噪声的最近距离：中心凹、胞壁是尖棱，正是融冰表面的扇贝坑。
function cell(x, y, z, s) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let best = 9;
  for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
    const u = i + a, v = j + b, w = k + c;
    const dx = u + hash3(u, v, w, s) - x, dy = v + hash3(u, v, w, s + 1) - y, dz = w + hash3(u, v, w, s + 2) - z;
    best = Math.min(best, dx * dx + dy * dy + dz * dz);
  }
  return Math.sqrt(best);
}

// 二十面体细分成带索引的球。一面一停，细模好分帧算。
const golden = (1 + Math.sqrt(5)) / 2;
const corners = [[-1, golden, 0], [1, golden, 0], [-1, -golden, 0], [1, -golden, 0], [0, -1, golden], [0, 1, golden],
  [0, -1, -golden], [0, 1, -golden], [golden, 0, -1], [golden, 0, 1], [-golden, 0, -1], [-golden, 0, 1]];
const faces = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
  3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
const balls = new Map();
function* sphere(n, parent) {
  const slot = n * 32 + (parent?.n ?? 0);
  if (balls.has(slot)) return balls.get(slot);
  const seen = new Map(), points = [], index = [], lattice = [], source = [];
  for (let f = 0; f < 60; f += 3) {
    const a = corners[faces[f]], b = corners[faces[f + 1]], c = corners[faces[f + 2]];
    const rows = [];
    for (let i = 0; i <= n; i++) {
      const row = [];
      for (let j = 0; j <= n - i; j++) {
        const u = i / n, v = j / n, w = 1 - u - v;
        const x = a[0] * w + b[0] * u + c[0] * v, y = a[1] * w + b[1] * u + c[1] * v, z = a[2] * w + b[2] * u + c[2] * v;
        const l = Math.hypot(x, y, z);
        const key = Math.round(x / l * 2048) * 16785409 + Math.round(y / l * 2048) * 4099 + Math.round(z / l * 2048);
        let id = seen.get(key);
        if (id === undefined) {
          id = points.length;
          seen.set(key, id);
          points.push([x / l, y / l, z / l]);
          // 父面的重心坐标，用于投射低模的位置、法线和融坑深度。
          if (parent) {
            const coarse = parent.lattice[f / 3], ratio = n / parent.n;
            const p = Math.floor(i / ratio), q = Math.floor(j / ratio);
            const r = (i % ratio) / ratio, s = (j % ratio) / ratio;
            const x0 = coarse[p][q], x1 = coarse[p + 1]?.[q] ?? x0, x2 = coarse[p][q + 1] ?? x0;
            if (r + s <= 1) source.push([x0, x1, x2, r, s]);
            else source.push([coarse[p + 1][q + 1], x1, x2, 1 - s, 1 - r]);
          }
        }
        row.push(id);
      }
      rows.push(row);
    }
    lattice.push(rows);
    for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) {
      index.push(rows[i][j], rows[i + 1][j], rows[i][j + 1]);
      if (j < n - i - 1) index.push(rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]);
    }
    yield;
  }
  const ball = { n, points, index, lattice, source };
  balls.set(slot, ball);
  return ball;
}

const unit = (v) => {
  const l = Math.hypot(...v);
  return v.map((n) => n / l);
};
// 一组切面围成的多面体；边角略圆。
function ring(count, lo, hi, tilt, seed, turn = 0) {
  return Array.from({ length: count }, (_, i) => {
    const a = turn + (i + .5 * (hash3(i, 1, 0, seed) - .5)) / count * Math.PI * 2;
    return [unit([Math.cos(a), (hash3(i, 2, 0, seed) - .5) * tilt, Math.sin(a)]), lo + (hi - lo) * hash3(i, 3, 0, seed)];
  });
}
const face = (nx, ny, nz, d) => [unit([nx, ny, nz]), d];

// 每个部件：center 偏移、size 缩放、切面、起伏、扇贝坑、竖向沟槽、水线蚀槽。
const recipes = [
  // 0 平顶台状：陡壁、顶面微斜、水线一圈蚀槽
  [{ planes: [face(.09, 1, .08, .36), face(0, -1, 0, .3), face(.60, .68, -.31, .59), face(-.52, .46, .71, .70),
     ...ring(8, .74, 1.0, .32, 11)], rough: .13, pit: .035, flute: .055, notch: .17 },
   { center: [.45, .1, .2], size: [.55, 1, .5], planes: [face(-.12, 1, .05, .34), face(0, -1, 0, .3), ...ring(6, .7, 1.0, .3, 17)], rough: .11, pit: .04, flute: .03, notch: .1 }],
  // 1 尖峰：斜插出水的板状峰，旁边一片矮台
  [{ planes: [face(.55, .83, .05, .50), face(-.75, .62, -.1, .44), face(0, -1, 0, .28), face(.1, .2, 1, .42), face(-.05, .28, -1, .40), face(1, -.1, 0, .9), face(-1, .05, .1, .94)], rough: .12, pit: .03, flute: .035, notch: .1 },
   { center: [-.28, .22, .03], size: [.30, .78, .24], planes: [face(.3, 1, 0, .8), face(-1, .5, 0, .65), face(0, -1, 0, .9), ...ring(5, .6, 1, .3, 23)], rough: .2, pit: .05, flute: .02, notch: 0 },
   { center: [.62, -.02, .06], size: [.6, .5, .52], planes: [face(.1, 1, 0, .34), face(0, -1, 0, .4), ...ring(7, .66, 1, .5, 29)], rough: .17, pit: .05, flute: .02, notch: .12 }],
  // 2 翻身的蓝冰：浑圆光滑、大扇贝坑
  [{ planes: [face(.2, 1, 0, .56), face(0, -1, 0, .38), ...ring(7, .78, 1.02, .9, 31)], rough: .15, pit: .075, pitScale: 3.4, flute: 0, notch: .2 },
   { center: [-.55, .06, .25], size: [.52, .72, .46], planes: [face(-.4, 1, 0, .6), face(0, -1, 0, .5), ...ring(6, .7, 1, .9, 37)], rough: .16, pit: .08, pitScale: 3, flute: 0, notch: .16 }],
  // 3 碎块堆：许多圆钝的疙瘩
  [{ center: [0, -.04, 0], size: [.66, .8, .6], planes: [face(.2, 1, .1, .46), face(0, -1, 0, .4), ...ring(6, .65, 1, .8, 41)], rough: .24, pit: .07, flute: 0, notch: .08 },
   { center: [.55, .02, .12], size: [.42, .62, .4], planes: [face(.5, 1, 0, .6), face(0, -1, 0, .5), ...ring(5, .6, 1, .9, 43)], rough: .28, pit: .08, flute: 0, notch: .06 },
   { center: [-.5, 0, -.16], size: [.46, .5, .5], planes: [face(-.3, 1, .2, .7), face(0, -1, 0, .5), ...ring(5, .6, 1, .9, 47)], rough: .28, pit: .08, flute: 0, notch: .06 },
   { center: [.1, .22, -.1], size: [.26, .66, .3], planes: [face(.6, .8, 0, .6), face(-.8, .55, 0, .55), face(0, -1, 0, .9), ...ring(5, .6, 1, .4, 53)], rough: .22, pit: .06, flute: 0, notch: 0 }],
  // 4 低矮的脏冰板
  [{ planes: [face(.2, 1, -.1, .18), face(-.28, 1, .2, .2), face(0, -1, 0, .2), ...ring(7, .62, 1.05, .9, 59)], rough: .2, pit: .055, flute: 0, notch: .06 },
   { center: [-.2, .06, .1], size: [.42, .55, .36], planes: [face(.5, 1, 0, .5), face(0, -1, 0, .5), ...ring(5, .6, 1, .7, 61)], rough: .26, pit: .07, flute: 0, notch: 0 }],
  // 5 搁浅碎冰：断口还利的棱块，一头翘起
  [{ sharp: true, planes: [face(.42, .9, .12, .5), face(-.55, .8, -.2, .46), face(.05, -1, -.05, .3), ...ring(5, .5, 1.05, 1.5, 67)], rough: .07, pit: .028, pitScale: 4, flute: 0, notch: 0 },
   { sharp: true, center: [-.38, .06, .22], size: [.5, .9, .34], planes: [face(-.7, .75, .2, .42), face(.6, .6, 0, .5), face(0, -1, 0, .4), ...ring(4, .45, .9, 1.2, 69)], rough: .05, pit: .02, pitScale: 4, flute: 0, notch: 0 }],
  // 6 搁浅碎冰：厚实的浑圆棱块，侧边带一个鼓包
  [{ sharp: true, planes: [face(.25, 1, -.15, .56), face(-.65, .7, .3, .54), face(0, -1, 0, .3), ...ring(7, .66, 1.0, 1.1, 71)], rough: .09, pit: .05, pitScale: 3, flute: 0, notch: .05 },
   { sharp: true, center: [.46, .02, .2], size: [.55, .78, .5], planes: [face(.6, .7, .1, .5), face(-.45, .85, 0, .48), face(0, -1, 0, .35), ...ring(5, .55, .95, 1.1, 73)], rough: .08, pit: .04, pitScale: 3.5, flute: 0, notch: 0 }],
];

function projectAttribute(target, attr, offset, [a, b, c, u, v]) {
  const stride = attr.itemSize, values = attr.array;
  for (let k = 0; k < stride; k++) {
    target.push(values[(offset + a) * stride + k] * (1 - u - v)
      + values[(offset + b) * stride + k] * u + values[(offset + c) * stride + k] * v);
  }
}

// 主体每条棱按 2 → 4 → 8 → 16 / 24 划分，附冰按 0 → 2 → 4 → 8 划分。
// 碎冰最远用未细分的二十面体，略放宽以补足缺少棱中点损失的投影面积。
// 顶点落在原三角形内，第一次切入细模时连折线和光照也与粗模贴合。
export function* iceShapeSteps(kind, lod, parent) {
  const positions = [], cavity = [], index = [], parts = [];
  const lowP = [], lowN = [], lowC = [];
  let seed = 101 + kind * 19;
  for (const part of lod >= 3 ? recipes[kind].slice(0, 1) : recipes[kind]) {
    const { center = [0, 0, 0], size = [1, 1, 1], planes, rough, pit, flute, notch, pitScale = 5.5, sharp } = part;
    const start = positions.length / 3;
    const edges = start ? 8 >> lod : lod === 0 && kind < 5 ? 24 : 16 >> lod;
    const prev = parent?.userData.parts[parts.length];
    const ball = yield* sphere(edges, prev?.ball);
    parts.push({ start, ball });
    let done = 0;
    seed += 7;
    // 低模够不着细坑，只留大起伏，远近外形一致。
    const fine = lod < 2;
    for (const d of ball.points) {
      if ((++done & 63) === 0) yield;
      let sum = 0, first = 0, second = 0;
      for (const [n, h] of planes) {
        let c = Math.max(0, d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / h;
        if (c > first) { second = first; first = c; } else if (c > second) second = c;
        c *= c; c *= c; c *= c; c *= c;
        // 磨圆的冰取 16 次，刚断开的取 32 次，棱更利。
        sum += sharp ? c * c : c;
      }
      let r = Math.pow(sum + 1e-9, sharp ? -1 / 32 : -1 / 16);
      const x = d[0] * r, y = d[1] * r, z = d[2] * r;
      const lump = noise(x * 2.1, y * 2.1, z * 2.1, seed) * .7 + noise(x * 4.7, y * 4.7, z * 4.7, seed + 1) * .3;
      let shift = lump * rough, hollow = Math.min(0, lump) * .6;
      // 沿斜交的断面剥下一角。长缝由迎水侧延伸至顶部，再在完整的冰层里消失。
      // 在所有细节级别使用相同的裂缝和水线，让大轮廓在切换时保持稳定。
      if (start === 0) {
        const side = kind % 2 ? -.62 : .62;
        const seam = Math.abs(.8 * x + side * z - y * .28 + .11 * lump - .15);
        const end = Math.min(1, Math.max(0, .25 + y * 1.4 - side * z * 2));
        const split = Math.max(0, 1 - seam * (sharp ? 9 : 6)) * end;
        shift -= split * (sharp ? .13 : .21);
        hollow -= split * .85;
        // 朝海的旧崩口冲刷成一条宽凹湾，融沟顺着断口延伸。
        if (kind === 0 || kind === 2 || sharp) {
          const lip = Math.abs(.71 * x + .32 * z + .39 * y + .13 * lump - .05);
          const wash = Math.max(0, 1 - lip * 4.7) * Math.min(1, Math.max(0, -1.5 * z + y));
          shift -= wash * (sharp ? .09 : .20);
          hollow -= wash * .67;
        }
      }
      if (fine) {
        const wobble = noise(x * 3, y * 3, z * 3, seed + 2) * .35;
        const c = cell(x * pitScale + wobble, y * pitScale, z * pitScale + wobble, seed + 3);
        const big = Math.min(1, Math.max(0, noise(x * 1.3, y * 1.3, z * 1.3, seed + 5) * 1.6 + .55));
        shift += (c - .62) * pit * (sharp ? .16 + .35 * big : .45 + .75 * big);
        hollow += (c - .62) * big * .7;
        shift += noise(x * 13, y * 13, z * 13, seed + 4) * (sharp ? .003 : .012);
        if (flute) {
          const groove = 1 - Math.abs(noise(x * 6.5 + wobble, y * .9, z * 6.5, seed + 6));
          const steep = 1 - Math.min(1, Math.abs(d[1]) * 1.3);
          const g = groove * groove * groove * groove * steep;
          shift -= g * flute * 1.4;
          hollow -= g * .8;
        }
      }
      r *= 1 + shift;
      // 两个切面相交的地方记作棱。
      if (sharp) hollow += Math.max(0, second / first - .9) * 6;
      let px = d[0] * r, py = d[1] * r, pz = d[2] * r;
      const lick = (py - .045 - lump * .064) * 15;
      const cut = notch * (.65 + .56 * lump) * Math.exp(-lick * lick);
      px *= 1 - cut; pz *= 1 - cut;
      hollow -= cut * 2.2;
      if (lod === 4) { px *= 1.2; py *= 1.14; pz *= 1.2; }
      positions.push(px * size[0] + center[0], py * size[1] + center[1], pz * size[2] + center[2]);
      cavity.push(Math.max(-1, Math.min(1, hollow * 1.8)));
      if (prev) {
        const source = ball.source[done - 1], a = parent.attributes;
        projectAttribute(lowP, a.position, prev.start, source);
        projectAttribute(lowN, a.normal, prev.start, source);
        projectAttribute(lowC, a.cavity, prev.start, source);
      } else if (parent) {
        // 最远一档无附冰，先将附冰收进主体内部。
        lowP.push(0, 0, 0);
        lowN.push(...d);
        lowC.push(0);
      }
    }
    for (const i of ball.index) index.push(start + i);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('cavity', new T.Float32BufferAttribute(cavity, 1));
  g.setIndex(index);
  yield;
  g.computeVertexNormals();
  g.userData.parts = parts;
  if (parent) {
    g.setAttribute('lowP', new T.Float32BufferAttribute(lowP, 3));
    g.setAttribute('lowN', new T.Float32BufferAttribute(lowN, 3));
    g.setAttribute('lowC', new T.Float32BufferAttribute(lowC, 1));
  } else {
    for (const [lo, name] of [['lowP','position'], ['lowN','normal'], ['lowC','cavity']]) g.setAttribute(lo, g.attributes[name]);
  }
  return g;
}

export function iceShape(kind, lod, parent) {
  const steps = iceShapeSteps(kind, lod, parent);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

// 冰面细节：R、G 是细扇贝坑的坡度，B 是坑的高低，A 是另一套更细的气泡颗粒。
export function iceDetail(size = 256) {
  const data = new Uint8Array(size * size * 4), height = new Float32Array(size * size);
  // 每格只生成一次胞心，四周多一格周期边界，逐像素只量到九个邻点的距离。
  function cells(n, seed) {
    const stride = n + 2, px = new Float64Array(stride * stride), py = new Float64Array(stride * stride);
    for (let j = -1, k = 0; j <= n; j++) for (let i = -1; i <= n; i++, k++) {
      const p = (i + n) % n, q = (j + n) % n;
      px[k] = i + hash3(p, q, 0, seed);
      py[k] = j + hash3(p, q, 1, seed);
    }
    return (x, y) => {
      const u = x * n / size, v = y * n / size, start = Math.floor(v) * stride + Math.floor(u);
      let best = 9;
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
        const k = start + j * stride + i, dx = px[k] - u, dy = py[k] - v;
        best = Math.min(best, dx * dx + dy * dy);
      }
      return Math.sqrt(best);
    };
  }
  const pits = cells(6, 7), dimples = cells(17, 9), bubbles = cells(47, 13);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // 大片平整断面夹杂融坑，避免清冰上出现等距的波纹。两套胞元本身首尾可平铺。
    const basin = pits(x, y), small = dimples(x, y);
    height[y * size + x] = basin * .76 + small * (.09 + .30 * Math.max(0, .87 - basin));
  }
  const at = (a, b) => height[((b + size) % size) * size + ((a + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    data[i] = Math.max(0, Math.min(255, 128 + (at(x + 1, y) - at(x - 1, y)) * 900));
    data[i + 1] = Math.max(0, Math.min(255, 128 + (at(x, y + 1) - at(x, y - 1)) * 900));
    data[i + 2] = Math.max(0, Math.min(255, at(x, y) * 330));
    data[i + 3] = Math.max(0, Math.min(255, bubbles(x, y) * 300));
  }
  const map = new T.DataTexture(data, size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
