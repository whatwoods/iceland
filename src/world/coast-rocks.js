// 南岸的岩石地标：雷尼斯的柱状玄武岩崖和海里的三组石柱。全部现算，不占包体。
// 表面编号沿用地标材质：79 海岸岩壁，81 草坡，85 柱状节理。
import { stackProfile } from './site-nature.js';
const column = 85;

function hash(i, k = 0) {
  const n = Math.sin(i * 91.17 + k * 47.63) * 41758.317;
  return n - Math.floor(n);
}
const fade = (t) => t * t * (3 - 2 * t);
function value(x, y) {
  const i = Math.floor(x), j = Math.floor(y), a = fade(x - i), b = fade(y - j);
  const h = (p, q) => hash(p * 57 + q * 131, 3);
  return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
}

// 一根六棱柱，分几节错动；顶面是断口。
function prism(m, o) {
  const { x, z, r, low, high, lean = [0, 0], tint, turn = 0, segments = 2, seed = 0, cap, open = false, shadow = -99 } = o;
  const corner = (k) => {
    const a = turn + (k + .5) * Math.PI / 3;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const cuts = [low];
  for (let s = 1; s < segments; s++) cuts.push(low + (high - low) * (s + .55 * (hash(seed, s) - .5)) / segments);
  cuts.push(high);
  const shift = (s, y) => [
    (hash(seed + s, 11) - .5) * r * .2 + lean[0] * (y - low),
    (hash(seed + s, 17) - .5) * r * .2 + lean[1] * (y - low),
  ];
  for (let s = 0; s < segments; s++) {
    const a = cuts[s], b = cuts[s + 1], shade = .9 + .2 * hash(seed + s, 23);
    for (let k = 0; k < 6; k++) {
      const [ax, az] = corner(k), [bx, bz] = corner(k + 1);
      // 背对海的两个面永远看不见。
      if (!open && az + bz < -.9 * r) continue;
      m.grid(1, 1, (u, v) => {
        const y = a + (b - a) * v, [sx, sz] = shift(s, y);
        return [x + sx + bx + (ax - bx) * u, y, z + sz + bz + (az - bz) * u];
      }, (u, v) => {
        // 洞里照不到光。
        const g = a + (b - a) * v < shadow ? .28 : 1;
        return tint.map((c) => c * shade * g);
      }, column);
    }
  }
  const [sx, sz] = shift(segments - 1, high);
  m.grid(6, 1, (u, v) => {
    const k = u * 6, [px, pz] = corner(Math.round(k));
    return [x + sx + px * v, high + (1 - v) * r * .22 * (hash(seed, 31) - .2), z + sz + pz * v];
  }, () => cap || tint.map((c) => c * 1.16), cap ? 81 : column);
}

// 雷尼斯山脚的柱状节理：柱宽不到一米、成百上千根。崖脚断柱成阶，中段笔直，上层歪斜错乱，顶上盖一层枯黄草。
// 迪霍拉里的棕褐凝灰岩：石拱网格和它背后的地形崖面（land-material.js）共用。
// 大块色斑加水平层理为主，少量竖裂缝和鸟粪白痕。
export const tuffGLSL = `
float coastNoise(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 vec4 h=fract(sin(vec4(dot(i,vec2(12.99,78.23)),dot(i+vec2(1,0),vec2(12.99,78.23)),dot(i+vec2(0,1),vec2(12.99,78.23)),dot(i+vec2(1,1),vec2(12.99,78.23))))*437.585);
 return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
}
// 岬角一带地形露岩的范围。u 指向外海；x 是岩色比例，y 是外海小岛区（整座露岩，也不画浪带）。
vec2 dyrRockAt(vec2 xy,float slope,float altitude){
 vec2 d=xy-vec2(493671.,321496.);
 vec2 l=vec2(dot(d,vec2(-.766,-.643)),dot(d,vec2(-.643,.766)));
 float zone=(1.-smoothstep(430.,520.,abs(l.y)))*smoothstep(-520.,-420.,l.x)*(1.-smoothstep(300.,380.,l.x));
 float islet=zone*smoothstep(-135.,-115.,l.x);
 return vec2(max(zone*smoothstep(.09,.2,slope)*smoothstep(3.,9.,altitude),islet*smoothstep(-.5,.2,altitude)),islet);
}
// 石拱和岬角的岩层以同一实地点为原点。车辆跨 192 米格时层纹位置不变。
vec3 dyrFrame(vec3 world){return world-vec3(493671.,0.,-321496.);}
vec3 dyrTuff(vec3 world,float grit){
 float along=dot(world.xz,vec2(-.766,.643));
 float warp=coastNoise(vec2(along*.022,world.y*.03)+3.);
 float y=world.y+9.*(warp-.5)+along*.035;
 float blot=coastNoise(vec2(along,world.y*1.4)*.028+19.),patch1=coastNoise(vec2(along,world.y*1.3)*.11+5.);
 float bed=coastNoise(vec2(along*.012,y*.23)+57.),thin=coastNoise(vec2(along*.05,y*.95)+23.);
 vec3 c=mix(vec3(.225,.182,.142),vec3(.475,.385,.272),smoothstep(.22,.78,.65*blot+.35*bed));
 c=mix(c,vec3(.30,.285,.262),smoothstep(.55,.85,patch1)*.55);
 c*=(.86+.28*bed)*(.90+.20*thin)*(.83+.34*patch1)*(.72+.60*grit);
 float crack=smoothstep(.76,.90,coastNoise(vec2(along*.19+1.6*warp,world.y*.022)+41.));
 c*=1.-.30*crack;
 float guano=smoothstep(.64,.84,coastNoise(vec2(along*.55,world.y*.045)+83.))*smoothstep(.50,.75,coastNoise(vec2(along*.045,world.y*.06)+91.));
 c=mix(c,vec3(.58,.56,.50),guano*.4);
 return c*mix(.45,1.,smoothstep(.8,7.,world.y+4.*(blot-.5)));
}
`;

export const coastGLSL = `

${tuffGLSL}
vec3 coastColumn(vec3 world,inout vec3 N,vec3 paint,float dist){
 if(st.z>79.38){
  // 快速冷却的熔岩在拱上顺着曲面断裂。接近水线时低处变湿，向阳顶面覆草。
  vec3 a=abs(normalize(objectNormal));a*=a;a*=a;a/=max(.001,dot(a,vec3(1.)));
  vec3 p=local;
  p.y+=.7*coastNoise(p.xz*.26);
  vec3 nearRock=texture(photoGround,vec3(p.xy*.45,2.)).rgb*a.z
      +texture(photoGround,vec3(p.yz*.45,2.)).rgb*a.x
      +texture(photoGround,vec3(p.xz*.42,2.)).rgb*a.y;
  float fine=dot(vec3(.29,.58,.13),nearRock);
  vec2 q=p.xy+p.z*vec2(.49,.67);
  float stain=texture2D(field,q*.057).a, moss=texture2D(field,q*.41).r;
  float light=paint.r*paint.g;
  N=tilted(N,.057*fine*(1.-smoothstep(80.,210.,dist)));
  float wet=1.-smoothstep(.65,3.8,world.y+1.3*(moss-.65));
  vec3 rock=mix(vec3(.105,.108,.13),vec3(.34,.30,.255),stain);
  rock*=mix(vec3(1.),vec3(.56,.61,.68),wet)*(.41+1.44*fine);
  float turf=smoothstep(.29,.8,N.y+.59*(stain-.5)+.38*(moss-.5))*smoothstep(4.3,9.7,world.y);
  return light*mix(rock,mix(vec3(.122,.139,.064),vec3(.38,.34,.14),stain)*(.53+1.11*moss),turf);
 }
 if(abs(st.z-79.25)<.10){
  world=dyrFrame(world);
  // 迪霍拉里：崖面是凝灰岩，朝上的面盖一层薄草皮。
  float along=dot(world.xz,vec2(-.766,.643));
  float g=dot(texture(photoGround,vec3(vec2(along,world.y)*.083,2.)).rgb,vec3(.27,.61,.12));
  float near=1.-smoothstep(200.,1200.,dist);
  float turf=smoothstep(.62,.86,N.y+.22*(coastNoise(world.xz*.13)-.5))*smoothstep(24.,34.,world.y);
  N=tilted(N,(g-.35)*.9*near);
  vec3 c=dyrTuff(world,g);
  vec3 grass=mix(vec3(.135,.150,.060),vec3(.250,.200,.100),smoothstep(.3,.7,coastNoise(world.xz*.06+7.)))*(.55+1.2*g);
  return mix(c,grass,turf)*paint.r;
 }
 // 蓝分量很低的是崖顶枯草。
 if(paint.b<paint.r*.55){
  float tuft=texture2D(field,world.xz*.19).a,clump=texture2D(field,world.xz*.047+world.y*.011).r;
  return paint*(.45+.9*tuft)*(.65+.7*clump);
 }
 float face=fract(st.x*3.5)*2.,seed=fract(paint.r*41.3+paint.g*17.1);
 float aa=7.*fwidth(st.x)+.018;
 float near=1.-smoothstep(90.,320.,dist);
 // 棱缝和横向节理。
 float joint=(1.-smoothstep(.0,.07+aa,min(face,1.-face)))*near;
 // 相邻柱上同一层断口有小错动，水痕从断面往下延伸。
 vec4 seam=texture2D(field,local.xy*vec2(.17,.31)+local.z*.09);
 float run=world.y*(.69+.04*seed)+.67*seed+.19*seam.r+.062*local.x;
 float fracture=(1.-smoothstep(.0,.018+.5*fwidth(run),abs(fract(run*.55)-.5)))*near*smoothstep(.32,.73,seam.a);
 // 用柱体的本地米坐标求差分。全岛坐标在近处只精确到约三厘米，
 // 会把棱面上的岩纹截成成排的色块。迎海面与侧面按自身切向展开。
 vec2 horizontal=normalize(vec2(objectNormal.z,-objectNormal.x)+vec2(.0001,0.));
 vec2 q=abs(objectNormal.y)>.72?local.xz:vec2(dot(local.xz,horizontal),local.y);
 vec3 grit=texture(photoGround,vec3(q*vec2(.37,.29),2.)).rgb;
 float g=dot(grit,vec3(.27,.61,.12));
 float wear=texture2D(field,q*vec2(.031,.047)).r,stain=texture2D(field,q*vec2(.11,.013)).a;
 // 风化壳每米的起伏为毫米级，不能把半米级的颗粒高度放大到单个像素。
 N=tilted(N,(g*.038-.012*fracture)*near);
 float damp=1.-smoothstep(2.,9.,world.y+3.*(wear-.5)+2.*(seam.r-.5));
 vec3 c=paint*(.65+.96*g)*(.71+.53*wear)*(.75+.46*stain)*(1.-.46*joint)*(1.-.52*fracture);
 c*=mix(vec3(1.),vec3(.47,.53,.61),damp);
 c*=.72+.28*smoothstep(.0,.35,st.y+.21*(seam.a-.5));
 c=mix(c,c*vec3(1.10,1.02,.86),smoothstep(.6,.85,wear)*.5);
 return mix(c,vec3(.40,.37,.20)*(.6+.9*g),smoothstep(.6,.92,N.y)*smoothstep(.45,.7,stain)*smoothstep(9.,16.,world.y)*.8);
}`;
const basalt = 79, meadow = 81;

// 一根细六棱柱：只做朝海的四个面和断口顶面。
function column6(m, x, z, r, low, high, lean, tint, seed, segments, cap) {
  const corners = [3, 2, 1, 0, 5].map((k) => {
    const a = (k + .5) * Math.PI / 3 + (hash(seed, 3) - .5) * .35;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  let a = low, sx = 0, sz = 0;
  for (let s = 0; s < segments; s++) {
    const b = s === segments - 1 ? high : low + (high - low) * (s + 1 + .7 * (hash(seed, s + 7) - .5)) / segments;
    const from = a, ox = sx, oz = sz;
    m.grid(7, 1, (u, v) => {
      const i = Math.round(u * 7), c = corners[(i + 1) >> 1], y = from + (b - from) * v;
      return [x + ox + c[0] + lean[0] * (y - low), y, z + oz + c[1] + lean[1] * (y - low)];
    }, () => tint, basalt);
    a = b;
    if (s === segments - 1) break;
    sx = (hash(seed, s + 11) - .5) * r * .3;
    sz = (hash(seed, s + 17) - .5) * r * .3;
  }
  m.grid(6, 1, (u, v) => {
    const k = Math.round(u * 6), c = corners[k % 6 === 5 ? 0 : k % 5];
    const px = k === 5 ? Math.cos(4.5 * Math.PI / 3) * r : c[0], pz = k === 5 ? Math.sin(4.5 * Math.PI / 3) * r : c[1];
    return [x + sx + px * v + lean[0] * (high - low), high + (1 - v) * r * .3 * (hash(seed, 31) - .3), z + sz + pz * v + lean[1] * (high - low)];
  }, () => cap || tint.map((c) => c * 1.3), cap ? meadow : basalt);
}

export function basaltCliff(m, fine, groundAt) {
  const pitch = fine ? .8 : 1.7, step = pitch * .84, half = 92, cave = -34, span = 10;
  const foot = [];
  for (let u = -half; u <= half; u += 4) {
    let v = 46;
    // 地标原点在山坡上（海拔约 11 米），滩面在它下面 9 米；柱脚要落到滩上。
    while (v > -40 && groundAt(u, v) < -6.2) v -= 1;
    foot.push(v);
  }
  const line = (u) => {
    const t = Math.min(foot.length - 1.001, Math.max(0, (u + half) / 4)), i = Math.floor(t);
    let sum = 0, n = 0;
    for (let k = -3; k <= 4; k++) if (foot[i + k] !== undefined) { sum += foot[i + k]; n++; }
    return sum / n + 2.2 * Math.sin(u * .083) + 1.1 * Math.sin(u * .31);
  };
  const tall = (u) => {
    const end = Math.min(1, Math.max(0, (half - Math.abs(u)) / 34));
    return (27 + 17 * Math.exp(-(((u - 8) / 40) ** 2)) + 7 * (value(u * .06, 2) - .5)) * fade(end);
  };
  // 从前往后：台阶（约 6 米深）、直柱墙、上层乱柱。
  const stairs = Math.round(5.6 / step), wall = stairs + Math.max(2, Math.round(1.8 / step)), rows = wall + Math.max(3, Math.round(2.6 / step));
  const count = Math.floor(2 * half / pitch);
  let front = new Float32Array(count).fill(-9), id = 0;
  const crest = [];
  for (let j = 0; j < rows; j++) {
    const made = new Float32Array(count).fill(-9);
    for (let i = 0; i < count; i++) {
      id++;
      const u = -half + (i + .5 * (j % 2)) * pitch, height = tall(u);
      if (height < 1.5) continue;
      const x = u + (hash(id, 1) - .5) * pitch * .18;
      const back = j >= wall ? (j - wall) / (rows - wall) : 0;
      const z = line(u) + 7 - j * step - (j >= wall ? .5 : 0) + (hash(id, 2) - .5) * pitch * .25;
      const land = groundAt(x, z), one = hash(id, 4);
      // 台阶从崖脚的实际地面起算，不然会埋进沙里。
      const sill = groundAt(u, line(u) + 6.5);
      // 成束的柱子一起高一起低。
      const bunch = value(u * .33 + j * .6, j * .47), broad = value(u * .09, j * .11);
      let rise, segments = 1, lean = [.01 * Math.sin(u * .07), -.008], cap = null;
      if (j < stairs) {
        const t = (j + 1) / stairs;
        rise = sill + .4 + t * t * 7 + bunch * bunch * 6 * (.12 + t) + broad * 4 * t + Math.floor(one * 3) * .4;
      } else if (j < wall) {
        rise = sill + height * (.70 + .12 * broad + .06 * bunch) + (j - stairs) * .5 + one * .6;
        segments = fine ? 2 : 1;
      } else {
        const group = Math.floor((u + half + 4 * value(u * .2, 1)) / 7) + Math.floor(back * 2) * 71;
        rise = sill + height * (.84 + .32 * value(u * .13, j * .5) + .03 * one);
        lean = [(hash(group, 41) - .5) * .9, -.02 - .12 * hash(group, 43)];
        segments = fine ? 2 : 1;
        if (j === rows - 1 || hash(id, 6) < .2) cap = [.50, .41, .17];
      }
      rise = sill + (rise - sill) * Math.min(1, height / 24);
      const top = Math.max(land + .25 + one * .3, rise);
      made[i] = top;
      const d = Math.abs(u - cave) / span;
      const arch = d < 1 ? sill + 10 * Math.sqrt(1 - d * d) + one * .8 : 0;
      // 前排挡住的下半截不做。
      let low = Math.max(land - 1.5, Math.min(front[i], front[(i + count - 1) % count], front[(i + 1) % count]) - 1.5);
      low = Math.min(low, top - .6);
      if (arch > 1 && j < wall) {
        if (top < arch + 1.5) { made[i] = -9; continue; }
        low = arch;
      }
      const inside = d < 1 && j >= wall && top < arch + 6 ? .4 : 1;
      const shade = (.91 + .18 * hash(id, 5)) * (.73 + .51 * value(u * .11, j * .2)) * inside;
      column6(m, x, z, pitch * .58, low, top, lean, [.35 * shade, .354 * shade, .35 * shade], id, segments, cap);
      if (j === rows - 1) crest.push([u, z + lean[1] * (top - low), top]);
    }
    front = made;
  }
  // 柱缝后面衬一层暗岩，挡住穿出来的山坡草皮；洞里这一面几乎全黑。
  m.grid(fine ? 72 : 36, 3, (u, v) => {
    const x = -half + 8 + u * (2 * half - 16), z = line(x) + 7 - (wall - .3) * step, sill = groundAt(x, line(x) + 6.5);
    const high = tall(x) * .76 * Math.min(1, tall(x) / 24);
    return [x, sill - 2 + v * (high + 2), z];
  }, (u) => Math.abs(-half + 8 + u * (2 * half - 16) - cave) < span * .65 ? [.045, .042, .038] : [.36, .34, .30], basalt);
  // 崖顶枯黄草：从柱头上翻过来，往后接进山坡。
  if (crest.length > 3) {
    const n = crest.length - 1;
    m.grid(Math.min(n, fine ? 220 : 90), 9, (u, v) => {
      const [x, z, top] = crest[Math.round(u * n)];
      const zz = z + 2.4 - v * 30;
      const land = groundAt(x, zz);
      const roll = Math.min(1, v * 5);
      const lump = (value(x * .6, v * 9) - .5) * 1.8 + (value(x * .17, v * 4) - .5) * 3.2;
      // 柱头往后先鼓起一道草檐，再贴着后面的山坡铺下去。
      const drape = (top - 1.6 + 2.4 * roll) * (1 - v) + (land + 2) * v + 5.5 * Math.sin(Math.min(1, v * 1.7) * Math.PI);
      return [x, Math.max(drape, land + 3 * (1 - v * .5) * roll) + lump * roll, zz];
    }, (u, v) => {
      const t = .75 + .5 * value(u * 130, v * 21), green = value(u * 23 + 5, v * 6);
      return [(.54 - .2 * green) * t, (.43 - .06 * green) * t, .17 * t];
    }, basalt);
  }
}

// 一座海蚀尖塔：底宽顶尖，沿节理削成棱面。
function spire(m, fine, o) {
  const { x, z, h, rx, rz = rx * .75, lean = [0, 0], taper = .8, tip = .08, seed, tint } = o;
  const cols = fine ? 56 : 18, rows = fine ? 40 : 12;
  const facets = [];
  for (let k = 0; k < 7; k++) facets.push([k / 7 * Math.PI * 2 + hash(seed, k) * .9, .74 + .34 * hash(seed, k + 9)]);
  m.grid(cols, rows, (u, v) => {
    const a = u * Math.PI * 2;
    let r = 9;
    for (const [dir, dist] of facets) {
      const c = Math.cos(a - dir);
      if (c > .15) r = Math.min(r, dist / c);
    }
    r = Math.min(r, 1.25);
    const wrap = [Math.cos(a), Math.sin(a)];
    const ridge = value(wrap[0] * 5 + seed, wrap[1] * 5 + v * 1.4) - .5;
    const rough = value(wrap[0] * 2.2 + v * 6, wrap[1] * 2.2 + seed) - .5;
    const ledge = value(v * 9 + seed, wrap[0] + wrap[1]) - .5;
    const profile = tip + (1 - tip) * Math.pow(Math.max(0, 1 - v), taper);
    const k = r * profile * (1 + .34 * ridge + .42 * rough * (.35 + v) + .22 * ledge)
      * (o.surface ? 1 : stackProfile(seed, a, v, ridge, ledge));
    const y = -2.5 + (h + 2.5) * v + (v > .7 ? 4.5 * ledge * (v - .7) / .3 : 0);
    return [x + wrap[0] * rx * k + lean[0] * v * v, y, z + wrap[1] * rz * k + lean[1] * v * v];
  }, (u, v) => {
    const s = .8 + .4 * value(u * 23 + seed, v * 5);
    // 鸟粪的白痕和顶上一点枯苔。
    if (o.surface) return [s * o.tone, s * o.tone, s * o.tone];
    const white = Math.max(0, value(u * 31, v * 4 + seed) - .68) * 2.2 * Math.max(0, 1 - Math.abs(v - .55) * 2.4);
    const moss = Math.max(0, v - .62) * Math.max(0, value(u * 17 + 3, v * 11) - .45) * 2;
    return [tint[0] * s + white * .3 + moss * .07, tint[1] * s + white * .3 + moss * .06, tint[2] * s + white * .28];
  }, o.surface || column);
}

// 三组石柱：靠岸的是带锯齿双峰的大金字塔，中间一座多齿的岩堡，外面是细长的独柱。
// place 把“视线右方、远离海滩”的米数换成地标局部坐标。
export function seaStacks(m, fine, place) {
  const dark = [.205, .19, .17];
  const stacks = [
    { x: -62, z: 0, h: 48, rx: 37, rz: 26, taper: .66, tip: .1, seed: 3 },
    { x: -68, z: 2, h: 66, rx: 17, rz: 14, taper: .58, tip: .13, lean: [-3, 0], seed: 5 },
    { x: -47, z: -2, h: 58, rx: 13, rz: 11, taper: .5, tip: .15, lean: [3, 0], seed: 8 },
    { x: -86, z: 6, h: 30, rx: 15, taper: .7, seed: 13 },
    { x: -30, z: 5, h: 22, rx: 13, taper: .5, tip: .2, seed: 14 },
    { x: 8, z: 70, h: 34, rx: 17, rz: 11, taper: .42, tip: .2, seed: 21 },
    { x: 2, z: 70, h: 46, rx: 7.5, taper: .55, tip: .14, seed: 22 },
    { x: 16, z: 70, h: 40, rx: 6.5, taper: .5, tip: .16, lean: [2, 0], seed: 23 },
    { x: 74, z: -3, h: 62, rx: 11, rz: 9, taper: .36, tip: .24, lean: [-5, 0], seed: 31 },
    { x: 78, z: -2, h: 21, rx: 12, taper: .55, tip: .15, seed: 33 },
  ];
  for (const s of stacks) {
    const [x, z] = place(s.x, s.z), lean = s.lean ? place(s.lean[0], 0) : [0, 0], zero = place(0, 0);
    spire(m, fine, { ...s, x, z, lean: s.lean ? [lean[0] - zero[0], lean[1] - zero[1]] : [0, 0], tint: dark });
  }
  for (const [u, w, r] of [[-60, 0, 46], [8, 70, 22], [75, -3, 15]]) {
    const [x, z] = place(u, w);
    m.grid(46, 3, (a, v) => {
      const t = a * Math.PI * 2, radius = r * (.8 + v * .42 + .1 * Math.sin(t * 7));
      return [x + radius * Math.cos(t), .5 + .9 * Math.sin(v * Math.PI) * (.7 + .3 * Math.sin(t * 5)), z + radius * .78 * Math.sin(t)];
    }, 0xe0e6df, 7);
  }
}

// 迪霍拉里：一道伸进海里的高崖，近海端穿一个大拱，崖顶平坦。u 沿岬角指向外海，z 是厚度方向。
export function headland(m, fine, groundAt) {
  // 崖面走 coastColumn 里的崖壁分支（79.25），颜色分量是亮度。
  const start = -172, end = 78, cliff = 79.25;
  // 根部往西北弯，接到地形里的岬角高地上。
  const bend = (u) => 112 * Math.pow(Math.min(1, Math.max(0, (-30 - u) / 135)), 1.3);
  const top = (u) => {
    const land = 1 - Math.min(1, Math.max(0, (u + 165) / 120));
    const saddle = Math.exp(-(((u + 18) / 30) ** 2)), prow = Math.exp(-(((u - 56) / 26) ** 2));
    return 54 + 27 * land - 7 * saddle + 9 * prow + 3.5 * (value(u * .055, 4) - .5) + 1.6 * (value(u * .21, 9) - .5);
  };
  // 拱洞：圆拱，跨 64 米、高 36 米；靠海那侧留一根粗柱。
  const hole = (u) => {
    const x = (u - 10) / 32;
    return Math.abs(x) >= 1 ? -4 : -4 + 40 * Math.sqrt(1 - x * x) * (1 + .05 * (value(u * .21, 17) - .5));
  };
  const half = (u) => {
    const tip = Math.min(1, Math.max(0, (end - u) / 12));
    return (22 + 7 * (value(u * .03, 2) - .5) + 17 * Math.exp(-(((u - 52) / 24) ** 2)) + 26 * Math.max(0, (-u - 30) / 120)) * (.55 + .45 * Math.sqrt(tip));
  };
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const depth = (u, y, side) => {
    // 水平层理：每层各自进出，层间是窄台阶；上面叠大块鼓包、小块棱角和几道竖裂缝。
    const layer = (y + 6 * (value(u * .03, 11) - .5) + u * .035) / 7.5, k = Math.floor(layer);
    const off = (n) => value(u * .045 + side * 13, n * 5.37) - .5;
    const ledge = off(k) + (off(k + 1) - off(k)) * smooth(.7, 1, layer - k);
    const bulge = value(u * .048 + side * 9, y * .05) - .5, block = value(u * .19 + side * 3, y * .16) - .5;
    const crack = smooth(.68, .86, value(u * .13 + side * 2, y * .014 + 5));
    // 近水面被浪掏进去，中段鼓出，崖顶收一点。
    const t = y / top(u);
    const profile = 1.14 - .2 * t * t - .2 * Math.exp(-(((y - 3) / 4) ** 2)) + .1 * Math.exp(-(((t - .34) / .22) ** 2));
    return bend(u) + side * (half(u) * profile + 6 * ledge + 13 * bulge + 4 * block - 5 * crack);
  };
  const cols = fine ? 150 : 56, rows = fine ? 46 : 14;
  const along = (a) => start + (end - start) * a;
  const paint = (a) => {
    const u = along(a);
    const k = 1 - .24 * Math.min(1, Math.max(0, (u - 46) / 16));
    return [k, k, k];
  };
  const shaded = () => [.7, .7, .7];
  for (const side of [-1, 1])
    m.grid(cols, rows, (a, v) => {
      const u = along(side > 0 ? a : 1 - a), low = hole(u), y = low + (top(u) - low) * v;
      return [u, y, depth(u, y, side)];
    }, paint, cliff);
  // 崖顶和拱腹把两面接起来。
  m.grid(cols, fine ? 8 : 4, (a, v) => {
    const u = along(a), y = top(u), z = depth(u, y, -1) + (depth(u, y, 1) - depth(u, y, -1)) * v;
    return [u, y + Math.sin(v * Math.PI) * 1.7 * value(u * .09, v * 5) , z];
  }, paint, cliff);
  m.grid(fine ? 72 : 28, fine ? 10 : 3, (a, v) => {
    const u = -22 + 64 * a, y = hole(u), z = depth(u, y, 1) + (depth(u, y, -1) - depth(u, y, 1)) * v;
    return [u, y + ((value(u * .17, v * 7) - .5) * 5 + (value(u * .5, v * 19) - .5) * 1.6) * Math.sin(v * Math.PI), z];
  }, () => [.6, .6, .6], cliff);
  m.grid(fine ? 18 : 8, rows, (a, v) => {
    const y = -4 + (top(end) + 4) * v, front = depth(end, y, 1), back = depth(end, y, -1);
    return [end + Math.sin(a * Math.PI) * (6 + 3 * value(a * 7, y * .09)), y, front + (back - front) * a];
  }, shaded, cliff);
  // 岬角两侧地形里的小岛和西南外海的礁，外面裹同一种岩壁（地形那层在 land-material.js 里涂成岩色）。
  for (const [x, z, height, rx, rz, seed] of [[62, -53, 44, 24, 19, 51], [34, -47, 34, 23, 17, 53], [54, 46, 29, 24, 16, 57], [118, -4, 15, 24, 15, 61], [-45, -376, 88, 56, 52, 67]])
    spire(m, fine, { x, z, h: height, rx, rz, taper: .42, tip: .34, lean: [0, 0], seed, surface: cliff, tone: .92 });
}

// 迪霍拉里灯塔：白色两层方楼，当中起方塔，红色灯笼顶。
export function lighthouse(m, x, z, ground) {
  const white = 0xe4e2da, dark = 0x2e3438, red = 0xa33a2c, y = ground - .3;
  m.box(x, y, z, 12, 6.2, 8.6, white);
  m.box(x, y + 6.2, z, 12.6, .45, 9.2, 0xbdb9ae);
  m.box(x, y + 6.6, z, 5.2, 6.4, 5.2, white);
  m.box(x, y + 13, z, 6, .4, 6, 0xbdb9ae);
  m.rings(x, y + 13.4, z, [[0, 1.9, 1.9], [2.5, 1.9, 1.9]], 12, dark, 8);
  m.rings(x, y + 15.9, z, [[0, 2.3, 2.3], [.3, 2.2, 2.2], [1.3, 1.3, 1.3], [1.9, .12, .12]], 12, red);
  for (const side of [-1, 1]) {
    for (let k = -2; k <= 2; k++) if (k) m.box(x + k * 2.3, y + 2.2, z + side * 4.32, 1.1, 1.7, .08, dark);
    m.box(x, y + 8.6, z + side * 2.62, 1, 1.6, .08, dark);
  }
  m.box(x, y, z + 4.34, 1.5, 2.6, .1, red);
}

// 阿尔纳斯塔皮的石拱：整座由玄武岩柱拼成，圆洞透海，两翼矮下去接进岸壁。
// 阿尔纳斯塔皮。左肩较高，右肩另有一个斜透的小孔。
// 用连续的断面连接前壁、后壁、洞顶和岩顶，两档使用相同的净空。
export function stapiArch(m, fine) {
  const ridge=[[-20,4.8],[-16.2,15.6],[-13.1,16.3],[-8.3,15.2],[-5.6,13.6],
    [-3.9,14.1],[-1.1,12.1],[2.5,14.4],[7.7,13.6],[10,12.1],[14.1,6.9],
    [16.4,5.4],[18.4,5.1],[21.3,3.2],[23,1.5]];
  const seam = x => {
    let i=1;
    while(i<ridge.length-1 && ridge[i][0]<x)i++;
    const [a,u]=ridge[i-1], [b,v]=ridge[i];
    return u+(v-u)*(x-a)/(b-a);
  };
  // 主拱的内壁比临海面深，中心略偏向左肩。
  const floor = x => {
    const d=(x+.83)/6.32;
    return 8.15*Math.sqrt(Math.max(0,1-d*d))+.57-.3*d;
  };
  const shape=(x,y,z)=>{
    const radius=3.45+.4*Math.sin(.76*x)+.75*(value(x*.41,y*.18)-.5)+1.39*(1-fade(Math.min(1,Math.max(0,y/6))));
    const skew=.53*Math.sin(x*.4)+.67*Math.cos(x*.15+.13*y);
    const a=value(x*.83+z*.72, .89*y), b=value(x*.34-y*.23,z*.62+y*.06);
    const c=value(x*2.2,y*1.95-z), d=value(.73*x-z*.18,.93*y+z*.47);
    const shift=.48*(a-.5)+.72*(b-.5)+.36*(c-.5);
    return [x+shift-.58*Math.sin(y*.41+x*.3)*Math.min(1,Math.abs(x-11.1)*.34),y+.55*(c-.5)+.88*(d-.5)+.75*(b-.5),
      skew+z*(radius+.62*(c-.5)+.67*(d-.5))+shift];
  };
  // 分段时让洞口的下沿精确落在岸边断面上，两档都能对齐。
  const passage=x=>{
    const d=(x+.83)/6.32;
    return Math.abs(d)>=1 ? -3 : floor(x)-3.65*d**10;
  };
  const small=x=>Math.sqrt(Math.max(0,1-((x-11.1)/1.19)**2));
  const bridge=x=>{
    const v=(seam(x)+passage(x))*.5;
    const t=fade(Math.min(1,Math.max(0,(Math.abs(x-11.1)-1.19)/1.85)));
    return (6.71-.69*(x-11.1))*(1-t)+v*t;
  };
  const rim=x=>bridge(x)+1.71*small(x), ledge=x=>bridge(x)-1.55*small(x);
  const X=t=>-20+43*t;
  const rollers=fine?13:6;
  // 边界采样对齐。外壁在洞顶以下、洞顶以上分两块，贯通孔在两层交界处张开。
  const columns=fine?119:56,rows=fine?15:8;
  const shade=(x,y,z)=>{
    const depth=1-Math.abs(z);
    const light=.79+.40*value(.62*x+.24*y,.29*y-z)+.2*value(.27*x,.24*y+z);
    return [light,1-.68*depth*fade(Math.min(1,Math.max(0,(seam(x)-y)/3))),.6];
  };
  function slab(start,end) {
    const y=(x,t)=>start(x)*(1-t)+end(x)*t;
    for (const z of [-1,1]){
      m.grid(columns,rows,(u,v)=>shape(X(u),y(X(u),v),z),
        (u,v)=>shade(X(u),y(X(u),v),z),79.45);
    }
    for (const x of [-20,23]){
      m.grid(rollers,rows,(u,v)=>shape(x,y(x,v),u*2-1),
        (u,v)=>shade(x,y(x,v),u*2-1),79.45);
    }
  }
  slab(passage,ledge);
  slab(rim,seam);
  for(const line of [seam,passage,rim,ledge]){
    const hole=line===ledge||line===rim;
    const lo=hole? Math.floor(columns*(11.1-1.19+20)/43):0;
    const hi=hole? Math.ceil(columns*(11.1+1.19+20)/43):columns;
    const x=u=>X((lo+u*(hi-lo))/columns);
    m.grid(hi-lo,rollers,(u,v)=>shape(x(u),line(x(u)),2*v-1),
      (u,v)=>shade(x(u),line(x(u)),v*2-1),79.45);
  }
  // 岩足和潮沟里的断块。首尾保留两米以上的水下余量，退潮也不会悬空。
  const boulders=fine?76:28;
  for(let i=0;i<boulders;i++){
    const s=i%2?-1:1;
    const x=s*(6.7+13.3*hash(i,11)),z=(2*hash(i,18)-1)*(3.9+6.5*hash(i,15));
    const r=.34+1.77*hash(i,24)**2;
    const h=.23+1.44*r*(.58+hash(i,28))-.10*Math.abs(z);
    const c=.86+.25*hash(i,27);
    m.rings(x,0,z,[[-3,r,r],[.54*h,r*.92,r*.83],[h,r*.6,r*.4,r*.15],
      [h+.27*r,.02,.02,r*.12]],fine?8:6,()=>[c,1,.4],79.45,1.35);
  }
}
