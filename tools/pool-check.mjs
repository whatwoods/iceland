// node tools/pool-check.mjs 直接读取十米高程，复核 Kerið 岸线、Goðafoss 瀑脚和 Fjaðrárgljúfur 崖脚
import assert from 'node:assert/strict';
import './drive/island.mjs';
import { gorge } from '../src/world/site-nature.js';
import { godafoss } from '../src/world/falls.js';
import { craterLake } from '../src/world/landmark-pools.js';
import { LandmarkMesh, finish } from '../src/world/site-mesh.js';
import patches from '../src/generated/relief.json' with { type:'json' };
const { plantingHeight } = await import('../src/world/near-ground.js');
const { sites } = await import('../src/world/landmarks.js');
const { Geography } = await import('../src/world/data.js');
const { LocalRelief, reliefSegments } = await import('../src/world/local-relief.js');

for (const id of ['kerid', 'godafoss', 'fjadrargljufur']) {
  const site = sites.find(s => s.id === id), { x, y, cs, sn } = site;
  const p = patches.find(p => p.name === id), rel = new LocalRelief({ version: 0 });
  const file = { name: 'relief-' + p.name + '.png', w: p.size, h: p.size };
  rel.wanted = p;
  await Geography.prototype.pixels(file, data => {
    for (const _ of rel.install(p, file, null, { format: 'RGBA', data })) {}
  });
  const elev = (u, v) => rel.sample(x + cs * u + sn * v, y + sn * u - cs * v, 0);
  const height = site.size.height_m;
  const floor = site.type !== 'waterfall' ? elev(0, 0)
    : Math.min(...[0, height * .5 + 4, height * .9 + 6, height * .28 + 4].map(d => elev(0, d)));
  const groundAt = (u, v) => elev(u, v) - floor;
  // 和 landscape.js 的局部高程网格对齐，取两个实际三角面的高度。
  const step = (p.size - 1) * (p.step ?? 10) / reliefSegments(p.size, id);
  const bed = (u, v) => {
    const e = x + cs * u + sn * v, n = y + sn * u - cs * v;
    const a = Math.floor((e - p.x) / step) * step + p.x, b = Math.floor((n - p.y) / step) * step + p.y;
    const f = (e - a) / step, g = (n - b) / step;
    const z = (i, j) => rel.sample(i, j, 0) - floor;
    const r = z(a + step, b), t = z(a, b + step);
    return f + g <= 1 ? (1 - f - g) * z(a, b) + f * r + g * t
      : (f + g - 1) * z(a + step, b + step) + (1 - g) * r + (1 - f) * t;
  };
  if (site.type === 'canyon') {
    checkGorge(site, groundAt, bed, { geo: {}, height: (a, b) => rel.sample(a, b, 0) - floor });
    continue;
  }
  for (const fine of [false, true]) {
    const mesh = new LandmarkMesh();
    if (id === 'kerid') {
      craterLake(mesh, groundAt, fine);
      const [w, h, point, tint, kind] = mesh.grids[0];
      assert.equal(kind, finish.pool);
      const levels = new Set();
      let rim = Infinity;
      for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
        const [u, level, v] = point(i / w, j / h);
        levels.add(level);
        const d = tint(i / w, j / h)[2];
        assert(d >= 0 && d <= 1);
        if (!i || i === w || !j || j === h) rim = Math.min(rim, bed(u, v) - level);
      }
      assert.equal(levels.size, 1);
      assert(rim > 2 && tint(.5, .5)[2] > .4);
      console.log(id, fine ? '近' : '远', w * h * 2, '三角，外沿埋入坑壁', rim.toFixed(2), '米');
    } else {
      godafoss(mesh, site, fine, groundAt);
      const [w, h, point, tint] = mesh.grids.find(q => q[4] === 95);
      const pts = Array.from({ length: h + 1 }, (_, j) => Array.from({ length: w + 1 }, (_, i) => point(i / w, j / h)));
      let checks = 0, min = Infinity, wake = 0;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        wake = Math.max(wake, tint(i / w, j / h)[0]);
        const a = pts[j][i], b = pts[j][i + 1], c = pts[j + 1][i], d = pts[j + 1][i + 1];
        for (let s = 0; s <= 6; s++) for (let t = 0; t <= 6; t++) {
          const u = s / 6, v = t / 6;
          const mix = k => u < v ? (1 - v) * a[k] + (v - u) * c[k] + u * d[k]
            : (1 - u) * a[k] + (u - v) * b[k] + v * d[k];
          const z = mix(2);
          if (z < -11 || z > 107) continue;
          min = Math.min(min, mix(1) - bed(mix(0), z));
          checks++;
        }
      }
      console.log(id, fine ? '近' : '远', checks, '点，水面最小净高', min.toFixed(3), '米');
      assert(wake > .5 && min > .03);
    }
  }
}

