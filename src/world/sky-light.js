// 晴空的颜色：开机按太阳高度积分一遍大气散射（瑞利、气溶胶、臭氧），拟合成片元里六个系数，
// 同一张表给出直射光、天光的颜色，天空、雾、云、地面用的是同一个太阳。
const R = 6371, TOP = 60;
const rayleigh = [.0058, .0135, .0331], ozone = [.00065, .00188, .000085];
const mie = .0030, mieLoss = .0034;
// 太阳光谱乘过日光白平衡：正午的直射光接近白，天空才不发黄。
const solar = [.86, .97, 1.17];
export const airTau = [.050, .112, .272];
const lum = (c) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];

function densities(h, out) {
  out[0] = Math.exp(-h / 8); out[1] = Math.exp(-h / 1.2); out[2] = Math.max(0, 1 - Math.abs(h - 25) / 15);
}
const step = [0, 0, 0];
// 从高度 h 朝余弦 c 的方向出大气，返回三种介质的柱量；被地球挡住返回 null。
function column(h, c, out) {
  const r = R + h, b = r * c, ground = b * b - r * r + R * R;
  if (c < 0 && ground > 0) return null;
  const far = -b + Math.sqrt(b * b - r * r + (R + TOP) ** 2), n = 14;
  out[0] = out[1] = out[2] = 0;
  for (let i = 0, last = 0; i < n; i++) {
    const t = far * ((i + 1) / n) ** 2, m = (t + last) / 2;
    densities(Math.max(0, Math.sqrt(r * r + m * m + 2 * r * m * c) - R), step);
    for (let k = 0; k < 3; k++) out[k] += step[k] * (t - last);
    last = t;
  }
  return out;
}
const through = (q, i, k = 1) => Math.exp(-k * (q[0] * rayleigh[i] + q[1] * mieLoss + q[2] * ozone[i]));

function radiance(v, s) {
  const c = Math.max(.004, v[1]), mu = v[0] * s[0] + v[1] * s[1] + v[2] * s[2];
  const far = -R * c + Math.sqrt(R * R * c * c - R * R + (R + TOP) ** 2), n = 22;
  const ray = .0597 * (1 + mu * mu), g = .76, hg = .0796 * (1 - g * g) / (1 + g * g - 2 * g * mu) ** 1.5;
  const out = [0, 0, 0], path = [0, 0, 0], light = [0, 0, 0];
  for (let i = 0, last = 0; i < n; i++) {
    const t = far * ((i + 1) / n) ** 2.4, m = (t + last) / 2, dt = t - last;
    last = t;
    const r = Math.sqrt(R * R + m * m + 2 * R * m * c), h = r - R;
    densities(h, step);
    const d = step.slice();
    for (let k = 0; k < 3; k++) path[k] += d[k] * dt * .5;
    const up = (R * s[1] + m * mu) / r, seen = column(h, up, light);
    for (let k = 0; k < 3; k++) {
      const sr = d[0] * rayleigh[k], sm = d[1] * mie;
      let e = 0;
      if (seen) e = through(light, k) * (sr * ray + sm * hg);
      // 多次散射：第二、三阶按各向同性、衰减减半估，地平线下的太阳也还有余光。
      const soft = seen ? Math.exp(-.45 * (light[0] * rayleigh[k] + light[1] * mieLoss) - light[2] * ozone[k]) : 0;
      e += (sr + sm) * .0796 * (.62 * soft + .010 * Math.exp(-Math.abs(up) * 9));
      out[k] += solar[k] * e * through(path, k, .82) * dt;
    }
    for (let k = 0; k < 3; k++) path[k] += d[k] * dt * .5;
  }
  return out;
}

export function skyBasis(v, mu, i) {
  const h = Math.max(0, v), w = 1 - Math.exp(-airTau[i] / (h + .045)), low = 1 / (1 + 13 * h), glow = 1 / (1 + 16 * (1 - mu));
  return [w, w * low, w * low * mu, w * mu * mu, w * glow, w * glow * low * low];
}
function solve(a, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const f = a[j][i] / a[i][i];
      for (let k = i; k < n; k++) a[j][k] -= f * a[i][k];
      b[j] -= f * b[i];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) b[i] -= a[i][k] * b[k];
    b[i] /= a[i][i];
  }
  return b;
}

const heights = [.012, .035, .08, .16, .3, .5, .75, .98], sides = [0, .22, .5, .95, 1.6, 2.4, 3.14];
function entry(y) {
  const s = [Math.sqrt(1 - y * y), y, 0], rows = [];
  let mean = 0, weight = 0;
  const ambient = [0, 0, 0];
  for (const h of heights) for (const a of sides) {
    const f = Math.sqrt(1 - h * h), v = [f * Math.cos(a), h, f * Math.sin(a)], L = radiance(v, s);
    rows.push([h, v[0] * s[0] + h * s[1], L]);
    // 太阳附近的光晕不进平均值，否则测光被它带暗。
    const k = a > .3 ? 1 : .15;
    mean += lum(L) * k; weight += k;
    for (let i = 0; i < 3; i++) ambient[i] += L[i] * (.3 + h) * k;
  }
  mean /= weight;
  const fit = [0, 1, 2].map((i) => {
    const a = Array.from({ length: 6 }, (_, k) => Array.from({ length: 6 }, (_, j) => k === j ? 1e-5 : 0)), b = Array(6).fill(0);
    for (const [h, mu, L] of rows) {
      const w = 1 / (L[i] / mean + .25) ** 2, q = skyBasis(h, mu, i);
      for (let k = 0; k < 6; k++) { b[k] += w * q[k] * L[i] / mean; for (let j = 0; j < 6; j++) a[k][j] += w * q[k] * q[j]; }
    }
    return solve(a, b);
  });
  const q = column(0, y, [0, 0, 0]), beam = [0, 1, 2].map((i) => q ? solar[i] * through(q, i) : 0), top = lum(ambient);
  return [...Array.from({ length: 18 }, (_, k) => fit[k % 3][k / 3 | 0]), ...beam, ...ambient.map((x) => x / top), mean];
}
const from = -.20, span = 1.16, count = 36;
const height = (k) => from + span * (k / (count - 1)) ** 1.7;
let table;
/** 太阳高度正弦 y 处的表：18 个天空系数（平均亮度归一），直射光三色，天光三色，平均亮度。 */
export function skyLight(y, out) {
  table ||= Array.from({ length: count }, (_, k) => entry(Math.min(.95, height(k))));
  const x = Math.min(count - 1.001, Math.max(0, (Math.max(y, from) - from) / span) ** (1 / 1.7) * (count - 1)), i = Math.floor(x), f = x - i;
  for (let k = 0; k < out.length; k++) out[k] = table[i][k] * (1 - f) + table[i + 1][k] * f;
  return out;
}
