import { apronEdge } from './airport-apron.js';
import { atDetail } from '../quality.js';
import { junctionClearance } from './road-junction.js';
import { profiledRoad } from './road-section.js';
import { reliefSegments, useReliefGrid } from './local-relief.js';
import { portBlend, inHarbour } from './harbours.js';
import { cellStep, gridHeight } from './terrain-grid.js';
import { inParking } from './reynis-parking.js';
import { inFallsAutumn, inFallsDesert, inFallsDry, inFallsMeadow, skogaField } from './falls-ground.js';
import { cutHay, meadowPatch, toneUniforms, townPlanting, turfToneGLSL } from './meadow-ground.js';
import { birchScrub, habitatCorners } from './woodland.js';
import { hash } from './meadow-plants.js';
import { bladeGeometry, cardFragment, cardGeometry, cardSpan, cardVertex, drawMeadow, meadowAtlas, meadowStep, plant, rootRadius } from './meadow-cards.js';
import { rockGround, solidRocks, solidStones, pebbleShadows, stoneFragment, stoneShape } from './rocks.js';
import { cameraRange } from './camera-fade.js';
import { lagoon } from './ice.js';
import { lavaField } from './lava.js';
import { hummocks } from './meadow-hummocks.js';
import { mossyLavaAt } from './volcanic-ground.js';
import * as T from 'three';
import { tideFlat } from './stokksnes.js';
import { project, westLava } from './projection.js';
import { onPath } from './streets.js';
import { builtUp } from './settlement-data.js';
import sites from '../../docs/data/landmarks.json';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';

// 地形环包含对角线和逐层合拢的边，局部网格的边缘必须投到同一个三角面。
function patchHeight(ground,x,y,centerX,centerY,half,edge,blend) {
  const h=ground.height(x,y);
  if (blend===1 && edge>=4) return h;
  const weight=blend*T.MathUtils.smoothstep(edge,0,4);
  const step=cellStep(x,y,centerX,centerY,half);
  const x0=Math.floor(x/step)*step,y0=Math.floor(y/step)*step;
  const u=(x-x0)/step,v=(y-y0)/step,upper=u+v>1;
  const east=gridHeight(ground,x0+step,y0,centerX,centerY,step,half);
  const north=gridHeight(ground,x0,y0+step,centerX,centerY,step,half);
  const corner=gridHeight(ground,upper?x0+step:x0,upper?y0+step:y0,centerX,centerY,step,half);
  const grid=upper ? (u+v-1)*corner+(1-v)*east+(1-u)*north : (1-u-v)*corner+u*east+v*north;
  return grid+(h-grid)*weight;
}

// 草根落在屏幕显示的地形三角形上。物理采样比远处的网格更密，在坡面上两者可能相差一整株草。
export function plantingHeight(ground, x, y, centerX, centerY, ringHalf, normal) {
  const port=ground.geo.port, patch=port || (ringHalf===12 ? null : ground.geo.relief.active);
  const enabled=port || useReliefGrid(patch);
  const span=enabled ? (port ? port.n*port.step : (patch.size-1)*(patch.step ?? 10)) : 0;
  const edge=enabled ? Math.min(x-patch.x,y-patch.y,patch.x+span-x,patch.y+span-y) : 0;
  const onPatch=edge>0;
  // 最内圈不与上一级混合。预留一米，保证三角形的三个角都在圈内。
  const close=!onPatch && Math.max(Math.abs(x-centerX),Math.abs(y-centerY)) <= ringHalf-Math.min(5,ringHalf*.25)-1;
  const step=close ? 1 : onPatch ? port ? port.step : span/reliefSegments(patch.size, patch.name) : cellStep(x,y,centerX,centerY,ringHalf);
  const originX=onPatch?patch.x:0, originY=onPatch?patch.y:0;
  const x0=originX+Math.floor((x-originX)/step)*step, y0=originY+Math.floor((y-originY)/step)*step;
  const u=(x-x0)/step, v=(y-y0)/step;
  let east,north,corner;
  const upper=u+v>1;
  const px=upper ? x0+step : x0, py=upper ? y0+step : y0;
  if (close) {
    east=ground.height(x0+1,y0);
    north=ground.height(x0,y0+1);
    corner=ground.height(px,py);
  } else if (onPatch) {
    const blend=port?portBlend(port,centerX,centerY):1;
    const cell=patch.step??10;
    if (blend===1 && edge>=4*cell+step) {
      east=ground.height(x0+step,y0);
      north=ground.height(x0,y0+step);
      corner=ground.height(px,py);
    } else {
      const at=(a,b)=>patchHeight(ground,a,b,centerX,centerY,ringHalf,
        Math.min(a-originX,b-originY,originX+span-a,originY+span-b)/cell,blend);
      east=at(x0+step,y0);
      north=at(x0,y0+step);
      corner=at(px,py);
    }
  } else {
    east=gridHeight(ground,x0+step,y0,centerX,centerY,step,ringHalf);
    north=gridHeight(ground,x0,y0+step,centerX,centerY,step,ringHalf);
    corner=gridHeight(ground,px,py,centerX,centerY,step,ringHalf);
  }
  const dx=upper ? corner-north : east-corner, dy=upper ? corner-east : north-corner;
  if (normal) normal.set(-dx,step,dy).normalize();
  return corner+(u-Number(upper))*dx+(v-Number(upper))*dy;
}
const reynisShore = project(63.4028, -19.0435);
const churchSquare = project(64.1417, -21.9266);
const clearings = sites.filter(s=>s.kind==='relic' || s.kind==='hotspring').map(s=>[
  ...project(s.lat,s.lon),s.kind==='relic' ? 4.2 : Math.max(2,s.size.width_m*.5)*1.65
]);
// 清地半径很小，按 256 米分桶，避免给每颗石头扫描全岛几十处遗迹。
const clearingBins = new Map();
for (const entry of clearings) {
  const [x,y,r] = entry, pad=r+16;
  for(let i=Math.floor((x-pad)/256);i<=Math.floor((x+pad)/256);i++)
    for(let j=Math.floor((y-pad)/256);j<=Math.floor((y+pad)/256);j++){
      const k=i*8192+j;
      if (!clearingBins.has(k)) clearingBins.set(k,[]);
      clearingBins.get(k).push(entry);
    }
}
// 遗迹、温泉、停机坪、教堂广场和斯科加瀑布前的河滩不长草也不放石头。
function cleared(x, y, r = 0) {
  // 羽毛峡谷两岸的岩体和苔顶由实景断面接管。
  if (Math.abs(x - 540765) < 220 + r && Math.abs(y - 363433) < 307 + r) return true;
  // 彩虹步道上不长草。
  if (onPath(x, y)) return true;
  if (apronEdge(x, y) < r) return true;
  // 阿库雷里大教堂下的阶梯、石路和街口。按旋转后的地标中心量距。
  const ax = x - 541792.54, ay = y - 576100.29;
  if (Math.abs(ax) < 78 + r && Math.abs(ay) < 129 + r) {
    const z = .45676 * ax + .88960 * ay;
    if (z > -3 - r && z < 125 + r && Math.abs(.88960 * ax - .45676 * ay) < 12 + r) return true;
  }
  if ((x - churchSquare[0])**2+(y - churchSquare[1])**2 < (64 + r)**2) return true;
  const dx = x - 474557.9, dy = y - 336455.6, downstream = -.551 * dx - .834 * dy;
  if (downstream > 0 && downstream < 286 &&
      Math.abs(.834 * dx - .551 * dy - downstream * .31 - 8 * Math.sin(downstream * .019)) < 38 + r && !skogaField(x, y, true)) return true;
  // 间歇泉的硅华台地。
  if ((x - 437072)**2 + (y - 424038)**2 < (38 + r)**2 || (x - 437133)**2 + (y - 424148)**2 < (52 + r)**2) return true;
  const bin = r <= 16 ? clearingBins.get(Math.floor(x/256)*8192+Math.floor(y/256)) : clearings;
  return !!bin && bin.some(([a,b,c]) => (x-a)**2 + (y-b)**2 < (c+r)**2);
}
// 鲁冰花从南岸的公路和村镇往外撒播，按成片的色块长，单株不散落。
const lupinCenters = [[63.42,-19.0,26],[63.46,-18.6,30],[63.53,-19.5,16],[63.99,-16.9,26],[64.1,-21.85,24],[64.02,-21.2,20],[66.04,-17.35,22],[65.68,-18.05,18],[65.26,-14.4,20],[65.1,-14.8,22],[64.25,-15.2,14]]
  .map(([lat,lon,km]) => [...project(lat,lon), km*1000]);
