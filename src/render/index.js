import * as T from 'three';
import { curveGLSL, linearOutput } from './scene-color.js';
import { lookTable } from './looks.js';
import { ditherPhase } from '../world/camera-fade.js';

const VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const phases = [[-.375, .125], [.125, .375], [.375, -.125], [-.125, -.375]];
const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) r += (f /= b) * (i % b); return r; };

const TAA = `
varying vec2 vUv;
uniform sampler2D uColor,uDepth,uHistory;
uniform mat4 uScene,uLocal,uVehicle;
uniform vec2 uTexel;uniform vec3 uBoxC,uBoxH;uniform float uWeight,uStill;
vec3 tm(vec3 c){return c/(1.+max(c.r,max(c.g,c.b)));}
vec3 it(vec3 c){return c/max(1.-max(c.r,max(c.g,c.b)),.02);}
void main(){
  vec4 s=texture2D(uColor,vUv);
  if(uStill>0.){gl_FragColor=vec4(mix(s.rgb,texture2D(uHistory,vUv).rgb,uStill),1.);return;}
  vec4 clip=vec4(vec3(vUv,texture2D(uDepth,vUv).r)*2.-1.,1.);
  vec4 local=uLocal*clip;
  bool onCar=all(lessThan(abs(local.xyz-uBoxC*local.w),uBoxH*local.w));
  vec4 prev=onCar?uVehicle*local:uScene*clip;
  vec2 old=prev.xy/max(1e-6,prev.w)*.5+.5,x=vec2(uTexel.x,0.),y=vec2(0.,uTexel.y);
  vec3 c=tm(s.rgb),a=tm(texture2D(uColor,vUv+x).rgb),b=tm(texture2D(uColor,vUv-x).rgb);
  vec3 d=tm(texture2D(uColor,vUv+y).rgb),e=tm(texture2D(uColor,vUv-y).rgb);
  vec3 lo=min(c,min(min(a,b),min(d,e))),hi=max(c,max(max(a,b),max(d,e)));
  vec3 hist=tm(texture2D(uHistory,old).rgb),safe=clamp(hist,lo,hi);
  vec2 motion=(vUv-old)/uTexel;
  float reject=min(1.,dot(abs(hist-safe),vec3(.7,1.4,.4)));
  float k=uWeight*(1.-.4*reject)*(1.-.28*smoothstep(.2,15.,dot(motion,motion)));
  // 雨丝、雪、水花把覆盖率写进 alpha（大于 1 的部分），这些像素多用当前帧。
  k*=1.-min(1.,max(0.,s.a-1.)*2.5);
  if(prev.w<=0.||max(abs(old.x-.5),abs(old.y-.5))>.5)k=0.;
  vec3 detail=c-(a+b+d+e)*.25;
  c=clamp(c+.23*clamp(detail,-.7*c,.7*c),vec3(0.),vec3(.98));
  gl_FragColor=vec4(it(mix(c,safe,k)),1.);
}`;
const LUM = `varying vec2 vUv;uniform sampler2D t;
void main(){vec3 c=min(textureLod(t,vUv,0.).rgb,vec3(8.));float w=1.-.8*smoothstep(.5,.8,vUv.y);
gl_FragColor=vec4(log(dot(c,vec3(.2126,.7152,.0722))+1e-3)*w,w,0.,1.);}`;
const EYE = `uniform sampler2D t,o;uniform float dt,reset;
void main(){vec2 m=textureLod(t,vec2(.5),6.).rg;float avg=exp(m.x/max(m.y,1e-3));
if(!(avg>0.&&avg<100.))avg=.1;vec2 p=texelFetch(o,ivec2(0),0).rg;if(!(p.x>0.&&p.y>0.&&p.x<100.&&p.y<100.))p=vec2(avg);
gl_FragColor=reset>.5?vec4(avg,avg,0.,1.):vec4(mix(p,vec2(avg),1.-exp(-dt/vec2(.7,12.))),0.,1.);}`;
const DOWN = `varying vec2 vUv;uniform sampler2D t;uniform vec2 e;uniform float th;
vec3 g(vec2 o){return textureLod(t,vUv+o*e,0.).rgb;}
void main(){vec3 c=g(vec2(0.))*.25;
for(int i=0;i<4;i++){vec2 s=vec2(float(i%2)*2.-1.,float(i/2)*2.-1.);c+=g(s)*.125+g(s*2.)*.0625;}
if(th>0.){c=min(c,vec3(12.));float l=max(c.r,max(c.g,c.b));c*=max(l-th,0.)/max(l,1e-4);}
gl_FragColor=vec4(c,1.);}`;
const UP = `varying vec2 vUv;uniform sampler2D t;uniform vec2 e;uniform float k;
vec3 g(float x,float y){return textureLod(t,vUv+vec2(x,y)*e,0.).rgb;}
void main(){gl_FragColor=vec4((g(0.,0.)*4.+(g(1.,0.)+g(-1.,0.)+g(0.,1.)+g(0.,-1.))*2.+g(1.,1.)+g(-1.,1.)+g(1.,-1.)+g(-1.,-1.))*.0625*k,1.);}`;
const FINAL = `varying vec2 vUv;uniform sampler2D tScene,tBloom,tEye;uniform highp sampler3D tLook;
uniform vec4 uK;uniform vec2 uTexel;uniform float uSharp,uTime,uAspect,uEye;
${curveGLSL}
float noise(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){
  vec3 c=textureLod(tScene,vUv,0.).rgb;
  if(uSharp>0.){
    vec3 n=(textureLod(tScene,vUv+vec2(uTexel.x,0.),0.).rgb+textureLod(tScene,vUv-vec2(uTexel.x,0.),0.).rgb
      +textureLod(tScene,vUv+vec2(0.,uTexel.y),0.).rgb+textureLod(tScene,vUv-vec2(0.,uTexel.y),0.).rgb)*.25;
    c*=mix(vec3(1.),clamp((c+.02)/(n+.02),vec3(.7),vec3(1.4)),uSharp);
  }
  c+=textureLod(tBloom,vUv,0.).rgb*uK.y;
  vec2 eye=texelFetch(tEye,ivec2(0),0).rg;
  c*=uK.x*mix(1.,clamp(pow(eye.g/max(eye.r,1e-4),.45),.8,1.3),uEye);
  vec2 v=vUv-.5;v.x*=min(uAspect,1.6);float q=dot(v,v);
  c*=1.-uK.z*q*q*1.9;
  float g=noise(gl_FragCoord.xy+mod(uTime*61.,64.)*vec2(5.588,3.37))-.5;
  vec3 d=toDisplay(max(c,vec3(0.)))*(1.+uK.w*g);
#ifdef LOOK
  d=texture(tLook,clamp(d,0.,1.)*.96875+.015625).rgb;
#endif
  gl_FragColor=vec4(d+g*(1.6/255.),1.);
}`;

