// node tools/drive/roadside-check.mjs [--all] [--stream] [--bed] [--report]
// 读取实岛、模型、逐车碰撞体及真实实例矩阵。只统计几何和深度，草地纹理、像素、GPU 帧率不在本脚本的判断范围内。
import assert from 'node:assert/strict';
import { cars, STEP, OX, OY, pilot, nav } from './island.mjs';
import { chaseView } from '../../src/view/chase.js';
import {
  roadsideScene, cameraRange, plantingHeight, detailCall, top, lowestGap, mark, round, compact,
} from './roadside-scene.mjs';
const all = process.argv.includes('--all'), report = process.argv.includes('--report');
const { island, ground, scene, jobs, detail, nearby, station, put, show, draw, inFrame, batches } = await roadsideScene();

// 以这一帧实际交给碰撞内核的 post 为准。刷新圈大于检查半径，正常行驶中 post 不应先于石头失效。
function checkStones(car, summary, range = 14) {
  const list = batches(), { set } = car, seen = new Set();
  const ahead = (x, y) => (x - car.x) * Math.sin(car.heading) + (y - car.y) * Math.cos(car.heading);
  const isFront = (x, y) => ahead(x, y) > car.core.spec.size[2] * .5;
  for (const [x, y, r, h] of detail.solidRocks(car.x, car.y, range + 1)) {
    if (h < .35 || Math.hypot(x - car.x, y - car.y) > range) continue;
    const post = set.posts.find(p => Math.hypot(p.x + OX - x, OY - p.z - y) < .002);
    if (!post || Math.abs(post.radius - .82 * r) > .001) summary.noPost++;
  }
  for (const post of set.posts) {
    const x = post.x + OX, y = OY - post.z;
    if (Math.hypot(x - car.x, y - car.y) > range) continue;
    summary.near++;
    const bed = post.y0 + 1, h = post.y1 - bed;
    const depth = inFrame(x, y, bed + h * .6);
    if (!depth) continue;
    summary.inView++;
    const row = list.find(p => Math.hypot(p.x - x, p.y - y) < .002);
    if (!row) { summary.noMesh++; continue; }
    const attrs = row.m.geometry.attributes, band = attrs.rockRange || attrs.lavaRange;
    if (band && Math.hypot(x - car.x, y - car.y) > band.getX(row.k / 16)) {
      summary.earlyFade++;
      continue;
    }
    seen.add(mark(x, y));
    const high = top(row);
    summary.buried += +(high < row.bed + .05);
    summary.heightGap = Math.max(summary.heightGap, Math.abs(high - post.y1));
    summary.bedGap = Math.max(summary.bedGap, Math.abs(bed - row.bed));
    if (row.m.geometry.attributes.lavaTrait) summary.lava++;
    else summary.ordinary++;
    // cameraDiscard 从 depth >= cameraRange 开始不会丢像素。区分车后侧的遮挡和前方道路。
    if (depth < cameraRange.value) {
      summary.fading++;
      if (isFront(x, y)) summary.fadeInFront++;
    }
  }
  // 再从渲染侧反查。车旁矮石、地表草及碎石不应该设障，熔岩团只查高于物理阈值的露岩。
  for (const row of list) {
    const { x, y, m, k, h, size, bed } = row, attrs = m.geometry.attributes, i = k / 16;
    if (Math.hypot(x - car.x, y - car.y) > range) continue;
    const depth = inFrame(x, y, Math.max(bed + .1, h + size * .4));
    if (!depth) continue;
    summary.drawable++;
    if (depth < cameraRange.value) {
      summary.allFading++;
      if (isFront(x, y)) summary.fadeInFront++;
    }
    const solid = attrs.rockBed ? attrs.rockBed.getY(i) >= .35 : attrs.lavaTrait.getX(i) > 0 && size > 1.0001;
    if (solid && !set.posts.some(p => Math.hypot(p.x + OX - x, OY - p.z - y) < .002)) summary.meshOnly++;
  }
  return seen;
}
const measurements = () => ({
  near: 0, noPost: 0, inView: 0, noMesh: 0, earlyFade: 0, ordinary: 0, lava: 0, fading: 0, fadeInFront: 0,
  drawable: 0, allFading: 0, meshOnly: 0, buried: 0, heightGap: 0, bedGap: 0,
});
const failed = [];
const stations = [['airport-vik', 18000], ['airport-vik', 18008], ['f35', 50172], ['f35', 24148]];
console.log('groundCover', detailCall);
for (const [tag, meters] of stations) {
  const { path, p } = station(tag, meters);
  await island.focus(p.x, p.y);
  const car = put('D', p);
  show(car, chaseView(ground, nearby), path);
  let reference;
  for (const tier of [0, 1, 2]) {
    const measurementsFor = [];
    for (const cover of [true, false]) {
      draw(car, tier, cover);
      const sample = measurements();
      const keys = checkStones(car, sample);
      let floor = 0;
      scene.traverseVisible(m => { if (m.isInstancedMesh && m.geometry.attributes.groundLift) floor += m.count; });
      sample.groundCover = floor;
      if (!cover && floor) failed.push({ tag, meters, tier, floor });
      reference ??= keys;
      sample.lostOnSwitch = [...reference].filter(key => !keys.has(key)).length;
      measurementsFor.push(compact(sample));
      if (!sample.inView || sample.fadeInFront || sample.noMesh || sample.earlyFade || sample.noPost || sample.meshOnly || sample.lostOnSwitch)
        failed.push({ tag, meters, tier, cover, ...sample });
    }
    console.log('static', tag, meters, tier, JSON.stringify(measurementsFor));
  }
}

