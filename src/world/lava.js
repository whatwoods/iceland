import { atDetail } from '../quality.js';
import { rockWindow, surface, overRoadbed } from './rock-window.js';
import { snowLightGLSL } from './frozen-ground.js';
import * as T from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { cameraRange, ditherPhase, cameraDiscard, groundDiscard } from './camera-fade.js';
import { hash } from './meadow-plants.js';
import { junctionClearance } from './road-junction.js';
import { inParking } from './reynis-parking.js';
import { houses } from './settlement-data.js';
import { onTrail } from './wild-trails.js';
import { raced } from './rocks.js';
import { mossyLavaAt, nearLava } from './volcanic-ground.js';
import { westLava } from './projection.js';
import { inRift } from './rift.js';
import { inLagoon, nearLagoon } from './lagoon.js';

// 挡车的露岩和近景苔垫都固定在 1.75 米格上。远层只补低缓起伏，不替换近景石头。
const rings = [
  { spacing: 1.75, variants: 3, salt: 800 },
  { spacing: 11, variants: 2, salt: 840 },
];
const extent = [72, 83, 96], horizon = [180, 230, 288];
const solidTall = 1.0;
const near = {};

// Laugahraun 黑曜岩熔岩舌，三个椭圆加边界起伏，和 mountain-light.js 的 rhyolite() 同一个式子。小于 1 在熔岩上。
export function obsidian(x, y) {
  const px = x - 497000, py = y - 387500;
  if (px < -2100 || px > 300 || py < -1700 || py > 150) return 9;
  const wx = px + 90 * Math.sin(py * .0093) + 55 * Math.sin(py * .031 + px * .013);
  const wy = py + 90 * Math.sin(px * .0081 + 1.7) + 55 * Math.sin(px * .027 - py * .017);
  return Math.min(Math.hypot((wx + 1100) / 760, (wy + 900) / 520), Math.hypot((wx + 560) / 560, (wy + 520) / 260),
    Math.hypot((wx + 190) / 300, (wy + 270) / 150));
}

