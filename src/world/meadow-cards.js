import * as T from 'three';
import { hash, meadowRoots } from './meadow-plants.js';
import { fordShapeGLSL } from './ford.js';
import { snowLightGLSL } from './frozen-ground.js';

// 草簇图集开机现画。R 是明暗，G 是枯黄程度，B 是花和絮，存预乘色，颜色由着色器按地面底色给。
export const plant = { grass: 0, panicle: 1, tussock: 2, sedge: 3, lupin: 4, heath: 5, shrub: 6, lyme: 7 };
const W = 512, H = 256, PAD = 6;

function randomizer(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const byte = (v) => Math.round(255 * Math.min(1, Math.max(0, v)));
function ink(ctx, light, dry, bloom = 0) {
  ctx.fillStyle = ctx.strokeStyle = 'rgb(' + byte(light) + ',' + byte(dry) + ',' + byte(bloom) + ')';
}
function blade(ctx, x, y, reach, rise, sag, width) {
  const cx = x + reach * (.43 - .28*sag), cy = y - rise * (.60 + .23*sag);
  const tx = x + reach, ty = y - rise * (1 - sag * .37);
  ctx.beginPath();
  ctx.moveTo(x - width * 0.5, y);
  ctx.quadraticCurveTo(cx - width * 0.62, cy, tx, ty);
  ctx.quadraticCurveTo(cx + width * 0.62, cy + width * 0.4, x + width * 0.5, y);
  ctx.fill();
  return [tx, ty];
}
// 根颈在草片上错开，避免图集中央的空洞在每丛草里重复。每束叶片有自己的倒伏方向。
function turf(ctx, random, o) {
  const fans = [];
  for (let i = 0; i < o.count; i++) {
    const depth = i / o.count;
    const fan = fans[i%13] ??= {
      side: .12*((i*5)%13-6+1.24*(random()+random()-1)), height: .69+.31*random(), lean: random()-.48,
    };
    const side = fan.side+.18*(random()-.5);
    const x = W*(.50+side*.43);
    const rise = H*.96*o.tall*(1-.32*side*side)*fan.height*(.40+.60*random()**.62);
    const reach = (.46*side+.76*fan.lean+1.46*(random()-.5))*rise*o.lean;
    const dry = Math.min(1, Math.max(0, o.dry + (random() - 0.5) * 0.75 + (random() < o.straw ? 0.6 : 0)));
    ink(ctx, .14 + .30*depth + .52*random() + .085*fan.height, dry);
    blade(ctx, x, H - 3, Math.max(PAD - x, Math.min(W - PAD - x, reach)), rise, random() * o.sag, (o.width * (0.7 + 0.7 * random())));
  }
}
function stalk(ctx, x, reach, rise, width) {
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x, H - 3);
  ctx.quadraticCurveTo(x + reach * 0.3, H - rise * 0.7, x + reach, H - rise);
  ctx.stroke();
}
function leaf(ctx, x, y, angle, long, wide) {
  const dx = Math.cos(angle) * long, dy = Math.sin(angle) * long, nx = -Math.sin(angle) * wide, ny = Math.cos(angle) * wide;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + dx * 0.5 + nx, y + dy * 0.5 + ny, x + dx, y + dy);
  ctx.quadraticCurveTo(x + dx * 0.5 - nx, y + dy * 0.5 - ny, x, y);
  ctx.fill();
}

// 雪地取独立的枯茎和落叶矮柳。蓝通道记录朝天的枝梢挂雪。
function stubble(ctx, r, woody) {
  const roots = woody ? 4 : 7;
  for (let i = 0; i < roots; i++) {
    const center = W * (.17 + .66 * r()), drift = (r() - .38) * 76;
    const height = H * (.42 + .45 * r()), count = woody ? 4 : 3 + Math.floor(4 * r());
    for (let j = 0; j < count; j++) {
      const x = center + (r() - .5) * 35, y = H - 2;
      const dx = Math.max(18 - x, Math.min(W - 18 - x, drift + (r() - .5) * 152));
      const h = height * (.46 + .66 * r()), bend = (r() - .45) * .36;
      ink(ctx, .18 + r() * .47, woody ? .89 : .67 + .33 * r());
      ctx.lineWidth = (woody ? 4.7 : 2.2) * (.66 + .72 * r());
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + dx * (.32 + bend), y - h * .7, x + dx, y - h);
      ctx.stroke();
      for (let b = 0; b < (woody ? 6 : 2); b++) {
        const t = .28 + (.63 * (b + r())) / (woody ? 6 : 2);
        const px = x + dx * (t * t + 2 * (.32 + bend) * t * (1 - t));
        const py = y - h * t * (1.4 - .4 * t);
        const az = -1.5 + (b % 2 ? -1 : 1) * (.23 + r() * 1.04);
        const len = (woody ? 19 : 22) + 26 * r();
        ink(ctx, .23 + .48 * r(), .85);
        leaf(ctx, px, py, az, len, woody ? 3.4 : 5.2);
        if (woody && r() < .42) {
          ink(ctx, .82, .4, 1);
          leaf(ctx, px, py - 1, az, len * .84, 2.8);
        }
      }
      if (!woody && r() < .39) {
        ink(ctx, .66, .78);
        leaf(ctx, x + dx, y - h, Math.atan2(-h * .48, dx), 8 + 17 * r(), 3.1);
      }
    }
  }
}