// 每米重取一条横断面。找最低点以上八十厘米以内河床的中心，检查它落在两道墙之间。
// 分别取崖脚、苔顶外缘、上下游收口各条边的内插值，防止仅顶点埋入而三角面仍横在空中。
function checkGorge(site, groundAt, bed, ground) {
  const axes = [];
  for (let z = -230; z <= 230; z++) {
    const profile = [];
    for (let x = -115; x <= 75; x++) profile.push(groundAt(x, z));
    const floor = Math.min(...profile);
    let count = 0, sum = 0;
    profile.forEach((h, i) => {
      if (h < floor + .8) { sum += i - 115; count++; }
    });
    axes.push({ center: sum / count, floor });
  }
  let coarse;
  for (const fine of [false, true]) {
    const mesh = new LandmarkMesh();
    gorge(mesh, site, groundAt, fine);
    const [left, lCap, right, rCap] = mesh.grids;
    const n = left[0];
    let margin = Infinity, peak = 0, gap = Infinity, drop = 0, mean = 0;
    const along = ([cols, , point], u) => {
      const i = Math.min(cols - 1, Math.floor(u * cols)), f = u * cols - i;
      return point(i / cols, 0)[0] * (1 - f) + point((i + 1) / cols, 0)[0] * f;
    };
    axes.forEach(({ center, floor }, i) => {
      const a = along(left, i / 460), b = along(right, i / 460);
      const x = (a + b) * .5;
      gap = Math.min(gap, center - a, b - center);
      peak = Math.max(peak, Math.abs(x - center));
      mean += Math.abs(x - center);
      drop = Math.max(drop, groundAt(x, i - 230) - floor);
    });
    function edge(count, at) {
      for (let k = 0; k < count; k++) {
        const a = at(k / count), b = at((k + 1) / count);
        for (let j = 0; j <= 10; j++) {
          const [x, h, z] = a.map((v, i) => v + .1 * j * (b[i] - v));
          margin = Math.min(margin, bed(x, z) - h);
        }
      }
    }
    for (const [wall, cap] of [[left, lCap], [right, rCap]]) {
      edge(n, u => wall[2](u, 0));
      edge(n, u => cap[2](u, 1));
      for (const u of [0, 1]) {
        edge(wall[1], v => wall[2](u, v));
        edge(cap[1], v => cap[2](u, v));
      }
      for (let i = 0; i <= n; i++) {
        const a = wall[2](i / n, 1), b = cap[2](i / n, 0);
        assert(a.every((v, k) => Math.abs(v - b[k]) < 1e-5));
      }
    }
    // 从停车道、近观景点和不同距离的粗网格观察。原版地表在最远处能低十余米。
    let buried = Infinity;
    const { x, y, cs, sn } = site;
    for (const [cols, , point] of mesh.grids.slice(4)) {
      for (let i = 0; i <= cols; i++) {
        const [u, bottom, v] = point(i / cols, 0);
        for (const [dx, dy] of [[67, -204], [-103, 232], [120, 700], [-650, 1160], [500, 1740]]) {
          const surface = plantingHeight(ground, x + cs * u + sn * v, y + sn * u - cs * v, x + dx, y + dy, 12);
          buried = Math.min(buried, surface - bottom);
        }
      }
    }
    if (!fine) coarse = mesh.grids;
    else mesh.grids.forEach(([w, h, point], k) => {
      const [cw, ch, old] = coarse[k];
      assert.equal(w % cw + h % ch, 0);
      for (let i = 0; i <= cw; i++) for (let j = 0; j <= ch; j++)
        assert.deepEqual(point(i / cw, j / ch), old(i / cw, j / ch));
    });
    console.log(site.id, fine ? '近' : '远', '河床横断面', axes.length,
      '偏离均值/最大', (mean / axes.length).toFixed(2), peak.toFixed(2),
      '最大高差', drop.toFixed(2), '距崖脚最近', gap.toFixed(2), '边沿埋深', margin.toFixed(2), '粗网格封口埋深', buried.toFixed(2), '米');
    assert(peak < 7 && gap > 6 && drop < 1 && margin > 1 && Number.isFinite(buried) && buried > 2);
  }
}
