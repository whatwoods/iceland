// node tools/drive/wiper-check.mjs。读真车索引和座舱，切换晴雨、画质、隧道和视角，无需 WebGL。
import './hooks.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as T from 'three';
import garage from '../../src/generated/garage.js';
import { carGeometry, loadCar } from '../../src/fleet.js';
import { showCar, seatView } from '../../src/car-looks.js';
import { loadCockpit } from '../../src/cockpit.js';
import { cars } from '../../src/drivetrain.js';
import { windowRain } from '../../src/world/window-rain.js';

// 三角形数量和逐点量化到毫米后的指纹。替换或重排车型后，一定先核对所选面再更新。
const signatures = {
  D: [393, '346a6146e51d'],
  C: [128, '0ccfd08bce15'],
  box: [201, '17e8063143f1'],
  open: [111, '3afe6ae642f0'],
  awd: [332, 'a9c6037066af'],
  coupe: [315, '1d53401fe4ac'],
  gt: [50, 'd3c51c275a9d'],
  buggy: [15, '5f375e490c85'],
  ev: [174, 'a161c3c276d7'],
  classic: [4, '379b6616f6fb'],
  super: [106, '8c725e6d0c15'],
  giulia: [8, '270c8ef6f149'],
  delta: [93, '9e5beb393a3d'],
  stratos: [242, 'a6ef19c83153'],
  duster: [82, '2cc62bccd759'],
  m3: [406, 'cdf976cd31df'],
  wrangler: [110, '86be20120291'],
  p959: [210, '9ead020cdb7f'],
};
const measured = {};
globalThis.fetch = async name => new Response(await readFile(new URL('../../public/' + name, import.meta.url)));
T.TextureLoader.prototype.loadAsync = async () => new T.Texture();
const jobs = { add(it) { let r; do r = it.next(); while (!r.done); return r.value; } };
const scene = new T.Scene();
const u = { daylight: { value: 1 }, linearOutput: { value: 0 }, rain: { value: 0 },
  gust: { value: new T.Vector3() }, eyeVelocity: { value: new T.Vector3() } };
const weather = windowRain(scene, u), blade = scene.getObjectByName('wipers');
let total = 0, samples = 0, visible = 0, peak = 0;
for (const id of Object.keys(garage)) {
  const model = jobs.add(carGeometry(await loadCar(id)));
  const cab = await loadCockpit(id, jobs, { u });
  const visual = showCar(id, model, { color: cars[id].paint });
  const body = visual.children[0], panels = {};
  for (const [key, g] of Object.entries(model.geo)) panels[key] = body.children.find(o => o.geometry === g);
  const detail = panels.detail;
  const car = { id, body, panels, eye: model.eye, eyeLift: 0, speed: 22, vx: 0, vy: 22, vz: 0,
    finish: { inside: { value: 0 } } };
  const surfaces = [detail, ...cab.group.children.filter(m => m.isMesh && m.geometry.index)];
  const end = m => m.geometry.userData.inside ?? m.geometry.index.count;
  const current = m => Math.min(end(m), m.geometry.drawRange.count);
  const tris = m => {
    const a = m.geometry.index.array;
    return Array.from({ length: end(m) / 3 }, (_, i) => a[3 * i] * 2**34 + a[3 * i + 1] * 2**17 + a[3 * i + 2]).sort();
  };
  const original = surfaces.map(tris);
  seatView(car, cab);
  for (const [i, m] of surfaces.entries()) assert.deepEqual(tris(m), original[i], id + ' 停靠面有变');
  const beforeDraw = () => { for (const m of surfaces) m.onBeforeRender(); };
  function check(on) {
    assert.equal(!!car.wiperSound, on, id + ' 刮水时钟');
    assert.equal(blade.visible, on, id + ' 动态刮片');
    beforeDraw();
    const count = surfaces.reduce((n, m) => n + (end(m) - current(m)) / 3, 0);
    assert.equal(count, on ? measured[id]?.[0] || 0 : 0, id + ' 静态刮片');
    if (car.inside) {
      detail.onBeforeShadow();
      assert.equal(detail.geometry.drawRange.count, Infinity, id + ' 阴影残缺');
      detail.onAfterShadow();
      beforeDraw();
    } else assert.equal(detail.geometry.drawRange.count, Infinity, id + ' 车外不全');
    samples++;
  }
  u.rain.value = 0; weather(car, 2, true, 0, true); check(false);
  u.rain.value = .84; weather(car, 2, true, 0, true); beforeDraw();
  const selected = [];
  for (const m of surfaces) {
    const g = m.geometry, attr = g.attributes.position;
    for (let k = current(m); k < end(m); k += 3) {
      const vertices = [];
      for (let j = 0; j < 3; j++) {
        const i = g.index.getX(k + j);
        vertices.push(attr.getX(i), attr.getY(i), attr.getZ(i));
      }
      selected.push(vertices.map(n => Math.round(n * 1000)));
    }
  }
  if (selected.length) {
    const hash = createHash('sha256').update(JSON.stringify(selected.sort())).digest('hex');
    measured[id] = [selected.length, hash.slice(0, 12)];
    total += selected.length;
  }
  check(true);
  const pos = blade.geometry.attributes.position, prev = pos.array.slice();
  for (let k = 0; k < 125; k++) {
    weather(car, 2, true, 1 / 60, false);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      assert.ok(z - model.eye[2] > .205 && y - model.eye[1] > -.41 && y - model.eye[1] < .42, id + ' 雨刷越界');
      peak = Math.max(peak, Math.hypot(x - prev[3*i], y - prev[3*i+1], z - prev[3*i+2]));
    }
    prev.set(pos.array);
  }
  assert.ok(car.wiperSound.count >= 2);
  car.hit = { s: { edge: { attr: [0,0,0,0,0,1] } } };
  for (let k = 0; k < 360; k++) weather(car, 2, true, 1 / 60, false);
  check(false);
  car.hit = null;
  for (const [tier, on] of [[1,true],[0,true],[2,true],[2,false]]) {
    weather(car, tier, on, 0, true); check(!!tier && on);
  }
  seatView(car, null); weather(car, 2, true, 1 / 60, false); check(false);
  seatView(car, cab); weather(car, 2, true, 0, true); check(true);
  body.remove(cab.group); cab.dispose();
  visual.traverse(m => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } });
  visible++;
}
console.log(JSON.stringify({ visible, total, samples, peak, measured }));
assert.ok(peak < .058);
if (!process.argv.includes('--print')) assert.deepEqual(measured, signatures, '车身或座舱重排后须复核固定雨刷');