// 低模顶点留在原位，每条边插入一个中点得到近景。退远时中点沿原边收拢，
// 直到位置、法线和苔纹都和低模的三角插值重合才换网格。
function dome(seed, refine) {
  const raw = new T.IcosahedronGeometry(1, 1);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const coarse = mergeVertices(raw);
  const p = coarse.attributes.position, unit = new T.Vector3();
  const skin = new T.BufferAttribute(new Float32Array(p.count*3), 3);
  const sphere = p.clone();
  function shape(i, v, attr, st) {
    v.normalize();
    const span = Math.sqrt(2 / Math.max(.2, 1 + v.y));
    // 岩冠权重随纹理坐标插值，细面退到父面时，底边的延伸量也要完全吻合。
    st.setXYZ(i, v.x * span, v.z * span, T.MathUtils.smoothstep(v.y, -.03, .36));
    const a = v.x * 2.1 + seed * 1.7, b = v.z * 2.3 - seed, c = v.y * 1.9 + seed * .6;
    const r = 1 + .15 * Math.sin(a + Math.sin(c * 1.4)) * Math.sin(b + 1.3)
      + .09 * Math.sin(v.x * 4.7 + v.y * 3.1 + seed * 5) * Math.sin(v.z * 4.3 - v.y * 2.2)
      + .035 * Math.sin(v.x * 7.4 + seed + 2 * v.y) * Math.sin(v.z * 6.8 - v.y * 5.1)
      + .04 * Math.sin(v.x * 12.6 - v.z * 4 + seed) * Math.sin(v.z * 11.8 + v.y * 9);
    const skirt = 1 + .28 * Math.max(0, 1 - Math.max(0, v.y) / .45) ** 2;
    // 近岩各留一条偏心的熔沟或斜肩，沟底在母网格上也有采样。裙边和远丘不动。
    let cap = v.y > 0 ? Math.pow(v.y, .9) : v.y * .6;
    if (refine && v.y > .18) {
      const crest = T.MathUtils.smoothstep(v.y, .18, .69);
      const cut = v.x + .18*Math.sin(v.z*3.2 + seed) - .25*Math.cos(seed);
      const cleft = 1 - T.MathUtils.smoothstep(Math.abs(cut), .02, .47);
      cap -= crest * ((.14 + .12*Math.sin(seed))*cleft + .16*v.z*Math.cos(seed));
    }
    attr.setXYZ(i, v.x * r * skirt, cap * r, v.z * r * skirt);
  }
  for (let i=0; i<p.count; i++) shape(i, unit.fromBufferAttribute(sphere,i), p, skin);
  const ix = coarse.index.array, kept = [];
  for (let i=0; i<ix.length; i+=3) {
    const a = ix[i], b = ix[i+1], c = ix[i+2];
    if (Math.max(p.getY(a),p.getY(b),p.getY(c)) > -.14) kept.push(a,b,c);
  }
  function rough(g) {
    const a = g.attributes.position, r = a.clone();
    for (let i = 0; i < r.count; i++) {
      unit.fromBufferAttribute(a,i).multiplyScalar(hash(i,seed*10,37) - .5);
      r.setXYZ(i,unit.x,unit.y,unit.z);
    }
    g.setAttribute('rugged', r);
    g.computeVertexNormals();
  }
  coarse.setIndex(kept);
  coarse.setAttribute('lavaSkin', skin);
  rough(coarse);
  if (!refine) return { coarse };

  const pairs = new Map(), edge = [], faces = [];
  function split(a,b) {
    const key = Math.min(a,b)*p.count + Math.max(a,b);
    let i = pairs.get(key);
    if (i === undefined) {
      pairs.set(key, i = p.count + edge.length);
      edge.push([a,b]);
    }
    return i;
  }
  for (let i=0; i<kept.length; i+=3) {
    const a = kept[i], b = kept[i+1], c = kept[i+2];
    const ab=split(a,b), bc=split(b,c), ca=split(c,a);
    faces.push(a,ab,ca, ab,b,bc, ca,bc,c, ab,bc,ca);
  }
  const high = new T.BufferGeometry(), count = p.count + edge.length;
  high.setIndex(faces);
  for (const [name, attr] of Object.entries(coarse.attributes)) {
    const k = attr.itemSize, data = new Float32Array(count*k);
    data.set(attr.array);
    edge.forEach(([a,b],i) => {
      for (let z = 0; z < k; z++) data[(p.count+i)*k+z] = .5*(data[a*k+z] + data[b*k+z]);
    });
    high.setAttribute('low_' + name, new T.BufferAttribute(data,k));
  }
  const hp = high.attributes.low_position.clone(), hs = high.attributes.low_lavaSkin.clone();
  const endpoint = new T.Vector3();
  edge.forEach(([a,b],i) => shape(p.count+i, unit.fromBufferAttribute(sphere,a).add(endpoint.fromBufferAttribute(sphere,b)), hp, hs));
  high.setAttribute('position', hp);
  high.setAttribute('lavaSkin', hs);
  rough(high);
  return { coarse, high };
}
const vertexShader = `
attribute vec4 lavaTrait;
attribute vec3 lavaSkin;
attribute vec2 lavaRange;
attribute vec3 rugged;
#ifdef DETAIL
 attribute vec3 low_position,low_normal,low_rugged;
 attribute vec3 low_lavaSkin;
#endif
uniform vec2 eye;uniform vec3 band;uniform float shell,winter,hairs;
#ifdef DETAIL
 uniform vec4 nearCar[4],nearWay[4],underCar;
#endif
varying vec3 pos,norm,skin;varying vec4 trait;varying float above;
void main(){
 mat3 m=mat3(instanceMatrix);vec3 ctr=instanceMatrix[3].xyz;
 float d=length(ctr.xz-eye);
 float grow=1.-smoothstep(lavaRange.x,lavaRange.y,d);
 if(band.x>0.)grow*=smoothstep(band.x,band.x+band.z,d);
 if(grow<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec3 local=position, N=normal, roughness=rugged;
 vec3 st=lavaSkin;
 #ifdef DETAIL
  float t=smoothstep(19.,band.z,d);
  local=mix(position,low_position,t);
  N=mix(normal,low_normal,t);
  st=mix(st,low_lavaSkin,t);
  roughness=mix(rugged,low_rugged,t);
 #endif
 above=local.y;
 if(lavaTrait.w>.5&&lavaTrait.x>.5){
  // 迎风岩冠有的已磨平，有的仍尖。各块的竖向起伏独立，近远模型使用同一系数。
  float wear=smoothstep(.62,.85,lavaTrait.w)*(.17+.65*fract(lavaTrait.z*13.71));
  roughness.y*=1.-wear;
  local+=roughness*mix(.50,.30,step(.90,lavaTrait.w));
 }
 vec3 scale2=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
 vec3 size=sqrt(scale2);
 vec3 p=m*(local*grow)+ctr;p.y-=.1*(1.-grow);
 // 远丘的底沿埋进地面。轮廓缩小时坡度不跟着缩，最后一段要连主体一起下沉。
 if(band.x>0.){
  float r=max(size.x,size.z);
  float skirt=(.64+.066*r)*smoothstep(.0,.13,-local.y)+(.16+.04*r)*smoothstep(.0,.23,.21-local.y);
  p.y-=skirt*grow+(.45+.085*r)*(1.-smoothstep(.0,.82,grow));
 }else if(lavaTrait.w>.9){
  // 西部熔岩的米级起伏在粗地形上会被抹平。沿底边封到坡下，退场时再收岩冠。
  p.y-=.76*smoothstep(14.,35.,d)*(1.-st.z*grow);
 }
 #ifdef DETAIL
  // 贴地苔垫在胎下压平，车边留出软苔三角面和绒毛的余量。实心岩不变形。
  if(d<9.&&nearCar[0].w>.5&&lavaTrait.x<=0.){
   vec4 way=nearWay[0];
   vec2 q=p.xz-nearCar[0].xz;
   vec2 footprint=abs(vec2(dot(q,way.yx),dot(q,vec2(way.x,-way.y))))-way.zw;
   float cover=1.-smoothstep(.11,.57,max(footprint.x,footprint.y));
   float limit=nearCar[0].y+underCar.z+dot(q,underCar.xy)+.024;
   p.y-=max(0.,p.y-limit)*cover;
  }
 #endif
 float near=(1.-smoothstep(12.,19.,d))*(1.-.6*lavaTrait.w)*(1.-winter)*hairs;
 if(shell>0.&&near<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
 skin=vec3(st.xy*size.xz,shell*near);trait=lavaTrait;trait.x=abs(trait.x);
 if(lavaTrait.w>.9&&band.x<0.)skin.xy*=.78+.44*fract(lavaTrait.z*5.37);
 norm=m*(N/scale2);
 p+=normalize(norm)*skin.z;
 vec4 wp=modelMatrix*vec4(p,1.);pos=wp.xyz;
 gl_Position=projectionMatrix*viewMatrix*wp;}`;