const painters = [
  (ctx, r) => turf(ctx, r, { count: 300, tall: 1, lean: 0.62, dry: 0.3, straw: 0.12, sag: 0.8, width: 3.6 }),
  (ctx, r) => {
    turf(ctx, r, { count: 210, tall: 0.55, lean: 0.7, dry: 0.36, straw: 0.16, sag: 0.8, width: 3.4 });
    for (let i = 0; i < 11; i++) {
      const x = W * (.19 + .62 * r()), rise = H * (.47 + .48 * r()), reach = (r() - .39) * 105;
      ink(ctx, 0.38 + 0.22 * r(), 0.6 + 0.4 * r());
      stalk(ctx, x, reach, rise, 1.5);
      const length = 24 + r()*20;
      for (let k = 0; k < 12; k++) {
        const t = k / 12, y = H - rise + t * length, cx = x + reach * (1 - t * .19);
        const a = -Math.PI / 2 + (k % 2 ? 1 : -1) * (0.5 + 0.5 * r());
        leaf(ctx, cx, y, a, (5 + 10 * t) * (0.7 + 0.6 * r()), 1.7);
      }
    }
  },
  (ctx, r) => {
    turf(ctx, r, { count: 250, tall: 0.75, lean: 1.5, dry: 0.86, straw: 0.4, sag: 1, width: 3 });
    turf(ctx, r, { count: 110, tall: 1, lean: 0.95, dry: 0.42, straw: 0.2, sag: 0.9, width: 3 });
  },
  (ctx, r) => {
    turf(ctx, r, { count: 210, tall: 0.62, lean: 0.4, dry: 0.42, straw: 0.2, sag: 0.4, width: 3 });
    for (let i = 0; i < 11; i++) {
      const x = W * (0.21 + 0.58 * r()), rise = H * (0.52 + 0.43 * r()), reach = (r() - 0.3) * 40;
      ink(ctx, 0.5, 0.45);
      stalk(ctx, x, reach, rise, 1.7);
      for (let k = 0; k < 34; k++) {
        ink(ctx, 0.6 + 0.4 * r(), 0.2, 1);
        leaf(ctx, x + reach + (r() - 0.5) * 7, H - rise + (r() - 0.5) * 7, 0.5 + (r() - 0.5) * 2.8, 9 + 9 * r(), 2.6);
      }
    }
  },
  (ctx, r) => {
    // 鲁冰花：下面一层掌状叶，上面稀稀几支大花穗；G 记花穗高处，越高越白。
    for (let i = 0; i < 74; i++) {
      const x = W * (0.09 + 0.82 * r()), y = H * (0.36 + 0.60 * r()), light = 0.34 + 0.34 * r() + 0.30 * (1 - y / H);
      ink(ctx, light * 0.6, 0.2);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (r() - 0.5) * 24, H - 2);
      ctx.stroke();
      const tilt = 0.45 + 0.5 * r(), fingers = 9, turn = r() * 6.28;
      for (let k = 0; k < fingers; k++) {
        const a = turn + (k * 6.283) / fingers;
        ink(ctx, light + 0.2 * r() - 0.18 * Math.sin(a), 0.1 + 0.15 * r());
        const dx = Math.cos(a), dy = Math.sin(a) * tilt, n = Math.hypot(dx, dy);
        leaf(ctx, x, y, Math.atan2(dy, dx), 34 * n * (0.8 + 0.3 * r()), 4.6);
      }
    }
    for (const x0 of [.20, .37, .52, .63, .81]) {
      const x = W * (x0 + .09 * (r() - .5)), rise = H * (.49 + .47 * r()), reach = (r() - .58) * 66;
      ink(ctx, 0.40, 0.25);
      stalk(ctx, x, reach, rise, 3);
      const long = rise * (.28 + .16 * r()), whorls = Math.round(long / 8.3);
      for (let k = 0; k < whorls; k++) {
        const t = k / (whorls - 1), wide = 13.5 * (1 - 0.68 * t);
        for (const s of [-1, -0.35, 0.35, 1]) {
          ink(ctx, 0.35 + 0.6 * r(), Math.min(1, Math.max(0, (t - 0.42) * 2.4)), 0.8 + 0.2 * r());
          ctx.beginPath();
          ctx.ellipse(x + reach * (1 - (1 - t) * .43) + s * wide + (r() - 0.5) * 4, H - rise + long * (1 - t) + Math.abs(s) * 3 + (r() - 0.5) * 3,
            6.2 * (1 - 0.55 * t), 4.2 * (1 - 0.45 * t), s * 0.5, 0, 6.29);
          ctx.fill();
        }
      }
    }
  },
  (ctx, r) => {
    // 岩高兰、石楠：贴地的细枝，叶短而密。
    for (let i = 0; i < 360; i++) {
      const depth = i / 360, side = (r() + r()) - 1, x = W * 0.5 + side * W * 0.45;
      const rise = H * (0.18 + 0.5 * r()) * (1 - 0.5 * side * side), a = -Math.PI / 2 + side * 0.7 + (r() - 0.5) * 1.1;
      const tone = 0.14 + 0.42 * depth + 0.18 * r(), dry = r() < 0.2 ? 0.8 : 0.2 * r();
      const ex = x + Math.cos(a) * rise * 0.7, ey = H - 3 + Math.sin(a) * rise;
      ink(ctx, tone * 0.6, 0.9);
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(x, H - 3); ctx.lineTo(ex, ey); ctx.stroke();
      const flower = r() < 0.09 ? 1 : 0;
      for (let k = 0; k < 13; k++) {
        const t = 0.25 + (0.75 * k) / 13;
        ink(ctx, tone + 0.2 * r() * t, dry, flower * (t > 0.6 ? 0.8 : 0));
        leaf(ctx, x + (ex - x) * t, H - 3 + (ey - H + 3) * t, a + (k % 2 ? 1 : -1) * 0.75, 9 + 4 * r(), 2.7);
      }
    }
  },
  (ctx, r) => {
    // 矮桦、灰柳：枝从根颈散开，圆叶成簇。
    const twigs = [];
    for (let i = 0; i < 46; i++) {
      const side = r() * 2 - 1, a = -Math.PI / 2 + side * 1.12, long = H * (0.45 + 0.45 * r()) * (1 - 0.18 * Math.abs(side));
      const x = W * 0.5 + side * W * 0.16, ex = x + Math.cos(a) * long * 1.12, ey = H - 3 + Math.sin(a) * long;
      ink(ctx, 0.2 + 0.16 * r(), 1);
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(x, H - 3); ctx.lineTo(ex, ey); ctx.stroke();
      twigs.push([x, H - 3, ex, ey, i / 46]);
    }
    for (const [x, y, ex, ey, depth] of twigs)
      for (let k = 0; k < 34; k++) {
        const t = 0.22 + 0.8 * r(), px = x + (ex - x) * t + (r() - 0.5) * 34, py = y + (ey - y) * t + (r() - 0.5) * 24;
        ink(ctx, 0.16 + 0.28 * depth + 0.2 * r() + 0.3 * (1 - py / H), 0.12 + 0.35 * r());
        leaf(ctx, Math.max(12, Math.min(W - 12, px)), Math.max(12, Math.min(H - 4, py)), r() * 6.28, 9 + 6 * r(), 5);
      }
  },
  (ctx, r) => turf(ctx, r, { count: 95, tall: 1, lean: 0.55, dry: 0.42, straw: 0.25, sag: 0.9, width: 6 }),
  (ctx, r) => stubble(ctx, r, false),
  (ctx, r) => stubble(ctx, r, true),
];

