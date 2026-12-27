export function hash(x,y,k) {
  let n=Math.imul(x^Math.imul(y,374761393)^k,668265263);
  n=Math.imul(n^(n>>>13),1274126177);
  return ((n^(n>>>16))>>>0)/4294967296;
}

// 在环面上逐个补到最空的地方。跨过一格边界的两株也算邻居，
// 任意前缀都是一片均匀但没有行列的草地，三档画质共享根位。
export function meadowRoots(count) {
  const roots = [];
  for (let i = 0; i < count; i++) {
    let best = -1, at;
    for (let j = 0; j < 12; j++) {
      const u = hash(i, j, 311), v = hash(i, j, 751);
      let distance = Infinity;
      for (const [x, z] of roots) {
        const dx = Math.abs(u - x), dz = Math.abs(v - z);
        distance = Math.min(distance, Math.min(dx, 1 - dx) ** 2 + Math.min(dz, 1 - dz) ** 2);
        if (distance <= best) break;
      }
      if (distance > best) {
        best = distance;
        at = [u, v];
      }
    }
    roots.push(at);
  }
  return roots;
}
