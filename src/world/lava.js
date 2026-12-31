import { atDetail } from '../quality.js';
import { rockWindow, surface, overRoadbed } from './rock-window.js';
import { snowLightGLSL } from './frozen-ground.js';
import * as T from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { cameraRange, ditherPhase, groundDiscard } from './camera-fade.js';
import { carContactGLSL } from './road-cars.js';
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
const extent = [62, 72, 80], horizon = [155, 186, 214];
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
  const raw = new T.IcosahedronGeometry(1, refine ? 1 : 0);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const coarse = mergeVertices(raw);
  const p = coarse.attributes.position, unit = new T.Vector3();
  const skin = new T.BufferAttribute(new Float32Array(p.count*4), 4);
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
    // 熔壳在沟两侧隆起，断口沿同一条沟压暗。深度随网格一起收拢。
    let cap = v.y > 0 ? Math.pow(v.y, refine ? .79 : .9) : v.y * .6;
    let hollow = 0;
    if (refine && v.y > .18) {
      const crest = T.MathUtils.smoothstep(v.y, .18, .65);
      const cut = v.x + .15*Math.sin(v.z*4 + seed) - .29*Math.cos(seed);
      const fork = v.z + .38*v.x + .4*Math.sin(seed);
      hollow = crest * (1 - T.MathUtils.smoothstep(Math.min(Math.abs(cut), Math.abs(fork)*1.55), .025, .32));
      cap += crest*(.035 - .19*v.z*Math.cos(seed) - .11*Math.abs(v.x)) - hollow*(.29 + .08*Math.sin(seed));
    }
    st.setW(i, hollow);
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
  // 绒毛只在 19 米内，细网格还未收拢。三点都低于片元裁线的面不会留下任何像素。
  const fleece = new T.BufferGeometry(), top = [];
  for (let i=0; i<faces.length; i+=3) {
    const a=faces[i], b=faces[i+1], c=faces[i+2];
    if (Math.max(hp.getY(a),hp.getY(b),hp.getY(c)) >= .02) top.push(a,b,c);
  }
  fleece.setIndex(top);
  fleece.attributes = high.attributes;

  // 远处小岩团把中间纬线收拢到相邻的冠顶、岩肩和裙边。保留同一批顶点的
  // 法线、岩纹和扰动，过渡的最后一帧只比远模多了一些面积为零的三角面。
  const outer = new T.BufferGeometry(), reduced = [];
  const keep = i => {
    const y = sphere.getY(i);
    return (y < -.29 && y > -.65) || y > .99 || (y > .49 && y < .54);
  };
  const parent = Array.from({ length:p.count }, (_,i) => {
    if (keep(i)) return i;
    unit.fromBufferAttribute(sphere,i);
    let nearest = -1, min = Infinity;
    for (let j=0; j<p.count; j++) {
      if (!keep(j) || (unit.y===0 && sphere.getY(j)>=0)) continue;
      const d = unit.distanceToSquared(endpoint.fromBufferAttribute(sphere,j));
      if (d<min) { min=d; nearest=j; }
    }
    return nearest;
  });
  for (let i=0; i<kept.length; i+=3) {
    const a=parent[kept[i]], b=parent[kept[i+1]], c=parent[kept[i+2]];
    if (a!==b && a!==c && b!==c) reduced.push(a,b,c);
  }
  outer.setIndex(reduced);
  for (const [name, attr] of Object.entries(coarse.attributes)) {
    const low = attr.clone();
    parent.forEach((j,i) => low.copyAt(i,attr,j));
    coarse.setAttribute('low_' + name,low);
    outer.setAttribute(name,attr);
  }
  return { coarse, high, outer, fleece };
}
const vertexShader = `
attribute vec4 lavaTrait;
attribute vec4 lavaSkin;
attribute vec2 lavaRange;
attribute vec3 rugged;
#if defined(DETAIL) || defined(MIDDLE)
 uniform float focus;
 attribute vec3 low_position,low_normal,low_rugged;
 attribute vec4 low_lavaSkin;
#endif
uniform vec2 eye;uniform vec3 band;uniform float shell,winter,hairs;
#ifdef DETAIL
 uniform vec4 nearCar[4],nearWay[4],underCar;
#endif
varying vec3 pos,norm;varying vec4 skin,trait;varying float above;
void main(){
 mat3 m=mat3(instanceMatrix);vec3 ctr=instanceMatrix[3].xyz;
 float d=length(ctr.xz-eye);
 float grow=1.-smoothstep(lavaRange.x,lavaRange.y,d);
 if(band.x>0.)grow*=smoothstep(band.x,band.x+band.z,d);
 if(grow<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec3 local=position, N=normal, roughness=rugged;
 vec4 st=lavaSkin;
 vec3 scale2=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
 vec3 size=sqrt(scale2);
 #if defined(DETAIL) || defined(MIDDLE)
  float scale=sqrt(max(max(size.x,size.z),size.y)*size.y)*focus;
  #ifdef DETAIL
   float t=smoothstep(19.,clamp(scale*11.,24.,band.z),d);
  #else
   float end=clamp(scale*21.,36.,68.);
   float t=smoothstep(end*.75,end,d);
  #endif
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
 float near=(1.-smoothstep(12.,19.,d))*(1.-winter)*hairs;
 if(shell>0.&&near<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
 skin=vec4(st.xy*size.xz,shell*near,st.w);trait=lavaTrait;trait.x=abs(trait.x);
 if(lavaTrait.w>.9&&band.x<0.)skin.xy*=.78+.44*fract(lavaTrait.z*5.37);
 norm=m*(N/scale2);
 p+=normalize(norm)*skin.z;
 vec4 wp=modelMatrix*vec4(p,1.);pos=wp.xyz;
 gl_Position=projectionMatrix*viewMatrix*wp;}`;

