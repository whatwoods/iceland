// 沿市区和黑沙滩停车场行驶，比较实际停放车实例在相邻帧的位置、覆盖率、与碰撞是否一致。
// node tools/drive/park-stream.mjs [--adaptive] [--delay=52]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { world, objects, nav } from './island.mjs';
const { parkedCars } = await import('../../src/world/settlement-parking.js');
const { loadCar } = await import('../../src/fleet.js');
const { ground, roads, focus } = await world();
const delay = Number(process.argv.find(a=>a.startsWith('--delay='))?.split('=')[1] || 0);
let frame = 0, scheduled = null;
function run(work) {
  let step;
  do step = work.next(); while (!step.done);
  return step.value;
}
const jobs = {
  add(work, _priority, kind) {
    if (kind !== 'objects' && kind !== 'parked') return Promise.resolve();
    if (kind === 'objects' && delay) {
      scheduled = { work, due: frame + delay };
      return Promise.resolve();
    }
    return Promise.resolve(run(work));
  },
};
globalThis.fetch = async p => new Response(fs.readFileSync(new URL('../../public/' + p, import.meta.url)));
T.TextureLoader.prototype.load = () => new T.Texture();
const ctx = new Proxy({}, { get: (obj, k) => obj[k] ?? (() => ctx) });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
const seconds = { value: 1 }, climate = { u: { detailLevel: { value: 0 }, seconds } };
const town = objects.objects(new T.Scene(), ground, jobs, climate);
await Promise.all(parkedCars.map(id => loadCar(id, '-dot')));
await new Promise(r => setImmediate(r));
const dt = 1 / 30;
const summary = [];
const camera = v => Math.round(v * 100);
function inspect(x, y, tier) {
  frame++;
  if (scheduled?.due === frame) {
    run(scheduled.work);
    scheduled = null;
  }
  seconds.value += dt;
  const ox = Math.round(x/1024) * 1024, oy = Math.round(y/1024) * 1024;
  town.update(x, y, ox, oy, tier);
  const m = new Map();
  for (const mesh of town.root.children) {
    const g = mesh.geometry.attributes;
    if (!g.bodyPaint || !mesh.visible) continue;
    assert.ok(mesh.layers.isEnabled(6),'后视镜缺少停车批次');
    assert.ok(mesh.frustumCulled && mesh.boundingSphere);
    const a = mesh.instanceMatrix.array;
    for (let i = 0; i < mesh.count; i++) {
      assert.ok(mesh.boundingSphere.containsPoint(new T.Vector3().fromArray(a,i*16+12)), '换批后停车包围球漏车');
      const px = ox + town.root.position.x + a[i*16+12], py = oy - town.root.position.z - a[i*16+14];
      const key = camera(px) + ',' + camera(py);
      let p = m.get(key);
      if (!p) {
        p = { px, py, d: Math.hypot(px - x,py - y), cover: 0, layers: [], tint: mesh.instanceColor.getX(i), z: a[i*16+13] };
        m.set(key,p);
      }
      const k = g.roadSignal.getY(i);
      p.cover += k < 0 ? 1+k : k;
      p.layers.push(mesh.id);
    }
  }
  const contacts = ground.parked ?? [];
  assert.equal(m.size, contacts.length);
  for (const p of m.values()) {
    assert.ok(p.cover <= 1.000001 && p.cover > 0 && p.layers.length <= 2, '两档覆盖相加不可超过一');
    if (p.d < 45) assert.ok(contacts.some(v => Math.hypot(p.px-v.x,p.py-v.y)<.01), '近车已画无碰撞');
  }
  for (const v of contacts) if (Math.hypot(x - v.x, y - v.y) < 45) {
    assert.ok([...m.values()].some(p => Math.hypot(p.px-v.x,p.py-v.y)<.01), '近车碰撞没有对应模型');
  }
  return m;
}
const measure = process.argv.includes('--measure');
for (const [name, points] of [
  ['市中心', [[357084,407434],[357504,407434],[357821,407441],[357850,407685],[357222,407811]]],
  ['港区', [[357080,407703],[357424,407833],[357675,407773],[358120,407550]]],
  ['黑沙滩', [[497795,322696],[497760,322208],[497735,322109]]],
]) {
  const route = nav.trip(roads,points.map(([x,y]) => nav.snapRoad(roads,x,y)));
  for (const tier of process.argv.includes('--adaptive') ? [1] : [0,2]) {
    const s = {name,tier,delay,m:Math.round(route.length),n:0,seen:0,close:0,dual:0,lodCuts:0,pops:0,max:0,nearest:null};
    let last,fx = 0,fy = 0;
    const witnesses = [];
    for (let d = 0; d < route.length; d += 1) {
      const [x,y] = nav.aheadOnRoute(route,d);
      if (Math.hypot(x - fx, y - fy) > 192) {
        await focus(x,y);
        fx=x; fy=y;
      }
      const m = inspect(x,y,tier === 1 ? ((d >> 7) & 1)*2 : tier);
      for (const p of m.values()) {
        s.seen++; if (p.d < 55) s.close++;
        if (p.layers.length > 1) s.dual++;
      }
      if (last && d>14) {
        let n = 0;
        const compare = (a,b) => {
          for (const [key,p] of a) {
            const t = b.get(key);
            if (t && p.layers.length===1 && t.layers.length===1 && t.layers[0]!==p.layers[0] && a===last) s.lodCuts++;
            if (t && p.d<55) assert.ok(Math.abs(p.z-t.z)<.01 && p.tint===t.tint, '近车上下跳动或变色');
            if (Math.abs(p.cover - (t?.cover??0)) < .17) continue;
            if (t && p.cover<t.cover) continue;
            if (b.size && [...b.values()].some(q => Math.hypot(p.px-q.px,p.py-q.py) < .005 && Math.abs(p.cover-q.cover)<.17)) continue;
            if (witnesses.length<4) witnesses.push([Math.round(x),Math.round(y),Math.round(p.px),Math.round(p.py),Math.round(p.d),p.cover,t?.cover]);
            s.nearest=Math.min(s.nearest ?? Infinity,Math.round(p.d));
            n++;
          }
        };
        compare(last,m);compare(m,last);
        s.pops+=n; s.max=Math.max(s.max,n);
      }
      last=m;
      s.n++;
    }
    console.log(JSON.stringify({ ...s, witnesses }));
    summary.push(s);
  }
}
const sum=k=>summary.reduce((a,b)=>a+b[k],0);
console.log(JSON.stringify(Object.fromEntries(['m','seen','close','dual','pops','lodCuts'].map(k=>[k,sum(k)]))));
if (!measure) {
  assert.ok(sum('seen')>1000 && sum('close')>100 && sum('dual')>10);
  assert.equal(sum('pops')+sum('lodCuts'),0);
}
