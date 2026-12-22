// ISN93 使用 GRS80 椭球和两条标准纬线，原点在北纬 65°、西经 19°。
const rad = Math.PI / 180;
const a = 6378137,
  f = 1 / 298.257222101,
  e = Math.sqrt(f * (2 - f));
const m = (p) => Math.cos(p) / Math.sqrt(1 - (e * Math.sin(p)) ** 2);
const t = (p) => Math.tan(Math.PI / 4 - p / 2) / ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2);
const p1 = 64.25 * rad,
  p2 = 65.75 * rad;
const n = Math.log(m(p1) / m(p2)) / Math.log(t(p1) / t(p2));
const F = (a * m(p1)) / (n * t(p1) ** n),
  rho0 = F * t(65 * rad) ** n;

export function project(lat, lon) {
  const rho = F * t(lat * rad) ** n,
    theta = n * (lon + 19) * rad;
  return [500000 + rho * Math.sin(theta), 500000 + rho0 - rho * Math.cos(theta)];
}

export function unproject(x, y) {
  const dx = x - 500000,
    dy = rho0 - (y - 500000);
  const ts = (Math.hypot(dx, dy) / F) ** (1 / n);
  let phi = Math.PI / 2 - 2 * Math.atan(ts);
  for (let i = 0; i < 4; i++) {
    const q = e * Math.sin(phi);
    phi = Math.PI / 2 - 2 * Math.atan(ts * ((1 - q) / (1 + q)) ** (e / 2));
  }
  return [phi / rad, -19 + Math.atan2(dx, dy) / (n * rad)];
}

export function convergence(lon) {
  return n * (lon + 19);
}

// 雷克雅内斯和西南岸的苔藓熔岩；首都圈和凯夫拉维克的街区除外，和 volcanic-ground.js 的 mossyLava 一致。
export const westLava = (x, y) => x < 372000 && y < 427000
  && Math.hypot((x - 360000) / 9000, (y - 404500) / 8000) > 1 && Math.hypot((x - 326000) / 4500, (y - 392500) / 3500) > 1;
