// node tools/drive/travel-check.mjs [--all] [--report]
// 道路、车流和地表共用正式任务预算。检查真实网格，不估计帧率、像素遮挡或浏览器纹理耗时。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { STEP, OX, OY, pilot, nav, coursePoint, objects } from './island.mjs';
import { chaseView } from '../../src/view/chase.js';
import { travelBudget } from '../../src/world/jobs.js';
import { rewinder } from '../../src/game/rewind.js';
import { roadsideScene, cameraRange, plantingHeight, lowestGap, top, round, compact } from './roadside-scene.mjs';
const { pavement } = await import('../../src/world/pavement.js');
const { roadLife } = await import('../../src/world/road-life.js');
const all = process.argv.includes('--all'), report = process.argv.includes('--report');
const ctx = await roadsideScene(true);
const { island, ground, jobs, scene, climate, detail, nearby, camera, station, put, show, draw, inFrame, batches } = ctx;

// 车流读取包内真实车模。树木图集需要 Canvas，Node 中只跳过一次性的绘图任务。
document.createElementNS = () => document.createElement('img');
const assets = new URL('../../public/', import.meta.url);
globalThis.fetch = async path => {
  const source = new URL(path, assets);
  assert(source.href.startsWith(assets.href));
  return new Response(readFileSync(source));
};
const add = jobs.add.bind(jobs);
jobs.add = (g, p, label, owner) => label === 'treeAtlas' ? Promise.resolve() : add(g, p, label, owner);
const props = objects.objects(scene, ground, jobs, climate);
const road = pavement(scene, ground, jobs, climate);
const life = roadLife(scene, ground, climate, jobs);
const tick = () => new Promise(resolve => setImmediate(resolve));
const dt = STEP * 3;
function place(car, tier, elapsed) {
  const { ox, oy } = ctx;
  road.update(car.x, car.y, ox, oy, car.h, car.heading, car.core.wheels[0], true, car.speed, car);
  props.update(car.x, car.y, ox, oy, tier);
  draw(car, tier, true, false);
  life.render(car, ox, oy, elapsed, tier, true, 'summer');
}

// 任务名参与正式调度，观察时只读。内外层分别记录连续几帧没有获得时间片。
function monitor() {
  const name = j => j.label === 'roadbed' ? j.label + j.owner.step : j.label;
  const streak = {}, blocked = {};
  let peak = 0;
  function run(speed) {
    const list = jobs.queue.slice(), due = list.map(job => job.due);
    peak = Math.max(peak, list.length);
    jobs.run(travelBudget(speed, dt));
    for (const label of Object.keys(streak)) if (!list.some(j => name(j) === label)) streak[label] = 0;
    for (const label of new Set(list.map(name))) {
      const served = list.some((j, i) => name(j) === label && (j.due > due[i] || !jobs.queue.includes(j)));
      streak[label] = served ? 0 : (streak[label] || 0) + 1;
      blocked[label] = Math.max(blocked[label] || 0, streak[label]);
    }
  }
  return { run, result: () => ({ peak, blocked }) };
}

// 将矩阵还原成世界坐标后跨帧追踪。切换 1024 米浮动原点时，Float32 舍入偶尔跨过厘米线。
// 同时核对相邻键的实际距离，避免把同一中心的亚毫米变化计为整块岩石突然出现。
function locate(map, x, y) {
  const row = 1e8, key = Math.round(x * 100) * row + Math.round(y * 100);
  let point = map.get(key);
  if (point) return point;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const near = map.get(key + row * dx + dy);
    if (near && Math.hypot(near.x - x, near.y - y) < .0002) point = near;
  }
  if (!point) point = { x, y, frame: -1 };
  map.set(key, point);
  return point;
}

