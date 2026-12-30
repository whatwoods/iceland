// 实车模的逐帧可见性，控制下载次序，覆盖驶出城区、切换画质、驶出远裁和近车错过解码。
// node tools/drive/traffic-stream.mjs [--island]
import './hooks.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import fleet from '../../src/generated/traffic.js';
import { roundabouts } from '../../src/world/directions.js';
import { loadCar } from '../../src/fleet.js';
const { roadLife } = await import('../../src/world/road-life.js');
const dt = 1/60;
const scene = new T.Scene();
const roads = { edges: [], links: [], nearest: () => null, next: () => null,
  ahead(v, dir, d) { return [v.x, v.y+dir*d, 0, dir]; } };
for (const id of roundabouts) {
  roads.edges[id] = {id,a:id,b:id};
  roads.links[id] = [];
}
const ground = { roads, roadSurface: () => 0, geo: { type: () => 0 } };
const life = roadLife(scene, ground, {u:{}}, {
  async add(gen) { let n; do n=gen.next(); while(!n.done); return n.value; },
});
const blocked = new Map();
function delay(key) {
  let wake;
  blocked.set(key, new Promise(r => {wake=r;}));
  return wake;
}
globalThis.fetch = async url => {
  for (const [key,pending] of blocked) if (url.endsWith(key+'.bin')) await pending;
  return new Response(readFileSync(new URL('../../public/'+url,import.meta.url)));
};
async function decoded(id, ...lods) {
  await Promise.all(lods.map(lod => loadCar(id,lod)));
  await new Promise(r=>setImmediate(r));
}
function start() {
  life.clear(); life.reset();
  roads.nearest = () => null;
  const car = { x: 1.68, y: 1000, h: 0, vx: 0, vy: 0, heading: 0, speed: 0 };
  life.step(car,dt,2);
  const s = {x:0,y:0,dx:0,dy:5000,len:5000,i:0,half:3,along:0};
  s.edge = {id:-1,a:-1,b:-2,attr:['1','',0,2,0,0],length:s.len,segs:[s]};
  function add(distance, name='yaris', dir=1) {
    const type=fleet.findIndex(c=>c.id===name);
    const v={id:life.list().length+1, x:dir*1.68,y:car.y+distance,h:0,s,t:(car.y+distance)/s.len,dir,
      ux:0,uy:dir,speed:18,target:18,yieldOffset:0,pullOver:0,fade:1,type,width:fleet[type].width,
      length:fleet[type].length,shade:0xacd4eb};
    life.list().push(v);
    return v;
  }
  function frame(tier=2) {
    life.render(car,0,0,dt,tier,true,'winter');
    const m = new Map();
    for (const mesh of scene.children[0].children) {
      const attr=mesh.geometry.attributes.roadSignal;
      if(!mesh.visible||!attr) continue;
      assert.ok(mesh.layers.isEnabled(6),'后视镜同步');
      for(let i=0;i<mesh.count;i++) {
        const key=Math.round(-mesh.instanceMatrix.array[i*16+14]*100);
        const k=attr.getY(i);
        m.set(key,(m.get(key)||0)+(k<0?1+k:k));
      }
    }
    for (const k of m.values()) assert.ok(k>0 && k<=1.00001, '远近两档互补');
    return m;
  }
  return { car, add, frame };
}
const stats = {};
{
  // 总覆盖率连续时，还要检查逐档覆盖率，避免车辆渐入一半就整辆换模。
  const { add, frame } = start();
  const v = add(49, 'cruiser');
  const release = delay('cruiser-far');
  frame();
  await decoded('cruiser', '-dot');
  // 跟踪从首个可见帧到整个换模过程。
  const previous = new Map();
  let peak = 0, blended = false;
  for (let i = 0; i < 50; i++) {
    if (i === 1) { release(); await decoded('cruiser', '-far'); }
    if (i >= 19 && i < 27) v.fade -= .025;
    if (i >= 28) v.fade = Math.min(1, v.fade + .045);
    frame();
    let total = 0, count = 0;
    for (const mesh of scene.children[0].children) {
      const signal = mesh.geometry.attributes.roadSignal;
      if (!signal) continue;
      const k = mesh.count ? signal.getY(0) : 0;
      const alpha = k < 0 ? 1+k : k;
      if (alpha) count++;
      total += alpha;
      peak = Math.max(peak, Math.abs(alpha - (previous.get(mesh) || 0)));
      previous.set(mesh, alpha);
    }
    blended ||= count === 2 && v.cover < 1;
    assert.ok(Math.abs(total - v.cover) < 1e-5);
  }
  stats.handoff = { peak, blended };
  assert.ok(peak < .14 && blended && v.detail === 1, JSON.stringify(stats.handoff));
}
{
  // 近车驶出中模的预订半径时小模还没完成下载。
  const { car, add, frame }=start();
  const v=add(50);
  const release=delay('yaris-dot');
  frame();
  await decoded('yaris','-far');
  let missing=0, blank=0, switched=0;
  for(let i=0;i<210;i++) {
    if(i===182){ release(); await decoded('yaris','-dot'); }
    life.step(car,dt,2);
    const m=frame();
    if(i>20 && !m.size) missing++;
    if(i>20 && !life.list().length) blank++;
    if(i>20 && m.size && m.values().next().value<.999) switched++;
  }
  stats.pending={distance:Math.round(v.y-car.y),missing,blank,switched};
}
{
  // 下载完成时对向车已经到了玩家身边，仍需等到足够远才恢复显示和信号。
  const { car, add, frame }=start();
  const v=add(57,'camry',-1);
  frame(); v.y=car.y+9;
  await decoded('camry','-dot','-far');
  const late=frame().size;
  v.y=car.y-50;
  const far=frame();
  stats.late={late,far:far.size,cover:+([...far.values()][0]??0).toFixed(3)};
  // 同一批车从后方移到前方，两个镜头按更新后的包围球独立裁剪。
  const mesh=scene.children[0].children.find(m=>m.visible && m.geometry.attributes.roadSignal);
  assert.ok(mesh?.frustumCulled);
  const lens=new T.PerspectiveCamera(60,2,.1,200);
  lens.position.set(car.x,1,-car.y);
  function inView(yaw) {
    lens.rotation.y=yaw;
    lens.updateMatrixWorld();
    return mesh.intersectsFrustum(new T.Frustum().setFromProjectionMatrix(
      new T.Matrix4().multiplyMatrices(lens.projectionMatrix,lens.matrixWorldInverse)));
  }
  assert.deepEqual([inView(0),inView(Math.PI)],[false,true]);
  v.y=car.y+50;
  frame();
  assert.ok(mesh.visible);
  assert.deepEqual([inView(0),inView(Math.PI)],[true,false]);
}
{
  const { car, add, frame }=start();
  const v=add(1760);
  for(let i=0;i<30;i++) frame();
  v.y=car.y+1801;
  const drawn=frame().size;
  stats.horizon={drawn,actors:life.list().length};
}
{
  // 低档 1 号公路限 3 台。进入低档不能把其余五台能看到的车直接删掉。
  const { car, add, frame }=start();
  const cars=[63,181,287,410,508,649,737,866].map(d=>add(d));
  roads.nearest=()=>cars[0];
  let prev;
  for(let i=0;i<30;i++) prev=frame();
  const n=prev.size;
  let cut=0,max=0;
  for(let i=0;i<90;i++) {
    life.step(car,dt,0);
    const curr=frame(0);
    const vis=life.list();
    assert.equal(curr.size,vis.length,'灯光及避让清单只含已画出的车');
    assert.ok(cars.slice(0,3).every(v=>vis.includes(v) && v.cover===1),'最近三台位置保留');
    cut=Math.max(cut,[...prev.values()].filter(x=>x>.2).length-curr.size);
    max=Math.max(max,[...prev.values()].reduce((a,b)=>a+b,0)-[...curr.values()].reduce((a,b)=>a+b,0));
    prev=curr;
  }
  stats.budget={n,final:prev.size,cut,max:+max.toFixed(3)};
}
{
  // 路遇车独立下载，不能在模型没到时变成空气墙。三台车同时交付时一起渐入。
  const { roamWorld } = await import('../../src/game/roam-world.js');
  const { bump } = await import('../../src/game/roam-road.js');
  const env = { u: { daylight: {value:1} } };
  const stage = new T.Scene();
  const draw = roamWorld(stage, ground, {async add(gen) {let n;do n=gen.next();while(!n.done);return n.value;}}, env);
  const player = {id:'D',x:0,y:0,heading:0,h:0,vx:0,vy:23};
  const actors=[2,62,127].map(y=>({x:0,y,h:0,ux:0,uy:1,model:'yaris',speed:12,pitch:0,roll:0,tint:0xffffff,hazard:1}));
  const event={actors,s:{phase:'cruise'},kind:'dash'};
  function frame() {
    draw(event,player,0,0,dt,null,true);
    const mesh=stage.children[0].children.find(m=>m.isInstancedMesh && m.count);
    let alpha=0;
    for(let i=0;i<(mesh?.count||0);i++) alpha+=mesh.geometry.attributes.roadSignal?.getY(i)??1;
    return {count:mesh?.count||0,mirror:!!mesh?.layers.isEnabled(6),alpha:+alpha.toFixed(3)};
  }
  const loading=frame(), ghost=bump({...player},actors[0]);
  await decoded('yaris','-far');
  const late=frame();
  actors[0].y=45;
  const appearing=frame();
  let full;
  for(let i=0;i<30;i++) full=frame();
  actors[0].y=2;
  const occupied=bump({...player},actors[0]) > 0;
  const bridge=bump({...player,h:5},actors[0]);
  event.s.after=1;
  for(const a of actors)a.y+=440;
  let exit;
  for(let i=0;i<30;i++)exit=frame();
  // 车停在搭把手的接单区时才解码完成。掠过时和贴身时不补车，停在安全距离外再出现。
  const victim=actors[0];
  victim.parked=true;
  victim.y=15;
  player.speed=15;
  const passing=frame().count;
  player.speed=0;
  victim.y=8;
  const close=frame().count;
  victim.y=15;
  const stopped=frame().alpha;
  stats.roadside={loading,ghost,late,appearing,full,occupied,bridge,exit,passing,close,stopped};
}
console.log(JSON.stringify(stats));
if(!process.argv.includes('--measure')) {
  const event=stats.roadside;
  assert.ok(!event.loading.count && !event.ghost && !event.bridge);
  assert.ok(event.late.count===2 && event.late.alpha>0 && event.late.alpha<.2 && event.appearing.count===3);
  assert.ok(event.full.alpha===3 && event.full.mirror && event.occupied && !event.exit.count);
  assert.ok(!event.passing && !event.close && event.stopped>0 && event.stopped<.1);
  assert.ok(stats.pending.distance>100);
  assert.equal(stats.pending.missing+stats.pending.blank+stats.pending.switched,0);
  assert.ok(!stats.late.late && stats.late.far===1 && stats.late.cover>0 && stats.late.cover<.15);
  assert.equal(stats.horizon.drawn+stats.horizon.actors,0);
  assert.ok(stats.budget.n===8 && stats.budget.final===3 && !stats.budget.cut && stats.budget.max<.25);
}