// 同一路点、相同朝向和车速。相机按车型的视点、车身和驾驶设置计算，不硬编码相机高度。
const fleet = all ? Object.keys(cars) : ['D', 'turbo', 'baja'];
for (const [tag, meters] of [['airport-vik', 18008], ['f35', 50172]]) {
  const { path, p } = station(tag, meters);
  await island.focus(p.x, p.y);
  const modes = ['chase', 'near', 'hood', 'cockpit'];
  const groups = modes.map(() => measurements());
  for (const id of fleet) {
    const car = put(id, p), chase = chaseView(ground, nearby);
    for (const [i, mode] of modes.entries()) {
      show(car, chase, path, mode);
      draw(car, 1);
      checkStones(car, groups[i]);
    }
  }
  for (const [i, sample] of groups.entries()) {
    console.log('lens', tag, meters, modes[i], fleet.length, JSON.stringify(compact(sample)));
    if (sample.noPost || sample.noMesh || sample.earlyFade || sample.fadeInFront || sample.buried || sample.meshOnly)
      failed.push({ tag, meters, mode: modes[i], ...sample });
  }
  assert(groups[0].inView >= fleet.length, '路段必须含可见的碰撞石');
}

// 从路心低速直接驶向最近的挡车石，核对碰撞事件所指的实际 post 和当帧可见实例。
for (const [tag, meters] of [['airport-vik', 18008], ['f35', 50172]]) {
  const { p } = station(tag, meters);
  await island.focus(p.x, p.y);
  const range = r => Math.hypot(r[0] - p.x, r[1] - p.y);
  const targets = detail.solidRocks(p.x, p.y, 14).filter(r => r[3] >= .35 && range(r) < 14)
    .sort((a, b) => range(a) - range(b));
  const tested = { tag, meters, attempts: 0, contacts: 0, noMesh: 0, fade: 0, missing: 0 };
  for (const id of ['D', 'rx7', 'baja']) for (const [x, y] of targets.slice(0, 2)) {
    const car = put(id, { x: p.x, y: p.y, ux: x - p.x, uy: y - p.y }, 6);
    const chase = chaseView(ground, nearby);
    show(car, chase, null);
    draw(car, 1, false);
    tested.attempts++;
    for (let f = 0; f < 180; f++) {
      car.mark();
      car.step(STEP, { steer: 0, gas: .22, brake: 0 });
      chase.step(car.core);
      show(car, chase, null, 'chase', false);
      const post = [...car.core.contacts.keys()].find(o => o.post);
      if (!post) continue;
      const a = post.x + OX, b = OY - post.z;
      draw(car, 1, false);
      tested.contacts++;
      const row = batches().find(s => Math.hypot(s.x - a, s.y - b) < .002);
      if (!row) { tested.noMesh++; break; }
      const depth = inFrame(a, b, (post.y1 + post.y0 + 1) * .5);
      if (!depth) tested.missing++;
      else if (depth < cameraRange.value) tested.fade++;
      break;
    }
  }
  console.log('impact', JSON.stringify(tested));
  if (tested.noMesh || tested.fade || tested.missing || tested.contacts !== tested.attempts)
    failed.push(tested);
}

