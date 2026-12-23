import { snowLightGLSL } from './frozen-ground.js';
import * as T from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { cameraRange, ditherPhase, cameraDiscard } from './camera-fade.js';
import { hash } from './meadow-plants.js';
import { junctionClearance } from './road-junction.js';
import { inParking } from './reynis-parking.js';
import { houses } from './settlement-data.js';
import { raced } from './rocks.js';
import { mossyLavaAt } from './volcanic-ground.js';
import { westLava } from './projection.js';
import { inRift } from './rift.js';
import { inLagoon, nearLagoon } from './lagoon.js';

// 苔藓熔岩：一团团圆鼓的苔垫盖着熔岩块，团间是深缝。三圈网格，越远越大越稀。只画不挡车。
// spacing 格距，from/to 渐入渐出的距离（按档缩放），detail 网格细分，variants 外形数。
const rings = [
  { spacing: 1.75, from: -30, to: 32, detail: 4, variants: 3, capacity: 1500, step: 5 },
  { spacing: 3.6, from: 27, to: 100, detail: 1, variants: 2, capacity: 3000, step: 16 },
  { spacing: 11, from: 94, to: 290, detail: 1, variants: 2, capacity: 2400, step: 60 },
];
const reachScale = [.62, .8, 1];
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

// 半球面加几层起伏，底边埋进地里。rough 越大越像破碎的熔岩块。
function dome(detail, seed) {
  let g = new T.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position, v = new T.Vector3();
  const lump = detail ? [.15, .09, .035] : [.12, .04, 0];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const a = v.x * 2.1 + seed * 1.7, b = v.z * 2.3 - seed, c = v.y * 1.9 + seed * .6;
    const r = 1 + lump[0] * Math.sin(a + Math.sin(c * 1.4)) * Math.sin(b + 1.3)
      + lump[1] * Math.sin(v.x * 4.7 + v.y * 3.1 + seed * 5) * Math.sin(v.z * 4.3 - v.y * 2.2)
      + (detail > 1 ? lump[2] * Math.sin(v.x * 7.4 + seed + 2 * v.y) * Math.sin(v.z * 6.8 - v.y * 5.1)
        + .04 * Math.sin(v.x * 12.6 - v.z * 4 + seed) * Math.sin(v.z * 11.8 + v.y * 9) : 0);
    // 下半球压扁收进地面，顶部略平。
    const skirt = 1 + .34 * Math.max(0, 1 - Math.max(0, v.y) / .45) ** 2;
    p.setXYZ(i, v.x * r * skirt, (v.y > 0 ? Math.pow(v.y, .9) : v.y * .5) * r, v.z * r * skirt);
  }
  // 朝下看不见的三角形去掉。
  const index = g.index.array, kept = [];
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    if (Math.max(p.getY(a), p.getY(b), p.getY(c)) > -.12) kept.push(a, b, c);
  }
  g.setIndex(kept);
  g.computeVertexNormals();
  return g;
}

const vertexShader = `
attribute vec4 lavaTrait;
uniform vec2 eye;uniform vec3 band;uniform float shell,winter;
varying vec3 pos,norm,body;varying vec4 trait;varying float above;
void main(){
 mat3 m=mat3(instanceMatrix);vec3 ctr=instanceMatrix[3].xyz;
 float far=length(ctr.xz-eye)+(lavaTrait.z-.5)*band.z;
 // 渐入渐出时从地里长出来，不闪。
 float grow=smoothstep(band.x,band.x+band.z,far)*(1.-smoothstep(band.y-band.z,band.y,far));
 if(grow<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec3 local=position;
 if(lavaTrait.w>.5&&lavaTrait.x>.5){
  float spike=fract(sin(dot(floor(position*3.1+lavaTrait.z*7.),vec3(12.98,78.23,37.71)))*43758.5);
  local*=.72+.6*spike;
 }
 // 车轮压过的地方塌下去。
 // 挡车的露岩团不压扁。
 float car=band.x<0.&&!(lavaTrait.x>.5&&length(m[1])>${solidTall.toFixed(2)})?1.-smoothstep(1.9,3.6,length(ctr.xz-eye)):0.;
 local.y*=grow*(1.-.8*car);
 vec3 p=m*local+ctr;p.y-=(1.-grow)*.15;
 float near=(1.-smoothstep(12.,19.,length(ctr.xz-eye)))*(1.-.6*lavaTrait.w)*(1.-winter);
 if(shell>0.&&near<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
 body=m*position;above=position.y;trait=lavaTrait;
 norm=m*(normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
 p+=normalize(norm)*shell*near;
 vec4 wp=modelMatrix*vec4(p,1.);pos=wp.xyz;
 gl_Position=projectionMatrix*viewMatrix*wp;}`;

