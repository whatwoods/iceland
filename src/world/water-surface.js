// 水面波纹：一张可平铺的浪坡图（开机按风浪谱叠出来）按三种尺度取样。
// 坡度的平方也存进图里，缩小后读出被抹掉的那部分粗糙度：远处的水靠粗糙度变亮变散，不靠噪声，所以不闪。
export const waveLayer = 13;
const reach = .55;

export function waveSwatch(size) {
  const height = new Float32Array(size * size), sx = new Float32Array(size * size), sy = new Float32Array(size * size);
  let seed = 90173;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const step = Math.PI * 2 / size;
  for (let n = 0; n < 72; n++) {
    // 波数取整才能平铺；主风向是 +x，越短的浪方向越散。
    const k = 2.2 * 1.045 ** n, spread = (random() + random() - 1) * (1.0 + .5 * n / 72);
    const kx = Math.round(k * Math.cos(spread)), ky = Math.round(k * Math.sin(spread));
    const len = Math.hypot(kx, ky);
    if (!len || len > size * .3) continue;
    const amp = .5 * len ** -1.55, phase = random() * Math.PI * 2;
    const cx = Math.cos(kx * step), sxk = Math.sin(kx * step);
    for (let y = 0, i = 0; y < size; y++) {
      let c = Math.cos(phase + y * ky * step), s = Math.sin(phase + y * ky * step);
      for (let x = 0; x < size; x++, i++) {
        height[i] += amp * c;
        sx[i] -= amp * kx * s;
        sy[i] -= amp * ky * s;
        const next = c * cx - s * sxk;
        s = s * cx + c * sxk;
        c = next;
      }
    }
  }
  let variance = 0, slope = 0;
  for (let i = 0; i < height.length; i++) variance += height[i] ** 2;
  const sigma = Math.sqrt(variance / height.length);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }), image = ctx.createImageData(size, size);
  // 浪尖收窄、浪谷放平，再把均方坡度归一。
  for (let i = 0; i < height.length; i++) {
    const sharp = 1 + .42 * Math.max(-1.5, Math.min(2, height[i] / sigma));
    sx[i] *= sharp;
    sy[i] *= sharp;
    slope += sx[i] ** 2 + sy[i] ** 2;
  }
  const unit = .17 / Math.sqrt(slope / height.length);
  for (let i = 0; i < height.length; i++) {
    const a = Math.max(-reach, Math.min(reach, sx[i] * unit)), b = Math.max(-reach, Math.min(reach, sy[i] * unit));
    image.data[i * 4] = Math.round(127.5 + 127.5 * a / reach);
    image.data[i * 4 + 1] = Math.round(127.5 + 127.5 * b / reach);
    image.data[i * 4 + 2] = Math.round(255 * Math.min(1, Math.sqrt(a * a + b * b) / reach));
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export const waterSurfaceGLSL = `
struct Waves{vec2 tilt;float rough;};
vec3 waveTile(vec2 q,vec2 dx,vec2 dy){
 vec3 s=textureGrad(photoResponse,vec3(q,${waveLayer}.),dx,dy).rgb;
 vec2 tilt=(s.rg*2.-1.)*${reach};
 float full=s.b*${reach};
 return vec3(tilt,max(0.,full*full*1.25-dot(tilt,tilt)));
}
// p 是离渲染原点的米数，anchor 是原点本身：分开算小数部分，导数才不带舍入噪声。
// 坐标轴固定按盛行风：流向逐像素在变，拿它转几十公里外的坐标会把导数撑爆成一片麻点。
// 河水的细波另按流向推着走，两相交替淡入，推远了就重来。strength 三个分量是长浪、风浪、细波的轻重。
Waves waterWaves(vec2 p,vec2 anchor,vec2 flow,float current,vec3 strength,float t){
 const vec2 along=vec2(-.19,.982),side=vec2(-.982,-.19);
 vec2 q=vec2(dot(p,along),dot(p,side)),run=vec2(dot(flow,along),dot(flow,side)),o=vec2(dot(anchor,along),dot(anchor,side));
 vec2 dx=dFdx(q),dy=dFdy(q);
 vec3 a=waveTile(q/173.+fract(o/173.)-vec2(t*.021,0.),dx/173.,dy/173.);
 mat2 r=mat2(.891,.454,-.454,.891);
 vec3 b=waveTile(r*q/37.+fract(r*o/37.)-vec2(t*.062,.31),r*dx/37.,r*dy/37.);
 vec3 c=vec3(0.,0.,.025);
#if LOW_TERRAIN != 1
 mat2 s=mat2(.777,-.629,.629,.777);
 vec2 home=s*q/6.7+fract(s*o/6.7);
 float phase=fract(t*.31),other=fract(t*.31+.5);
 vec2 shift=current>.01?s*run*phase*7.5/6.7:vec2(t*.19,-.17);
 c=waveTile(home-shift,s*dx/6.7,s*dy/6.7);
 if(current>.01)c=mix(c,waveTile(home-s*run*other*7.5/6.7+.43,s*dx/6.7,s*dy/6.7),abs(phase*2.-1.));
#endif
 b.xy=b.xy*r;
#if LOW_TERRAIN != 1
 c.xy=c.xy*s;
#endif
 vec2 m=a.xy*strength.x+b.xy*strength.y+c.xy*strength.z;
 return Waves(along*m.x+side*m.y,dot(vec3(a.z,b.z,c.z),strength*strength));
}
// 粗糙水面的平均反射率：掠射方向上浪坡互相遮挡，天边的海不会亮成一面镜子。
float waterFresnel(float c,float rough){
 float s=sqrt(rough);
 return .02+.98*pow(1.-clamp(c,0.,1.),5.*exp(-2.69*s))/(1.+22.7*pow(s,1.5));
}
float sunGlitter(vec3 V,vec2 tilt,float rough){
 vec3 H=normalize(V+sun);
 if(H.y<.05||sun.y<.005)return 0.;
 vec2 z=vec2(-H.x,H.z)/H.y-tilt;
 float v=max(rough,.0011),p=exp(-dot(z,z)/(2.*v))/(6.2832*v);
 float glow=p*waterFresnel(dot(V,H),0.)/(4.*H.y*H.y*H.y*H.y*max(V.y,.12));
 return 1.15*(1.-exp(-.55*glow));
}
vec3 waveNormal(vec2 tilt){return normalize(vec3(-tilt.x,1.,tilt.y));}
// 掠视时看见的多是朝向自己的浪坡，反射方向随粗糙度抬高。
vec3 waveMirror(vec3 V,vec3 wn,float rough){
 vec3 lean=normalize(wn+vec3(V.x,0.,V.z)*sqrt(rough)*(1.-V.y)*1.1);
 vec3 R=reflect(-V,lean);R.y=.5*(R.y+sqrt(R.y*R.y+.006));
 return normalize(R);
}
vec3 glitterTone(){return mix(vec3(1.,.95,.84),vec3(1.12,.70,.40),gold)*(1.-cloud*.86)*daylight;}
// 辫状河：水流在砂砾滩上分成几股又汇合。返回露出水面的程度。
float gravelBars(vec2 p,float broad,float dist){
 vec2 bend=texture(field,p*.0014).ra-.5;
 float a=texture(field,p*.0041+bend*.34).r;
 return smoothstep(.50,.60,a+.10*(broad-.5))*(1.-smoothstep(1800.,6000.,dist)*.55);
}
// 泡沫的花边：两层翻滚的细泡互相啃边，amount 越大连成片。
float foamLace(vec2 p,float amount,float t){
 vec2 warp=texture(field,p*.021+fract(origin*.021)+t*.006).ra-.5;
 float a=texture(photoGround,vec3(p*.093+fract(origin*.093)+warp*.5+vec2(t*.013,-t*.017),10.)).g;
 float b=texture(photoGround,vec3(p.yx*.29+fract(origin.yx*.29)-warp*.4+vec2(-t*.021,t*.011),10.)).g;
 // 缩小后花边取平均覆盖，不留颗粒。
 float web=.62*a+.38*b,lo=.88-.62*amount,soft=clamp(length(fwidth(p))*.7,0.,1.);
 return mix(smoothstep(lo,lo+.27,web),smoothstep(.22,1.15,amount)*.8,soft);
}
// 一道浪在离岸几十米处破开：浪峰是实的白，身后拖着渐渐散成花边的沫；冲上沙滩的薄水带着沫边退下去。
float surfFoam(vec3 train,float coast,float reach,float fetch,vec2 p,float broad,float wind,float t){
 float behind=fract(-train.x/6.28319+.03);
 float packet=smoothstep(.30,.74,train.y+.30*(broad-.5));
 float outer=-26.-96.*fetch*(.55+.75*packet);
 float zone=smoothstep(outer,outer*.55,coast)*(1.-smoothstep(reach-1.,reach+.6,coast));
 float inner=smoothstep(-60.*fetch-8.,-12.,coast);
 float roller=exp(-behind*(5.2-2.6*inner))*(.30+.80*packet);
 float amount=zone*clamp(roller*1.1+inner*(.26+.28*packet)*(.45+.9*broad)+.10*wind,0.,1.)*(.34+.66*fetch);
 float edge=(reach-coast);
 float swash=smoothstep(0.,.35,edge)*(exp(-edge*.9)*.46+exp(-edge*.14)*.40);
 amount=max(amount,swash*(.45+.55*fetch));
 return amount<.02?0.:foamLace(p,min(1.,amount),t)*smoothstep(0.,.10,amount);
}
`;
