// node tools/stapi-check.mjs。海拱须在近、远两档都贯通，两岸落地且看得到海面。
import assert from 'node:assert/strict';
import { world } from './drive/island.mjs';
import * as T from 'three';
const { sites } = await import('../src/world/landmarks.js');
const { default: all }=await import('../src/generated/relief.json');
const { LandmarkMesh }=await import('../src/world/site-mesh.js');
const { stapiArch }=await import('../src/world/coast-rocks.js');
const { geo, ground, roads, focus }=await world();
const site=sites.find(s=>s.id==='gatklettur'), patch=all.find(p=>p.name===site.id);
const {x,y,sn,cs}=site;
const rel=geo.relief;
rel.wanted=patch;
const file={name:'relief-'+patch.name+'.png',w:patch.size,h:patch.size,sx:0,sy:0};
await geo.pixels(file, data=>{
  for(const _ of rel.install(patch,file,null,{format:'RGBA',data})) {}
});
await focus(x,y);
assert.equal(rel.active,patch);
const at=(u,v)=>[x+u*cs+v*sn,y+u*sn-v*cs];
let n=0,dry=0,wrong=0,high=0;
for(let i=-5;i<=4;i++)for(let j=-35;j<=12;j++){
  const p=at(i,j);
  n++;
  high=Math.max(high,Math.abs(ground.height(...p)));
  if(geo.type(...p)!==0)wrong++;
  if(geo.waterDepth(...p)<.12)dry++;
  assert(!roads.nearest(...p,20));
}
console.log('拱下至外海', {n,dry,wrong,high});
for(const fine of [false,true]){
  const data=new LandmarkMesh();
  stapiArch(data,fine);
  const iter=data.build();
  let z;do{z=iter.next();}while(!z.done);
  const g=z.value;
  assert(g.attributes.position.array.every(Number.isFinite));
  const mat=new T.MeshBasicMaterial({side:T.DoubleSide}),m=new T.Mesh(g,mat);
  const ray=new T.Raycaster();
  const blocked=(x,y)=>{
    ray.set(new T.Vector3(x,y,20),new T.Vector3(0,0,-1));
    return ray.intersectObject(m).length>0;
  };
  const apertures=[];
  for(const [x,y] of [[-.7,4],[-3,3],[2,3],[11.1,6.65]]){
    let points=0;
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)if(!blocked(x+i*.12,y+j*.12))points++;
    apertures.push(points);
  }
  console.log(fine?'近':'远','面数',g.index.count/3,'洞口',apertures);
  for(const x of [-13,-9,7,14])for(const y of [.1,1,3])assert(blocked(x,y),x+','+y);
  assert(blocked(0,11),'拱顶');
  assert(apertures.every(x=>x>=20));
  assert.ok(g.index.count/3<(fine?30000:7200));
  g.dispose();mat.dispose();
}
assert.equal(dry,0);
assert.equal(wrong,0);
assert(high<.14);