export function meadowAtlas(half) {
  const canvas = document.createElement('canvas'), k = half ? 0.5 : 1;
  canvas.width = W * k;
  canvas.height = painters.length * H * k;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  painters.forEach((paint, i) => {
    ctx.save();
    ctx.scale(k, k);
    ctx.translate(0, i * H);
    ctx.beginPath();
    ctx.rect(3, 3, W - 6, H - 3);
    ctx.clip();
    ctx.lineCap = 'round';
    paint(ctx, randomizer(7919 + i * 613));
    ctx.restore();
  });
  // 十种草各自生成缩小图。草尖缩到几像素时，不会采到上一行的草根。
  const map = new T.DataArrayTexture(canvas, W * k, H * k, painters.length);
  map.magFilter = T.LinearFilter;
  map.premultiplyAlpha = true;
  map.flipY = false;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.anisotropy = 2;
  map.needsUpdate = true;
  return map;
}

export const cardSpan = (close) => (close ? 2.9 : 8.4);
// 根系散布到半格处。让四角高程覆盖到外侧，限制坡折处的外插误差。
export const rootRadius = (close) => cardSpan(close)*.44;
// 一档用时一秒。先后长出各簇，额外留百分之五档给同一簇在相邻格之间错时。
export const tuftBlend = .33;
const emergence = .95 - tuftBlend;
// 近处是两张斜交的草簇加一根独立的长叶，远处一簇一张朝向相机的卡片。簇的次序是乱的，低档只画前一段。
export function cardGeometry(close) {
  const position = [], uv = [], root = [], index = [], bare = [], span = cardSpan(close);
  const tufts = close ? 16 : 18;
  const roots = meadowRoots(tufts);
  function put(x, y, z, u, v, rx, rz, seed, kind) {
    position.push(x, y, z); uv.push(u, v); root.push(rx, rz, seed, kind);
    return position.length / 3 - 1;
  }
  for (let i = 0; i < tufts; i++) {
    const rx = (roots[i][0] - .5) * span, rz = (roots[i][1] - .5) * span;
    const seed = hash(i, 21, 77), turn = hash(i, 5, 31) * Math.PI;
    for (let k = 0; k < (close ? 2 : 1); k++) {
      const a = turn + k * (1.25 + 0.5 * hash(i, k, 8)), dx = Math.cos(a), dz = Math.sin(a);
      const lean = close ? (hash(i, k, 14) - .5) * .89 : 0, q = position.length / 3;
      // 叶尖朝同一侧倾斜，根部略收窄；俯看时两组叶片也不会重叠成一条线。
      for (const v of [0, 1]) for (const sign of [-1, 1]) {
        const w = sign * (.84 + .16 * v);
        put(close ? dx*w - dz*lean*v : w, v, close ? dz*w + dx*lean*v : 0, (sign + 1) / 2, v, rx, rz, seed, close ? 1 + .25 * k : 0);
      }
      index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      if (close && k === 0) bare.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
    if (close) {
      const a = hash(i, 0, 41) * 6.283, dx = Math.cos(a), dz = Math.sin(a);
      const h = .72 + .42 * hash(i, 0, 47), out = .22 + .51 * hash(i, 0, 59);
      const tone = hash(i, 0, 61), w = .014 + .01 * tone;
      const q = put(-dz*w, 0, dx*w, tone, 0, rx, rz, seed, 2);
      put(dz*w, 0, -dx*w, tone, 0, rx, rz, seed, 2);
      put(dx*out, h, dz*out, tone, 1, rx, rz, seed, 2);
      index.push(q, q + 1, q + 2);
      bare.push(q, q + 1, q + 2);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('tuft', new T.Float32BufferAttribute(root, 4));
  // 同一草根的茎、叶、花穗一起缩放。按根的序号错开时间，格子之间再错开少量相位。
  const rank = new Float32Array(root.length / 4), vertices = rank.length / tufts;
  const low = Math.ceil(tufts*.5), mid = Math.ceil(tufts*.66);
  for (let i = 0; i < tufts; i++) {
    const start = i < low ? -1 : i < mid ? emergence*(i-low)/(mid-low) : 1+emergence*(i-mid)/(tufts-mid);
    rank.fill(start, i*vertices, (i+1)*vertices);
  }
  g.setAttribute('tuftRank', new T.BufferAttribute(rank, 1));
  // 冬季只提交一张梢片和一根立茎，省掉压在雪下的交叉面。
  g.setIndex(index.concat(bare));
  g.setDrawRange(0, index.length);
  g.boundingSphere = new T.Sphere(new T.Vector3(0, 0.3, 0), span * 0.72 + 0.9);
  g.userData.perTuft = index.length / tufts;
  g.userData.perWinter = bare.length / tufts;
  g.userData.tufts = tufts;
  return g;
}

export function drawMeadow(g, level, winter) {
  const { tufts, perTuft, perWinter } = g.userData;
  const low = Math.ceil(tufts*.5), mid = Math.ceil(tufts*.66);
  const start = level < 1 ? low : mid, end = level < 1 ? mid : tufts;
  const count = start + Math.ceil((end-start)*Math.min(1,(level < 1 ? level : level-1)/emergence));
  if (winter && perWinter) g.setDrawRange(tufts * perTuft, perWinter * count);
  else g.setDrawRange(0, perTuft * count);
}

// cover: 主种、伴生种、伴生比例、割茬；bed: 坡面法线 xz、迎风裸露度、林地(+)或湿地(-)权重。
export function cardVertex(close, turfGLSL, visibilityGLSL) {
  return `
${visibilityGLSL}
uniform sampler2D islandPhoto;
uniform vec2 eye,offset,windPhase,innerBand,worldOrigin;uniform float reach,tallReach,windTravel;
attribute vec4 tuft,cover,bed,groundLift,edgeLift;
attribute float entering,tuftRank;
uniform float grassLevel;
uniform vec2 fordCenter,fordAxis;
varying vec3 turf,pos;varying vec4 cell;varying vec3 leafUV;varying vec3 light,bedN;
const vec2 frond[8]=vec2[8](vec2(.36,.52),vec2(.56,.62),vec2(.36,.62),vec2(.46,.56),vec2(.60,.66),vec2(.26,.44),vec2(.50,.62),vec2(.78,.70));
${turfGLSL}
${fordShapeGLSL}
void main(){
 vec3 ctr=instanceMatrix[3].xyz;
 // 同一格的所有根一起在环面上平移。种子由地理格号给，路肩处实例角度相同也不会排成行。
 vec2 center=worldOrigin+(ctr.xz+offset)*vec2(1.,-1.);
 float plot=parcelSeed(ivec2(floor(center/${close ? '2.5' : '7.'})));
 const float span=${cardSpan(close)},radius=${rootRadius(close).toFixed(3)};
 vec2 local=(fract(tuft.xy/span+.5+plot*vec2(13.71,51.29))-.5)*span;
 float seed=fract(tuft.z*7.31+plot*23.7);
 float kind=fract(tuft.z+plot*3.43)<cover.z?cover.y:cover.x;
 bool second=tuft.w>1.1&&tuft.w<1.5;
 bool lawn=length(instanceMatrix[1].xyz)<.40&&kind<3.&&tuft.w<1.5;
 // 矮草和稀疏灌丛容易露出交叉的底边。第二片在旁边扎根，到达格边时折回同一簇。
 if(second&&(kind<3.||cover.x<-.5||(kind>4.5&&kind<6.5))){
   vec2 stepOut=(fract(seed*vec2(14.1,67.3))-.5)*(lawn?.43:.54);
   local+=mix(stepOut,-stepOut,step(vec2(.5*span),abs(local+stepOut)));
   seed=fract(seed+.479);
 }
 vec3 root=(instanceMatrix*vec4(local.x,0.,local.y,1.)).xyz;
 float near=length(root.xz-eye);
 float limit=${close ? 'reach' : 'kind==1.||kind==3.||kind==4.||kind>=6.?tallReach:reach'};
 float fade=(1.-smoothstep(limit*.62,limit,near+min(4.,limit*.14)*(seed-.5)))*smoothstep(innerBand.x,innerBand.y,near)*(1.-entering);
 if(fract(grassLevel)>0.){
   float born=tuftRank+.05*fract(plot*10.431+tuft.z);
   fade*=smoothstep(born,born+${tuftBlend},grassLevel);
 }
 bool bladeOnly=tuft.w>1.5, woody=kind>4.5&&kind<6.5;
 if(ctr.y<-9999.||fade<.02||kind<-.5||(bladeOnly&&kind>=4.&&kind<=6.)){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec2 xy=worldOrigin+(root.xz+offset)*vec2(1.,-1.);
 float colony=meadowPatch(xy,0.),dry;
 if(kind==4.&&winter<.5){
   // 大花田内再按 5–8 米的斑块着花。近远景取同一块地，不随相机格网或原点改变。
   float flowers=meadowPatch(vec2(500000.,400000.)+4.*(xy-vec2(500000.,400000.)),0.);
   float vigor=smoothstep(.30,.74,.74*flowers+.26*colony);
   if(fract(seed*17.13)>.08+.91*vigor*vigor)kind=cover.y;
   if(kind<-.5){gl_Position=vec4(2.,2.,2.,1.);return;}
 }
 if(winter>.5){
   // 按草甸、迎风裸露度和几米宽的小斑块决定露出雪面的比例，单茎独立抽样。
   float hummock=meadowPatch(8.*(xy-vec2(500000.,400000.)),0.);
   float clump=smoothstep(.34,.71,.34*colony+.66*hummock+.12*bed.z);
   float keep=bladeOnly?mix(.015,.55,clump):woody?mix(.045,.48,clump):mix(.006,.14,clump);
   if(fract(seed*5.31+(bladeOnly?uv.x:0.))>keep){gl_Position=vec4(2.,2.,2.,1.);return;}
 }
 vec4 odd=fract(seed*vec4(13.7,29.3,47.9,71.3)+tuft.z*vec4(3.1,5.3,7.7,9.2));
 int species=int(kind+.5);
 vec2 ford=root.xz+offset-fordCenter;
 if(dot(ford,ford)<2704.){
   float run=dot(ford,fordAxis);vec2 shore=fordShape(run,dot(ford,vec2(-fordAxis.y,fordAxis.x)));
   if(shore.x<shore.y+2.2+1.4*sin(run*.47)&&abs(run)<46.){gl_Position=vec4(2.,2.,2.,1.);return;}
 }
 // 按草根所在象限，用格心、两边中点与一个角拟合坡面，避免跨沟插值。
 vec2 base=local/radius,side=step(vec2(0.),base),q=abs(base);
 vec2 edges=mix(edgeLift.xz,edgeLift.yw,side);
 float corner=mix(mix(groundLift.x,groundLift.y,side.x),mix(groundLift.z,groundLift.w,side.x),side.y);
 root.y+=mix(q.x*edges.x,mix(edges.y,corner,q.x),q.y);
 // 俯拍时让地表草叶接替直立的草簇，保留花序和灌木。
 vec3 toEye=cameraPosition-(root+vec3(offset.x,0.,offset.y));
 bedN=vec3(bed.x,sqrt(max(.05,1.-dot(bed.xy,bed.xy))),bed.y);
 vec3 view=normalize(toEye);
 float detail=(1.-smoothstep(3.,8.,length(toEye)))*(1.-winter);
 float overhead=smoothstep(.28+.27*detail,.64+.31*detail,max(view.y,dot(view,bedN)));
 if(kind<3.||kind==5.)fade*=1.-overhead;
 else if(kind==3.||kind==6.)fade*=1.-.24*overhead;
 if(fade<.04){gl_Position=vec4(2.,2.,2.,1.);return;}
 turf=turfTone(xy,colony,bed.z,max(vec2(0.),vec2(bed.w,-bed.w)),cover.w,near,dry);
 float grow=length(instanceMatrix[1].xyz)*(.63+.67*seed)*(species==5?1.:.78+.44*colony);
 float grassy=species<3?1.:0.;
 grow*=mix(1.,species==5?.8:species==6?.74:.42,winter)*mix(1.,.93,wetness);
 // 草穗高矮和枝条倒伏互相独立，近远处共享同一片草甸的长势。
 grow*=mix(species==4?.75+.41*odd.y:1.,.38+1.33*odd.x*odd.x,winter);
 // 割草改变茎高，保留逐渐变疏的两侧，避免截出直角边。
 vec2 size=frond[species]*grow*fade*mix(vec2(1.),vec2(species==1?.24:.39,.88),cover.w*grassy);
 if(species==4){
   // 花序朝向由草根决定，同簇的花在交叉面上高矮错开。
   size*=second?vec2(.62+.34*odd.z,1.):vec2(.92+.26*odd.w,.88+.38*odd.z);
 }
 if(species<4)size*=vec2(.89+.2*odd.z,1.04+.25*odd.w);
 if(lawn)size*=vec2(.85+.45*odd.z,.64+.31*odd.x);
 // 同一根系内，高而窄的穗与铺开的低草交错。左右梢高不等，避免一排相同的圆顶。
 float tussock=(woody?.74:grassy)*(1.-.72*winter);
 float grade=smoothstep(.015,.31,dot(bed.xy,bed.xy));
 // 低草铺开，穗茎拔节。近处的风向与小片草甸的长势共用世界坐标。
 float heath=grade*smoothstep(.34,.74,bed.z)*(1.-winter);
 float wild=grassy*detail*(1.-cover.w);
 float stem=smoothstep(.60,.97,odd.y);
 size.x*=1.+wild*(.25+.45*stem-.25*odd.z)+heath*(woody?.67+.61*stem:.12+.37*stem);
 size.y*=1.+wild*(.22-.26*stem)+heath*(woody?.49:.15);
 float spread=odd.y-.5;
 size.y*=(1.+.44*spread*tussock)*(1.-grade*(.34+.37*odd.w));
 size.x*=1.+(.33*(odd.x-.5)-.26*spread)*tussock;
 if(!bladeOnly)size.x*=1.+.91*(odd.z-.5)*(uv.x-.5)*tussock;
 // 低草和丛生草的图层顶端留白超过 15%。裁去空白，中景再收低叶冠。
 int tileIndex=winter>.5?(woody?9:8):species;
 if(species==0&&winter<.5&&odd.y>.87&&cover.w==0.)tileIndex=1;
 float topUV=tileIndex==0||tileIndex==2?.87:1.;
 float crown=bladeOnly?1.:topUV*mix(tileIndex==0?.78:tileIndex==2?.83:1.,1.,detail);
 size.x*=crown;
 // 雪面上露的是细高的枯茎，不是宽扁的草垫。
 size*=mix(vec2(1.),vec2(1.3,.62),winter);
 vec3 blade;
 if(tuft.w<.5){
   vec2 away=(root.xz-eye)/max(.01,near);
   float a=(seed-.5)*(1.1+.62*tussock);
   away=mat2(cos(a),sin(a),-sin(a),cos(a))*away;
   blade=vec3(-away.y*position.x*size.y,position.y*size.x,away.x*position.x*size.y);
   // 远处卡片向后倒一点，俯看时仍有盖度。
   blade.xz+=away*position.y*size.x*(.45+.48*(odd.w-.5)*tussock);
 }else{
   blade=mat3(instanceMatrix)*vec3(position.x,0.,position.z)/max(.01,length(instanceMatrix[0].xyz));
   blade=vec3(blade.x*(tuft.w>1.5?size.x:size.y),position.y*size.x,blade.z*(tuft.w>1.5?size.x:size.y));
 }
 float top=max(0.,position.y*size.x);
 float twist=(odd.w-.5)*(tuft.w<.5?0.:mix(1.4,4.,winter));
 blade.xz=mat2(cos(twist),sin(twist),-sin(twist),cos(twist))*blade.xz;
 blade.xz+=(odd.zy-.5)*top*mix(.25,1.3,winter);
 if(species==4)blade.xz+=(odd.xz-.5)*top*.29;
 // 与雨丝共享风程，天气渐变时草浪的相位保持连续。
 float gustTime=(windTravel-4.2*seconds)/10.8;
 float gust=sin(dot(root.xz,vec2(.092,.047))+windPhase.x-.77*seconds-.53*gustTime);
 float ripple=sin(dot(root.xz,vec2(-.21,.16))+windPhase.y-1.71*seconds-.61*gustTime+seed*2.);
 float stiff=species==5?.25:species==4?.3:species==6?.5:1.;
 float bend=stiff*top*(.35+top)*(.10+wind*(.55+.45*gust+.16*ripple));
 vec2 windDir=vec2(.92,.40)+vec2(-.40,.92)*tussock*(.72*(odd.x-.5)+.21*ripple);
 blade.xz+=top*wild*(.16*windDir*(1.-stem)+.65*(odd.xz-.5));
 blade.xz+=windDir*bend*(1.3+.64*(odd.w-.5)*tussock);
 blade.y-=bend*(.10+.22*wind);
 // 先算风偏与倒伏，再沿坡面调整。迎风坡的草尖不埋土，背风坡也不悬空。
 // 根贴坡，茎梢向上。整幅草尖完全顺坡时会连成一排斜线。
 vec2 ramp=-bed.xy/max(.4,bedN.y);
 ${close ? '' : `
 // 远草横跨数米，草簇朝向沿用同一局部坡面的斜率。
 vec2 fit=(edges+q.yx*(corner-edges.x-edges.y))*(2.*side-1.)/radius;
 vec2 lateral=instanceMatrix[2].xz;
 vec2 plane=instanceMatrix[0].xz*fit.x+lateral*(fit.y/max(.04,dot(lateral,lateral)));
 ramp=mix(ramp,plane,.73*grade);
 `}
 blade.y+=dot(blade.xz,ramp)*(1.-grade*uv.y*(.44+.44*odd.x));
 // 盖住坡面三角形与草根插值之间的高度差。保留梢高，避免远处只剩悬空的底边。
 vec3 p=root+blade;
 vec2 fold=abs(groundLift.xy+groundLift.wz);
 float depth=${close ? '.052' : '.113'}+min(${close ? '.042' : '.092'},.29*max(fold.x,fold.y));
 p.y-=.02+(1.-uv.y)*depth;
 p.xz+=offset;
 pos=p;
 cell=vec4(kind,dry,seed,lawn?.75:tuft.w);
 float flip=seed>.5?1.-uv.x:uv.x;
 leafUV=vec3(bladeOnly?uv:vec2(mix(.012,.988,flip),mix(.992,.03,uv.y*topUV)),float(tileIndex));
 vec3 lit=root;lit.xz+=offset;lit.y+=.12;
 light=vec3(max(0.,dot(bedN,sun)),castVisibility(lit)*localSunlight(lit),uv.y*crown);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
}
export const cardFragment = `
uniform highp sampler2DArray meadowMap;uniform float cameraRange,thick;
varying vec3 turf,pos;varying vec4 cell;varying vec3 leafUV;varying vec3 light,bedN;
${snowLightGLSL}
void main(){
 vec4 t;
 float high=light.z,coverage=1.;
 float tip=smoothstep(.34,.735,high)*(1.-winter)*(1.-step(3.5,cell.x));
 if(cell.w>1.5)t=vec4(.42+(.35+.15*winter)*high+.16*(leafUV.x-.5),clamp(cell.y*.5+.7*leafUV.x*leafUV.x,0.,1.),0.,1.);
 else{
   vec2 texel=leafUV.xy*vec2(textureSize(meadowMap,0).xy);
   float lod=max(0.,.5*log2(max(dot(dFdx(texel),dFdx(texel)),dot(dFdy(texel),dFdy(texel)))));
   t=texture(meadowMap,leafUV);
   // 缩小后的稀疏叶尖仍然透光，低处隐进真正的草床。
   float side=abs(leafUV.x-.5);
   float width=1.-smoothstep(.09,.44,side);
   float threshold=mix(.23,mix(.11,.065,winter),smoothstep(.5,5.,lod));
   threshold*=1.-.69*tip;
   coverage=smoothstep(threshold,threshold+mix(.39,.14,tip),t.a*width);
   if(coverage<.09)discard;
   t.rgb/=max(t.a,.02);
 }
 // 草叶本身已用覆盖率混合，贴近镜头时连续淡出。
 if(cameraRange>0.)coverage*=smoothstep(cameraRange*.63,cameraRange,1./gl_FragCoord.w);
 // 在光照和雾之前剔除几乎透明的像素，避免它们挡住后排茎叶。
 float range=length(pos-cameraPosition);
 float away=smoothstep(10.,56.,range);
 float rooted=smoothstep(.12,.63,high);
 float glint=max(tip,step(1.5,cell.w)*rooted*(1.-winter));
 float foliage=1.-step(.35,t.b);
 float nearLeaf=(1.-smoothstep(3.,9.,range))*foliage*(1.-winter);
 int kind=int(cell.x+.5);
 float density=mix(.075,.56,rooted);
 if(kind>=3)density=mix(.10,kind==4?.72:.57,rooted);
 density=mix(density,.88-.21*away,glint);
 // 近处的叶身能遮住背后的草，根颈渐隐以免在坡面上露出草片底边。
 if(kind<3)density=mix(density,.93*smoothstep(.115,.37,high),nearLeaf);
 density=mix(density,.92,max(winter,1.-foliage));
 coverage*=density;
 if(coverage<.084||high<.06)discard;
 vec3 straw=mix(vec3(.555,.505,.345),vec3(.50,.405,.27),autumn);
 float pigment=clamp(t.g*(.55+.75*cell.y)+.12*(cell.z-.5)+autumn*.24,0.,1.);
 vec3 c;
 if(kind<4){
   c=mix(turf*vec3(.94,1.05,.88),mix(turf,straw,.72),pigment);
   if(kind==3)c=mix(c,vec3(.33,.38,.20),.25);
 }else if(kind==4){
   c=mix(vec3(.155,.264,.112),vec3(.31,.408,.224),clamp(t.r*.8+cell.z*.3,0.,1.));
   c=mix(c,turf*vec3(.74,1.03,.88),.33);
   c=mix(c,vec3(.46,.40,.25),autumn*.8);
 }else if(kind==5){
   c=mix(vec3(.25,.29,.155),vec3(.41,.325,.215),t.g);
   c=mix(c,mix(vec3(.47,.17,.095),vec3(.42,.30,.14),cell.z),autumn*(.35+.5*step(.45,cell.z)));
   c=mix(c,turf,.30);
 }else if(kind==6){
   c=mix(vec3(.225,.31,.13),vec3(.35,.385,.215),t.g+.3*(cell.z-.5));
   c=mix(c,mix(vec3(.47,.18,.08),vec3(.55,.37,.13),cell.z),autumn*.84*step(t.g,.85));
   c=mix(c,turf,.15);
 }else c=mix(vec3(.27,.34,.255),vec3(.47,.44,.31),pigment);
 float shade=mix(.61,1.54,t.r);
 if(kind==4)shade=mix(.78,1.25,t.r);
 c*=shade*mix(.83,1.,rooted);
 vec3 V=(cameraPosition-pos)/max(range,.001);
 float overhead=smoothstep(.38,.77,V.y);
 if(t.b<.35){
   float closeToBed=kind==5?.66:.24;
   c=mix(c,turf,max(closeToBed,.75*smoothstep(32.,70.,range)));
 }
 if(t.b>.35&&winter<.5){
   vec3 bloom=kind==4?mix(mix(vec3(.14,.09,.31),mix(vec3(.33,.28,.58),vec3(.43,.30,.53),cell.z),t.r),vec3(.64,.62,.72),smoothstep(.45,1.,t.g))*mix(.70,1.,smoothstep(.3,.8,high)):kind==3?vec3(.80,.79,.72)*(.72+.4*t.r):vec3(.50,.30,.42);
   if(kind==4){
     // 同一花序下端较深，顶部有尚未张开的淡紫花苞，晚开的花保留一部分绿萼。
     float late=smoothstep(.60,.95,cell.z);
     vec3 petals=mix(vec3(.34,.31,.51),vec3(.57,.46,.61),smoothstep(.15,.64,cell.z));
     bloom=mix(bloom,mix(petals,vec3(.78,.75,.82),t.g),.32+.36*cell.z);
     bloom=mix(bloom,c,.63*late*(1.-t.g));
     bloom=mix(bloom,mix(turf,vec3(.47,.33,.18),.31),max(autumn,winter));
   }
   if(kind==3)bloom=mix(bloom,c,autumn*.7);
   c=bloom;
 }
 if(kind!=5&&kind!=6)c=mix(c,vec3(.70,.58,.35)*max(shade,.85),winter*.8);
 else if(kind==6)c=mix(c,vec3(.42,.34,.25)*max(shade,.85),winter*.8);
 // 雪埋住根部、梢上挂一点，露出来的是枯黄草尖。
 float frosted=winter*max(.22*smoothstep(.55,.95,high+.25*(t.r-.5))+.58*t.b,1.-smoothstep(.10,.55,high));
 c=mix(c,vec3(.80,.84,.88),frosted);
 c*=1.-wetness*.16;
 float crown=kind==5?mix(1.02,.93,away):mix(kind==2?.79+.055*(1.-smoothstep(.30,.56,sun.y)):kind<4?.74:.87,.75,away);
 c*=mix(1.,mix(crown,.88,overhead),(1.-winter)*(1.-.9*autumn)*(kind==4?.4+.21*foliage:1.));
 // 背光坡的叶底收不到地表反光。近处的茎叶互相遮光，远处过渡到叶冠色。
 float tucked=smoothstep(.022,.205,dot(bedN.xz,bedN.xz));
 float shelter=mix(.076,.008,smoothstep(.62,.88,light.x))*tucked+.09*smoothstep(.125,.255,sun.y-light.x);
 c*=1.-(1.-winter)*foliage*(.037*thick+.151*autumn+.113*(1.-smoothstep(.07,.29,sun.y))+shelter*thick*(1.-away));
 // 秋季枯草和凋谢的花穗都落入赭色草床，低角度时前排茎叶遮挡更多。
 c*=1.-.16*autumn*(1.-overhead);
 c=mix(c,turf*.84,(1.-rooted)*foliage*.52*(1.-winter)*(1.-autumn));
 // 细茎偏亮，背阴叶保留草床的冷色。
 float back=max(0.,-dot(V,sun));
 float strawTip=glint*clamp(.3+t.r-.45*cell.z,0.,1.);
 float sunlit=smoothstep(.055,.4,light.x)*light.y;
 c*=1.+strawTip*(.16+.18*light.x+.10*cell.y)*(1.-.74*away)*sunlit*(1.-back);
 c*=1.-glint*(.10*(1.-sunlit)+.09*back);
 // 叶根互相遮挡，贴近地面的视角能看见沿叶脉透过来的暖色。
 float contrast=kind<3?(.065-.17*tucked)*glint+.75*(t.r-.555)-.32*(1.-rooted)
                      :.34*glint*(1.-.75*tucked)+.38*(t.r-.52)-.24*(1.-rooted);
 c*=1.+nearLeaf*contrast;
 // 光只能穿过朝阳的叶尖，背阴坡不接收额外直射光。
 float through=back*back*back*(1.-cloud*.8)*(1.-.6*away)*smoothstep(.10,.41,light.x)*rooted;
 float diffuse=light.x*(.78+.36*high)+through*.17;
 c+=c*vec3(.25,.24,.03)*through*light.y*daylight;
 vec3 lampBase=c;moonDiffuse=.55;
 c=illuminate(c,diffuse,light.y);
 float skylight=daylight*(1.-smoothstep(.18,.35,sun.y))*(1.-smoothstep(5.,17.,range));
 c+=vec3(.046,.062,.072)*skylight*foliage*(.17+.95*rooted)*(1.-winter);
 c=mix(c,snowLight(lampBase,c,vec3(0.,1.,0.),light.y,1.),max(frosted,.65*winter));
 // 掠射光主要落在朝向灯的叶尖。根部被前排遮住，远处一像素内有多片草和暗地。
 float opening=smoothstep(.06,.84,high);
 vec3 E=headLight(pos,bedN,.06+.05*opening);
 float leafLight=(.44+.37*opening)*(.82+.27*t.r);
 leafLight*=1.-.35*smoothstep(16.,78.,range);
 lampBase=mix(lampBase,vec3(dot(lampBase,vec3(.24,.64,.12))),.18*autumn);
 E*=mix(leafLight,.82,winter);
 c=haze(c,-V,range,pos.y);
 gl_FragColor=vec4(finishColor(c,toScene(lampBase)*E*airTransmit),coverage);
}`;
