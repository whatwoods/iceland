import { junctionClearance } from './road-junction.js';
import { profiledRoad } from './road-section.js';
import { reliefSegments } from './local-relief.js';
import { cellStep, gridHeight } from './terrain-grid.js';
import { inParking } from './reynis-parking.js';
import { inFallsAutumn, inFallsDesert, inFallsDry, inFallsMeadow } from './falls-ground.js';
import { cutHay, meadowPatch, toneUniforms, turfToneGLSL } from './meadow-ground.js';
import { birchScrub, habitatCorners } from './woodland.js';
import { hash } from './meadow-plants.js';
import { cardFragment, cardGeometry, cardSpan, cardVertex, meadowAtlas, plant } from './meadow-cards.js';
import { rockGround, solidRocks, solidStones, stoneFragment, stoneShape } from './rocks.js';
import { cameraRange, ditherPhase, cameraDiscard } from './camera-fade.js';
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

// 草根落在屏幕显示的地形三角形上。物理采样比远处的网格更密，在坡面上两者可能相差一整株草。
function plantingHeight(ground, x, y, centerX, centerY, ringHalf, normal) {
  let originX = 0, originY = 0;
  let step = cellStep(x,y,centerX,centerY,ringHalf);
  let patchGrid = false;
  const patch = ringHalf===12 ? null : ground.geo.relief.active;
  if (patch) {
    const span = (patch.size-1)*(patch.step ?? 10);
    const u = x-patch.x, v = y-patch.y;
    if (Math.min(u,v,span-u,span-v) > 0) {
      patchGrid = true;
      originX = patch.x;
      originY = patch.y;
      step = span/reliefSegments(patch.size);
    }
  }
  const x0=originX+Math.floor((x-originX)/step)*step, y0=originY+Math.floor((y-originY)/step)*step;
  const u=(x-x0)/step, v=(y-y0)/step;
  const east=patchGrid ? ground.height(x0+step,y0) : gridHeight(ground,x0+step,y0,centerX,centerY,step,ringHalf);
  const north=patchGrid ? ground.height(x0,y0+step) : gridHeight(ground,x0,y0+step,centerX,centerY,step,ringHalf);
  const upper=u+v>1;
  const px=upper ? x0+step : x0, py=upper ? y0+step : y0;
  const corner=patchGrid ? ground.height(px,py) : gridHeight(ground,px,py,centerX,centerY,step,ringHalf);
  const dx=upper ? corner-north : east-corner, dy=upper ? corner-east : north-corner;
  if (normal) normal.set(-dx,step,dy).normalize();
  return corner+(u-Number(upper))*dx+(v-Number(upper))*dy;
}
const airportApron = project(63.9955, -22.6236);
const reynisShore = project(63.4028, -19.0435);
const churchSquare = project(64.1417, -21.9266);
const clearings = sites.filter(s=>s.kind==='relic' || s.kind==='hotspring').map(s=>[
  ...project(s.lat,s.lon),s.kind==='relic' ? 4.2 : Math.max(2,s.size.width_m*.5)*1.65
]);
// 遗迹、温泉、停机坪、教堂广场和斯科加瀑布前的河滩不长草也不放石头。
function cleared(x, y, r = 0) {
  // 彩虹步道上不长草。
  if (onPath(x, y)) return true;
  if (Math.abs(x - airportApron[0]) < 177 + r && Math.abs(y - airportApron[1]) < 141 + r) return true;
  if (Math.hypot(x - churchSquare[0], y - churchSquare[1]) < 64 + r) return true;
  const dx = x - 474557.9, dy = y - 336455.6, downstream = -.551 * dx - .834 * dy;
  if (downstream > 0 && downstream < 286 &&
      Math.abs(.834 * dx - .551 * dy - downstream * .31 - 8 * Math.sin(downstream * .019)) < 38 + r) return true;
  // 间歇泉的硅华台地。
  if ((x - 437072)**2 + (y - 424038)**2 < (38 + r)**2 || (x - 437133)**2 + (y - 424148)**2 < (52 + r)**2) return true;
  return clearings.some(([a,b,c]) => (x-a)**2 + (y-b)**2 < (c+r)**2);
}
// 鲁冰花从南岸的公路和村镇往外撒播，按成片的色块长，单株不散落。
const lupinCenters = [[63.42,-19.0,26],[63.46,-18.6,30],[63.53,-19.5,16],[63.99,-16.9,26],[64.1,-21.85,24],[64.02,-21.2,20],[66.04,-17.35,22],[65.68,-18.05,18],[65.26,-14.4,20],[65.1,-14.8,22],[64.25,-15.2,14]]
  .map(([lat,lon,km]) => [...project(lat,lon), km*1000]);