function history() {
  const sets = { rock: new Map(), lava: new Map(), hills: new Map() };
  const summary = {}, point = new T.Vector3(), pv = new T.Matrix4();
  let previous = null, last = [], current = [];
  const smooth = T.MathUtils.smoothstep;
  function size(p, dist) {
    const outer = 1 - smooth(dist, p.from, p.to);
    return p.inner ? outer * smooth(dist, p.inner, p.inner + p.span) : outer;
  }
  function center(p, origin) {
    point.set(p.x - origin.ox, p.h, origin.oy - p.y).applyMatrix4(pv);
    return Math.abs(point.x) < .95 && Math.abs(point.y) < .95 && point.z >= 0 && point.z < 1;
  }
  function observe(frame, car) {
    const { ox, oy } = ctx;
    const now = { ox, oy, x: car.x, y: car.y };
    // 只检查上帧已经在画面中央的中心点。转弯、倒车时从画面边缘进入的岩石不算突现。
    scene.traverseVisible(mesh => {
      if (!mesh.isInstancedMesh || !mesh.count) return;
      const a = mesh.geometry.attributes, u = mesh.material.uniforms;
      if (!a.rockTrait && !(a.lavaTrait && !u.shell?.value)) return;
      const kind = a.rockTrait ? 'rock' : u.band.value.x < 0 ? 'lava' : 'hills';
      const group = summary[kind] ??= { entered: 0, abrupt: 0, vanished: 0, nearest: Infinity, peak: 0 };
      const range = a.rockRange || a.lavaRange, matrices = mesh.instanceMatrix.array;
      for (let i = 0; i < mesh.count; i++) {
        const k = i * 16;
        const x = matrices[k+12] + mesh.position.x + ox, y = oy - mesh.position.z - matrices[k+14];
        const p = locate(sets[kind], x, y);
        const fresh = p.frame < 0, returning = p.frame < frame - 1;
        p.h = matrices[k+13] + mesh.position.y;
        p.from = range.getX(i);
        p.to = range.getY(i);
        p.inner = kind === 'hills' ? u.band.value.x : 0;
        p.span = p.inner ? u.band.value.z : 0;
        p.group = group;
        p.frame = frame;
        current.push(p);
        if (!previous || !returning || !center(p, previous)) continue;
        const d = Math.hypot(x - car.x, y - car.y), fraction = size(p, d);
        if (fresh) {
          group.entered++;
          group.nearest = Math.min(group.nearest, round(d));
          group.peak = Math.max(group.peak, round(fraction));
        }
        if (fraction > .25 && Math.hypot(x - previous.x, y - previous.y) < p.to) {
          group.abrupt++;
          group.firstJump ??= compact({ frame, x, y, d, fraction });
        }
      }
    });
    const gone = last.filter(p => p.frame < frame && center(p, previous) &&
      size(p, Math.hypot(p.x - previous.x, p.y - previous.y)) > .25);
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    for (const p of gone) {
      const d = Math.hypot(p.x - car.x, p.y - car.y);
      if (!center(p, now) || size(p, d) <= .25) continue;
      p.group.vanished++;
      p.group.firstGone ??= compact({ frame, x: p.x, y: p.y, d });
    }
    previous = now;
    last.length = 0;
    [last, current] = [current, last];
  }
  return { observe, summary };
}

function inspect(car, tier, rewind, frame, result) {
  const rows = batches(car);
  const sample = (x, y) => plantingHeight(ground, x, y, car.x, car.y, tier === 0 ? 12 : 32);
  for (const [x, y, radius, height] of detail.solidRocks(car.x, car.y, 15)) {
    const d = Math.hypot(x - car.x, y - car.y);
    if (height < .35 || d > 14) continue;
    const fail = issue => {
      result.issues[issue] = (result.issues[issue] || 0) + 1;
      result.first ??= compact({ frame, issue, x, y, d, rewind });
    };
    // 倒放时不推进物理碰撞。只读当前位置的实心石候选和可见网格。
    if (!rewind) {
      result.contacts++;
      const post = car.set.posts.find(p => Math.hypot(x - p.x - OX, y + p.z - OY) < .002);
      if (!post || Math.abs(post.radius - .82 * radius) > .001) fail('noPost');
    }
    const floor = sample(x, y), depth = inFrame(x, y, floor + height * .65);
    if (!depth) continue;
    result.visible++;
    const matches = rows.filter(v => Math.hypot(v.x - x, v.y - y) < .002);
    if (!matches.length) { fail('missing'); continue; }
    if (matches.length > 1) fail('duplicate');
    const row = matches[0], a = row.m.geometry.attributes;
    const range = a.rockRange || a.lavaRange;
    if (a.rockBed) result.ordinary++;
    else result.lava++;
    if (d > range.getX(row.k / 16)) fail('earlyFade');
    if (top(row) < floor + .04) fail('buried');
    if (row.bed - floor > .035 && lowestGap(row, sample) > .025) fail('floating');
    const along = (x - car.x)*Math.sin(car.heading) + (y - car.y)*Math.cos(car.heading);
    if (depth < cameraRange.value && along > car.core.spec.size[2] * .5) fail('frontFade');
  }
}