// trait：岩石露出度、色调、种子、离路远近（备用）。苔藓取图两次，岩面一次。
// 苔的底色，团块和绒片共用。
const mossGLSL = `
vec3 mossTone(vec4 wear,float patchy,float tone){
 vec3 moss=mix(vec3(.300,.278,.198),vec3(.405,.385,.312),smoothstep(.30,.72,tone+wear.r-.5));
 moss=mix(moss,vec3(.352,.340,.172),smoothstep(.50,.88,wear.g*.35+wear.r*.45+patchy*.15));
 moss=mix(moss,vec3(.500,.482,.412),smoothstep(.62,.88,patchy)*.7);
 return moss*vec3(1.0,1.01,.99)*mix(vec3(1.),vec3(1.12,.86,.60),autumn*.6);
}`;
const fragmentShader = airGLSL + snowLightGLSL + shadowGLSL + localSunlightGLSL + mossGLSL + `
uniform sampler2D mossMap,rockMap;uniform float cameraRange,ditherPhase,shell;
varying vec3 pos,norm,body;varying vec4 trait;varying float above;
void main(){
 ${cameraDiscard}
 vec3 N=normalize(norm),w=abs(N);w*=w;w/=w.x+w.y+w.z;
 vec3 q=body+trait.z*vec3(17.,5.,29.);
 vec2 st=w.x>max(w.y,w.z)?q.zy:w.y>w.z?q.xz:q.xy;
 vec2 dx=dFdx(st),dy=dFdy(st);
 vec4 wear=textureGrad(field,st*.11,dx*.11,dy*.11);
 vec3 tuft=textureGrad(mossMap,st*.62,dx*.62,dy*.62).rgb;
 float patchy=textureGrad(mossMap,st*.17+wear.rg*.3,dx*.17,dy*.17).b;
 float dist=length(pos-cameraPosition);
 // 绒片层：按小格挖空，只留一根根苔尖。
 if(shell>0.){
  vec3 cell=floor((body+trait.z*13.)*42.);
  float strand=fract(sin(dot(cell,vec3(12.9898,78.233,37.719)))*43758.5453);
  if(strand+(tuft.g-.5)*1.1<.40+shell*4.||trait.x>.3||above<.02)discard;
 }
 // 按照片取样的灰绿绒苔：偏灰、低饱和，团与团之间略黄或发白。
 vec3 moss=mossTone(wear,patchy,trait.y);
 vec3 clump=textureGrad(mossMap,st*1.45+wear.ba*.2,dx*1.45,dy*1.45).rgb;
 float knob=textureGrad(field,st*.53+wear.ar*.6+tuft.rg*.05,dx*.53,dy*.53).g;
 moss*=(.55+.34*tuft.r+.26*tuft.g+.36*clump.b)*(.88+.28*smoothstep(.2,.8,knob))*1.48;
 // 雷克雅内斯的苔薄而发灰暗。
 moss*=mix(vec3(1.),vec3(.60,.61,.62),trait.w);
 // 团顶受天光发亮，团脚稍深。
 moss*=mix(.78,1.12,smoothstep(.0,.9,above+(wear.g-.5)*.4));
 // 低处的红褐色矮草。
 float rust=smoothstep(.54,.68,wear.b*.55+wear.a*.45+.20*patchy)*(1.-smoothstep(.25,.75,above))*step(.40,trait.z);
 moss=mix(moss,vec3(.30,.125,.075)*(.45+1.2*clump.g),rust);
 vec3 rock=textureGrad(rockMap,st*.36,dx*.36,dy*.36).rgb;
 rock=mix(vec3(dot(rock,vec3(.3,.6,.1))),rock,.40)*vec3(1.55,1.48,1.38)*(1.-.45*trait.w)+.035*(1.-trait.w);
 // 黑岩上的灰白地衣。
 rock=mix(rock,vec3(.36,.36,.31),smoothstep(.55,.72,wear.g*.6+clump.r*.45)*.7);
 // 苔几乎盖满，只有露岩团的侧面和零星破口见黑岩。
 float hold=N.y*.45+above*.35+(wear.r-.5)*.8+(tuft.b-.5)*.3-trait.x*.95+.34;
 float cover=smoothstep(.16,.30,hold);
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
 if(near>0.){
  float relief=mix(tuft.g*.8+clump.b*.7+smoothstep(.2,.8,knob)*.8+patchy*.6,(rock.r*1.6+wear.g*.6),1.-cover)+tuft.r*.4;
  vec3 a=dFdx(pos),b=dFdy(pos),bump=cross(b,N)*dFdx(relief)+cross(N,a)*dFdy(relief);
  float area=dot(a,cross(b,N));
  N=normalize(N-clamp(bump*sign(area)*.11/max(abs(area),1e-5),vec3(-.5),vec3(.5))*near);
 }
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 lampBase=c;moonDiffuse=max(0.,dot(N,moon.xyz));
 // 绒苔的漫反射绕到背面一点。
 float diffuse=mix(max(0.,dot(N,sun)),max(0.,(dot(N,sun)+.35)/1.35),cover);
 vec3 lit=illuminate(c,diffuse,visibility)*mix(.72,1.,clamp(N.y*.7+.5,0.,1.));
 vec3 V=normalize(cameraPosition-pos);
 float rim=1.-max(0.,dot(N,V));
 lit+=lit*rim*rim*(shell>0.?.35:.75)*cover*(1.-winter);
 vec3 E=headLight(pos,N,.05);
 lit=mix(lit,snowLight(vec3(.93,.925,.91),lit,normalize(mix(flatN,N,.12)),visibility,1.),snowed);
 lit=haze(lit,-V,dist,pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(lampBase)*E*airTransmit),1.);
}`;

