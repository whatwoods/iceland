// 港里的小渔船：几种船形各做细模和远模，按实例摆在浮码头两侧。
import * as T from 'three';
import { SiteMesh, finish as f } from './site-mesh.js';
import { harbours, quayBase, waterline } from './harbours.js';

// 顶点色写成品红的面吃实例色（腰线或整个彩色船身），见 landmarks.js 的顶点着色器。
const paint = 0xff00ff;
const hullWhite = 0xe8e7df, deck = 0x9a9c94, glass = 0x26333a, steel = 0xb9bebd, rubber = 0x1e2021, orange = 0xd9601f;
const stripes = [0xb3362b, 0x24507e, 0x2c6a4c, 0xd59a22, 0x26292c, 0x2f86a8, 0x8a2a3a];

// 船长 9 米、船首朝 +x，水线在 y=0。
const styles = [
  { hull: hullWhite, band: paint, house: [1.0, 2.6, 1.9, 1.35], mast: 3.6 },
  { hull: paint, band: hullWhite, house: [-1.9, 2.2, 1.8, 1.45], mast: 3.0 },
  { hull: hullWhite, band: paint, house: [-1.0, 3.0, 2.1, 1.15], mast: 2.6 },
  { hull: hullWhite, band: paint, house: [-.4, 1.0, 1.0, .7], mast: 0 },
];

// 船身和主桅保留同一套顶点，只有护舷、栏杆等小件按自己的中心逐渐收起。
// 收至一点后才从实例队列退出，背景和倒影共用同一进度。
class Hull extends SiteMesh {
  fittings=[];
  part(fn,args,x,y,z) {
    const start=this.positions.length/3;
    super[fn](...args);
    for(let i=start;i<this.positions.length/3;i++)this.fittings[i]=[x,y,z,1];
  }
  box(...args) {
    const [x,y,z,,height]=args;
    if(this.fine)this.part('box',args,x,y+.5*height,z);
    else super.box(...args);
  }
  rings(...args) {
    const [x,y,z]=args;
    this.part('rings',args,x,y+.32,z);
  }
  line(...args) { this.part('grid',args,...args[2](.5,.5)); }
  // 两根首缆的端点压在栈桥面上。桥面高度不随单船缩放。
  mooring(side) {
    const start=this.positions.length/3;
    this.line(2,1,(u,v)=>[3.94+1.74*u,1.34-.045*Math.sin(u*Math.PI)+.035*v,side*(.32+.48*u)],0xb5a889);
    for(let i=0;i<6;i++)this.fittings[start+i][3]=1+i%3*.5;
  }
  geometry() {
    const g=super.geometry(), anchor=new T.BufferAttribute(new Float32Array(g.attributes.position.count*4),4);
    this.fittings.forEach((q,i)=>anchor.setXYZW(i,...q));
    g.setAttribute('boatFit',anchor);
    return g;
  }
}

export const fittingsEnd=170;
export const boatDetailGLSL=`
#ifdef USE_INSTANCING_COLOR
 attribute vec4 boatFit;
 uniform vec2 fleetFocus;
#endif`;
export const boatFoldGLSL=`
 if(boatFit.w>.5){
   if(boatFit.w>1.){
     float height=${quayBase+1.06-waterline}/instanceMatrix[1].y;
     q.y+=(height-1.34)*(boatFit.w-1.);
   }
   float dist=length(instanceMatrix[3].xz-fleetFocus);
   float w=smoothstep(96.,${fittingsEnd}.,dist);
   q=mix(q,boatFit.xyz,w);
   if(w>=1.){gl_Position=vec4(2.,2.,2.,1.);return;}
 }`;

