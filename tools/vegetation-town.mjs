// node tools/vegetation-town.mjs [--stress] [--adaptive]
// --adaptive 单独使用检查原地换档，加 --stress 则在行驶中切档。
// 使用实际道路、排屋和停车批次。只跳过门面贴图和树叶像素图集，不改变树位、采集、更新和分档。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as T from 'three';
import { atDetail, sceneryStep } from '../src/quality.js';
import { world, project, objects } from './drive/island.mjs';
const { convergence } = await import('../src/world/projection.js');
const { Jobs } = await import('../src/world/jobs.js');
const { parkedCars } = await import('../src/world/settlement-parking.js');
const { loadCar } = await import('../src/fleet.js');

const { ground, focus } = await world(), jobs = new Jobs(), scene = new T.Scene();
const u = { seconds: { value: 0 }, winter: { value: 0 }, sun: { value: new T.Vector3() }, daylight: { value: 1 } };
if (process.argv.includes('--adaptive')) u.sceneryLevel = { value: 2 };
const fetch = globalThis.fetch, load = T.TextureLoader.prototype.load;
let layer;
try {
  globalThis.fetch = async path => new Response(await fs.readFile(new URL('../public/' + path, import.meta.url)));
  await Promise.all(parkedCars.map(id => loadCar(id, '-dot')));
  T.TextureLoader.prototype.load = () => new T.Texture();
  layer = objects.objects(scene, ground, jobs, { u });
} finally {
  T.TextureLoader.prototype.load = load;
  globalThis.fetch = fetch;
}
jobs.queue = jobs.queue.filter(job => job.label !== 'treeAtlas');
const trees = [];
scene.traverse(mesh => { if (mesh.geometry?.attributes.treeReach) trees.push(mesh); });
assert(trees.length > 0);

function snapshot(x, y, ox, oy) {
  const current = new Map();
  scene.updateMatrixWorld(true);
  for (const mesh of trees) {
    const ma = mesh.instanceMatrix.array, r = mesh.geometry.attributes.treeReach;
    const root = mesh.matrixWorld.elements, level = mesh.material.userData.treeLevel.value;
    for (let j = 0; j < mesh.count; j++) {
      const px = ox + root[12] + ma[j*16+12], py = oy - root[14] - ma[j*16+14];
      const d = Math.hypot(px - x, py - y), low = r.getZ(j), high = r.getX(j), middle = Math.min(560, high);
      const fade = reach => reach > 0 ? 1 - T.MathUtils.smoothstep(d, reach*.76, reach) : Number(reach === 0);
      const distance = atDetail(level,fade(low),fade(middle),fade(high));
      const amount = distance * (1 - T.MathUtils.smoothstep(r.getY(j) - u.seconds.value, 0, .24));
      if (amount > 0) current.set(Math.round(px*64)*6e7 + Math.round(py*64), amount);
    }
  }
  return current;
}

function change(current, prior) {
  let delta = 0;
  for (const [id, a] of current) delta = Math.max(delta, Math.abs(a - (prior.get(id) || 0)));
  for (const [id, a] of prior) if (!current.has(id)) delta = Math.max(delta, a);
  return delta;
}

// 同一车位下比较队列提交前后，覆盖雷市第 755 栋庭院被 750 面墙上限截掉的两个方向。
async function courtyard() {
  const x = 357408, y = 407808, ox = 357312, oy = y;
  const update = (a) => layer.update(a, y, ox, oy, 0);
  if (u.sceneryLevel) u.sceneryLevel.value = 0;
  await focus(x, y);
  for (const delay of [.1, 11]) {
    u.seconds.value += 2;
    update(x-.1);
    jobs.run(1e8);
    update(x-.1);
    const n = Math.ceil(delay / 2.5);
    for (let i = 1; i <= n; i++) {
      u.seconds.value += 1/30;
      update(x + delay*i/n);
    }
    assert(jobs.queue.some(job => job.label === 'objects'));
    const old = snapshot(x+delay,y,ox,oy);
    jobs.run(1e8);
    update(x+delay);
    const fresh = snapshot(x+delay,y,ox,oy), peak = change(fresh, old);
    console.log('雷市庭院', { delay, visible: fresh.size, peak });
    assert(peak < .01 && fresh.size > 60, '庭院树木延迟提交时覆盖率突变');
  }
}
await courtyard();

