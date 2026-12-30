// 共享实岛、驾驶视角和剔除后的真实实例。Node 不绘制纹理，也不读取最终像素。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import * as T from 'three';
import { world, motion, STEP, itinerary, events, buildCourse, coursePoint, objects, project } from './island.mjs';
import garage from '../../src/generated/garage.js';
const { nearGround, plantingHeight } = await import('../../src/world/near-ground.js');
const { default: sites } = await import('../../docs/data/landmarks.json');
const { cameraRange } = await import('../../src/world/camera-fade.js');
export { cameraRange, plantingHeight };

// 和开场台架一样直接取主入口的调用，避免漏掉“草和野花”关掉整个地表层一类的接线错误。
const main = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
export const detailCall = main.match(/detail\.update\([^;]+;/)[0];
const update = compileFunction(detailCall, ['detail', 'car', 'ox', 'oy', 'tier', 'active', 'effects'], {
  contextExtensions: [{ boot: false, transferring: false, fixedClock: false, auto: false }],
});
const fade = compileFunction(main.match(/cameraRange\.value\s*=[^;]+;/)[0],
  ['cameraRange', 'camera', 'x', 'z', 'mode', 'cinema']);
export const round = n => +n.toFixed(4);
export const mark = (x, y) => Math.round(x * 100) + '/' + Math.round(y * 100);
export function compact(data) { return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, typeof v === 'number' ? round(v) : v])); }

export async function roadsideScene(timed = false) {
  const island = await world(), { roads, ground } = island;
  const scene = new T.Scene(), jobs = ground.jobs;
  // 复用道路同一队列。由台架控制每帧工作量，生成阶段仍由 island.focus 排空。
  jobs.wake = null;
  const climate = { u: { detailLevel: { value: 2 }, winter: { value: 0 }, wetness: { value: 0 }, daylight: { value: 1 } } };
  if (timed) climate.u.seconds = { value: 0 };
  const detail = nearGround(scene, ground, climate, jobs);
  const marks = sites.filter(m => m.size?.width_m).map(m => [...project(m.lat, m.lon), m.size.width_m * .55 + 1]);
  const nearby = (x, y) => [objects.nearBuildings(x, y), marks.filter(([a, b, r]) => Math.hypot(a - x, b - y) < r + 90)];
  const origin = p => Math.round(p / 1024) * 1024;
  const camera = new T.PerspectiveCamera(61, 16 / 9, .22, 62000);
  const v = new T.Vector3();
  let ox, oy;
  function station(tag, meters) {
    const event = events.events.find(e => e.id === tag);
    const path = event ? buildCourse(roads, event) : itinerary(roads, tag);
    const p = coursePoint(path, meters);
    path.index = p.index;
    path.progress = meters;
    return { path, p };
  }
  function put(id, p, speed = 22) {
    const car = motion(ground, id);
    car.body = new T.Group();
    car.eye = garage[id].eye;
    car.eyeLift = garage[id].lift;
    const heading = Math.atan2(p.ux, p.uy);
    car.reset(p.x, p.y, heading);
    car.settle(p.x, p.y, heading, speed);
    car.solids();
    return car;
  }
  function show(car, chase, path, mode = 'chase', snap = true, dt = STEP, rewind = false) {
    ox = origin(car.x); oy = origin(car.y);
    car.body.rotation.set(-car.pitch, Math.PI - car.heading, car.roll, 'YXZ');
    camera.fov = chase.update(camera, car, ox, oy, dt, { mode, route: path, rewind, snap, shake: 1, far: 1 });
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    fade(cameraRange, camera, car.x - ox, oy - car.y, mode, false);
    assert(Number.isFinite(camera.fov + camera.position.lengthSq() + cameraRange.value));
  }
  function draw(car, tier, cover = true, settle = true) {
    // 仅贴图占位。其余时间让 FineRelief 按 Node 台架规则跳过 WebP 远山。
    globalThis.Image = class {};
    try {
      update(detail, car, ox, oy, tier, true, { groundCover: cover });
      if (settle) {
        while (jobs.queue.length) jobs.run(1e8);
        update(detail, car, ox, oy, tier, true, { groundCover: cover });
      }
    } finally {
      delete globalThis.Image;
    }
    detail.cull(camera);
  }
  function inFrame(x, y, h) {
    v.set(x - ox, h, oy - y).applyMatrix4(camera.matrixWorldInverse);
    const depth = -v.z;
    v.applyMatrix4(camera.projectionMatrix);
    return depth > camera.near && Math.abs(v.x) < .98 && Math.abs(v.y) < .98 ? depth : 0;
  }
  // 重建剔除后批次中的实际位置。发丝共用熔岩实例缓冲，只统计最底下一层。
  function batches(car) {
    const list = [];
    scene.traverseVisible(m => {
      if (!m.isInstancedMesh || !m.count) return;
      const attrs = m.geometry.attributes, u = m.material.uniforms;
      if (!attrs.rockTrait && !(attrs.lavaTrait && !u.shell?.value && u.band.value.x < 0)) return;
      const data = m.instanceMatrix.array;
      for (let i = 0; i < m.count; i++) {
        const k = i * 16, x = data[k + 12] + m.position.x + ox, y = oy - m.position.z - data[k + 14];
        if (car && (Math.abs(x - car.x) > 15 || Math.abs(y - car.y) > 15)) continue;
        const h = data[k + 13] + m.position.y;
        const size = Math.hypot(data[k + 4], data[k + 5], data[k + 6]);
        list.push({ x, y, h, size, bed: attrs.rockBed ? attrs.rockBed.getX(i) : h + .1 * size, m, k });
      }
    });
    return list;
  }
  return {
    island, ground, jobs, scene, climate, detail, nearby, camera, station, put, show, draw, inFrame, batches,
    get ox() { return ox; }, get oy() { return oy; },
  };
}

// 只检查 14 米内的挡车石，未进入高低模过渡区。露岩按材质着色器的崎岖度扩展顶点。
function bounds(row, groundAt) {
  const { k, m, h, x, y } = row, a = m.instanceMatrix.array, attrs = m.geometry.attributes;
  const { lavaTrait, rugged, position: p } = attrs, i = k / 16;
  const rough = lavaTrait && rugged && lavaTrait.getW(i) > .5 && lavaTrait.getX(i) > .5
    ? (lavaTrait.getW(i) >= .9 ? .3 : .5) : 0;
  const wear = rough ? T.MathUtils.smoothstep(lavaTrait.getW(i),.62,.85)
    * (.17+.65*(Math.fround(lavaTrait.getZ(i)*Math.fround(13.71))%1)) : 0;
  function axis(j, n) {
    const at = k + n;
    let v = p.getX(j)*a[at] + p.getY(j)*a[at+4] + p.getZ(j)*a[at+8];
    if (rough) v += rough * (rugged.getX(j)*a[at] + rugged.getY(j)*(1-wear)*a[at+4] + rugged.getZ(j)*a[at+8]);
    return v;
  }
  let edge = groundAt ? Infinity : -Infinity;
  for (let j = 0; j < p.count; j++) {
    const z = h + axis(j, 1);
    if (groundAt) edge = Math.min(edge, z - groundAt(x + axis(j, 0), y - axis(j, 2)));
    else edge = Math.max(edge, z);
  }
  return edge;
}
export const top = row => bounds(row);
export const lowestGap = (row, groundAt) => bounds(row, groundAt);
