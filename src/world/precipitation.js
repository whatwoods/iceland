import { windowRain } from './window-rain.js';
import { outputGLSL } from '../render/scene-color.js';
import * as T from 'three';
import { lampGLSL } from './lamps.js';
import { bowMesh, shaftMesh } from '../game/roam-world.js';
import { surfaceWind } from './climate.js';

export function precipitation(scene, climate) {
  const count = 1300;
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
  g.setIndex([0,1,2, 0,2,3]);
  const seeds = new Float32Array(count * 3);
  let seed = 113;
  for (let i = 0; i < seeds.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    seeds[i] = seed / 4294967296;
  }
  g.setAttribute('drop', new T.InstancedBufferAttribute(seeds, 3));
  const u = {
    ...climate.u,
    anchor: { value: new T.Vector3() },
    worldOrigin: { value: new T.Vector3() },
    eyeVelocity: { value: new T.Vector3() },
    gust: { value: new T.Vector3() },
    windOffset: { value: new T.Vector2() },
    sandOffset: { value: new T.Vector2() },
    viewport: { value: new T.Vector2() },
    groundH: { value: 0 },
  };
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    uniforms: u,
    transparent: true,
    // 透明度累加到一以上，时间抗锯齿据此少用历史，雨雪才不会被抹掉。
    blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    vertexShader: lampGLSL + `attribute vec3 drop;varying vec3 glint;
      uniform vec3 anchor,worldOrigin,eyeVelocity,gust;
      uniform vec2 viewport,windOffset,sandOffset;
      uniform float seconds,rain,flakes,sand,groundH,daylight;
      varying float kind, opacity;
      varying vec2 uvDrop;
      void main(){
        // 天气交接时按固定种子逐粒更换。少量残雪不会挡掉整场雨。
        float intensity=rain+flakes+sand;
        float phase=fract(dot(drop,vec3(31.7,19.2,27.8)))*intensity;
        bool snow=phase<flakes, dust=!snow&&phase<flakes+sand;
        kind=snow?1.:dust?2.:0.;
        // 三分之一的雨雪分布在近处的第二层，车灯前也能看到从远及近的速度差。
        // 近层边长为远层的一半，循环时两层可以共用同一风程。
        bool inner=!dust&&gl_InstanceID%3==0;
        vec3 extent=inner?vec3(21.,11.,21.):vec3(42.,dust?4.:19.,42.);
        vec2 wind=dust?gust.xz*2.95:gust.xz;
        vec3 velocity=vec3(wind.x,dust?.12:snow?-.84-1.12*drop.x:-12.-5.*drop.z,wind.y);
        vec2 shift=dust?sandOffset:windOffset;
        vec3 drift=vec3(shift.x,velocity.y*seconds,shift.y);
        if(snow){
          // 大雪片下落更快，细雪更容易侧飘。雨雪拖尾沿各自位移的导数伸展。
          float sway=.80-.44*drop.x;
          vec2 rate=vec2(.57+.49*drop.y,.43+.46*drop.z);
          vec2 flutter=seconds*rate+drop.zx*vec2(50.,31.);
          drift.xz+=vec2(sin(flutter.x),cos(flutter.y))*sway;
          velocity.xz+=vec2(cos(flutter.x),-sin(flutter.y))*sway*rate;
        }else if(!dust){
          float gustPhase=seconds*2.1+drop.x*37.+drop.z*5.;
          drift.xz+=vec2(-.07,.15)*sin(gustPhase);
          velocity.xz+=vec2(-.07,.15)*2.1*cos(gustPhase);
        }
        vec3 eye=anchor; eye.y=dust?groundH+1.6:eye.y+(inner?1.5:3.);
        vec3 q=eye+(fract(drop+(drift-eye-mod(worldOrigin,extent))/extent+.5)-.5)*extent;
        vec4 view=viewMatrix*vec4(q,1.), clip=projectionMatrix*view;
        float depth=max(.2,-view.z);
        vec3 motion=mat3(viewMatrix)*(velocity-eyeVelocity)*.016;
        vec4 prior=projectionMatrix*vec4(view.xyz-motion,1.);
        vec2 delta=(clip.xy/max(.2,clip.w)-prior.xy/max(.2,prior.w))*.5*viewport;
        float travel=length(delta), scale=viewport.y*projectionMatrix[1][1]*.5/depth;
        vec2 axis=travel>.001?delta/travel:vec2(0.,-1.);
        float width=dust?clamp(scale*.26,1.,20.):snow?clamp(scale*(.013+.012*drop.x*drop.x),.85,5.):clamp(.55+.0024*scale,.55,1.3);
        float halfLength=width+clamp(travel*.5,0.,dust?17.:snow?3.:16.);
        vec2 offset=axis*position.y*halfLength+vec2(-axis.y,axis.x)*width*position.x;
        gl_Position=clip;
        gl_Position.xy+=2.*offset/viewport*clip.w;
        uvDrop=position.xy;
        float edge=smoothstep(.52,2.5,depth)*(1.-smoothstep(.37,.5,length(q.xz-eye.xz)/extent.x));
        edge*=1.-smoothstep(.37,.5,abs(q.y-eye.y)/extent.y);
        // 快门内走得越远，能量越分散，迎面长雨丝不能变成不透明的条带。
        if(!snow&&!dust)edge*=1.-.38*smoothstep(11.,34.,travel);
        opacity=edge*intensity*(.42+.58*daylight)*(dust?.10:snow?.85:.28+.28*drop.x);
        vec3 rel=q-headP;float r2=dot(rel,rel);
        float lit=headK.x>.002?beamLobe(rel*inversesqrt(r2+.01))*headAtt(r2)*(snow?620.:260.):0.;
        glint=vec3(1.,.93,.80)*min(1.4,lit);
        if(!dust)opacity=max(opacity,edge*intensity*min(.95,lit));
      }`,
    fragmentShader: outputGLSL + `uniform float daylight;varying vec3 glint;varying float kind, opacity; varying vec2 uvDrop;
      void main(){
        float radial=dot(uvDrop,uvDrop);
        float mask=kind>1.5?exp(-2.7*radial)*(1.-smoothstep(.7,1.,radial)):
          kind>.5?1.-smoothstep(.18,1.,radial):
          (1.-smoothstep(.08,.88+.12*uvDrop.y,abs(uvDrop.x)))*(1.-smoothstep(.53,1.,abs(uvDrop.y)))*(1.+.30*uvDrop.y);
        gl_FragColor=vec4(finishColor((kind>1.5?vec3(.61,.53,.40):vec3(.81,.86,.90))*(.30+.70*daylight),glint),pow(min(1.,mask*opacity),mix(1.,1.35,linearOutput)));
      }`,
  }));
  mesh.onBeforeRender = (renderer) => {
    const size = renderer.getRenderTarget() ?? renderer.domElement;
    u.viewport.value.set(size.width, size.height);
  };
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  scene.add(mesh);
  let drops, shafts, bow;
  const opening = new T.Vector3(), look = new T.Vector3();
  const smooth = T.MathUtils.smoothstep;
  function addSky(make) {
    const effect = make(climate);
    effect.mesh.frustumCulled = false;
    effect.mesh.material.forceSinglePass = true;
    scene.add(effect.mesh);
    return effect;
  }
  const last = new T.Vector3(), current = new T.Vector3(), velocity = new T.Vector3();
  return (camera, car, tier, on, ox, oy, dt, snap) => {
    mesh.visible = on && !car.hit?.s.edge.attr[5] && u.rain.value + u.flakes.value + u.sand.value > .015;
    current.set(camera.position.x + ox, camera.position.y, camera.position.z - oy);
    // 只在退雨的短窗口出现，路面还湿，云已经打开，远处仍有雨滴。
    const rain = u.rain.value;
    let light = 0, arc = 0, facing = 0;
    if (mesh.visible && rain < .62 && u.wetness.value > rain && u.sand.value < .01 && u.flakes.value < .01 && u.cloud.value < .62) {
      const sun = u.sun.value;
      light = smooth(u.wetness.value - rain, .06, .23) * smooth(rain, .02, .15) *
        (1 - smooth(u.cloud.value, .42, .62)) * smooth(sun.y, .045, .16);
      // 直出画布时加法混合发生在显示色空间，同样的能量会过亮。
      if (!u.linearOutput.value) light *= .18;
      // 主虹半径 42°，太阳升高后弧顶逐渐落到地平线下。
      facing = camera.getWorldDirection(look).dot(sun);
      arc = facing < .7 ? light * (1 - smooth(sun.y, .42, .66)) : 0;
      if (arc > 0 && !bow) {
        bow = addSky(bowMesh);
        // 普通阵雨只画主虹。把路遇的 37–56° 带收至 37–43°，省去外侧透明像素。
        const uv = bow.mesh.geometry.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * (6 / 19));
      }
      if (light > 0) {
        shafts ||= addSky(shaftMesh);
        // 光束落点固定在世界里，车经过时不跟着相机转动。
        if (!shafts.u.glow.value || snap) {
          opening.set(current.x + 2450 * sun.x + 650 * sun.z, car.h, current.z + 2450 * sun.z - 650 * sun.x);
        }
        shafts.mesh.position.set(opening.x - ox, opening.y, opening.z + oy);
      }
    }
    if (shafts) {
      shafts.mesh.visible = light > 0 && facing > -.7;
      shafts.u.glow.value = 2.24 * light;
    }
    if (bow) {
      bow.mesh.visible = arc > 0;
      bow.u.glow.value = 1.41 * arc;
    }
    if (!snap && dt > .001 && current.distanceToSquared(last) < 100) {
      velocity.subVectors(current, last).multiplyScalar(1 / dt).clampLength(0, 95);
      u.eyeVelocity.value.lerp(velocity, 1 - Math.exp(-dt * 18));
    } else u.eyeVelocity.value.set(0, 0, 0);
    last.copy(current);
    if (mesh.visible || drops) surfaceWind(u.wind.value, u.gust.value);
    if (drops || (mesh.visible && tier && car.inside && u.rain.value > .015)) {
      (drops ||= windowRain(scene, u))(car, tier, on, dt, snap);
    }
    if (!mesh.visible) return;
    u.anchor.value.copy(camera.position);
    u.worldOrigin.value.set(ox, 0, -oy);
    // 位移由风速积分给出。把当前风速乘总时长，几分钟后换天气时连整场雨都会跳位。
    const offset = .25 * u.windTravel.value;
    u.windOffset.value.set(offset % 42, (.45 * offset) % 42);
    u.sandOffset.value.set((2.95 * offset) % 42, (.45 * 2.95 * offset) % 42);
    u.groundH.value = car.h;
    g.instanceCount = [260, 640, count][tier];
  };
}