async function adaptive(site, lat, lon) {
  const [x, y] = project(lat, lon), ox = 192*Math.round(x/192), oy = 192*Math.round(y/192);
  const update = (tier) => layer.update(x,y,ox,oy,tier);
  await focus(x, y);
  u.seconds.value += 2;
  u.sceneryLevel.value = 2;
  update(2);
  jobs.run(1e8);
  update(2);
  let prior = snapshot(x,y,ox,oy), peak = 0;
  const start = prior, counts = [prior.size];
  for (const target of [1,0,1,2]) {
    for (let i = 0; i < 45; i++) {
      u.seconds.value += 1/30;
      u.sceneryLevel.value = sceneryStep(u.sceneryLevel.value, target, 1/30);
      update(target);
      if (i >= 8) {
        jobs.run(1e8);
        update(target);
      }
      const current = snapshot(x,y,ox,oy);
      peak = Math.max(peak,change(current,prior));
      prior = current;
    }
    counts.push(prior.size);
  }
  console.log(site, '换档', {counts, peak, drift: change(start,prior)});
  assert(counts[0] > 0 && peak < .05 && change(start,prior) < .01,'树木换档时覆盖率突变');
}

const places = [
  ['R04', 64.140142, -21.927842, -31.410743],
  ['L11', 65.6806, -18.09, 207],
  ['Vík', 63.4193, -19.0043, 82],
];
if (u.sceneryLevel && !process.argv.includes('--stress')) {
  for (const [site,lat,lon] of [...places, ['矮桦林',64.0194231,-16.9910018],['灌木林',64.255964,-21.140989]])
    await adaptive(site,lat,lon);
} else for (const [town, lat, lon, heading] of places) {
  const [x, y] = project(lat, lon), h = (heading - convergence(lon)) * Math.PI / 180;
  await focus(x, y);
  for (const tier of [0, 2]) for (const delay of process.argv.includes('--stress') ? [0, 8, 52] : [0]) {
    if (u.sceneryLevel) u.sceneryLevel.value = tier;
    let prior, previous = '', due = 0, peak = 0, max = 0, changes = 0;
    for (let i = 0; i < 350; i++) {
      const step = (i - 130)*2.5, ex = x + step*Math.sin(h), ey = y + step*Math.cos(h);
      const ox = 192*Math.round(ex/192), oy = 192*Math.round(ey/192);
      const phase = (tier + Math.floor((i+50)/84))%4;
      const target = u.sceneryLevel ? (phase === 3 ? 1 : phase) : tier;
      if (u.sceneryLevel) u.sceneryLevel.value = sceneryStep(u.sceneryLevel.value,target,1/30);
      const key = ox + ',' + oy + ',' + Math.ceil(u.sceneryLevel?.value ?? tier);
      u.seconds.value += 1/30;
      if (key !== previous) {
        if (i && i > due) due = i + delay;
        previous = key;
        changes++;
      }
      layer.update(ex, ey, ox, oy, target);
      if (i === due) {
        jobs.run(1e8);
        layer.update(ex, ey, ox, oy, target);
      }
      const current = snapshot(ex, ey, ox, oy);
      if (prior) peak = Math.max(peak,change(current,prior));
      max = Math.max(max, current.size);
      prior = current;
    }
    console.log(town, tier, delay, { changes, max, peak });
    assert(max > 60 && changes >= 5 && peak < .40, '城镇树木换格覆盖率突变');
  }
}
