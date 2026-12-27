// 站在同一个位置，前后两个方向的路牌交错求解，结果应与独立求解相同。
// 可传旧构建的 src/world/towns.js 路径，对同一路网逐个核对距离和名称。
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { Roads } from '../../src/world/roads.js';
import graph from '../../src/generated/roads.js';
import { project } from '../../src/world/projection.js';
import { snapRoad } from '../../src/world/navigation.js';
import { towns } from '../../src/world/itineraries.js';
import { townSigns } from '../../src/world/towns.js';

const roads = new Roads();
for (const _ of roads.build(graph));
const points = [
  [64.14709325, -21.93664998], [63.41817849, -19.00408235], [63.99716, -22.62475], ...towns.map(t => t.slice(1, 3)),
].map(ll => snapRoad(roads, ...project(...ll)));
for (let i = 0; i < 1700; i += 31) {
  const { segs } = roads.edges[(i * 13337 + 77) % roads.edges.length];
  if (segs.length) points.push({ s: segs[Math.floor(segs.length / 2)], t: .28 });
}
const oldPath = process.argv[2];
const reference = oldPath ? (await import(pathToFileURL(oldPath))).townSigns : townSigns;
const now = process.threadCpuUsage || process.cpuUsage;
function measure(resolve, interleave) {
  const start = now(), show = resolve(roads), result = [];
  for (const p of points) {
    const directions = [1, -1].map(dir => show(p, dir));
    const pair = [];
    while (directions.some(Boolean)) {
      for (let i = 0; i < 2; i++) {
        const it = directions[i];
        if (!it) continue;
        const step = it.next();
        if (step.done) {
          pair[i] = step.value;
          directions[i] = null;
        }
        if (!interleave) break;
      }
    }
    result.push(...pair);
  }
  const { user, system } = now(start);
  return { result, ms: Math.round((user + system) / 1000) };
}
const serial = measure(reference, false), alternate = measure(townSigns, true);
assert.deepEqual(alternate.result, serial.result);
for (const signs of serial.result) {
  assert.ok(signs.length <= 2);
  if (signs.length === 2) assert.ok(signs[0][1] <= signs[1][1] && signs[0][0] !== signs[1][0]);
  // 终点桩号由两个单精度数相加。与双精度边长相减时，恰在镇中心仍可能相差几微米。
  for (const [name, d] of signs) assert.ok(Number.isFinite(d) && d >= -.001 && towns.some(t => t[0] === name));
}
console.log(points.length, '个位置前后两向，逐项交错求解与独立求解一致，线程 CPU 毫秒', serial.ms, alternate.ms);
