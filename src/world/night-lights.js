import * as T from 'three';

// 灯头、对向车和尾灯：一次绘制的加色光斑。离玩家最近的几盏同时写进 lampP，照亮路面、雪地和车身。
export function nightLights(scene, climate, lamps) {
  const max = 220, u = climate.u, g = new T.BufferGeometry();
  for (const [name, size] of [['position', 3], ['color', 3], ['halo', 2]])
    g.setAttribute(name, new T.BufferAttribute(new Float32Array(max * size), size).setUsage(T.DynamicDrawUsage));
  const pixels = { value: 405 };
  const mesh = new T.Points(g, new T.ShaderMaterial({
    uniforms: { mist: u.mist, flakes: u.flakes, pixels }, transparent: true, depthWrite: false, vertexColors: true,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor,
    vertexShader: `attribute vec2 halo;uniform float pixels,mist,flakes;varying vec3 tint;varying float air;
      void main(){vec4 v=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*v;
      float d=max(.5,-v.z),px=halo.x*pixels*projectionMatrix[1][1]/d;
      air=clamp(mist*420.+flakes*.7,0.,1.);
      gl_PointSize=clamp(px*(1.+air),2.5,130.);
      // 远灯缩到两三个像素后按面积减光，不闪。
      tint=color*min(1.,px*px/6.25+.35)*exp(-d*mist*1.4)*smoothstep(.6,2.2,d);}`,
    fragmentShader: `varying vec3 tint;varying float air;
      void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p);if(r>1.)discard;
      float core=exp(-r*mix(26.,60.,air)),glow=pow(1.-r,3.)*mix(.16,.30,air);
      gl_FragColor=vec4(tint*(core*1.6+glow),0.);}`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 12; scene.add(mesh);
  mesh.onBeforeRender = (r) => { pixels.value = r.domElement.height; };
  const near = Array.from({ length: 4 }, () => ({ d: Infinity }));
  return (car, others, ox, oy, tier, visible) => {
    const night = 1 - T.MathUtils.smoothstep(u.daylight.value, .30, .85);
    const a = g.attributes; let n = 0;
    mesh.visible = visible && night > .02;
    for (const s of near) s.d = Infinity;
    const add = (x, y, z, size, r, gr, b, k = 1) => {
      if (n >= max) return;
      a.position.setXYZ(n, x - ox, z, oy - y); a.color.setXYZ(n, r * k * night, gr * k * night, b * k * night); a.halo.setXY(n++, size, 0);
    };
    const pool = (x, y, z, reach, r, gr, b) => {
      const d = (x - car.x) ** 2 + (y - car.y) ** 2;
      let i = near.length - 1;
      if (d >= near[i].d) return;
      const slot = near.pop(); Object.assign(slot, { d, x, y, z, reach, r, gr, b });
      while (i > 0 && near[i - 1].d > d) i--;
      near.splice(i, 0, slot);
    };
    if (mesh.visible) {
      for (const [x, y, z] of lamps()) {
        const d = Math.hypot(x - car.x, y - car.y);
        if (d < 700) add(x, y, z - .1, .62, 1, .76, .46);
        if (d < 80) pool(x, y, z, 21, 20, 14.4, 8);
      }
      for (const c of others) {
        const dx = c.x - car.x, dy = c.y - car.y, d = Math.hypot(dx, dy);
        if (d > 1600) continue;
        const face = -(c.ux * dx + c.uy * dy) / Math.max(1, d);   // 1 迎面，-1 背对
        const l = c.length * .5, w = .62, z = c.h + .66;
        for (const s of [-w, w]) {
          if (face > .05) add(c.x + c.ux * l + c.uy * s, c.y + c.uy * l - c.ux * s, z, .55 + .9 * face ** 8, 1, .95, .84, .35 + .9 * face ** 4);
          else if (face < -.05) add(c.x - c.ux * l + c.uy * s, c.y - c.uy * l - c.ux * s, z + .1, .34, .95, .06, .03, .9);
        }
        if (d < 140) pool(c.x + c.ux * (l + 7), c.y + c.uy * (l + 7), c.h + 2.1, 15, 15, 13.7, 11.6);
      }
      g.setDrawRange(0, n);
      for (const k in a) a[k].needsUpdate = true;
    }
    const count = mesh.visible ? [0, 2, 4][tier] : 0;
    let used = 0;
    for (let i = 0; i < count && near[i].d < Infinity; i++, used++) {
      const s = near[i];
      u.lampP.value[i].set(s.x - ox, s.z, oy - s.y, 1 / (s.reach * s.reach));
      u.lampC.value[i].set(s.r * night, s.gr * night, s.b * night, 0);
    }
    u.lampN.value = used;
  };
}
