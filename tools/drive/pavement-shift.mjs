// node tools/drive/pavement-shift.mjs [--all] [--reference 同期旧版pavement.mjs]
// 比较实际发布的缓冲、索引和导航参数。使用两套互不预热的路口缓存。
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import * as T from 'three';
import { world, project, events, itinerary, buildCourse, coursePoint, motion } from './island.mjs';
import { Jobs } from '../../src/world/jobs.js';
import places from '../../src/generated/places.js';
const { pavement } = await import('../../src/world/pavement.js');
const all = process.argv.includes('--all'), ref = process.argv.indexOf('--reference');
const baseline = ref < 0 ? pavement : (await import(pathToFileURL(process.argv[ref + 1]))).pavement;
const island = await world(), { geo, roads, ground } = island;
const climate = { u: { detailLevel: { value: 2 } } };
const now = process.threadCpuUsage || process.cpuUsage;
const stats = () => ({ builds: 0, steps: 0, cpu: 0 });
function lane(factory) {
  const g = Object.create(ground);
  g.roads = Object.create(roads);
  g.sectionEnds = new WeakMap();
  g.profiles = Array.from({ length: 1024 }, () => ({ key: null }));
  g.crossProfiles = Array.from({ length: 1024 }, () => ({ key: null }));
  g.contactSection = {};
  const jobs = new Jobs();
  const create = () => factory(new T.Scene(), g, jobs, climate);
  return { create, g, jobs, road: create(), first: stats(), move: stats() };
}
const [full, moving] = [lane(baseline), lane(pavement)];
const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
function equal(a, b, label) {
  if (bytes(a).equals(bytes(b))) return;
  const k = a.findIndex((v, i) => !Object.is(v, b[i]));
  assert.fail(label + ' 长度 ' + a.length + '/' + b.length + ' 第 ' + k + ' 项 ' + a[k] + '/' + b[k]);
}
let vertices = 0, indices = 0, builds = 0, views = 0, total = 0, submitted = 0;
// 不读裁剪块的包围盒。被跳过的每个三角形都要有一张裁剪平面排除它的三个顶点。
function visibility(label, mesh, eye, multi) {
  const g = mesh.geometry, p = g.attributes.position.array, ix = g.index.array;
  const bits = new Uint8Array(p.length / 3);
  const m = new T.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse).multiply(mesh.matrixWorld).elements;
  for (let i = 0; i < p.length; i += 3) {
    const a = p[i], b = p[i+1], c = p[i+2];
    const x = m[0]*a + m[4]*b + m[8]*c + m[12], y = m[1]*a + m[5]*b + m[9]*c + m[13];
    const z = m[2]*a + m[6]*b + m[10]*c + m[14], w = m[3]*a + m[7]*b + m[11]*c + m[15];
    bits[i/3] = (x < -w) | (x > w)<<1 | (y < -w)<<2 | (y > w)<<3 | (z < -w)<<4 | (z > w)<<5;
  }
  mesh.onBeforeRender({ extensions: { has: () => multi } }, null, eye, g);
  let end = 0;
  for (let i = 0; i <= mesh._multiDrawCount; i++) {
    const last = i === mesh._multiDrawCount;
    const start = last ? ix.length : mesh._multiDrawStarts[i] / ix.BYTES_PER_ELEMENT;
    const count = last ? 0 : mesh._multiDrawCounts[i];
    assert(start >= end && start % 3 === 0 && count % 3 === 0 && (last || count > 0), label);
    for (let k = end; k < start; k += 3)
      if (!(bits[ix[k]] & bits[ix[k+1]] & bits[ix[k+2]])) assert.fail(label + ' 误裁三角形 ' + k / 3);
    end = start + count;
    submitted += count;
  }
  total += ix.length;
  views++;
}
function cameras(label, road) {
  const { mesh, uniforms } = road, car = uniforms.car.value;
  mesh.updateMatrixWorld();
  for (let i = 0; i < 4; i++) {
    const eye = new T.PerspectiveCamera(45 + 9*i, 1.45 + i*.31, .22, 62000);
    eye.position.copy(car).add(new T.Vector3(-6 + i, i === 3 ? 45 : 3, 2*i));
    eye.rotation.set(i === 3 ? -1.4 : i * .16 - .2, .78 * builds + i * Math.PI, .05, 'YXZ');
    eye.projectionMatrix.elements[8] = (i - 1.5) / 512;
    eye.updateMatrixWorld();
    visibility(label, mesh, eye, i % 2 === 0);
  }
  const cube = new T.CubeCamera(.32, 14000, null);
  cube.coordinateSystem = T.WebGLCoordinateSystem;
  cube.updateCoordinateSystem();
  cube.position.copy(car);
  cube.updateMatrixWorld();
  for (const eye of cube.children) visibility(label, mesh, eye, true);
}
function compare(label) {
  const a = full.road.mesh.geometry, b = moving.road.mesh.geometry;
  for (const key of ['position','section','crossSection']) equal(a.attributes[key].array, b.attributes[key].array, label + ' ' + key);
  equal(a.index.array, b.index.array, label + ' index');
  assert(a.index.count && a.attributes.position.count === a.attributes.section.count);
  assert.equal(a.attributes.crossSection.count, a.attributes.position.count);
  assert.deepEqual(full.road.mesh.position, moving.road.mesh.position);
  for (const key of ['routeAt','routeLength','routeSpeed','routeScale','lapLength','origin'])
    assert.deepEqual(full.road.uniforms[key].value, moving.road.uniforms[key].value, label + ' ' + key);
  cameras(label, moving.road);
  vertices += a.attributes.position.count;
  indices += a.index.count;
  builds++;
}
function update(lane, x, y, car) {
  lane.road.update(x, y, Math.round(x / 1024)*1024, Math.round(y / 1024)*1024,
    car.h, car.heading, car.core.wheels[0], true, car.speed, car);
}
function drain(lane, stat) {
  const start = now();
  let steps = 0;
  while (lane.jobs.queue.length) {
    const job = lane.jobs.queue.shift();
    while (!job.generator.next().done) steps++;
    job.resolve();
    steps++;
  }
  const { user, system } = now(start);
  if (stat && steps) {
    stat.builds++;
    stat.steps += steps;
    stat.cpu += user + system;
  }
}
function apply(x, y, car, route, label, action) {
  geo.focusX = x; geo.focusY = y;
  for (const lane of builds % 2 ? [moving, full] : [full, moving]) {
    if (lane === full) {
      if (ref < 0) {
        // 默认对照每次从空网格生成，同一地形版本下保留原有路口缓存。
        lane.road.mesh.geometry.dispose();
        lane.road.mesh.material.dispose();
        lane.road = lane.create();
        lane.road.navigate(route);
      }
      for (const p of lane.g.profiles) p.version = -1;
      for (const p of lane.g.crossProfiles) p.version = -1;
    }
    if (action === 'first' || action === 'navigate') lane.road.navigate(route);
    update(lane, x, y, car);
    // 长隧道口进入地形混合带时，让车在后台生成期间继续前行。
    if (lane === moving && label.startsWith('鲸湾隧道/')) {
      geo.focusX += 54;
      geo.focusY -= 27;
    }
    drain(lane, lane[action]);
    geo.focusX = x; geo.focusY = y;
    update(lane, x, y, car);
    assert(!lane.jobs.queue.length, '同一位置不应重复生成');
  }
  compare(label);
}
function location(tag, meters) {
  const event = events.events.find(e => e.id === tag);
  const path = event ? buildCourse(roads, event) : itinerary(roads, tag);
  const { x, y } = coursePoint(path, meters);
  path.progress = meters;
  return [x, y, path];
}
const [fx, fy] = places.fords.find(([x, y]) => {
  const q = roads.nearest(x, y, 10);
  return q && !q.s.edge.attr[4];
});
const samples = [
  ['机场公路',...location('airport-vik',18000)],
  ['城区',...project(64.14709325,-21.93664998)],
  ['斯科加',...location('road-08',1200)],
  ['鲸湾隧道',359531,426269],
  ['涉水',fx,fy],
];
if (all) samples.push(
  ['R11',...project(65.012011,-14.198798)], ['机场',...project(63.99716399,-22.62475587)],
  ['桥头',...location('road-06',1300)], ['F35',...location('f35',24600)],
  ['维克',...project(63.41817849,-19.00408235)],
);
const shifts = [[0,0],[256,0],[512,0],[512,256],[256,256],[0,0],[0,-256],[-256,-256]];
const car = motion(ground, 'm3');
for (const [tag, x, y, path = null] of samples) {
  await island.focus(x, y);
  car.reset(x, y, 0);
  const cx = Math.round(x/256)*256, cy = Math.round(y/256)*256;
  for (const tier of all ? [0,1,2] : [2]) {
    climate.u.detailLevel.value = tier;
    for (const [n, [dx, dy]] of (all ? shifts : shifts.slice(0, 4)).entries()) {
      // 开过格界就请求下一批。向前、退回及斜向移动都贴近触发边沿复测。
      const previous = shifts[n - 1] || [dx, dy];
      const u = 127.75 * Math.sign(previous[0] - dx), v = 127.75 * Math.sign(previous[1] - dy);
      apply(cx+dx+u, cy+dy+v, car, path, tag+'/'+tier+'/'+n, n ? 'move' : 'first');
      if (tag === '涉水' && !n) {
        const section = moving.road.mesh.geometry.attributes.section;
        assert(section.array.some((v, k) => k % 3 === 2 && v === Math.fround(1.7)), '未覆盖真实浅滩');
      }
    }
  }
}
for (const kind of ['first','move']) {
  const a = full[kind], b = moving[kind];
  assert.equal(a.builds, b.builds);
  console.log(kind, a.builds, '生成器调用', a.steps, '→', b.steps, '线程 CPU', Math.round(a.cpu/1000), '→', Math.round(b.cpu/1000), 'ms');
}
// 指定旧版时，对照也会平移复用。只有从空网格完整重建才要求生成步骤严格下降。
if (ref < 0) assert(moving.move.steps < full.move.steps, '平移没有减少生成步骤');