if (process.argv.includes('--island')) {
  // 黄金圈从首都驶入郊外，在同一轨迹上反复切换质量。固定 1 米一帧来对齐样本。
  // 这里只测车流的绘制和声源，实际驾驶路线的避碰另跑 traffic-island.mjs。
  const { world, itinerary, nav, project, OX, OY } = await import('./island.mjs');
  const { createNear } = await import('../../src/audio/near.js');
  const { ground, roads, focus } = await world();
  const lane = itinerary(roads, 'golden-circle'), capital = project(64.13, -21.87);
  const step = 1 / 30, seconds = { value: 1 }, scene = new T.Scene();
  const actors = roadLife(scene, ground, {u:{seconds}}, {
    async add(work) { let r; do r=work.next(); while (!r.done); return r.value; },
  });
  await focus(...nav.aheadOnRoute(lane,0).slice(0,2));
  await Promise.all(fleet.flatMap(c => ['-far','-dot'].map(lod => loadCar(c.id,lod))));
  for (const mode of ['high','low','adaptive']) {
    actors.clear();
    actors.reset();
    const ears = createNear(), car = {id:'D',impact:0};
    const r = { mode, edge:0, switches:0, seen:0, heard:0, largest:0, cuts:0, pops:0 };
    let last = new Map(), previous;
    for (let i=0; i<9400; i++) {
      const [x,y,ux,uy] = nav.aheadOnRoute(lane,i);
      const quality = mode==='high' ? 2 : mode==='low' ? 0 : ((i>>9)&1)*2;
      if (previous != null && quality !== previous) r.switches++;
      previous = quality;
      if (!r.edge && Math.hypot(x-capital[0],y-capital[1]) >= 13000) r.edge=i;
      Object.assign(car,{x:x+uy*1.75, y:y-ux*1.75, h:ground.height(x,y), speed:30, heading:Math.atan2(ux,uy), vx:30*ux, vy:30*uy});
      car.hit=roads.nearest(car.x,car.y,8,{});
      seconds.value+=step;
      actors.step(car,step,quality);
      actors.render(car,x,y,step,quality,true,'winter');
      if (i%6===0) await new Promise(resolve=>setImmediate(resolve));
      const drawn=[];
      for(const mesh of scene.children[0].children) {
        const signal=mesh.geometry.attributes.roadSignal;
        if(!mesh.visible || !signal) continue;
        const m=mesh.instanceMatrix.array;
        for(let j=0;j<mesh.count;j++){
          const k=signal.getY(j);
          drawn.push({x:x+m[j*16+12],y:y-m[j*16+14],cover:k<0?1+k:k});
        }
      }
      function coverage(x,y) {
        let amount=0;
        for(const p of drawn) if(Math.hypot(p.x-x,p.y-y)<.001) amount+=p.cover;
        return amount;
      }
      const current=new Map(), list=actors.list();
      for(const v of list){
        const a=coverage(v.x,v.y);
        assert.ok(a>0 && Math.abs(a-v.cover)<1e-5,mode+' '+i+'m 车流清单与车身不同步');
        current.set(v.id,a);
        if(a-(last.get(v.id)??0)>.21) r.pops++;
      }
      const audible=ears.update(step,car.x,car.y,null,list);
      for(const v of audible){
        const shown=coverage(OX+v.body.x,OY-v.body.z);
        assert.ok(shown>0 && Math.abs(shown-v.cover)<1e-5,mode+' '+i+'m 空车声');
      }
      for (const [id,alpha] of last) {
        const lost=alpha-(current.get(id)??0);
        if(lost>.21) r.cuts++;
        r.largest=Math.max(r.largest,lost);
      }
      r.heard+=audible.length;
      r.seen+=current.size;
      last=current;
    }
    console.log(JSON.stringify(r));
    assert.ok(r.edge && r.seen>10000 && r.heard>200);
    if (mode==='adaptive') assert.ok(r.switches>16);
    assert.equal(r.cuts+r.pops,0);
  }
}
