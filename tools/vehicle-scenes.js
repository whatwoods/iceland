// 实车的内核、车库解码、大气表和车身程序。固定机位隔离车漆、车灯和玻璃的变化。
import * as T from 'three';
import { loadCar, carGeometry } from '../src/fleet.js';
import { Vehicle } from '../src/vehicle.js';
import { climate } from '../src/world/climate.js';
import { surfaceField } from '../src/world/surface-field.js';
import { carReflection } from '../src/world/car-reflection.js';

const run = it => { let r; do r = it.next(); while (!r.done); return r.value; };
const ground = {
  contact: (x,y,h,o) => Object.assign(o,{ h:0, hit:null }),
  height: () => 0, geo:{type:()=>4,waterDepth:()=>0},
};
const W=832,H=440, gl = new T.WebGLRenderer({ preserveDrawingBuffer:true, antialias:true });
gl.setSize(W,H);
gl.shadowMap.enabled = true;
gl.shadowMap.type = T.BasicShadowMap;
const scene = new T.Scene(), camera = new T.PerspectiveCamera(36,W/H,.04,220);
const sun = new T.Vector3(), light = new T.DirectionalLight(0xffe0ae, 2.1), ambient = new T.HemisphereLight();
light.castShadow = true;
Object.assign(light.shadow.camera, { top:5, bottom:-5, right:5, left:-5, near:.1, far:32 });
light.shadow.mapSize.set(1024,1024);
light.shadow.bias = -.0004; light.shadow.normalBias = .018;
scene.add(light,light.target,ambient);
const field = run(surfaceField()), env = climate(field,sun,light,ambient);
function data(v) {
  const tex = new T.DataTexture(new Uint8Array([v,v,v,255]),1,1);
  tex.needsUpdate = true;
  return {value:tex};
}
const stage = new T.Group(), probe = carReflection(gl,scene,[stage,light,ambient]);
const cloud = await new T.TextureLoader().loadAsync('./tex/cloud-preview.webp');
cloud.flipY = false; cloud.format = T.RedFormat; cloud.wrapS = cloud.wrapT = T.RepeatWrapping;
Object.assign(env.u, probe.uniforms, {carHorizon:data(15),cloudPhoto:{value:cloud},sunVisibilityMap:data(255),sunVisibilityGrid:{value:new T.Vector4()}});
const floor = new T.Mesh(new T.PlaneGeometry(60,60),new T.MeshStandardMaterial({color:0x48484b,roughness:.91}));
floor.receiveShadow=true;floor.rotation.x=-Math.PI/2;
stage.add(floor);
for (let i=-4; i<=4; i++) for (const s of [-1,1]) {
  const b = new T.Mesh(new T.BoxGeometry(2.4, i%2 ? 2 : 4, 2.4),new T.MeshLambertMaterial({color:i%2 ? 0x313533 : 0x697583}));
  b.position.set(7*s,.2,i*3.5);
  b.layers.enable(1);stage.add(b);
}
floor.layers.enable(1);
scene.add(stage);

