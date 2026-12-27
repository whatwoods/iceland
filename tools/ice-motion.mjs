// node tools/ice-motion.mjs  逐帧穿过冰湖、钻石滩，检查冰体的远近切换和碎冰显隐。
import assert from 'node:assert/strict';
import * as T from 'three';
import { world } from './drive/island.mjs';
const { project } = await import('../src/world/projection.js');
const { icebergs } = await import('../src/world/ice.js');
const island = await world();
async function readRelief(name) {
  const { LocalRelief } = await import('../src/world/local-relief.js');
  const { default: patches } = await import('../src/generated/relief.json', { with: { type: 'json' } });
  const patch = patches.find(p => p.name === name), relief = new LocalRelief(island.geo);
  relief.wanted = patch;
  const size = patch.size;
  const file = { name: 'relief-' + patch.name + '.png', w: size, h: size, sx: 0, sy: 0 };
  await island.geo.pixels(file, (data) => {
    for (const _ of relief.install(patch, file, null, { format: 'RGBA', data })) {}
  });
  assert.equal(relief.active, patch);
  return relief;
}
const { geo, ground, focus } = island;
geo.relief = await readRelief('diamond-beach');
const scene = new T.Scene(), detailLevel = { value: 2 }, sceneryLevel = { value: 2 };
const update = icebergs(scene, ground, { u: { detailLevel, sceneryLevel } });
const jobs = ground.jobs;
let hard = 0;
for (const [label, lat, lon, steps, dx, dy] of [
  ['湖东', 64.0492, -16.1809, 200, .54, .75],
  ['沙滩', 64.04302, -16.17826, 212, .41, .35],
]) {
  const [cx, cy] = project(lat, lon);
  await focus(cx, cy);
  const tick = (x, y, ox, oy, dt = 0) => update(x, y, ox, oy, true, dt);
  const origin = v => 192 * Math.round(v / 192);
  for (const adaptive of [false, true]) {
    let prior, entered = 0, retired = 0, maxPop = 0, near = 0, changed = 0, snaps = 0, worst = 0;
    let maxTriangles = 0, switches = 0, missing = 0, shortest = Infinity;
    const budgets = [];
    for (let i = 0; i <= steps * 2; i++) {
      const f = steps / 2 - Math.abs(i - steps), x = cx + f * dx, y = cy + f * dy;
      const ox = origin(x), oy = origin(y);
      const tier = adaptive ? 1 + Math.cos(i * Math.PI / 96) : 2;
      detailLevel.value = Math.round(tier);
      sceneryLevel.value = tier;
      if (!i) {
        tick(x, y, ox, oy);
        jobs.run(1e9);
      }
      if (i === steps) geo.version++;
      const begin = process.threadCpuUsage?.() ?? performance.now();
      tick(x, y, ox, oy, i ? 1 / 30 : 0);
      const time = process.threadCpuUsage?.(begin);
      budgets.push(time ? (time.user + time.system) / 1000 : performance.now() - begin);
      jobs.run(.35);
      const snapshot = new Map();
      let triangles = 0;
      scene.traverseVisible(m => {
        if (!m.isMesh) return;
        const count = (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3;
        triangles += count * (m.count ?? 1);
        const { look, transition } = m.geometry.attributes;
        if (!look) return;
        const ma = m.instanceMatrix.array;
        assert(m.count <= m.instanceMatrix.count);
        for (let j = 0; j < m.count; j++) {
          const k = j * 16, key = ma[k + 12] + ' ' + ma[k + 14] + ' ' + look.getW(j);
          const px = ma[k + 12] + m.parent.position.x + ox, py = -ma[k + 14] - m.parent.position.z + oy;
          const radius = Math.max(Math.hypot(ma[k], ma[k+1], ma[k+2]), Math.hypot(ma[k+8], ma[k+9], ma[k+10]));
          const d = Math.hypot(px - x, py - y) - radius;
          const blend = transition?.getX(j) ?? 1, scale = transition?.getY(j) ?? 1;
          const t = { count, d, radius, blend, scale };
          const p = prior?.get(key);
          if (prior && !p) {
            entered++;
            maxPop = Math.max(maxPop, scale);
            if (scale > .10) { missing++; shortest = Math.min(shortest, d); }
          } else if (p) {
            if (p.count !== count) {
              changed++;
              if (d < 45) near++;
              const diff = count > p.count ? blend + (1 - p.blend) : p.blend + (1 - blend);
              worst = Math.max(worst, diff);
              if (diff > .40) snaps++;
            }
            maxPop = Math.max(maxPop, Math.abs(p.scale - scale));
            if (Math.abs(p.scale - scale) > .10) switches++;
          }
          snapshot.set(key, t);
        }
      });
      if (prior) for (const [key, t] of prior) if (!snapshot.has(key)) {
        retired++;
        maxPop = Math.max(maxPop, t.scale);
        if (t.scale > .10) { missing++; shortest = Math.min(shortest, t.d); }
      }
      prior = snapshot;
      maxTriangles = Math.max(maxTriangles, triangles);
    }
    budgets.sort((a, b) => a - b);
    const p50 = budgets[steps], p95 = budgets[Math.floor(steps * 1.9)];
    console.log(JSON.stringify({ label, adaptive, frames: budgets.length, changed, near, snaps, worst, entered, retired, missing, shortest, switches, maxPop, maxTriangles, p50, p95 }));
    hard += missing + snaps + switches;
  }
}
assert.equal(hard, 0, '碎冰突现、整块消失或近处硬切');
