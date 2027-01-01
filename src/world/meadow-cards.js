import * as T from 'three';
import { hash, meadowRoots } from './meadow-plants.js';
import { lampGLSL } from './lamps.js';
import { fordShapeGLSL } from './ford.js';
import { snowLightGLSL } from './frozen-ground.js';

// 草簇图集开机现画。R 是明暗，G 是枯黄程度，B 是花和絮，存预乘色，颜色由着色器按地面底色给。
export const plant = { grass: 0, panicle: 1, tussock: 2, sedge: 3, lupin: 4, heath: 5, shrub: 6, lyme: 7, moss: 8 };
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
  const cx = x + reach * (.39 - .24*sag), cy = y - rise * (.65 + .49*sag);
  const tx = x + reach, ty = y - rise * (1 - sag * .52);
  ctx.beginPath();
  ctx.moveTo(x - width * 0.5, y);
  ctx.quadraticCurveTo(cx - width * 0.62, cy, tx, ty);
  ctx.quadraticCurveTo(cx + width * 0.62, cy + width * 0.4, x + width * 0.5, y);
  ctx.fill();
  return [tx, ty];
}
// 束心长叶直立，外层短叶向两边披散。
function turf(ctx, r, count, tall, lean, bunch = false) {
  for (let i = 0; i < count; i++) {
    const side = 2*r()-1, x = W*(.5+(bunch ? .14 : .465)*side), y = H*(.98-.19*r());
    const height = tall*y*(.24+.73*r())*(bunch ? 1-.29*side*side : 1);
    const curve = (r()+r()-1)*lean+(bunch ? side*.98 : 0);
    const straw = r()<(bunch ? .18 : .25);
    const light = straw ? .82+.18*r() : .16+.61*r();
    ink(ctx, bunch ? .08+.77*light : light, straw ? .98 : .07*r());
    blade(ctx, x, y, Math.max(PAD-x, Math.min(W-PAD-x, height*curve)), height, .15+.94*r(), (bunch ? 1.55 : 1)*(.72+.64*r()));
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
  (ctx, r) => turf(ctx, r, 380, .91, .83),
  (ctx, r) => {
    turf(ctx, r, 325, .72, .72);
    // 圆锥花序的分枝由轴向外散开，尖端只剩几粒透光的小穗。
    for (let i = 0; i < 14; i++) {
      const x = W*(.08+.84*r()), rise = H*(.59+.36*r()), reach = (r()-.5)*95;
      ink(ctx, .66, .69);
      stalk(ctx, x, reach, rise, .88);
      const length = 28+25*r();
      for (let k = 0; k < 17; k++) {
        const t = k/17, h = rise-length*t, u = h/rise;
        const cx = x+reach*u*(.6+.4*u), cy = H-h;
        const dx = (k%2 ? 1 : -1)*(.6+t*12)*r(), dy = 3+16*t*r();
        ink(ctx, .47+.41*r(), .93);
        ctx.globalAlpha = .46+.39*r();
        blade(ctx, cx, cy, dx, dy, .3, .9);
        leaf(ctx, cx+dx, cy-.85*dy, Math.atan2(-dy,dx), 3+4*r(), 1.25);
      }
      ctx.globalAlpha = 1;
    }
  },
  (ctx, r) => turf(ctx, r, 415, .88, 1.35, true),
  (ctx, r) => {
    // 湿地莎草间伸出细梗，白絮下垂，外沿几根逆光细丝。
    turf(ctx, r, 376, .74, .49);
    for (let i = 0; i < 7; i++) {
      const x = W*(.16+.094*i+.07*r()), rise = H*(.51+.41*r()), reach = (r()-.37)*68;
      ink(ctx, .46, .27);
      stalk(ctx, x, reach, rise, 2);
      const size = .7+.46*r();
      for (let k = 0; k < 45; k++) {
        const a = (r()-.5)*3.9;
        ink(ctx, .48+.46*r(), .05, 1);
        leaf(ctx, x+reach+size*(r()-.5)*9, H-rise-3*size, a+1.17, size*(6+11*r()), 1.5+r());
      }
    }
  },
  (ctx, r) => {
    // 掌状复叶由长叶柄托起。每个花序按轮长出有深色翼瓣和浅色旗瓣的小花。
    for (let i = 0; i < 42; i++) {
      const x = W*(.12+.76*r()), y = H*(.49+.45*r()), light = .28+.32*r()+.28*(1-y/H);
      ink(ctx, light*.6, .2);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x+(r()-.5)*74, H-2);
      ctx.stroke();
      const tilt = .29+.54*r(), turn = r()*6.28;
      for (let k = 0; k < 8; k++) {
        const a = turn+k*6.283/8, dx = Math.cos(a), dy = Math.sin(a)*tilt-.18;
        ink(ctx, light+.23*r()-.21*Math.sin(a), .1+.15*r());
        leaf(ctx, x, y, Math.atan2(dy,dx), (23+15*r())*Math.hypot(dx,dy), 6.5);
      }
    }
    for (const x0 of [.19,.38,.56,.78]) {
      const x = W*(x0+.12*(r()-.5)), rise = H*(.69+.23*r()), reach = (r()-.5)*25;
      ink(ctx, .38, .16);
      stalk(ctx, x, reach, rise, 2.4);
      const length = rise*(.32+.1*r()), whorls = Math.round(length/6.3);
      for (let k = 0; k <= whorls; k++) {
        const t = k/whorls, u = 1-(1-t)*length/rise;
        const center = x+reach*u*(.6+.4*u), width = 1.13-.72*t*t;
        const petals = k===whorls ? 1 : t>.68 ? 2 : 3;
        for (let j = 0; j < petals; j++) {
          const s = Math.sin(k*2.4+j*6.28/petals), px = center+9*width*s;
          const py = H-rise*u+(r()-.5)*4+Math.abs(s)*1.9;
          const tint = .035+.85*t*t*t;
          ink(ctx, .15+.33*r(), tint, 1);
          leaf(ctx, px, py+2, -1.5+s*1.46, 9*width, 7*width);
          ink(ctx, .49+.49*r(), tint+.6*r(), 1);
          leaf(ctx, px, py+1, -1.5+s*.69, 7.1*width, 5.6*width);
        }
      }
    }
  },
  (ctx, r) => {
    // 岩高兰、石楠：贴地的细枝，叶短而密。
    for (let i = 0; i < 360; i++) {
      const depth = i / 360, side = (r() + r()) - 1, x = W * 0.5 + side * W * 0.30;
      const rise = H * (0.18 + 0.5 * r()) * (1 - 0.5 * side * side), a = -Math.PI / 2 + side * 1.16 + (r() - 0.5) * 1.1;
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
        leaf(ctx, Math.max(12, Math.min(W - 12, px)), Math.max(12, Math.min(H - 4, py)), r() * 6.28, 8 + 5 * r(), 8.5);
      }
  },
  (ctx, r) => turf(ctx, r, 258, 1, .55),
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
  map.needsUpdate = true;
  // 先显示细叶，图集解码后在背面填满交织的草床。明暗和枯叶比例留给地色着色。
  const sheet = document.createElement('img');
  sheet.onload = () => {
    ctx.save();
    ctx.scale(k,k);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.drawImage(sheet, 0,95,1024,387, 0,0,W,H);
    ctx.drawImage(sheet, 0,536,1024,452, 0,H,W,H);
    // 丛生草的照片只垫在束心，外沿保留细叶之间的空隙。
    const core = document.createElement('canvas');
    core.width = W*k;
    core.height = H*k;
    const c = core.getContext('2d');
    c.scale(k,k);
    const mask = c.createRadialGradient(W*.5,H*.67,52,W*.5,H*.67,H*.72);
    mask.addColorStop(0,'#000');
    mask.addColorStop(1,'transparent');
    c.drawImage(sheet, 85,135,848,347, 0,0,W,H);
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = mask;
    c.fillRect(0,0,W,H);
    ctx.drawImage(core,0,2*H,W,H);
    ctx.restore();
    map.needsUpdate = true;
  };
  sheet.src = './tex/meadow-fescue.webp';
  return map;
}