window.vehicleTest = async (id,tests) => {
  const model = run(carGeometry(await loadCar(id)));
  const v = new Vehicle(ground,model,id,env);
  scene.add(v.body);
  v.customize({});
  v.odometer(185);
  v.heading = Math.PI; v.h = 0; v.pitch = v.roll = 0;
  v.travel.fill(0);
  const frames = [], unlit = {};
  for (const name of tests) {
    const low=name.startsWith('low'), night=name.includes('night'), wet=name.includes('wet'), brake=name.includes('brake'), front=name.includes('front');
    v.setLowDetail(low);
    env.setSeason(night?'autumn':'summer');
    env.setTime(night?0:name.includes('sunset')?21:15);
    env.setWeather(wet?'rain':'clear');
    env.update(0,411000,401000);
    light.position.copy(env.u.keyDir.value).multiplyScalar(15);
    gl.setClearColor(night?0x101523:wet?0x858e98:0x9cbbdf,1);
    const reverse=name.endsWith('-reverse');
    v.core.controls.reverse=reverse;
    v.draw(0,0,0);
    if (!v.reverseLamp || v.reverseLamp.visible!==reverse) throw Error('倒车灯挡位不符 '+id);
    v.finish.wetBody.value = wet ? 1 : 0;
    v.finish.dirt.value = name.includes('mud') ? .9 : 0;
    v.finish.brakeLamp.value = brake?1:0;
    const length = Math.max(model.wheels[0].z - model.wheels[2].z + 1.6,4);
    // 从实车长宽取景，低矮跑车也要能看见车灯，不让尾翼和车尾出框。
    const back = name.includes('back') || name.startsWith('night') || name.startsWith('low');
    camera.position.set(length*(back?.04:.82),length*(back?.32:.42),length*(front?1.17:-1.19));
    camera.lookAt(0,model.eye[1]*.86,0);
    camera.updateMatrixWorld();
    probe.update(v.body,!low,true);
    gl.render(scene,camera);
    const ctx = gl.getContext();
    let units = 0;
    for(const { program } of gl.info.programs) {
      let count=0;
      for(let i=0; i<ctx.getProgramParameter(program,ctx.ACTIVE_UNIFORMS);i++) {
        const item = ctx.getActiveUniform(program,i);
        if([ctx.SAMPLER_2D,ctx.SAMPLER_CUBE,ctx.SAMPLER_2D_ARRAY,ctx.SAMPLER_2D_SHADOW].includes(item.type)) count += item.size;
      }
      units = Math.max(units,count);
    }
    let red = 0, brightness = 0, left = 0, right = 0;
    if (night || low) {
      const pixels = new Uint8Array(W*H*4);
      ctx.readPixels(0,0,W,H,ctx.RGBA,ctx.UNSIGNED_BYTE,pixels);
      // 灯亮时红色通道可能已饱和。比较同机位同一像素的亮度，限于红区。
      const phase = night ? 'night' : 'low';
      if (!brake && !reverse) unlit[phase]=pixels;
      const base=unlit[phase];
      for(let k=0;k<pixels.length;k+=4) {
        const r=pixels[k], g=pixels[k+1], b=pixels[k+2];
        if (brake && base && r>g+18 && r>b+20)
          red+=Math.max(0,r+g+b-base[k]-base[k+1]-base[k+2]);
        if (reverse && base && g>base[k+1]+28 && b>base[k+2]+28) {
          if ((k/4)%W<W/2) left++; else right++;
        }
        brightness+=r+g+b;
      }
    }
    frames.push({name, red, left, right, brightness, pic:gl.domElement.toDataURL('image/webp',.94), error:ctx.getError(), units, calls:gl.info.render.calls, faces:gl.info.render.triangles});
  }
  scene.remove(v.body);
  v.body.traverse(o=>o.material?.dispose());
  v.plateTex.dispose(); v.plate.geometry.dispose();
  for (const geo of [...Object.values(model.geo),...Object.values(model.wheelGeo)]) geo.dispose();
  return frames;
};