function coverage() {
  let last, low, high;
  const stats = { road: 0, bed: 0, outer: 0, outside: 0, missing: 0, ahead: Infinity };
  function observe(car, path) {
    const distance = b => Math.max(Math.abs(car.x - b.x - b.size*b.step*.5), Math.abs(car.y - b.y - b.size*b.step*.5));
    const near = distance(ground.beds[0]);
    stats.bed = Math.max(stats.bed, near);
    stats.outer = Math.max(stats.outer, distance(ground.beds[1]));
    if (near > 188) stats.outside++;
    const position = road.mesh.position;
    stats.road = Math.max(stats.road, Math.hypot(car.x - ctx.ox - position.x, ctx.oy - car.y - position.z));
    if (last !== road.mesh.geometry) {
      last = road.mesh.geometry;
      low = Infinity;
      high = -Infinity;
      const section = last.attributes.section.array;
      for (let i = 2; i < section.length; i += 3) if (section[i] >= 6) {
        low = Math.min(low, section[i-1]);
        high = Math.max(high, section[i-1]);
      }
    }
    if (low > path.progress + .5 || high < path.progress - .5) stats.missing++;
    stats.ahead = Math.min(stats.ahead, high - path.progress);
  }
  return { observe, result: () => compact(stats) };
}

const scenarios = [
  ['f35', 50000, 'baja', 19],
  ['rally-07', 136, 'a45', 22],
  ['f35', 24000, 'raid', 55.56, 235],
  ['airport-vik', 18000, 'm3', 28],
  ['golden-circle', 3000, 'rx7', 24],
  ['airport-vik', 18000, 'raid', 55.56, 650],
];
const failures = [];
for (const tier of all ? [2, 1, 0] : [2]) {
  for (const [tag, meters, id, speed, fixed] of all ? scenarios : [scenarios[0], scenarios.at(-1)]) {
    climate.u.detailLevel.value = tier;
    climate.u.daylight.value = tag === 'airport-vik' ? .115 : 1;
    const { path, p } = station(tag, meters);
    const chase = chaseView(ground, nearby), tape = rewinder(), combo = { restore() {} };
    life.clear();
    life.reset();
    await island.focus(p.x, p.y);
    let car = put(id, p, speed);
    road.navigate(path);
    // 换场等待首批几何就绪，避免把传送帧当作行驶途中一次加载整片岩石。
    for (let i = 0; i < 3; i++) {
      show(car, chase, path);
      place(car, tier, 0);
      await tick();
      while (jobs.queue.length) jobs.run();
    }
    car = put(id, p, speed);
    show(car, chase, path);
    place(car, tier, 0);
    const queue = monitor(), view = history(), anchors = coverage();
    const result = { tier, tag, id, frames: fixed || 500, replays: 0, rewindFrames: 0, contacts: 0,
      visible: 0, ordinary: 0, lava: 0, issues: {} };
    for (let frame = 0; frame < result.frames; frame++) {
      island.geo.stream(car.x, car.y);
      ground.update(car.x, car.y);
      queue.run(car.speed);
      climate.u.seconds.value += dt;
      if (!fixed && (frame === 172 || frame === 414) && tape.ready) tape.start(car, null, combo, path);
      const rewind = tape.on;
      if (rewind) {
        result.rewindFrames++;
        if (tape.play(dt, frame % 242 < 203, car, null)) {
          tape.finish(car, null, combo);
          result.replays++;
        }
      } else if (fixed) {
        // 两段 200 km/h 是沿道路中心推进的压力轨迹，不用它们判断驾驶或碰撞表现。
        path.progress = meters + speed * dt * frame;
        const point = coursePoint(path, path.progress);
        path.index = point.index;
        car.settle(point.x, point.y, Math.atan2(point.ux, point.uy), speed);
        car.solids();
        for (let j = 0; j < 3; j++) life.step(car, STEP, tier);
      } else {
        for (let j = 0; j < 3; j++) {
          const command = life.assist(car, pilot(car, path));
          car.mark();
          car.step(STEP, command);
          chase.step(car.core);
          life.step(car, STEP, tier);
          nav.follow(path, car.x, car.y);
          tape.record(STEP, car, null, combo, path);
        }
      }
      show(car, chase, path, 'chase', false, dt, rewind);
      place(car, tier, dt);
      view.observe(frame, car);
      anchors.observe(car, path);
      inspect(car, tier, rewind, frame, result);
      await tick();
    }
    const state = { ...result, advance: round(path.progress - meters), window: anchors.result(),
      queue: queue.result(), arrivals: view.summary };
    console.log(JSON.stringify(state));
    const jumps = Object.values(view.summary).some(s => s.abrupt || s.vanished);
    if (jumps || !result.visible || Object.keys(result.issues).length || state.window.missing ||
        (!fixed && result.replays !== 2)) failures.push(state);
  }
}
// 调度时间受宿主负载影响。固定配额的边界断言另见 road-load.mjs。
console.log('失败场景', failures.length);
if (!report) assert.deepEqual(failures, []);
