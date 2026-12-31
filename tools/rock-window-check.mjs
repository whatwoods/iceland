// node tools/rock-window-check.mjs。跨格、急转、停下、倒车、瓦片更新与传送的可重复测试。
import assert from 'node:assert/strict';
import { rockWindow, surface, overRoadbed } from '../src/world/rock-window.js';
import { Jobs } from '../src/world/jobs.js';

const geom = { version:1, relief:{}, loaded:new Set(), fine:{slots:[],slot:id=>id} };
const scene = new Jobs(), span=3840, tier=96;
const x=101*span+210, y=115*span+480;
const local=101+115*1024;
const keys=[];
const window=rockWindow(1.75,8,'lava0',1,(i,j,t)=>{
  if (i===t.i&&j===t.j) keys.push(t.key);
  return geom.relief.active?.name ?? 131072*i+j;
});
let tick=0;
const advance=(px=x,py=y)=>window.update(px,py,tier,geom,scene,tick+=.04);
const finish=()=>{
  while(scene.queue.length)scene.run(1000);
  assert(window.visible.every(t=>t.ready&&t.items.length===64));
};
const states=()=>new Map(window.visible.map(t=>[t.key,t.items]));
const changed=previous=>window.visible.filter(t=>previous.has(t.key)&&previous.get(t.key)!==t.items).length;
const bump=id=>{geom.loaded.add(id); geom.version++;};

advance();
assert(!window.moving);
finish();
assert(window.visible.every(t=>window.opening(t)===Infinity));
const initial=states(), count=keys.length;
assert.equal(new Set(keys).size,count);
bump(local-1024);
advance(); finish();
assert.equal(keys.length,count);
assert.equal(changed(initial),0);
bump(local);
advance(); finish();
assert.equal(changed(initial),window.visible.length);
const recent=states();
const oldKey=surface(geom,x,y,14);
geom.fine.slots[local]=local;
assert.notEqual(surface(geom,x,y,14),oldKey);
geom.version++;
advance(); finish();
assert.equal(changed(recent),window.visible.length);
const good=states();
let full=0,previous=good;
for(const [a,b] of [[0,1],[0,38],[19,60],[21,49],[15,11],[0,0]]) {
  advance(x+a,y+b); finish();
  assert.equal(changed(previous),0);
  previous=states();
  for(const [id,data] of previous)if(good.has(id))assert.deepEqual(data,good.get(id));
  full+=window.visible.length;
}
// 不在显示范围内的块还没有完成时反复转向，始终只有一个生成器。
for(let i=1;i<=76;i++){
  advance(x+3*i,y+Math.sin(i*.07)*45);
  assert(scene.queue.length<=1);
}
const recentTiles=window.visible.filter(t=>!t.ready);
assert(recentTiles.length>10);
finish();
const newlyShown=recentTiles.find(t=>Math.hypot(t.x-x-228,t.y-y+36)<25);
assert(newlyShown);
assert.equal(window.opening(newlyShown),0);
advance(x+228,y-36);
const first=window.opening(newlyShown);
advance(x+228,y-36);
const stopped=window.opening(newlyShown);
assert(first>0&&stopped>first);
advance(x+226,y-36);
assert(window.opening(newlyShown)>stopped);
advance(x+3600,y+5000);
assert(!window.moving);
finish();
assert(window.visible.every(t=>window.opening(t)===Infinity));
assert(!window.visible.some(t=>good.has(t.key)));
assert(overRoadbed({beds:[{x,y,size:192,step:2}]},x+2,y+300));
assert(!overRoadbed({beds:[{x,y,size:192,step:2}]},x+380,y-1));
console.log('固定地块通过', {first:count,checked:full,backlog:recentTiles.length});

// 只更新刚跨过的 3840 米高程边缘。另一侧已生成的石头和被丢弃的旧生成器分别检查。
const edgeX = 104*span, edgeY=114*span+307;
const edgeID=104+114*1024;
advance(edgeX-62,edgeY);finish();
const previousSurface=states();
bump(edgeID);
advance(edgeX-62,edgeY);
const touched=window.visible.filter(t=>t.x+t.half+80>=edgeX);
assert(touched.length>0 && touched.length<previousSurface.size);
assert.equal(changed(previousSurface),0,'新地形后台准备期间替换了可见块');
finish();
assert.equal(changed(previousSurface),touched.length,'只重做跨地形边缘的格');

// 细地形补丁只重建真正覆盖的格。切换高程时要拒收上一版本已完成一半的块。
const beforeFine=states();
const patch={x:edgeX-22,y:edgeY-18,step:2,size:16,name:'local'};
geom.relief.active=patch;
geom.version++;
advance(edgeX-62,edgeY);
const rebuilding=window.visible.filter(t=>!t.ready);
assert(rebuilding.length>0 && rebuilding.length<20);
const clock=Object.getOwnPropertyDescriptor(performance,'now');
let elapsed=0;
Object.defineProperty(performance,'now',{configurable:true,value:()=>++elapsed});
try {
  assert.equal(scene.queue.length,1);
  assert.equal(scene.queue[0].generator.next().done,false);
  const k=keys.at(-1);
  assert(rebuilding.some(t=>t.key===k));
  geom.relief.active=null;
  geom.version++;
  advance(edgeX-62,edgeY);
  assert.equal(changed(beforeFine),0);
  for(let i=0;i<3;i++)scene.queue[0].generator.next();
  assert.equal(changed(beforeFine),0,'过期的局部高程生成结果不可提交');
  // 生成器恢复前切回原贴片，首尾版本相同也不能接收中间的普通高程。
  geom.relief.active=patch;
  geom.version++;
  advance(edgeX-62,edgeY);
}finally{
  if(clock)Object.defineProperty(performance,'now',clock);
  else delete performance.now;
}
finish();
assert(rebuilding.every(t=>t.items.every(v=>v===patch.name)), '同一地块混入了另一版高程');
assert(window.visible.every(t=>t.items.length===64));
console.log('局部高程通过',{updated:touched.length,local:rebuilding.length,retained:previousSurface.size-touched.length});
