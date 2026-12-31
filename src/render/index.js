import * as T from 'three';
import { curveGLSL, linearOutput, sceneColorType } from './scene-color.js';
import { lookTable } from './looks.js';
import { ditherPhase } from '../world/camera-fade.js';

const VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
// 每四帧覆盖四个象限，第二轮换一组子像素，八帧质心回到像素中心。
const phases = [[-5,1],[3,5],[7,-3],[-1,-7],[-7,3],[1,7],[5,-1],[-3,-5]].map(([x,y])=>[x/16,y/16]);
const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) r += (f /= b) * (i % b); return r; };

// 画面目标是半浮点，个别材质的坏值（NaN、溢出）一旦进了历史图和泛光就会扩成发光的方块，读进来先滤掉。
const CLEAN = `vec3 clean(vec3 c){return mix(vec3(0.),min(c,vec3(40.)),greaterThanEqual(c,vec3(0.)));}
`;
const rivalCount = 6;
const TAA = CLEAN + `
varying vec2 vUv;
uniform sampler2D uShade;uniform float uShadeK;
uniform sampler2D uColor,uDepth,uHistory;
uniform mat4 uScene,uLocal,uVehicle,uRival[${rivalCount}];
uniform vec2 uTexel,uOutputTexel,uJitter;uniform vec3 uBoxC,uBoxH;uniform float uWeight,uStill,uShutter;
vec3 tm(vec3 c){return c/(1.+max(c.r,max(c.g,c.b)));}
vec3 it(vec3 c){return c/max(1.-max(c.r,max(c.g,c.b)),.02);}
void main(){
  // 低于输出分辨率时，把最近的真实采样放回抖动前的位置，避免先双线性放大再积累。
  vec2 atPixel=vUv/uTexel-uJitter;
  vec2 center=clamp(floor(atPixel)+.5,vec2(.5),vec2(textureSize(uColor,0))-.5),uv=center*uTexel;
  vec4 s=texture2D(uColor,uv);
  float z=texture2D(uDepth,uv).r;
  float shade=1.;
  if(uShadeK>0.){
    // 双线性放大遮蔽，深度不一致的轮廓退回无遮挡，避免把地面的暗边带到天空。
    vec2 ao=texture2D(uShade,uv).rg;
    float edge=abs(ao.g-sqrt(max(0.,1.-z)));
    shade=1.-uShadeK*(1.-ao.r)*(1.-smoothstep(.0006,.004,edge));
  }
  s.rgb=clean(s.rgb)*shade;
  if(uStill>0.){gl_FragColor=vec4(mix(s.rgb,texture2D(uHistory,vUv).rgb,uStill),1.);return;}
  vec4 clip=vec4(vec3(vUv,z)*2.-1.,1.);
  vec4 local=uLocal*clip;
  bool onCar=all(lessThan(abs(local.xyz-uBoxC*local.w),uBoxH*local.w));
  float owner=onCar?1.:0.;
  vec4 prev=onCar?uVehicle*local:uScene*clip;
  // 对手车用负 alpha 标记，雨雪叠加的覆盖率仍用于降低历史权重。
  if(s.a<-.5){
    int slot=clamp(int(floor(-s.a*.25+.5)),1,${rivalCount});
    prev=uRival[slot-1]*clip;
    owner=float(slot+1);
    s.a=1.+abs(s.a+4.*float(slot));
  }
  if(uWeight==0.){gl_FragColor=vec4(s.rgb,owner);return;}
  vec2 old=prev.xy/max(1e-6,prev.w)*.5+.5,x=vec2(uTexel.x,0.),y=vec2(0.,uTexel.y);
  vec3 c=tm(s.rgb),a=tm(clean(texture2D(uColor,uv+x).rgb)*shade),b=tm(clean(texture2D(uColor,uv-x).rgb)*shade);
  vec3 d=tm(clean(texture2D(uColor,uv+y).rgb)*shade),e=tm(clean(texture2D(uColor,uv-y).rgb)*shade);
  vec3 lo=min(c,min(min(a,b),min(d,e))),hi=max(c,max(max(a,b),max(d,e)));
  // 历史图用五次取样的三次插值，移动时不会一帧比一帧糊。
  vec2 at=old/uOutputTexel,mid=floor(at-.5)+.5,q=at-mid;
  vec2 lobes=.5*q*(1.-q),w0=lobes*(q-1.),w3=-lobes*q,w=1.+lobes;
  vec2 w2=q*(.5+q*(2.-1.5*q));
  vec2 p0=(mid-1.)*uOutputTexel,p1=(mid+w2/w)*uOutputTexel,p3=(mid+2.)*uOutputTexel;
  vec4 anchor=texture2D(uHistory,p1);
  vec4 top=texture2D(uHistory,vec2(p1.x,p0.y)),bottom=texture2D(uHistory,vec2(p1.x,p3.y));
  vec4 left=texture2D(uHistory,vec2(p0.x,p1.y)),right=texture2D(uHistory,vec2(p3.x,p1.y));
  vec4 h=vec4(anchor.rgb,1.)*w.x*w.y;
  h+=vec4(top.rgb,1.)*w.x*w0.y+vec4(bottom.rgb,1.)*w.x*w3.y;
  h+=vec4(left.rgb,1.)*w0.x*w.y+vec4(right.rgb,1.)*w3.x*w.y;
  vec3 hist=tm(max(h.rgb/h.a,vec3(0.))),safe=clamp(hist,lo,hi);
  vec2 motion=(vUv-old)/uTexel;
  float reject=min(1.,dot(abs(hist-safe),vec3(.7,1.4,.4)));
  float travel=dot(motion,motion);
  // 静止边缘跨八相位积累，移动六个场景像素后只留约一半历史。
  float k=uWeight*(1.-.65*reject)*(1.-.443*smoothstep(.25,36.,travel));
  vec2 delta=center-atPixel;
  k=mix(k,.96,smoothstep(.035,.46,dot(delta,delta)));
  // 雨丝、雪、水花把覆盖率写进 alpha（大于 1 的部分），这些像素多用当前帧。
  k*=1.-min(1.,max(0.,s.a-1.)*2.5);
  // 旧取样区完全落在另一台车上才丢弃。边缘要保留跨相位的覆盖，否则静止时也会闪。
  float interior=min(anchor.a,min(min(top.a,bottom.a),min(left.a,right.a)));
  if(interior>.75&&abs(anchor.a-owner)>.75)k=0.;
  if(prev.w<=0.||max(abs(old.x-.5),abs(old.y-.5))>.5)k=0.;
  // 近采样保留纹理，偏离像素中心时按梯度复位。只沿运动方向混入相邻路面，车身不拉丝。
  vec3 dx=a+b-2.*c,dy=d+e-2.*c;
  vec2 blur=motion*motion*(uShutter/max(travel,1.))*smoothstep(16.,324.,travel);
  // 锐化在时域积累前复用四邻域，限制反差，避免再读四遍全尺寸历史图。
  vec3 detail=clamp(-.095*(dx+dy),-.12*(c+.01),.15*(c+.01));
  c+=.20*((b-a)*delta.x+(e-d)*delta.y)+dx*blur.x+dy*blur.y;
  c=clamp(c+detail,lo*.92,min(hi*1.08,vec3(.98)));
  gl_FragColor=vec4(it(mix(c,safe,k)),owner);
}`;
// 逆深度在平面上线性。中心和两端必须落在对称的完整像素上，避免半分辨率采样在像素边界来回取整，把平地误判为凹角。
const SHADE = `uniform sampler2D uDepth;uniform vec3 uLens;uniform float uTurn;
float inverseZ(ivec2 p){return (uLens.x-texelFetch(uDepth,p,0).r)*uLens.y;}
void main(){
  ivec2 top=textureSize(uDepth,0)-1,p=min(ivec2(gl_FragCoord.xy)*2+1,top);
  float d=texelFetch(uDepth,p,0).r,near=(uLens.x-d)*uLens.y,z=1./max(near,1e-6);
  float mark=sqrt(max(0.,1.-d));
  if(d>=.999999||z>160.){gl_FragColor=vec4(1.,mark,0.,1.);return;}
  ivec2 cell=ivec2(gl_FragCoord.xy)&1;
  float turn=(float(cell.x*2+(cell.x^cell.y))+uTurn)*.19635,dark=0.;
  vec2 dir=vec2(cos(turn),sin(turn));
  ivec2 room=min(p,top-p);
  for(int i=0;i<4;i++){
    float reach=i%2==0?.45:1.5;
    ivec2 delta=ivec2(round(dir*clamp(reach*near*uLens.z,.004,.16)*float(top.y+1)));
    dir=.70710678*vec2(dir.x-dir.y,dir.x+dir.y);
    if(any(greaterThan(abs(delta),room)))continue;
    vec2 rise=(vec2(inverseZ(p+delta),inverseZ(p-delta))-near)*z*z;
    vec2 same=1.-smoothstep(vec2(reach*1.2),vec2(reach*2.6),abs(rise));
    float bend=(rise.x+rise.y)*.5*same.x*same.y;
    dark+=clamp((bend-.004*z*reach)/reach*1.7,0.,1.);
  }
  gl_FragColor=vec4(1.-dark*.25*(1.-smoothstep(70.,160.,z)),mark,0.,1.);
}`;
const LUM = CLEAN + `varying vec2 vUv;uniform sampler2D t;
// 驾驶时对前方路面测光，降低天空、后视镜和仪表台的影响。
void main(){vec3 c=min(clean(textureLod(t,vUv,0.).rgb),vec3(8.));
vec2 offset=(vUv-vec2(.5,.47))*vec2(1.6,2.);
float w=(.15+.85*max(0.,1.-dot(offset,offset)))*(1.-.8*smoothstep(.52,.78,vUv.y));
gl_FragColor=vec4(log(dot(c,vec3(.2126,.7152,.0722))+1e-3)*w,w,0.,1.);}`;
const EYE = `uniform sampler2D t,o;uniform float dt,reset,day;
void main(){vec2 m=textureLod(t,vec2(.5),6.).rg;float avg=exp(m.x/max(m.y,1e-3));
if(!(avg>0.&&avg<100.))avg=.1;vec2 p=texelFetch(o,ivec2(0),0).rg;if(!(p.x>0.&&p.y>0.&&p.x<100.&&p.y<100.))p=vec2(avg);
// 在对数亮度域适应，出隧道时收光比进隧道时提亮更快。
float quick=exp(mix(log(p.x),log(avg),1.-exp(-dt/(avg>p.x?.27:.68))));
float reference=mix(p.y,avg,1.-exp(-dt/12.));
if(reset>.5){quick=avg;reference=avg;}
float gain=clamp(pow(reference/max(quick,1e-4),.45),.8,1.3)*mix(1.,clamp(pow(.10/max(reference,1e-3),.32),.97,1.40),day);
gl_FragColor=vec4(quick,reference,gain,1.);}`;
const DOWN = CLEAN + `varying vec2 vUv;uniform sampler2D t;uniform vec2 e;uniform float th;
vec3 g(vec2 o){return clean(textureLod(t,vUv+o*e,0.).rgb);}
void main(){vec3 c=g(vec2(0.))*.25;
for(int i=0;i<4;i++){vec2 s=vec2(float(i%2)*2.-1.,float(i/2)*2.-1.);c+=g(s*1.25)*.1875;}
if(th>0.){c=min(c,vec3(12.));float l=max(c.r,max(c.g,c.b));c*=max(l-th,0.)/max(l,1e-4);}
gl_FragColor=vec4(c,1.);}`;
const UP = `varying vec2 vUv;uniform sampler2D t;uniform vec2 e;uniform float k;
vec3 g(float x,float y){return textureLod(t,vUv+vec2(x,y)*e,0.).rgb;}
void main(){gl_FragColor=vec4((g(.64,.64)+g(-.64,.64)+g(.64,-.64)+g(-.64,-.64))*.25*k,1.);}`;
// 云缝和山脊边的光柱：把泛光的亮部沿太阳方向拉长。只在精致档、太阳在画面附近时画。
const RAYS = `varying vec2 vUv;uniform sampler2D t;uniform vec3 at;
float noise(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){vec2 d=(at.xy-vUv)*.062;vec3 c=vec3(0.);float k=1.;vec2 p=vUv+d*noise(gl_FragCoord.xy);
for(int i=0;i<12;i++){c+=textureLod(t,p,0.).rgb*k;p+=d;k*=.90;}
gl_FragColor=vec4(c*at.z,1.);}`;
const FINAL = CLEAN + `varying vec2 vUv;uniform sampler2D tScene,tBloom,tEye,tDepth;uniform vec2 uFocus;uniform highp sampler3D tLook;
uniform vec4 uK;uniform float uTime,uAspect;
${curveGLSL}
float noise(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){
  // TAA 已重建到画布尺寸，关闭 TAA 时场景本身就和画布等大。
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec3 c=clean(texelFetch(tScene,p,0).rgb);
  if(uFocus.x>0.){
    float d=1.-smoothstep(uFocus.x,uFocus.y,1.-texture2D(tDepth,vUv).r);
    vec2 r=(1.5*d)/vec2(textureSize(tScene,0));
    vec3 n=(texture2D(tScene,vUv+r).rgb+texture2D(tScene,vUv-r).rgb
      +texture2D(tScene,vUv+vec2(r.x,-r.y)).rgb+texture2D(tScene,vUv+vec2(-r.x,r.y)).rgb)*.25;
    c=mix(c,n,.42*d);
  }
  c+=textureLod(tBloom,vUv,0.).rgb*uK.y;
  // 眼睛的快慢适应，加上白天整体测光：背阴的山谷提亮一点，雪地压一点，夜里不动。
  c*=uK.x*texelFetch(tEye,ivec2(0),0).b;
  vec2 v=vUv-.5;v.x*=min(uAspect,1.6);float q=dot(v,v);
  c*=1.-uK.z*q*q*1.9;
  float g=noise(gl_FragCoord.xy+mod(uTime*61.,64.)*vec2(5.588,3.37))-.5;
  vec3 d=toDisplay(max(c,vec3(0.)))*(1.+uK.w*g);
  d=texture(tLook,clamp(d,0.,1.)*.96875+.015625).rgb;
  gl_FragColor=vec4(d+g*(1.6/255.),1.);
}`;

