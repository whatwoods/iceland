// node tools/drive/terrain-check.mjs
// 用着色器实际的父格对齐检查被跳过的格子，含镜头转过扇区接缝、后视和俯视。
import assert from 'node:assert/strict';
import * as T from 'three';
import './hooks.mjs';
const { groundFrustum, gridHeight, ringExtent, selectPatch, selectTerrain } = await import('../../src/world/terrain-grid.js');
const { clipmapGeometry, patchGrid } = await import('../../src/world/landscape.js');

function grid(half) {
  const gen = clipmapGeometry(half);
  let r;
  do r = gen.next(); while (!r.done);
  const g = r.value, index = g.index.array, pos = g.attributes.position;
  const seen = new Set();
  let cells = 0, hole = 0;
  for (let s = 1; s <= (half === 12 ? 4096 : 2048); s *= 2) {
    const radius = ringExtent(s,half);
    cells += 4*((radius+1)**2-hole**2);
    hole = radius/2;
  }
  assert.equal(index.length, cells*6);
  for (let k=0;k<index.length;k+=6) {
    const a=index[k], s=pos.getZ(a), b=a+2*ringExtent(s,half)+3;
    assert.ok(!seen.has(a) && pos.getZ(b+1)===s);
    seen.add(a);
    assert.ok(index[k+1]===a+1 && index[k+2]===b && index[k+3]===b && index[k+4]===a+1 && index[k+5]===b+1);
  }
  return g;
}
const eye = new T.PerspectiveCamera(55,2,.2,62000), cone = new T.Vector4();
const ridge = { height: (x,y) => Math.sin(x/231) + Math.cos(y/327) };
for (const half of [12,32]) {
  const g=grid(half), pos=g.attributes.position, index=g.index.array;
  let skipped=0, views=0;
  for (let t=0;t<60;t++) {
    eye.aspect=[1,16/9,2.3][t%3];
    eye.fov=[38,57,90,68,50][t%5];
    eye.rotation.set([-.15,.16,-.52,0,.03,-1.57][t%6], t*2.4, (t%4-1)*.1,'YXZ');
    eye.updateProjectionMatrix();
    eye.projectionMatrix.elements[8]=(t%4-1)*.005;
    eye.updateMatrixWorld();
    const cx=417893.51+71.65*t, cy=379512.49-93.8*t;
    // 细环外边的奇数点应落在粗环两端点的连线上，不能提前开始下一次高程混合。
    for (let s=1; s<(half===12?4096:2048); s*=2) {
      const x=Math.round(cx/(2*s))*2*s, y=Math.round(cy/(2*s))*2*s+ringExtent(s,half)*s;
      const left=gridHeight(ridge,x,y,cx,cy,2*s,half), right=gridHeight(ridge,x+2*s,y,cx,cy,2*s,half);
      const mid=gridHeight(ridge,x+s,y,cx,cy,s,half);
      assert.ok(Math.abs(mid-(left+right)/2)<1e-7,`地形环接缝 half=${half} t=${t} step=${s}`);
    }
    const gap=[0,4,7,12,64][t%5], dx=gap*Math.sin(t), dz=gap*Math.cos(t);
    selectTerrain(g,groundFrustum(eye,cone),gap);
    let end = 0, drawn = 0;
    for (const { start, count } of g.groups) {
      assert.ok(start >= end && count >= 0 && start+count <= index.length);
      assert.ok(!(count%6 || start%6));
      end = start+count;
      drawn += count;
    }
    if(t%6===5) assert.equal(drawn,index.length);
    const coord=(p,i,s)=>{
      const parent=Math.round(p/(2*s))*2*s, r=ringExtent(s,half)*s;
      return Math.min(parent+r,Math.max(parent-r,(Math.round(p/s)+i)*s))-p;
    };
    let group = 0;
    for(let k=0;k<index.length;k+=6) {
      while (group < g.groups.length && k >= g.groups[group].start+g.groups[group].count) group++;
      if (group < g.groups.length && k >= g.groups[group].start) continue;
      const a=index[k], i=pos.getX(a), j=pos.getY(a), s=pos.getZ(a);
      const x=coord(cx,i,s)-dx, X=coord(cx,i+1,s)-dx;
      const z=-coord(cy,j+1,s)-dz, Z=-coord(cy,j,s)-dz;
      const outside=(u,v)=>u*(u>0?X:x)+v*(v>0?Z:z)<-4;
      if(!outside(cone.x,cone.y) && !outside(cone.z,cone.w)) assert.fail(`漏格 half=${half} t=${t} step=${s} (${i},${j})`);
      skipped++;
    }
    views++;
  }
  assert.ok(skipped>index.length/6*views*.30);
  console.log({half,views,skipped});
}

// 局部实测区和港口的中心不随车走，机位故意落在边界内外。
for (const multiDraw of [true, false]) for (const n of [64, 108, 144, 208, 224]) {
  const g = patchGrid(n, multiDraw), index = g.index.array, cells = new Set();
  if (!multiDraw) assert.ok(g.groups.length <= 6);
  const r = new T.Vector4(500000,400000,n+1,n===108?2:10);
  assert.equal(index.length,n*n*6);
  for (let i = 0; i < index.length; i += 6) {
    const a = index[i], b = a+n+1;
    assert.ok(a%(n+1)<n && a<n*(n+1) && !cells.has(a));
    cells.add(a);
    assert.ok(index[i+1]===a+1 && index[i+2]===b && index[i+3]===a+1 && index[i+4]===b+1 && index[i+5]===b);
  }
  let skipped = 0;
  for (let t = 0; t < 40; t++) {
    const x = r.x+n*r.w*(.5+.7*Math.sin(t)), y = r.y+n*r.w*(.5+.63*Math.cos(t*2.5));
    eye.rotation.set(t%7===0?-1.57:-.18,t*.71,.11,'YXZ');
    eye.updateMatrixWorld();
    selectPatch(g,groundFrustum(eye,cone),r,x,y);
    let group = 0;
    for (let i = 0; i < index.length; i += 6) {
      while (group < g.groups.length && i >= g.groups[group].start+g.groups[group].count) group++;
      if (group < g.groups.length && i >= g.groups[group].start) continue;
      const px = r.x+index[i]%(n+1)*r.w-x, pz = y-r.y-Math.floor(index[i]/(n+1))*r.w;
      const outside = (u,v) => u*px+v*pz+(Math.max(0,u)-Math.min(0,v))*r.w <= -4+1e-6;
      assert.ok(outside(cone.x,cone.y) || outside(cone.z,cone.w));
      skipped++;
    }
  }
  assert.ok(skipped>n*n*10);
  console.log({patch:n,multiDraw,views:40,skipped});
}