export function lazyMap(name) {
  const t = new T.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  t.needsUpdate = true;
  const map = { value: t };
  let asked = false;
  map.load = () => {
    if (asked) return;
    asked = true;
    const img = new Image();
    img.onload = () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => {
      const next = new T.Texture(img);
      next.wrapS = next.wrapT = T.RepeatWrapping;
      next.anisotropy = 4;
      next.needsUpdate = true;
      map.value.dispose();
      map.value = next;
    });
    img.src = './tex/' + name + '.webp';
  };
  return map;
}

// 一格里的一团苔垫：位置、大小、是不是露岩。画面和碰撞用同一份。
function lumpAt(ground, clear, index, i, j) {
  const { spacing, variants } = rings[index], salt = 800 + index * 20;
  const px = (i + .15 + .7 * hash(i, j, salt)) * spacing, py = (j + .15 + .7 * hash(i, j, salt + 1)) * spacing;
  const flow = obsidian(px, py), glass = flow < 1;
  if (!glass) {
    if (mossyLavaAt(px, py) < .15 + .7 * hash(i, j, salt + 2)) return null;
    const type = ground.geo.type(px, py);
    if (type !== 3 && type !== 5 && type !== 6) return null;
  }
  if (ground.geo.base(px, py) < 1.5) return null;
  const west = westLava(px, py);
  // 熔岩舌和塌陷：大尺度上有高有低。
  const swell = .5 + .5 * Math.sin(px * .043 + 2. * Math.sin(py * .031)) * Math.sin(py * .057 - px * .012);
  // 蓝湖边是发黑的碎熔岩，苔少。
  const lagoon = Math.hypot(px - 330619, py - 379716) < 900;
  // 远处的露岩只剩轮廓，像一块块硬棱大石，不要。
  const rocky = (glass || index < 2) && hash(i, j, salt + 3) < (glass ? .88 : lagoon ? .8 : (west ? .55 : .13) * (1.5 - swell)) ? 1 : 0;
  let r = spacing * (.40 + .85 * hash(i, j, salt + 4) ** 2.4) * (.82 + .36 * swell);
  let tall = r * (.34 + .48 * hash(i, j, salt + 5) ** 1.5) * (.55 + .9 * swell) * (rocky ? 1.6 : 1);
  if (rocky) r *= .78;
  if (index === 2) { tall *= .42; r = Math.min(r, spacing * .85); }
  // 中圈格子大、细节少，高出一截的团像硬棱大石，压平。
  if (index === 1) { r = Math.min(r, spacing * .9); tall = Math.min(tall, spacing * .30); }
  // 黑曜岩舌的前缘堆成一道高坎。
  if (glass) tall *= 1.15 + 1.5 * Math.max(0, Math.min(1, (flow - .66) / .24));
  const q = ground.roads.nearest(px, py, 24, near);
  if (q) {
    const gap = Math.min(q.d - q.s.half, junctionClearance(ground.roads, q.s, px, py) || Infinity) - r;
    if (gap < 1.2) return null;
    // 路边修路时推平过，矮一些。
    tall *= Math.min(1, .45 + gap / 16);
  }
  if (inParking(px, py) || raced(px, py, r) || clear(px, py, r) || inRift(px, py, r) || inLagoon(px, py, r * .6) || nearLagoon(px, py)) return null;
  for (const [hx, hy, w, d] of houses(px, py, 40)) if (Math.hypot(hx - px, hy - py) < (w + d) * .6 + r + 3) return null;
  return { px, py, r, tall, rocky, west, glass, salt, variants };
}

