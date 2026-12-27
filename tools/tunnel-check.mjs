// node tools/tunnel-check.mjs
// 真路网和高程。检查覆土是否封住地形槽，车内是否仍走原有路床。
import assert from 'node:assert/strict';
import { world, project } from './drive/island.mjs';
import { convergence } from '../src/world/projection.js';
import { tunnelCover } from '../src/world/tunnel-cover.js';

const { ground, roads, focus } = await world();
const [x, y] = project(65.012011, -14.198798);
await focus(x, y);
const origin = roads.nearest(x, y), angle = (160.089001 - convergence(-14.198798)) * Math.PI / 180;
const sign = Math.sign(origin.s.dx * Math.sin(angle) + origin.s.dy * Math.cos(angle));
const cover = ground.beds[1].cover;
assert(cover && !ground.beds[0].cover, 'R11 覆土应随外圈路床换入一次');

function finish(iter) {
  while (true) {
    const { done, value } = iter.next();
    if (done) return value;
  }
}

// 在地表投影上沿重心坐标插值，和着色器一样只取向上的面。
function probe(mesh, x, y, heights) {
  const { position: p, index } = mesh;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
    const bx = p[b] - p[a], by = p[b + 1] - p[a + 1], cx = p[c] - p[a], cy = p[c + 1] - p[a + 1];
    const area = bx * cy - by * cx;
    if (area <= 0) continue;
    const dx = x - p[a], dy = y - p[a + 1];
    const u = (dx * cy - dy * cx) / area, v = (dy * bx - dx * by) / area;
    if (u >= 0 && v >= 0 && u + v <= 1) {
      if (!heights) return true;
      return (1 - u - v) * heights[a / 3] + u * heights[b / 3] + v * heights[c / 3];
    }
  }
}

// 着色器以原高程作上限参考。这里用 CPU 地图采样，允许与 GPU 地形微起伏有小量偏差。
const heights = Array.from({ length: cover.position.length / 3 }, (_, i) => {
  const { position: p, uv } = cover;
  const px = p[3 * i], py = p[3 * i + 1], side = -p[3 * i + 2] - 1;
  const radius = Math.max(Math.abs(px - x), Math.abs(py - y));
  const sink = .08 + .82 * Math.max(0, side - 21 - Math.min(92, .10 * radius));
  const z = uv[2 * i], mix = uv[2 * i + 1];
  return z + mix * Math.max(0, ground.natural(px, py) - sink - z);
});
const profile = [];
for (const distance of [40, 84, 204, 384, 1204, 1904]) {
  const [px, py] = roads.ahead(origin, sign, distance);
  const { s, t } = roads.nearest(px, py);
  assert(s.edge.attr[5]);
  const road = ground.roadHeight(s, t), natural = ground.natural(px, py);
  const roof = probe(cover, px, py, heights);
  assert(roof > road + 4.92, `拱顶净空不足 ${distance} m`);
  assert(Math.abs(roof - natural) < 3, `覆土偏离原山体 ${distance} m`);
  const contact = ground.contact(px, py, road + 1.25);
  assert(contact.hit && Math.abs(contact.h - road) < .2, '洞内接地被抬起');
  profile.push([distance, road, ground.height(px, py), natural, roof].map(v => +v.toFixed(2)));
}
console.log('R11 距离、路面、路床、原山体、覆土', profile, '本地三角面', cover.index.length / 3);

const tunnels = roads.edges.filter(e => e.attr[5]);
let portals = 0, covered = 0, samples = 0, triangles = 0;
for (const e of tunnels) {
  for (const node of [e.a, e.b])
    if (!roads.links[node].some(([other]) => other !== e && other.attr[5])) portals++;
  const mesh = finish(tunnelCover(ground, e.segs));
  if (mesh) {
    covered++;
    assert.equal(mesh.index.length % 3, 0);
    assert(mesh.position.every(Number.isFinite) && mesh.uv.every(Number.isFinite));
    assert(mesh.index.every(i => 3 * i < mesh.position.length));
    const { position: p, index } = mesh;
    for (let i = 0; i < index.length; i += 3) {
      const a = 3 * index[i], b = 3 * index[i + 1], c = 3 * index[i + 2];
      assert((p[b] - p[a]) * (p[c + 1] - p[a + 1]) > (p[b + 1] - p[a + 1]) * (p[c] - p[a]),
        `隧道 ${e.id} 覆土有朝下的面`);
    }
    triangles += mesh.index.length / 3;
  }
  for (const s of e.segs) {
    const count = Math.ceil(s.len / 12);
    for (let j = 0; j < count; j++) {
      const t = (j + .5) / count, px = s.x + s.dx * t, py = s.y + s.dy * t;
      if (!ground.geo.type(px, py) || ground.natural(px, py) < ground.roadHeight(s, t) + 12) continue;
      assert(mesh && probe(mesh, px, py), `隧道 ${e.id} 里程 ${s.along + t * s.len} 漏天`);
      samples++;
    }
  }
}
assert(samples > 3000, '全岛覆土检查采样不足');
console.log({ tunnels: tunnels.length, portals, covered, samples, triangles });

await focus(...project(65.64366, -16.810227));
assert(!ground.beds[1].cover, '离开隧道后旧网格未退出');