// trait：岩石露出度（入顶点前非正数代表软苔）、色调、种子、熔岩区类型。
const fragmentShader = airGLSL + snowLightGLSL + shadowGLSL + localSunlightGLSL + `
#ifdef DETAIL
 ${carContactGLSL}
#endif
uniform sampler2D mossMap,rockMap;uniform vec2 stoneBlend;uniform float cameraRange,ditherPhase,shell;
varying vec3 pos,norm;varying vec4 skin,trait;varying float above;
void main(){
 vec3 N=normalize(norm);
 vec2 st=skin.xy+trait.z*vec2(17.,29.);
 vec2 dx=dFdx(skin.xy),dy=dFdy(skin.xy);
 vec4 wear=textureGrad(field,st*.11,dx*.11,dy*.11);
 vec3 tuft=mix(vec3(.502),textureGrad(mossMap,st*.38,dx*.38,dy*.38).rgb,stoneBlend.x);
 #ifdef DETAIL
 vec3 fiber=mix(vec3(.502),textureGrad(mossMap,st*1.14+wear.ar*.023,dx*1.14,dy*1.14).rgb,stoneBlend.x);
 #else
 vec3 fiber=vec3(.502);
 #endif
 vec3 stone=mix(vec3(.23),textureGrad(rockMap,st*.43,dx*.43,dy*.43).rgb,stoneBlend.y);
 float dist=length(pos-cameraPosition);
 #ifdef DETAIL
 fiber=mix(fiber,vec3(.502),smoothstep(12.,22.,dist));
 #endif
 // 苔色由整片的含水量和局部绒头共同决定。秋季枯黄只留在薄苔间。
 float nap=dot(tuft,vec3(.45,.22,.33))+.42*(fiber.g-.5);
 float patchy=smoothstep(.24,.79,.48*wear.r+.28*trait.y+.24*tuft.b);
 vec3 moss=mix(vec3(.284,.302,.219),vec3(.477,.489,.371),patchy);
 moss*=mix(.82,1.,trait.y)*(.55+.89*nap);
 moss*=mix(vec3(1.),vec3(1.04,.91,.76),autumn*(1.-patchy));
 // 流动的熔壳留下弯曲绳纹，亚像素时淡出。
 #ifdef DETAIL
 float phase=st.y*32.+wear.r*21.+wear.a*6.+tuft.b*1.8;
 float rope=sin(phase)*(1.-smoothstep(.65,3.,fwidth(phase)))*smoothstep(.32,.72,wear.a)*(1.-smoothstep(12.,22.,dist));
 #else
 float rope=0.;
 #endif
 float grit=dot(stone,vec3(.28,.6,.12));
 float pore=smoothstep(.24,.51,tuft.r*.6+fiber.r*.4);
 vec3 rock=vec3(.18,.176,.168)*(.48+1.88*grit+.38*pore+.14*rope);
 rock+=vec3(.15,.154,.125)*smoothstep(.40,.63,grit+.14*(wear.g-.5));
 float fissure=max(skin.w,1.-smoothstep(.015,.19,wear.g+.12*(tuft.b-.5)));
 float hold=N.y*.48+above*.34+.11*N.x+.75*(wear.r-.5)+.43*(nap-.5)-trait.x*.75+.15-.39*fissure;
 float cover=smoothstep(.045,.27,hold);
 vec3 c=mix(rock,moss,cover);
 float crevice=smoothstep(.04,.58,above+.27*(wear.a-.5));
 c*=mix(.24,1.,crevice)*(1.-.61*fissure*(1.-.57*cover));
 vec3 flatN=N;
 float snowed=winter*smoothstep(.12,.55,N.y+.35*(wear.r-.5)+.2*above);
 c=mix(c,vec3(.82,.86,.91),snowed);
 c*=1.-wetness*.28*(1.-winter);
 #ifdef DETAIL
 float near=(1.-smoothstep(12.,23.,dist))*(1.-.75*winter*cover);
 float relief=.023*wear.a-.035*fissure+.018*cover+mix(.032*grit+.004*rope+.006*pore,.019*nap,cover);
 vec2 dh=vec2(dFdx(relief),dFdy(relief));
 vec3 a=dFdx(pos),b=dFdy(pos);
 #ifdef FADE
  ${groundDiscard}
 #endif
 #ifdef FLEECE
  if(nap+.22*(fiber.b-.5)<.43+shell*6.||cover<.68||above<.02)discard;
 #endif
 if(near>0.){
  vec3 bump=cross(b,N)*dh.x+cross(N,a)*dh.y;
  float area=dot(a,cross(b,N));
  N=normalize(N-bump*(sign(area)*near*inversesqrt(area*area+3.2*dot(bump,bump)+1e-14)));
 }
  // 绒片和苔垫共用轮下明暗。绒苔还有散射光，贴地处保留一部分亮度。
  vec2 delta=pos.xz-nearCar[0].xz;
  float d2=dot(delta,delta);
  if(d2<30.)c*=mix(1.,carContact(pos),.65*(1.-smoothstep(16.,30.,d2)));
 #endif
 float visibility=localSunlight(pos);
 #ifdef DETAIL
 visibility*=castVisibility(pos);
 #endif
 moonDiffuse=max(0.,dot(N,moon.xyz));
 // 绒苔的漫反射绕到背面一点。
 float diffuse=mix(max(0.,dot(N,sun)),max(0.,(dot(N,sun)+.35)/1.35),cover);
 vec3 lit=illuminate(c,diffuse,visibility)*mix(.72,1.,clamp(N.y*.7+.5,0.,1.));
 vec3 V=normalize(cameraPosition-pos);
 float rim=1.-clamp(dot(N,V),0.,1.);
 lit+=lit*rim*rim*(.16+.69*visibility*max(0.,dot(-V,sun)))*(.55+nap)*cover*(1.-winter);

 if(snowed>0.)lit=mix(lit,snowLight(vec3(.93,.925,.91),lit,normalize(mix(flatN,N,.12)),visibility,1.),snowed);
 // 晴朗白天只画到两百余米，此时近地消光可用一阶近似。
 if(mist<.0001&&groundMist<.00001&&daylight>.99){
  vec3 tau=dist*(mist*.73+vec3(.000016,.000026,.000037)*smoothstep(8.,155.,dist));
  tau+=vec3(.070,.077,.089)*.00083*max(0.,dist-90.);
  airTransmit=1.-tau;
  lit=sqrt(mix(lit*lit,vec3(.49,.59,.68),tau));
 }else lit=haze(lit,-V,dist,pos.y);
 if(headK.x<.002&&lampN<.5)gl_FragColor=vec4(emitColor(lit),1.);
 else gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.05)*airTransmit),1.);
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
  const focus = { value: 1 };
  function group(models, band, capacity, defines = {}) {
    const uniforms = { ...climate.u, cameraRange, ditherPhase, mossMap, rockMap, stoneBlend,
      eye: { value: eye }, hairs, focus, band: { value: band }, shell: { value: 0 } };
    const material = new T.ShaderMaterial({ defines, uniforms, vertexShader, fragmentShader });
    const fade = defines.DETAIL && new T.ShaderMaterial({ defines: { ...defines, FADE: 1 }, uniforms, vertexShader, fragmentShader });
    const meshes = models.map(g => {
      g.setAttribute('lavaTrait', new T.InstancedBufferAttribute(new Float32Array(capacity*4), 4).setUsage(T.DynamicDrawUsage));
      g.setAttribute('lavaRange', new T.InstancedBufferAttribute(new Float32Array(capacity*2), 2).setUsage(T.DynamicDrawUsage));
      const m = new T.InstancedMesh(g, material, capacity);
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      // 连续两帧都在视野里的实例保留原槽位。出画或换网格留下的孔，交给新实例和尾部填。
      // dirty 的低三位依次对应实例矩阵、岩性、渐隐区间。
      m.userData = { source: new Array(capacity), base: new Uint16Array(capacity), occupied: new Uint8Array(capacity),
        incoming: new Array(capacity), offset: new Uint16Array(capacity), hair: new Uint8Array(capacity),
        range: new Float32Array(capacity*2), dirty: new Uint8Array(capacity), furCount: 0 };
      m.count = 0;
      m.frustumCulled = m.visible = false;
      root.add(m);
      return m;
    });
    // 绒毛沿用真实近景表面，两个绒片层只提交能看见的前缀。
    const fur = !defines.DETAIL ? [] : [.011, .023].flatMap(offset => {
      const strand = new T.ShaderMaterial({ defines: { ...defines, FADE: 1, FLEECE: 1 }, uniforms: { ...uniforms, shell: { value: offset } }, vertexShader, fragmentShader });
      return meshes.map((base,i) => {
        const m = new T.InstancedMesh(forms[i].fleece, strand, capacity);
        m.instanceMatrix = base.instanceMatrix;
        m.count = 0;
        m.frustumCulled = m.visible = false;
        root.add(m);
        return [m, base];
      });
    });
    return { meshes, fur, material, fade };
  }
  const close = group(forms.map(f => f.high), local, 510, { DETAIL: 1 });
  // 让场景预热也编译贴近镜头的渐隐版本，首次裁剪时再按实际距离分配。
  close.meshes[0].material = close.fade;
  const middle = group(forms.map(f => f.coarse), local, 2600, { MIDDLE: 1 });
  const outer = group(forms.map(f => f.outer), local, 2600);
  const far = group([dome(1).coarse, dome(3.3).coarse], remote, 1300);
  const meshes = [...close.meshes, ...middle.meshes, ...outer.meshes, ...far.meshes];
  const normal = new T.Vector3(), up = new T.Vector3(0,1,0);
  const axis = new T.Quaternion(), roll = new T.Quaternion(), at = new T.Vector3(), size = new T.Vector3();
  let height, ox, oy, tier, level, shown = false;
  const survey = lavaCache(ground,clear);
  // 熔岩区每帧要筛数千块。连续存放地块内的实例，避免逐石分配对象、矩阵和材质数组。
  // 每条依次为 [东,北,中心高,地高,待校地,半径,变体,渐隐,岩高,质地×4,线性变换×9,槽位,尺寸]。
  const stride = 24;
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
    const span = distant ? .82+.18*seed : .55+.36*Math.min(1,tall*.77+r*.2)+.09*seed;
    const radius = Math.max(2.1*r,1.5*tall)+.1;
    // 用岩高和最大轴的几何平均估算屏幕占比，扁苔垫可比同宽的尖岩早收拢。
    const spanSize = Math.sqrt(Math.max(size.x,size.y,size.z)*size.y);
    items.push(px,py,bed-tall*.10,bed,distant||overRoadbed(ground,px,py)?0:1,radius,variant,span,tall,
      wear,tone,seed,kind,m[0],m[1],m[2],m[4],m[5],m[6],m[8],m[9],m[10],-1,spanSize);
  }
  const rocks = rockWindow(rings[0].spacing,block,'lava0',1,(i,j,tile,items)=>place(i,j,false,tile,items),finish);
  const ridges = rockWindow(rings[1].spacing,5,'lava2',.25,(i,j,tile,items)=>place(i,j,true,tile,items),finish);
  const previous = new T.Frustum();
  let oxLast, oyLast, version, strands, settled=false;
  function enqueue(s,data,b,hair,start,end) {
    const i=s.pending++;
    s.incoming[i]=data;
    s.offset[i]=b;
    s.hair[i]=+hair;
    s.range[i*2]=start;
    s.range[i*2+1]=end;
  }
  function send(m,data,b,hair,start,end) {
    const s=m.userData;
    if (m.count >= s.source.length) return;
    m.count++;
    if (hair) s.furCount++;
    const at=data[b+22];
    if (at<0 || s.source[at]!==data || s.base[at]!==b || (at<s.previousFur)!==hair) {
      enqueue(s,data,b,hair,start,end);
      return;
    }
    s.occupied[at]=1;
    const range=m.geometry.attributes.lavaRange.array;
    if (range[at*2]!==Math.fround(start) || range[at*2+1]!==Math.fround(end)) {
      range[at*2]=start;
      range[at*2+1]=end;
      s.dirty[at]=4;
      s.fading=true;
    }
  }
  function publish(m,shifted) {
    const s=m.userData, n=m.count;
    const matrix=m.instanceMatrix.array, a=m.geometry.attributes;
    const trait=a.lavaTrait.array, range=a.lavaRange.array;
    // 前缀和总数缩放时，边界外仍可见的岩石和新进场的岩石一起补空位。
    const first = s.previousFur===s.furCount ? n : Math.min(n,s.previousFur,s.furCount);
    for (let i=first;i<s.previousCount;i++) {
      if (!s.occupied[i] || (i<n && (i<s.previousFur)===(i<s.furCount))) continue;
      enqueue(s,s.source[i],s.base[i],i<s.previousFur,range[i*2],range[i*2+1]);
      s.occupied[i]=0;
    }
    if (n<s.previousCount) s.source.fill(null,n,s.previousCount);
    let hair=0, body=s.furCount;
    for (let i=0;i<s.pending;i++) {
      const data=s.incoming[i], b=s.offset[i];
      let at;
      if (s.hair[i]) {
        while (s.occupied[hair]) hair++;
        at=hair++;
      } else {
        while (s.occupied[body]) body++;
        at=body++;
      }
      data[b+22]=at;
      s.source[at]=data;
      s.base[at]=b;
      s.incoming[i]=null;
      s.dirty[at]=7;
      const o=at*16;
      matrix[o]=data[b+13]; matrix[o+1]=data[b+14]; matrix[o+2]=data[b+15];
      matrix[o+4]=data[b+16]; matrix[o+5]=data[b+17]; matrix[o+6]=data[b+18];
      matrix[o+8]=data[b+19]; matrix[o+9]=data[b+20]; matrix[o+10]=data[b+21];
      matrix[o+12]=data[b]-ox; matrix[o+13]=data[b+2]; matrix[o+14]=oy-data[b+1];
      trait[at*4]=data[b+9]; trait[at*4+1]=data[b+10]; trait[at*4+2]=data[b+11]; trait[at*4+3]=data[b+12];
      range[at*2]=s.range[i*2];
      range[at*2+1]=s.range[i*2+1];
    }
    if (shifted) for (let at=0;at<n;at++) {
      const data=s.source[at], b=s.base[at];
      matrix[at*16+12]=data[b]-ox;
      matrix[at*16+14]=oy-data[b+1];
      s.dirty[at] |= 1;
    }
    if (!n) return;
    if (s.pending || shifted) upload(m.instanceMatrix,s.dirty,n,1);
    if (s.pending) upload(a.lavaTrait,s.dirty,n,2);
    if (s.pending || s.fading) upload(a.lavaRange,s.dirty,n,4);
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
  function gather(tiles, distant, frustum) {
    const band = distant ? remote : local;
    const x = eye.x+ox, y = oy-eye.y;
    // 极高的轮廓多留一帧的剔除余量，让顶点着色器先完全收完再回收实例。
    const rim = distant ? 0 : 3;
    const limit = distant ? band.y : Math.max(band.y,84);
    const planes = frustum.planes;
    const look = planes[5].normal, horizontal = Math.hypot(look.x,look.z);
    tileLoop: for (let t=0; t<tiles.visible.length; t++) {
      const tile = tiles.visible[t];
      const dist = (tile.x-x)**2 + (tile.y-y)**2;
      if (!distant && rocks.moving && !tile.ready && !tile.items.length && dist < 68*68) {
        protect(tile);
      }
      if (!tile.ready) settled=false;
      const list = tile.items;
      if (!list.length) continue;
      const progress = tiles.opening(tile);
      if (progress<limit) settled=false;
      if (dist > (limit+rim+tile.halfDiagonal)**2) continue;
      if (distant && dist < (band.x-tile.halfDiagonal)**2) continue;
      // 整块已在某个裁面内，块里的岩石就不必再测这一面。
      let mask=0;
      const tx=tile.x-ox, tz=oy-tile.y, radius=tile.r+1;
      for (let j=0;j<6;j++) {
        const plane=planes[j], n=plane.normal;
        const gap=n.x*tx+n.y*tile.h+n.z*tz+plane.constant;
        if (gap < -radius) continue tileLoop;
        if (gap < radius) mask |= 1<<j;
      }
      rockLoop: for (let i=0;i<list.length;i+=stride) {
        const px=list[i], py=list[i+1], tall=list[i+8], dx=px-x, dy=py-y;
        const d2=dx*dx + dy*dy;
        // 高耸岩尖在流畅档额外保留一段渐隐带，避免 2 米步距内丢掉半个车轮的高度。
        const peak = !distant && tall > 1.9;
        const end = (peak ? Math.max(band.y,84) : band.y)*list[i+7];
        if (d2 >= (end + (tall > 1.25 ? rim : 0))**2 || (distant && d2 <= band.x*band.x)) continue;
        if (list[i+4]) {
          if (overRoadbed(ground,px,py)) {
            const bed = height(px,py,px,py,normal);
            list[i+2] += bed - list[i+3];
            tile.r += Math.abs(bed-list[i+3]);
            list[i+4] = 0;
            list[i+22] = -1;
          } else settled=false;
        }
        for (let bits=mask;bits;bits&=bits-1) {
          const plane=planes[31-Math.clz32(bits & -bits)], n=plane.normal;
          if (n.x*(px-ox)+n.y*list[i+2]+n.z*(oy-py)+plane.constant < -list[i+5]) continue rockLoop;
        }
        let group=far;
        if (!distant) {
          const scale=list[i+23]*focus.value;
          const nearEnd=Math.min(band.z,Math.max(24,scale*11));
          const smallEnd=Math.min(68,Math.max(36,scale*21));
          group=d2<nearEnd*nearEnd ? close : d2<smallEnd*smallEnd ? middle : outer;
        }
        // 只有车尾到相机的走廊内需要逐像素淡出。其余整批不写 discard，允许显卡先剔除被挡住的岩面。
        if (group === close && d2 < 16*16 && dx*look.x-dy*look.z < 4 &&
            Math.abs(dx*look.z+dy*look.x) <= horizontal*(2.2+list[i+5]*.82)) {
          close.meshes[list[i+6]].material = close.fade;
        }
        const start = distant ? end*.70 : peak ? Math.max(51,end*.57) : end*.57;
        const delay = progress >= end-start ? 0 :
          Math.max(0, end - Math.sqrt(d2) - progress * Math.max(1,(end-start)/27));
        send(group.meshes[list[i+6]],list,i,!distant && strands && list[i+9]===0 && d2<19*19,start-delay,end-delay);
      }
    }
  }
  // 合并间隔不超过 768 字节的上传。两次剔除之间没有绘制时，提交整个可见前缀。
  function upload(attr, dirty, count, mask) {
    const gap=192/attr.itemSize;
    if (attr.updateRanges.length) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0,count*attr.itemSize);
      attr.needsUpdate=true;
      return;
    }
    let start=-1, end=0;
    for (let k=0;k<count;k++) {
      if (!(dirty[k]&mask)) continue;
      if (start===-1) start=k;
      else if (k-end>gap) {
        attr.addUpdateRange(start*attr.itemSize,(end-start)*attr.itemSize);
        start=k;
      }
      end=k+1;
    }
    if (start===-1) return;
    attr.addUpdateRange(start*attr.itemSize,(end-start)*attr.itemSize);
    attr.needsUpdate=true;
  }
  return {
    update(x, y, originX, originY, quality, on, sampleHeight) {
      const next = climate.u.sceneryLevel?.value ?? quality;
      const fur = next > 0 && climate.u.winter.value < 1;
      if (version!==ground.geo.version || quality!==tier || next!==level || strands!==fur ||
          ox!==originX || oy!==originY || eye.x!==x-ox || eye.y!==oy-y) settled=false;
      version=ground.geo.version; tier=quality; level=next; strands=fur;
      hairs.value = Math.min(1,level);
      const preload = Math.ceil(Math.max(level,tier));
      const pad = horizon[preload] + 86;
      shown = on && (nearLava(x,y,pad) || (x > 494900-pad && x < 497300+pad && y > 385800-pad && y < 387650+pad));
      if (!shown) {
        settled=false;
        for (const m of meshes) m.visible = false;
        for (const [m] of close.fur) m.visible = false;
        return;
      }
      mossMap.load();
      rockMap.load();
      stoneBlend.value.set(mossMap.blend.value,rockMap.blend.value);
      ox = originX; oy = originY; height = sampleHeight;
      eye.set(x-ox,oy-y);
      local.set(-1,atDetail(level,...extent),atDetail(level,24,25,27));
      remote.set(local.y*.59,atDetail(level,...horizon),local.y*.48);
      rocks.update(x,y,Math.max(extent[preload],84),ground.geo,jobs,climate.u.seconds?.value);
      ridges.update(x,y,horizon[preload],ground.geo,jobs,climate.u.seconds?.value);
    },
    cull(frustum) {
      if (!shown) return;
      // 静止相机也要等地块、路床和入场渐隐都完成，才可重用整帧的可见列表。
      if (settled && frustum.planes.every((p,i)=>previous.planes[i].equals(p))) return;
      previous.copy(frustum);
      settled=true;
      // 视锥上下裁面的夹角决定单位长度投到屏幕上的比例，与顶点着色器共用。
      const dot = frustum.planes[2].normal.dot(frustum.planes[3].normal);
      focus.value = Math.sqrt((1-dot)/(1+dot));
      for (const m of meshes) {
        const s=m.userData;
        s.previousCount=m.count;
        s.previousFur=s.furCount;
        s.occupied.fill(0,0,m.count);
        s.dirty.fill(0);
        s.fading=false;
        m.count=s.furCount=s.pending=0;
      }
      for (const m of close.meshes) m.material = close.material;
      gather(rocks,false,frustum);
      gather(ridges,true,frustum);
      const shifted = ox!==oxLast || oy!==oyLast;
      for (const m of meshes) {
        m.visible = m.count > 0;
        publish(m,shifted);
      }
      oxLast=ox; oyLast=oy;
      for (const [m,base] of close.fur) {
        m.count = base.userData.furCount;
        m.visible = m.count > 0;
      }
    },
  };
}
