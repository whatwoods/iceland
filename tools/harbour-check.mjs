// node tools/harbour-check.mjs。逐港加载真实岸线、地标两档和实例船队。
import assert from 'node:assert/strict';
import { Scene, BufferGeometry, Matrix4, MeshBasicMaterial, Sphere, Vector3, Vector2 } from 'three';
import { world } from './drive/island.mjs';
const { sites } = await import('../src/world/landmarks.js');
const { architecture } = await import('../src/world/site-buildings.js');
const { LandmarkMesh } = await import('../src/world/site-mesh.js');
const { harbours, inHarbour, townDry, fishStores, basinWater, waterline, quayBase, gangway, loadingDepth, quayProfile } = await import('../src/world/harbours.js');
const { fleetAt, fittingsEnd } = await import('../src/world/harbour-boats.js');
const { geo, ground, roads, focus } = await world();
// 直接用地标的投影方式反查门前、装卸台和每段栈桥。不靠渲染图估读高程。
const {default: scans}=await import('../src/generated/relief.json');
async function scan(id){
 const rel=geo.relief;
 const patch=scans.find(p=>p.name===(id==='reykjavik-harbour'?'harpa':id));
 rel.wanted=patch;
 rel.active=null;
 rel.region.value.z=0;
 rel.coastal.value=false;
 geo.version++;
 if(!patch)return;
 const file={name:'relief-'+patch.name+'.png',w:patch.size,h:patch.size,sx:0,sy:0};
 await geo.pixels(file,data=>{
  for(const _ of rel.install(patch,file,null,{format:'RGBA',data})){}
 });
}
const { siteRows } = await import('../src/world/site-solids.js');
// 实例换批时，船壳、窗和主桅的所有属性必须逐顶点相同。小件在换批前已经收完。
function compareHulls(fleet) {
  for(let i=0;i<fleet.group.children.length;i+=2) {
    const [close,far]=fleet.group.children.slice(i,i+2).map(m=>m.geometry);
    const fixed=g=>{
      const rows=[];
      for (const j of g.index.array) {
        const a=g.attributes;
        if(a.boatFit.getW(j)>.5)continue;
        for(const k of ['position','normal','surface','color'])rows.push(a[k].getX(j),a[k].getY(j),a[k].getZ(j));
      }
      return rows;
    };
    assert.deepEqual(fixed(close),fixed(far),'远近船模公共几何');
    assert(close.attributes.boatFit.array.every(Number.isFinite));
    assert(close.index.count>far.index.count);
    assert(!far.attributes.boatFit.array.some(Boolean));
  }
}
function follow(h,fleet,total) {
  const buffer=new Matrix4(), hull=new Sphere();
  let previous=null, changes=0, frames=0;
  for(let f=0;f<=680;f++) {
    const x=h.x-530+Math.min(f,680-f)*2.8, y=h.y-33+Math.sin(.028*f)*56;
    fleet.update(x,y);
    const next=new Map();
    for(const [i,mesh] of fleet.group.children.entries()) if(mesh.visible) {
      assert(mesh.frustumCulled && mesh.boundingSphere);
      const focus=mesh.material.uniforms.fleetFocus.value;
      assert(focus.x===x&&focus.y===-y);
      for(let j=0;j<mesh.count;j++) {
        mesh.getMatrixAt(j,buffer);
        hull.copy(mesh.geometry.boundingSphere).applyMatrix4(buffer);
        const batch=mesh.boundingSphere;
        assert(hull.center.distanceTo(batch.center)+hull.radius<=batch.radius+1e-6,'换批后有船超出裁剪范围');
        const e=buffer.elements, key=e[12]+','+e[14];
        const d=Math.hypot(e[12]-x,e[14]+y);
        if(i%2===1)assert(d>=fittingsEnd,'近处小件未送去绘制');
        if(previous){
          const old=previous.get(key);
          assert(old&&old.style===(i>>1));
          if(i!==old.index){
            assert(Math.min(d,old.d)>=fittingsEnd,'小件在过渡区缺失');
            changes++;
          }
        }
        next.set(key,{d,style:i>>1,index:i});
      }
    }
    assert.equal(next.size,total);
    previous=next; frames++;
  }
  assert(changes>0);
  console.log('船队往返',frames,'帧',changes,'次换批');
}
function waterProbe(h) {
  const p=geo.port;
  assert(p && p.n<=200 && p.step===2);
  const cells=new Map();
  const height=(x,y)=>{
    const k=x*1048576+y;
    if(!cells.has(k))cells.set(k,ground.height(x,y));
    return cells.get(k);
  };
  let worst=0,count=0,maxDeck=-Infinity,keel=Infinity,far=Infinity,lines=0;
  const insidePier=(x,y)=>h.piers.some(([[ax,ay],[bx,by]])=>{
    const dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy);
    const east=x-h.x-ax,north=y-h.y-ay;
    const along=(east*dx+north*dy)/len,across=(north*dx-east*dy)/len;
    return along>=0 && along<=len && Math.abs(across)<=1.6;
  });
  const sample=(x,y)=>{
    const d=p.step, u=(x-p.x)/d,v=(y-p.y)/d;
    far=Math.min(far,u,v,p.n-u,p.n-v);
    const i=Math.floor(u),j=Math.floor(v),e=p.x+i*d,n=p.y+j*d;
    const a=u-i,b=v-j,up=a+b>1;
    const east=height(e+d,n),north=height(e,n+d);
    return up ? (a+b-1)*height(e+d,n+d)+(1-b)*east+(1-a)*north : (1-a-b)*height(e,n)+a*east+b*north;
  };
  return {
    boat(M,{position,boatFit}){
      // 直接看实际船模两舷的最下缘，必须包含艏尖和艉板，避免只验中段漏掉翘出水面的船头。
      const sections=new Map(),point=new Vector3();
      let anchors=0;
      for(let i=0;i<position.count;i++){
        const x=position.getX(i),z=position.getZ(i),fit=boatFit.getW(i);
        point.fromBufferAttribute(position,i).applyMatrix4(M);
        if(fit===2){
          assert(insidePier(point.x,-point.z),'首缆落点离开码头');
          anchors++;
        }
        if(fit||!z)continue;
        const key=x+','+Math.sign(z), section=sections.get(key)||{x};
        if(!section.low || point.y<section.low.y)section.low=point.clone();
        if(!section.outer || Math.abs(z)>section.width){section.outer=point.clone();section.width=Math.abs(z);}
        sections.set(key,section);
      }
      if(anchors){assert.equal(anchors,4);lines+=2;}
      const sides=[...sections.values()].filter(s=>s.low.y<waterline+.1);
      assert(sides.filter(s=>s.x===4.5).length===2&&sides.filter(s=>s.x===-4.5).length===2);
      for(const {low,outer} of sides){
        const level=sample(low.x,-low.z);
        maxDeck=Math.max(maxDeck,sample(outer.x,-outer.z)-outer.y);
        keel=Math.min(keel,level-low.y);
        worst=Math.max(worst,Math.abs(level-waterline));
        count++;
      }
    },
    end(){
      console.log('船舷',count,'采样，最小甲板净高',(-maxDeck).toFixed(3),'最浅吃水',keel.toFixed(3),'最大水面高差',worst.toFixed(3),'格数',p.n,'首缆',lines);
      assert(far>4 && maxDeck<0 && keel>.12 && lines>0);
    }
  };
}
function quayCheck(s,h) {
  let floor=Infinity, margin=Infinity, probes=0;
  const {rise,paths}=quayProfile(s.id,geo);
  const sheds=rise ? fishStores(s.id) : [];
  const boxes=siteRows.filter(row=>row[5]===s.id);
  assert.equal(boxes.length,sheds.length*2);
  const xy=(u,v)=>[s.x+s.cs*u+s.sn*v,s.y+s.sn*u-s.cs*v];
  for(const [i,[x,z,w,d]] of sheds.entries()) {
    const top=quayBase+.94+rise[i], front=z+d/2;
    const [a,b,width,depth]=boxes[sheds.length+i];
    const [e,n]=xy(x,front+loadingDepth*.5);
    assert(Math.hypot(e-a,n-b)<.001 && Math.abs(width*.92-(w-.4))<.001 && Math.abs(depth*.92-loadingDepth)<.001);
    for(let k=0;k<=w*5;k++)for(let j=0;j<=7;j++) {
      const p=xy(x-w/2+k/5,front+j*.2);
      assert(geo.waterDepth(...p)<=.025,s.id+' 鱼仓 '+i+' 台前有水 '+p);
      floor=Math.min(floor,top-ground.height(...p));
      probes++;
    }
  }
  const ends=new Map(h.piers.map(([a])=>[a.join(),1.4]));
  for(const path of paths) {
    const [a,b,profile]=path;
    for(const [end,y] of [[a,profile[0][1]],[b,profile.at(-1)[1]]]) {
      if(ends.has(end.join()))assert.equal(y,ends.get(end.join()),'引桥接口高差');
      ends.set(end.join(),y);
    }
    const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    let prev=0,last=profile[0][1];
    for(const [t0,t1,h0,h1] of gangway(path)) {
      assert(t1>t0 && Math.abs(t0-prev)<1e-6 && Math.abs(last-h0)<=.18);
      const count=Math.ceil((t1-t0)*length*4);
      for(let j=0;j<=count;j++) for(const side of [-1.85,-.925,0,.925,1.85]) {
        const t=t0+(t1-t0)*j/count, top=h0+(h1-h0)*j/count;
        const x=h.x+a[0]+t*dx-side*dy/length, y=h.y+a[1]+t*dy+side*dx/length;
        const gap=top-ground.height(x,y);
        margin=Math.min(margin,gap);
        assert(gap>=.015,s.id+' 引桥 '+a+' '+t+' 两侧 '+side+' 高差 '+gap);
        probes++;
      }
      prev=t1;last=h1;
    }
    assert(Math.abs(prev-1)<1e-6 && Math.abs(last-profile.at(-1)[1])<=.18);
  }
  if(sheds.length)assert(floor>.25,s.id+' 装卸台被埋 '+floor);
  if(probes)console.log('岸边检查',s.id,probes,'装卸台余高',sheds.length ? floor.toFixed(3) : '-','引桥余高',margin.toFixed(3));
}
// 使用运行时网格选择，按 terrainVertex 的顶点位置另算静态三角面。
// 只给未使用的色图提供尺寸，地形、路床、岸线和港池高程来自真岛。
const { landscape }=await import('../src/world/landscape.js');
const { plantingHeight }=await import('../src/world/near-ground.js');
const { cellStep, gridHeight }=await import('../src/world/terrain-grid.js');
const emptyMap={value:{image:{width:1,height:1}}}, detailLevel={value:1};
const land=landscape(new Scene(),geo,ground,{u:{terrainAO:emptyMap,photoResponse:emptyMap,detailLevel}},new BufferGeometry());
function surface(x,y,ox,oy,step,vertex) {
  const a=ox+Math.floor((x-ox)/step)*step, b=oy+Math.floor((y-oy)/step)*step;
  const u=(x-a)/step, v=(y-b)/step, east=vertex(a+step,b), north=vertex(a,b+step);
  return u+v>1 ? (u+v-1)*vertex(a+step,b+step)+(1-v)*east+(1-u)*north
    : (1-u-v)*vertex(a,b)+u*east+v*north;
}
async function portTerrain(id) {
  const p=geo.port, span=p.n*p.step, samples=[], previous=new Map();
  const area=scans.find(q=>q.name===(id==='reykjavik-harbour'?'harpa':id));
  if(area && !process.argv.includes('--base'))assert.equal(geo.relief.active,area);
  assert(!(p.x%2 || p.y%2),'港池两米格没有与地形环对齐');
  const edge=(x,y)=>Math.min(x-p.x,y-p.y,p.x+span-x,p.y+span-y);
  // 四边、对角线两侧、满权重顶点，以及港池以外的城区高程片。
  for(let j=0;j<16;j++) {
    const a=(j+.375)*span/16;
    for(const e of [-1,0,.5,1.9375,2.625,4.375,6.875,8.625]) {
      samples.push([p.x+e,p.y+a],[p.x+span-e,p.y+a],[p.x+a,p.y+e],[p.x+a,p.y+span-e]);
    }
    for(let i=0;i<16;i++) {
      const x=p.x+2*Math.floor(i*p.n/16), y=p.y+2*Math.floor(j*p.n/16);
      samples.push([x,y],[x+.5,y+.5],[x+1.25,y+1.5]);
      if(area)samples.push([area.x+40*i+12.5,area.y+40*j+13.5]);
    }
  }
  let roots=0, measured=0, seam=0, jump=0, count=0, drift=0, sink=0, vertices=0;
  for(const d of [0,p.n-2,940,1145,1349.9375,1350,1350.0625]) {
    const cx=p.cx+d, cy=p.cy;
    await focus(cx,cy);
    for(const half of [12,32]) {
      detailLevel.value=half===12?0:2;
      land.lowDetail(half===12);
      const u=land.uniforms;
      u.ringHalf.value=half;
      land.update(cx,cy,cx,cy,0);
      const visible=land.patch.visible, blend=visible?u.patchBlend.value:0;
      assert.equal(visible,d<1350,id+' 港湾卸载后不应回切城区网格');
      assert.equal(u.patchVisible.value,visible);
      const t=Math.max(0,Math.min(1,(d-940)/410));
      assert(Math.abs(blend-(1-3*t*t+2*t*t*t))<1e-8);
      if(visible) {
        assert.deepEqual(u.patchRegion.value.toArray(),[p.x,p.y,p.n+1,2]);
        assert.equal(land.patch.geometry.index.count,p.n*p.n*6);
      }
      const ring=(x,y)=>{
        const step=cellStep(x,y,cx,cy,half);
        return surface(x,y,0,0,step,(a,b)=>gridHeight(ground,a,b,cx,cy,step,half));
      };
      const vertex=(x,y)=>{
        const f=Math.max(0,Math.min(1,edge(x,y)/8)), w=blend*f*f*(3-2*f);
        return w===1 ? ground.height(x,y) : (1-w)*ring(x,y)+w*ground.height(x,y);
      };
      const last=previous.get(half), now=[];
      for(const [x,y] of samples) {
        const dist=edge(x,y), terrain=ring(x,y), root=plantingHeight(ground,x,y,cx,cy,half);
        const fine=visible && dist>=0 ? surface(x,y,p.x,p.y,2,vertex) : terrain;
        const drawn=dist>0 ? fine : terrain;
        roots=Math.max(roots,Math.abs(drawn-root));
        if(dist===0 && !(x%2 || y%2))seam=Math.max(seam,Math.abs(fine-terrain));
        if(dist>=8 && blend===1 && !(x%2 || y%2)) {
          measured=Math.max(measured,Math.abs(drawn-ground.height(x,y)));
          vertices++;
        }
        // underPatch 在边缘保留两米重叠，底层比细网格高时单列潜在埋深。
        if(dist>0 && dist<=2 && Math.hypot(x-cx,y-cy)<150)sink=Math.max(sink,terrain-root);
        if(d===1349.9375)drift=Math.max(drift,Math.abs(terrain-drawn));
        if(d>=1350)jump=Math.max(jump,Math.abs(drawn-last[now.length]));
        now.push(drawn);
        count++;
      }
      previous.set(half,now);
    }
  }
  console.log('靠港地形',id,count,'采样', {roots,measured,seam,drift,jump,sink});
  assert(vertices>0 && roots<1e-6 && measured<1e-6 && seam<1e-6);
  assert(drift<1e-5 && jump<.01);
}

