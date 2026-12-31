// 晴空的颜色：开机按太阳高度积分一遍大气散射（瑞利、气溶胶、臭氧），按迎光、背光和高度分格，
// 同一张表给出直射光、天光的颜色，天空、雾、云、地面用的是同一个太阳。
const R = 6371, TOP = 60;
const rayleigh = [.0058, .0135, .0331], ozone = [.00065, .00188, .000085];
const mie = .0030, mieLoss = .0034;
// 太阳光谱乘过日光白平衡：正午的直射光接近白，天空才不发黄。
const solar = [.86, .97, 1.17];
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

// 三档仰角在地平线附近加密。前向散射峰另算，避免把整片迎光天空测成白色。
function entry(y) {
  const sun = [Math.sqrt(1 - y * y), y, 0], row = [];
  const ambient = [0, 0, 0];
  for (const h of [.018, .26, .90]) {
    for (const side of [-.48, .92]) {
      const x = Math.sqrt(1 - h * h) * side;
      const rgb = radiance([x, h, Math.sqrt(1 - h * h - x * x)], sun);
      row.push(...rgb);
      const weight = (.1 + h) * (side > 0 ? .42 : 1);
      for (let i = 0; i < 3; i++) ambient[i] += weight * rgb[i];
    }
  }
  const q = column(0, y, [0, 0, 0]);
  for (let i = 0; i < 3; i++) row.push(q ? solar[i] * through(q, i) : 0);
  const l = lum(ambient);
  return [...row, ...ambient.map(c => c / l)];
}

// 日落前后大气光程变得最快。把一半表项留给地平线上下约七度。
const heights = Array.from({ length: 65 }, (_, i) => {
  const x = (i - 24) / 40;
  return Math.sign(x) * x * x;
});
let table;
export function skyLight(y, out) {
  table ||= heights.map(entry);
  const t = Math.min(64, Math.max(0, 24 + 40 * Math.sign(y) * Math.sqrt(Math.abs(y))));
  const i = Math.min(63, Math.floor(t));
  const f = (Math.max(heights[i], y) - heights[i]) / (heights[i + 1] - heights[i]);
  for (let k = 0; k < out.length; k++) out[k] = table[i][k] * (1 - f) + table[i + 1][k] * f;
  return out;
}