export function lupinField(x, y) {
  let region = 0;
  for (const [a,b,r] of lupinCenters) {
    if (Math.abs(x-a) < r && Math.abs(y-b) < r) region = Math.max(region, 1 - Math.hypot(x-a, y-b)/r);
  }
  if (region <= 0) return 0;
  const wave = .5 + .27*Math.sin(x*.0123 + 2.1*Math.sin(y*.0087)) + .23*Math.sin(y*.0171 - x*.0064 + 1.3);
  return T.MathUtils.smoothstep(wave + .30*(meadowPatch(x,y)-.5) + .16*Math.min(1,region*2), .73, .83);
}
export function nearGround(scene, ground, climate, jobs) {
  rockGround(ground, cleared);
  const root = new T.Group();
  scene.add(root);
  const map = { value: meadowAtlas() };
  const patches = [false, true].map((dense) => coverPatch(root, ground, climate, jobs, dense, map));
  const stones = solidStones(root, climate);
  const lavaRocks = lavaField(root, ground, climate, jobs, cleared);
  const dunes = hummocks(root, ground, climate, jobs, map);
  // 草、石和土丘使用实例坐标，分区移动也不改变节点的局部变换。
  root.traverse(node => { node.matrixAutoUpdate = false; });
  const projection = new T.Matrix4(), frustum = new T.Frustum();
  return {
    solidRocks,
    rock: (x, y) => solidRocks(x, y, .9).length > 0,
    cull(camera) {
      if (!root.visible) return;
      camera.updateWorldMatrix(true, false);
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection);
      for (const patch of patches) if (patch.root.visible) patch.cull(frustum);
      stones.cull(frustum);
      lavaRocks.cull(frustum);
      dunes.cull(frustum);
    },
    update(x, y, ox, oy, tier, on, cover = true, snap = false) {
      root.visible = on;
      // 「草和野花」只关装饰。实心岩块和它的碰撞在任何档位都一起保留。
      for (const patch of patches) patch.update(x, y, ox, oy, tier, on && cover, snap);
      const height = (px, py, cx, cy, normal) => plantingHeight(ground, px, py, cx, cy, tier === 0 ? 12 : 32, normal);
      lavaRocks.update(x, y, ox, oy, tier, on, height);
      dunes.update(x, y, ox, oy, tier, on && cover);
      if (on) stones.update(x, y, ox, oy, tier, ground, jobs, height);
    },
  };
}
// 连续两次剔除之间不一定真的绘制，合并尚未上传的范围。
function uploadSpan(attribute, first, last) {
  let start = first * attribute.itemSize, end = (last+1) * attribute.itemSize;
  const range = attribute.updateRanges[0];
  if (range) {
    start = Math.min(start, range.start);
    end = Math.max(end, range.start + range.count);
    range.start = start;
    range.count = end-start;
  } else attribute.addUpdateRange(start, end-start);
  attribute.needsUpdate = true;
}

function copy4(to, dst, from, src) {
  to[dst] = from[src];
  to[dst+1] = from[src+1];
  to[dst+2] = from[src+2];
  to[dst+3] = from[src+3];
}