const list=sites.filter(s=>s.id.endsWith('-harbour'));
assert.deepEqual(list.map(s=>s.id).sort(), Object.keys(harbours).sort());
const run = it => {let r; do r=it.next();while(!r.done);return r.value;};
let total=0,errors=[];
for (const s of list) {
  if(!process.argv.includes('--base'))await scan(s.id);
  await focus(s.x,s.y);
  const h=harbours[s.id];
  assert.ok(inHarbour(h.x,h.y),s.id);
  quayCheck(s,h);
  const mat=new MeshBasicMaterial(), fleet=fleetAt(s.id,mat);
  mat.uniforms={fleetFocus:{value:new Vector2()}};
  compareHulls(fleet);
  const probe=waterProbe(h);
  let count,wet=0,under=0,low=Infinity,bad=0,waterGap=0;
  function verify(x,y,label) {
    const wet=geo.type(x,y)===0;
    const deep=geo.waterDepth(x,y)>0;
    const dry=townDry(x,y);
    const d=roads.nearest(x,y,50)?.d??50;
    const gap=Math.abs(ground.height(x,y)-waterline);
    const basin=basinWater(x,y);
    if(!deep||dry||d<5||!inHarbour(x,y)||!wet||basin<.99||gap>.09) {
      errors.push([s.id,label,[x-h.x,y-h.y].map(Math.round).join(','),wet,deep,dry,d.toFixed(1),basin.toFixed(2),gap.toFixed(2)]);
    }
    waterGap=Math.max(waterGap,gap);
    return {wet,dry,deep,d};
  }
  for(const [i,ship] of [h.schooner,h.ferry].entries()){
    if(!ship)continue;
    const [a,b]=ship, dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
    for (let t=0;t<=1;t+=.125)for(const side of [-1,0,1]){
      const u=side*(i===0?3:4.3)/len;
      verify(h.x+a[0]+t*dx-u*dy,h.y+a[1]+t*dy+u*dx,i===0?'帆船':'渡轮');
    }
  }
  for (const near of [true,false]) {
    const m=new LandmarkMesh();
    run(architecture(m,s,near,()=>0,geo));
    const g=run(m.build());
    const position=g.getAttribute('position');
    assert.ok(position.count>0&&position.array.every(Number.isFinite));
    assert.ok(g.index.array.every(i=>i<position.count));
    const triangles=g.index.count/3;
    let active=0,n=0,boats=0;
    fleet.update(s.x+(near?0:640),s.y);
    for(const mesh of fleet.group.children) {
      if(!mesh.visible)continue;
      assert.ok(mesh.count>0 && mesh.count<=mesh.instanceMatrix.count);
      active++;
      boats+=mesh.geometry.index.count/3*mesh.count;
      for(let i=0;i<mesh.count;i++) {
        const M=new Matrix4();
        mesh.getMatrixAt(i,M);n++;
        if(near)probe.boat(M,mesh.geometry.attributes);
        assert.ok(M.elements.every(Number.isFinite));
        // 首、尾、中心和舷侧。车道和镇区干地不能与新增的浮船相交。
        if(near) for(const [dx,dz] of [[0,0],[-4,0],[4,0],[0,-1.5],[0,1.5]]) {
          const p=new Vector3(dx,0,dz).applyMatrix4(M), x=p.x, y=-p.z;
          const {d,wet:sea,deep,dry}=verify(x,y,'渔船');
          low=Math.min(low,d);
          if (sea)wet++;
          if(deep)under++;
          if(dry||!inHarbour(x,y)||d<5)bad++;
        }
      }
    }
    assert(n>0 && active<=8 && triangles+boats<200000, s.id);
    if(near) count=n;
    else assert.equal(n,count);
    console.log(s.id,near?'近':'远','船',n,'批次',1+active,'三角',triangles+boats);
    g.dispose();
  }
  console.log('船体采样',count*5,'海格',wet,'水深',under,'离路',low.toFixed(1),'冲突',bad,'水线偏差',waterGap.toFixed(3));
  total+=count;
  probe.end();
  follow(h,fleet,count);
  fleet.dispose();mat.dispose();
  await portTerrain(s.id);
}
console.log(list.length,'处港口，',total,'条渔船');
if(errors.length)console.log(errors.slice(0,12).map(a=>a.join(' ')).join('\n'));
assert.equal(errors.length,0);
