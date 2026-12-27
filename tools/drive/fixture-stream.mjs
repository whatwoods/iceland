// node tools/drive/fixture-stream.mjs [--all]。从同一处路口检验相邻两个地块，
// 只比较实物位置和相机视锥内的变化，不把 192 米的格心距离计入车辆位移。
import './hooks.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { world, objects, project, OX, OY } from './island.mjs';
import { loadCockpit } from '../../src/cockpit.js';
import { makeSpec } from '../../src/drive/specs.js';
import { chaseView } from '../../src/view/chase.js';
import { rearMirror } from '../../src/world/rear-mirror.js';
import { nightLights } from '../../src/world/night-lights.js';
import { lampUniforms } from '../../src/world/lamps.js';
import garage from '../../src/generated/garage.js';
import { loadCar } from '../../src/fleet.js';
const { parkedCars } = await import('../../src/world/settlement-parking.js');
const { streetSlots } = await import('../../src/world/streets.js');

// 沿机场至维克路线第 56 组文字曾占用还在绘制的 90 限速牌。
// 新格生成和取消期间均需保护当前牌面，同一批次内也不能复用已经写入的位置。
const labels = objects.signTexture();
labels.begin();
const speed90 = labels.slot('90',true), speed80 = labels.slot('80',true);
labels.commit();
for (let round=0; round<5; round++) {
  labels.begin();
  const used = new Set([speed90,speed80]);
  for (let i=0; i<streetSlots-2; i++) {
    const n = labels.slot('Ytri-Skógavegur',false,String(round*streetSlots+i));
    assert.ok(n>=0 && n<streetSlots && !used.has(n));
    used.add(n);
  }
  assert.equal(labels.slot('Haukadalsvegur',false,'333'),-1);
  assert.equal(labels.slot('90',true),speed90);
  assert.equal(labels.slot('80',true),speed80);
  if (round%2) {
    // 先取消含大量新文字的构建，提交仅有两种限速牌的批次。
    labels.begin();
    labels.slot('90',true); labels.slot('80',true);
    labels.commit();
  }
}
labels.tex.dispose();

const jobs = {
  add(work, priority, kind) {
    if (kind === 'treeAtlas') return Promise.resolve();
    let step;
    do step = work.next(); while (!step.done);
    return Promise.resolve(step.value);
  },
};
const scene = new T.Scene();
const climate = { u: { ...lampUniforms(), daylight: { value: 0 }, detailLevel: { value: 2 } } };
globalThis.fetch = async name => new Response(await readFile(new URL('../../public/' + name, import.meta.url)));
T.TextureLoader.prototype.loadAsync = async () => new T.Texture();
T.TextureLoader.prototype.load = () => new T.Texture();

// 直接接收后视镜实际使用的相机，包含只看外镜的车型。
const eye = new T.Vector3(), views = [];
const draw = {
  shadowMap: {}, getRenderTarget() { return null; }, setRenderTarget() {}, getActiveCubeFace() { return 0; },
  render(_, camera) { add(camera, 'mirror'); },
};
const reflect = rearMirror(draw, scene, { mesh: {}, uniforms: { ringHalf: { value: 32 } } }, null);
function add(c, mode) {
  c.updateProjectionMatrix();
  c.updateMatrixWorld();
  views.push({ mode, mask: c.layers.mask, projection: new T.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse) });
}
for (const [id, g] of Object.entries(garage)) {
  const cab = await loadCockpit(id, jobs, climate), body = new T.Group();
  body.rotation.y = Math.PI;
  cab.group.position.y = g.lift;
  body.add(cab.group);
  const car = {
    id, body, inside: true, cockpit: cab, x: OX, y: OY, h: 0, lift: 0, pitch: 0, roll: 0, heading: 0,
    speed: 25, eye: g.eye, eyeLift: g.lift,
    core: { spec: makeSpec(id, g.hubs), wheels: [{ left: true, load: 5 }, { left: false, load: 5 }],
      tel: { hit: 0, impact: 0, heading: Math.PI, contacts: [], beta: 0, vLat: 0 } },
  };
  const chase = chaseView({ height: () => 0 }, () => [[],[]]);
  for (const mode of ['chase', 'cockpit']) {
    const c = new T.PerspectiveCamera(61, 16/9, .22, 62000);
    for (let k=0; k<4; k++) c.fov = chase.update(c, car, OX, OY, 1/60, { mode, snap: k===0, far: 1 });
    add(c, mode);
    if (mode === 'cockpit' && cab.mirrors.length && !reflect(car, c, true, 0, true)) {
      c.lookAt(cab.mirrors[0].getWorldPosition(eye));
      assert.ok(reflect(car, c, true, 0, true), id);
    }
  }
  cab.dispose();
}