// 让实车匀速驶过纯色平面，排除路面纹理本身随里程变化的干扰。
window.continuity = async () => {
  const { createPost } = await import('../src/render/index.js');
  const { shadowGLSL } = await import('../src/world/climate.js');
  const { alignShadow, townShadow } = await import('../src/world/town-shadow.js');
  const { wetMirror } = await import('../src/world/wet-mirror.js');
  const v = new Vehicle(ground,run(carGeometry(await loadCar('D'))),'D',env);
  v.customize({});
  v.heading=Math.PI; v.h=0; v.travel.fill(0);
  v.body.traverse(o => o.layers.enable(4));
  stage.visible=false;
  gl.setSize(576,320);
  gl.shadowMap.autoUpdate=false;
  Object.assign(light.shadow.camera,{left:-34,right:34,top:34,bottom:-34,near:.25,far:200});
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.mapSize.set(768,768);
  const eye=new T.PerspectiveCamera(54,576/320,.22,62000), post=createPost(gl), ctx=gl.getContext();
  env.setTime(15); env.setWeather('clear'); env.update(0,411000,401000);
  const u=env.u, dir=u.keyDir.value.set(.45,.67,.5).normalize();
  const road=new T.Mesh(new T.PlaneGeometry(80,140).rotateX(-Math.PI/2),new T.ShaderMaterial({
    uniforms:u,
    vertexShader:'varying vec3 p; void main(){p=position;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}',
    fragmentShader:shadowGLSL+'varying vec3 p; void main(){gl_FragColor=vec4(vec3(.06+.14*castVisibility(p)),1.);}',
  }));
  scene.add(v.body,road);
  const draw=townShadow(gl,scene,{root:stage,hasBuildings:true,revision:0},u);
  const pixels=new Uint8Array(154*69*4), prev=pixels.slice(), results=[];
  for (const tier of [0,1,2]) {
    gl.shadowMap.enabled=tier>0;
    v.setLowDetail(!tier);
    u.nearShadow.value=+(tier>0);
    post.setTier({on:tier>0,taa:tier===2,samples:tier===1?4:0,bloom:3,pixels:Infinity});
    post.carBox(v); post.reset();
    let changes=0, contrast=255;
    for (let i=0;i<13;i++) {
      v.y=-i*29/30;
      v.draw(0,0,0);
      const at=v.body.position;
      alignShadow(light.target.position,at,dir,light.shadow.camera,768);
      light.position.copy(light.target.position).addScaledVector(dir,90);
      gl.shadowMap.needsUpdate=!!tier&&i%2===0;
      u.shadowDepth.value=light.shadow.map?.depthTexture||null;
      eye.position.set(0,2.83,at.z-7.3);
      eye.lookAt(0,1.5,at.z+.5); eye.updateMatrixWorld();
      draw(v,0,0,tier===2&&i>=6);
      post.render(scene,eye,v.body,{dt:1/30,time:0,daylight:u.daylight.value});
      ctx.readPixels(225,8,154,69,ctx.RGBA,ctx.UNSIGNED_BYTE,pixels);
      if (i>=5) {
        let lo=255,hi=0;
        for(let k=1;k<pixels.length;k+=4) {
          lo=Math.min(lo,pixels[k]); hi=Math.max(hi,pixels[k]);
          if(Math.abs(pixels[k]-prev[k])>14) changes++;
        }
        contrast=Math.min(contrast,hi-lo);
      }
      prev.set(pixels);
    }
    results.push({tier,changes:changes/8,contrast});
  }
  Object.assign(u,{ origin:{value:new T.Vector2()}, roadMirror:{value:null}, roadPlane:{value:new T.Vector4()},
    roadMatrix:{value:new T.Matrix4()}, roadMirrorOn:{value:0}, lakeMirror:{value:null}, reflecting:{value:false}, mirrorHeight:{value:0} });
  const wet=wetMirror(gl,scene,u,u,road);
  wet(eye,{h:0,tx:0,tz:1,slope:0},0,v.body.position.z,true,2,420,true);
  const rt=u.roadMirror.value.renderTarget, values=new Float32Array(rt.width*rt.height*4);
  gl.setRenderTarget(rt);
  ctx.readPixels(0,0,rt.width,rt.height,ctx.RGBA,ctx.FLOAT,values);
  gl.setRenderTarget(null);
  let visible=0, bad=0;
  for(let i=0;i<values.length;i+=4) {
    if(values[i+3]>.5) visible++;
    if(!Number.isFinite(values[i]+values[i+1]+values[i+2]+values[i+3])||values[i+3]>1.001) bad++;
  }
  // 座舱隐藏的雨刷和外壳也必须参与车影。改悬挂时轮轴相对车身改变，缓存要失效。
  v.setInside({group:new T.Group(),turn(){}});
  const detail=v.panels.detail, render=gl.renderBufferDirect;
  const shadows=[];
  gl.renderBufferDirect=function(camera,scene,g,m,object) {
    if(object===detail && m.isMeshDepthMaterial) shadows.push(Math.min(g.index.count,g.drawRange.count));
    return render.apply(this,arguments);
  };
  try {
    for (const lift of [0,0,.11]) {
      v.lift=lift;
      v.wiperSound=1;
      v.draw(0,0,0);
      draw(v,0,0,true);
    }
  } finally { gl.renderBufferDirect=render; }
  return {results,visible,bad,shadows,full:detail.geometry.index.count,inside:detail.geometry.drawRange.count,error:ctx.getError()};
};