// 同一格内先后更换辅助、套件和车。天气只改着色器速度系数，不能触发重建。
const [px, py, route] = location('airport-vik', 18000);
await island.focus(px, py);
car.reset(px, py, 0);
climate.u.detailLevel.value = 2;
apply(px, py, car, route, '生成导航', 'navigate');
const geometry = () => moving.road.mesh.geometry;
const guideCount = () => geometry().attributes.section.array.filter((v, i) => i % 3 === 2 && v >= 6).length;
assert(guideCount() > 0);
let published = geometry();
car.settings.assist = 'raw';
car.weather();
apply(px, py, car, route, '关闭辅助');
assert.notEqual(geometry(), published);
published = geometry();
car.build({ brakes: 3 });
apply(px, py, car, route, '换制动套件');
assert.notEqual(geometry(), published);
published = geometry();
const other = motion(ground, 'baja');
other.reset(px, py, 0);
apply(px, py, other, route, '换车');
assert.notEqual(geometry(), published);
published = geometry();
other.climate = { wet: () => 1 };
other.weather();
update(moving, px, py, other);
assert.equal(geometry(), published);
assert.equal(moving.jobs.queue.length, 0);
assert(moving.road.uniforms.routeScale.value < 1);
function interrupt(offset = 1) {
  const before = geometry();
  const mesh = before.attributes.position.array.slice();
  update(moving, px + offset * 512, py + offset * 256, other);
  const job = moving.jobs.queue[0];
  for (let i = 0; i < 5; i++) assert.equal(job.generator.next().done, false);
  assert.equal(geometry(), before);
  equal(mesh, geometry().attributes.position.array, '中途写入已发布网格');
  return before;
}
interrupt();
apply(px, py, other, null, '提前改道', 'navigate');
assert.equal(guideCount(), 0);
apply(px, py, other, route, '重新开启导航', 'navigate');
assert(guideCount() > 0);
published = interrupt();
geo.version++;
drain(moving);
assert.equal(geometry(), published, '地形换版后旧批次仍被发布');
apply(px + 512, py + 256, other, route, '地形换版');
published = interrupt(-1);
climate.u.detailLevel.value = 0;
drain(moving);
assert.equal(geometry(), published, '切换画质后旧批次仍被发布');
apply(px, py, other, route, '切换画质');
published = interrupt();
ground.spring = { x: px + 15, y: py, r: 15, cs: 1, sn: 0 };
ground.springBase = geo.base(px + 15, py);
drain(moving);
assert.equal(geometry(), published, '切换地形整平区后旧批次仍被发布');
// 旧版不会在本格内刷新变动的温泉边界，对照组需要主动重绘。
full.road.navigate(route);
apply(px, py, other, route, '地形整平');
assert.notEqual(geometry(), published);
console.log('铺装网格逐字节相同', { builds, vertices, indices });
assert(submitted > 0 && submitted < total / 2, '铺装可见范围异常');
console.log('铺装视锥', views, '次，三角形', total/3, '→', submitted/3);