// trait：岩石露出度（入顶点前非正数代表软苔）、色调、种子、熔岩区类型。
// 苔的底色，团块和绒片共用。
const mossGLSL = `
vec3 mossTone(vec4 wear,float patchy,float tone){
 vec3 moss=mix(vec3(.300,.278,.198),vec3(.405,.385,.312),smoothstep(.30,.72,tone+wear.r-.5));
 moss=mix(moss,vec3(.352,.340,.172),smoothstep(.50,.88,wear.g*.35+wear.r*.45+patchy*.15));
 moss=mix(moss,vec3(.500,.482,.412),smoothstep(.62,.88,patchy)*.7);
 return moss*vec3(1.0,1.01,.99)*mix(vec3(1.),vec3(1.12,.86,.60),autumn*.6);
}`;
const fragmentShader = airGLSL + snowLightGLSL + shadowGLSL + localSunlightGLSL + mossGLSL + `
#ifdef DETAIL
 uniform vec4 nearCar[4],nearWay[4],underCar;
#endif
uniform sampler2D mossMap,rockMap;uniform vec2 stoneBlend;uniform float cameraRange,ditherPhase,shell;
varying vec3 pos,norm,skin;varying vec4 trait;varying float above;
void main(){
 vec3 N=normalize(norm);
 vec2 st=skin.xy+trait.z*vec2(17.,29.);
 vec2 dx=dFdx(skin.xy),dy=dFdy(skin.xy);
 vec4 wear=textureGrad(field,st*.11,dx*.11,dy*.11);
 vec3 tuft=mix(vec3(.502),textureGrad(mossMap,st*.42,dx*.51,dy*.51).rgb,stoneBlend.x);
 // 三层共用苔纹会把亮斑重复成排。按绒片实际高度错开斑点，退远收拢时仍贴回原位。
 vec2 cushion=st*.13+wear.rg*.016+skin.z*vec2(.33,-.19);
 float patchy=mix(.502,textureGrad(mossMap,cushion,dFdx(cushion),dFdy(cushion)).b,stoneBlend.x);
 float dist=length(pos-cameraPosition);
 // 按照片取样的灰绿绒苔：偏灰、低饱和，团与团之间略黄或发白。
 vec3 moss=mossTone(wear,patchy,trait.y);
 vec2 fiber=st*.92+wear.ar*.034;
 vec3 clump=mix(vec3(.502),textureGrad(mossMap,fiber,dFdx(fiber),dFdy(fiber)).rgb,stoneBlend.x);
 vec4 grain=textureGrad(field,st*.34+wear.ar*.048,dx*.40,dy*.40);
 float knob=.48*grain.r+.32*grain.a+.20*grain.g;
 moss*=(.40+.36*tuft.r+.24*tuft.g+.26*clump.b+.38*patchy)*(.91+.22*smoothstep(.15,.82,knob))*1.04;
 // 雷克雅内斯的苔薄而发灰暗。
 moss*=mix(vec3(1.),vec3(.72,.75,.75),trait.w);
 // 团顶受天光发亮，团脚稍深。
 moss*=mix(.78,1.12,smoothstep(.0,.9,above+(wear.g-.5)*.4));
 // 低处的红褐色矮草。
 float rust=smoothstep(.54,.68,wear.b*.55+wear.a*.45+.20*patchy)*(1.-smoothstep(.25,.75,above))*step(.40,trait.z);
 moss=mix(moss,vec3(.24,.16,.092)*(.67+.64*clump.g),rust*(.58+.39*autumn));
 vec3 rock=mix(vec3(.502),textureGrad(rockMap,st*.36,dx*.36,dy*.36).rgb,stoneBlend.y);
 rock=mix(vec3(dot(rock,vec3(.3,.6,.1))),rock,.40)*vec3(1.55,1.48,1.38)*(1.-.45*trait.w)+.035*(1.-trait.w);
 // 黑岩上的灰白地衣。
 rock=mix(rock,vec3(.36,.36,.31),smoothstep(.55,.72,wear.g*.6+clump.r*.45)*.7);
 // 苔几乎盖满，只有露岩团的侧面和零星破口见黑岩。
 float hold=N.y*.44+above*.32+(wear.r-.5)*.80+(tuft.b-.5)*.23-trait.x*.95+.31;
 // 露岩、覆苔沿着同一条裂缝分布，薄苔区保留破碎的玄武岩斑。
 hold+=trait.w*(.22*(grain.a-.5)+.28*(patchy-.5)+.21*(trait.y-.5)
                -.19*(1.-smoothstep(.09,.48,wear.g)));
 float cover=smoothstep(.12,.35,hold);
 vec3 c=mix(rock,moss,cover);
 // 只在缝里压暗。
 float crevice=smoothstep(-.20,.48,above+(wear.a-.5)*.45);
 c*=mix(.30,1.,crevice);
 vec3 flatN=N;
 float snowed=winter*smoothstep(.12,.55,N.y+.35*(wear.r-.5)+.2*above);
 c=mix(c,vec3(.82,.86,.91),snowed);
 c*=1.-wetness*.28*(1.-winter);
 // 团脚的法线并向地面，和底下连成一片。
 N=normalize(mix(vec3(0.,1.,0.),N,.35+.65*smoothstep(-.15,.45,above)));
 // 盖了雪表面就抹平。
 float near=(1.-smoothstep(14.,55.,dist))*(1.-.75*winter*cover);
 // 表面起伏以米计。细苔只起伏几毫米，避免一个像素内的明暗跳变把法线掰向两极。
 float relief=.018*wear.a+.007*wear.g+mix(.013*rock.r,.013*patchy+.004*tuft.g+.006*grain.r,cover);
 vec2 dh=vec2(dFdx(relief),dFdy(relief));
 vec3 a=dFdx(pos),b=dFdy(pos);
 #ifdef DETAIL
  ${groundDiscard}
 #else
  ${cameraDiscard}
 #endif
 // 两层绒片沿同一条苔纹生长，随高度逐渐稀疏。
 if(shell>0.&&(.35*tuft.g+.38*patchy+.27*wear.a<.418+shell*2.65||above<.02))discard;
 if(near>0.){
  vec3 bump=cross(b,N)*dh.x+cross(N,a)*dh.y;
  float area=dot(a,cross(b,N));
  N=normalize(N-bump*(sign(area)*near*inversesqrt(area*area+8.*dot(bump,bump)+1e-14)));
 }
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 lampBase=c;moonDiffuse=max(0.,dot(N,moon.xyz));
 // 绒苔的漫反射绕到背面一点。
 float diffuse=mix(max(0.,dot(N,sun)),max(0.,(dot(N,sun)+.35)/1.35),cover);
 vec3 lit=illuminate(c,diffuse,visibility)*mix(.72,1.,clamp(N.y*.7+.5,0.,1.));
 vec3 V=normalize(cameraPosition-pos);
 float rim=1.-max(0.,dot(N,V));
 lit+=lit*rim*rim*(shell>0.?.18:.28)*cover*(1.-winter);
 vec3 E=headLight(pos,N,.05);
 lit=mix(lit,snowLight(vec3(.93,.925,.91),lit,normalize(mix(flatN,N,.12)),visibility,1.),snowed);
 lit=haze(lit,-V,dist,pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(lampBase)*E*airTransmit),1.);
}`;