export function createPost(renderer) {
  const gl = renderer.getContext();
  const float = renderer.extensions.has('EXT_color_buffer_float'), half = float || renderer.extensions.has('EXT_color_buffer_half_float');
  const wide = { type: T.HalfFloatType, generateMipmaps: false };
  const packed = float ? { format: T.RGBFormat, type: T.UnsignedInt101111Type, depthBuffer: false } : { ...wide, depthBuffer: false };
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flat = new T.Camera();
  quad.frustumCulled = false;
  const mat = (fragmentShader, uniforms, extra) => new T.ShaderMaterial({ vertexShader: VS, fragmentShader,
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])), depthTest: false, depthWrite: false, ...extra });
  const taa = mat(TAA, { uColor: null, uDepth: null, uHistory: null, uScene: new T.Matrix4(), uLocal: new T.Matrix4(), uVehicle: new T.Matrix4(),
    uTexel: new T.Vector2(), uBoxC: new T.Vector3(0, .7, 0), uBoxH: new T.Vector3(1.1, 1, 2.6), uWeight: 0, uStill: 0 });
  const lum = mat(LUM, { t: null }), eyeMat = mat(EYE, { t: null, o: null, dt: .016, reset: 1 });
  const down = mat(DOWN, { t: null, e: new T.Vector2(), th: 0 });
  const up = mat(UP, { t: null, e: new T.Vector2(), k: .8 }, { transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor });
  const final = mat(FINAL, { tScene: null, tBloom: null, tEye: null, tLook: null, uK: new T.Vector4(1, .10, .10, .01), uTexel: new T.Vector2(), uSharp: 0, uTime: 0, uAspect: 1, uEye: 1 });
  let main = null, a, b, chain = [], tier = { taa: false, samples: 0, bloom: 0 }, w = 0, h = 0;
  const meter = new T.WebGLRenderTarget(64, 64, { ...wide, depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
  const one = { ...wide, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter };
  let e0 = new T.WebGLRenderTarget(1, 1, one), e1 = e0.clone();
  const vp = new T.Matrix4(), inv = new T.Matrix4(), last = new T.Matrix4(), move = new T.Matrix4(), eye = new T.Vector3(Infinity, 0, 0);
  let frame = 0;
  const pass = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(quad, flat); };
  function release() { for (const t of [main, a, b, ...chain]) t?.dispose(); main?.depthTexture?.dispose(); main = a = b = null; chain = []; }
  function resize() {
    const nw = renderer.domElement.width, nh = renderer.domElement.height;
    if (!tier.on || (main && nw === w && nh === h)) return;
    release(); w = nw; h = nh; frame = 0; eyeMat.uniforms.reset.value = 1;
    main = new T.WebGLRenderTarget(w, h, { ...wide, samples: tier.samples, resolveDepthBuffer: tier.taa, depthTexture: tier.taa ? new T.DepthTexture(w, h) : null });
    if (tier.taa) { a = new T.WebGLRenderTarget(w, h, { ...wide, depthBuffer: false }); b = a.clone(); }
    for (let i = 0, x = w, y = h; i < tier.bloom; i++) { x = Math.max(2, x >> 1); y = Math.max(2, y >> 1); chain.push(new T.WebGLRenderTarget(x, y, packed)); }
    taa.uniforms.uTexel.value.set(1 / w, 1 / h); final.uniforms.uTexel.value.set(1 / w, 1 / h); final.uniforms.uAspect.value = w / h;
  }
  return {
    supported: half, info: { calls: 0, triangles: 0 },
    get on() { return !!tier.on; }, get target() { return main; },
    setTier(next) { tier = { ...next, on: next.on && half }; linearOutput.value = +tier.on; release(); w = 0; if (tier.on) resize(); },
    resize,
    look(id) { const t = lookTable(id); final.uniforms.tLook.value = t; if (!!t !== !!final.defines.LOOK) { if (t) final.defines.LOOK = 1; else delete final.defines.LOOK; final.needsUpdate = true; } },
    /** 浮动原点改了：历史矩阵里的世界坐标跟着平移，历史图不作废 */
    shift(dx, dz) { last.multiply(move.makeTranslation(-dx, 0, -dz)); if (Number.isFinite(eye.x)) { eye.x += dx; eye.z += dz; } },
    reset() { frame = 0; eyeMat.uniforms.reset.value = 1; },
    carBox(b, scale) { taa.uniforms.uBoxC.value.set((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, (b[4] + b[5]) / 2).multiplyScalar(scale); taa.uniforms.uBoxH.value.set(b[1] - b[0], b[3] - b[2], b[5] - b[4]).multiplyScalar(scale / 2).addScalar(.06); },
    render(scene, camera, car, { dt = .016, time = 0, daylight = 1, still = 0 } = {}) {
      if (!tier.on) { renderer.setRenderTarget(null); renderer.render(scene, camera); Object.assign(this.info, renderer.info.render); return; }
      resize();
      const auto = renderer.autoClear, u = taa.uniforms, e = camera.projectionMatrix.elements, x = e[8], y = e[9];
      const passes = tier.taa ? Math.max(1, still) : 1;
      for (let i = 0; i < passes; i++) {
        if (tier.taa) {
          camera.updateMatrixWorld();
          vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
          const j = still ? [halton(i + 1, 2) - .5, halton(i + 1, 3) - .5] : phases[frame % 4];
          e[8] = x + 2 * j[0] / w; e[9] = y + 2 * j[1] / h;
          camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
          ditherPhase.value = still ? (i * .61803) % 1 : (frame % 4) * .25;
        } else ditherPhase.value = 0;
        renderer.autoClear = auto;
        renderer.setRenderTarget(main); renderer.render(scene, camera);
        Object.assign(this.info, { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles });
        renderer.shadowMap.needsUpdate = false;
        renderer.autoClear = false;
        e[8] = x; e[9] = y; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        if (!tier.taa) break;
        inv.copy(vp).invert();
        u.uScene.value.multiplyMatrices(last, inv);
        if (car) u.uLocal.value.copy(car.matrixWorld).invert().multiply(inv); else u.uLocal.value.makeScale(0, 0, 0);
        u.uWeight.value = frame && eye.distanceToSquared(camera.position) < 25 ? .8 : 0;
        u.uStill.value = still ? i / (i + 1) : 0;
        u.uColor.value = main.texture; u.uDepth.value = main.depthTexture; u.uHistory.value = a.texture;
        pass(taa, b);
        last.copy(vp); eye.copy(camera.position);
        if (car) u.uVehicle.value.multiplyMatrices(vp, car.matrixWorld);
        [a, b] = [b, a]; frame++;
      }
      const src = tier.taa ? a.texture : main.texture;
      lum.uniforms.t.value = src; pass(lum, meter);
      const m = eyeMat.uniforms; m.t.value = meter.texture; m.o.value = e0.texture; m.dt.value = dt;
      pass(eyeMat, e1); m.reset.value = 0; [e0, e1] = [e1, e0];
      let from = src, fw = w, fh = h;
      chain.forEach((t, i) => { down.uniforms.t.value = from; down.uniforms.e.value.set(1 / fw, 1 / fh); down.uniforms.th.value = i ? 0 : .55 + .5 * daylight; pass(down, t); from = t.texture; fw = t.width; fh = t.height; });
      for (let i = chain.length - 1; i > 0; i--) { up.uniforms.t.value = chain[i].texture; up.uniforms.e.value.set(1 / chain[i].width, 1 / chain[i].height); pass(up, chain[i - 1]); }
      const f = final.uniforms;
      f.tScene.value = src; f.tBloom.value = chain[0]?.texture || null; f.tEye.value = e0.texture; f.uSharp.value = tier.taa ? .25 : 0; f.uTime.value = still ? 0 : time;
      pass(final, null);
      renderer.autoClear = auto;
    },
    uniforms: final.uniforms,
  };
}