// 一格碎石：一组贴地的小石子，棱角石和圆石各半，尺寸由实例给。
function pebbles() {
  const parts = { position: [], normal: [], center: [], round: [] }, v = new T.Vector3(), q = new T.Quaternion();
  for (let i = 0; i < 12; i++) {
    const round = i % 2, g = stoneShape(round, i < 3 ? 1 : 0, 11 + i), p = g.attributes.position, n = g.attributes.normal;
    const size = .035 + .15*hash(i,4,9)**3.2 + (i === 0 ? .09 : 0), cx = (hash(i,2,33)-.5)*2.5, cz = (hash(i,8,35)-.5)*2.5;
    q.setFromEuler(new T.Euler(hash(i,1,1)*.7, hash(i,1,2)*6.28, hash(i,1,3)*.7));
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p,k).multiply(at.set(1.15,.72,.92)).applyQuaternion(q).multiplyScalar(size);
      parts.position.push(cx + v.x, v.y + size*.22, cz + v.z);
      v.fromBufferAttribute(n,k).applyQuaternion(q);
      parts.normal.push(v.x, v.y, v.z);
      parts.center.push(cx, cz, size);
      parts.round.push(round);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(parts.position, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(parts.normal, 3));
  g.setAttribute('stoneCenter', new T.Float32BufferAttribute(parts.center, 3));
  g.setAttribute('stoneRound', new T.Float32BufferAttribute(parts.round, 1));
  g.boundingSphere = new T.Sphere(new T.Vector3(), 2.2);
  return g;
}
const at = new T.Vector3();
const stoneVertex = `attribute vec4 cover,groundLift;uniform vec2 eye,offset;uniform float reach;
attribute vec3 stoneCenter;attribute float stoneRound,entering;
varying vec3 pos,norm,body,bodyN;varying vec4 trait;varying float above;
void main(){
 mat3 m=mat3(instanceMatrix);vec3 ctr=instanceMatrix[3].xyz;float size=length(m[0]);
 float fade=(1.-smoothstep(reach*.72,reach,length(ctr.xz-eye)))*(1.-entering);
 if(fade<.02){gl_Position=vec4(2.,2.,2.,1.);return;}
  vec2 uv=stoneCenter.xy/${(2.5*.72).toFixed(3)}+.5;
 vec3 seat=ctr+m*vec3(stoneCenter.x,0.,stoneCenter.y);
 seat.y+=mix(mix(groundLift.x,groundLift.y,uv.x),mix(groundLift.z,groundLift.w,uv.x),uv.y);
 float keep=step(fract(stoneCenter.z*917.+cover.z*13.),cover.w);
 float s=fade*keep*cover.x;
 vec3 local=position-vec3(stoneCenter.x,0.,stoneCenter.y);
 vec3 p=seat+m*local*s/max(.01,size);above=p.y-seat.y;above/=max(.02,stoneCenter.z*s);
 trait=vec4(mix(stoneRound*.5,1.,cover.y>=1.?1.:0.),cover.y>=1.?cover.y-1.:cover.y,fract(cover.z+stoneCenter.z*37.),0.);
 body=local*cover.x*2.2;bodyN=normal;
 norm=m*(normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
 p.xz+=offset;pos=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;

function isTall(species) {
  return species === plant.panicle || species === plant.sedge || species === plant.lupin ||
    species === plant.shrub || species === plant.lyme;
}

export function coverPatch(scene, ground, climate, jobs, dense, map) {
  const side = dense ? 35 : 39,
    step = meadowStep(dense),
    slots = side * side,
    root = new T.Group();
  const u = {
    ...climate.u, ...climate.soil,
    cameraRange,
    meadowMap: map,
    eye: { value: new T.Vector2() },
    offset: { value: new T.Vector2() },
    worldOrigin: { value: new T.Vector2() },
    windPhase: { value: new T.Vector2() },
    innerBand: { value: new T.Vector2() },
    reach: { value: 125 },
    tallReach: { value: 125 },
    grassLevel: { value: 2 },
    spring: { value: 0 },
  };
  const cards = new T.ShaderMaterial({
    uniforms: u, side: T.DoubleSide,
    vertexShader: cardVertex(dense, toneUniforms + turfToneGLSL, shadowGLSL + localSunlightGLSL),
    fragmentShader: airGLSL + cardFragment,
  });
  const kinds = [[cardGeometry(dense), cards]];
  if (dense) {
    const uniforms = { ...u, reach: { value: 28 } };
    kinds.push([pebbles(), new T.ShaderMaterial({ uniforms, vertexShader: stoneVertex, fragmentShader: stoneFragment })]);
  }
  // 散布记录留在 CPU，每帧只把看得见的写进实例缓冲。
  const words = Math.ceil(slots / 32);
  let cachedLevel = -1;
  const pools = kinds.map(([g, material]) => {
    const entering = new T.InstancedBufferAttribute(new Float32Array(slots), 1).setUsage(T.DynamicDrawUsage);
    g.setAttribute('entering', entering);
    for (const name of ['cover', 'bed', 'groundLift'])
      g.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(slots*4), 4).setUsage(T.DynamicDrawUsage));
    const mesh = new T.InstancedMesh(g, material, slots);
    const targets = { matrix: mesh.instanceMatrix, cover: g.attributes.cover, bed: g.attributes.bed, lift: g.attributes.groundLift };
    if (material === cards) {
      // 地形先写深度剔除埋进坡里的草根和丘后的草，近草再挡住中景。
      mesh.renderOrder = dense ? 10 : 11;
      targets.verge = new T.InstancedBufferAttribute(new Float32Array(slots), 1).setUsage(T.DynamicDrawUsage);
      g.setAttribute('verge', targets.verge);
      targets.edgeLift = new T.InstancedBufferAttribute(new Float32Array(slots*4), 4).setUsage(T.DynamicDrawUsage);
      g.setAttribute('edgeLift', targets.edgeLift);
    }
    if (g.attributes.stoneCenter) pebbleShadows(mesh);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    root.add(mesh);
    return {
      mesh, entering, occupied: new Uint32Array(words), candidates: new Uint32Array(words), inside: new Uint32Array(words),
      radius: g.boundingSphere.center.length() + g.boundingSphere.radius,
      cover: new Float32Array(slots*4), bed: new Float32Array(slots*4), lift: new Float32Array(slots*4),
      targets, parts: Object.values(targets), edgeLift: material === cards ? new Float32Array(slots*4) : null,
      visible: new Uint16Array(slots), dirty: new Uint8Array(slots),
    };
  });
  // 草叶与近草共享已剔除的格子，只画由近到远排在最前面的几圈。
  let blades;
  if (dense) {
    const g = bladeGeometry();
    for (const [key, attr] of Object.entries(kinds[0][0].attributes))
      if (attr.isInstancedBufferAttribute) g.setAttribute(key, attr);
    blades = new T.InstancedMesh(g, new T.ShaderMaterial({
      uniforms: u, side: T.DoubleSide,
      vertexShader: cardVertex(true, toneUniforms + turfToneGLSL, shadowGLSL + localSunlightGLSL, true),
      fragmentShader: airGLSL + cardFragment,
    }), 1);
    blades.instanceMatrix = pools[0].mesh.instanceMatrix;
    blades.frustumCulled = false;
    blades.visible = false;
    blades.renderOrder = 9.5;
    scene.add(blades);
  }
  scene.add(root);
  // 每个世界格最多归一个池。剔除只读中心与半径，保留的实例再展开旋转和缩放。
  const center = new Float32Array(slots*4), basis = new Float32Array(slots*5);
  const tall = new Uint8Array(slots), verge = new Float32Array(slots);
  const bins = new Int16Array(side), next = new Int16Array(slots);
  const roadside = {};
  const habitatWeights = new Float32Array(5), slope = new T.Vector3();
  const dummy = new T.Object3D(),
    hit = {};
  const keys = new Int32Array(slots).fill(-1), stamp = new Int32Array(slots).fill(-1);
  const arrived = new Float32Array(slots).fill(-1);
  const owner = new Int8Array(slots).fill(-1);
  function remove(k) {
    const kind = owner[k];
    if (kind < 0) return;
    pools[kind].occupied[k>>>5] &= ~(1<<(k&31));
    owner[k] = -1;
    cachedLevel = -1;
  }
  let cx,
    cy,
    immediate = false,
    level = -1,
    version = -1,
    sequence = 0,
    baseX = 0,
    baseY = 0;
  const cover = [0, 0, 0, 0], bedInfo = [0, 0, 0, 0];
  const replant = {};
  // 草格的中心和四角共用一些地形顶点。只复用当前生成片段内的实际高程，
  // 一旦让出主线程便失效，避免把换片或路床更新前的高度带到下一帧。
  const cacheX = new Float64Array(128), cacheY = new Float64Array(128);
  const cacheH = new Float64Array(128), revision = new Float64Array(128);
  let ticket = 0;
  const terrain = {
    geo: ground.geo,
    height(x, y) {
      const k = (Math.floor(x)*31 + Math.floor(y)*13) & 127;
      if (revision[k] === ticket && cacheX[k] === x && cacheY[k] === y) return cacheH[k];
      revision[k] = ticket;
      cacheX[k] = x;
      cacheY[k] = y;
      cacheH[k] = ground.height(x, y);
      return cacheH[k];
    },
  };
  function* populate(x, y, tier, id, fresh, stale = false) {
    if (id !== sequence) return;
    // 预留草根散布的半格和换格时的行驶距离。低档原先会把整簇带着高度切进近景。
    const r = dense ? [7, 9, 17][tier] : [6, 9, 19][tier];
    const ringHalf = (version & 1) ? 12 : 32;
    // 根系中心在格心附近，窗口也沿格子边界移动。
    const bx = cx, by = cy;
    // 先补新进入窗口的草和砂砾。地形换片时，旧格仍保留上一版，
    // 等新边缘就位再逐格重贴地。行驶中多数行只有一个新格，按实际工作量分段。
    const width = 2 * r + 1, radius2 = (r + 2.3) ** 2;
    ticket++;
    let changes = 0, scanned = 0, revisit = false;
    for (let row = 0; row < width; row++) {
      const j = row % 2 ? -(row+1)/2 : row/2;
      for (let i = -r; i <= r; i++) {
        if (i*i + j*j > radius2) continue;
        if (changes >= 12 || scanned >= 1800) {
          yield;
          if (id !== sequence) return;
          ticket++;
          changes = scanned = 0;
        }
        scanned++;
        const gx = bx + i,
          gy = by + j,
          k = (((gx % side) + side) % side) + side * (((gy % side) + side) % side),
          key = (gx + gy * 131072) | 0;
        const same = keys[k] === key;
        if (same) {
          if (stamp[k] === version) continue;
          if (!stale) { revisit = true; continue; }
        }
        changes++;
        keys[k] = key;
        stamp[k] = version;
        const prior = same ? owner[k] : -1;
        remove(k);
        const px = (gx + .42 + .16*hash(gx, gy, 1)) * step,
          py = (gy + .42 + .16*hash(gx, gy, 2)) * step,
          skoga = skogaField(px, py, true),
          type = skoga || inFallsMeadow(px, py) || inFallsDry(px, py, () => ground.height(px, py)) ? 6 : ground.geo.type(px, py);
        if (type < 3 || type === 9 || cleared(px, py) || inParking(px, py) || inFallsDesert(px, py)) continue;
        if (ground.geo.localPlace?.clearGrass?.(px,py,step)) continue;
        if (ground.geo.port && inHarbour(px, py)) continue;
        const plot = (type === 6 || type === 8) && ground.geo.townLand ? townPlanting(ground.geo.townLand, px, py, type === 6) : 0;
        if (plot < 0 || type === 8 && (!dense || !plot)) continue;
        // 水线以下、西角的潮滩上不撒碎石。
        if (type === 4 && ground.geo.base(px, py) < .45 || tideFlat(px, py) && ground.geo.base(px, py) < 9) continue;
        const value = hash(gx, gy, 23), pick = hash(gx, gy, 67);
        // 每格在自己的米格地形上扎根，避免沿用刚进视距时的粗网格。港口网格按车位混合。
        const local = !terrain.geo.port;
        const centerX = local ? px : x, centerY = local ? py : y;
        const bed = plantingHeight(terrain, px, py, centerX, centerY, ringHalf, slope);
        const flat = T.MathUtils.smoothstep(slope.y, .66, .86);
        let wet = 0, woods = 0;
        if (type >= 5 && type !== 8) {
          habitatCorners(px, py, habitatWeights);
          wet = habitatWeights[4]*flat;
          woods = (1 - habitatWeights[0] - habitatWeights[4])*flat;
        }
        const west = westLava(px, py);
        const native = Math.max(wet, woods) > pick;
        const lava = (type === 3 || type === 5 || type === 6) && mossyLavaAt(px, py) > .5;
        const moss = !native && (type === 5 || (west && (type === 3 || type === 6)));
        const beach = Math.hypot(px - lagoon[0], py - lagoon[1]) < 3500 && bed < 20;
        // 镇上是修剪过的草地：不长鲁冰花和高草。
        const yard = plot === 1;
        const lawn = yard || builtUp(px, py);
        // 雷尼斯黑沙滩和柱状崖脚下是光砂砾，不长鲁冰花。
        const reynis = (px - reynisShore[0]) ** 2 + (py - reynisShore[1]) ** 2 < 520 ** 2;
        if (reynis && bed < 7) continue;
        const lupin = !skoga && !lawn && bed > 2.5 && bed < 260 && !beach && !reynis && !(moss && west) ? lupinField(px, py) : 0;
        const patch = meadowPatch(px, py);
        const exposed = T.MathUtils.clamp(.67*T.MathUtils.smoothstep(1 - slope.y, .016, .16) + .86*T.MathUtils.smoothstep(bed, 160, 650) - .09, 0, 1);
        const worked = type === 7 && !native;
        // 种类：草地按地块在三种草形间换，迎风坡让给石楠，湿地是莎草，林下是矮桦和灰柳。
        let kind = -1, size = 1;
        cover[0] = cover[1] = cover[2] = cover[3] = 0;
        if (lupin > pick && !worked && !native && !lava && type !== 5 && (type !== 4 || lupin > .5 && pick < .12*lupin)) {
          kind = 0;
          cover[0] = plant.lupin; cover[1] = type === 4 ? -1 : plant.grass;
          cover[2] = type === 4 ? .55 : .43 - .23*patch;
          size = .86 + .28*value;
        } else if (moss || lava) {
          // 蓝湖一带的水面高于地面网格，草丛会浮在水上，不撒。
          if (Math.hypot(px - 330619, py - 379716) <= 900) continue;
          // 岩顶的苔由熔岩网格负责，低处潮湿的缝隙和苔原铺矮垫。
          if (lava && dense && value < .16) kind = 1;
          else if (dense && bed > 1 && (lava || patch*flat > .25 && value < .28+.72*patch)) {
            kind = 0;
            size = .78+.44*pick;
            cover[0] = plant.moss;
            cover[1] = lava ? plant.grass : plant.heath;
            cover[2] = .16;
          } else if (!lava && value < .30) {
            kind = 0; size = .8;
            cover[0] = -1; cover[1] = plant.heath; cover[2] = .60;
          }
        } else if (type === 3 && birchScrub(px, py)*flat > .15 + .85*value) {
          kind = 0; cover[0] = plant.shrub; cover[1] = pick < .5 ? plant.heath : plant.tussock; cover[2] = .48;
          size = .9 + .5*pick;
        } else if (type === 3) {
          // 裸石荒原只在凹处留几丛。
          if (dense && value > .24) { kind = 1; }
          else if (patch*flat > .52 && bed < 700) {
            // 砾原低处的石楠和丛生禾草只在能存细土的地方成片。近、远层采同一组斑块。
            const pocket = meadowPatch(500000+(px-500000)*3.86, 400000+(py-400000)*3.86);
            const vigour = T.MathUtils.smoothstep(.74*patch+.26*pocket, .52, .84);
            kind = 0; cover[0] = -1; cover[1] = pick < .5 ? plant.heath : plant.tussock;
            // 高海拔的裸石坡留不住细土。只在相对平缓的避风处保留成片矮草。
            const alpine = T.MathUtils.smoothstep(bed, 315, 660) * T.MathUtils.smoothstep(1 - slope.y, .024, .165);
            cover[2] = (.08 + .316*vigour)*(1 - .86*alpine);
            size = (.55 + .26*vigour)*(1 - .54*alpine);
          }
        } else if (type === 4) {
          const dune = bed > 2.2 && bed < 16 && patch > .60 && !beach;
          if (dune && value < .7) { kind = 0; cover[0] = -1; cover[1] = plant.lyme; cover[2] = .34*(patch-.5)*2; size = 1; }
          else if (dense && value > .62 - .4*patch) kind = 1;
        } else if (!beach) {
          kind = 0;
          cover[0] = patch > .60 ? plant.panicle : patch < .34 ? plant.tussock : plant.grass;
          cover[1] = value < .5 ? plant.grass : plant.tussock;
          cover[2] = .34;
          if (wet > pick) { cover[0] = plant.sedge; cover[1] = plant.tussock; cover[2] = .42; }
          else if (woods > pick) { cover[0] = plant.shrub; cover[1] = value < .55 ? plant.grass : plant.heath; cover[2] = .24 + .50*(1-patch); }
          else if (exposed > .22 && !worked) { cover[1] = value < .82 ? plant.heath : plant.shrub; cover[2] = Math.min(.82, .16 + .78*exposed); }
          if (worked) { cover[0] = value < .3 ? plant.panicle : plant.grass; cover[1] = plant.grass; cover[3] = .02 + .98*cutHay(px, py, ground.geo.localPlace); }
          size = (.86 + .30*value)*(1 - .34*exposed);
          // 瀑布前的草地按牧草的亮黄绿。
          if (inFallsMeadow(px, py)) cover[3] = .85;
        } else if (dense) kind = 1;
        // 米湖南岸贴水的草簇会从水里冒出成片碎点。
        if (Math.abs(px - 590974) + Math.abs(py - 565134) < 1400 && (ground.geo.type(px + 24, py) < 2 || ground.geo.type(px - 24, py) < 2 || ground.geo.type(px, py + 24) < 2 || ground.geo.type(px, py - 24) < 2)) continue;
        if (Math.hypot(px - 600700, py - 573300) < 700 && (kind === 0 || value < .9)) continue;
        if (kind < 0 || !flat && kind === 0) continue;
        if (skoga) {
          const lush = Math.max(0, Math.min(1, (patch - .21) * 1.77));
          if (value > .43 + .53 * lush) continue;
          kind = 0;
          cover[0] = plant.grass; cover[1] = pick > .63 ? plant.panicle : plant.tussock;
          cover[2] = .14 + .22 * lush; cover[3] = .12;
          size = .41 + .36 * lush + .15 * value;
        }
        // 米湖假火山口的北风坡以低矮苔草和石南为主。越接近低湿草甸，草丛越高。
        if (kind === 0 && Math.abs(px - 590974) + Math.abs(py - 565134) < 980) {
          const summit = T.MathUtils.smoothstep(bed, 278, 285)
            * (1 - T.MathUtils.smoothstep(Math.hypot(px - 590974, py - 565134), 355, 670));
          size *= 1 - summit * (.49 + .25 * (1 - patch));
          if (pick < summit * .77) {
            cover[0] = plant.tussock; cover[1] = plant.heath; cover[2] = .22;
          }
        }
        if (lawn) {
          if (kind === 0) { cover[0] = plant.grass; cover[1] = yard ? -2 : -1; cover[2] = 0; size = yard ? .39 : .34; }
          else size *= .5;
        }
        // 熔岩缝里的草偏褐，不是牧场的绿。
        const lean = type === 3 ? Math.max(.85, exposed) : inFallsAutumn(px, py) ? Math.max(.8, exposed) : exposed;
        const q = ground.roads.nearest(px, py, 14, hit);
        let gap = q ? q.d - q.s.half : Infinity;
        if (yard && q?.s.edge.street) gap -= q.s.edge.village ? .83 : 1.48;
        if (q) {
          if (gap > 0 && gap < (kind === 0 ? 10 : 8) && profiledRoad(q.s)) {
            const side = Math.sign((py-q.y)*q.s.dx - (px-q.x)*q.s.dy);
            ground.roadSection(q.s, q.t, side, roadside);
            gap -= roadside.shoulder + (kind === 0 ? 0 : roadside.ditchWidth * .48);
          }
          if (gap > 0) gap = Math.min(gap, junctionClearance(ground.roads, q.s, px, py));
        }
        if (gap < (kind === 0 ? .18 : kind === 1 ? 1.5 : 3.4)) continue;
        // 沿海百米地类格可能仍是牧场，地表已渐变为沙砾。给滩草留出海岸线。
        if (kind === 0 && type === 6 && bed < 13 && !ground.geo.port) {
          const coast = ground.geo.coastDistance(px,py);
          const shore = T.MathUtils.smoothstep(coast,15,53);
          size *= .17 + .83*shore;
        }
        if (kind === 0 && cover[0] === plant.moss && gap < 3.2) {
          cover[1] = lava ? plant.grass : plant.tussock;
          cover[2] = .64 * (1 - T.MathUtils.smoothstep(gap, .8, 3.2));
        }
        if (kind === 0 && cover[0] === plant.lupin) {
          // 砾肩上花穗稀疏，过了沟沿才会成片。用路肩外的实距，左、右坡各自衔接。
          const margin = .36 + .64 * T.MathUtils.smoothstep(gap, .7, 4.6);
          cover[2] = 1 - (1 - cover[2]) * margin;
        }
        const pool = pools[kind], dst = k;
        // 远处留住高草、花序和灌木的轮廓。矮草和石楠在两像素以下由草床接替。
        if (!dense) tall[k] = isTall(cover[0]) || isTall(cover[1]);
        // 只处理落进可见圈内的迟到格。普通边缘用逐根距离淡入，
        // 地形重采样保留旧格进度，首次加载和传送也不在眼前长一遍。
        if (prior !== kind) arrived[k] = !fresh && !immediate && u.seconds ? -2 : -1;
        owner[k] = kind;
        pool.occupied[k>>>5] |= 1<<(k&31);
        dummy.position.set(px - baseX, bed, baseY - py);
        dummy.rotation.set(0, gap < 10 && kind === 0 ? Math.atan2(q.s.dy, q.s.dx) : kind === 0 ? Math.floor(value*4)*Math.PI/2 + pick*.3 : value * 6.28, 0);
        dummy.scale.set(1, 1, 1);
        if (kind === 0) {
          dummy.scale.y = size;
          // 局部 z 轴垂直路缘，正负号标记道路哪侧。根部可贴近砾肩，梢宽由逐根净距限制。
          verge[k] = 20;
          if (gap < 10) {
            const sign = (py-q.y)*q.s.dx > (px-q.x)*q.s.dy ? -1 : 1;
            verge[k] = gap*sign;
            dummy.scale.z = Math.min(1, (gap + .25)/(cardSpan(dense)*.5));
          }
        } else if (kind === 1) {
          cover[0] = (type === 4 ? .45 + .55*pick : .55 + .95*pick) * (lawn ? .45 : 1);
          cover[1] = (type === 4 ? 1 : 0) + (west ? .45 : .08);
          cover[2] = value;
          cover[3] = type === 4 ? .25 + .6*patch : .42 + .58*patch;
        }
        dummy.updateMatrix();
        bedInfo[0] = slope.x; bedInfo[1] = slope.z; bedInfo[2] = lean; bedInfo[3] = woods > wet ? woods : -wet;
        const span = kind === 0 ? rootRadius(dense) : 2.5*.36, mat = dummy.matrix.elements;
        let rise = 0;
        for (let c = 0; c < 4; c++) {
          const ax = c%2 ? span : -span, az = c >= 2 ? span : -span;
          const lift = plantingHeight(terrain, px + mat[0]*ax + mat[8]*az, py - mat[2]*ax - mat[10]*az, centerX, centerY, ringHalf) - bed;
          pool.lift[dst*4 + c] = lift;
          rise = Math.max(rise, Math.abs(lift));
        }
        if (pool.edgeLift) {
          const b = dst*4, h = pool.lift, edges = pool.edgeLift;
          // 两条对角线的中点都贴近格心时可视为平坡。只在坡折处补采四边中点。
          if (Math.max(Math.abs(h[b]+h[b+3]), Math.abs(h[b+1]+h[b+2])) > .05) {
            for (let c = 0; c < 4; c++) {
              const ax = c < 2 ? (c ? span : -span) : 0, az = c < 2 ? 0 : (c === 3 ? span : -span);
              const lift = plantingHeight(terrain, px + mat[0]*ax + mat[8]*az, py - mat[2]*ax - mat[10]*az, centerX, centerY, ringHalf) - bed;
              edges[b+c] = lift;
              rise = Math.max(rise, Math.abs(lift));
            }
          } else {
            edges[b] = (h[b]+h[b+2])*.5; edges[b+1] = (h[b+1]+h[b+3])*.5;
            edges[b+2] = (h[b]+h[b+1])*.5; edges[b+3] = (h[b+2]+h[b+3])*.5;
          }
        }
        for (let c = 0; c < 4; c++) { pool.cover[dst*4 + c] = cover[c]; pool.bed[dst*4 + c] = bedInfo[c]; }
        const q4 = k*4, q5 = k*5;
        center[q4] = mat[12]; center[q4+1] = mat[13]; center[q4+2] = mat[14];
        center[q4+3] = pool.radius*Math.max(1, dummy.scale.x) + 2.2*rise;
        basis[q5] = mat[0]; basis[q5+1] = mat[2]; basis[q5+2] = mat[5];
        basis[q5+3] = mat[8]; basis[q5+4] = mat[10];
        pool.dirty[k] = 1;
        cachedLevel = -1;
      }
    }
    // 共享队列还负责路床和地物。重贴地的低优先级任务不抢下一帧的新草和碎石。
    if (revisit) jobs.add(populate(x, y, tier, id, fresh, true), -.125, 'groundCover', replant);
  }
  const lastEye = new T.Vector2(), lastOffset = new T.Vector2(), lastPlanes = new T.Frustum();
  let maxHeight = 0;
  // 距离环和视锥边界各留一个格宽。车位和各裁面的位移都小于格宽时，
  // 只有边界带内的草格可能改变可见性。用上次车位处的平面偏移加法线变化在全窗内的上界。
  function reuseMasks(planes, eye, offset, range) {
    if (cachedLevel !== u.grassLevel.value || !offset.equals(lastOffset) ||
        lastEye.distanceToSquared(eye) >= step*step) return false;
    const x = lastEye.x + offset.x, z = lastEye.y + offset.y;
    for (let i=0; i<6; i++) {
      const a = planes[i], b = lastPlanes.planes[i];
      const dx=a.normal.x-b.normal.x, dy=a.normal.y-b.normal.y, dz=a.normal.z-b.normal.z;
      if (Math.abs(dx*x + dz*z + a.constant-b.constant) + Math.abs(dy)*maxHeight +
          (Math.abs(dx)+Math.abs(dz))*range >= step-.001) return false;
    }
    return true;
  }
  return {
    root,
    cull(frustum) {
      // 低档视距短，远草格的对角根系离中心近 6 米。提前提交外圈，给距离渐隐留出一帧高速位移。
      const eye=u.eye.value, offset=u.offset.value;
      // 先把视锥平移到草格原点，内层只做球面到平面的距离比较。
      const [right,left,bottom,top,far,near] = frustum.planes;
      const r=right.normal, l=left.normal, b=bottom.normal, t=top.normal, f=far.normal, n=near.normal;
      const dr=right.constant+r.x*offset.x+r.z*offset.y, dl=left.constant+l.x*offset.x+l.z*offset.y;
      const db=bottom.constant+b.x*offset.x+b.z*offset.y, dt=top.constant+t.x*offset.x+t.z*offset.y;
      const df=far.constant+f.x*offset.x+f.z*offset.y, dn=near.constant+n.x*offset.x+n.z*offset.y;
      const margin=dense ? 4 : 10;
      const reach=u.reach.value+margin, high=u.tallReach.value+margin;
      const inner=Math.max(0,u.innerBand.value.x-cardSpan(dense)*.72);
      const late2=(high-2)**2, now=u.seconds?.value ?? 0;
      const reuse=reuseMasks(frustum.planes,eye,offset,high+step);
      // 切档途中视距逐帧变化，直接做精确判断，不再构建下一帧就要作废的掩码。
      const build=!reuse && Number.isInteger(u.grassLevel.value);
      if (build) {
        cachedLevel=u.grassLevel.value;
        lastEye.copy(eye); lastOffset.copy(offset); lastPlanes.copy(frustum);
        maxHeight=0;
      }
      const pad=build ? step : 0;
      const innerMin=Math.max(0,inner-pad)**2, innerMax=inner ? (inner+pad)**2 : 0;
      const reachMax=(reach+pad)**2, reachMin=(reach-pad)**2;
      const highMax=(high+pad)**2, highMin=(high-pad)**2;
      for (const pool of pools) {
        const {mesh, entering, targets, visible, dirty, occupied, candidates, inside}=pool;
        const oldCount=mesh.count;
        let first=slots, last=-1, count=0, fadeFirst=slots, fadeLast=-1;
        // 以车所在格为中心分圈。同一圈保持固定顺序，车在格内移动无需重传实例。
        bins.fill(-1);
        for (let word=0; word<words; word++) {
          let broad=0, fixed=0;
          for (let bits=reuse ? candidates[word] : occupied[word]; bits; bits&=bits-1) {
            const bit=bits&-bits, slot=word*32+31-Math.clz32(bit), p=slot*4;
            if (!reuse || !(inside[word]&bit)) {
              const x=center[p], z=center[p+2], y=center[p+1], radius=-center[p+3];
              const d2=(x-eye.x)**2+(z-eye.y)**2;
              // 生成任务可能落后数米，以本帧车位判定是否迟到。
              if (arrived[slot]===-2) arrived[slot]=d2<late2?now:-1;
              if (d2<innerMin || d2>=(tall[slot]?highMax:reachMax)) continue;
              const gap=Math.min(r.x*x+r.y*y+r.z*z+dr, l.x*x+l.y*y+l.z*z+dl,
                b.x*x+b.y*y+b.z*z+db, t.x*x+t.y*y+t.z*z+dt,
                n.x*x+n.y*y+n.z*z+dn, f.x*x+f.y*y+f.z*z+df);
              if (build) {
                maxHeight=Math.max(maxHeight,Math.abs(y));
                if (gap<radius-pad) continue;
                broad |= bit;
                if (gap>=radius+pad && d2>=innerMax && d2<(tall[slot]?highMin:reachMin)) fixed |= bit;
                if (d2<inner*inner || d2>=(tall[slot]?high*high:reach*reach)) continue;
              }
              if (gap<radius) continue;
            }
            const dx = center[p] - ((cx+.5)*step-baseX), dz = center[p+2] - (baseY-(cy+.5)*step);
            const ring = Math.min(side-1, Math.floor(Math.sqrt(dx*dx+dz*dz)/step));
            next[slot]=bins[ring];
            bins[ring]=slot;
          }
          if (build) {
            candidates[word]=broad;
            inside[word]=fixed;
          }
        }
        for (let ring=0; ring<side; ring++) {
          for (let slot=bins[ring]; slot>=0; slot=next[slot]) {
            const p=slot*4;
            const dst=count++;
            if (dirty[slot] || dst>=oldCount || visible[dst]!==slot) {
              visible[dst]=slot;
              const src=p, to=dst*4, q=slot*5;
              const m=targets.matrix.array, a=to*4;
              // 草格只绕竖轴旋转，另外八个分量保留实例初始的单位矩阵值。
              m[a]=basis[q]; m[a+2]=basis[q+1];
              m[a+5]=basis[q+2]; m[a+8]=basis[q+3]; m[a+10]=basis[q+4];
              m[a+12]=center[p]; m[a+13]=center[p+1]; m[a+14]=center[p+2];
              copy4(targets.cover.array,to,pool.cover,src);
              copy4(targets.bed.array,to,pool.bed,src);
              copy4(targets.lift.array,to,pool.lift,src);
              if (pool.edgeLift) {
                copy4(targets.edgeLift.array,to,pool.edgeLift,src);
                targets.verge.array[dst]=verge[slot];
              }
              first=Math.min(first,dst);
              last=dst;
              dirty[slot]=0;
            }
            // 生成队列偶尔会被高优先级的地形解码占满。恢复后的首帧仍从小尺寸开始。
            let hidden=0;
            if (arrived[slot]>=0) {
              hidden=1-T.MathUtils.smoothstep(now-arrived[slot],0,.16);
              if (!hidden) arrived[slot]=-1;
            }
            if (entering.array[dst]!==hidden) {
              entering.array[dst]=hidden;
              fadeFirst=Math.min(fadeFirst,dst);
              fadeLast=dst;
            }
          }
          if (blades && pool===pools[0] && ring===5) {
            blades.count=count;
            blades.visible=count>0 && u.grassLevel.value>1 && !u.winter.value;
          }
        }
        mesh.count=count;
        if (last>=0) for (const part of pool.parts) uploadSpan(part, first, last);
        if (fadeLast>=0) uploadSpan(entering, fadeFirst, fadeLast);
        mesh.visible=count>0;
      }
    },
    update(x, y, ox, oy, tier, on, snap = false) {
      // 静态拍摄冻结了环境时钟，传送时也可能接着画上一个机位尚未淡入的草格。
      if (snap && !immediate) arrived.fill(-1);
      immediate=snap;
      if (!on) {
        if(root.visible){sequence++;cx=undefined;level=-1;}
        if (blades) blades.visible=false;
        root.visible=false;
        return;
      }
      root.visible=true;
      const x1 = Math.floor(x / step),
        y1 = Math.floor(y / step);
      const jumped = cx === undefined || Math.abs(x1 - cx) >= side || Math.abs(y1 - cy) >= side;
      // 升档时提前补齐大圈，降档等视距收完再缩小窗口。切换地形精度只重新贴坡。
      const amount = Math.fround(climate.u.sceneryLevel?.value ?? tier), windowTier = Math.ceil(amount);
      const revision = (ground.geo.version ?? 0)*2 + Number(tier === 0);
      u.grassLevel.value = amount;
      drawMeadow(kinds[0][0], amount, u.winter.value);
      const fresh = jumped;
      if (fresh) {
        cachedLevel = -1;
        baseX = ox;
        baseY = oy;
        keys.fill(-1);
        stamp.fill(-1);
        owner.fill(-1);
        for (const pool of pools) {
          pool.mesh.count = 0;
          pool.occupied.fill(0);
        }
      } else if (Math.abs(x - baseX) > 2048 || Math.abs(y - baseY) > 2048) {
        // 平移现有实例到新的浮动原点，避免行驶中整片石块或草丛消失。
        for (let i = 0; i < slots; i++) {
          center[i*4] += baseX - ox;
          center[i*4+2] += oy - baseY;
        }
        for (const pool of pools) pool.dirty.fill(1);
        cachedLevel = -1;
        baseX = ox;
        baseY = oy;
      }
      u.windPhase.value.set((.092*baseX-.047*baseY)%(Math.PI*2),(-.21*baseX-.16*baseY)%(Math.PI*2));
      if(dense)u.innerBand.value.set(.15,.5);
      else u.innerBand.value.set(atDetail(amount,5,7,20),atDetail(amount,10,14,37));
      u.spring.value = +(climate.season?.() === 'spring');
      u.eye.value.set(x - baseX, baseY - y);
      u.offset.value.set(baseX - ox, oy - baseY);
      u.worldOrigin.value.set(ox, oy);
      u.reach.value = dense ? atDetail(amount,12,17,40) : atDetail(amount,36,64,158);
      if (dense) kinds[1][1].uniforms.reach.value = atDetail(amount,12,17,28);
      u.tallReach.value = dense ? u.reach.value : atDetail(amount,40,76,200);
      if (!jumped && windowTier < level) {
        const limit = (u.tallReach.value + step * 2.5) ** 2;
        for (let i = 0; i < slots; i++) {
          if (owner[i] < 0) continue;
          const dx = center[i*4] - u.eye.value.x, dz = center[i*4+2] - u.eye.value.y;
          if (dx*dx + dz*dz <= limit) continue;
          remove(i);
          keys[i] = -1;
        }
      }
      if (jumped || version !== revision || level !== windowTier) {
        cx = undefined;
        level = windowTier;
        version = revision;
      }
      if (x1 !== cx || y1 !== cy) {
        cx = x1;
        cy = y1;
        jobs.add(populate(x, y, windowTier, ++sequence, fresh), 0, 'groundCover', populate);
      }
    },
  };
}
