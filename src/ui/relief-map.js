// 全岛地图的底图：用已经在内存里的 200 m 高程和 100 m 地类现画，不占包体。400 m 一个像素，分帧画。
const LAND = [44, 54, 56], ICE = [126, 146, 158], LAKE = [22, 58, 74], SEA = [11, 18, 23], SHORE = [18, 38, 47];
export function* reliefMap(geo, done) {
  // 全岛还没读完时只有 800 m 高程，先画一张粗的。
  const rough = geo.base800, step = rough ? 4 : 2;
  const w = geo.w / step, h = geo.h / step, W = geo.w, k = geo.coarse, scale = 1 / 8;
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = canvas.getContext('2d'), row = g.createImageData(w, 1), px = row.data;
  const unit = 2 / geo.heightScale, span = 165 * step;
  const at = (i, j) => {
    if (rough) return rough[Math.min(h - 1, Math.max(0, j)) * w + Math.min(w - 1, Math.max(0, i))] / unit;
    const a = Math.min(h - 1, Math.max(0, j)) * 2 * W + Math.min(w - 1, Math.max(0, i)) * 2;
    return (k[a] + k[a + 1] + k[a + W] + k[a + W + 1]) * scale;
  };
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      let sea = 0, lake = 0, ice = 0;
      if (rough) sea = rough[j * w + i] ? 0 : 16;
      else for (let b = 0; b < 4; b++)
        for (let a = 0; a < 2; a++) {
          const pair = geo.classes[(j * 4 + b) * W + i * 2 + a];
          for (const t of [pair >> 4, pair & 15]) t === 0 ? sea++ : t === 1 ? lake++ : (t === 2 || t === 9) && ice++;
        }
      const dx = (at(i + 1, j) - at(i - 1, j)) * unit, dy = (at(i, j + 1) - at(i, j - 1)) * unit;
      const z = at(i, j) * unit - (rough ? 0 : geo.heightBias);
      // 西北来的光为主，西面补一点，沟谷两侧都看得见。
      const n = 1 / Math.hypot(dx, dy, span), sun = (dx * 0.55 - dy * 0.62 + span * 0.56) * n, fill = (dx * 0.8 + span * 0.6) * n;
      const light = 0.42 + 0.95 * Math.max(0, sun) + 0.22 * Math.max(0, fill), high = Math.min(1, Math.max(0, z) / 1400);
      const near = Math.max(0, 1 - Math.max(0, !rough && geo.coast[j * 2 * W + i * 2] ? Math.abs(geo.coast[j * 2 * W + i * 2] - 127) : 127) / 34);
      const wet = sea / 16, pool = lake / 16, frozen = ice / 16, o = i * 4;
      for (let c = 0; c < 3; c++) {
        const land = (LAND[c] * (1 - frozen) + ICE[c] * frozen) * light + high * 14;
        const water = SEA[c] + (SHORE[c] - SEA[c]) * near * near;
        px[o + c] = land * (1 - wet - pool) + water * wet + LAKE[c] * pool;
      }
      px[o + 3] = 255;
    }
    g.putImageData(row, 0, h - 1 - j);
    if (j % 6 === 5) yield;
  }
  done(canvas);
}