// 高出地面一截的露岩团挡车 [东, 北, 半径, 高]。只看最里圈，和画质无关。
export function lavaSolids(ground, clear, x, y, radius) {
  const out = [], { spacing } = rings[0], reach = radius + 2.2;
  if (mossyLavaAt(x, y) < .1 && obsidian(x, y) > 1.3) return out;
  for (let j = Math.floor((y - reach) / spacing); j <= Math.floor((y + reach) / spacing); j++)
    for (let i = Math.floor((x - reach) / spacing); i <= Math.floor((x + reach) / spacing); i++) {
      const lump = lumpAt(ground, clear, 0, i, j);
      if (lump && lump.rocky && lump.tall > solidTall && Math.hypot(lump.px - x, lump.py - y) < radius + lump.r)
        out.push([lump.px, lump.py, lump.r * .9, lump.tall]);
    }
  return out;
}

export function lavaField(root, ground, climate, jobs, clear) {
  const mossMap = lazyMap('moss'), rockMap = lazyMap('lava-rock');
  const shapes = rings.map((r) => Array.from({ length: r.variants }, (_, i) => dome(r.detail, i * 2.3 + r.detail)));
  const layers = rings.map((ring, index) => {
    const uniforms = {
      ...climate.u, cameraRange, ditherPhase, mossMap, rockMap,
      eye: { value: new T.Vector2() }, band: { value: new T.Vector3(ring.from, ring.to, 6) }, shell: { value: 0 },
    };
    const material = new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader });
    const capacity = Math.ceil(ring.capacity / ring.variants);
    const meshes = shapes[index].map((shape) => {
      const g = shape.clone();
      g.setAttribute('lavaTrait', new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage));
      const m = new T.InstancedMesh(g, material, capacity);
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      root.add(m);
      return m;
    });
    // 绒片和团块共用实例缓冲。
    const fur = index ? [] : [.035, .075].flatMap((offset) => {
      const material = new T.ShaderMaterial({ uniforms: { ...uniforms, shell: { value: offset } }, vertexShader, fragmentShader });
      return meshes.map((base) => {
        const m = new T.InstancedMesh(base.geometry, material, capacity);
        m.instanceMatrix = base.instanceMatrix;
        m.count = 0;
        m.visible = false;
        m.frustumCulled = false;
        root.add(m);
        return [m, base];
      });
    });
    return { ring, index, uniforms, meshes, fur, capacity, list: [], cells: new Map(), version: -1, baseX: 0, baseY: 0, key: '', serial: 0 };
  });

  const normal = new T.Vector3(), up = new T.Vector3(0, 1, 0);
  // 返回 [矩阵, 性状, 变体, 半径, 东, 北]，空格子返回 null。矩阵的水平平移在换批时填。
  function place(layer, i, j, x, y, height) {
    const lump = lumpAt(ground, clear, layer.index, i, j);
    if (!lump) return null;
    const { px, py, r, tall, rocky, west, glass, salt, variants } = lump;
    const bed = height(px, py, x, y, normal);
    if (normal.y < .86) return null;
    const matrix = new T.Matrix4().compose(
      new T.Vector3(0, bed - tall * .10, 0),
      new T.Quaternion().setFromUnitVectors(up, normal).multiply(new T.Quaternion().setFromAxisAngle(up, hash(i, j, salt + 6) * 6.28)),
      new T.Vector3(r * (.85 + .4 * hash(i, j, salt + 7)), tall, r * (.75 + .35 * hash(i, j, salt + 8))));
    const tone = hash(i >> 2, j >> 2, salt + 9) * .6 + hash(i, j, salt + 10) * .4;
    return [matrix, [rocky ? (glass ? .9 : .42) + (glass ? .4 : .34) * hash(i, j, salt + 11) : (west ? .46 : 0), tone, hash(i, j, salt + 12), glass ? .6 : west ? 1 : Math.hypot(px - 397015, py - 419068) < 900 ? .85 : 0],
      Math.floor(hash(i, j, salt + 13) * variants), r, px, py];
  }

  function* gather(layer, x, y, reach, id, height) {
    const { spacing, from } = layer.ring, n = Math.ceil(reach / spacing) + 1;
    const ci = Math.floor(x / spacing), cj = Math.floor(y / spacing), slack = layer.ring.step;
    const next = [], baseX = Math.round(x / 512) * 512, baseY = Math.round(y / 512) * 512;
    // 算过的格子留着，开车时只补新露出的一圈。
    if (layer.version !== ground.geo.version || layer.cells.size > 16000) { layer.cells.clear(); layer.version = ground.geo.version; }
    let slice = performance.now();
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        const d = Math.hypot(i, j) * spacing;
        if (d > reach + slack || d < from - slack) continue;
        const key = (ci + i) * 262144 + cj + j;
        let item = layer.cells.get(key);
        if (item === undefined) {
          layer.cells.set(key, item = place(layer, ci + i, cj + j, x, y, height));
          if (performance.now() - slice > 1.6) {
            yield;
            if (id !== layer.serial) return;
            slice = performance.now();
          }
        }
        if (item) next.push(item);
      }
    }
    for (const item of next) {
      const e = item[0].elements;
      e[12] = item[4] - baseX;
      e[14] = baseY - item[5];
    }
    layer.list = next;
    layer.baseX = baseX;
    layer.baseY = baseY;
    layer.busy = false;
  }

  const sphere = new T.Sphere();
  let shown = false, tier = 1;
  return {
    update(x, y, ox, oy, quality, on, height) {
      tier = quality;
      // 离熔岩区远的地方整层不算。
      shown = on && [[0, 0], [300, 0], [-300, 0], [0, 300], [0, -300]].some(([a, b]) => mossyLavaAt(x + a, y + b) > .15 || obsidian(x + a, y + b) < 1.1);
      if (!shown) {
        for (const layer of layers) { for (const m of layer.meshes) m.visible = false; for (const [m] of layer.fur) m.visible = false; layer.key = ''; layer.list = []; layer.busy = false; layer.serial++; }
        return;
      }
      mossMap.load();
      rockMap.load();
      const scale = reachScale[tier];
      for (const layer of layers) {
        const { ring } = layer, from = ring.from < 0 ? ring.from : ring.from * scale, to = ring.to * scale;
        layer.uniforms.band.value.set(from, to, ring.from < 0 ? 6 : Math.max(5, ring.spacing * 2.2));
        const key = [Math.round(x / ring.step), Math.round(y / ring.step), tier, ground.geo.version].join();
        // 上一批没算完不重开（开着车步步重开永远算不完，近处会整圈消失）；传送远了才丢掉。
        if (key !== layer.key && (!layer.busy || Math.hypot(x - layer.askX, y - layer.askY) > 200)) {
          layer.key = key;
          layer.busy = true;
          layer.askX = x;
          layer.askY = y;
          jobs.add(gather(layer, x, y, to, ++layer.serial, height), layer.index < 2 ? 1 : 0, 'lava' + layer.index, layer);
        }
        for (const [m] of layer.fur) m.position.set(layer.baseX - ox, 0, oy - layer.baseY);
        for (const m of layer.meshes) m.position.set(layer.baseX - ox, 0, oy - layer.baseY);
        layer.uniforms.eye.value.set(x - layer.baseX, layer.baseY - y);
      }
    },
    cull(frustum) {
      if (!shown) return;
      for (const layer of layers) {
        const { meshes, capacity } = layer, dx = meshes[0].position.x, dz = meshes[0].position.z;
        const eye = layer.uniforms.eye.value, band = layer.uniforms.band.value;
        const inner = Math.max(0, band.x - band.z), outer = band.y + band.z;
        for (const m of meshes) m.count = 0;
        for (const [matrix, trait, variant, r] of layer.list) {
          const e = matrix.elements;
          const d = Math.hypot(e[12] - eye.x, e[14] - eye.y);
          if (d > outer || d < inner) continue;
          sphere.center.set(e[12] + dx, e[13], e[14] + dz);
          sphere.radius = r * 1.6;
          const m = meshes[variant], k = m.count;
          if (k >= capacity || !frustum.intersectsSphere(sphere)) continue;
          m.count++;
          matrix.toArray(m.instanceMatrix.array, k * 16);
          m.geometry.attributes.lavaTrait.array.set(trait, k * 4);
        }
        for (const m of meshes) {
          m.visible = m.count > 0;
          m.instanceMatrix.needsUpdate = m.geometry.attributes.lavaTrait.needsUpdate = true;
        }
        for (const [m, base] of layer.fur) { m.count = base.count; m.visible = base.visible && tier > 0; }
      }
    },
  };
}