// 同一块岩纹也会在间歇泉、裂谷和地热区使用。只解码上传一次。
// 贴图到达时按墙钟过渡，暂停、慢动作和相片模式也能收敛。
const surfaces = new Map();
export function lazyMap(name) {
  if (surfaces.has(name)) return surfaces.get(name);
  const t = new T.DataTexture(new Uint8Array([128,128,128,255]),1,1);
  t.needsUpdate = true;
  let readyAt = Infinity, task;
  const map = {
    value: t,
    blend:{ value:0 },
    load() {
      if (map.blend.value<1) map.blend.value=T.MathUtils.smoothstep(performance.now(),readyAt,readyAt+360);
      return task ??= new Promise(resolve => {
        const img = new Image();
        img.onerror = () => resolve(false);
        img.onload = async () => {
          if (img.decode) await img.decode().catch(() => {});
          const next = new T.Texture(img);
          next.wrapS = next.wrapT = T.RepeatWrapping;
          next.anisotropy = 4;
          next.needsUpdate = true;
          t.dispose();
          map.value = next;
          readyAt = performance.now();
          resolve(true);
        };
        img.src = './tex/' + name + '.webp';
      });
    },
  };
  surfaces.set(name,map);
  return map;
}

// 画面和驾驶共用，物理只提前查可能挡车的格。保留最近经过的块，远山瓦片到达不清空整条路。
const surveys = new WeakMap();
const block = 8;
function lavaCache(ground, clear) {
  let s = surveys.get(ground);
  if (!s || s.clear !== clear) {
    s = { ground, clear, chunks: new Map() };
    surveys.set(ground, s);
  }
  return s;
}

