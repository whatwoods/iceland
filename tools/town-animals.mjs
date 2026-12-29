// 实际绘出的羊、马、围栏中心，按路线从车外观察。node tools/town-animals.mjs
import assert from 'node:assert/strict';
import * as T from 'three';
import { world, events, buildCourse, coursePoint } from './drive/island.mjs';
const { roadLife } = await import('../src/world/road-life.js');
const { raced } = await import('../src/world/rocks.js');
const { ground, roads } = await world();
const scene = new T.Scene();
const life = roadLife(scene, ground, { u: { seconds: { value: 7 } } }, {});
const fence = scene.getObjectByName('pastureFence');
const counts = { cells: 0, sheep: 0, horses: 0, pens: 0, onRoad: 0, onCourse: 0, wet: 0, fenceAcross: 0 };
const cells = new Set(), seen = new Set();
for (const e of events.events) {
  const course = buildCourse(roads, e);
  for (let t = 0; t < course.length; t += 220) {
    const car = coursePoint(course, t), { x, y } = car;
    const k = Math.floor(x / 300) * 8192 + Math.floor(y / 300);
    if (cells.has(k)) continue;
    cells.add(k);
    counts.cells++;
    life.render(car, x, y, 0, 2, true, 'summer');
    life.animals.finish();
    for (const mesh of [...life.animals.root.children, fence]) {
      if (mesh !== fence && mesh.name !== 'horse' && mesh.name !== 'sheep') continue;
      const m = mesh.instanceMatrix.array;
      for (let i = 0; i < mesh.count; i++) {
        const j = i * 16;
        if (mesh === fence && m[j + 5] < .3) continue;
        const px = x + m[j + 12], py = y - m[j + 14];
        const key = Math.round(px * 10) + ',' + Math.round(py * 10);
        if (seen.has(key)) continue;
        seen.add(key);
        const near = roads.nearest(px, py, 14);
        const lane = near && near.d < near.s.half + .95;
        const wild = raced(px, py, 1);
        if (mesh === fence) {
          counts.pens++;
          if (lane || wild) counts.fenceAcross++;
          continue;
        }
        counts[mesh.name === 'sheep' ? 'sheep' : 'horses']++;
        if (lane) counts.onRoad++;
        if (wild) counts.onCourse++;
        if (ground.geo.waterDepth(px, py) > .03) counts.wet++;
      }
    }
  }
}
console.log(JSON.stringify(counts));
if (!process.argv.includes('--measure')) {
  assert.ok(counts.sheep > 100 && counts.horses > 5 && counts.pens > 40);
  assert.equal(counts.onRoad + counts.onCourse + counts.wet + counts.fenceAcross, 0);
}