function boatGeometry(style, fine) {
  const m = new Hull(), { hull, band, house: [hx, long, wide, tall], mast } = style;
  const L = 9, B = 3;
  const beam = (t) => (B / 2) * (t > .5 ? Math.max(.02, 1 - ((t - .5) / .5) ** 2) : 1 - .12 * ((.5 - t) / .5) ** 2);
  const sheer = (t) => .5 * t * t * t;
  const n = 8;
  // 每层共用上、下缘的弧升和宽度。吃水线保持水平，船首不能随舷缘一起抬离水面。
  const courses = [
    [-.26,0,.70,0x42352e], [.065,0,.83,hull], [.34,.63,.94,band],
    [.56,.76,.98,hull], [.885,1,1.03,0x292f32], [.96,1,1.03,hullWhite],
  ];
  const station=(t,side,[y,k,b])=>[(t-.5)*L,y+sheer(t)*k,side*beam(t)*b];
  for(let j=0;j<courses.length-1;j++){
    const rim=(t,side,v)=>station(t,side,courses[j+v]), color=courses[j][3];
    for(const side of [-1,1])m.grid(n,1,(t,v)=>rim(t,side,v),color);
    for(const t of [0,1])m.grid(1,1,(u,v)=>rim(t,2*u-1,v),color);
  }
  // 舷墙内面收到甲板上。船艏、船尾视角不再透出海面。
  const floor=[.8,1,.98];
  for(const side of [-1,1])m.grid(n,1,(t,v)=>station(t,side,v?courses.at(-1):floor),0x8b908a);
  m.grid(n,1,(t,v)=>station(t,v*2-1,floor),deck);
  // 驾驶舱：白墙、一圈窗、出檐顶。
  const top = .8 + sheer(.5 + hx / L);
  const lower=.8+sheer(.5+(hx-long*.5)/L)-.02;
  m.box(hx, lower, 0, long, top-lower+tall*.45, wide, hullWhite);
  m.box(hx, top + tall * .45, 0, long * .97, tall * .4, wide * .97, glass, f.glass);
  m.box(hx, top + tall * .85, 0, long, tall * .15, wide, hullWhite);
  m.box(hx + .12, top + tall, 0, long + .45, .09, wide + .2, band === paint ? paint : hull);
  if (fine) {
    m.fine=true;
    for (const dx of [-.48, 0, .48]) for (const side of [-1, 1])
      m.box(hx + dx * long, top + tall * .45, side * wide * .49, .09, tall * .4, .06, hullWhite);
    for (const side of [-1, 1]) m.box(hx + long * .49, top + tall * .45, side * wide * .17, .06, tall * .4, .09, hullWhite);
    // 驾驶舱的挡雨眉和窗下压条。
    for(const side of [-1,1]){
      m.line(1,1,(u,v)=>[hx+.10+(u-.5)*(long+.21),top+tall-.055*v,side*(wide*.5+.067)],0x535e63);
      m.line(1,1,(u,v)=>[hx+(u-.5)*long,top+tall*.45-.044*v,side*(wide*.5+.04)],0x57646a);
      m.mooring(side);
    }
    // 护舷。
    for (const t of [.2, .42, .64])
      for (const side of [-1, 1]){
        const x=(t-.5)*L, z=side*(beam(t)+.1);
        const base=.12+sheer(t)*.5;
        // 反光带直接缝进护舷轮廓，避免港口大坐标下两层薄面深度重叠。
        const tint=t>.5?[.85,.38,.12]:[.12,.13,.13];
        m.rings(x,base,z,[[0,.04,.04],[.1,.17,.17],[.36,.17,.17],[.46,.17,.17],[.55,.17,.17],[.66,.04,.04]],5,
          (u,v)=>v===.6?[.80,.80,.72]:tint);
        m.line(1,1,(u,v)=>[x+.032*v,base+.65+u*(.97+sheer(t)-base-.65),z-side*.10*u],0x837962);
      }
    // 船首栏杆。
    for (const side of [-1, 1]) {
      for (const t of [.68, .8, .91]) m.box((t - .5) * L, .8 + sheer(t), side * beam(t) * .92, .04, .55, .04, steel, f.metal);
      m.line(3, 1, (u, v) => {
        const t = .68 + u * .3;
        return [(t - .5) * L, 1.33 + sheer(t) + v * .05, side * beam(t) * .92];
      }, steel, f.metal);
    }
    // 鱼箱、绞缆桩、救生圈。
    m.box(-3.6, .8, .7, .7, .34, .55, 0x2f66a8);
    m.box(-3.5, .8, -.65, .7, .34, .55, orange);
    m.box(3.3, .8 + sheer(.87), 0, .14, .24, .14, rubber);
    // 救生圈固定在舱外，反光布条按四分之一圆间距排列。
    for(const side of [-1,1]){
      m.line(16,1,(u,v)=>{
        const a=u*Math.PI*2, r=(.135+.080*v)*Math.min(1,tall);
        return [hx-long*.28+Math.cos(a)*r,top+tall*.23+Math.sin(a)*r,side*(wide*.5+.048)];
      },(u)=>u*4%1===0?[1,.93,.83]:[.96,.30,.061]);
    }
  }
  if (mast) {
    m.fine=false;
    const foot = top + tall;
    m.box(hx - .2, foot, 0, .09, mast, .09, steel, f.metal);
    m.box(hx - .2, foot + mast * .62, 0, .06, .06, 1.3, steel, f.metal);
    if (fine) {
      m.fine=true;
      m.box(hx + .2, foot + .09, 0, .5, .16, .5, hullWhite);
      for (const side of [-1, 1]) m.box(hx - long * .3, foot, side * wide * .36, .025, 1.7 + side * .35, .025, 0xd9dcda);
      m.box(hx - .2, foot + mast, 0, .14, .12, .14, orange);
      // 尾部的吊杆和缆绳。
      m.box(-3.9, .8, 0, .08, 1.9, .08, steel, f.metal);
      m.line(1, 1, (u, v) => [-3.9 + u * (hx - .2 + 3.9), 2.7 + u * (foot + mast * .9 - 2.7) + v * .025, 0], rubber);
    }
  }
  return m.geometry();
}

