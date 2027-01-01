// 水面：波纹贴图、泡沫贴图，以及所有天然水共用的一套着色（shadeWater）。依据和取舍见 docs/水体.md。
// 波纹贴图存浪坡的一阶矩和二阶矩（LEAN 的做法）：缩小后两者之差就是被抹掉的粗糙度，
// 远处的水靠粗糙度变亮变散，不靠噪声，所以不闪。
export const waveLayer = 13, foamLayer = 10;
const reach = .62;

// 先用双精度将大地坐标投到各自的波纹图里。GPU 只需叠加原点附近的米数；
// 数百公里的大坐标若在片元里旋转再取小数，挪一次原点会错开数个细波纹素。
const patterns = [
  [-.19, -.982, 211],
  [-.19 * .629 - .982 * .777, .19 * .777 - .982 * .629, 43],
  [-.19, -.982, 7.3],
  [-.866, -.5, 4.7],
  [.814, -.581, 1 / .0037],
  [.392, .920, 1 / .00061],
];
const rotation = ([c, s]) => `mat2(${c},${s},${-s},${c})`;
export function waveOrigins() {
  const value = new Float32Array(16);
  let lastX, lastY;
  return {
    value,
    update(ox, oy) {
      if (ox === lastX && oy === lastY) return;
      lastX = ox; lastY = oy;
      const x = ox - 500000, y = oy - 400000;
      for (let i = 0; i < patterns.length; i++) {
        const [c, s, length] = patterns[i];
        const u = (x * c - y * s) / length, v = (x * s + y * c) / length;
        value[i * 2] = u - Math.floor(u);
        value[i * 2 + 1] = v - Math.floor(v);
      }
      // 顺流波纹的斜格也从同一世界原点推导，避免在 8,704 米的取模边上突然换向。
      const q = (x + y) * .36602540;
      const a = Math.floor((x + q) / 34), b = Math.floor((y + q) / 34), skew = (a + b) * .21132487;
      value[12] = x - (a - skew) * 34; value[13] = y - (b - skew) * 34;
      value[14] = a; value[15] = b;
    },
  };
}

function rng(seed) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}
// 就地二维逆变换（基 2）。
function* inverseFFT(re, im, n) {
  const bits = Math.log2(n), rev = new Uint16Array(n), cs = new Float64Array(n / 2), sn = new Float64Array(n / 2);
  for (let i = 0; i < n; i++) for (let b = 0; b < bits; b++) if (i >> b & 1) rev[i] |= 1 << (bits - 1 - b);
  for (let i = 0; i < n / 2; i++) { cs[i] = Math.cos(2 * Math.PI * i / n); sn[i] = Math.sin(2 * Math.PI * i / n); }
  const a = new Float64Array(n), b = new Float64Array(n);
  for (const [line, step] of [[n, 1], [1, n]]) for (let j = 0; j < n; j++) {
    if (j % 8 === 0) yield;
    const at = j * line;
    for (let i = 0; i < n; i++) { a[rev[i]] = re[at + i * step]; b[rev[i]] = im[at + i * step]; }
    for (let half = 1, w = n / 2; half < n; half *= 2, w /= 2) for (let k = 0; k < n; k += 2 * half) for (let i = 0; i < half; i++) {
      const p = k + i, q = p + half, c = cs[i * w], s = sn[i * w], x = a[q] * c - b[q] * s, y = a[q] * s + b[q] * c;
      a[q] = a[p] - x; b[q] = b[p] - y; a[p] += x; b[p] += y;
    }
    for (let i = 0; i < n; i++) { re[at + i * step] = a[i]; im[at + i * step] = b[i]; }
  }
}