export function lupinField(x, y) {
  let region = 0;
  for (const [a,b,r] of lupinCenters) region = Math.max(region, 1 - Math.hypot(x-a, y-b)/r);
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
  const dunes = hummocks(root, ground, climate);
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
    },
    update(x, y, ox, oy, tier, on) {
      root.visible = on;
      for (const patch of patches) patch.update(x, y, ox, oy, tier, on);
      const height = (px, py, cx, cy, normal) => plantingHeight(ground, px, py, cx, cy, tier === 0 ? 12 : 32, normal);
      lavaRocks.update(x, y, ox, oy, tier, on, height);
      dunes(x, y, ox, oy, tier, on);
      if (on) stones.update(x, y, ox, oy, tier, ground, jobs, height);
    },
  };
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
attribute vec3 stoneCenter;attribute float stoneRound;
varying vec3 pos,norm,body,bodyN;varying vec4 trait;varying float above;
void main(){
 mat3 m=mat3(instanceMatrix);vec3 ctr=instanceMatrix[3].xyz;float size=length(m[0]);
 float fade=1.-smoothstep(reach*.72,reach,length(ctr.xz-eye));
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

function coverPatch(scene, ground, climate, jobs, dense, map) {
  const side = dense ? 25 : 45,
    step = dense ? 2.5 : 7,
    slots = side * side,
    root = new T.Group();
  const u = {
    ...climate.u,
    cameraRange, ditherPhase,
    meadowMap: map,
    eye: { value: new T.Vector2() },
    offset: { value: new T.Vector2() },
    worldOrigin: { value: new T.Vector2() },
    windPhase: { value: new T.Vector2() },
    innerBand: { value: new T.Vector2() },
    reach: { value: 125 },
    thick: { value: 1 },
  };
  const cards = new T.ShaderMaterial({
    uniforms: u, side: T.DoubleSide,
    vertexShader: cardVertex(dense, toneUniforms + turfToneGLSL, shadowGLSL + localSunlightGLSL),
    fragmentShader: airGLSL + cardFragment.replace('#include <cameraFade>', cameraDiscard),
  });
  const kinds = [[cardGeometry(dense), cards]];
  if (dense) {
    kinds.push([pebbles(), new T.ShaderMaterial({ uniforms: u, vertexShader: stoneVertex, fragmentShader: stoneFragment })]);
  }
  const parts = ['matrix', 'cover', 'bed', 'lift'];
  // 散布记录留在 CPU，每帧只把看得见的写进实例缓冲。
  const pools = kinds.map(([g, material]) => {
    for (const name of ['cover', 'bed', 'groundLift'])
      g.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(slots*4), 4).setUsage(T.DynamicDrawUsage));
    const mesh = new T.InstancedMesh(g, material, slots);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    root.add(mesh);
    return {
      mesh, count: 0, dirty: false, radius: g.boundingSphere.center.length() + g.boundingSphere.radius,
      matrix: new Float32Array(slots*16), cover: new Float32Array(slots*4), bed: new Float32Array(slots*4), lift: new Float32Array(slots*4),
      targets: { matrix: mesh.instanceMatrix, cover: g.attributes.cover, bed: g.attributes.bed, lift: g.attributes.groundLift },
      visible: new Uint16Array(slots),
    };
  });
  scene.add(root);
  const radii = new Float32Array(slots), sphere = new T.Sphere();
  const roadside = {};
  const habitatWeights = new Float32Array(5), slope = new T.Vector3();
  const dummy = new T.Object3D(),
    hit = {};
  const keys = new Int32Array(slots).fill(-1);
  const owner = new Int8Array(slots).fill(-1),
    index = new Uint16Array(slots);
  const members = kinds.map(() => new Uint16Array(slots));
  function remove(k) {
    const kind = owner[k];
    if (kind < 0) return;
    const pool = pools[kind],
      last = --pool.count,
      to = index[k];
    if (last !== to) {
      for (const name of parts) {
        const n = name === 'matrix' ? 16 : 4;
        pool[name].copyWithin(to*n, last*n, last*n + n);
      }
      members[kind][to] = members[kind][last];
      index[members[kind][to]] = to;
    }
    pool.dirty = true;
    owner[k] = -1;
  }
  let cx,
    cy,
    level = -1,
    version = -1,
    sequence = 0,
    baseX = 0,
    baseY = 0;
  const cover = [0, 0, 0, 0], bedInfo = [0, 0, 0, 0];
  function* populate(x, y, tier, id) {
    const r = dense ? [5, 7, 12][tier] : [7, 14, 22][tier];
    const ringHalf = tier === 0 ? 12 : 32;
    const bx = Math.round(x / step),
      by = Math.round(y / step);
    for (let row = 0; row <= r * 2; row++) {
      const j = row % 2 ? -(row+1)/2 : row/2;
      if (id !== sequence) return;
      for (let i = -r; i <= r; i++) {
        const gx = bx + i,
          gy = by + j,
          k = (((gx % side) + side) % side) + side * (((gy % side) + side) % side),
          key = (gx + gy * 131072) | 0;
        if (keys[k] === key) continue;
        keys[k] = key;
        remove(k);
        const px = (gx + .42 + .16*hash(gx, gy, 1)) * step,
          py = (gy + .42 + .16*hash(gx, gy, 2)) * step,
          type = inFallsMeadow(px, py) || inFallsDry(px, py, () => ground.height(px, py)) ? 6 : ground.geo.type(px, py);
        if (type < 3 || type === 8 || type === 9 || cleared(px, py) || inParking(px, py) || inFallsDesert(px, py)) continue;
        // 水线以下、西角的潮滩上不撒碎石。
        if (type === 4 && ground.geo.base(px, py) < .45 || tideFlat(px, py) && ground.geo.base(px, py) < 9) continue;
        const value = hash(gx, gy, 23), pick = hash(gx, gy, 67);
        const bed = plantingHeight(ground, px, py, x, y, ringHalf, slope);
        const flat = T.MathUtils.smoothstep(slope.y, .66, .86);
        let wet = 0, woods = 0;
        if (type >= 5) {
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
        const lawn = builtUp(px, py);
        // 雷尼斯黑沙滩和柱状崖脚下是光砂砾，不长鲁冰花。
        const reynis = (px - reynisShore[0]) ** 2 + (py - reynisShore[1]) ** 2 < 520 ** 2;
        if (reynis && bed < 7) continue;
        const lupin = !lawn && bed > 2.5 && bed < 260 && !beach && !reynis && !(moss && west) ? lupinField(px, py) : 0;
        const patch = meadowPatch(px, py);
        const exposed = T.MathUtils.clamp(.67*T.MathUtils.smoothstep(1 - slope.y, .016, .16) + .86*T.MathUtils.smoothstep(bed, 160, 650) - .09, 0, 1);
        const worked = type === 7 && !native;
        // 种类：草地按地块在三种草形间换，迎风坡让给石楠，湿地是莎草，林下是矮桦和灰柳。
        let kind = -1, size = 1;
        cover[0] = cover[1] = cover[2] = cover[3] = 0;
        if (lupin > pick && !worked && type !== 5 && (type !== 4 || lupin > .5)) {
          kind = 0;
          cover[0] = plant.lupin; cover[1] = type === 4 ? plant.lyme : plant.grass;
          cover[2] = type === 4 ? .55 : .58 - .28*patch;
          size = .92 + .30*value;
          if (type === 4) cover[1] = -1;
        } else if (moss || lava) {
          // 蓝湖一带的水面高于地面网格，草丛会浮在水上，不撒。
          // 苔藓熔岩里不撒草：稀稀几张草卡像交叉的棍子。
          if (!lava && value < .30 && Math.hypot(px - 330619, py - 379716) > 900) { kind = 0; size = .8; }
          cover[0] = -1; cover[1] = plant.tussock; cover[2] = .60;
          if (!lava) cover[1] = plant.heath;
        } else if (type === 3 && birchScrub(px, py)*flat > .15 + .85*value) {
          kind = 0; cover[0] = plant.shrub; cover[1] = pick < .5 ? plant.heath : plant.tussock; cover[2] = .48;
          size = .9 + .5*pick;
        } else if (type === 3) {
          // 裸石荒原只在凹处留几丛。
          if (dense && value > .24) { kind = 1; }
          else if (patch*flat > .52 && bed < 700) { kind = 0; cover[0] = -1; cover[1] = pick < .5 ? plant.heath : plant.tussock; cover[2] = .22; size = .72; }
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
          else if (woods > pick) { cover[0] = plant.shrub; cover[1] = value < .55 ? plant.grass : plant.heath; cover[2] = .60; }
          else if (exposed > .22 && !worked) { cover[1] = value < .82 ? plant.heath : plant.shrub; cover[2] = Math.min(.82, .16 + .78*exposed); }
          if (worked) { cover[0] = value < .3 ? plant.panicle : plant.grass; cover[1] = plant.grass; cover[3] = .02 + .98*cutHay(px, py); }
          size = (.86 + .30*value)*(1 - .34*exposed);
          // 瀑布前的草地按牧草的亮黄绿。
          if (inFallsMeadow(px, py)) cover[3] = .85;
        } else if (dense) kind = 1;
        // 米湖南岸贴水的草簇会从水里冒出成片碎点。
        if (Math.abs(px - 590974) + Math.abs(py - 565134) < 1400 && (ground.geo.type(px + 24, py) < 2 || ground.geo.type(px - 24, py) < 2 || ground.geo.type(px, py + 24) < 2 || ground.geo.type(px, py - 24) < 2)) continue;
        if (Math.hypot(px - 600700, py - 573300) < 700 && (kind === 0 || value < .9)) continue;
        if (kind < 0 || !flat && kind === 0) continue;
        if (lawn) {
          if (kind === 0) { cover[0] = plant.grass; cover[1] = -1; cover[2] = 0; size = .34; }
          else size *= .5;
        }
        // 熔岩缝里的草偏褐，不是牧场的绿。
        const lean = type === 3 ? Math.max(.85, exposed) : inFallsAutumn(px, py) ? Math.max(.8, exposed) : exposed;
        const q = ground.roads.nearest(px, py, 14, hit);
        let gap = q ? q.d - q.s.half : Infinity;
        if (q) {
          if (gap > 0 && gap < 8 && profiledRoad(q.s)) {
            const side = Math.sign((py-q.y)*q.s.dx - (px-q.x)*q.s.dy);
            ground.roadSection(q.s, q.t, side, roadside);
            gap -= roadside.shoulder + roadside.ditchWidth * .48;
          }
          if (gap > 0) gap = Math.min(gap, junctionClearance(ground.roads, q.s, px, py));
        }
        if (gap < (kind === 0 ? .75 : kind === 1 ? 1.5 : 3.4)) continue;
        const pool = pools[kind], dst = pool.count++;
        owner[k] = kind;
        index[k] = dst;
        members[kind][dst] = k;
        dummy.position.set(px - baseX, bed, baseY - py);
        dummy.rotation.set(0, gap < 6 && kind === 0 ? Math.atan2(q.s.dy, q.s.dx) : kind === 0 ? Math.floor(value*4)*Math.PI/2 + pick*.3 : value * 6.28, 0);
        dummy.scale.set(1, 1, 1);
        if (kind === 0) {
          dummy.scale.y = size;
          // 路肩边的草簇压扁成一条，不长到路面上。
          if (gap < 6) dummy.scale.z = Math.min(1, Math.max(.10, (gap - .30)/(cardSpan(dense)*.5 + .25)));
        } else if (kind === 1) {
          cover[0] = (type === 4 ? .45 + .55*pick : .55 + .95*pick) * (lawn ? .45 : 1);
          cover[1] = (type === 4 ? 1 : 0) + (west ? .45 : .08);
          cover[2] = value;
          cover[3] = type === 4 ? .25 + .6*patch : .42 + .58*patch;
        }
        dummy.updateMatrix();
        dummy.matrix.toArray(pool.matrix, dst*16);
        bedInfo[0] = slope.x; bedInfo[1] = slope.z; bedInfo[2] = lean; bedInfo[3] = woods > wet ? woods : -wet;
        const span = (kind === 0 ? cardSpan(dense) : 2.5)*.36, mat = dummy.matrix.elements;
        let rise = 0;
        for (let c = 0; c < 4; c++) {
          const ax = c%2 ? span : -span, az = c >= 2 ? span : -span;
          const lift = plantingHeight(ground, px + mat[0]*ax + mat[8]*az, py - mat[2]*ax - mat[10]*az, x, y, ringHalf) - bed;
          pool.lift[dst*4 + c] = lift;
          rise = Math.max(rise, Math.abs(lift));
        }
        for (let c = 0; c < 4; c++) { pool.cover[dst*4 + c] = cover[c]; pool.bed[dst*4 + c] = bedInfo[c]; }
        radii[k] = pool.radius*Math.max(1, dummy.scale.x) + 2.2*rise;
        pool.dirty = true;
      }
      yield;
    }
  }
  return {
    root,
    cull(frustum) {
      const eye=u.eye.value, offset=u.offset.value, reach2=(u.reach.value+3)**2;
      const inner2=Math.max(0,u.innerBand.value.x-cardSpan(dense)*.6)**2;
      for (const [kind, pool] of pools.entries()) {
        const mesh=pool.mesh, matrix=pool.matrix;
        let count=0, changed=false;
        for (let i=0; i<pool.count; i++) {
          const p=i*16, x=matrix[p+12], z=matrix[p+14];
          const distance2=(x-eye.x)**2+(z-eye.y)**2;
          if (distance2>=reach2 || distance2<inner2) continue;
          sphere.center.set(x+offset.x,matrix[p+13],z+offset.y);
          sphere.radius=radii[members[kind][i]];
          if (!frustum.intersectsSphere(sphere)) continue;
          if (pool.dirty || count>=mesh.count || pool.visible[count]!==i) {
            for (const name of parts) {
              const n=name==='matrix'?16:4, to=pool.targets[name].array, from=pool[name];
              for (let j=0;j<n;j++) to[count*n+j]=from[i*n+j];
            }
            pool.visible[count]=i;
            changed=true;
          }
          count++;
        }
        mesh.count=count;
        mesh.visible=count>0;
        if (changed) for (const name of parts) pool.targets[name].needsUpdate=true;
        pool.dirty=false;
      }
    },
    update(x, y, ox, oy, tier, on) {
      const show=on;
      if (!show) {
        if(root.visible){sequence++;cx=undefined;level=-1;}
        root.visible=false;
        return;
      }
      root.visible=true;
      const x1 = Math.round(x / step),
        y1 = Math.round(y / step);
      const jumped = cx === undefined || Math.abs(x1 - cx) >= side || Math.abs(y1 - cy) >= side;
      if (level !== tier) {
        const g = kinds[0][0], { tufts, perTuft } = g.userData;
        g.setDrawRange(0, Math.ceil(tufts*(tier === 2 ? 1 : tier === 1 ? .66 : .5))*perTuft);
      }
      if (jumped || level !== tier) {
        baseX = ox;
        baseY = oy;
        owner.fill(-1);
        for (const pool of pools) {
          pool.mesh.count = pool.count = 0;
          pool.dirty = true;
        }
      } else if (Math.abs(x - baseX) > 2048 || Math.abs(y - baseY) > 2048) {
        // 平移现有实例到新的浮动原点，避免行驶中整片石块或草丛消失。
        for (const pool of pools) {
          const matrix = pool.matrix;
          for (let i = 0; i < pool.count; i++) {
            matrix[i * 16 + 12] += baseX - ox;
            matrix[i * 16 + 14] += oy - baseY;
          }
          pool.dirty = true;
        }
        baseX = ox;
        baseY = oy;
      }
      if (jumped || version !== ground.geo.version || level !== tier) {
        keys.fill(-1);
        cx = undefined;
        level = tier;
        version = ground.geo.version;
      }
      u.windPhase.value.set((.092*baseX-.047*baseY)%(Math.PI*2),(-.21*baseX-.16*baseY)%(Math.PI*2));
      if(dense)u.innerBand.value.set(.15,.5);
      else if(tier===0)u.innerBand.value.set(5,10);
      else if(tier===2)u.innerBand.value.set(14,25);
      else u.innerBand.value.set(7,14);
      u.thick.value = [.1, .5, 1][tier];
      u.eye.value.set(x - baseX, baseY - y);
      u.offset.value.set(baseX - ox, oy - baseY);
      u.worldOrigin.value.set(ox, oy);
      u.reach.value = dense ? [12, 17, 28][tier] : tier === 2 ? 150 : tier===1 ? 92 : 46;
      if (x1 !== cx || y1 !== cy) {
        cx = x1;
        cy = y1;
        jobs.add(populate(x, y, tier, ++sequence), 0, 'groundCover', populate);
      }
    },
  };
}
