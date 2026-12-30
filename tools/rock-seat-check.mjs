// node tools/rock-seat-check.mjs。跟随车位测西部熔岩、远丘背光轮廓和地形网格的接地间隙。
import assert from 'node:assert/strict';
import * as T from 'three';
import { world, project } from './drive/island.mjs';
import { Jobs } from '../src/world/jobs.js';
const { nearGround, plantingHeight } = await import('../src/world/near-ground.js');
const island=await world(), { ground }=island;
const scene=new T.Scene(), camera=new T.PerspectiveCamera(60,2.12,.22,62000);
const jobs=new Jobs();
const detail=nearGround(scene,ground,{u:{winter:{value:0},daylight:{value:1},wetness:{value:0}}},jobs);
const edges=new Map();
function perimeter(g){
  if(edges.has(g))return edges.get(g);
  const ix=g.index.array, sides=new Map();
  for(let j=0;j<ix.length;j+=3)for(let i=0;i<3;i++){
    const a=ix[j+i],b=ix[j+(i+1)%3];
    const k=Math.min(a,b)*65536+Math.max(a,b);
    if(sides.has(k))sides.delete(k);else sides.set(k,[a,b]);
  }
  const boundary=[...sides.values()];
  edges.set(g,boundary);
  return boundary;
}
// 西部小块熔岩的细网格会向父面收拢。测试实际索引使用的顶点，至少有一处接地。
function touchesGround(m,M,k,d,grow,groundAt) {
  const a=m.geometry.attributes, seed=a.lavaTrait.getZ(k);
  const u=m.material.uniforms, e=M.elements;
  const h=Math.hypot(e[4],e[5],e[6]);
  const scale=Math.sqrt(h*Math.max(h,Math.hypot(e[0],e[1],e[2]),Math.hypot(e[8],e[9],e[10])))*u.focus.value;
  const end=T.MathUtils.clamp(scale*27,46,85);
  const t=m.material.defines.DETAIL ? T.MathUtils.smoothstep(d,19,T.MathUtils.clamp(scale*15,24,u.band.value.z))
    : m.material.defines.MIDDLE ? T.MathUtils.smoothstep(d,end*.75,end) : 0;
  const wear=.17+.65*((seed*13.71)%1);
  const P=new T.Vector3(), R=new T.Vector3(), Q=new T.Vector3();
  for (const i of m.geometry.index.array) {
    P.fromBufferAttribute(a.position,i);
    R.fromBufferAttribute(a.rugged,i);
    let crown=a.lavaSkin.getZ(i);
    if(t) {
      P.lerp(Q.fromBufferAttribute(a.low_position,i),t);
      R.lerp(Q.fromBufferAttribute(a.low_rugged,i),t);
      crown=T.MathUtils.lerp(crown,a.low_lavaSkin.getZ(i),t);
    }
    if(a.lavaTrait.getX(k)>.5) {
      R.y*=1-wear;
      P.addScaledVector(R,.3);
    }
    P.multiplyScalar(grow).applyMatrix4(M);
    P.y-=.1*(1-grow)+.76*T.MathUtils.smoothstep(d,14,35)*(1-crown*grow);
    if(P.y<=groundAt(P)+.01)return true;
  }
  return false;
}
function measure(x,y,heading,tier) {
  const angle=heading*Math.PI/180,ux=Math.sin(angle),uy=Math.cos(angle);
  const ox=Math.round(x/1024)*1024,oy=Math.round(y/1024)*1024;
  const h=ground.height(x,y);
  camera.position.set(x-ox-6*ux,h+2.65,oy-y+6*uy);
  camera.lookAt(x-ox+ux*7,h+1,oy-y-uy*7);
  camera.updateMatrixWorld();
  globalThis.Image=class {};
  try{
    for(let i=0;i<2;++i) {
      detail.update(x,y,ox,oy,tier,true,false);
      while(jobs.queue.length)jobs.run(1e7);
    }
  }finally{delete globalThis.Image;}
  detail.cull(camera);
  const P=new T.Vector3(),Q=new T.Vector3(),M=new T.Matrix4();
  const uploads=new Map();
  const stat={n:0,points:0,gaps:0,big:0,worst:0,tilt:0,small:0,airborne:0};
  const groundAt=p=>plantingHeight(ground,p.x+ox,oy-p.z,x,y,tier===0?12:32);
  scene.traverseVisible(m=>{
    if(!m.isInstancedMesh||!m.count||!m.geometry.attributes.lavaTrait)return;
    const band=m.material.uniforms.band.value;
    if(m.material.uniforms.shell.value)return;
    const {position:pos,lavaRange,lavaTrait}=m.geometry.attributes;
    for(const a of [m.instanceMatrix,lavaRange,lavaTrait])uploads.set(a,a.version);
    const edge=band.x>0 ? perimeter(m.geometry) : null;
    for(let k=0;k<m.count;k++){
      m.getMatrixAt(k,M);
      const e=M.elements, d=Math.hypot(e[12]+ox-x,oy-e[14]-y);
      const grow=1-T.MathUtils.smoothstep(d,lavaRange.getX(k),lavaRange.getY(k));
      if(!edge) {
        if(grow<.02||lavaTrait.getW(k)<=.9)continue;
        stat.small++;
        if(!touchesGround(m,M,k,d,grow,groundAt))stat.airborne++;
        continue;
      }
      const t=T.MathUtils.smoothstep(d,band.x,band.x+band.z)*grow;
      if(t<.3)continue;
      stat.n++;
      const tilt=Math.hypot(e[1],e[9])*t;
      stat.tilt=Math.max(stat.tilt,tilt);
      for(const [i,j] of edge) {
        for(const u of [0,.5]) {
          P.fromBufferAttribute(pos,i).lerp(Q.fromBufferAttribute(pos,j),u).multiplyScalar(t).applyMatrix4(M);
          const actual=groundAt(P);
          const radius=Math.max(Math.hypot(e[0],e[1],e[2]),Math.hypot(e[8],e[9],e[10]));
          const skirt=y=>(.64+.066*radius)*T.MathUtils.smoothstep(-y,0,.13)
            +(.16+.04*radius)*T.MathUtils.smoothstep(.21-y,0,.23);
          const seat=skirt(pos.getY(i))*(1-u)+skirt(pos.getY(j))*u;
          const gap=P.y-.1*(1-t)-actual-seat*t-(.45+.085*radius)*(1-T.MathUtils.smoothstep(t,0,.82));
          stat.points++;
          if(gap>.16)stat.gaps++;
          if(gap>.55)stat.big++;
          stat.worst=Math.max(stat.worst,gap);
        }
      }
    }
  });
  detail.cull(camera);
  for(const [a,version] of uploads)assert.equal(a.version,version,'静止视角重复提交熔岩实例');
  return stat;
}
const sites=[
  [63.98445141,-22.31838312,60.7465], [63.972292,-22.364606,51.748967],
  [63.697,-18.408,84], [64.255964,-21.140989,38.33], [63.9827005,-19.0813737,53.13],
];
const sum={n:0,gaps:0,big:0,points:0,small:0,airborne:0};
for(const [lat,lon,angle] of sites) {
  const [x,y]=project(lat,lon);
  await island.focus(x,y);
  for(const tier of [2,1,0]) {
    const row=measure(x,y,angle,tier);
    for(const k of Object.keys(sum))sum[k]+=row[k];
    console.log(lat,tier,row.n,row.points,row.gaps,row.big,row.worst.toFixed(2),row.tilt.toFixed(2),row.small,row.airborne);
  }
}
console.log(sum);
assert(sum.n>100);
assert.equal(sum.gaps,0);
assert(sum.small>1000);
assert.equal(sum.airborne,0);