function patch(s, i, j) {
  const a = Math.floor(i / block), b = Math.floor(j / block);
  const key = a * 131072 + b;
  const { ground, chunks } = s;
  let tile = chunks.get(key);
  if (tile && tile.version === ground.geo.version) return tile;
  const size = rings[0].spacing * block;
  const revision = surface(ground.geo, a * size, b * size, size);
  if (!tile || tile.revision !== revision) {
    if (chunks.size >= 740) chunks.delete(chunks.keys().next().value);
    tile = { revision, half: size*.5, cells: new Array(block*block), x: (a+.5)*size, y: (b+.5)*size };
    chunks.set(key, tile);
  }
  tile.version = ground.geo.version;
  return tile;
}

function sample(s, i, j, contact) {
  const tile = patch(s, i, j);
  const k = (i & 7) + (j & 7)*block;
  let value = tile.cells[k];
  if (value === undefined) {
    value = lumpAt(s.ground, s.clear, 0, i, j, tile, contact);
    // 只被物理略过的小块，还要留给绘制层完整求值。
    if (value !== undefined) tile.cells[k] = value;
  }
  return value;
}

// 一块内道路和房屋各取一次。仍按原半径核对石心，查询顺序不变。
function nearRoad(roads, x, y, tile) {
  if (!tile || !roads.nearby) return roads.nearest(x, y, 24, near);
  if (!tile.segs) {
    // nearby 按 256 米大格取数。只给这一小片保留距其边界 24 米以内的候选路段。
    const pad = 24 + tile.half;
    tile.segs = [];
    for (const s of roads.nearby(tile.x, tile.y, pad)) {
      const u = tile.x-s.x, v = tile.y-s.y;
      if (u < Math.min(0,s.dx)-pad || u > Math.max(0,s.dx)+pad ||
          v < Math.min(0,s.dy)-pad || v > Math.max(0,s.dy)+pad) continue;
      tile.segs.push(s);
    }
  }
  if (!tile.segs.length) return null;
  return roads.nearest(x, y, 24, near, tile.segs);
}
function byHouse(x, y, r, tile) {
  if (tile && !tile.houses) tile.houses = Array.from(houses(tile.x, tile.y, 40 + tile.half));
  for (const [hx, hy, w, d] of tile ? tile.houses : houses(x, y, 40)) {
    if (Math.abs(hx-x) <= 40 && Math.abs(hy-y) <= 40 && Math.hypot(hx-x,hy-y) < (w+d)*.6 + r + 3) return true;
  }
  return false;
}

// 一格里的一团苔垫：位置、大小、是不是露岩。画面和碰撞用同一份。
function lumpAt(ground, clear, index, i, j, tile, contact) {
  const { spacing, variants, salt } = rings[index];
  const px = (i + .15 + .7 * hash(i, j, salt)) * spacing, py = (j + .15 + .7 * hash(i, j, salt + 1)) * spacing;
  const flow = obsidian(px, py), glass = flow < 1;
  if (!glass) {
    if (mossyLavaAt(px, py) < .15 + .7 * hash(i, j, salt + 2)) return null;
    const type = ground.geo.type(px, py);
    if (type !== 3 && type !== 5 && type !== 6) return null;
  }
  const west = westLava(px, py);
  // 熔岩舌和塌陷：大尺度上有高有低。
  const swell = .5 + .5 * Math.sin(px * .043 + 2. * Math.sin(py * .031)) * Math.sin(py * .057 - px * .012);
  // 蓝湖边是发黑的碎熔岩，苔少。
  const lagoon = (px-330619)**2 + (py-379716)**2 < 900**2;
  // 远处的露岩只剩轮廓，像一块块硬棱大石，不要。
  const rocky = index === 0 && hash(i, j, salt + 3) < (glass ? .88 : lagoon ? .8 : (west ? .55 : .13) * (1.5 - swell)) ? 1 : 0;
  if (contact && !rocky) return;
  let r = spacing * (.40 + .85 * hash(i, j, salt + 4) ** 2.4) * (.82 + .36 * swell);
  let tall = r * (.34 + .48 * hash(i, j, salt + 5) ** 1.5) * (.55 + .9 * swell) * (rocky ? 1.6 : 1);
  if (rocky) r *= .78;
  if (index) { tall = Math.min(1.36, tall*.28); r = Math.min(r, spacing*.85); }
  else if (glass) tall *= 1.15 + 1.5 * Math.max(0, Math.min(1, (flow - .66) / .24));

  if (contact && tall <= solidTall) return;
  if (ground.geo.base(px, py) < 1.5) return null;
  const q = nearRoad(ground.roads, px, py, tile);
  if (q) {
    const gap = Math.min(q.d - q.s.half, junctionClearance(ground.roads, q.s, px, py) || Infinity) - r;
    if (gap < 1.2) return null;
    // 路边修路时推平过，矮一些。
    tall *= Math.min(1, .45 + gap / 16);
  }
  if (inParking(px, py) || raced(px, py, r) || clear(px, py, r) || inRift(px, py, r) || inLagoon(px, py, r * .6) || nearLagoon(px, py)) return null;
  if (byHouse(px, py, r, tile)) return null;
  // 留在原位的低矮苔垫：近处画面与碰撞都读这一处高度。
  if (!index && rocky && tall > .35 && onTrail(px, py, r)) tall = .16;
  return { px, py, r, tall, rocky, west, glass, salt, variants };
}

