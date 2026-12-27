import * as T from 'three';
import { lightSlots } from './light-slots.js';

const { smoothstep } = T.MathUtils;

// 灯头、对向车和尾灯：一次绘制的加色光斑。离玩家最近的几盏同时写进 lampP，照亮路面、雪地和车身。
export function nightLights(scene, climate, lamps) {
  const max = 256, u = climate.u, g = new T.BufferGeometry();
  for (const [name, size] of [['position', 3], ['color', 3], ['halo', 4]])
    g.setAttribute(name, new T.BufferAttribute(new Float32Array(max * size), size).setUsage(T.DynamicDrawUsage));
  const pixels = { value: 405 };
  const mesh = new T.Points(g, new T.ShaderMaterial({
    uniforms: { mist: u.mist, flakes: u.flakes, pixels }, transparent: true, depthWrite: false, vertexColors: true,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor,
    vertexShader: `attribute vec4 halo;uniform float pixels,mist,flakes;varying vec3 tint;varying float air;
      void main(){vec4 v=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*v;
      float d=max(.5,-v.z),size=halo.x,gain=1.;
      // 看同一辆擦肩车，驾驶员、追车和后视镜可能在车灯的不同侧。按每个机位判断朝向。
      if(halo.y!=0.){
        vec2 offset=cameraPosition.xz-position.xz;
        float face=dot(offset,halo.zw)*inversesqrt(dot(offset,offset)+.001);
        if(face<=0.){gl_Position=vec4(3.,0.,0.,1.);gl_PointSize=1.;return;}
        gain=smoothstep(0.,.43,face);
        if(halo.y>0.){
          float b=face*face; b*=b;
          size+=.9*b*b;gain*=.35+.9*b;
        }
      }
      float px=size*pixels*projectionMatrix[1][1]/d;
      air=clamp(mist*420.+flakes*.7,0.,1.);
      gl_PointSize=clamp(px*(1.+air),2.5,130.);
      // 远灯缩到两三个像素后按面积减光，不闪。
      tint=color*gain*min(1.,px*px/6.25+.35)*exp(-d*mist*1.4)*smoothstep(.6,2.2,d);}`,
    fragmentShader: `varying vec3 tint;varying float air;
      void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p);if(r>1.)discard;
      float core=exp(-r*mix(26.,60.,air)),glow=pow(1.-r,3.)*mix(.16,.30,air);
      gl_FragColor=vec4(tint*(core*1.6+glow),0.);}`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 12; scene.add(mesh);
  mesh.layers.enable(6);
  mesh.onBeforeRender = (r) => { pixels.value = r.getRenderTarget()?.height ?? r.domElement.height; };
  const near = lightSlots(4);
  return (car, others, ox, oy, tier, visible) => {
    const night = 1 - smoothstep(u.daylight.value, .30, .85);
    const a = g.attributes; let n = 0;
    mesh.visible = visible && night > .02;
    near.clear();
    const add = (x, y, z, size, r, gr, b, k, side = 0, ux = 0, uy = 0) => {
      if (n >= max || !k) return;
      a.position.setXYZ(n, x - ox, z, oy - y);
      a.color.setXYZ(n, r * k * night, gr * k * night, b * k * night);
      a.halo.setXYZW(n++, size, side, side * ux, -side * uy);
    };
    const pool = (x, y, z, reach, r, gr, b, gain = 1) => {
      if (!gain || !tier) return;
      // 还没完全显现的车不应突然挤掉已经点亮的路灯。
      const slot = near.insert(Math.hypot(x - car.x, y - car.y) + 160 * (1 - gain));
      if (slot) Object.assign(slot, { x, y, z, reach, r, gr, b, gain });
    };
    if (mesh.visible) {
      // 倒车的白光投在车身后方，和路灯共用四盏近光池，在座舱里回头同样可见。
      const backing = car.core?.controls?.reverse;
      if (backing) {
        const offset = (car.plate ? -car.plate.position.z : 2) + 1.3;
        pool(car.x-Math.sin(car.heading)*offset,car.y-Math.cos(car.heading)*offset,car.h+.89,6.4,1.18,1.26,1.37);
      }
      for (const lamp of lamps()) {
        const [x, y, z] = lamp, cover = lamp.cover ?? 1;
        if (!cover) continue;
        const d = Math.hypot(x - car.x, y - car.y);
        add(x, y, z - .1, .62, 1, .76, .46, cover);
        if (d < 80) pool(x, y, z, 21, 20, 14.4, 8, cover * (1-smoothstep(d, 58, 80)));
      }
      for (const c of others) {
        const d = Math.hypot(c.x - car.x, c.y - car.y);
        const cover = Math.min(c.cover ?? c.fade ?? 1, 1-smoothstep(d, 1450, 1800));
        if (cover <= 0) continue;
        const ux = c.viewYaw == null ? c.ux : Math.sin(c.viewYaw), uy = c.viewYaw == null ? c.uy : Math.cos(c.viewYaw);
        const l = c.length * .5, w = (c.width || 1.8) * .345;
        const sn = Math.sin(c.pitch || 0), cs = Math.cos(c.pitch || 0);
        const front = l*cs + .66*sn, rear = -l*cs + .76*sn;
        for (const s of [-w, w]) {
          const x = c.x + uy*s, y = c.y - ux*s;
          add(x + ux*front, y + uy*front, c.h + .66*cs - l*sn, .55, 1, .95, .84, cover, 1, ux, uy);
          add(x + ux*rear, y + uy*rear, c.h + .76*cs + l*sn, .34, .95, .06, .03, .9*cover, -1, ux, uy);
        }
        if (d < 140) pool(c.x + ux * (l + 7), c.y + uy * (l + 7), c.h + 2.1, 15, 15, 13.7, 11.6,
          cover * (1-smoothstep(d, 106, 140)));
      }
      g.setDrawRange(0, n);
      for (const k in a) a[k].needsUpdate = true;
    }
    const count = mesh.visible ? tier * 2 : 0;
    let used = 0;
    for (let i = 0; i < count && near.list[i].d < Infinity; i++, used++) {
      const s = near.list[i], weight = night * s.gain * near.weight(i, count);
      u.lampP.value[i].set(s.x - ox, s.z, oy - s.y, 1 / (s.reach * s.reach));
      u.lampC.value[i].set(s.r * weight, s.gr * weight, s.b * weight, 0);
    }
    u.lampN.value = used;
  };
}
