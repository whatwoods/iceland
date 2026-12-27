// node tools/drive/tunnel-lights.mjs。实岛隧道预告牌、内部连接处日照和车灯连续性。
import './hooks.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { world, objects } from './island.mjs';
import { lampUniforms } from '../../src/world/lamps.js';
import { tunnelLighting, tunnelSpan, TUNNEL_SPACING } from '../../src/world/road-tunnel.js';
import { warningAtlas, WARNING } from '../../src/world/road-signs.js';

const { roads, ground, focus } = await world();
const u = lampUniforms(), sun = { intensity: 1 }, ambient = { intensity: 1 };
const lamp = new T.Vector2(), car = { ground, finish: { tunnel: { value: lamp } } };
const drive = tunnelLighting({ u }, sun, ambient);
const close = (a,b,m) => assert.ok(Math.abs(a-b)<.0002, (m ?? '')+' '+a+' / '+b);
const lengths = new Map(), nodes = new Map();
let portals = 0, linked = 0, normal = 0;
for (const edge of roads.edges) {
  if (!edge.attr[5]) continue;
  const { portalA, portalB, length, phase } = tunnelSpan(roads,edge);
  const key = edge.attr[1] || edge.attr[0];
  if (!lengths.has(key)) lengths.set(key,new Set());
  lengths.get(key).add(10*Math.round(length/10));
  assert.ok(phase>=0 && phase<TUNNEL_SPACING);
  if (portalA && portalB) {
    normal++;
    assert.equal(length,edge.length);
    assert.equal(phase,0);
  }
  for (const [node,s,t,portal] of [[edge.a,edge.segs[0],0,portalA],[edge.b,edge.segs.at(-1),1,portalB]]) {
    const outside = !roads.links[node].some(([q]) => q!==edge && q.attr[5]);
    assert.equal(portal,outside);
    car.hit = {s,t};
    car.h = ground.roadHeight(s,t);
    u.lampN.value = 0;
    drive(car,s.x,s.y);
    if (outside) {
      close(lamp.x,0,key);
      close(sun.intensity,1,key);
      portals++;
      continue;
    }
    linked++;
    assert.equal(u.lampN.value,4);
    close(lamp.x,1,key);
    close(sun.intensity,.05,key);
    close(ambient.intensity,.34,key);
    if (nodes.has(node)) close(nodes.get(node).value,lamp.y,key);
    else nodes.set(node,{ s, t, value: lamp.y });
  }
}
assert.equal(portals,99);
assert.equal(nodes.size,3);
assert.deepEqual([...lengths.get('Múlagöng')],[3400]);
assert.deepEqual([...lengths.get('Héðinsfjarðargöng')].sort(),[3880,7130]);

// 在隧道内，不允许手柄暂停、继续或回到同一位置后重复乘上暗度。
const jobs = { add(iterator, priority, tag) {
  if (tag === 'treeAtlas') return Promise.resolve();
  let q;
  do q=iterator.next(); while (!q.done);
  return Promise.resolve(q.value);
} };
T.TextureLoader.prototype.load = () => new T.Texture();
globalThis.fetch = async path => new Response(await readFile(new URL('../../public/' + path,import.meta.url)));
const lots = objects.objects(new T.Scene(),ground,jobs,{u:{...u,detailLevel:{value:2}}});
const ceiling = lots.root.children.find(m => m.material.isMeshBasicMaterial);
const joints = new Set();
let reads = 0, contacts = 0, measured = 0, maxOffset = 0;
for (const [node,{s,t}] of nodes) {
  const x = s.x+t*s.dx, y = s.y+t*s.dy;
  await focus(x,y);
  lots.update(x,y,x,y,2);
  const bulbs = [];
  for (let i=0; i<ceiling.count; i++) {
    const v = new T.Vector3().fromArray(ceiling.instanceMatrix.array,i*16+12).add(lots.root.position);
    v.y -= .10;
    bulbs.push(v);
  }
  assert.ok(bulbs.length>5);

  for (const [e,dir] of roads.links[node]) {
    const { phase } = tunnelSpan(roads,e);
    for (let i=0; i<=192; i++) {
      const station = dir > 0 ? i*.25 : e.length-i*.25;
      const v = e.segs.find(q => q.along+q.len>=station-.001);
      const at = (station-v.along)/v.len;
      car.h = ground.roadHeight(v,at);
      car.hit = {s:v,t:at};
      drive(car,x,y);
      close(sun.intensity,.05,e.id);
      close(ambient.intensity,.34,e.id);
      close(lamp.y,.5+.5*Math.cos((station+phase)*2*Math.PI/TUNNEL_SPACING),e.id);
      assert.ok(u.lampN.value>=3 && u.lampN.value<=4);
      for (let j=0; j<u.lampN.value; j++) {
        const p = u.lampP.value[j];
        const d = Math.min(...bulbs.map(q => q.distanceTo(p)));
        assert.ok(d<.002, e.id+' 灯位偏差 '+d+' m');
        maxOffset = Math.max(maxOffset,d);
        measured++;
      }
      if (i && i%6===0) {
        const hit = ground.contact(v.x+at*v.dx,v.y+at*v.dy,car.h+.8).hit;
        assert.ok(hit?.s?.edge.attr[5], '隧道内丢失道路接触 '+e.id+' '+station);
        car.hit = hit;
        drive(car,x,y);
        close(sun.intensity,.05,e.id);
        joints.add(node);
        contacts++;
      }
      reads++;
    }
  }
}
assert.equal(joints.size,nodes.size);