const { ground, focus, roads } = await world();
const town = objects.objects(scene, ground, jobs, climate);
await Promise.all(parkedCars.map(id => loadCar(id, '-dot')));
await new Promise(r => setImmediate(r));
town.root.traverse(o => o.layers.enable(1));
const shine = nightLights(scene, climate, town.lamps), dots = scene.children.find(m => m.isPoints);
assert.ok(dots.layers.isEnabled(6));
const kinds = new Map([[0x545955,'pole'], [0xaca999,'head'], [0xb3b9b7,'rail'], [0x828781,'post'],
  [0x9b9f9c,'stick'], [0x74675a,'fence'], [0x8b877d,'wire']]);
const tint = new T.Color();
const totals = { cameras: views.length, crossings: 0, samples: 0, fading: 0, kinds: {}, projected: {} };

function snapshot(cx, cy, p, tier) {
  const clamp = v => Math.min(95.99999, Math.max(-95.99999,v));
  climate.u.detailLevel.value = tier;
  town.update(cx+clamp(p.x-cx), cy+clamp(p.y-cy), cx, cy, tier);
  const items = new Map();
  function put(key, x, y, z, value, mask) {
    if ((x-p.x)**2 + (y-p.y)**2 > 1350**2 || value === 0) return;
    const id = key + '/' + Math.round(x*10) + '/' + Math.round(y*10) + (key === 'wire' ? '/' + Math.round(z*10) : '');
    items.set(id, { key, x, y, z, value, mask });
    totals.samples++;
    if (value < .999) totals.fading++;
    totals.kinds[key] = (totals.kinds[key] || 0) + 1;
  }
  for (const m of town.root.children) {
    if (!m.visible || !m.count) continue;
    const attrs = m.geometry.attributes, a = m.instanceMatrix.array;
    const name = attrs.signSlot ? 'sign' : m.material.isMeshBasicMaterial ? 'tunnel'
      : m.geometry.type === 'BoxGeometry' ? 'box' : !m.instanceColor ? 'marker' : null;
    if (!name) continue;
    for (let i=0; i<m.count; i++) {
      const b = 16*i, x = cx+a[b+12], y = cy-a[b+14];
      const k = name === 'sign' && attrs.signSlot.getX(i) >= streetSlots ? 'shop'
        : name === 'box' ? kinds.get(tint.fromArray(m.instanceColor.array, 3*i).getHex()) : name;
      if (k) put(k, x, y, a[b+13], 1 - (attrs.fixtureCut?.getX(i) || 0), m.layers.mask);
    }
  }
  shine(p, [], p.x, p.y, tier, true);
  const g = dots.geometry, { position, color } = g.attributes;
  for (let i=0; i<g.drawRange.count; i++)
    put('halo', p.x+position.getX(i), p.y-position.getZ(i), position.getY(i), color.getX(i), dots.layers.mask);
  return items;
}