export const meadowStep = (close) => close ? 2.5 : 11;
export const cardSpan = (close) => close ? 2.9 : 12.6;
// 根系散布到半格处。让四角高程覆盖到外侧，限制坡折处的外插误差。
export const rootRadius = (close) => cardSpan(close)*.44;
// 一档用时一秒。先后长出各簇，额外留百分之五档给同一簇在相邻格之间错时。
export const tuftBlend = .33;
const emergence = .95 - tuftBlend;
// 近处是两张斜交的草簇加一根独立的长叶，远处一簇一张朝向相机的卡片。簇的次序是乱的，低档只画前一段。
export function cardGeometry(close) {
  const position = [], uv = [], root = [], index = [], bare = [], span = cardSpan(close);
  const tufts = close ? 16 : 14;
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
      const lean = close ? (hash(i, k, 14) - .5) * .43 : 0, q = position.length / 3;
      // 交叉的两片各有倾角，俯看时也不会重叠成一条线。
      for (const v of [0, 1]) for (const sign of [-1, 1]) {
        const w = sign * (.79 + .21 * v);
        put(close ? dx*w - dz*lean*v : w, v, close ? dz*w + dx*lean*v : 0, (sign + 1) / 2, v, rx, rz, seed, close ? 1 + .25 * k : 0);
      }
      index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      if (close && k === 0) bare.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
    if (close) {
      const a = hash(i, 0, 41) * 6.283, dx = Math.cos(a), dz = Math.sin(a);
      const h = .72 + .42 * hash(i, 0, 47), out = .22 + .51 * hash(i, 0, 59);
      const tone = hash(i, 0, 61), w = .004 + .004 * tone;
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

// 镜头脚下的矮草层。每束从草心挑出两片有折弯的长叶，侧看时打破直边。
export function bladeGeometry() {
  const position = [], uv = [], sprig = [], index = [], span = cardSpan(true);
  for (const [i, root] of meadowRoots(38).entries()) {
    const x = (root[0]-.5)*span, z = (root[1]-.5)*span, seed = hash(i,3,28);
    const turn = 6.28*hash(i,2,7);
    for (let j = 0; j < 3; j++) {
      const a = turn+2.1*j+hash(i,j,14), dx = Math.cos(a), dz = Math.sin(a);
      const height = .53+.31*hash(i,j,36), lean = .16+.32*hash(i,j,34), tone = hash(i,j,44);
      const start = position.length/3;
      function point(out, rise, width, t) {
        position.push(dx*out-dz*width,rise,dz*out+dx*width);
        uv.push(j ? tone : +(width>0),t);
        sprig.push(x,z,seed,j ? 2 : 1);
      }
      for (const side of [-1,1]) point(0,0,side*(j ? .003 : .45),0);
      if (j) {
        for (const side of [-1,1]) point(lean*.14,height*.58,side*.0025,.48);
        for (const side of [-1,1]) point(lean*.47,height*.88,side*.0013,.76);
        point(lean,height*(1.11-.5*lean),0,1);
      } else {
        for (const side of [-1,1]) point(lean*.88,height,side*.63,1);
      }
      for (let k=start; k<position.length/3-2; k++) index.push(k,k+1,k+2);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position,3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv,2));
  g.setAttribute('sprig', new T.Float32BufferAttribute(sprig,4));
  g.setIndex(index);
  return g;
}

// cover: 主种、伴生种、伴生比例、割茬；bed: 坡面法线 xz、迎风裸露度、林地(+)或湿地(-)权重。
export function cardVertex(close, turfGLSL, visibilityGLSL, blades = false) {
  return `
${visibilityGLSL}
${lampGLSL}
uniform sampler2D islandPhoto;
uniform vec2 eye,offset,windPhase,innerBand,worldOrigin;uniform float reach,tallReach,windTravel;
attribute vec4 cover,bed,groundLift,edgeLift;
attribute float entering,verge;
${blades ? 'attribute vec4 sprig;' : 'attribute vec4 tuft;attribute float tuftRank;'}
uniform float spring;
uniform vec4 nearCar[4],nearWay[4];
uniform float grassLevel;
uniform vec2 fordCenter,fordAxis;
varying vec3 turf,pos;varying vec4 cell;varying vec3 leafUV;varying vec3 light,bedN,lamp;
const vec2 frond[9]=vec2[9](vec2(.56,.63),vec2(.59,.61),vec2(.55,.64),vec2(.64,.51),vec2(.69,.51),vec2(.26,.44),vec2(.50,.62),vec2(.78,.70),vec2(.36,.47));
${turfGLSL}
${fordShapeGLSL}
void main(){
 ${blades ? 'vec4 tuft=sprig;' : ''}
 vec3 ctr=instanceMatrix[3].xyz;
 // 同一格的所有根一起在环面上平移。种子由地理格号给，路肩处实例角度相同也不会排成行。
 vec2 center=worldOrigin+(ctr.xz+offset)*vec2(1.,-1.);
 float plot=parcelSeed(ivec2(floor(center/${meadowStep(close).toFixed(1)})));
 const float span=${cardSpan(close)},radius=${rootRadius(close).toFixed(3)};
 vec2 local=(fract(tuft.xy/span+.5+plot*vec2(13.71,51.29))-.5)*span;
 float seed=fract(tuft.z*7.31+plot*23.7);
 float kind=fract(tuft.z+plot*3.43)<cover.z?cover.y:cover.x;
 // 砾原已种草的格内，借空根位在长草周围补一圈矮草。
 float fringe=0.,fill=1.;
 ${close ? `if(cover.x<0.&&(cover.y==2.||cover.y==5.)&&winter<.5){
   float vigor=smoothstep(.02,.48,cover.z);
   float density=(.35+.65*vigor)*(1.-smoothstep(.16,2.45,dot(local,local)));
   fringe=smoothstep(1.,2.,grassLevel);
   if(kind<0.&&seed<density){
     kind=2.;
     fill=fringe*smoothstep(0.,.32,density);
   }
 }` : ''}
 bool second=tuft.w>1.1&&tuft.w<1.5;
 bool yard=cover.y< -1.5;
 bool lawn=length(instanceMatrix[1].xyz)<.40&&kind<3.&&tuft.w<1.5;
 // 矮草和稀疏灌丛容易露出交叉的底边。第二片在旁边扎根，到达格边时折回同一簇。
 if(second&&(kind<3.||cover.x<-.5||(kind>4.5&&kind<6.5))){
   vec2 stepOut=(fract(seed*vec2(14.1,67.3))-.5)*mix(lawn&&!yard?.43:.87,.24,fringe);
   local+=mix(stepOut,-stepOut,step(vec2(.5*span),abs(local+stepOut)));
   seed=fract(seed+.479);
 }
 vec3 root=(instanceMatrix*vec4(local.x,0.,local.y,1.)).xyz;
 float shoulder=abs(verge)+sign(verge)*local.y*length(instanceMatrix[2].xz);
 float near=length(root.xz-eye);
 float limit=${close ? 'reach' : 'kind==1.||kind==3.||kind==4.||kind>=6.?tallReach:reach'};
 float fade=(1.-smoothstep(limit*.62,limit,near+min(4.,limit*.14)*(seed-.5)))*smoothstep(innerBand.x,innerBand.y,near)*(1.-entering)*fill;
 ${blades ? `
 float d=length(root.xz+offset-cameraPosition.xz);
 // 贴地的短叶补在高草间的空隙里，低机位减小覆盖范围。
 fade*=smoothstep(1.,2.,grassLevel)*(1.-smoothstep(6.,11.,d))*(1.-smoothstep(8.,11.,near));
 if(tuft.w<1.5){
   float reachBed=smoothstep(1.2,2.3,cameraPosition.y-root.y);
   fade*=1.-smoothstep(2.4,5.,shoulder)*smoothstep(1.8+3.4*reachBed,4.+3.8*reachBed,d);
 }
 if(kind==4.)kind=cover.y;
 if((kind>=0.&&kind<=3.)||(kind==5.&&tuft.w<1.5))kind=seed>.58?2.:0.;
 else fade=0.;
 ` : `if(fract(grassLevel)>0.){
   float born=tuftRank+.05*fract(plot*10.431+tuft.z);
   fade*=smoothstep(born,born+${tuftBlend},grassLevel);
 }`}
 bool bladeOnly=tuft.w>1.5, woody=kind>4.5&&kind<6.5;
 // 林下远处保留灌木轮廓，收掉树冠遮住的第二层草和单叶。
 if(bed.w>0.&&(second||bladeOnly))fade*=1.-smoothstep(.06,.55,bed.w)*smoothstep(3.,10.,near);
 bool moss=kind==8.;
 if(shoulder<.05||fade<.02||kind<-.5||(moss&&winter>.5)||
    (bladeOnly&&(moss||kind==4.||woody||(near>=17.&&winter<.5)))){
   gl_Position=vec4(2.,2.,2.,1.);return;
 }
 vec2 xy=worldOrigin+(root.xz+offset)*vec2(1.,-1.);
 float colony=meadowPatch(xy,0.),dry;
 if(kind==4.&&winter<.5){
   // 大花田内再按 5–8 米的斑块着花。近远景取同一块地，不随相机格网或原点改变。
   float flowers=meadowPatch(vec2(500000.,400000.)+4.*(xy-vec2(500000.,400000.)),0.);
   float vigor=smoothstep(.34,.70,.76*flowers+.24*colony);
   if(autumn+spring>.5||fract(seed*17.13)>.686*vigor*vigor||shoulder<1.+seed)kind=cover.y;
   else if(second&&cover.y>=0.)kind=1.;
   if(kind<-.5){gl_Position=vec4(2.,2.,2.,1.);return;}
 }
 if(kind==3.&&(autumn+spring>.5||fract(seed*13.87)>.11+.51*colony))kind=2.;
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
 // 俯拍时近草向外铺，远处让地表草叶接替。
 vec3 toEye=cameraPosition-(root+vec3(offset.x,0.,offset.y));
 bedN=vec3(bed.x,sqrt(max(.05,1.-dot(bed.xy,bed.xy))),bed.y);
 vec3 view=normalize(toEye);
 float lookDown=max(view.y,dot(view,bedN));
 float overhead=smoothstep(.29,.94,lookDown);
 float grade=smoothstep(.015,.31,dot(bed.xy,bed.xy));
 // 聚落边的矮草露土多，缓坡段也要保持同一丛形。
 float slopeGrass=lawn&&!yard?1.:max(fringe,smoothstep(.015,.145,dot(bed.xy,bed.xy)));
 float spread=${close ? 'smoothstep(1.,2.,grassLevel)*(1.-winter)*smoothstep(1.6,4.,shoulder)*max(slopeGrass,overhead)' : '0.'};
 if(yard||kind==4.||kind==3.||kind==7.)spread=0.;
 fade*=1.-mix(.84*smoothstep(.68,.97,lookDown),.07*overhead,spread);
 // 视线贴近草冠时，前排已经遮住交叉的第二片。按相机离坡面的高度逐渐收掉。
 ${close ? `float lifted=smoothstep(1.,2.15,dot(toEye,bedN));
 if(second)fade*=mix(1.,max(lifted,fringe),smoothstep(1.4,3.1,length(toEye)));
 if(bladeOnly&&winter<.5)fade*=1.-smoothstep(4.,9.,length(toEye));` : ''}
 if(fade<.04){gl_Position=vec4(2.,2.,2.,1.);return;}
 turf=turfTone(xy,colony,bed.z,max(vec2(0.),vec2(bed.w,-bed.w)),cover.w,near,dry);
 if(yard){
   // 贴地的叶片和草床一起压暗，远处叶尖覆盖率上升时补回根部遮光。
   turf=mownGrass(colony)*mix(vec3(1.),vec3(1.21,.91,.76),autumn)*(1.055+.28*smoothstep(10.,14.,length(toEye)));
   dry=-1.;
 }
 if(cover.x==8.&&cover.y==0.)turf=mix(vec3(.30,.305,.19),vec3(.595,.548,.337),1.-float(moss))*(.85+.3*seed);
 // 平地草穗按草丛分片成熟，根部和坡地仍沿用草床色。
 if(!yard&&kind<3.){
   float ripe=(.43+.57*smoothstep(.30,.70,colony))*(1.-smoothstep(.006,.04,dot(bed.xy,bed.xy)));
   turf*=1.+ripe*(uv.y*vec3(.41,.105,-.065)-.047);
 }
 float height=length(instanceMatrix[1].xyz);
 // 周围同一片根丛一齐拔高，夹着低伏的旧叶。
 float hummock=sin(xy.x*1.77+xy.y*.87)*sin(xy.y*2.18-xy.x*.71);
 float grow=height*(.80+.42*seed)*(.84+.28*colony+.19*hummock);
 grow*=mix(1.,woody?.76:.43,winter)*mix(1.,.93,wetness)*(1.-.28*spring);
 grow*=1.-.34*grade;
 // 砾肩外沿只留短草，向沟底渐高。车身下的根贴地压倒。
 float margin=smoothstep(.04,.95+.43*odd.y,shoulder);
 grow*=.18+.82*margin;
 if(grassLevel<2.&&!yard)turf*=sparseLight(xy,grassLevel,kind,local*(2./span),odd.z,fade);
 if(near<4.&&nearCar[0].w>.5){
   vec2 d=root.xz+offset-nearCar[0].xz;
   vec2 q=abs(vec2(dot(d,nearWay[0].yx),dot(d,nearWay[0].xy*vec2(1.,-1.))))-nearWay[0].zw;
   grow*=.07+.93*smoothstep(-.12,.46,max(q.x,q.y));
 }
 float grassy=species<3?1.:0.;
 vec2 size=frond[species]*grow*mix(vec2(1.),vec2(.36,.90),cover.w*grassy);
 float tussock=(woody?.74:grassy)*(1.-.72*winter);
 size*=vec2(1.+.47*(odd.y-.5)*tussock,1.+.44*(odd.z-.5));
 if(species==4)size*=vec2(1.025+.12*odd.w,1.12);
 if(!bladeOnly&&species<3&&winter<.5){
   size.x*=.80+.22*odd.x;
   size.y*=${close ? 'mix(.925,1.19,lifted)' : '1.19'};
   ${blades ? 'size*=mix(vec2(1.+.32*lifted,1.+.45*lifted),vec2(.55,1.38),spread);' : ''}
 }
 if(yard)size*=vec2(.63+.19*odd.w,1.56);
 else if(lawn)size.y*=.83;
 if(!bladeOnly)size.x*=1.+.40*(odd.z-.5)*(uv.x-.5)*tussock;
 int tileIndex=winter>.5?(woody?9:8):moss?5:species;
 if(species==0&&winter<.5&&odd.y>.78&&cover.w==0.)tileIndex=1;
 // 地形决定叶形，避免转动镜头时切换图层。路肩和平地保留连片的草床。
 if(species<3&&winter<.5&&!yard){
   if(odd.w<slopeGrass*smoothstep(1.,3.,shoulder))tileIndex=2;
   else if(tileIndex==2&&odd.x<.82)tileIndex=0;
 }
 if(yard&&!bladeOnly&&shoulder<2.4&&shoulder>.72&&winter+autumn+spring<.5&&odd.x>.947){
   size*=vec2(1.64,.69);
   tileIndex=3;
 }
 if(cover.x==8.&&cover.y==0.&&winter<.5){tileIndex=7;kind=7.;}
 size*=mix(vec2(1.),vec2(1.3,.62),winter);
 // 远处穗尖低于像素后只留贴坡的绒面，不再把横向草纹放宽。
 ${close ? '' : `float nap=smoothstep(26.,59.,near);
 size.y*=mix(1.45,.54,nap);
 size.x*=mix(.97,.092,nap);`}
 size*=vec2(sqrt(fade),fade);
 // 俯看时压低草冠，根颈收窄，保留向外铺开的叶尖。
 if(!bladeOnly){
   size.x*=1.-spread*(.20*overhead+.03*grade);
   size.x*=1.-fringe*(.24+.25*smoothstep(.24,2.,dot(local,local)));
   size.y*=1.+spread*mix(-.27,.04,uv.y);
 }
 size.y=min(size.y,shoulder*.88);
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
 ${close ? `
 // 沿叶扇的法线打开草冠，倾向固定在植株上，绕车看时不翻面。
 if(!bladeOnly){
   vec2 axis=vec2(-blade.z,blade.x)*(2.*uv.x-1.);
   blade.xz+=spread*uv.y*(axis*(.21+.56*overhead)+bed.xy*size.x*.73);
 }
 ` : ''}
 blade.xz+=(odd.zy-.5)*top*mix(species==4?.08:.37,1.3,winter);
 if(second&&species<3)blade.xz+=(odd.xw-.5)*top*(1.14-.73*spread);
 // 与雨丝共享风程，天气渐变时草浪的相位保持连续。
 float gust=sin(dot(root.xz,vec2(.092,.047))+windPhase.x-.24*windTravel);
 float ripple=sin(dot(root.xz,vec2(-.21,.16))+windPhase.y+.38*windTravel+gust*1.4);
 float wave=.63*gust+.37*ripple;
 float stiff=moss?0.:woody?.27:species==4?.18:1.;
 float bend=stiff*top*(.035+.29*wind+(.16+.32*wind)*wave+.23*(odd.x-.5));
 vec2 windDir=vec2(.92,.40)+vec2(-.40,.92)*(.31*ripple+.26*(odd.x-.5));
 blade.xz+=windDir*bend;
 blade.y-=bend*(.15+.23*wind);
 // 先算风偏与倒伏，再沿坡面调整。迎风坡的草尖不埋土，背风坡也不悬空。
 vec2 ramp=-bed.xy/max(.4,bedN.y);
 ${close ? '' : `
 // 远草横跨数米，草簇朝向沿用同一局部坡面的斜率。
 vec2 fit=(edges+q.yx*(corner-edges.x-edges.y))*(2.*side-1.)/radius;
 vec2 lateral=instanceMatrix[2].xz;
 vec2 plane=instanceMatrix[0].xz*fit.x+lateral*(fit.y/max(.04,dot(lateral,lateral)));
 ramp=mix(ramp,plane,.73*grade);
 `}
 blade.y+=dot(blade.xz,ramp)*(1.-grade*uv.y*(.44+.44*odd.x)*(1.-spread));
 // 盖住坡面三角形与草根插值之间的高度差。保留梢高，避免远处只剩悬空的底边。
 vec3 p=root+blade;
 vec2 fold=abs(groundLift.xy+groundLift.wz);
 float depth=${close ? '.071' : '.15'}+min(${close ? '.042' : '.092'},.29*max(fold.x,fold.y));
 p.y-=.02+(1.-uv.y)*depth;
 ${close ? 'p.y+=tuftRise(fold,odd.x,uv.y,near)*tussock*margin*fade*(1.-spread*(.18+.40*overhead));' : ''}
 p.xz+=offset;
 pos=p;
 cell=vec4(kind,dry,seed,bladeOnly?2.:wave);
 float flip=seed>.5?1.-uv.x:uv.x;
 leafUV=vec3(bladeOnly?uv:vec2(mix(.012,.988,flip),mix(.992,.03,uv.y)),float(tileIndex));
 vec3 lit=root;lit.xz+=offset;lit.y+=.12;
 float away=smoothstep(22.,60.,length(toEye));
 float shelter=smoothstep(.012,.18,dot(bed.xy,bed.xy));
 float diffuseSky=smoothstep(.39,.83,cloud);
 float exposedTips=1.-smoothstep(.11,.47,view.y);
 // 草冠倾倒后露出暗根。只补直射光下的近草，低太阳仍由叶尖透光。
 turf*=1.+spread*(.10+.25*grade)*slopeGrass*smoothstep(.12,.48,sun.y)*(1.-diffuseSky)*(1.-away);
 // 掠视时亮梢遮住了下层阴影，按观看角度补回冠层的平均遮蔽。
 turf*=mix(.828-.109*exposedTips,.82,away)+diffuseSky*(.039-.038*exposedTips)-.04*shelter;
 turf*=1.-.109*(1.-smoothstep(.1,.42,sun.y))*daylight;
 light=vec3(max(0.,dot(bedN,sun)),castVisibility(lit)*localSunlight(lit),uv.y);
 lamp=headLight(p,bedN,.06+.05*uv.y)*(.44+.37*uv.y);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
}
export const cardFragment = `
uniform highp sampler2DArray meadowMap;
uniform float cameraRange;
varying vec3 turf,pos;varying vec4 cell;varying vec3 leafUV;varying vec3 light,bedN,lamp;
${snowLightGLSL}
void main(){
 float high=light.z;
 float range=length(pos-cameraPosition);
 float away=smoothstep(24.,60.,range);
 vec4 t;
 if(cell.w>1.5)t=vec4(.22+.43*high+.39*leafUV.x,leafUV.x,0.,1.);
 else{
   t=texture(meadowMap,leafUV,-1.34+1.04*away);
   // 缩小后的叶尖只占一个像素的一部分。用预乘覆盖率恢复叶色，收掉图集两侧的孤立碎点。
   float side=abs(leafUV.x-.5);
   float mask=t.a*(1.-smoothstep(cell.y<0.?.18:.35,.505,side));
   // 根颈参差入土，坡折处不显露卡片直边。
   if(leafUV.z==2.||cell.x==5.||(detailLevel<.5&&cell.x<3.&&cell.y>=0.))
     mask*=smoothstep(.04,.49,high+.55*(t.r-.46)-1.68*side*side);
   else mask*=smoothstep(.01,.19,high+.32*(t.r-.48)-.52*side*side);
   float threshold=mix(.32,.215,smoothstep(3.,19.,range))*(1.-.19*high);
   if(cameraRange>0.)mask*=smoothstep(cameraRange*.63,cameraRange,1./gl_FragCoord.w);
   if(mask<threshold)discard;
   t.rgb/=t.a;
   if(leafUV.z<2.5){
     // 草床中的黄叶比青叶红，细叶的绿色通道则已记录枯黄度。
     t.g=smoothstep(.56,.92,t.g+.24*(t.r-.45));
     t.r=clamp(.45+2.13*(t.r-.50)-.28*high,0.,1.);
   }
 }
 int kind=int(cell.x+.5);
 float rooted=smoothstep(.08,.54,high);
 float straw=clamp(t.g*(.72+.46*cell.y)+.06*high+.13*(cell.z-.5),0.,1.);
 if(cell.y<0.)straw*=.15;
 float value=dot(turf,vec3(.25,.61,.14));
 vec3 c=mix(turf,vec3(value),.21);
 if(kind<4||kind==7){
   c*=mix(vec3(.92,.99,.83),vec3(1.40,1.09,.99),straw);
 }else if(kind==4){
   c*=vec3(.64,.83,.67);
 }else if(kind==8){
   // 石楠图层的密枝裁成矮苔丘，外层灰绿，垫底藏进石缝。
   float rim=abs(leafUV.x-.5)*2.3;
   float cap=high+.48*rim*rim;
   if(cap>.50+.11*t.r)discard;
   c=mix(c,vec3(value)*vec3(.98,1.02,.83),.74)*(.8+.42*high);
 }else if(kind==6){
   c*=mix(vec3(.83,.98,.82),vec3(1.32,.76,.49),autumn);
 }
 // 根部冷暗、叶尖受光，远处按同一地表色收敛。风浪改变叶面朝向和透光面积。
 float detail=1.-away;
 float shade=.79+.30*rooted+1.08*(t.r-.50)+.21*(cell.z-.5)+.08*min(cell.w,1.)*rooted;
 c*=cell.y<0.?mix(.99,shade,.73):max(.24,shade);
 if(leafUV.z==2.||kind==5)c=mix(turf*1.12,c,smoothstep(.12,.49,high));
 else c=mix(turf*.80,c,smoothstep(.09,.34,high));
 if(t.b>.35&&winter<.5){
   if(kind==4){
     // 同株保留同一花色，轮生小花的上瓣与穗尖偏白。
     vec3 petals=mix(vec3(.35,.29,.45),vec3(.275,.29,.426),cell.z);
     c=mix(petals,vec3(.73,.70,.75),max(t.g,step(.967,cell.z)*.74))*(.40+.98*t.r);
   }
   if(cell.y<0.)c=vec3(.93,.68,.122)*(.70+.52*t.r);
   if(kind==3)c=vec3(.84,.80,.71)*(.66+.43*t.r);
 }
 float frost=winter*max(.6*t.b,1.-smoothstep(.09,.55,high));
 if(winter>.5)c=mix(vec3(.62,.48,.29)*shade,vec3(.80,.84,.88),frost);
 c*=1.-wetness*.16;
 vec3 V=(cameraPosition-pos)/max(range,.001);
 float back=max(0.,-dot(V,sun));
 float grazing=1.-clamp(dot(V,bedN),0.,1.);
 float lowSun=1.-smoothstep(.12,.42,sun.y);
 float through=(.025*lowSun+back*back*(.38+.42*back))*(1.-cloud*.87)*smoothstep(.008,.105,sun.y)*rooted*detail;
 float edge=smoothstep(.39,.77,high)*smoothstep(.50,.88,t.r)*light.y*daylight;
 float diffuse=light.x*(1.+(.21*high-.12)*detail)+through*.20;
 c=mix(c,turf*(.96+.09*grazing*rooted),away*(1.-winter));
 c+=vec3(.34,.22,.10)*edge*(through+.33*lowSun*detail+.12*away*grazing*light.x)*(1.-winter);
 vec3 lampBase=c;moonDiffuse=.55;
 c=illuminate(c,diffuse,light.y);
 // 低阳光下枯叶和透光会叠出橙红，只把多出来的红移向暖黄。
 if(kind<3||kind==7){
   float amber=max(0.,c.r-c.g*1.08)*gold*detail*(1.-winter);
   c+=vec3(-.63,.24,.10)*amber;
 }
 if(winter>.5)c=mix(c,snowLight(lampBase,c,bedN,light.y,1.),max(frost,.65));
 // 草只到两百米，清朗天气近处不必计算远空和体积光。
 if(mist>.00014||groundMist>.0001||range>35.){
   float tau=range*(mist*1.63+groundMist*exp(-max(0.,pos.y)*.026)+.000024);
   float trans=exp(-tau*max(smoothstep(35.,80.,range),smoothstep(.0001,.0003,mist+groundMist)));
   vec3 sky=horizonColor(-V);
   c=sqrt(mix(sky*sky,c*c,trans));
   lampBase*=sqrt(trans);
 }
 if(headK.x<.002&&lampN<.5)gl_FragColor=vec4(emitColor(c),1.);
 else gl_FragColor=vec4(finishColor(c,toScene(lampBase)*lamp),1.);
}`;
