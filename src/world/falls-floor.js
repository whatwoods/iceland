// 局部高程原始格距 10 米。把两处伸进立面模型的缓坡收回到岩壁后，
// 在补丁解码时处理少量高度节点，地表、落石、轮胎和相机共享结果。
function ease(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// 与 tools/heroes/carve_dettifoss.py 的谷底中心线和半宽一致。
export const canyon = (v) => ({
  centre: 22 * Math.sin(Math.max(0, v) / 170) * ease(20, 140, v),
  half: 68 - 8 * ease(30, 160, v),
});
export const canyonBank = (v, side) => 4 * ease(25, 110, v) * (1 - ease(305, 394, v)) +
  (side > 0 ? 6 * ease(96, 155, v) * (1 - ease(200, 264, v)) : 0);

// 黛提右岸河弯。水线与崖脚之间留一道略高于河床的砾石脊，远侧照旧接上台地。
function basaltBank(u, v, height) {
  if (v <= 48 || v >= 288 || u < 60 || u > 110) return height;
  const { centre, half } = canyon(v);
  const d = u - centre - half;
  const shelf = canyonBank(v, 1) + 8;
  if (d <= 0 || d >= shelf + 8) return height;
  // 墙面后留出约一个高程格给三角面过渡。崖口向外再走 24 米已回到原台地。
  const blend = ease(48, 98, v) * (1 - ease(207, 288, v)) * ease(0, 2, d) * (1 - ease(shelf, shelf + 8, d));
  // 低档水面最多比河床高 2.45 米。脊顶露出水面，留出砾石和岸边通行的高差。
  const bar = 252.1 + 2.80 * ease(0, 2, d) + .22 * Math.sin(.23 * u + .19 * v);
  return height + (bar - height) * blend;
}

// 黑瀑布柱廊向内凹入，底部水潭与上方悬挑柱檐相差约二十米。
// 扣去池后的两片实测斜坡，由柱廊和崖顶草皮接回同一高程。
function plungePool(u, v, height) {
  if (v <= -28 || v >= 12 || Math.abs(u) >= 29) return height;
  const foot = -10.5 + .022 * u * u;
  const blend = ease(-17, -10, v - foot) * (1 - ease(5, 12, v)) * (1 - ease(22, 29, Math.abs(u)));
  const floor = 214.7 + .30 * ease(8, 21, Math.abs(u)) + .15 * ease(2, -8, v);
  return height - Math.max(0, height - floor) * blend;
}

// ISN93 东、北、地标旋角、跨幅。只改高度通道，保留水岸距离。
const sites = {
  dettifoss: [619586.2305, 593273.993, -2.716246908, 310, basaltBank],
  svartifoss: [598962.7857, 393191.8983, .3461870004, 38, plungePool],
};
export function shapeFallsFloor(p, data) {
  const site = sites[p.name];
  if (!site) return;
  const [x, y, angle, reach, shape] = site;
  const c = Math.cos(angle), s = Math.sin(angle), step = p.step ?? 10;
  for (let j = 0; j < p.size; j++) {
    const dy = p.y + step * j - y;
    if (Math.abs(dy) > reach) continue;
    for (let i = 0; i < p.size; i++) {
      const dx = p.x + step * i - x;
      if (Math.abs(dx) > reach) continue;
      const k = (j * p.size + i) * 2;
      data[k] = shape(dx * c + dy * s, dx * s - dy * c, data[k]);
    }
  }
}
