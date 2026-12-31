// 哈帕广场高于临水地形，教堂下口的步道跨过碎石坡。只在对应网格在场时，
// 让轮子接触画面里的同一个三角形。立面、阶梯与花台不参与地面高度。
export const approachStone = 61.125; // 画面与 61 号阶石相同
export const rainbowPaving = 61.25;
export const gorgeRim = Math.fround(81.2);
const cell = v => Math.floor(v / 3);
export const pavingSurfaces = { skogafoss: 89, fjadrargljufur: gorgeRim, harpa: 55, hallgrimskirkja: 53, seydisfjardarkirkja: rainbowPaving, akureyrarkirkja: approachStone };

// 哈帕和哈尔格林姆斯相距不到一公里，常会同时加载。换档、卸载只动各自的一项。
// 仅在地标进出时分配数组。轮胎每次采样先检查局部范围，靠近其中一处才进格查询。
export function pavingLayers() {
  const slots = new Map();
  let active = [];
  function combined(x, y, h) {
    for (let i = 0; i < active.length; i++) h = active[i](x, y, h);
    return h;
  }
  return {
    get contact() { return active.length > 1 ? combined : active[0] ?? null; },
    set(site, floor) {
      if (floor) slots.set(site, floor);
      else if (!slots.delete(site)) return;
      active = [...slots.values()];
    },
  };
}

export function* pavingContact(site, geometry, base) {
  const surface = pavingSurfaces[site.id];
  const range = surface === gorgeRim ? 340 : surface === 89 ? 230 : 135;
  const p = geometry.attributes.position.array, mat = geometry.attributes.surface.array;
  const indices = geometry.index.array, bins = new Map();
  // 地标局部三米格，逐帧建表。地表采样不遍历全广场。
  for (let i = 0; i < indices.length; i += 3) {
    if (i % 768 === 765) yield;
    const a = indices[i] * 3;
    if (mat[a + 2] !== surface) continue;
    const b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const x = p[a], z = p[a + 2];
    const det = (p[b] - x) * (p[c + 2] - z) - (p[c] - x) * (p[b + 2] - z);
    if (Math.abs(det) < 1e-8) continue;
    const x0 = cell(Math.min(x, p[b], p[c])), x1 = cell(Math.max(x, p[b], p[c]));
    const z0 = cell(Math.min(z, p[b + 2], p[c + 2])), z1 = cell(Math.max(z, p[b + 2], p[c + 2]));
    for (let u = x0; u <= x1; u++) for (let v = z0; v <= z1; v++) {
      const key = u + 128 * v;
      let bucket = bins.get(key);
      if (!bucket) bins.set(key, bucket = []);
      bucket.push(i);
    }
  }
  return function floor(X, Y, terrain) {
    const dx = X - site.x, dy = Y - site.y;
    if (Math.abs(dx) > range || Math.abs(dy) > range) return terrain;
    const x = dx * site.cs + dy * site.sn, z = dx * site.sn - dy * site.cs;
    const bucket = bins.get(cell(x) + 128 * cell(z));
    if (bucket) for (let j = 0; j < bucket.length; j++) {
      const i = bucket[j], a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      const px = x - p[a], pz = z - p[a + 2];
      const ux = p[b] - p[a], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vz = p[c + 2] - p[a + 2];
      const k = 1 / (ux * vz - vx * uz), u = (px * vz - pz * vx) * k;
      if (u < -1e-7 || u > 1.0000001) continue;
      const v = (pz * ux - px * uz) * k;
      if (v >= -1e-7 && u + v <= 1.0000001)
        return Math.max(terrain, base + (1 - u - v) * p[a + 1] + u * p[b + 1] + v * p[c + 1]);
    }
    return terrain;
  };
}
