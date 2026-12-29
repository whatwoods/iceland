// node tools/drive/road-levels.mjs。独立枚举桥隧与另一条路的交叉点，在上下两层分别落车并检查轮迹。
import assert from 'node:assert/strict';
import { world, motion } from './island.mjs';
import { arcFrame, roadArcs } from '../../src/world/road-arc.js';
import { junctionStation } from '../../src/world/road-junction.js';
import { roadOffset } from '../../src/world/road-grade.js';

const { roads, ground, focus } = await world(), car = motion(ground, 'open');
const stats = { bridges: 0, tunnels: 0, resets: 0, samples: 0, minGap: Infinity, resetError: 0, contactError: 0 };

function checkLane(edge, at) {
  const arm = { edge, dir: 1 }, out = { nearest: {} };
  for (let i = -16; i <= 16; i++) {
    const d = at + i * .6;
    if (d < 0 || d > edge.length) continue;
    const { s, t } = junctionStation(arm, d), p = arcFrame(s, t, roadArcs(roads, s), {});
    const z = ground.roadSurface(s, t, 0);
    if (!i) {
      car.reset(p.x, p.y, Math.atan2(p.ny, -p.nx));
      const error = Math.abs(car.h - z);
      assert(error < .18, '重置选错路层 ' + edge.id);
      stats.resetError = Math.max(stats.resetError, error);
      stats.resets++;
    }
    for (const offset of [-.86, 0, .86]) {
      const x = p.x + p.nx * offset, y = p.y + p.ny * offset;
      const h = ground.roadSurface(s, t, offset);
      const error = Math.abs(ground.contact(x, y, z + .3, out).h - h);
      assert(error < .12, '车轮跳层 ' + edge.id + ' @ ' + d);
      assert(ground.height(x, y) < h, '地形顶穿车道 ' + edge.id + ' @ ' + d);
      stats.contactError = Math.max(stats.contactError, error);
      stats.samples++;
    }
  }
}

for (const edge of roads.edges) {
  const bridge = edge.attr[4];
  if (!bridge && !edge.attr[5]) continue;
  for (const s of edge.segs) for (const q of roads.segments(s.x + .5 * s.dx, s.y + .5 * s.dy, .5 * s.len)) {
    const other = q.edge;
    if (other.attr[5] || (bridge && other.attr[4])) continue;
    const det = q.dx * s.dy - q.dy * s.dx;
    if (Math.abs(det) < .01) continue;
    const x = s.x - q.x, y = s.y - q.y;
    const u = (x * q.dy - y * q.dx) / det, v = (x * s.dy - y * s.dx) / det;
    if (u < 0 || u > 1 || v < 0 || v > 1) continue;
    const a = s.along + u * s.len, b = q.along + v * q.len;
    // 共享端点是正常接线。螺旋引桥绕回入口上方的第二次相交仍需检查。
    if ((edge.a === other.a && a + b < 1) || (edge.a === other.b && a + other.length - b < 1) ||
        (edge.b === other.a && edge.length - a + b < 1) ||
        (edge.b === other.b && edge.length - a + other.length - b < 1)) continue;
    await focus(s.x + u * s.dx, s.y + u * s.dy);
    const gap = (ground.roadHeight(s, u) - ground.roadHeight(q, v)) * (bridge ? 1 : -1);
    assert(gap > (edge.spiral ? 4 : 5.4), '路层高差不足 ' + edge.id + '/' + other.id + ' @ ' + gap);
    stats.minGap = Math.min(stats.minGap, gap);
    stats[bridge ? 'bridges' : 'tunnels']++;
    checkLane(edge, a);
    checkLane(other, b);
  }
}
assert(stats.bridges >= 121 && stats.tunnels >= 41 && stats.resets === 2 * (stats.bridges + stats.tunnels));
// 桥旁的越野线在挡墙下方。轮胎不能攀上引道，车身也不能横穿墙体。
const { railSpan } = await import('../../src/world/objects.js');
let walls = 0;
for (const edge of roads.edges) if (edge.lift) for (const s of edge.segs) if (s.retaining) {
  await focus(s.x + s.dx * .5, s.y + s.dy * .5);
  const n = Math.ceil(s.len / 12);
  for (let i = 0; i < n; i++) {
    const t = (i + .5) / n;
    if (roadOffset(edge, s.along + s.len * t) < 1.55) continue;
    const wall = railSpan(ground, s, t, s.retaining);
    const p = arcFrame(s, t, roadArcs(roads, s), {}), off = s.retaining * (s.half + 2);
    const x = p.x + off * p.nx, y = p.y + off * p.ny, low = ground.height(x, y);
    assert(Math.abs(ground.contact(x, y, low).h - low) < .2, '挡墙外侧轮胎被抬高 ' + edge.id);
    assert(wall?.parts.some(w => w.bottom < low + .3 && w.top > ground.roadHeight(s, t)), '挡墙缺少碰撞 ' + edge.id);
    walls++;
  }
}
assert(walls > 0);
console.log({ ...stats, walls });