// 高出地面一截的露岩团挡车 [东, 北, 半径, 高]。只看最里圈，和画质无关。
export function lavaSolids(ground, clear, x, y, radius) {
  const out = [], { spacing } = rings[0], reach = radius + 2.2;
  if (mossyLavaAt(x, y) < .1 && obsidian(x, y) > 1.3) return out;
  const survey = lavaCache(ground, clear);
  for (let j = Math.floor((y - reach) / spacing); j <= Math.floor((y + reach) / spacing); j++)
    for (let i = Math.floor((x - reach) / spacing); i <= Math.floor((x + reach) / spacing); i++) {
      const lump = sample(survey, i, j, true);
      if (lump && lump.rocky && lump.tall > solidTall && Math.hypot(lump.px - x, lump.py - y) < radius + lump.r)
        out.push([lump.px, lump.py, lump.r * .9, lump.tall]);
    }
  return out;
}

export function lavaField(root, ground, climate, jobs, clear) {
  const mossMap = lazyMap('moss'), rockMap = lazyMap('lava-rock');
  const stoneBlend = { value:new T.Vector2() };
  const forms = Array.from({ length: 3 }, (_, i) => dome(i * 2.3 + 4, true));
  const eye = new T.Vector2(), hairs = { value: 1 };
  const local = new T.Vector3(-1, 116, 33), remote = new T.Vector3(71, 294, 68);
  function group(models, band, capacity, detail) {
    const uniforms = { ...climate.u, cameraRange, ditherPhase, mossMap, rockMap, stoneBlend,
      eye: { value: eye }, hairs, band: { value: band }, shell: { value: 0 } };
    const defines = detail ? { DETAIL: 1 } : {};
    const material = new T.ShaderMaterial({ defines, uniforms, vertexShader, fragmentShader });
    const meshes = models.map(g => {
      g.setAttribute('lavaTrait', new T.InstancedBufferAttribute(new Float32Array(capacity*4), 4).setUsage(T.DynamicDrawUsage));
      g.setAttribute('lavaRange', new T.InstancedBufferAttribute(new Float32Array(capacity*2), 2).setUsage(T.DynamicDrawUsage));
      const m = new T.InstancedMesh(g, material, capacity);
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = m.visible = false;
      root.add(m);
      return m;
    });
    // 绒毛沿用真实近景表面，两个绒片层只提交能看见的前缀。
    const fur = !detail ? [] : [.025, .052].flatMap(offset => {
      const strand = new T.ShaderMaterial({ defines, uniforms: { ...uniforms, shell: { value: offset } }, vertexShader, fragmentShader });
      return meshes.map(base => {
        const m = new T.InstancedMesh(base.geometry, strand, capacity);
        m.instanceMatrix = base.instanceMatrix;
        m.count = 0;
        m.frustumCulled = m.visible = false;
        root.add(m);
        return [m, base];
      });
    });
    return { meshes, fur };
  }
  const close = group(forms.map(f => f.high), local, 510, true);
  const middle = group(forms.map(f => f.coarse), local, 2600, false);
  const far = group([dome(1).coarse, dome(3.3).coarse], remote, 1300, false);
  const meshes = [...close.meshes, ...middle.meshes, ...far.meshes];
  const normal = new T.Vector3(), up = new T.Vector3(0,1,0);
  const axis = new T.Quaternion(), roll = new T.Quaternion(), at = new T.Vector3(), size = new T.Vector3();
  let height, ox, oy, tier, level, shown = false;
  const survey = lavaCache(ground,clear);
  // 熔岩区每帧要筛数千块。连续存放地块内的实例，避免逐石分配对象、矩阵和材质数组。
  // 每条依次为 [东,北,中心高,地高,待校地,半径,变体,渐隐,岩高,质地×4,线性变换×9]。
  const stride = 22;
  const measure = new T.Matrix4();
  function place(i,j,distant,tile,items) {
    const lump = distant ? lumpAt(ground,clear,1,i,j,tile) : sample(survey,i,j,false);
    if (!lump) return;
    const { px, py, r, tall, rocky, west, glass, salt, variants } = lump;
    let bed;
    if (distant) {
      // 苔丘直径可达二十米。取整片基岩的坡向，别把一米见方的石纹放大到整座丘。
      const geo = ground.geo;
      bed = geo.base(px,py);
      normal.set(geo.base(px-r,py)-geo.base(px+r,py),2*r,geo.base(px,py+r)-geo.base(px,py-r)).normalize();
    } else bed = height(px,py,px,py,normal);
    if (normal.y < .86 && !(rocky && tall > solidTall)) return;
    if (normal.y < .86) normal.copy(up);
    if (rocky && tall > r*1.5) normal.lerp(up, 1 - 1.5*r/tall).normalize();
    const m = measure.compose(at,roll.setFromUnitVectors(up,normal)
      .multiply(axis.setFromAxisAngle(up,hash(i,j,salt+6)*6.28)),
      size.set(r*(.85+.4*hash(i,j,salt+7)),tall,r*(.75+.35*hash(i,j,salt+8)))).elements;
    const tone = hash(i>>2,j>>2,salt+9)*.6 + hash(i,j,salt+10)*.4;
    const seed = hash(i,j,salt+12);
    const wear = rocky ? (glass ? .9 : .42) + (glass ? .4 : .34)*hash(i,j,salt+11) : west ? -.46 : 0;
    const kind = glass ? .6 : west ? 1 : (px-397015)**2+(py-419068)**2 < 900**2 ? .85 : 0;
    const variant = Math.floor(hash(i,j,salt+13)*variants);
    const span = distant ? .82+.18*seed : .67+.24*Math.min(1,tall*.77+r*.2)+.09*seed;
    const radius = Math.max(2.1*r,1.5*tall)+.1;
    items.push(px,py,bed-tall*.10,bed,distant||overRoadbed(ground,px,py)?0:1,radius,variant,span,tall,
      wear,tone,seed,kind,m[0],m[1],m[2],m[4],m[5],m[6],m[8],m[9],m[10]);
  }
  const rocks = rockWindow(rings[0].spacing,block,'lava0',1,(i,j,tile,items)=>place(i,j,false,tile,items),finish);
  const ridges = rockWindow(rings[1].spacing,5,'lava2',.25,(i,j,tile,items)=>place(i,j,true,tile,items),finish);
  const sphere = new T.Sphere();
  function send(m,data,b,hair,start,end) {
    const k = m.count;
    if (k >= m.instanceMatrix.count) return;
    m.count++;
    const at = hair ? m.userData.furCount++ : k;
    const matrix = m.instanceMatrix.array, a = m.geometry.attributes;
    const trait = a.lavaTrait.array, range = a.lavaRange.array;
    if (at !== k) {
      matrix.copyWithin(k*16, at*16, at*16+16);
      trait.copyWithin(k*4, at*4, at*4+4);
      range.copyWithin(k*2, at*2, at*2+2);
    }
    const o=at*16;
    // 仿射矩阵的最后一行沿用构造时的 (0,0,0,1)。
    matrix[o]=data[b+13]; matrix[o+1]=data[b+14]; matrix[o+2]=data[b+15];
    matrix[o+4]=data[b+16]; matrix[o+5]=data[b+17]; matrix[o+6]=data[b+18];
    matrix[o+8]=data[b+19]; matrix[o+9]=data[b+20]; matrix[o+10]=data[b+21];
    matrix[o+12]=sphere.center.x; matrix[o+13]=sphere.center.y; matrix[o+14]=sphere.center.z;
    trait[at*4]=data[b+9]; trait[at*4+1]=data[b+10]; trait[at*4+2]=data[b+11]; trait[at*4+3]=data[b+12];
    range[at*2] = start;
    range[at*2+1] = end;
  }
  // 整块写完才提交，远离视锥的地块每块只测一次。
  function finish(tile, items, spacing) {
    let min = Infinity, max = -Infinity, radius = 0;
    for (let i=0; i<items.length; i+=stride) {
      min=Math.min(min,items[i+2]); max=Math.max(max,items[i+2]); radius=Math.max(radius,items[i+5]);
    }
    tile.h = (min + max)*.5;
    tile.r = Math.hypot(spacing*Math.SQRT1_2,(max-min)*.5) + radius;
    return new Float64Array(items);
  }
  // 极低预算下，先从与碰撞相同的格里取露岩和大苔墩。已经驶近的块本次不再
  // 塞入新的小团，整块离开渐隐范围以后才允许替换为完整密度。
  function protect(tile) {
    const items = [];
    for (let j = tile.j; j < tile.j + block; ++j)
      for (let i = tile.i; i < tile.i + block; ++i) {
        const small = hash(i,j,804) < .67;
        if (small) {
          const lump = sample(survey,i,j,true);
          if (!lump?.rocky || lump.tall <= solidTall) continue;
        }
        place(i,j,false,tile,items);
      }
    tile.items = items.length ? finish(tile,items,block*rings[0].spacing) : items;
    tile.reduced = tile.ready = true;
    tile.entered = undefined;
  }
  const cullTile = new T.Sphere();
  function gather(tiles, distant, frustum) {
    const strands = !distant && level > 0 && climate.u.winter.value < 1;
    const band = distant ? remote : local;
    const x = eye.x+ox, y = oy-eye.y, detail2 = band.z*band.z;
    // 极高的轮廓多留一帧的剔除余量，让顶点着色器先完全收完再回收实例。
    const rim = distant ? 0 : 3;
    const limit = distant ? band.y : Math.max(band.y,84);
    for (let t=0; t<tiles.visible.length; t++) {
      const tile = tiles.visible[t];
      const dist = (tile.x-x)**2 + (tile.y-y)**2;
      if (!distant && rocks.moving && !tile.ready && !tile.items.length && dist < 68*68) {
        protect(tile);
      }
      const list = tile.items;
      if (!list.length) continue;
      const progress = tiles.opening(tile);
      if (dist > (limit+rim+tile.halfDiagonal)**2) continue;
      if (distant && dist < (band.x-tile.halfDiagonal)**2) continue;
      cullTile.center.set(tile.x-ox,tile.h,oy-tile.y);
      cullTile.radius = tile.r+1;
      if (!frustum.intersectsSphere(cullTile)) continue;
      for (let i=0;i<list.length;i+=stride) {
        const px=list[i], py=list[i+1], tall=list[i+8], dx=px-x, dy=py-y;
        const d2=dx*dx + dy*dy;
        // 高耸岩尖在流畅档额外保留一段渐隐带，避免 2 米步距内丢掉半个车轮的高度。
        const peak = !distant && tall > 1.9;
        const end = (peak ? Math.max(band.y,84) : band.y)*list[i+7];
        if (d2 >= (end + (tall > 1.25 ? rim : 0))**2 || (distant && d2 <= band.x*band.x)) continue;
        if (list[i+4] && overRoadbed(ground,px,py)) {
          const bed = height(px,py,px,py,normal);
          list[i+2] += bed - list[i+3];
          tile.r += Math.abs(bed-list[i+3]);
          list[i+4] = 0;
        }
        sphere.center.set(px-ox,list[i+2],oy-py);
        sphere.radius=list[i+5];
        if (!frustum.intersectsSphere(sphere)) continue;
        const group = distant ? far : d2 < detail2 ? close : middle;
        const start = distant ? end*.70 : peak ? Math.max(51,end*.57) : end*.57;
        const delay = progress >= end-start ? 0 :
          Math.max(0, end - Math.sqrt(d2) - progress * Math.max(1,(end-start)/27));
        send(group.meshes[list[i+6]],list,i,strands && list[i+9]===0 && d2<19*19,start-delay,end-delay);
      }
    }
  }
  function upload(attr, count) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, count*attr.itemSize);
    attr.needsUpdate = true;
  }
  return {
    update(x, y, originX, originY, quality, on, sampleHeight) {
      tier = quality;
      level = climate.u.sceneryLevel?.value ?? tier;
      hairs.value = Math.min(1,level);
      const preload = Math.ceil(Math.max(level,tier));
      const pad = horizon[preload] + 86;
      shown = on && (nearLava(x,y,pad) || (x > 494900-pad && x < 497300+pad && y > 385800-pad && y < 387650+pad));
      if (!shown) {
        for (const m of meshes) m.visible = false;
        for (const [m] of close.fur) m.visible = false;
        return;
      }
      mossMap.load();
      rockMap.load();
      stoneBlend.value.set(mossMap.blend.value,rockMap.blend.value);
      ox = originX; oy = originY; height = sampleHeight;
      eye.set(x-ox,oy-y);
      local.set(-1,atDetail(level,...extent),atDetail(level,25,30,34));
      remote.set(local.y*.59,atDetail(level,...horizon),local.y*.48);
      rocks.update(x,y,Math.max(extent[preload],84),ground.geo,jobs,climate.u.seconds?.value);
      ridges.update(x,y,horizon[preload],ground.geo,jobs,climate.u.seconds?.value);
    },
    cull(frustum) {
      if (!shown) return;
      for (const m of meshes) m.count = m.userData.furCount = 0;
      gather(rocks,false,frustum);
      gather(ridges,true,frustum);
      for (const m of meshes) {
        m.visible = m.count > 0;
        if (!m.visible) continue;
        upload(m.instanceMatrix,m.count);
        upload(m.geometry.attributes.lavaTrait,m.count);
        upload(m.geometry.attributes.lavaRange,m.count);
      }
      for (const [m,base] of close.fur) {
        m.count = base.userData.furCount;
        m.visible = m.count > 0;
      }
    },
  };
}
