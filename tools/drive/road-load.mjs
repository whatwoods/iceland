// node tools/drive/road-load.mjs
// 沿真实公路每帧前进 2.778 米，固定各层生成器的调用配额。用于复现跨格取消，非设备计时。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import * as T from 'three';
import { world, itinerary, coursePoint, motion } from './island.mjs';
import { Jobs } from '../../src/world/jobs.js';
const { Ground } = await import('../../src/world/ground.js');
const { pavement } = await import('../../src/world/pavement.js');
const { geo, roads, ground: startGround, focus } = await world();
const route = itinerary(roads, 'airport-vik'), start = 18000;
const { x: ox, y: oy } = coursePoint(route, start);
// 启动最后一帧的六张瓦片可能同时完成，旧版本道路在真正开始前就作废。
// 直接执行主入口的等待循环，确认退出时有路面且两层路床匹配刚安装的地形。
async function firstFrame() {
  const { jobs } = startGround;
  const wake = jobs.wake;
  jobs.wake = null;
  const surface = pavement(new T.Scene(), startGround, jobs, { u: { detailLevel: { value: 2 } } });
  const main = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
  const body = main.split('drawProgress(0.94);')[1].split('car.reset(car.x, car.y, car.heading);')[0];
  const boot = compileFunction('return (async()=>{' + body + '})();',
    ['geo', 'ground', 'jobs', 'car', 'sites', 'updateView', 'frame']);
  const version = geo.version;
  const tick = () => new Promise(resolve => setImmediate(resolve));
  let passes = 0;
  async function frame() {
    assert(++passes <= 6, '地形就绪后启动循环仍未退出');
    await tick();
    while (jobs.queue.length) jobs.run(1e8);
    await tick();
  }
  geo.stream(ox, oy);
  const render = () => surface.update(ox, oy, ox, oy, 0, 0);
  await boot(geo, startGround, jobs, { x: ox, y: oy }, { pending: false }, render, frame);
  assert(geo.version > version, '启动测试未覆盖地形换版');
  assert(startGround.beds.every(b => b.version === geo.version), '首帧路床尚未准备好');
  const vertices = surface.mesh.geometry.attributes.position?.count;
  assert(vertices > 0, '首帧缺少路面');
  console.log('首次加载', passes, '轮，地形换版', geo.version - version, '次，路面顶点', vertices);

  // 传送在 tick 内先执行生成队列，再更新道路，最后判断是否可以揭开幕布。
  // 模拟在上一帧与本帧之间交付全部瓦片，以及在本帧的生成队列中才交付最后一张。
  const tickBody = main.split('function tick(now) {')[1];
  const begin = tickBody.split('const generationStart = performance.now();')[1].split('generateMs =')[0];
  const condition = tickBody.match(/if \((!transferring \|\| .*)\) \{/)[1];
  const renderAt = tickBody.indexOf('updateView(game.race');
  assert(renderAt > tickBody.indexOf(begin) && renderAt < tickBody.indexOf(condition));
  const publish = main.match(/road\.update\([^;]+;/)[0];
  const ready = compileFunction(begin + publish + '\nreturn ' + condition,
    ['car', 'geo', 'ground', 'jobs', 'sites', 'transferring', 'travelBudget', 'dt', 'road', 'ox', 'oy', 'mode']);
  for (const between of [true, false]) {
    const { x, y } = between ? coursePoint(itinerary(roads, 'golden-circle'), 3000) : { x: ox, y: oy };
    const car = { x, y, h: 0, heading: 0, wheels: [], body: { visible: true }, speed: 0 };
    geo.stream(x, y);
    const old = geo.version;
    assert(geo.pending.size, '传送未跨越瓦片');
    if (!between) await tick();
    let frames = 0;
    while (!ready(car, geo, startGround, jobs, { pending: false }, true, () => 1e8, 0, surface, x, y, 'chase')) {
      assert(++frames <= 6, '跨瓦片传送未完成');
      await tick();
      while (jobs.queue.length) jobs.run(1e8);
      await tick();
    }
    assert(geo.version > old && frames > 0);
    assert(startGround.beds.every(b => b.version === geo.version), '传送后路床尚未更新');
    assert.equal(surface.mesh.position.x, Math.round(x / 256) * 256 - x);
    assert.equal(surface.mesh.position.z, y - Math.round(y / 256) * 256);
    assert(surface.mesh.geometry.attributes.position.count > 0);
    console.log(between ? '两帧间安装' : '本帧内安装', '传送', frames + 1, '轮，换版', geo.version - old, '次');
  }
  surface.mesh.geometry.dispose();
  surface.mesh.material.dispose();
  jobs.wake = wake;
}
await firstFrame();
await focus(ox, oy);

function windowAt(network = roads) {
  const jobs = new Jobs(), ground = new Ground(geo, network, jobs);
  const road = pavement(new T.Scene(), ground, jobs, { u: { detailLevel: { value: 2 } } });
  const car = motion(ground, 'm3');
  road.navigate(route);
  return { jobs, ground, road, car, bed: ground.beds[0], outer: ground.beds[1] };
}
// 长直道会在路肩构网中途让出。跨区传送可能先清除导航，下一帧才提交新窗口。
{
  const { s } = route.parts.find(({ s }) => s.len > 200 && !s.edge.street && !s.edge.access &&
    !s.edge.village && !s.edge.attr[4] && !s.edge.attr[5]);
  const network = Object.create(roads);
  network.segments = (x, y, r) => r >= 1250 ? [s] : roads.segments(x, y, r);
  const test = windowAt(network);
  const before = test.road.mesh.geometry;
  test.road.update(s.x, s.y, s.x, s.y, 0, 0, null, true, 0, test.car);
  const [job] = test.jobs.queue;
  assert(!job.generator.next().done);
  test.road.navigate(null);
  assert(job.generator.next().done, '已取消的路段继续读取导航');
  assert.equal(test.road.mesh.geometry, before, '已取消的导航在传送后发布了旧路面');
}
const test = windowAt();
const { jobs, bed, outer, road } = test;
const mesh = () => road.mesh.geometry;
const deck = () => jobs.queue.find(j => j.label === 'generate');
const layer = owner => jobs.queue.find(j => j.owner === owner);
function step(job, slots) {
  if (!job) return;
  while (slots-- > 0) {
    if (job.generator.next().done) {
      jobs.queue.splice(jobs.queue.indexOf(job), 1);
      job.resolve();
      break;
    }
  }
}
function update(lane, x, y, limited = false) {
  geo.focusX = x;
  geo.focusY = y;
  lane.ground.update(x, y);
  if (limited) {
    step(layer(bed), 8);
    step(layer(outer), 64);
    step(deck(), 1);
  }
  lane.road.update(x, y, ox, oy, 0, 0, null, true, 55.56, lane.car);
}
function drain(lane, x, y) {
  update(lane, x, y);
  while (lane.jobs.queue.length) lane.jobs.run(1e8);
  update(lane, x, y);
  assert.equal(lane.jobs.queue.length, 0);
}
function equal(a, b, hint) {
  const bytes = v => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  assert(bytes(a).equals(bytes(b)), hint);
}
function verify(x, y) {
  const full = windowAt();
  drain(test, x, y);
  drain(full, x, y);
  for (const [i, expected] of full.ground.beds.entries()) {
    const current = test.ground.beds[i];
    assert.deepEqual([current.x, current.y], [expected.x, expected.y]);
    for (const key of ['data', 'weights']) equal(current[key], expected[key], '路床 ' + key);
  }
  const ref = full.road.mesh.geometry;
  assert.deepEqual(road.mesh.position, full.road.mesh.position);
  for (const key of ['position', 'section', 'crossSection']) equal(mesh().attributes[key].array, ref.attributes[key].array, key);
  equal(mesh().index.array, ref.index.array, '铺装索引');
  ref.dispose();
  full.road.mesh.material.dispose();
}

drain(test, ox, oy);
let previous, guideLo, guideHi, distance = 0, outside = 0, farthest = 0, shortest = Infinity, updates = 0;
for (let frame = 1; frame < 650; frame++) {
  const at = route.progress = start + 55.56 * .05 * frame;
  const { x, y } = coursePoint(route, at);
  update(test, x, y, true);
  const lag = Math.max(Math.abs(x - bed.x - 192), Math.abs(y - bed.y - 192));
  distance = Math.max(distance, lag);
  if (lag > 188) outside++;
  farthest = Math.max(farthest, Math.hypot(x - ox - road.mesh.position.x, oy - y - road.mesh.position.z));
  if (previous !== mesh()) {
    previous = mesh();
    updates++;
    guideLo = Infinity;
    guideHi = -Infinity;
    const section = mesh().attributes.section.array;
    for (let i = 2; i < section.length; i += 3) if (section[i] >= 6) {
      guideLo = Math.min(guideLo, section[i-1]);
      guideHi = Math.max(guideHi, section[i-1]);
    }
  }
  assert(guideLo <= at, '驶出了引导带起点');
  shortest = Math.min(shortest, guideHi - at);
}
console.log('低配额', { outside, distance, farthest, shortest, updates });
assert.equal(outside, 0, '车辆离开近层路床');
assert(shortest > 90, '前方引导带过短');
const end = coursePoint(route, route.progress);
verify(end.x, end.y);

// 跨格后先回到未完成的那格，再试验地形失效与远距离传送。
const x = Math.round(end.x/256)*256, y = Math.round(end.y/256)*256;
drain(test, x, y);
function pending() {
  update(test, x + 256, y);
  step(layer(bed), 3);
  step(deck(), 3);
  const near = layer(bed), active = deck();
  assert(near && active);
  update(test, x + 320, y + 64);
  assert.equal(layer(bed), near, '相邻路床任务反复取消');
  update(test, x + 256, y + 129);
  assert.equal(layer(bed), near);
  assert.equal(deck(), active, '相邻路面任务反复取消');
}
pending();
verify(x + 256, y);
drain(test, x, y);
const before = mesh(), data = bed.data.slice();
const distantData = outer.data.slice();
for (const started of [true, false]) {
  if (started) pending();
  else update(test, x + 256, y);
  geo.version++;
  while (jobs.queue.length) jobs.run(1e8);
  assert.equal(mesh(), before);
  equal(data, bed.data, '旧地形的等待任务污染路床');
  equal(distantData, outer.data, '旧地形的等待任务污染外层路床');
}
drain(test, x, y);
pending();
verify(x - 1024, y - 256);
console.log('邻格回退、换版与远距离传送均与全量重建一致');
