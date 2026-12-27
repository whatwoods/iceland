// node tools/drive/roadbed-shift.mjs [--all] [--reference 同期旧版ground.mjs]
// 对比同一地形版本下移动窗口与完整重建。先生成路网，计时只含两层路床各自的生成器。
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { world, project, events, itinerary, buildCourse, coursePoint } from './island.mjs';
import { Jobs } from '../../src/world/jobs.js';
const { Ground } = await import('../../src/world/ground.js');
const ref = process.argv.indexOf('--reference');
const Reference = ref < 0 ? Ground : (await import(pathToFileURL(process.argv[ref + 1]))).Ground;
const all = process.argv.includes('--all');
const now = process.threadCpuUsage || process.cpuUsage;
const { geo, roads, focus } = await world();
const pair = [new Reference(geo, roads, new Jobs()), new Ground(geo, roads, new Jobs())];
const metrics = () => ({ calls: 0, updates: 0, cpu: 0 });
const totals = [pair.map(metrics), pair.map(metrics)];
const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
function equal(a, b, label) {
  if (!a && !b) return;
  if (a && b && a.constructor === b.constructor && bytes(a).equals(bytes(b))) return;
  const i = a && b ? a.findIndex((v, k) => !Object.is(v, b[k])) : -1;
  assert.fail(label + ' 第 ' + i + ' 格，完整重建 ' + a?.[i] + '，平移 ' + b?.[i]);
}
function sameBed(a, b, label) {
  assert.deepEqual([a.x, a.y], [b.x, b.y], label);
  for (const key of ['data', 'weights']) equal(a[key], b[key], label + ' ' + key);
  for (const key of ['position', 'uv', 'index']) equal(a.cover?.[key], b.cover?.[key], label + ' cover.' + key);
}
function snapshot(g) {
  return g.beds.map(b => ({ x: b.x, y: b.y, data: b.data.slice(), weights: b.weights.slice(), cover: b.cover }));
}
function checkUnpublished(g, before) {
  for (const [i, b] of before.entries()) sameBed(b, g.beds[i], '窗口完成前已改变路床');
}
function drain(g, index) {
  while (g.jobs.queue.length) {
    const job = g.jobs.queue.shift(), k = g.beds.indexOf(job.owner);
    const start = now();
    let calls = 1;
    while (!job.generator.next().done) calls++;
    const { user, system } = now(start);
    if (index !== undefined) {
      const t = totals[k][index];
      t.calls += calls;
      t.updates++;
      t.cpu += user + system;
    }
    job.resolve();
  }
}
function interleave(g, x, y) {
  g.update(x, y);
  // 两档轮流让出，排队后车辆继续向前。远端洞口仍应按请求时的取样中心计算。
  geo.focusX = x + 18;
  geo.focusY = y - 25;
  try {
    while (g.jobs.queue.length) {
      const job = g.jobs.queue.shift();
      if (job.generator.next().done) job.resolve();
      else g.jobs.queue.push(job);
    }
  } finally {
    geo.focusX = x;
    geo.focusY = y;
  }
}
function location(tag, meters) {
  const event = events.events.find(e => e.id === tag);
  const path = event ? buildCourse(roads, event) : itinerary(roads, tag);
  const { x, y } = coursePoint(path, meters);
  return [x, y];
}
const places = [
  ['熔岩', ...location('airport-vik', 18000)],
  ['隧道', ...project(65.012011, -14.198798)],
  ['城区', ...project(64.14709325, -21.93664998)],
];
if (all) places.push(
  ['机场', ...project(63.99716399, -22.62475587)],
  ['短桥', ...location('road-06', 1300)],
  ['高地', ...location('f35', 24600)],
  ['维克', ...project(63.41817849, -19.00408235)],
  ['斯科加', ...location('road-08', 1200)],
  ['黄金圈', ...location('golden-circle', 3000)],
  ['鲸湾长隧道', 359531, 426269],
);
const shifts = [[0,0], [64,0], [128,64], [192,64], [256,0], [320,-64], [384,-64], [384,-128],
  [256,-256], [0,-256], [-256,0], [-256,256], [0,256], [0,0]];
let checks = 0;
for (const [tag, x, y] of places) {
  await focus(x, y);
  const moving = tag === '鲸湾长隧道' && new Ground(geo, roads, new Jobs());
  const entryX = Math.round(x / 256) * 256, entryY = Math.round(y / 256) * 256;
  for (const [n, [dx, dy]] of shifts.entries()) {
    const px = entryX + dx, py = entryY + dy;
    // 冻结已加载瓦片，只移动采样中心。长隧道远端可能穿过残差地形的混合带。
    geo.focusX = px;
    geo.focusY = py;
    // 同坐标下交替先后，避免总由其中一方承担 JIT 预热。第一帧全量生成不计入平移。
    for (const i of n % 2 ? [1, 0] : [0, 1]) {
      const g = pair[i];
      if (i === 0) {
        // 旧版跨两层共享纵坡，可能留下上一次 3 km 外的端点。对照组每个坐标从空缓存起步。
        for (const bed of g.beds) bed.blocks = null;
        for (const p of g.profiles) p.version = -1;
        for (const p of g.crossProfiles) p.version = -1;
      }
      g.update(px, py);
      drain(g, n ? i : undefined);
    }
    if (moving) interleave(moving, px, py);
    for (const [i, bed] of pair[0].beds.entries()) {
      sameBed(bed, pair[1].beds[i], tag + ' ' + n + ' 层 ' + i);
      if (moving) sameBed(bed, moving.beds[i], '错时生成 ' + tag + ' ' + n + ' 层 ' + i);
      checks++;
    }
  }
}
for (const [i, [full, moved]] of totals.entries()) {
  assert.equal(full.updates, moved.updates);
  assert.ok(moved.calls < full.calls, '平移后没有减少生成步骤');
  console.log(i ? '外层' : '近层', full.updates, '次更新，生成步骤', full.calls, '→', moved.calls,
    '线程 CPU', Math.round(full.cpu / 1000), '→', Math.round(moved.cpu / 1000), 'ms');
}
console.log(places.length, '处', checks, '份路床逐字节一致');

// 两条道路交叉的格点上，路段顺序改变会改变胜出的高程。地形换版后即使坐标不变也要重采。
const x = 320000, y = 410112;
const road = (dx, dy, z) => ({ x: x - dx / 2, y: y - dy / 2, dx, dy, len: 100, z, half: 3,
  edge: { street: true, attr: ['', '', 0, 2, 0, 0] } });
const h = road(100, 0, 3), v = road(0, 100, 6);
const terrain = { version: 1, type: () => 8, base: () => 0 };
const g = new Ground(terrain, { segments: cx => cx > x ? [v, h] : [h, v] }, new Jobs());
g.roadHeight = s => s.z;
g.natural = () => terrain.version;
function crossing(dx, layer, height) {
  g.update(x + dx, y);
  drain(g);
  const b = g.beds[layer], index = ((y - b.y) / b.step) * b.size + (x - b.x) / b.step;
  assert.equal(b.data[index], Math.fround(height - .21 - terrain.version));
}
crossing(0, 0, 6);
crossing(64, 0, 3);
crossing(256, 1, 3);
crossing(0, 1, 6);
const before = snapshot(g);
g.update(x + 256, y + 256);
for (const job of g.jobs.queue) for (let i = 0; i < 3; i++) assert.equal(job.generator.next().done, false);
checkUnpublished(g, before);
terrain.version++;
drain(g);
checkUnpublished(g, before);
crossing(0, 0, 6);
crossing(0, 1, 6);
console.log('路口顺序、地形换版和更新中断通过');
