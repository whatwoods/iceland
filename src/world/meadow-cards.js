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
  const cx = x + reach * 0.36, cy = y - rise * (0.72 + sag * 0.35);
  const tx = x + reach, ty = y - rise * (1 - sag * 0.55);
  ctx.beginPath();
  ctx.moveTo(x - width * 0.5, y);
  ctx.quadraticCurveTo(cx - width * 0.62, cy, tx, ty);
  ctx.quadraticCurveTo(cx + width * 0.62, cy + width * 0.4, x + width * 0.5, y);
  ctx.fill();
  return [tx, ty];
}
// 越靠后的叶越暗；根部挤在一起，左右边缘稀疏，卡片不留竖直切边。
function turf(ctx, random, o) {
  for (let i = 0; i < o.count; i++) {
    const depth = i / o.count, side = (random() + random() + random()) / 1.5 - 1;
    const x = W * 0.5 + side * W * 0.44, edge = 1 - 0.55 * side * side;
    const rise = H * 0.93 * o.tall * edge * (0.34 + 0.66 * random() ** 0.7);
    const reach = (side * 0.35 + (random() - 0.5) * 1.5) * rise * o.lean;
    const dry = Math.min(1, Math.max(0, o.dry + (random() - 0.5) * 0.75 + (random() < o.straw ? 0.6 : 0)));
    ink(ctx, 0.2 + 0.42 * depth + 0.26 * random(), dry);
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
  (ctx, r) => turf(ctx, r, { count: 300, tall: 0.86, lean: 0.62, dry: 0.3, straw: 0.12, sag: 0.8, width: 3.6 }),
  (ctx, r) => {
    turf(ctx, r, { count: 210, tall: 0.55, lean: 0.7, dry: 0.36, straw: 0.16, sag: 0.8, width: 3.4 });
    for (let i = 0; i < 14; i++) {
      const x = W * (0.16 + 0.68 * r()), rise = H * (0.62 + 0.32 * r()), reach = (r() - 0.5) * 70;
      ink(ctx, 0.38 + 0.22 * r(), 0.6 + 0.4 * r());
      stalk(ctx, x, reach, rise, 1.5);
      for (let k = 0; k < 15; k++) {
        const t = k / 15, y = H - rise + t * 44, cx = x + reach * (1 - t * 0.16);
        const a = -Math.PI / 2 + (k % 2 ? 1 : -1) * (0.5 + 0.5 * r());
        leaf(ctx, cx, y, a, (5 + 10 * t) * (0.7 + 0.6 * r()), 1.7);
      }
    }
  },
  (ctx, r) => {
    turf(ctx, r, { count: 250, tall: 0.7, lean: 1.5, dry: 0.86, straw: 0.4, sag: 1, width: 3 });
    turf(ctx, r, { count: 110, tall: 0.86, lean: 0.95, dry: 0.42, straw: 0.2, sag: 0.9, width: 3 });
  },
  (ctx, r) => {
    turf(ctx, r, { count: 210, tall: 0.62, lean: 0.4, dry: 0.42, straw: 0.2, sag: 0.4, width: 3 });
    for (let i = 0; i < 11; i++) {
      const x = W * (0.14 + 0.72 * r()), rise = H * (0.6 + 0.3 * r()), reach = (r() - 0.3) * 40;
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
    for (const x0 of [.25, .38, .67, .82]) {
      const x = W * (x0 + .09 * (r() - .5)), rise = H * (.57 + .38 * r()), reach = (r() - .62) * 41;
      ink(ctx, 0.40, 0.25);
      stalk(ctx, x, reach, rise, 3);
      const long = rise * (.32 + .19 * r()), whorls = Math.round(long / 8.3);
      for (let k = 0; k < whorls; k++) {
        const t = k / (whorls - 1), wide = 17 * (1 - 0.72 * t);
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
// 一档用时一秒。先后长出各簇，额外留百分之五档给同一簇在相邻格之间错时。
export const tuftBlend = .33;
const emergence = .95 - tuftBlend;
// 近处是交叉的弯折卡片加真叶片，远处一簇一张朝向相机的卡片。簇的次序是乱的，低档只画前一段。
export function cardGeometry(close) {
  const position = [], uv = [], root = [], index = [], bare = [], span = cardSpan(close);
  const tufts = close ? 46 : 74;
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
      const lean = close ? (hash(i, k, 14) - 0.5) * 0.7 : 0, rows = close ? 2 : 1, start = position.length / 3;
      for (let j = 0; j <= rows; j++) for (const s of [-1, 1]) {
        const v = j / rows, off = lean * v * v;
        put(close ? dx * s - dz * off : s, v, close ? dz * s + dx * off : 0, (s + 1) / 2, v, rx, rz, seed, close ? 1 + .25 * k : 0);
      }
      for (let j = 0; j < rows; j++) {
        const q = start + j * 2;
        index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
        if (close && k === 0) bare.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    }
    if (close) for (let b = 0; b < 4; b++) {
      // 真叶片从同一簇里挑出来，给近景轮廓。
      const a = hash(i, b, 41) * 6.283, dx = Math.cos(a), dz = Math.sin(a), r = 0.16 * hash(i, b, 43);
      const h = 0.45 + 0.75 * hash(i, b, 47), w = 0.0085 * (0.7 + 0.7 * hash(i, b, 53)), out = h * (0.15 + 0.75 * hash(i, b, 59));
      const x = dx * r * 2, z = dz * r * 2, tone = hash(i, b, 61), sag = 0.3 * hash(i, b, 67);
      const q = put(x - dz * w, 0, z + dx * w, tone, 0, rx, rz, seed, 2);
      put(x + dz * w, 0, z - dx * w, tone, 0, rx, rz, seed, 2);
      put(x + dx * out * 0.36 - dz * w, h * 0.62, z + dz * out * 0.36 + dx * w, tone, 0.6, rx, rz, seed, 2);
      put(x + dx * out * 0.36 + dz * w, h * 0.62, z + dz * out * 0.36 - dx * w, tone, 0.6, rx, rz, seed, 2);
      put(x + dx * out, h * (1 - sag), z + dz * out, tone, 1, rx, rz, seed, 2);
      index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2, q + 2, q + 3, q + 4);
      if (b < 3) bare.push(q, q + 1, q + 2, q + 1, q + 3, q + 2, q + 2, q + 3, q + 4);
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
  // 冬季只提交一张梢片和三根立茎，省掉压在雪下的交叉面。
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
uniform vec2 eye,offset,windPhase,innerBand,worldOrigin;uniform float reach,windTravel;
attribute vec4 tuft,cover,bed,groundLift;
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
 const float span=${cardSpan(close)};
 vec2 local=(fract(tuft.xy/span+.5+plot*vec2(13.71,51.29))-.5)*span;
 float seed=fract(tuft.z*7.31+plot*23.7);
 float kind=fract(tuft.z+plot*3.43)<cover.z?cover.y:cover.x;
 bool second=tuft.w>1.1&&tuft.w<1.5;
 bool lawn=length(instanceMatrix[1].xyz)<.40&&kind<3.&&tuft.w<1.5;
 // 草坪和稀疏灌丛容易露出交叉的底边。第二片在旁边扎根，到达格边时折回同一簇。
 if(second&&(lawn||cover.x<-.5||(kind>4.5&&kind<6.5))){
   vec2 stepOut=(fract(seed*vec2(14.1,67.3))-.5)*(lawn?.43:.54);
   local+=mix(stepOut,-stepOut,step(vec2(.5*span),abs(local+stepOut)));
   seed=fract(seed+.479);
 }
 vec3 root=(instanceMatrix*vec4(local.x,0.,local.y,1.)).xyz;
 float near=length(root.xz-eye);
 float fade=(1.-smoothstep(reach*.62,reach,near+min(4.,reach*.14)*(seed-.5)))*smoothstep(innerBand.x,innerBand.y,near)*(1.-entering);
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
   if(fract(seed*17.13)>.065+.86*vigor*vigor)kind=cover.y;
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
 // 车辙旁的凹沟和坡折处，四角插值会跨过格心。用格心的实测高程修正草根。
 vec2 base=local/(span*.36),uvRoot=.5+.5*base;
 float centerLift=.25*dot(groundLift,vec4(1.));
 float weight=${close ? 'max(0.,1.-.5*dot(base,base))' : 'max(0.,1.-base.x*base.x)*max(0.,1.-base.y*base.y)'};
 root.y+=mix(mix(groundLift.x,groundLift.y,uvRoot.x),mix(groundLift.z,groundLift.w,uvRoot.x),uvRoot.y)-weight*centerLift;
 turf=turfTone(xy,colony,bed.z,max(vec2(0.),vec2(bed.w,-bed.w)),cover.w,near,dry);
 float grow=length(instanceMatrix[1].xyz)*(.72+.5*seed)*(species==5?1.:.78+.44*colony);
 float grassy=species<3?1.:0.;
 grow*=mix(1.,.30,cover.w*grassy)*mix(1.,species==5?.8:species==6?.74:.42,winter)*mix(1.,.93,wetness);
 // 草穗高矮和枝条倒伏互相独立，近远处共享同一片草甸的长势。
 grow*=mix(species==4?.75+.41*odd.y:1.,.38+1.33*odd.x*odd.x,winter);
 vec2 size=frond[species]*vec2(grow*(species<3?1.+2.4*cover.w:1.),grow)*(species==1&&cover.w>.3?.7:1.)*fade;
 if(species==4&&second)size*=vec2(.72+.28*odd.z,.91);
 if(lawn)size*=vec2(.85+.45*odd.z,.64+.31*odd.x);
 // 同一根系内，高而窄的穗与铺开的低草交错。左右梢高不等，避免一排相同的圆顶。
 float tussock=(woody?.74:grassy)*(1.-.72*winter);
 float grade=smoothstep(.015,.31,dot(bed.xy,bed.xy));
 float spread=odd.y-.5;
 size.y*=(1.+.44*spread*tussock)*(1.-grade*(.34+.37*odd.w));
 size.x*=1.+(.33*(odd.x-.5)-.26*spread)*tussock;
 if(!bladeOnly)size.x*=1.+.91*(odd.z-.5)*(uv.x-.5)*tussock;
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
 // 与雨丝共享风程，天气渐变时草浪的相位保持连续。
 float gustTime=(windTravel-4.2*seconds)/10.8;
 float gust=sin(dot(root.xz,vec2(.092,.047))+windPhase.x-.77*seconds-.53*gustTime);
 float ripple=sin(dot(root.xz,vec2(-.21,.16))+windPhase.y-1.71*seconds-.61*gustTime+seed*2.);
 float stiff=species==5?.25:species==4?.3:species==6?.5:1.;
 float bend=stiff*top*(.35+top)*(.10+wind*(.55+.45*gust+.16*ripple));
 vec2 windDir=vec2(.92,.40)+vec2(-.40,.92)*tussock*(.72*(odd.x-.5)+.21*ripple);
 blade.xz+=windDir*bend*(1.3+.64*(odd.w-.5)*tussock);
 blade.y-=bend*(.10+.22*wind);
 // 先算风偏与倒伏，再沿坡面调整。迎风坡的草尖不埋土，背风坡也不悬空。
 bedN=vec3(bed.x,sqrt(max(.05,1.-dot(bed.xy,bed.xy))),bed.y);
 // 根贴坡，茎梢向上。整幅草尖完全顺坡时会连成一排斜线。
 vec2 ramp=-bed.xy/max(.4,bedN.y);
 ${close ? '' : `
 // 远草横跨数米，沟沿的中心坡度不能直接套在两侧。四角实测高差给出每簇自己的局部坡向。
 vec2 fit=vec2(mix(groundLift.y-groundLift.x,groundLift.w-groundLift.z,uvRoot.y),
               mix(groundLift.z-groundLift.x,groundLift.w-groundLift.y,uvRoot.x))/(span*.72);
 vec2 lateral=instanceMatrix[2].xz;
 vec2 plane=instanceMatrix[0].xz*fit.x+lateral*(fit.y/max(.04,dot(lateral,lateral)));
 ramp=mix(ramp,plane,.73*grade);
 `}
 blade.y+=dot(blade.xz,ramp)*(1.-grade*uv.y*(.44+.44*odd.x));
 vec3 p=root+blade;p.y-=.02;p.xz+=offset;
 pos=p;
 cell=vec4(kind,dry,seed,lawn?.75:tuft.w);
 // 割过的草不留圆顶，只取草簇中段。
 float flip=.5+(seed>.5?.5-uv.x:uv.x-.5)*(species<3?1.-.5*cover.w:1.);
 int tileIndex=winter>.5?(woody?9:8):species;
 leafUV=vec3(bladeOnly?uv:vec2(mix(.012,.988,flip),mix(.992,.03,uv.y)),float(tileIndex));
 vec3 lit=root;lit.xz+=offset;lit.y+=.12;
 light=vec3(max(0.,dot(bedN,sun)),castVisibility(lit)*localSunlight(lit),uv.y);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
}
export const cardFragment = `
uniform highp sampler2DArray meadowMap;uniform float cameraRange,ditherPhase,thick;
varying vec3 turf,pos;varying vec4 cell;varying vec3 leafUV;varying vec3 light,bedN;
${snowLightGLSL}
void main(){
 vec4 t;
 float high=light.z;
 if(cell.w>1.5)t=vec4(.42+.5*high+.16*(leafUV.x-.5),clamp(cell.y*.5+.7*leafUV.x*leafUV.x,0.,1.),0.,1.);
 else{
   vec2 texel=leafUV.xy*vec2(textureSize(meadowMap,0).xy);
   float lod=max(0.,.5*log2(max(dot(dFdx(texel),dFdx(texel)),dot(dFdy(texel),dFdy(texel)))));
   t=texture(meadowMap,leafUV);
   // 缩小后的平均覆盖率往下掉，按层级补回，远处草簇不会变秃。
   if(t.a*(1.+mix(.36,.60,winter)*lod)<.40)discard;
   t.rgb/=max(t.a,.02);
 }
 #include <cameraFade>
 int kind=int(cell.x+.5);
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
 float shade=mix(.50,1.52,t.r);
 if(kind==4)shade=mix(.78,1.25,t.r);
 // 根部落进草丛里：越低越暗，与地面同色相接。
 shade*=mix(mix(.62,1.,smoothstep(0.,.5,high)),1.,smoothstep(25.,90.,length(pos-cameraPosition))*.6);
 // 草簇稀的档位，根部直接化进地面色，不留一条黑边。
 float rooted=mix(smoothstep(.12,.62,high),smoothstep(-.12,.42,high),cell.w>.6&&cell.w<.9?.18:thick);
 c=mix(turf,c,rooted)*mix(1.,shade,rooted);
 // 临近淡出的草簇收成地面的颜色，消失时不留一圈边。
 if(t.b<.35)c=mix(c,turf,.75*smoothstep(55.,135.,length(pos-cameraPosition)));
 if(t.b>.35&&winter<.5){
   vec3 bloom=kind==4?mix(mix(vec3(.14,.09,.31),mix(vec3(.33,.28,.58),vec3(.43,.30,.53),cell.z),t.r),vec3(.64,.62,.72),smoothstep(.45,1.,t.g))*mix(.70,1.,smoothstep(.3,.8,high)):kind==3?vec3(.80,.79,.72)*(.72+.4*t.r):vec3(.50,.30,.42);
   if(kind==4){
     // 同一花序下端较深，顶部有尚未张开的淡紫花苞，晚开的花保留一部分绿萼。
     float late=smoothstep(.72,.96,cell.z);
     bloom=mix(bloom,mix(vec3(.38,.32,.56),vec3(.76,.72,.82),t.g),.26+.28*cell.z);
     bloom=mix(bloom,c,.49*late*(1.-t.g));
     bloom=mix(bloom,vec3(.36,.30,.19),max(autumn,winter));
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
 vec3 V=normalize(cameraPosition-pos);
 // 远处草簇和裸地同色：有草没草各拍一次量出来的比值。
 float away=smoothstep(10.,70.,length(pos-cameraPosition));
 c*=mix(1.,mix(kind<4?.70:.88,.73,away),(1.-winter)*(1.-.9*autumn)*(kind==4?.4:1.));
 // 密集草坡上，近处的茎叶互相遮光，远处仍按原来的叶冠色过渡。保留花穗与积雪。
 float tucked=smoothstep(.022,.205,dot(bedN.xz,bedN.xz));
 c*=1.-(1.-winter)*(1.-step(.35,t.b))*(.036*thick+.076*autumn+.14*tucked*thick*(1.-away));
 float through=pow(max(0.,-dot(V,sun)),3.)*(1.-cloud*.8)*(1.-.6*away);
 float diffuse=light.x*(.72+.42*high)+through*(.25+.75*high)*.75;
 c+=c*vec3(.30,.34,.05)*through*high*light.y*daylight;
 vec3 lampBase=c;moonDiffuse=.55;
 c=illuminate(c,diffuse,light.y);
 c=mix(c,snowLight(lampBase,c,vec3(0.,1.,0.),light.y,1.),max(frosted,.65*winter));
 // 掠射光主要落在朝向灯的叶尖。根部被前排遮住，远处一像素内有多片草和暗地。
 float range=length(pos-cameraPosition);
 float opening=smoothstep(.06,.84,high);
 vec3 E=headLight(pos,bedN,.06+.05*opening);
 float leafLight=(.44+.37*opening)*(.82+.27*t.r);
 leafLight*=1.-.35*smoothstep(16.,78.,range);
 lampBase=mix(lampBase,vec3(dot(lampBase,vec3(.24,.64,.12))),.18*autumn);
 E*=mix(leafLight,.82,winter);
 c=haze(c,-V,range,pos.y);
 gl_FragColor=vec4(finishColor(c,toScene(lampBase)*E*airTransmit),1.);
}`;