export function createPost(renderer) {
  const float = renderer.extensions.has('EXT_color_buffer_float'), type = sceneColorType(renderer);
  const half = type === T.HalfFloatType;
  const wide = { type, generateMipmaps: false };
  const packed = float ? { format: T.RGBFormat, type: T.UnsignedInt101111Type, depthBuffer: false } : { ...wide, depthBuffer: false };
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flat = new T.Camera();
  quad.frustumCulled = false;
  const mat = (fragmentShader, uniforms, extra) => new T.ShaderMaterial({ vertexShader: VS, fragmentShader,
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])), depthTest: false, depthWrite: false, ...extra });
  const taa = mat(TAA, { uColor: null, uDepth: null, uHistory: null, uScene: new T.Matrix4(), uLocal: new T.Matrix4(), uVehicle: new T.Matrix4(), uRival: new Float32Array(16 * rivalCount),
    uTexel: new T.Vector2(), uOutputTexel: new T.Vector2(), uJitter: new T.Vector2(), uBoxC: new T.Vector3(), uBoxH: new T.Vector3(), uWeight: 0, uStill: 0, uShutter: 0, uShade: null, uShadeK: 0 });
  const shadeMat = mat(SHADE, { uDepth: null, uLens: new T.Vector3(), uTurn: 0 });
  const lum = mat(LUM, { t: null }), eyeMat = mat(EYE, { t: null, o: null, dt: .016, reset: 1, day: 1 });
  const down = mat(DOWN, { t: null, e: new T.Vector2(), th: 0 });
  const up = mat(UP, { t: null, e: new T.Vector2(), k: .8 }, { transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor });
  const rays = mat(RAYS, { t: null, at: new T.Vector3() }, { transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor }), glare = new T.Vector4();
  const final = mat(FINAL, { tScene: null, tBloom: null, tEye: null, tDepth: null, uFocus: new T.Vector2(), tLook: lookTable(), uK: new T.Vector4(1.12, .062, .095, .004), uTime: 0, uAspect: 1 });
  let main = null, a, b, shade = null, chain = [], tier = { taa: false, samples: 0, bloom: 0 }, w = 0, h = 0;
  const meter = new T.WebGLRenderTarget(64, 64, { ...wide, depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
  const one = { ...wide, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter };
  let e0 = new T.WebGLRenderTarget(1, 1, one), e1 = e0.clone();
  const vp = new T.Matrix4(), inv = new T.Matrix4(), last = new T.Matrix4(), move = new T.Matrix4(), eye = new T.Vector3(Infinity, 0, 0);
  let frame = 0;
  const racers = [], delta = new T.Matrix4();
  // 以前一幅实际画出的车身为准。两次姿态各用当时的浮动原点，无须再补原点位移。
  function rivalHistory() {
    for (const r of racers) {
      if (!r) continue;
      if (!r.pending) {
        r.previous = null;
        continue;
      }
      if (frame && r.frame === frame && r.previous === r.driver) {
        delta.copy(r.current).invert().multiply(inv).premultiply(r.projected);
      } else delta.multiplyScalar(0);
      delta.toArray(taa.uniforms.uRival.value, r.index * 16);
      r.projected.multiplyMatrices(vp, r.current);
      r.frame = frame + 1;
      r.previous = r.driver;
      r.driver = null;
      r.pending = false;
    }
  }
  // 后处理都用同一个全屏面和相机。在一次 render 的 onAfterRender 内续画，
  // 复用 Three 已建立的渲染状态。需要自动生成 mip 的测光图必须独立完成。
  const draw = (material, target) => {
    renderer.setRenderTarget(target);
    renderer.renderBufferDirect(flat, quad, quad.geometry, material, quad, null);
  };
  const done = quad.onAfterRender;
  const pass = (material, target, next = done) => {
    quad.material = material;
    quad.onAfterRender = next;
    renderer.setRenderTarget(target);
    renderer.render(quad, flat);
  };
  function release() { for (const t of [main, a, b, shade, ...chain]) t?.dispose(); main?.depthTexture?.dispose(); main = a = b = shade = null; chain = []; }
  function resize(still = false) {
    const nw = renderer.domElement.width, nh = renderer.domElement.height;
    if (!tier.on) return;
    const scale = still || !tier.taa ? 1 : Math.min(1, Math.sqrt(tier.pixels / (nw * nh)));
    const width = Math.max(1, Math.round(nw * scale)), height = Math.max(1, Math.round(nh * scale));
    if (main && width === w && height === h && (!tier.taa || (a.width === nw && a.height === nh))) return;
    release(); w = width; h = height; frame = 0;
    main = new T.WebGLRenderTarget(w, h, { ...wide, samples: tier.samples, resolveDepthBuffer: tier.taa, depthTexture: tier.taa ? new T.DepthTexture(w, h) : null });
    if (tier.taa) {
      // 当前帧只读像素中心，重投影的历史图仍需双线性过滤。
      main.texture.minFilter = main.texture.magFilter = T.NearestFilter;
      a = new T.WebGLRenderTarget(nw, nh, { ...wide, depthBuffer: false });
      b = a.clone();
      shade = new T.WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), { ...wide, format: T.RGFormat, depthBuffer: false });
    }
    for (let i = 0, x = tier.taa ? w >> 1 : w, y = tier.taa ? h >> 1 : h; i < tier.bloom; i++) { x = Math.max(2, x >> 1); y = Math.max(2, y >> 1); chain.push(new T.WebGLRenderTarget(x, y, packed)); }
    taa.uniforms.uTexel.value.set(1 / w, 1 / h);
    taa.uniforms.uOutputTexel.value.set(1 / nw, 1 / nh);
    final.uniforms.uAspect.value = nw / nh;
  }
  return {
    supported: half, info: { calls: 0, triangles: 0 },
    get on() { return !!tier.on; }, get target() { return main; },
    setTier(next) {
      const on = next.on && half;
      if (tier.on === on && tier.taa === next.taa && tier.samples === next.samples && tier.bloom === next.bloom && tier.pixels === next.pixels) return resize();
      if (!tier.on) eyeMat.uniforms.reset.value = 1;
      tier = { ...next, on };
      linearOutput.value = +on;
      if (on) { w = 0; resize(); }
      else release();
    },
    resize,
    /** 浮动原点改了：历史矩阵里的世界坐标跟着平移，历史图不作废 */
    shift(dx, dz) { last.multiply(move.makeTranslation(-dx, 0, -dz)); if (Number.isFinite(eye.x)) { eye.x += dx; eye.z += dz; } },
    reset() { frame = 0; eyeMat.uniforms.reset.value = 1; },
    rival(driver, index, matrix) {
      if (!tier.on || !tier.taa || index >= rivalCount) return 0;
      const r = racers[index] ||= { index, current: new T.Matrix4(), projected: new T.Matrix4() };
      r.current.copy(matrix);
      r.driver = driver;
      r.pending = true;
      return index + 1;
    },
    carBox({ panels, wheels }) {
      // 皮卡货斗和前悬并不关于原点对称。按实际车身范围重投影到上一帧的车位。
      const box = new T.Box3(), part = new T.Box3(), end = new T.Vector3();
      for (const mesh of Object.values(panels)) {
        const g = mesh.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        box.union(part.copy(g.boundingBox).translate(mesh.position));
      }
      for (const w of wheels) {
        box.expandByPoint(end.set(w.x, 0, w.z - w.R));
        box.expandByPoint(end.set(w.x, w.y + w.R, w.z + w.R));
      }
      box.getCenter(taa.uniforms.uBoxC.value);
      box.getSize(taa.uniforms.uBoxH.value).multiplyScalar(.5).addScalar(.06);
    },
    render(scene, camera, car, { dt = .016, time = 0, daylight = 1, still = 0, sun = null, sunlight = 1, shutter = 0, photo = false } = {}) {
      if (!tier.on) { renderer.setRenderTarget(null); renderer.render(scene, camera); Object.assign(this.info, renderer.info.render); return; }
      resize(still);
      const auto = renderer.autoClear, u = taa.uniforms, e = camera.projectionMatrix.elements, x = e[8], y = e[9];
      const passes = tier.taa ? Math.max(1, still) : 1;
      for (let i = 0; i < passes; i++) {
        if (tier.taa) {
          camera.updateMatrixWorld();
          vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
          const j = still ? [halton(i + 1, 2) - .5, halton(i + 1, 3) - .5] : phases[frame % phases.length];
          u.uJitter.value.set(j[0], j[1]);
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
        if (racers.length) rivalHistory();
        u.uScene.value.multiplyMatrices(last, inv);
        if (car?.visible) u.uLocal.value.copy(car.matrixWorld).invert().multiply(inv); else u.uLocal.value.multiplyScalar(0);
        u.uWeight.value = !still && frame && eye.distanceToSquared(camera.position) < 25 ? .89 : 0;
        u.uShutter.value = still || photo ? 0 : shutter;
        u.uStill.value = still ? i / (i + 1) : 0;
        {
          const { near, far } = camera, m = shadeMat.uniforms;
          // 深度 = far/(far-near)·(1 - near/z)，反过来直接得 1/z。
          m.uDepth.value = main.depthTexture; m.uLens.value.set(far / (far - near), (far - near) / (far * near), e[5] * .5); m.uTurn.value = still ? (i * .61803) % 1 : .5;
          u.uShade.value = shade.texture; u.uShadeK.value = .8;
        }
        u.uColor.value = main.texture; u.uDepth.value = main.depthTexture; u.uHistory.value = a.texture;
        pass(shadeMat, shade, () => draw(taa, b));
        last.copy(vp); eye.copy(camera.position);
        if (car) u.uVehicle.value.multiplyMatrices(vp, car.matrixWorld);
        [a, b] = [b, a]; frame++;
      }
      const src = tier.taa ? a.texture : main.texture;
      // 适应时间最短也要 270 ms。测光图隔帧更新，曝光增益仍按每帧时长平滑跟进。
      if (!tier.taa || still || frame % 3 === 1) {
        lum.uniforms.t.value = src;
        pass(lum, meter);
      }
      const m = eyeMat.uniforms; m.t.value = meter.texture; m.o.value = e0.texture; m.dt.value = dt; m.day.value = T.MathUtils.smoothstep(daylight, .3, .9);
      pass(eyeMat, e1, () => {
        let from = src;
        for (let i = 0; i < chain.length; i++) {
          down.uniforms.t.value = from;
          down.uniforms.e.value.set(1 / from.image.width, 1 / from.image.height);
          down.uniforms.th.value = i ? 0 : .55 + .5 * daylight;
          draw(down, chain[i]);
          from = chain[i].texture;
        }
        if (sun && tier.taa) {
          glare.set(sun.x, sun.y, sun.z, 0).applyMatrix4(last);
          const px = glare.x / glare.w, py = glare.y / glare.w, edge = Math.max(Math.abs(px), Math.abs(py));
          const k = glare.w > 0 ? .14 * daylight * sunlight * (1 - T.MathUtils.smoothstep(edge, 1, 1.7)) * (1 - .6 * T.MathUtils.smoothstep(sun.y, .2, .7)) : 0;
          if (k > .002) { rays.uniforms.t.value = chain[1].texture; rays.uniforms.at.value.set(px * .5 + .5, py * .5 + .5, k); draw(rays, chain[0]); }
        }
        for (let i = chain.length - 1; i > 0; i--) {
          up.uniforms.t.value = chain[i].texture;
          up.uniforms.e.value.set(1 / chain[i].width, 1 / chain[i].height);
          draw(up, chain[i - 1]);
        }
        const f = final.uniforms;
        f.tScene.value = src; f.tBloom.value = chain[0]?.texture || null; f.tEye.value = e1.texture;
        f.tDepth.value = tier.taa && photo ? main.depthTexture : null;
        f.uFocus.value.set(tier.taa && photo ? camera.near/500 : 0, camera.near/90); f.uTime.value = still ? 0 : time;
        draw(final, null);
      });
      m.reset.value = 0; [e0, e1] = [e1, e0];
      renderer.autoClear = auto;
    },
    uniforms: final.uniforms,
  };
}
