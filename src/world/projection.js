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

// 苔藓熔岩的范围只在这里定：着色器、苔垫、散石和草都从这份来。
export const lavaZones = {
  // 雷克雅内斯和西南岸：东缘、北缘的渐变带；core 是按是非判断时的界线。
  west: { x: [365000, 390000], y: [412000, 438000], core: [372000, 427000] },
  // [中心东, 中心北, 半径东, 半径北, 渐变起, 渐变止]：辛格维利尔、拉基。
  fields: [[400500, 419500, 11500, 15000, .72, 1.18], [536000, 359000, 26000, 15000, .70, 1.20]],
  // 首都圈和凯夫拉维克的街区不是熔岩苔藓地。
  towns: [[360000, 404500, 9000, 8000], [326000, 392500, 4500, 3500]],
};
export function westLava(x,y) {
  if (x >= lavaZones.west.core[0] || y >= lavaZones.west.core[1]) return false;
  for (const [cx,cy,rx,ry] of lavaZones.towns)
    if (Math.abs(x-cx)<=rx && Math.abs(y-cy)<=ry && Math.hypot((x-cx)/rx,(y-cy)/ry) <= 1) return false;
  return true;
}