/** 一块可平铺的风浪：平衡域谱 k^-4 再压一点短波（细的由更小的一层补），越短的浪方向越散。R、G 坡度，B 坡度平方，A 浪尖。 */
export function* waveSwatch(size) {
  const n = size * size, random = rng(90173), gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(2 * Math.PI * random());
  const re = new Float64Array(n), im = new Float64Array(n), hr = new Float64Array(n), hi = new Float64Array(n);
  const ar = new Float64Array(n), ai = new Float64Array(n), wave = (i) => (i < size / 2 ? i : i - size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (!x) yield;
    const kx = wave(x), ky = wave(y), k = Math.hypot(kx, ky);
    if (k < 1.5 || k > size * .36) continue;
    const spread = 2 + 9 * Math.exp(-k / 12), facing = Math.max(0, .5 + .5 * kx / k) ** spread;
    // 谱峰以下很快归零，最短的一截淡出，免得在贴图里混叠。
    const amp = k ** -2.5 * Math.exp(-1.1 * (3.4 / k) ** 4) * Math.sqrt(facing) * Math.exp(-((k / (size * .27)) ** 4)), i = y * size + x;
    ar[i] = amp * gauss(); ai[i] = amp * gauss();
  }
  // 先对称化，一次变换就能同时得到两组实数：x 坡度和 y 坡度，高度和浪尖的收拢程度。
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (!x) yield;
    const i = y * size + x, j = (size - y) % size * size + (size - x) % size, kx = wave(x), ky = wave(y), k = Math.hypot(kx, ky);
    const a = ar[i] + ar[j], b = ai[i] - ai[j];
    re[i] = -kx * b - ky * a; im[i] = kx * a - ky * b;
    hr[i] = a - k * b; hi[i] = b + k * a;
  }
  yield* inverseFFT(re, im, size);
  yield* inverseFFT(hr, hi, size);
  let s2 = 0, h2 = 0, f2 = 0;
  for (let i = 0; i < n; i++) {
    if (i % 8192 === 0) yield;
    h2 += hr[i] ** 2; f2 += hi[i] ** 2;
  }
  const hs = 1 / Math.sqrt(h2 / n), fs = 1 / Math.sqrt(f2 / n);
  for (let i = 0; i < n; i++) {
    if (i % 2048 === 0) yield;
    // 浪尖收窄、浪谷放平。
    const sharp = 1 + .38 * Math.max(-1.4, Math.min(1.9, hr[i] * hs));
    re[i] *= sharp; im[i] *= sharp;
    s2 += re[i] ** 2 + im[i] ** 2;
  }
  const unit = .17 / Math.sqrt(s2 / n), clip = (v) => Math.max(-reach, Math.min(reach, v));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }), image = ctx.createImageData(size, size);
  for (let i = 0; i < n; i++) {
    if (i % 2048 === 0) yield;
    const a = clip(re[i] * unit), b = clip(im[i] * unit);
    image.data[i * 4] = Math.round(127.5 + 127.5 * a / reach);
    image.data[i * 4 + 1] = Math.round(127.5 + 127.5 * b / reach);
    image.data[i * 4 + 2] = Math.round(255 * Math.min(1, (a * a + b * b) / (reach * reach)));
    image.data[i * 4 + 3] = Math.round(191 + 63 * Math.max(-1, Math.min(1, (.7 * hr[i] * hs + .5 * hi[i] * fs) / 2.6)));
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** 泡沫的耐久图：R 大网眼、G 细泡、B 成团的深浅。R、G 做过直方图均衡，拿 1-覆盖率 当门槛，露出的面积就等于覆盖率。 */
export function* foamSwatch(size) {
  const n = size * size, random = rng(4711), seeds = Float32Array.from({ length: 4096 }, random), mask = 63;
  const at = (x, y, k) => seeds[((y & mask) * 64 + (x & mask) + k * 977) & 4095];
  const noise = (x, y, period, k) => {
    const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const g = (a, b) => at((a + period) % period, (b + period) % period, k);
    return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
  };
  // 网眼：到最近两个气泡中心的距离差，边上为零。
  const web = (x, y, period, k) => {
    const i = Math.floor(x), j = Math.floor(y); let d1 = 9, d2 = 9;
    for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
      const c = (a + period) % period, d = (b + period) % period, dx = a + at(c, d, k) - x, dy = b + at(c, d, k + 1) - y, r = dx * dx + dy * dy;
      if (r < d1) { d2 = d1; d1 = r; } else if (r < d2) d2 = r;
    }
    return Math.sqrt(d2) - Math.sqrt(d1);
  };
  const big = new Float32Array(n), small = new Float32Array(n), clump = new Float32Array(n);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (!x) yield;
    const u = x / size, v = y / size, i = y * size + x;
    const wx = noise(u * 6, v * 6, 6, 3) + .5 * noise(u * 14, v * 14, 14, 5), wy = noise(u * 6, v * 6, 6, 7) + .5 * noise(u * 14, v * 14, 14, 9);
    const a = web(u * 11 + .55 * wx, v * 11 + .55 * wy, 11, 1), b = web(u * 27 + .9 * wy, v * 27 + .9 * wx, 27, 4), c = web(u * 60 + 1.2 * wx, v * 60 + 1.2 * wy, 60, 6);
    const soft = clump[i] = .6 * noise(u * 4 + wx, v * 4, 4, 11) + .4 * noise(u * 9, v * 9 + wy, 9, 13);
    big[i] = -(1.0 * a + .62 * b + .30 * c) + .85 * soft;
    small[i] = -(.8 * b + 1. * c) + .45 * noise(u * 30, v * 30, 30, 15);
  }
  function* even(f) {
    // 整层排序无法中途让出主线程。先排短段，再合并，保留相同值的最低名次。
    let order = f.slice(), scratch = new Float32Array(n);
    const block = 4096;
    for (let i = 0; i < n; i += block) {
      order.subarray(i, i + block).sort();
      yield;
    }
    for (let step = block; step < n; step *= 2) {
      for (let i = 0; i < n; i += step * 2) {
        const mid = i + step, end = mid + step;
        let a = i, b = mid;
        for (let j = i; j < end; j++) {
          if (j % block === 0) yield;
          scratch[j] = b === end || (a < mid && order[a] <= order[b]) ? order[a++] : order[b++];
        }
      }
      [order, scratch] = [scratch, order];
    }
    const out = new Uint8ClampedArray(n);
    for (let i = 0; i < n; i++) {
      if (i % 512 === 0) yield;
      let a = 0, b = n - 1;
      while (a < b) { const m = a + b >> 1; if (order[m] < f[i]) a = m + 1; else b = m; }
      out[i] = 255 * a / n;
    }
    return out;
  }
  const r = yield* even(big), g = yield* even(small), b = yield* even(clump);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }), image = ctx.createImageData(size, size);
  for (let i = 0; i < n; i++) {
    if (i % 8192 === 0) yield;
    image.data[i * 4] = r[i]; image.data[i * 4 + 1] = g[i]; image.data[i * 4 + 2] = b[i]; image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export const waterSurfaceGLSL = `
uniform vec2 wavePhase[8];
const mat2 windBasis=${rotation(patterns[4])},frontBasis=${rotation(patterns[5])};
struct Waves{vec2 tilt;float rough,crest;};
// 返回坡度、被抹掉的坡度方差、浪尖（0 谷 1 尖）。
vec4 seaTile(vec2 q,float lod){
 vec4 s=textureLod(photoResponse,vec3(q,${waveLayer}.),lod);
 vec2 tilt=(s.rg*2.-1.)*${reach};
 return vec4(tilt,max(0.,s.b*${(reach * reach).toFixed(4)}-dot(tilt,tilt)),clamp((s.a-.502)*2.008,0.,1.));
}
const vec4 stillTile=vec4(0.,0.,.0289,.5);
// 在停止取样前把逐点的坡度过渡到方差，避免大像素跨过阈值时出现一条反光带。
vec4 fadeWave(vec4 tile,float fade){
 vec4 mean=mix(tile,stillTile,fade);
 mean.z+=fade*(1.-fade)*dot(tile.xy,tile.xy);
 return mean;
}
// p 是离渲染原点的米数，wavePhase 是各尺度原点所在的相位。
// 三个尺度各按自己主波长的色散关系走。
// strength 三个分量是涌浪、风浪、细波的轻重。像素盖过半块贴图时只剩方差，不再取图。
Waves waterWaves(vec2 p,vec2 dx,vec2 dy,vec3 strength,float t,vec3 sea){
 const mat2 A=${rotation(patterns[0])},B=${rotation(patterns[1])};
 float px=max(length(dx),length(dy));
 // 海上波组的相位随风场弯曲，掠视时按长轴过滤，以方差接住被抹去的浪坡。
 float lod=log2(max(.0001,max(min(length(dx),length(dy)),px*mix(.39,.93,sea.z)))*float(textureSize(photoResponse,0).x));
 vec4 a=px<90.?fadeWave(seaTile(A*p/211.+wavePhase[0]+sea.xy-vec2(fract(t*.047),0.),lod-7.72),smoothstep(57.,90.,px)):stillTile;
 vec2 tilt=(a.xy*A)*strength.x;
 float rough=a.z*strength.x*strength.x,crest=a.w*.55;
 vec4 b=stillTile;
 if(px<20.){
   b=fadeWave(seaTile(B*p/43.+wavePhase[1]-.83*sea.yx-vec2(fract(t*.105),.31),lod-5.43),smoothstep(12.,20.,px));
   tilt+=(b.xy*B)*strength.y;
 }
 rough+=b.z*strength.y*strength.y;crest+=b.w*.45;
#if LOW_TERRAIN != 1
 if(px<2.6){
   vec4 c=seaTile(A*p/7.3+wavePhase[2]+.62*sea.xy-vec2(fract(t*.23),.12),lod-2.87);
   vec4 fine=fadeWave(c,smoothstep(1.45,2.6,px));
   fine.xy=fine.xy*A;
   tilt+=fine.xy*strength.z;rough+=fine.z*strength.z*strength.z;
 }else
#endif
 rough+=.0289*strength.z*strength.z;
 return Waves(tilt,rough,crest);
}
Waves waterWaves(vec2 p,vec2 dx,vec2 dy,vec3 strength,float t){
 return waterWaves(p,dx,dy,strength,t,vec3(0.));
}
// 粗糙水面的平均反射率：掠射方向上浪坡互相遮挡，天边的海不会亮成一面镜子（Bruneton 2010 的拟合）。
float waterFresnel(float c,float rough){
 float s=sqrt(rough);
 return .02+.98*pow(1.-clamp(c,0.,1.),5.*exp(-2.69*s))/(1.+22.7*pow(s,1.5));
}
float sunGlitter(vec3 V,vec3 L,vec2 tilt,float rough){
 vec3 H=normalize(V+L);
 if(H.y<.05||L.y<.005)return 0.;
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
// 水体自身的颜色只由每米吸收 a 和后向散射 b 决定（双流近似）。k 是单程衰减，返回无限深的反照率。
vec3 deepWater(vec3 a,vec3 b,out vec3 k){
 vec3 r=1.+a/b;k=sqrt(a*(a+2.*b));
 r-=sqrt(r*r-1.);
 // 光出水面要折射一次，大半被水面压回去再散射：越浑的水越接近乳白。
 return .43*r/(1.-.54*r);
}
// 泡沫：门槛随覆盖率走，稀的只剩丝网，密的连成片；缩小以后直接取覆盖率，不留颗粒。grain 是细泡的明暗。
float foamLace(vec2 p,vec2 anchor,vec2 dx,vec2 dy,float amount,out float grain){
 float px=max(length(dx),length(dy));grain=.5;
 if(px>1.1)return amount*.92;
 // 只轻轻推歪一点：推得多了网眼会绕成漩涡，像大理石纹。
 vec2 warp=textureGrad(field,p*.031+fract(anchor*.031),dx*.031,dy*.031).ra-.5;
 vec3 a=textureGrad(photoGround,vec3(p/7.9+fract(anchor/7.9)+warp*.05,${foamLayer}.),dx/7.9,dy/7.9).rgb;
 vec3 b=textureGrad(photoGround,vec3(p.yx/2.3+fract(anchor.yx/2.3)-warp*.12,${foamLayer}.),dx.yx/2.3,dy.yx/2.3).rgb;
 grain=b.g;
 float hold=.49*a.r+.27*b.r+.24*b.g,soft=.038+.090*smoothstep(.025,.18,px),edge=.91-.88*amount;
 float cut=smoothstep(edge-soft,edge+soft,hold);
 return mix(cut*(.68+.32*smoothstep(edge,edge+.23,hold)),amount*.92,smoothstep(.14,1.1,px));
}
// 雨点打出的涟漪：每格一滴，圆环向外扩散，返回坡度。
vec2 rainRings(vec2 p,vec2 anchor,float t){
 // 两套格网在 160 米内各有整数格。先包回同一片世界坐标再取整，换渲染原点不会换掉雨滴。
 vec2 q=mod(p+mod(anchor,160.),160.);
 vec2 tilt=vec2(0.);
 for(int i=0;i<2;i++){
  vec2 g=q*(i==0?2.3:3.7)+float(i)*17.3,c=mod(floor(g),i==0?368.:592.),f=fract(g)-.5;
  float edge=1.-smoothstep(.35,.5,max(abs(f.x),abs(f.y)));
  vec3 h=fract(c.xyx*vec3(.1031,.1030,.0973));h+=dot(h,h.yzx+33.33);h=fract((h.xxy+h.yzz)*h.zyx);
  float life=t*(1.1+.5*h.z)+h.x*7.,age=fract(life);
  f-=(fract(h.xy*13.7+floor(life)*.618)-.5)*.5;
  float r=length(f),x=(r-age*.42)*24.;
  tilt+=f/max(r,.02)*sin(x)*exp(-x*x*.10)*(1.-age)*(1.-age)*edge;
 }
 return tilt;
}
`;
