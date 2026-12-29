// 实岛 WebGL 石面专项。冻结太阳、季节和试验相机；移动生成中心，比较同一取景框里的变化。
import * as T from 'three';
import { Geography } from '../src/world/data.js';
import manifest from '../src/generated/manifest.js';
import graph from '../src/generated/roads.js';
import events from '../src/generated/events.js';
import { Ground } from '../src/world/ground.js';
import { Jobs } from '../src/world/jobs.js';
import { Roads } from '../src/world/roads.js';
import { prepareSettlements } from '../src/world/settlement-data.js';
import { climate } from '../src/world/climate.js';
import { surfaceField } from '../src/world/surface-field.js';
import { clipmapGeometry } from '../src/world/landscape.js';
import { gridHeight, ringExtent } from '../src/world/terrain-grid.js';
import { nearGround } from '../src/world/near-ground.js';
import { photoTextures } from '../src/world/photo-textures.js';
import { roadCars } from '../src/world/road-cars.js';

import { cameraRange } from '../src/world/camera-fade.js';
import { project, convergence } from '../src/world/projection.js';
import garage from '../src/generated/garage.js';
import { makeSpec } from '../src/drive/specs.js';
import { chaseView } from '../src/view/chase.js';

function finish(work) {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}
const jobs = new Jobs(), geo = new Geography(manifest,jobs), roads = new Roads();
function drain() { while (jobs.queue.length) jobs.run(1e6); }
jobs.wake = () => queueMicrotask(drain);
async function idle() {
  while (geo.pending.size || jobs.queue.length) {
    drain();
    await new Promise(resolve => setTimeout(resolve, 15));
  }
}
const gl = new T.WebGLRenderer({ preserveDrawingBuffer: true });
const ridge = location.search.includes('ridge');
gl.setSize(...(ridge ? [1152,556] : [720,360]));
const scene = new T.Scene(), camera = new T.PerspectiveCamera(53,gl.domElement.width/gl.domElement.height,.22,62000);
scene.background = new T.Color(.52,.65,.76);
const field = finish(surfaceField());
const env = climate(field,new T.Vector3(),new T.DirectionalLight(), new T.HemisphereLight());
const photos = await photoTextures();
await photos.change('high');
Object.assign(env.u, photos.u, {
  sunVisibilityMap: { value: field },
  sunVisibilityGrid: { value: new T.Vector4(1e5,1e5,1.,0.) },
});
env.setSeason('summer');
env.setTime(16);
env.setWeather('clear');
env.u.seconds.value = 27;
env.u.windTravel.value = 8.7;
await geo.start(()=>{},null);
finish(roads.build(graph, events.events));
const ground = new Ground(geo,roads,jobs);
finish(prepareSettlements(ground));
roadCars(env.u);
const detail = nearGround(scene,ground,env,jobs);
// 用实际米格地形三角网做遮挡。收窄测试到四类地表物，避免云影和光晕干扰。
const mat = new T.MeshLambertMaterial({ color: 0x666458 });
const lamp = new T.DirectionalLight(0xfff4dc,1.65);
lamp.position.set(-10,12,3);
scene.add(lamp,new T.HemisphereLight(0xcde2fa,0x7e745d,1.5));
const groundPlane=new T.PlaneGeometry(288,288,288,288).rotateX(-Math.PI/2);
function ringFloor(cx,cy,tier) {
  const half=tier===0?12:32;
  const g=finish(clipmapGeometry(half)), a=g.attributes.position;
  // 只铺到第一圈覆盖所有可见岩丘的地形环。
  let i=0;
  for(;i<a.count;i++){
    const s=a.getZ(i);
    if(s>16)break;
    const radius=ringExtent(s,half)*s;
    const coord=(c,index)=>{
      const center=Math.round(c/(2*s))*2*s;
      return Math.max(center-radius,Math.min(center+radius,(Math.round(c/s)+index)*s));
    };
    const x=coord(cx,a.getX(i)),y=coord(cy,a.getY(i));
    a.setXYZ(i,x-Math.round(cx),gridHeight(ground,x,y,cx,cy,s,half),Math.round(cy)-y);
  }
  const end=g.index.array.findIndex(v=>v>=i);
  g.setIndex(new T.BufferAttribute(g.index.array.slice(0,end),1));
  g.setAttribute('position', new T.BufferAttribute(a.array.slice(0,i*3),3));
  g.computeVertexNormals();return g;
}
const floor = new T.Mesh(groundPlane,mat);
scene.add(floor);
const probes = {
  lava: [337598.67,391048.79,.896905,.442225],
  field: [529285.41,354875.16,.99452,.104528],
  rock: [474270.43,463574.42,.1569,.98761],
  sand: [497825.51,321936.63,-.74896,.66262],
  gravel: [547874.88,455786.27,.9563,-.29237],
  glass: [496015.5,386592.8,.8,.6],
};
// 保留和正式追车相同的跟车距离、镜头和透视。这里不模拟悬挂、车身和前景遮挡。
function chaseAt(id,x,y,ox,oy,h,ux,uy) {
  const g = garage[id], spec = makeSpec(id,g.hubs);
  const heading = Math.atan2(ux,uy);
  const car = {
    id,x,y,h,lift:0,pitch:0,roll:0,heading,speed:0,eye:g.eye,eyeLift:g.lift,body:new T.Group(),
    core:{spec,wheels:[{left:true,load:5},{left:false,load:5}],
      tel:{hit:0,impact:0,heading:Math.PI-heading,contacts:[],beta:0,vLat:0}},
  };
  car.body.rotation.set(0,Math.PI-heading,0,'YXZ');
  const chase = chaseView(ground,()=>[[],[]]);
  chase.step(car.core);
  camera.fov = chase.update(camera,car,ox,oy,1/60,{mode:'chase',snap:true,far:1,shake:1});
  camera.updateProjectionMatrix();
  cameraRange.value = Math.max(3,Math.hypot(camera.position.x-x+ox,camera.position.z+y-oy)-1.5);
}
const viewpoints = {
  R03:[63.972292,-22.364606,51.748967], R15:[63.972292,-22.364606,51.748967],
  west:[63.98445141,-22.31838312,60.7465], field:[63.697,-18.408,84],
};
function ridgePose(id) {
  const [lat,lon,bearing] = viewpoints[id];
  const heading = (bearing-convergence(lon))*Math.PI/180;
  env.setTime(id==='R15'?16:15);
  env.setWeather(id==='R15'?'clear':'cloudy');
  env.setSeason(id==='R15'?'autumn':'summer');
  return [...project(lat,lon),Math.sin(heading),Math.cos(heading)];
}
const passes = m => {
  const a = m.geometry.attributes;
  return !!(a.rockTrait || a.lavaTrait || a.gravelSeed || a.bladeWidth ||
    m.material.vertexShader.includes('shade=fract(instanceMatrix') || a.tone && m.material.vertexShader.includes('float sway=sin(seconds*2.1'));
};
// 在车尾两侧去掉低频明暗，检查横向错开四像素后是否仍成片重复。
function mossGrid(pixels) {
  const w=gl.domElement.width;
  const luma=k=>.2126*pixels[k]+.7152*pixels[k+1]+.0722*pixels[k+2];
  const detail=k=>luma(k)-.25*(luma(k-4)+luma(k+4)+luma(k-4*w)+luma(k+4*w));
  return [[45,174],[865,1086]].map(([x0,x1])=>{
    let ab=0,aa=0,bb=0,n=0;
    for(let y=11;y<81;y++)for(let x=x0;x<x1-4;x++) {
      const k=(y*w+x)*4, a=detail(k), b=detail(k+16);
      aa+=a*a;bb+=b*b;ab+=a*b;n++;
    }
    return {rms:Math.sqrt(aa/n),repeat:ab/Math.sqrt(aa*bb)};
  });
}
window.probe = async (id, tier, record, travel, contact) => {
  const [sx,sy,ux,uy] = ridge ? ridgePose(id) : probes[id];
  const carId=id==='R15'?'super':'D', body=garage[carId];
  const ox = Math.round(sx/1024)*1024, oy = Math.round(sy/1024)*1024;
  geo.stream(sx,sy);
  await idle();
  ground.update(sx,sy);
  env.update(0,sx,sy);
  env.u.detailLevel.value = tier;
  await idle();
  if (ridge) {
    floor.geometry.dispose();
    floor.geometry=ringFloor(sx,sy,tier);
  } else {
    const p = groundPlane.attributes.position;
    for (let i=0;i<p.count;++i) {
      const z = ground.height(Math.round(sx)+p.getX(i),Math.round(sy)-p.getZ(i));
      p.setY(i,z);
    }
    groundPlane.computeVertexNormals();
    groundPlane.computeBoundingSphere();
    p.needsUpdate = true;
  }
  floor.position.set(Math.round(sx)-ox,0,oy-Math.round(sy));
  const pixels = new Uint8Array(gl.domElement.width*gl.domElement.height*4), stats=[];
  let prev;
  const frames = ridge ? [0,1,2] : travel ? Array.from({length: 31},(_,i)=>i) : [0,1,2,3,4,5,6,7,8,12,17,18,19,24,27,32];
  const context = gl.getContext();
  for (const frame of frames) {
    const i = ridge ? 0 : frame;
    const x = sx + i*ux, y = sy + i*uy;
    const cx = travel || ridge ? x : sx+ux*10, cy = travel || ridge ? y : sy+uy*10;
    const h = ground.height(cx,cy);
    camera.position.set(cx-ox-5.7*ux,h+2.85,oy-cy+5.7*uy);
    camera.lookAt(cx-ox+7*ux,h+.85,oy-cy-7*uy);
    if (ridge) chaseAt(carId,x,y,ox,oy,h,ux,uy);
    camera.updateMatrixWorld();
    const shift = !travel && i===2 ? 1024 : 0;
    detail.update(x,y,ox+shift,oy+shift,tier,true);
    await idle();
    detail.update(x,y,ox+shift,oy+shift,tier,true);
    if (shift) {
      camera.position.x -= shift; camera.position.z += shift;
      floor.position.x -= shift; floor.position.z += shift;
    }
    env.u.nearCar.value[0].set(x-ox-shift,ground.height(x,y),oy+shift-y,+contact);
    env.u.nearWay.value[0].set(ux,uy,ridge ? body.width*.46 : .87,ridge ? body.length*.5 : 2.08);
    env.u.underCar.value.set(0,0,0,1);
    detail.cull(camera);
    const suppressed = [];
    let count=0;
    scene.traverseVisible(m => {
      if (!m.isInstancedMesh) return;
      const far = m.geometry.attributes.lavaTrait && m.material.uniforms.band.value.x>0;
      if (!passes(m) || ridge && (frame===1 && far || frame===2 && !far)) { m.visible = false; suppressed.push(m); }
      else count += m.count;
    });
    if (!frame) {
      // 先等资源解码，再从已完全显示的表面开始。首帧灰占位图不参与位移测试。
      const textures = new Set();
      scene.traverseVisible(m=>{
        if (!m.geometry?.attributes.lavaTrait) return;
        for(const key of ['rockMap','mossMap']) textures.add(m.material.uniforms[key]);
      });
      if (textures.size) {
        const ready = await Promise.all([...textures].map(t=>t.load()));
        if (!ready.every(Boolean)) throw Error('地表贴图未能解码');
        await new Promise(resolve=>setTimeout(resolve,380));
        detail.update(x,y,ox,oy,tier,true);
      }
    }
    gl.render(scene,camera);
    context.readPixels(0,0,gl.domElement.width,gl.domElement.height,context.RGBA,context.UNSIGNED_BYTE,pixels);
    const error=context.getError();
    if(error!==context.NO_ERROR)throw Error('WebGL '+error+' '+id+' '+tier+' '+i);
    if (context.isContextLost() || pixels[3]!==255 || !pixels.some((v,k)=>k%4!==3 && v>48)) throw Error('空画面 '+id+' '+tier+' '+i);
    let changed=0, total=0, peak=0;
    if (prev) for(let k=0;k<pixels.length;k+=4) {
      const diff = Math.max(Math.abs(pixels[k]-prev[k]), Math.abs(pixels[k+1]-prev[k+1]), Math.abs(pixels[k+2]-prev[k+2]));
      if (diff>28) changed++;
      total += diff;
      peak = Math.max(peak,diff);
    }
    prev = pixels.slice();
    stats.push({i:frame,count,changed,peak,mean:+(total*4/pixels.length).toFixed(3),triangles:gl.info.render.triangles});
    if (ridge && contact && id==='field' && !frame) stats[0].moss=mossGrid(pixels);
    if (record) await window.writeFrame(id+'-'+tier+'-'+String(frame).padStart(2,'0'),gl.domElement.toDataURL('image/png'));
    suppressed.forEach(m => {m.visible = true;});
    if (shift) {
      floor.position.x += shift; floor.position.z -= shift;
    }
  }
  return stats;
};
