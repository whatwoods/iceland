import { chaseView } from '../src/view/chase.js';
import * as T from 'three';
import { loadCar,carGeometry } from '../src/fleet.js';
import { showCar, seatView } from '../src/car-looks.js';
import { loadCockpit } from '../src/cockpit.js';
import { cars } from '../src/drivetrain.js';
import { makeSpec } from '../src/drive/specs.js';
import { windowRain } from '../src/world/window-rain.js';
import { windshield } from '../src/world/wipers.js';

const width=832, height=414, jobs={add(it){let r;do r=it.next();while(!r.done);return r.value;}};
const scene=new T.Scene();
const gl=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
gl.setSize(width,height); gl.setClearColor(0x95a9b4);
const camera=new T.PerspectiveCamera(54,width/height,.22,62000), view=chaseView();
const sun=new T.DataTexture(new Uint8Array([255,255,255,255]),1,1);
sun.needsUpdate=true;
const u={
  linearOutput:{value:0},daylight:{value:1},rain:{value:.84},
  sunVisibilityMap:{value:sun},sunVisibilityGrid:{value:new T.Vector4()},
  eyeVelocity:{value:new T.Vector3()},gust:{value:new T.Vector3()},
  lampN:{value:0},lampP:{value:Array.from({length:4},()=>new T.Vector4())},
  lampC:{value:Array.from({length:4},()=>new T.Vector4())},
};
const hemi=new T.HemisphereLight(0xf7faff,0xaeada9,1.73);
const sunLight=new T.DirectionalLight(0xffffff,2.4);
sunLight.position.set(-4,7,-5);scene.add(hemi,sunLight);
const rain=windowRain(scene,u);
const blade=scene.getObjectByName('wipers');
const drops=scene.children.find(m=>m.geometry?.getAttribute('sweptAt'));
const pixels=new Uint8Array(width*height*4),buf=pixels.slice();
function read(data) {
  gl.render(scene,camera);
  const raw=gl.getContext();
  raw.readPixels(0,0,width,height,raw.RGBA,raw.UNSIGNED_BYTE,data);
  if(raw.getError()!==raw.NO_ERROR)throw Error('读屏失败');
}
window.testRain=async (id,save)=>{
  const [model,cab]=await Promise.all([loadCar(id).then(f=>jobs.add(carGeometry(f))),loadCockpit(id,jobs,{u})]);
  const visual=showCar(id,model,{color:cars[id].paint});
  const body=visual.children[0],panels={};
  for(const [key,g] of Object.entries(model.geo))panels[key]=body.children.find(o=>o.geometry===g);
  const core={spec:makeSpec(id,model.wheels.map(w=>[w.x,w.y,w.z])),tel:{rpm:3100,gear:3}};
  const car={id,body,panels,eye:model.eye,eyeLift:0,finish:{inside:{value:0}},core,
    x:0,y:0,h:0,lift:model.lift,vx:0,vy:22,vz:0,speed:22};
  seatView(car,cab);cab.turn(.03,core,22);
  scene.add(visual);visual.updateMatrixWorld(true);
  camera.fov=view.update(camera,car,0,0,0,{mode:'cockpit',snap:true});
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  function update(dt=1/60,snap=false,tier=2,on=true){
    rain(car,tier,on,dt,snap);

  }
  const check=(x,info)=>{if(!x)throw Error(id+' '+info);};
  update(0,true);
  check(blade.visible&&drops.visible&&car.wiperSound,'缺少刮片或雨滴');
  const glass=windshield(id,model.eye),contact=drops.geometry.getAttribute('sweptAt');
  const samples=[0,0];
  for(let i=0;i<contact.count;i++)for(let j=0;j<2;j++){
    const t=contact.array[4*i+2*j],k=contact.array[4*i+2*j+1];
    if(k>.5)samples[j]++;
    check(t>=0&&t<=1&&k>=0&&k<=1,`水珠时相 ${i}.${j} t=${t} k=${k} pos=${drops.geometry.getAttribute('point').array.slice(4*i,4*i+4)}`);
  }
  const photos=[],visible=[];
  check(samples.every(n=>n>10),'刮片覆盖不足 '+samples);

  const position=blade.geometry.getAttribute('position');
  let prev=position.array.slice(),step=0;
  for(let i=0;i<120;i++){
    update();
    for(let n=0;n<position.count;n++){
      const x=position.getX(n),y=position.getY(n),z=position.getZ(n);
      check(Math.abs(x)<glass.half+.02&&z-model.eye[2]>.205&&y-model.eye[1]>.41*-1&&y-model.eye[1]<.42,'异常刮臂范围 '+[x,y,z]);
      const d=Math.hypot(x-prev[3*n],y-prev[3*n+1],z-prev[3*n+2]);
      step=Math.max(step,d);
    }
    prev.set(position.array);
    if((save?[0,26,47,70]:[34]).includes(i)){
      blade.visible=false;read(buf);
      blade.visible=true;read(pixels);
      let n=0;
      for(let j=0;j<pixels.length;j+=4) if(Math.abs(pixels[j+1]-buf[j+1])>8)n++;
      visible.push(n);
      if(save)photos.push(gl.domElement.toDataURL('image/webp',.94));
    }
  }
  check(step<.058,'刮片跳变 '+step);
  check(car.wiperSound.count>=2,'未完整往返');
  check(Math.max(...visible)>110,'雨刮未露出 '+visible);
  update(1/60,false,1);check(drops.geometry.instanceCount===360,'均衡档');
  car.hit={s:{edge:{attr:[0,0,0,0,0,1]}}};
  for(let k=0;k<360;k++)update();
  check(!blade.visible&&!drops.visible&&!car.wiperSound,'隧道未停');
  car.hit=null;
  update(0,true);check(blade.visible,'出隧道');
  for(const [tier,on] of [[0,true],[2,false]]){
    update(0,true,tier,on);check(!blade.visible&&!drops.visible&&!car.wiperSound,'未关');
  }
  update(1/60);car.inside=false;update(1/60);
  check(!blade.visible&&!drops.visible&&!car.wiperSound,'车外残留');
  scene.remove(visual);body.remove(cab.group);cab.dispose();
  visual.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});
  return {id,photos,samples,visible,step:Math.round(step*1000)};
};