const edges = new Map();
function at(x, y, vertical) {
  const key = [x,y,vertical].join();
  if (edges.has(key)) return edges.get(key);
  const out = [];
  for (const s of roads.segments(x, y, 160)) {
    const t = vertical ? (x-s.x)/s.dx : (y-s.y)/s.dy;
    if (!(t>=0 && t<=1)) continue;
    const px = s.x+s.dx*t, py = s.y+s.dy*t;
    if (Math.abs(px-x)>96.001 || Math.abs(py-y)>96.001) continue;
    out.push({ x: px, y: py, h: ground.roadHeight(s,t), ux: s.dx/s.len, uy: s.dy/s.len, id: s.edge.id });
  }
  edges.set(key,out);
  return out;
}
function batch(x, y, tier) {
  const picks = new Map();
  for (const [dx,dy] of [[0,96],[0,-96],[96,0],[-96,0]]) {
    for (const p of at(x+dx,y+dy,!!dx)) picks.set(p, snapshot(x,y,p,tier));
  }
  return { x, y, picks };
}
function lookup(other, id, v) {
  if (other.has(id)) return other.get(id);
  // 相对坐标的单精度误差有时刚好跨过键值的舍入边界。
  for (const q of other.values())
    if (v.key===q.key && Math.abs(v.x-q.x)<.002 && Math.abs(v.y-q.y)<.002 && Math.abs(v.z-q.z)<.005) return q;
}
const failures = [];
function compare(a,b,tier) {
  for (const p of at((a.x+b.x)/2, (a.y+b.y)/2, a.x!==b.x)) {
    const from = a.picks.get(p), to = b.picks.get(p);
    totals.crossings++;
    function scan(v, q) {
      const jumps = Math.abs(v.value-(q?.value??0))>.0041 || (q && Math.abs(v.z-q.z)>.02);
      const dx = (v.x-p.x)*p.uy-(v.y-p.y)*p.ux, dz = -(v.x-p.x)*p.ux-(v.y-p.y)*p.uy;
      const height = v.z-p.h+(v.key==='marker' ? .62 : 0);
      for (const dir of [-1,1]) for (const camera of views) {
        if (!(camera.mask & v.mask)) continue;
        eye.set(dir*dx, height, dir*dz).applyMatrix4(camera.projection);
        if (Math.abs(eye.x)>.98 || Math.abs(eye.y)>.97 || Math.abs(eye.z)>1) continue;
        totals.projected[camera.mode] = (totals.projected[camera.mode] || 0)+1;
        if (jumps && failures.length<6) failures.push({tier,p,v,q,mode:camera.mode});
      }
    }
    for (const [id,v] of from) scan(v, lookup(to,id,v));
    for (const [id,v] of to) if (!lookup(from,id,v)) scan(v);
  }
}
const all = process.argv.includes('--all');
const sites = [
  [357312,407424,all?4:2,all?4:2], [357312,407808,2,2], [497664,321984,2,2],
  [335232,389760,2,2], [361152,451008,2,2], [726144,509760,2,2],
];
if (all) sites.push([499008,323904,3,2], ...[[63.419,-19.006],[65.683,-18.09],[63.99716,-22.62475],[64.14,-21.88]]
  .map(pair => [...project(...pair).map(v => Math.round(v/192)*192),3,2]));
for (const [ax,ay,w,h] of sites) {
  await focus(ax,ay);
  for (const tier of (all ? [0,1,2] : [0,2])) {
    let last = [];
    for (let j=0; j<h; j++) {
      const row = [];
      for (let i=0; i<w; i++) {
        const p = batch(ax+i*192, ay+j*192, tier);
        if (i) compare(row[i-1],p,tier);
        if (j) compare(last[i],p,tier);
        row.push(p);
      }
      last = row;
    }
  }
}
console.log(totals);
assert.deepEqual(failures, []);
assert.ok(totals.fading && totals.projected.cockpit && totals.projected.chase && totals.projected.mirror);
assert.equal(totals.kinds.head,totals.kinds.halo);
if (all) for (const key of ['rail','post','marker','stick','pole','sign','tunnel','shop','wire','fence']) assert.ok(totals.kinds[key],key);
