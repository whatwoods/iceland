import { outputGLSL } from '../render/scene-color.js';
import * as T from 'three';
import { lampGLSL } from './lamps.js';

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
      uniform vec3 anchor, worldOrigin, eyeVelocity;
      uniform vec2 viewport;
      uniform float seconds,rain,wind,flakes,sand,groundH,daylight;
      varying float kind, opacity;
      varying vec2 uvDrop;
      void main(){
        kind=flakes>.01?1.:sand>.01?2.:0.;
        bool snow=kind==1., dust=kind==2.;
        vec3 extent=vec3(42.,dust?4.:19.,42.);
        vec3 velocity=dust?vec3(6.+5.*wind,.12,2.2):vec3(1.1+2.5*wind,snow?-1.4:-12.-5.*drop.z,.5);
        vec3 drift=velocity*seconds;
        if(snow) drift.xz+=vec2(sin(seconds*.81+drop.z*50.),cos(seconds*.63+drop.x*31.))*.58;
        vec3 eye=anchor; eye.y=dust?groundH+1.6:eye.y+3.;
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
        float edge=smoothstep(.5,2.6,depth)*(1.-smoothstep(16.,22.,length(q.xz-eye.xz)));
        opacity=edge*(.35+.65*daylight)*(dust?sand*.10:snow?flakes*.88:rain*(.27+.26*drop.x));
        vec3 rel=q-headP;float r2=dot(rel,rel);
        float lit=headK.x>.002?beamLobe(rel*inversesqrt(r2+.01))*headAtt(r2)*(snow?620.:260.):0.;
        glint=vec3(1.,.93,.80)*min(1.4,lit);
        opacity=max(opacity,edge*(snow?flakes:rain)*min(.95,lit));
      }`,
    fragmentShader: outputGLSL + `uniform float daylight;varying vec3 glint;varying float kind, opacity; varying vec2 uvDrop;
      void main(){
        float radial=dot(uvDrop,uvDrop);
        float mask=kind>1.5?exp(-2.7*radial)*(1.-smoothstep(.7,1.,radial)):
          kind>.5?1.-smoothstep(.18,1.,radial):
          (1.-smoothstep(.08,1.,abs(uvDrop.x)))*(1.-smoothstep(.53,1.,abs(uvDrop.y)));
        gl_FragColor=vec4(finishColor((kind>1.5?vec3(.61,.53,.40):vec3(.81,.86,.90))*(.30+.70*daylight),glint),pow(mask*opacity,mix(1.,1.35,linearOutput)));
      }`,
  }));
  mesh.onBeforeRender = (renderer) => {
    u.viewport.value.set(renderer.domElement.width, renderer.domElement.height);
  };
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  scene.add(mesh);
  const last = new T.Vector3(), current = new T.Vector3(), velocity = new T.Vector3();
  return (camera, car, tier, on, ox, oy, dt, snap) => {
    mesh.visible = on && !car.hit?.s.edge.attr[5] && u.rain.value + u.flakes.value + u.sand.value > .015;
    current.set(camera.position.x + ox, camera.position.y, camera.position.z - oy);
    if (!snap && dt > .001 && current.distanceToSquared(last) < 100) {
      velocity.subVectors(current, last).multiplyScalar(1 / dt).clampLength(0, 95);
      u.eyeVelocity.value.lerp(velocity, 1 - Math.exp(-dt * 18));
    } else u.eyeVelocity.value.set(0, 0, 0);
    last.copy(current);
    if (!mesh.visible) return;
    u.anchor.value.copy(camera.position);
    u.worldOrigin.value.set(ox, 0, -oy);
    u.groundH.value = car.h;
    g.instanceCount = [260, 640, count][tier];
  };
}