// 人为限制每个显示帧可运行的生成器分片。熔岩按时钟让出 CPU，用固定的合成时钟保持结果可复现。
// 此处的分片数是饥饿测试的输入条件，不是设备帧率或运行耗时。
function advance(slots) {
  const old = Object.getOwnPropertyDescriptor(performance, 'now');
  let now = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => now += .08 });
  try {
    while (slots-- > 0 && jobs.queue.length) {
      const job = jobs.queue[0], r = job.generator.next();
      if (r.done) { jobs.queue.shift(); job.resolve(r.value); }
    }
  } finally {
    if (old) Object.defineProperty(performance, 'now', old);
    else delete performance.now;
  }
}

if (process.argv.includes('--stream')) {
  for (const [tag, meters, speed] of [['airport-vik', 18000, 29], ['f35', 50000, 19]]) {
    for (const slots of [6, 60]) {
      const { path, p } = station(tag, meters);
      await island.focus(p.x, p.y);
      const car = put('D', p, speed), chase = chaseView(ground, nearby);
      show(car, chase, path);
      draw(car, 2);
      let gaps = 0, burst = 0, missingSince = null, longest = 0, span = 0, pending = 0;
      const s = measurements();
      for (let frame = 0; frame < 220; frame++) {
        for (let j = 0; j < 3; j++) {
          car.mark();
          car.step(STEP, pilot(car, path));
          nav.follow(path, car.x, car.y);
          chase.step(car.core);
        }
        show(car, chase, path, 'chase', false, STEP * 3);
        advance(slots);
        draw(car, 2, true, false);
        const before = s.noMesh;
        checkStones(car, s);
        pending = Math.max(pending, jobs.queue.length);
        if (s.noMesh > before) {
          gaps++;
          longest = Math.max(longest, ++span);
          missingSince ??= round(path.progress - meters);
          burst = Math.max(burst, s.noMesh - before);
        } else span = 0;
      }
      draw(car, 2);
      const stable = measurements();
      checkStones(car, stable);
      const data = { meters: round(path.progress - meters), gaps, burst, longest, missingSince, pending, stableMissing: stable.noMesh,
        collisions: car.collisions, ...compact(s) };
      console.log('stream', tag, slots, JSON.stringify(data));
      if (s.noMesh || s.earlyFade || s.noPost || s.fadeInFront || s.buried || s.meshOnly || stable.noMesh || car.collisions)
        failed.push({ tag, slots, ...data });
      assert(path.progress > meters + 180, '必须实际开过第一圈岩石的生成半径');
    }
  }
}
// F35 24.392 km 的目标岩块在旧精细路床外。先请求 64 米前的路床，
// 再同帧请求路床和岩石，让普通岩石优先在粗路床上定位。驶近后必须贴合高精度地面。
if (process.argv.includes('--bed')) {
  const before = station('f35', 24328).p, seed = station('f35', 24392);
  const target = station('f35', 24605.604);
  await island.focus(before.x, before.y);
  ground.update(seed.p.x, seed.p.y);
  const far = put('raid', seed.p);
  show(far, chaseView(ground, nearby), seed.path);
  draw(far, 2, false);
  await island.focus(target.p.x, target.p.y);
  const close = put('raid', target.p);
  show(close, chaseView(ground, nearby), target.path);
  draw(close, 2, false);
  const row = batches().find(s => Math.hypot(s.x - 458550.6477, s.y - 447397.2558) < .01);
  assert(row, 'F35 目标岩石缺失');
  const { x, y } = row;
  const groundAt = (px, py) => plantingHeight(ground, px, py, close.x, close.y, 32);
  const lowest = lowestGap(row, groundAt);
  const gap = row.bed - groundAt(x, y);
  console.log('F35', JSON.stringify(compact({ x, y, gap, lowest })));
  if (Math.abs(gap) > .01 || lowest > .025) failed.push({ x, y, gap, lowest });
}
console.log('failed', failed.length);
if (!report) assert.deepEqual(failed, []);
