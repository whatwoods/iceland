// 与游戏共用解码后的 200 米地形和道路，烘焙时只修正小河。
import fs from 'node:fs';
import { world } from '../drive/island.mjs';

const { geo, roads } = await world();
const paths = JSON.parse(fs.readFileSync(0, 'utf8'));
for (const [points, radius] of paths) {
  const end = points.length - 1, along = [0];
  for (let i = 1; i <= end; i++) {
    const [x, y] = points[i - 1];
    along.push(along[i - 1] + Math.hypot(points[i][0] - x, points[i][1] - y));
  }

  // 以约 250 米的河段定横断面，局部小弯的法线会指向下游。
  const shifts = points.map(([x, y], i) => {
    let a = i, b = i;
    while (a > 0 && along[i] - along[a] < 125) a--;
    while (b < end && along[b] - along[i] < 125) b++;
    const angle = Math.atan2(points[b][1] - points[a][1], points[b][0] - points[a][0]);
    const nx = -Math.sin(angle), ny = Math.cos(angle);
    let best = geo.coarseHeight(x, y), move = 0;
    for (let d = -80; d <= 80; d += 8) {
      // 平坦处服从实测中线，偏移半个格子要能换来约三米的高差。
      const cost = geo.coarseHeight(x + nx*d, y + ny*d) + .00030*d*d;
      if (cost < best) { best = cost; move = d; }
    }
    return [nx*move, ny*move];
  });

  for (let i = 1; i < end; i++) {
    const [x, y] = points[i];
    // 固定汇流点、桥和涉水口，移动量在两侧一百多米内渐变。
    const room = (roads.nearest(x, y, 160)?.d ?? 160) - 48;
    const weight = Math.min(1, room/112, along[i]/135, (along[end] - along[i])/135);
    if (weight <= 0) continue;
    // 按距离平滑偏移量，保留实测小弯，避免密集点把整段拉偏。
    let dx = 0, dy = 0, total = 0;
    for (let j = i; j >= 0 && along[i] - along[j] < 145; j--) add(j);
    for (let j = i + 1; j <= end && along[j] - along[i] < 145; j++) add(j);
    function add(j) {
      const span = along[Math.min(end, j + 1)] - along[Math.max(0, j - 1)];
      const k = (1 - Math.abs(along[j] - along[i])/145)*span;
      dx += k*shifts[j][0];
      dy += k*shifts[j][1];
      total += k;
    }
    points[i] = [x + weight*dx/total, y + weight*dy/total];
    radius[i] *= 1 + weight*(.31*Math.sin(.032*x + .017*y) + .19*Math.sin(.053*y - .019*x));
  }
}
process.stdout.write(JSON.stringify(paths));
