// 用真实追车镜头和车身网格检查里程牌是否被备胎、行李架或保险杠挡住。无需渲染器。
import './drive/hooks.mjs';
import { Group, PerspectiveCamera } from 'three';
import { readFile } from 'node:fs/promises';
import { OX, OY } from '../src/drive/terrain.js';
import { makeSpec } from '../src/drive/specs.js';
import { chaseView } from '../src/view/chase.js';
import { loadCar, carGeometry } from '../src/fleet.js';
import garage from '../src/generated/garage.js';

globalThis.fetch = async (url) => new Response(await readFile(new URL('../public/' + url, import.meta.url)));
function decode(it) {
  let v;
  do v = it.next(); while (!v.done);
  return v.value;
}
const poses = [['chase',0], ['near',0], ['chase',0,true], ['near',28], ['chase',60], ['chase',0,false,true]];
const cameras = id => poses.map(([mode,speed,high,count]) => {
  const c = new PerspectiveCamera(61, 16/9, .22, 62000);
  const car = {
    id, x:OX, y:OY, h:0, speed, lift:0, heading:0, pitch:0, roll:0,
    core:{spec:makeSpec(id,garage[id].hubs), wheels:[{left:true,load:5},{left:false,load:5}],
      tel:{speed,hit:0, impact:0, heading:Math.PI, beta:0, contacts:[], vLat:0}},
    body:new Group(),
  };
  car.body.rotation.y = Math.PI;
  const view=chaseView({height:()=>0},()=>[[],[]]);
  view.step(car.core);
  view.update(c,car,OX,OY,1/60,{mode,high,count,snap:true,shake:1,far:1});
  return car.body.worldToLocal(c.position.clone());
});

// 以车牌中心为原点，局部 +Z 指向车头，牌底在局部 z=0。
// 横向 2mm 一个样本，里程数字的字框来自 number-plate.js 的 192×56 底图。
function coverage(model, [height,z0,tan], eye) {
  const S=500,W=220,H=65, mask=new Uint8Array(W*H), cos=1/Math.sqrt(1+tan*tan);
  const z=z0-.012, ex=eye.x, ey=(eye.y-height+(eye.z-z)*tan)*cos, ez=(eye.z-z-(eye.y-height)*tan)*cos;
  if (ez>=0||!Number.isFinite(ez)) throw Error('追车镜头没有落在车后');
  for(const [name,g] of Object.entries(model.geo)) {
    if (!['paint','detail','brake','lens'].includes(name)) continue;
    const idx=g.index.array,p=g.attributes.position.array,pts=new Float64Array(p.length);
    for(let i=0;i<p.length;i+=3) {
      const v=p[i+1]+model.lift-height,u=p[i+2]-z;
      const d=(u-v*tan)*cos,q=ez/(ez-d);
      pts[i]=W/2+S*(ex+(p[i]-ex)*q)-.5;
      pts[i+1]=H/2+S*(ey+((v+u*tan)*cos-ey)*q)-.5;
      pts[i+2]=d*q;
    }
    for(let i=0;i<idx.length;i+=3) {
      const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+2];
      if(Math.min(pts[a+2],pts[b+2],pts[c+2])>=-.0001) continue;
      const x=pts[a],y=pts[a+1],xx=pts[b]-x,xy=pts[b+1]-y,yx=pts[c]-x,yy=pts[c+1]-y;
      const lo=Math.max(0,Math.ceil(x+Math.min(0,xx,yx))),hi=Math.min(W-1,Math.floor(x+Math.max(0,xx,yx)));
      if(lo>hi) continue;
      const p0=Math.max(0,Math.ceil(y+Math.min(0,xy,yy))),p1=Math.min(H-1,Math.floor(y+Math.max(0,xy,yy)));
      if(p0>p1) continue;
      const det=xx*yy-xy*yx;
      if(Math.abs(det)<1e-7) continue;
      for(let j=p0;j<=p1;j++)for(let k=lo;k<=hi;k++) {
        const r=((k-x)*yy-(j-y)*yx)/det, s=(xx*(j-y)-xy*(k-x))/det;
        if(r<0||s<0||r+s>1) continue;
        if(pts[a+2]*(1-r-s)+pts[b+2]*r+pts[c+2]*s<-.0001) mask[j*W+k]=1;
      }
    }
  }
  let outer=0,inner=0;
  for(let j=0;j<H;j++)for(let k=0;k<W;k++) {
    if(!mask[j*W+k]) continue;
    outer++;
    if(j>=15&&j<51&&k>=11&&k<184)inner++;
  }
  return [inner/(36*173),outer/(W*H)];
}

const requested = process.argv.slice(2).filter(s=>!s.startsWith('--'));
const ids=requested.length?requested:Object.keys(garage);
let worst=0,border=0;
for (const id of ids) {
  const model=decode(carGeometry(await loadCar(id)));
  const eyes=cameras(id), score = pos => eyes.map(e=>coverage(model,pos,e));
  const peak = v=>[0,1].map(k=>Math.max(...v.map(pair=>pair[k])));
  const rates=score(model.plate), [bad,edge]=peak(rates);
  const fmt = v=>(100*v).toFixed(2);
  if(process.argv.includes('--all')||bad||edge>.02)console.log(id,'数字',rates.map(p=>fmt(p[0])).join(' '),'外框',fmt(edge),'位置',model.plate.join(','));
  worst=Math.max(worst,bad);border=Math.max(border,edge);
}
console.log(ids.length+' 台 × '+poses.length+' 组，里程数字最大遮挡 '+(worst*100).toFixed(2)+'%，整牌最大遮挡 '+(border*100).toFixed(2)+'%');
if(worst>.001||border>.03)process.exitCode=1;
