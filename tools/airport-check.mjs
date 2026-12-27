// node tools/airport-check.mjs
// 同一份占地用于 KEF 站台模型、镜头和车辆碰撞。载入实际的 10 米高程补丁。
import assert from 'node:assert/strict';
import { cars, motion, nav, project, run, world } from './drive/island.mjs';

const { terminalBoxes, terminal } = await import('../src/world/airport-terminal.js');
const { apronGLSL } = await import('../src/world/airport-apron.js');
assert.doesNotMatch(apronGLSL, /--/, '站前铺装坐标展开后不能产生 GLSL 自减符');
const { LandmarkMesh } = await import('../src/world/site-mesh.js');
const { siteRows } = await import('../src/world/site-solids.js');
const { sites } = await import('../src/world/landmarks.js');
const { houses } = await import('../src/world/settlement-data.js');
const { drawBuilding } = await import('../src/world/building-form.js');
const { airport } = await import('../src/world/itineraries.js');
const { default: patches } = await import('../src/generated/relief.json');
const { geo, roads, ground, focus } = await world();
const id = 'keflavik-airport', site = sites.find(s => s.id === id);
const { x, y, cs, sn } = site;
const projectSite = (u, v) => [x + u * cs + v * sn, y + u * sn - v * cs];
const local = (a, b) => [(a - x) * cs + (b - y) * sn, (a - x) * sn - (b - y) * cs];
const patch = patches.find(v => v.name === id);
const file = { name: 'relief-' + id + '.png', w: patch.size, h: patch.size, sx: 0, sy: 0 };
geo.relief.wanted = patch;
await geo.pixels(file, data => {
  for (const _ of geo.relief.install(patch, file, null, { format: 'RGBA', data })) {}
});
await focus(x, y);
assert.equal(geo.relief.active, patch);
const relative = (u, v) => geo.base(...projectSite(u, v)) - geo.base(x, y);
const boxes = siteRows.filter(q => q[5] === id);
assert.equal(boxes.length, terminalBoxes.length);
const costs = [];
for (const detailed of [false, true]) {
  const mesh = new LandmarkMesh();
  for (const _ of terminal(mesh, detailed, relative)) {}
  for (const _ of mesh.build()) {}
  assert(mesh.positions.every(Number.isFinite));
  costs.push(mesh.indices.length / 3);
  // 每个碰撞矩形的四个角都能在真实模型中找到触地顶点，远处也保留。
  for (const [a, b, w, d] of boxes) {
    const [u, v] = local(a, b);
    assert.equal(geo.type(a, b), 8, '站前和机坪应为铺装');
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      const p = u + i * w * .46, q = v + j * d * .46;
      const h = ground.height(...projectSite(p, q)) - geo.base(x, y);
      const found = mesh.positions.some((v, k, pos) => k % 3 === 0 && Math.abs(v - p) < .003 &&
        Math.abs(pos[k + 2] - q) < .003 && pos[k + 1] <= h + .05);
      assert(found, '碰撞角未落地 ' + [p, q, h]);
    }
  }
}
assert(costs[0] < 2600 && costs[1] < 5400);

const stop = [...houses(x, y, 350)].find(([px, py, w, d]) => w === 96 && d === 4);
assert(stop, '开场取车长廊');
const walls = [], parts = [];
const [sx, sy] = stop;
drawBuilding(stop, { ground, x: sx, y: sy, tier: 2, plots: new Map(), coastal: () => false,
  add: (...args) => parts.push(args), wall: (...args) => walls.push(args) });
assert.equal(walls.length, 1);
assert.deepEqual(walls[0].slice(4, 7), [stop[2] * .92, stop[3] * .92, stop[4]]);
assert.equal(walls[0][11], 4, '开场长廊四处入口');
assert(parts.length < 60);

const edges = new Set();
let minDistance = Infinity, samples = 0;
for (const s of roads.segments(x, y, 440)) {
  const n = Math.ceil(s.len / .125);
  for (let i = 0; i <= n; i++) {
    const [u, v] = local(s.x + s.dx * i / n, s.y + s.dy * i / n);
    if (Math.abs(u) > 300 || Math.abs(v) > 250) continue;
    edges.add(s.edge.id);
    samples++;
    for (const [a, b, w, d] of terminalBoxes) {
      const dx = Math.max(0, Math.abs(u - a) - .5 * w), dy = Math.max(0, Math.abs(v - b) - .5 * d);
      minDistance = Math.min(minDistance, Math.hypot(dx, dy) - s.half);
    }
  }
}
assert(edges.size >= 82 && samples > 30000 && minDistance - .0625 > 13, '保留道路和路肩净空');
const spawn = nav.snapRoad(roads, ...project(...airport));
assert.equal(geo.type(spawn.x, spawn.y), 8);
for (const key of Object.keys(cars)) {
  const m = motion(ground, key);
  m.reset(spawn.x, spawn.y, Math.atan2(spawn.s.dx, spawn.s.dy));
  run(m, 1);
  assert(!m.collisions && m.core.wheels.every(t => t.contact && t.load > 0), '取车落地 ' + key);
}
console.log({ siteBoxes: boxes.length, triangles: costs, corridor: parts.length, edges: edges.size,
  samples, clearance: +minDistance.toFixed(2), cars: Object.keys(cars).length });