// 船头朝码头，一条挨一条。返回相对港中心的 [东, 北]、朝向、船形、长度比例、颜色。
function berthed(h) {
  const out = [];
  let k = 0;
  const line = ([a, b], inner, gap) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ue = (b[0] - a[0]) / len, un = (b[1] - a[1]) / len;
    for (let d = 2.5; d < len - 1.5; d += gap)
      for (const side of [-1, 1]) {
        k++;
        const r = Math.abs(Math.sin(k * 127.1) * 43758.5) % 1, r2 = Math.abs(Math.sin(k * 311.7) * 15731.3) % 1;
        if (r2 < .12) continue;
        const scale = .72 + .42 * r, reach = inner + 4.5 * scale + r2 * .5;
        const e = a[0] + ue * d - un * side * reach, n = a[1] + un * d + ue * side * reach;
        if (h.schooner && n > h.schooner[0][1] - 11 && n < h.schooner[0][1] + 6 &&
          e > h.schooner[1][0] - 9 && e < h.schooner[0][0] + 9) continue;
        // 船首指回码头。
        out.push({ e, n, yaw: Math.atan2(-ue * side, un * side) + (r - .5) * .09, scale,
          style: [0, 1, 2, 0, 3, 1, 2, 3][k % 8], color: stripes[(k * 3 + (k >> 2)) % stripes.length] });
      }
  };
  for (const pier of h.piers) line(pier, 1.7, 3.7);
  for (const berth of h.berths) line(berth, 5.5, 4.1);
  return out;
}

let shapes = null;
/** 一个港的船队；材质用地标的材质。update(x, y) 按车的位置分细模和远模。 */
export function fleetAt(id, material) {
  const h = harbours[id];
  shapes ||= styles.map((style) => [boatGeometry(style, true), boatGeometry(style, false)]);
  const boats = berthed(h), group = new T.Group(), dummy = new T.Object3D(), color = new T.Color();
  const meshes = styles.map((_, s) => [0, 1].map((level) => {
    const count = boats.filter((b) => b.style === s).length;
    const mesh = new T.InstancedMesh(shapes[s][level], material, Math.max(1, count));
    mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 3), 3);
    mesh.count = 0;
    mesh.layers.enable(1);
    mesh.layers.enable(3);
    group.add(mesh);
    return mesh;
  }));
  let lastX=Infinity,lastY=Infinity;
  return {
    group,
    update(x, y) {
      // 同港所有船只用一个观察点算插值。换批留 18 米余量（10 米批次步长加一帧高速位移），跨格不用搬动整支船队。
      material.uniforms?.fleetFocus?.value.set(x,-y);
      if ((x-lastX)**2+(y-lastY)**2<10*10)return;
      lastX=x;lastY=y;
      let changed=false;
      for (const b of boats) {
        const lod=(h.x+b.e-x)**2+(h.y+b.n-y)**2 < (fittingsEnd+18)**2 ? 0 : 1;
        if(b.lod!==lod){b.lod=lod;changed=true;}
      }
      if(!changed)return;
      for (const pair of meshes) for (const mesh of pair) mesh.count = 0;
      for (const b of boats) {
        const px = h.x + b.e, py = h.y + b.n;
        const mesh = meshes[b.style][b.lod];
        dummy.position.set(px, waterline, -py);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.setScalar(b.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(mesh.count, dummy.matrix);
        mesh.setColorAt(mesh.count, color.setHex(b.color));
        mesh.count++;
      }
      for (const pair of meshes)
        for (const mesh of pair) {
          mesh.visible = mesh.count > 0;
          // 换批会改变每批船的分布。重算包围球，让主镜头、后视镜和倒影各自裁剪。
          if (mesh.visible) mesh.computeBoundingSphere();
          mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
        }
    },
    dispose() {
      for (const pair of meshes) for (const mesh of pair) mesh.dispose();
    },
  };
}
