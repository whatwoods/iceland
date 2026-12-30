// node tools/rock-stream-check.mjs [--all]。实岛逐帧读取剔除后 GPU 实例，不把生成器配额当真机帧率。
import assert from 'node:assert/strict';
import * as T from 'three';
import { world, itinerary, coursePoint, project } from './drive/island.mjs';
import { Jobs } from '../src/world/jobs.js';
import { sceneryStep } from '../src/quality.js';
const { nearGround } = await import('../src/world/near-ground.js');
const island=await world(), {geo,ground,roads}=island;
const camera=new T.PerspectiveCamera(62,2.12,.22,62000);
const scene=new T.Scene(), jobs=new Jobs(),seconds={value:0},sceneryLevel={value:2};
const adaptive=process.argv.includes('--adaptive');
const detail=nearGround(scene,ground,{u:{seconds,sceneryLevel,winter:{value:0},daylight:{value:1},wetness:{value:0}}},jobs);
const origin=v=>Math.round(v/1024)*1024;
const report=process.argv.includes('--report');
const all=process.argv.includes('--all');
const frames=adaptive?206:all?320:165;
// 浮动原点变动时同一世界坐标的 Float32 末位可能不同。每种实例在其世界格中只有一个。
const spacing={lava:1.75,field:11,rock:6,gravel:1.35,dune:13};
const key=(x,y,kind)=>Math.floor(x/spacing[kind])*1048576+Math.floor(y/spacing[kind]);
const smooth=T.MathUtils.smoothstep;
const routes=[
  ['airport-vik',18000], ['f35',50000], [63.492701,-18.525454,44.69],
  [63.697,-18.408,84],[64.255964,-21.140989,38.33],
  [63.4028,-19.0435,-48.4],[64.6,-18,107],[63.99764,-19.0616,228], [63.9827005,-19.0813737,53.13]
];
function point(site){
  if(typeof site[0]==='string'){
    const path=itinerary(roads,site[0]);
    return s=>coursePoint(path,site[1]+s);
  }
  const [x,y]=project(...site),a=site[2]*Math.PI/180,ux=Math.sin(a),uy=Math.cos(a);
  return s=>({x:x+s*ux,y:y+s*uy,ux,uy});
}
function step(slots) {
  const was=Object.getOwnPropertyDescriptor(performance,'now');
  let t=0;
  Object.defineProperty(performance,'now',{configurable:true,value:()=>t+=.065});
  try{
    while(jobs.queue.length && --slots>=0){
      const job=jobs.queue[0];
      const r=job.generator.next();
      if(!r.done)continue;
      jobs.queue.shift();
      job.resolve(r.value);
    }
  }finally{
    if(was)Object.defineProperty(performance,'now',was);
    else delete performance.now;
  }
}
const proj=new T.Matrix4();
function capture(p,tier,slots){
  seconds.value+=.05;
  const {x,y,ux,uy}=p,ox=origin(x),oy=origin(y);
  const h=ground.height(x,y);
  camera.position.set(x-ox-6*ux,h+2.65,oy-y+6*uy);
  camera.lookAt(x-ox+ux*7,h+1,oy-y-uy*7);
  camera.updateMatrixWorld();
  proj.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  globalThis.Image=class {};
  try {
    if(slots)step(slots);
    detail.update(x,y,ox,oy,tier,true,true);
    if(!slots){
      step(Infinity);
      detail.update(x,y,ox,oy,tier,true,true);
    }
  } finally {delete globalThis.Image;}
  detail.cull(camera);
  scene.updateMatrixWorld(true);
  const byId=new Map();
  let tris=0;
  scene.traverseVisible(m=>{
    if(!m.isInstancedMesh||!m.count)return;
    const a=m.geometry.attributes,u=m.material.uniforms;
    tris+=m.count*(m.geometry.index?.count??a.position.count)/3;
    const solid=!!a.rockTrait, lava=!!a.lavaTrait;
    const gravel=!!a.gravelSeed,dune=!!a.bladeWidth;
    if((!solid&&!lava&&!gravel&&!dune)||u.shell?.value)return;
    if(solid||gravel||dune){
      const attrs=solid?[a.rockTrait,a.rockRange,a.rockBed]:[gravel?a.gravelSeed:a.phase];
      for(const attr of [m.instanceMatrix,...attrs])
        assert.deepEqual(attr.updateRanges,[{start:0,count:m.count*attr.itemSize}]);
    }
    const base=m.matrixWorld.elements;
    const matrix=m.instanceMatrix.array;
    for(let i=0;i<m.count;i++){
      const k=i*16;
      const px=base[12]+matrix[k+12]+ox,py=oy-base[14]-matrix[k+14],h=matrix[k+13]+base[13];
      const d=Math.hypot(px-x,py-y);
      const height=Math.hypot(matrix[k+4],matrix[k+5],matrix[k+6]);
      let kind,weight=1,shade;
      if(lava||solid){
        const band=u.band?.value;
        const range=solid?a.rockRange:a.lavaRange;
        kind=solid?'rock':band.x<0?'lava':'field';
        weight=1-smooth(d,range.getX(i),range.getY(i));
        if(!solid&&band.x>0)weight*=smooth(d,band.x,band.x+band.z);
      }else{
        kind=gravel?'gravel':'dune';
        const a0=gravel?a.gravelSeed:a.phase;
        const reach=gravel?u.gravelRange.value:u.duneRange.value;
        shade=a0.getX(i);
        weight=Math.min(a0.getY(i),1-smooth(d,reach*(gravel?.57:.65),reach));
      }
      const keyId=key(px,py,kind);
      byId.set(keyId,{px,py,h,height,weight,kind,d,shade});
    }
  });
  return {byId,tris,ox,oy,proj:proj.clone(),x,y};
}
const eye=new T.Vector3();
function interior(o,v){
  eye.set(o.px-v.ox,o.h+o.height*.4,v.oy-o.py).applyMatrix4(v.proj);
  return eye.z>=-1&&eye.z<1&&Math.abs(eye.x)<.96&&Math.abs(eye.y)<.9;
}
const failed=[];
for(const site of (adaptive?[0,1,3,5,6,8].map(i=>routes[i]):routes.slice(0,all?routes.length:3))){
  const along=point(site), {x,y}=along(0);
  await island.focus(x,y);
  for(const tier of all&&!adaptive?[2,1,0]:[2]){
    sceneryLevel.value=tier;
    let prev=null,tris=0,peak=0;
    const summary={};
    for(let f=0;f<=frames;f++){
      // 自动档连续降两级，在升档途中短暂反转。上一张地块仍可见时不能提前回收。
      const target=adaptive?[2,1,0,0,1,2,1,2,2][Math.floor(f/24)]:tier;
      sceneryLevel.value=sceneryStep(sceneryLevel.value,target,.05);
      const p=along((adaptive?.55:2)*Math.min(f,frames-f));
      const v=capture(p,target,f===0?0:6);
      tris=Math.max(tris,v.tris);
      peak=Math.max(peak,jobs.queue.length);
      if(prev)for(const [before,now] of [[prev,v],[v,prev]]){
        for(const [id,o] of before.byId){
          if(!interior(o,before)||!interior(o,now))continue;
          const s=summary[o.kind]??={frames:0,hard:0,drops:0,y:0,flash:0.0,near:999};
          const next=now.byId.get(id);
          s.frames++;
          if(!next){
            const hot=o.weight*o.height;
            if(hot>.044||o.kind==='gravel'&&hot>.023){
              if(process.env.ROCK_TRACE&&s.hard<3)console.error('edge',f,before===prev?'out':'in',o,Math.hypot(o.px-now.x,o.py-now.y));
              s.hard++;
              s.near=Math.min(s.near,Math.floor(o.d));
            }
            continue;
          }
          if(o.d<65&&o.weight>.98&&Math.abs(next.h-o.h)>.1)s.y++;
          if((o.d<49&&Math.abs(o.weight-next.weight)*o.height>.26)||
              (adaptive&&Math.abs(o.weight-next.weight)>.29)){
            if(process.env.ROCK_TRACE&&s.drops<2)console.error('change',f,o,next);
            s.drops++;
          }
          if(o.shade!==undefined&&o.d<18)s.flash=Math.max(s.flash,+Math.abs(o.shade-next.shade).toFixed(3));
        }
      }
      prev=v;
    }
    for(const [k,s] of Object.entries(summary)){
      if(s.near===999)delete s.near;
      if(s.hard||s.drops||s.y||s.flash>.01)failed.push([site[0],tier,k]);
    }
    console.log(site[0],tier,tris,peak,JSON.stringify(summary));
  }
}
if(!report)assert.deepEqual(failed,[]);