// 取真实车流窗口里同时需要的所有洞名，验证同名不同里程、覆盖率最高的地点和取消提交。
const labels = warningAtlas();
const before = labels.tex.version;
labels.begin();
const a = labels.tunnel('Héðinsfjarðargöng',3880), b = labels.tunnel('Héðinsfjarðargöng',7130);
assert.notEqual(a,b);
assert.equal(a,labels.tunnel('Héðinsfjarðargöng',3879));
assert.equal(labels.tex.version,before);
labels.begin();
const assigned = new Map();
for (const s of roads.segments(358848,403200,950)) {
  const e = s.edge;
  if (!e.attr[5] || (s.i && s.i!==e.segs.length-1)) continue;
  const name = e.attr[1] || e.attr[0], span = tunnelSpan(roads,e);
  const n = labels.tunnel(name,span.length);
  const key = name + '/' + Math.round(span.length/10);
  assert.ok(n>=4 && n<12 && n!==WARNING.hazard);
  if (assigned.has(n)) assert.equal(assigned.get(n),key);
  assigned.set(n,key);
}
assert.ok(assigned.size>=6);
labels.commit();
assert.equal(labels.tex.version-before,assigned.size);
labels.tex.dispose();
// 在灯下车顶位置按 lamps.js 的公式采样红色通道。切换近灯、跨道路段和洞口交接前后各取一毫米。
const probes = { lamp: 0, segment: 0, portal: 0 };
let peak = 0;
function level(point, lights) {
  let sum = 0;
  for (const p of lights) {
    const dx=p.x-point.x, dz=p.z-point.z, dy=p.y-point.y+3.2;
    const d2=dx*dx+dy*dy+dz*dz, cutoff=Math.max(0,1-p.w*d2);
    sum += p.intensity * cutoff*cutoff * Math.max(0,dy/Math.sqrt(d2)) / (d2+1.5);
  }
  return sum;
}
for (const edge of roads.edges) {
  if (!edge.attr[5]) continue;
  function illumination(station) {
    const s = edge.segs.find(q => q.along+q.len>station) || edge.segs.at(-1);
    const t = (station-s.along)/s.len;
    car.hit = {s,t};
    car.h = ground.roadHeight(s,t);
    u.lampN.value = 0;
    drive(car,edge.originX,edge.originY);
    return u.lampP.value.slice(0,u.lampN.value).map((v,i) =>
      Object.assign(v.clone(),{intensity:u.lampC.value[i].x}));
  }
  function compare(station,kind) {
    if (station<.005 || station>edge.length-.005) return;
    const before = illumination(station-.001), after = illumination(station+.001);
    for (const p of [...before,...after]) {
      const jump = Math.abs(level(p,after)-level(p,before));
      assert.ok(jump < .003, edge.id+' 第 '+station+' 米亮度阶跃 '+jump);
      peak = Math.max(peak,jump);
    }
    probes[kind]++;
  }
  const { phase, portalA, portalB } = tunnelSpan(roads,edge);
  for (let d=TUNNEL_SPACING-phase; d<edge.length; d+=TUNNEL_SPACING) compare(d,'lamp');
  for (const s of edge.segs.slice(1)) compare(s.along,'segment');
  if (portalA) compare(1.9,'portal');
  if (portalB) compare(edge.length-1.9,'portal');
}
console.log({portals,normal,linked,joints:joints.size,reads,contacts,measured,maxOffset,labels:assigned.size,probes,peak});
