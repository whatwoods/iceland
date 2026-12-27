// 从已同步的真实路网导出一号路轮廓和十三处路面落点，供旅途、证书和车机使用。
import fs from 'node:fs';
import assert from 'node:assert/strict';
import manifest from '../src/generated/manifest.js';
import graph from '../src/generated/roads.js';
import { Roads } from '../src/world/roads.js';
import { shortest, trip } from '../src/world/navigation.js';
import { encodeLine } from '../src/world/line-codec.js';
import { points, ringStep } from '../src/game/ring.js';
import { ringRoad, ringSection, planRing, renewRing, validKm, nextStation, completedStops, stationNames } from '../src/game/ring-road.js';

const roads = new Roads();
for(const _ of roads.build(graph)) {}
const {stops,route}=ringRoad(roads);
assert.equal(stops.length,stationNames.length);
const [west,,,north]=manifest.bounds;
const path=[], xy=(x,y)=>[Math.round((x-west)/400), Math.round((north-y)/400)];
for(const [i,s] of stops.entries()) {
  assert.equal(s.s.edge.attr[0],'1');
  assert(s.d<3200,i+' 离大路太远');
}
for(const d of [1,-1]){
  let length=0;
  for(const [i,a] of stops.entries()){
    const j=(i+d+points.length)%points.length;
    const r={last:i,dir:d,mask:1<<i};
    assert.equal(nextStation(r,a),j);
    const leg=ringSection(roads,r,a), expected=shortest(route,a,stops[j]);
    assert(Math.abs(leg.length-expected.length)<2,i+' 站里程不符');
    assert.equal(leg.ringTarget,j);
    length+=leg.length;
    for(const {s,b} of leg.parts){
      assert.equal(s.edge.attr[0],'1');
      if(d===-1)continue;
      const [x,y]=xy(s.x+s.dx*b,s.y+s.dy*b);
      const last=path.at(-1);
      if(!last||Math.hypot(last[0]-x,last[1]-y)>=1.9)path.push([x,y]);
    }
    const home=ringSection(roads,{x:a.x,y:a.y,last:j,dir:d,mask:completedStops},stops[j]);
    assert.equal(home.ringTarget,-1);
    const {s,b}=home.parts.at(-1);
    assert(Math.hypot(s.x+s.dx*b-a.x,s.y+s.dy*b-a.y)<3);
  }
  assert(length>1300000&&length<1340000);
  console.log(d===1?'沿南岸向东':'沿西岸向北',(length/1000).toFixed(2),'公里');
}
const line=JSON.stringify(encodeLine(path));
const file=new URL('../src/generated/ring-map.js',import.meta.url);
const text='// 由 tools/ring-road-check.mjs --write 从一号公路中心线生成，坐标每格 400 米。\nexport default '+line+';\n';
if(process.argv.includes('--write'))fs.writeFileSync(file,text);
assert.equal(fs.readFileSync(file,'utf8'),text,'一号公路轮廓需要更新');
console.log('主路、单行、返程和站点核对通过',line.length,'字节');

// 使用游戏的逐站换线逻辑跑完整圈。模拟沿线前进，不能跳到站点或预置任何印章。
function drive(p,leg,renew=true) {
  for (const part of leg.parts) {
    const {s,a,b,len}=part;
    const n=Math.ceil(len/25);
    for(let k=1;k<=n;k++) {
      const t=a+(b-a)*k/n;
      const car={x:s.x+s.dx*t,y:s.y+s.dy*t, hit:{s,t}};
      leg.progress=part.start+len*k/n;
      ringStep(p,car,len/n/1000,len/n/25,1720000000000);
      if(p.certificate || (renew && renewRing(p.ring,car,leg)))return car;
    }
  }
  const {s,b}=leg.parts.at(-1);
  return {x:s.x+s.dx*b,y:s.y+s.dy*b};
}
function full(p,car,d,expectPatch=false) {
  let patches=0;
  const history=[];
  for(let i=0;i<19&&!p.certificate;i++) {
    const leg=planRing(roads,p.ring,car,d);
    history.push([leg.ringTarget,leg.ringPatch,Math.round(leg.length),Math.round(validKm(p.ring))]);
    if(leg.ringPatch!=null)patches++;
    assert(leg.length>0,'导航空线 '+JSON.stringify(history));
    car=drive(p,leg);
  }
  assert(p.certificate,'未发证 '+JSON.stringify(history));
  assert.equal(patches>0,expectPatch,JSON.stringify(history));
}
for(const d of [1,-1]) {
  for (const [i,s] of stops.entries()) {
    const raw={};
    const depart=planRing(roads,null,s,d);
    assert.equal(depart.ringTarget,(i+d+points.length)%points.length,'原地选路未指向下一站');
    assert(depart.length>10000,'原地选路后出现空路线');
    const start=drive(raw,depart);
    assert(raw.ring && (raw.ring.mask&(1<<i)),i+' 起点未登记');
    assert.equal(raw.ring.dir,d,'起点方向不符 '+i);
    full(raw,start,d);
    const p={};
    ringStep(p,{...s,hit:s},.001,.04,1720000000000);
    assert.equal(p.ring.last,i);
    full(p,s,d);
  }
  const p={};
  let car=stops[0];
  for(let i=0;i<points.length;i++) {
    const j=((i+1)*d+points.length)%points.length;
    drive(p,trip(roads,[car,stops[j]]),false);
    car=stops[j];
  }
  assert.equal(p.ring.mask,completedStops);
  assert(validKm(p.ring)<1150);
  full(p,car,d,true);
}
console.log('原地选路 26 圈、行驶中自动换站 26 圈、抄近道补走 2 圈均已领证');
