import { fenceMaterial, markerMaterial, tunnelLightMaterial, weatherSign } from './fixture-material.js';
import { TUNNEL_SPACING, tunnelSpan } from './road-tunnel.js';
import { warningBend } from './road-markings.js';
import { roadJoinNormal, junctionClearance, junctionEnd } from './road-junction.js';
import { vergeHeight } from './road-section.js';
import { roadOffset } from './road-grade.js';
import { roadArcs, arcFrame, arcHit, addArcRows, innerLimit } from './road-arc.js';
import { treeStands } from './tree-stands.js';
import { streetRangeAt, uploadInstances, windowReach } from './planting-window.js';
import { buildingMaterial, buildingShadow, fittingMaterial } from './building-material.js';
import { roofGeometry, roofMaterial } from './house-roof.js';
import { drawBuilding } from './building-form.js';
import { dressStreets, shopAtlas, streetSlots } from './streets.js';
import { decimate, parkedPlacements } from './parked-lod.js';
import { parkedCars, curbSpace, viewpointSpaces } from './settlement-parking.js';
import { siteBoxes } from './site-solids.js';
import { treePlacements, treeModels } from './birch.js';
import { cameraDiscard, fadeScenery } from './camera-fade.js';
import { fixtureFade } from './fixture-fade.js';
import { fixtureSolids } from './fixture-solids.js';
import { sunlitMaterial } from './sunlit-material.js';
import { farGeometry, loadCar } from '../fleet.js';
import { rivalMaterial } from '../game/rival-material.js';
import { SiteMesh } from './site-mesh.js';
import { WARNING, warningAtlas } from './road-signs.js';
import * as T from 'three';
import { houses as buildings, prepareSettlements } from './settlement-data.js';
import places from '../generated/places.js';
import landuse from '../generated/landuse.js';
import { decodePoints } from './line-codec.js';
import { towns } from './itineraries.js';
import { project } from './projection.js';
import { snapRoad } from './navigation.js';

const vik = project(63.419, -19.006);
const cell = (x, y) => Math.floor(x / 256) + Math.floor(y / 256) * 8192;
const fordGrid = new Map();
for (const p of places.fords) {
  const k = cell(...p);
  if (!fordGrid.has(k)) fordGrid.set(k, []);
  fordGrid.get(k).push(p);
}
export function* localFords(x, y, r) {
  for (let j = Math.floor((y - r) / 256); j <= Math.floor((y + r) / 256); j++)
    for (let i = Math.floor((x - r) / 256); i <= Math.floor((x + r) / 256); i++)
      for (const point of fordGrid.get(i + j * 8192) || []) yield point;
}
export function fordDistance(x, y) {
  let best = Infinity;
  for (let j = Math.floor((y - 18) / 256); j <= Math.floor((y + 18) / 256); j++)
    for (let i = Math.floor((x - 18) / 256); i <= Math.floor((x + 18) / 256); i++) {
      const points = fordGrid.get(i + j * 8192);
      if (points)
        for (let k = 0; k < points.length; k++) {
          const p = points[k];
          best = Math.min(best, Math.hypot(x - p[0], y - p[1]));
        }
    }
  return best;
}
export function buildingHit(x, y, near) {
  for (const [cx, cy, w, h, angle] of near) {
    const dx = x - cx, dy = y - cy;
    if (Math.abs(dx) > w + h || Math.abs(dy) > w + h) continue;
    const c = Math.cos(angle),
      s = Math.sin(angle),
      u = dx * c + dy * s,
      v = -dx * s + dy * c;
    const a = w * 0.46 + 0.7 - Math.abs(u),
      b = h * 0.46 + 0.7 - Math.abs(v);
    if (a > 0 && b > 0)
      return a < b ? [Math.sign(u) * c, Math.sign(u) * s] : [-Math.sign(v) * s, Math.sign(v) * c];
  }
}
export function nearBuildings(x, y) {
  return [...buildings(x, y, 190), ...siteBoxes(x, y, 190)];
}
function crossesLane(q, x, y, height, ground) {
  const u = ((x - q.x) * q.dx + (y - q.y) * q.dy) / (q.len * q.len);
  return u > 0 && u < 1 && Math.abs((x - q.x) * q.dy - (y - q.y) * q.dx) / q.len < q.half + .2 &&
    Math.abs(ground.roadHeight(q, u) - height) < 1.6;
}

// 分流口和窄桥头常有不同宽度的车道重叠。只检查最近中心线会漏掉较宽的一幅。
function blocksLane(ground, x, y, bottom, top) {
  // 最宽车道的半宽加余量为 12 m，仍在路网局部缓存的 14 m 范围内。
  for (const a of ground.roads.local(x, y)) {
    const { s } = a, dx = x-a.x, dy = y-a.y;
    const t = Math.max(0, Math.min(1, (dx*a.dx+dy*a.dy)/a.len2));
    const d2 = (dx-t*a.dx)**2+(dy-t*a.dy)**2;
    if (d2 > (s.half+1)**2) continue;
    const hit = arcHit(ground.roads, { s, t, d:Math.sqrt(d2) }, x, y);
    if (hit.d > hit.s.half+.22) continue;
    const h = ground.roadHeight(hit.s, hit.t);
    if (h+2.75 > bottom && h < top) return true;
  }
  return false;
}

// 桥面下方有另一条路时整根略去，留出下层车道和路肩。
function pierClear(ground, s, x, y, half, bottom, top) {
  for (const q of ground.roads.segments(x, y, half+10)) {
    if (q.edge === s.edge) continue;
    const t = Math.max(0, Math.min(1, ((x-q.x)*q.dx + (y-q.y)*q.dy) / (q.len*q.len)));
    if (Math.hypot(x-q.x-q.dx*t, y-q.y-q.dy*t) > half + q.half + .85) continue;
    const h = ground.roadHeight(q,t);
    if (h < top && h+2.75 > bottom) return false;
  }
  return true;
}

const railCenter = {}, roadside = {};
function vergeAt(ground, s, t, off, px, py) {
  ground.roadSection(s, t, Math.sign(off), roadside);
  // 城内无排水沟断面，路缘外是抬高的人行道，直接取原地形会把护栏埋到路面下。
  if (!roadside.shaped && !s.edge.attr[4] && Math.abs(off) > roadside.half + roadside.shoulder)
    return ground.contact(px, py, roadside.center).h;
  return vergeHeight(roadside, Math.abs(off), ground.natural(px, py));
}
// 渲染、碰撞、近墙声和路遇共用护栏的起终点。按护栏自己的位置取相邻车道，不随玩家移动改变。
export function railSpan(ground, s, t, side) {
  const edge = s.edge;
  if (edge.attr[5]) return null;
  const count = Math.ceil(s.len / 12), i = Math.min(count - 1, Math.floor(t * count));
  const mid = (i + .5) / count, arcs = roadArcs(ground.roads, s);
  const { x, y, nx, ny } = arcFrame(s, mid, arcs, railCenter);
  const off = (s.half + .85) * side;
  const height = ground.roadHeight(s, mid), bridge = edge.attr[4];
  const wall = s.retaining === side && roadOffset(edge, s.along + mid * s.len) > 1.1;
  if (!bridge && !wall && height - ground.geo.base(x + nx * side * (s.half + 4.5), y + ny * side * (s.half + 4.5)) <= 2.4) return null;
  // 跨线桥的分岔口只在有车道穿过护栏时让行，避免整个桥头都没有护栏。
  if (!(bridge && edge.lift) && junctionClearance(ground.roads, s, x + nx * off, y + ny * off) <= .18 + .5 * s.len / count) return null;
  const t0 = i / count, t1 = (i + 1) / count, left = [-s.dy / s.len, s.dx / s.len];
  const a = i === 0 ? roadJoinNormal(ground.roads, s, false, left) : left;
  const b = i + 1 === count ? roadJoinNormal(ground.roads, s, true, left) : left;
  const start = arcFrame(s, t0, arcs, {}, a), end = arcFrame(s, t1, arcs, {}, b);
  const ax = start.x + start.nx * off, ay = start.y + start.ny * off;
  const bx = end.x + end.nx * off, by = end.y + end.ny * off;
  let floor = -Infinity;
  for (const q of ground.roads.segments(x, y, 24)) {
    if (q.edge === edge) continue;
    if (!q.edge.attr[5] && (crossesLane(q, ax, ay, height, ground) ||
        crossesLane(q, x + nx * off, y + ny * off, height, ground) ||
        crossesLane(q, bx, by, height, ground))) return null;
    // 桥下的高车也要过得去，净空不足时略去这一段。
    if (bridge) {
      const u = Math.max(0, Math.min(1, ((x - q.x) * q.dx + (y - q.y) * q.dy) / (q.len * q.len)));
      if (Math.hypot(q.x + q.dx * u - x, q.y + q.dy * u - y) < q.half + 8) {
        const z = ground.roadHeight(q, u);
        if (height - z > 1.2) floor = Math.max(floor, z + 2.75);
      }
    }
  }
  if (floor >= height + .95) return null;
  const bottom = Math.max(floor, height + (bridge ? .5 : -.4));
  const span = { ax, ay, bx, by, t0, t1, bottom, top: height + .95, parts: [] };
  const rows = [t0, t1];
  addArcRows(rows, s, arcs);
  if ((arcs?.start?.tight || arcs?.end?.tight) && rows.some(t => innerLimit(arcs, s, t, side) < Math.abs(off))) return null;
  let px = ax, py = ay, pz = vergeAt(ground, s, t0, off, ax, ay);
  for (let j = 1; j < rows.length; j++) {
    const p = j + 1 === rows.length ? end : arcFrame(s, rows[j], arcs, {});
    const qx = p.x + p.nx * off, qy = p.y + p.ny * off;
    const qz = vergeAt(ground, s, rows[j], off, qx, qy);
    const low = Math.max(floor, Math.min(pz,qz) + (bridge ? .45 : wall ? -8 : 0));
    const high = Math.max(pz,qz) + .78;
    if (low >= high) return null;
    if (bridge && edge.lift) {
      const n = Math.max(1, Math.ceil(Math.hypot(qx - px, qy - py) / 1.4));
      for (let k = 0; k <= n; k++)
        if (blocksLane(ground, px + (qx - px) * k / n, py + (qy - py) * k / n, low, high)) return null;
    }
    span.parts.push({ ax: px, ay: py, az: pz, bx: qx, by: qy, bz: qz, t0: rows[j - 1], t1: rows[j],
      bottom: low, top: high, material: 'rail', radius: .08 });
    px = qx;
    py = qy;
    pz = qz;
  }
  return span;
}
export function rail(ground, s, t, side) {
  return !!railSpan(ground, s, t, side);
}

// 桥头可能为岔路让出一截。每段连续的护栏都从实际端头起排柱，弯道细分不改变柱距。
function* bridgeRails(ground, edge, side) {
  const rows = [];
  let run, n = 0;
  for (const s of edge.segs) {
    const count = Math.ceil(s.len / 12), spans = [];
    rows.push(spans);
    for (let i = 0; i < count; i++) {
      // 跨线桥还要逐点检查下层车道的净空。
      if (edge.lift || ++n % 8 === 0) yield;
      const span = railSpan(ground, s, (i + .5) / count, side);
      spans.push(span);
      if (!span) { run = null; continue; }
      run ??= { length: 0 };
      span.start = run.length;
      for (const p of span.parts) run.length += Math.hypot(p.bx-p.ax, p.by-p.ay);
      span.run = run;
    }
  }
  return rows;
}

// 桥栏和路侧护栏共用箱体批次。横梁侧面压出波形，投影过窄时恢复平滑法线。
function bridgeFinish(mesh) {
  const m = mesh.material, compile = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey();
  const part = new T.InstancedBufferAttribute(new Uint8Array(mesh.instanceMatrix.count), 1);
  mesh.geometry.setAttribute('bridgePart', part);
  m.customProgramCacheKey = () => key + '|bridge';
  m.onBeforeCompile = (s, r) => {
    compile(s, r);
    s.vertexShader = 'attribute float bridgePart;varying vec4 vRail;\n' + s.vertexShader.replace(
      '#include <begin_vertex>', `
      #include <begin_vertex>
      vRail=vec4(bridgePart,position.y,abs(normal.x),abs(normal.x)>.5?position.z:position.x);
      if(bridgePart==5.)vRail.yz=position.xz;
      if(bridgePart==4.)transformed.xz*=.93-.28*position.y;`);
    s.fragmentShader = 'varying vec4 vRail;\n' + s.fragmentShader.replace('#include <shadowmap_pars_fragment>', buildingShadow + `
      #ifdef getShadow
        #undef getShadow
        float railShadow(sampler2D sm,vec2 size,float strength,float bias,float radius,vec4 coord){
          if(vRail.x>.5&&vRail.x<2.5) return buildingPCF(sm,size,strength,bias,radius,coord);
          return getShadow(sm,size,strength,bias,radius,coord);
        }
        #define getShadow railShadow
      #endif`).replace(cameraDiscard, `
      // 相机两旁的栏杆不会挡住车身。仅在车身投影附近保留原有近景渐隐。
      float fadeRange=cameraRange;
      if(vRail.x>.5&&vRail.x<3.5) fadeRange*=1.-smoothstep(1.1,2.2,abs(vViewPosition.x));
      ${cameraDiscard.replace(/cameraRange/g, 'fadeRange')}`).replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      if(vRail.x>4.5){
        float rim=max(abs(vRail.y),abs(vRail.z));
        float root=smoothstep(.10,.46,length(vRail.yz));
        diffuseColor.rgb=mix(diffuseColor.rgb*(.19+.74*root+.28*grime.b),vec3(.16,.16,.145),smoothstep(.393,.42,rim));
      }else if(vRail.x>3.5){
        float glint=1.-smoothstep(.06,.26,abs(vRail.w+.18));
        float grimeFoot=1.-smoothstep(-.48,-.26,vRail.y+.12*grime.r);
        diffuseColor.rgb*=.78+.60*glint-.43*grimeFoot;
      }else if(vRail.x>1.5&&vRail.z>.5){
        float weight=1.-smoothstep(.055,.26,fwidth(vRail.y));
        float ridge=sin(12.56637*vRail.y);
        normal=normalize(normal+viewMatrix[1].xyz*(.83*ridge*weight));
        // 镀锌板中部背光凹槽在阴天也能看清，卷边反光沿立面连续。
        float crease=1.-smoothstep(.015,.115,abs(vRail.y));
        float skyRim=smoothstep(.15,.86,ridge);
        diffuseColor.rgb*=.86+weight*(.23*ridge-.38*crease+.18*vRail.y);
        diffuseColor.rgb+=weight*skyRim*vec3(.082,.103,.122)*(.67+.6*grime.b);
      }`);
  };
  return part;
}

// 冰岛的路边桩：淡黄色扁桩，顶端斜切，靠顶一段白色反光片。
function stika() {
  const m = new SiteMesh();
  m.box(0, 0, 0, 1, 1, 1, 0xb6780c);
  const g = m.geometry(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > .99) p.setY(i, 1 + p.getX(i) * .09);
  g.computeVertexNormals();
  return g;
}
export function signTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d'),
    names = new Map();
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  shopAtlas(ctx);
  let cursor = 0;
  const keys = [];
  // 换格期间旧牌仍在绘制，限速等常用牌面也会在新格复用。
  // 两批都没有引用的位置才能改写。取消生成时只清掉尚未提交的预留。
  let current = new Uint8Array(streetSlots), pending = new Uint8Array(streetSlots);
  return {
    tex,
    begin() { pending.fill(0); },
    commit() { [current, pending] = [pending, current]; },
    slot(label, speed, ref = '') {
      const key = (speed ? '#' : ref + '/') + label;
      let index = names.get(key);
      if (index !== undefined) {
        pending[index] = 1;
        return index;
      }
      for (let i=0; i<streetSlots; i++) {
        const next = cursor++ % streetSlots;
        if (!current[next] && !pending[next]) { index = next; break; }
      }
      if (index === undefined) return -1;
      pending[index] = 1;
      names.delete(keys[index]);
      keys[index] = key;
      const x = (index % 4) * 256,
        y = Math.floor(index / 4) * 64;
      ctx.clearRect(x, y, 256, 64);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (speed) {
        ctx.fillStyle = '#bd3125';
        ctx.beginPath();
        ctx.arc(x + 128, y + 32, 31, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(x + 128, y + 32, 25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#172027';
        ctx.font = 'bold 35px Arial';
        ctx.fillText(label, x + 128, y + 33);
      } else {
        ctx.fillStyle = '#1d5fb4';
        ctx.fillRect(x, y, 256, 64);
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 4, y + 4, 248, 56);
        let left = 0;
        if (ref) {
          left = Math.min(72, 24 + ref.length * 11);
          ctx.fillStyle = 'white';
          ctx.fillRect(x + 8, y + 8, left - 8, 48);
          ctx.fillStyle = '#1d5fb4';
          ctx.font = 'bold 24px Arial';
          ctx.fillText(ref, x + left / 2 + 4, y + 32, left - 12);
        }
        ctx.fillStyle = 'white';
        ctx.font = 'bold 29px Arial';
        ctx.fillText(label, x + 128 + left / 2, y + 33, 237 - left);
      }
      names.set(key, index);
      tex.needsUpdate = true;
      return index;
    },
  };
}
// 住宅来自以 256 米为单位的地图格。先按到中心的距离安排近楼，避免格子扫描顺序
// 在 750 栋上限前截掉街对面的整片房屋。远处沿用逐圈枚举，不用给整个城市排序。
function* nearFirst(x, y, radius) {
  const buckets = [];
  let n = 0;
  // 略多取半栋楼的宽度，包含地图格边界上向内错开的连排住宅。
  for (const row of buildings(x, y, 288)) {
    if (Math.abs(row[0] - x) > 256 || Math.abs(row[1] - y) > 256) continue;
    const ring = Math.floor(Math.max(Math.abs(row[0] - x), Math.abs(row[1] - y)) / 16);
    (buckets[ring] ??= []).push(row);
    if (++n % 64 === 0) yield;
  }
  for (const bucket of buckets) if (bucket) yield* bucket;
  for (const row of buildings(x, y, radius))
    if (Math.abs(row[0] - x) > 256 || Math.abs(row[1] - y) > 256) yield row;
}

// 透视下，封闭盒子每对平行面最多看见一个。正面和背面同序，顶点着色器
// 按相机选取相应的一面。近影和远影用独立深度材质，仍提交完整的六面。
function halfBox(mesh) {
  const { geometry, material } = mesh, index = geometry.index.array;
  const faces = index.slice();
  for (const [i, part] of [0, 2, 4, 1, 3, 5].entries())
    index.set(faces.subarray(part * 6, part * 6 + 6), i * 6);
  mesh.onBeforeRender = (_, scene, camera, g, paint) => {
    if (camera.isPerspectiveCamera && paint === material) g.setDrawRange(0, 18);
  };
  mesh.onAfterRender = () => geometry.setDrawRange(0, Infinity);
}

// WebGL2 没有 baseInstance。让属性从原缓冲区的指定实例起读，换相机时无需重传。
// 每个偏移保留独立视图，Three 按属性引用缓存各程序的顶点绑定。
function instanceSlices(mesh) {
  const a = mesh.geometry.attributes;
  const keys = Object.keys(a).filter(k => a[k].isInstancedBufferAttribute);
  const views = [[mesh.instanceMatrix, mesh.instanceColor, ...keys.map(k => a[k])]];
  return (first, end) => {
    const k = first >> 4;
    const view = views[k] ??= views[0].map(v => v && new T.InterleavedBufferAttribute(v, v.itemSize, first * v.itemSize, v.normalized));
    mesh.instanceMatrix = view[0];
    mesh.instanceColor = view[1];
    for (let i = 0; i < keys.length; i++) a[keys[i]] = view[i+2];
    mesh.count = end - first;
  };
}

// 近影范围内外各按方位排一圈，便于跳过身后的整片街区。只在换地块时重排，
// 所有房型复用临时缓冲。近影范围覆盖 192 米网格的角落和光源投影的包围球。
const nearTown = 272;
function buildingSector(x, z, reach) {
  return (Math.hypot(x, z) - reach < nearTown ? 0 : 128) + (Math.floor(Math.atan2(z, x) * 64 / Math.PI) & 127);
}

function buildingOrder(capacity) {
  const offsets = new Uint16Array(256), order = new Uint16Array(capacity);
  const temp = new Float32Array(capacity * 16);
  return (sector, count, radii, target, info, style) => {
    offsets.fill(0);
    for (let i = 0; i < count; i++) offsets[sector[i]]++;
    for (let i = 1; i < offsets.length; i++) offsets[i] += offsets[i - 1];
    const near = offsets[127];
    for (let i = count - 1; i >= 0; i--) order[--offsets[sector[i]]] = i;
    function permute(array, width) {
      let k = 0;
      for (let i = 0; i < count; i++) {
        const j = order[i] * width;
        for (let c = 0; c < width; c++) temp[k++] = array[j + c];
      }
      array.set(temp.subarray(0, k));
    }
    permute(target.matrix, 16);
    permute(target.color, 3);
    if (target.style) permute(target.style, 1);
    else {
      permute(info, 2);
      permute(target.grades, 4);
      permute(style, 3);
    }
    permute(radii, 1);
    return near;
  };
}

function instanceRange(mesh) {
  let next = new Float32Array(mesh.instanceMatrix.count), radii = next.slice(), count;
  const fixture = !!mesh.geometry.attributes.fixtureCut;
  const sector = fixture ? null : new Uint8Array(next.length);
  let shadowEnd, near, version;
  const matrix = new T.Matrix4(), frustum = new T.Frustum(), sphere = new T.Sphere();
  const select = instanceSlices(mesh);
  const groups = [];
  const corner = new T.Vector3();
  const cost = mesh.geometry.attributes.buildingInfo ? 6 : mesh.geometry.index.count / 3;
  let split, end;
  function visible(i) {
    sphere.center.fromArray(mesh.instanceMatrix.array, i * 16 + 12);
    sphere.radius = radii[i];
    return frustum.intersectsSphere(sphere);
  }
  function trim(camera, n, slices) {
    count = mesh.count;
    split = end = 0;
    if (!n) { mesh.count = 0; return; }
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
    if (fixture) {
      // 碰撞和渐隐共用原索引，只裁两端。路牌、围栏倒下后用当前矩阵逐件检测。
      const grouped = mesh.instanceMatrix.version === version;
      let first = 0;
      while (n > 0) {
        if (grouped && !(n & 15) && !frustum.intersectsBox(groups[(n-1) >> 4])) n -= 16;
        else if (!visible(n-1)) n--;
        else break;
      }
      while (first < n) {
        if (grouped && !(first & 15) && !frustum.intersectsBox(groups[first >> 4])) first += 16;
        else if (!visible(first)) first++;
        else break;
      }
      select(first & ~15, n);
      return;
    }
    // 大批次保留至多两段，只为省下足够多三角的最大空隙追加一次绘制。
    const large = slices && n * cost >= 2000;
    let first = 0, stop = 0, gap = 900 / cost;
    // 每 16 栋共享起始偏移，逆序检查时一旦有命中就能跳过同段余下的检测。
    for (let i = n - 1; i >= 0; i--) {
      if ((i & 15) === 15 && !frustum.intersectsBox(groups[i >> 4])) {
        i -= 15;
        continue;
      }
      if (!visible(i)) continue;
      if (!large) { mesh.count = i + 1; return; }
      if (!end) end = stop = i + 1;
      const skipped = first - i - 1;
      if (skipped > gap) {
        gap = skipped;
        split = first;
        stop = i + 1;
      }
      i = first = i & ~15;
    }
    select(first, stop);
  }
  const before = mesh.onBeforeRender, after = mesh.onAfterRender;
  mesh.onBeforeRender = (renderer, scene, camera, g, paint) => {
    before.call(mesh, renderer, scene, camera, g, paint);
    trim(camera, mesh.count, camera.isPerspectiveCamera);
  };
  function finish(renderer, scene, camera, g, paint, group) {
    try {
      if (split) {
        select(split, end);
        renderer.renderBufferDirect(camera, scene, g, paint, mesh, group);
      }
    } finally {
      select(0, count);
    }
  }
  mesh.onAfterRender = (renderer, scene, camera, g, paint, group) => {
    finish(renderer, scene, camera, g, paint, group);
    after.call(mesh);
  };
  mesh.onBeforeShadow = (_, object, camera, eye) => {
    const m = eye.matrixWorld.elements, root = mesh.matrixWorld.elements;
    const half = (eye.far - eye.near) * .5, depth = eye.near + half;
    const radius = Math.hypot(eye.right, eye.top, half);
    const x = m[12] - m[8]*depth - root[12], z = m[14] - m[10]*depth - root[14];
    trim(eye, !fixture && Math.hypot(x, z) + radius < nearTown ? shadowEnd : mesh.count, true);
  };
  mesh.onAfterShadow = (renderer, object, camera, eye, g, paint, group) =>
    finish(renderer, null, eye, g, paint, group);
  return {
    begin() { near = 0; },
    add(i, x, z, w, h, d, wingSector) {
      // 路边桩从底部起算，斜顶和反光片略突出本体。
      if (fixture) {
        next[i] = Math.sqrt(.29*(w*w+d*d) + 1.1*h*h) + .05;
        return;
      }
      // 沿水平对角取宽深之和的一半，连旋转后包围盒的四角都在球内。屋面原点在檐口。
      const base = .51 * (w + d) + .1;
      next[i] = Math.sqrt(base * base + h * h);
      const key = wingSector ?? buildingSector(x, z, base);
      sector[i] = key;
      if (key < 128) near = i + 1;
    },
    arrange(order, count, target, info, style) {
      if (fixture || count * cost < 2000) return;
      near = order(sector, count, next, target, info, style);
      return true;
    },
    commit() {
      [next, radii] = [radii, next];
      version = mesh.instanceMatrix.version;
      shadowEnd = near;
      const a = mesh.instanceMatrix.array;
      for (let i = 0; i < mesh.count; i++) {
        const box = groups[i >> 4] ??= new T.Box3();
        if (!(i & 15)) box.makeEmpty();
        box.expandByPoint(corner.fromArray(a, i * 16 + 12).addScalar(radii[i]));
        box.expandByPoint(corner.fromArray(a, i * 16 + 12).addScalar(-radii[i]));
      }
    },
  };
}

export function objects(scene, ground, jobs, climate) {
  jobs.add(prepareSettlements(ground), 1, 'settlements');
  const root = new T.Group();
  // 物件只移动实例，整批的世界矩阵只随地图分区或浮动原点改变。
  root.matrixAutoUpdate = false;
  scene.add(root);
  const gates = [];
  let streetLamps = [];
  for (const [name, lat, lon] of towns) {
    const q = snapRoad(ground.roads, ...project(lat, lon));
    for (const dir of [-1, 1]) {
      for (const distance of [380, 397, 363, 415, 345]) {
        const [cx, cy, dx, dy] = ground.roads.ahead(q, dir, distance);
        const hit = ground.roads.nearest(cx, cy, 12);
        if (!hit || hit.s.edge.attr[4] || hit.s.edge.attr[5]) continue;
        const off = hit.s.half + 2.4, x = cx - dy * off, y = cy + dx * off;
        if (junctionClearance(ground.roads, hit.s, x, y) < 1.6) continue;
        gates.push({ name, x, y, ux: -dx, uy: -dy, hit });
        break;
      }
    }
  }
  const box = new T.BoxGeometry(),
    marker = stika();
  const signs = signTexture(),
    board = new T.PlaneGeometry(),
    mat = new T.MeshLambertMaterial({ map: signs.tex, side: T.DoubleSide, alphaTest: 0.45 });
  const warnings = warningAtlas(),
    plateBoard = new T.PlaneGeometry(),
    plateMat = new T.MeshLambertMaterial({ map: warnings.tex, side: T.DoubleSide, alphaTest: 0.45 });
  const warnSlot = new T.InstancedBufferAttribute(new Float32Array(96), 1);
  plateBoard.setAttribute('signSlot', warnSlot);
  plateMat.onBeforeCompile = (s) => {
    weatherSign(s, climate);
    s.fragmentShader = 'varying float hazard;\n' + s.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\nif(!gl_FrontFacing && hazard<.5) diffuseColor.rgb=vec3(.27,.30,.29);');
    s.vertexShader = 'attribute float signSlot;varying float hazard;\n' + s.vertexShader.replace('#include <uv_vertex>', `
      #include <uv_vertex>
      float slot=abs(signSlot);
      hazard=float(slot==${WARNING.hazard}.);
      vMapUv=vec2((mod(slot,4.)+(signSlot<0.?1.-uv.x:uv.x))/4.,1.-(floor(slot/4.)+1.-uv.y)/3.);`);
  };
  plateMat.customProgramCacheKey = () => 'warning';
  const facade = new T.TextureLoader().load('./tex/facade-1.webp');
  facade.colorSpace = T.SRGBColorSpace;
  const walls = buildingMaterial(climate, facade);
  const wallBox = new T.BoxGeometry();
  const wallInfo = new T.InstancedBufferAttribute(new Float32Array(3200 * 2), 2);
  const grades = new T.InstancedBufferAttribute(new Float32Array(3200*4),4);
  wallBox.setAttribute('wallGrades',grades);
  wallBox.setAttribute('buildingInfo',wallInfo);
  const wallStyle = new T.InstancedBufferAttribute(new Float32Array(3200 * 3), 3);
  wallBox.setAttribute('buildingStyle', wallStyle);
  const roofPaint = roofMaterial(climate);
  const roofLimits = { roof: 3200, hip: 3200, utility: 1800, glass: 600 };
  const gables = roofLimits.roof + roofLimits.utility + roofLimits.glass;
  const trees = treeModels(climate, jobs);
  // 额外槽位只供树池和立管，原有实体和庭院仍按原容量分配。
  const boxLimit = 6000;
  const batches = {};
  const curbPaint = rivalMaterial(climate);
  for (const [key, geometry, material, max] of [
    ...parkedCars.flatMap((id) => ['parked-', 'parkedlo-'].map((key) => [key + id, new T.BufferGeometry(), curbPaint, 60])),
    ...trees.batches,
    ['marker', marker, markerMaterial(climate), 2400],
    ['walls', wallBox, walls, 3200],
    ...Object.entries({ roof: gables, hip: roofLimits.hip }).flatMap(([kind, limit]) => [false, true].map(far =>
      [far ? 'far-' + kind : kind, roofGeometry(kind === 'roof' ? 'gable' : kind, far), roofPaint, limit])),
    ...Object.entries({ flat: 3200, mono: 1200, barrel: 420, tank: 320, spire: 80 })
      .map(([kind, limit]) => [kind, roofGeometry(kind), roofPaint, limit]),
    ['box', box, fittingMaterial(climate), boxLimit + 1536],
    ['fence', new T.BoxGeometry(1, 1, 1, 1, 1, 4), fenceMaterial(climate), 3600],
    ['tunnelLamp', new T.BoxGeometry(), tunnelLightMaterial(), 320],
    ['board', board, mat, 256],
    ['warn', plateBoard, plateMat, 96],
  ]) {
    const mesh = new T.InstancedMesh(geometry, material, max);
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    if (key === 'walls' || material === roofPaint || material === trees.leaves) mesh.layers.enable(2);
    if (material === trees.leaves) mesh.customDepthMaterial = trees.depth;
    mesh.frustumCulled = false;
    mesh.castShadow = key !== 'marker' && key !== 'board' && key !== 'tunnelLamp' && key !== 'fence' && key !== 'warn';
    mesh.receiveShadow = mesh.castShadow;
    root.add(mesh);
    batches[key] = mesh;
    if (material === roofPaint) geometry.setAttribute('roofStyle', new T.InstancedBufferAttribute(new Float32Array(max), 1));
  }
  const uvSlot = new T.InstancedBufferAttribute(new Float32Array(256), 1);
  board.setAttribute('signSlot', uvSlot);
  mat.onBeforeCompile = (s) => {
    weatherSign(s, climate);
    // 普通路牌的杆和面板共轴登记，牌面贴在杆的来车侧。
    s.vertexShader = s.vertexShader.replace('plateUV=uv;', `plateUV=uv;
      if(signSlot<${streetSlots}.)transformed.z+=.053;`);
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\nif(!gl_FrontFacing) diffuseColor.rgb=vec3(.27,.30,.29);');
    s.vertexShader =
      'attribute float signSlot;\n' +
      s.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n vMapUv=vec2((mod(signSlot,4.)+uv.x)/4.,1.-(floor(signSlot/4.)+1.-uv.y)/16.);',
      );
  };
  const fixtures = fixtureFade(batches, climate.u.seconds), fallen = new Map();
  for (const material of new Set(Object.values(batches).map(mesh => mesh.material))) {
    if (!material.isMeshBasicMaterial) sunlitMaterial(material, climate, true, material === mat || material === plateMat ? '1.3' : material === batches.marker.material ? '(.16+5.*step(.50,diffuseColor.b))' : '');
    if (material !== curbPaint) fadeScenery(material);
  }
  const bridgePart = bridgeFinish(batches.box);
  halfBox(batches.walls);
  halfBox(batches.box);
  const parked = parkedPlacements(batches, parkedCars, ground, climate.u.seconds);
  for (const id of parkedCars) loadCar(id, '-dot').then((file) => jobs.add(farGeometry(file), -1, 'parked')).then(({ geometry }) => {
    batches['parked-' + id].geometry.dispose();
    batches['parked-' + id].geometry = geometry;
    batches['parkedlo-' + id].geometry.dispose();
    batches['parkedlo-' + id].geometry = decimate(geometry);
    parked.ready(id);
  }).catch(console.error);
  // 大多数路段没有护栏。复用上一批的空段和整桥净空检查，地形升级后整批失效。
  let railVersion = -1, clearRails = new Set(), bridgeRows = new Map(), curbs = new Map();
  let revision = 0, version = 0,
    tag = '',
    bx = 0,
    by = 0;
  const roadFrame = {}, temp = new T.Object3D(),
    color = new T.Color();
  // 生成器随时可能被取消，直到同一原点的所有批次就绪才一次交换缓冲。
  const staging = {};
  for (const [key, mesh] of Object.entries(batches)) {
    if (key !== 'board' && key !== 'warn' && key !== 'marker' && key !== 'tunnelLamp')
      mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3), 3);
    if (mesh.material === trees.leaves || key.startsWith('parked')) continue;
    staging[key] = {
      matrix: new Float32Array(mesh.instanceMatrix.array.length),
      color: mesh.instanceColor && new Float32Array(mesh.instanceColor.array.length),
      style: mesh.material === roofPaint && new Float32Array(mesh.instanceMatrix.count),
      range: instanceRange(mesh),
    };
  }
  staging.walls.grades = new Float32Array(grades.array.length);
  const order = buildingOrder(gables);
  const treeLOD = treePlacements(batches);
  let slots = new Float32Array(uvSlot.count), warnData = new Float32Array(warnSlot.count), wallData = new Float32Array(wallInfo.array.length);
  let styleData = new Float32Array(wallStyle.array.length);
  let bridgeData = new Uint8Array(bridgePart.count);
  function* build(x, y, id, tier) {
    let boxCapacity = boxLimit;
    const treePits = [], poleDetails = [], lampsNext = [], parkedNext = [], markers = [], clearNext = new Set(), curbsNext = new Map();
    const solids = fixtureSolids(batches, climate.u.seconds, fallen, x, y);
    const bridges = new Map();
    bridgeData.fill(0);
    const sampled = ground.geo.version;
    const previousCurbs = railVersion === sampled ? curbs : null;
    const counts = {}, roofs = { roof: 0, hip: 0, utility: 0, glass: 0 };
    let homeX, homeY, wingSector;
    warnings.begin();
    signs.begin();
    fixtures.begin();
    treeLOD.begin();
    parked.begin();
    for (const key of Object.keys(batches)) {
      counts[key] = 0;
      staging[key]?.range.begin();
    }
    function add(k, px, py, z, w, h, d, a, tint, pitch = 0, style = 0, lowReach) {
      // 同一房型远近共用原来的容量上限，不能因换档改变后续楼栋是否出现。
      if (roofLimits[k]) {
        if (roofs[k] === roofLimits[k]) return;
        roofs[k]++;
        // 住宅、厂房和温室的双坡顶几何相同。漆号占低 9 位，高位区分山墙和玻璃。
        if (k === 'utility' || k === 'glass') {
          style += k === 'utility' ? 512 : 1024;
          k = 'roof';
        }
        if (Math.max(Math.abs(px-x), Math.abs(py-y)) > 480 + .5 * (w+d)) k = 'far-' + k;
      }
      const group = treeLOD.groups[k], i = counts[k];
      if (!group && i === (k==='box' ? boxCapacity : batches[k].instanceMatrix.count)) return;
      temp.position.set(px - x, z, y - py);
      temp.scale.set(w, h, d);
      temp.rotation.set(pitch, a, 0, 'YXZ');
      temp.updateMatrix();
      if (group) { treeLOD.put(group, temp.matrix, color.setHex(tint), style, lowReach); return true; }
      counts[k]++;
      const target = staging[k];
      target.range.add(i, px - x, y - py, w, h, d, wingSector);
      temp.matrix.toArray(target.matrix, i * 16);
      if (target.color) color.setHex(tint).toArray(target.color, i * 3);
      if (target.style) target.style[i] = style;
      if (k === 'marker' || k === 'tunnelLamp') fixtures.road(k, px, py, i);
      if (k === 'board' || k === 'warn') {
        // 道路标志整组登记，商店门楣还要检查底板是否写入。
        const shop = k === 'board' && tint >= streetSlots;
        const pole = shop && counts.box === boxLimit ? -1 : counts.box - 1;
        if (k === 'board') {
          slots[i] = tint;
          if (shop) fixtures.shop(px, py, homeX, homeY, pole, i);
          else fixtures.road(k, px, py, i, pole);
        } else {
          warnData[i] = tint;
          fixtures.road(tint === WARNING.ford ? 'ford' : k, px, py, i, pole);
        }
      }
      return true;
    }
    function park(v) {
      const group = parked.groups['parked-' + v.id];
      temp.position.set(v.x - x, v.z, y - v.y);
      temp.scale.set(1, 1, 1);
      temp.rotation.set(v.pitch, v.yaw, v.roll, 'YXZ');
      temp.updateMatrix();
      parked.put(group, temp.matrix, color.setHex(v.tint), v);
      parkedNext.push(v);
    }
    for (const v of viewpointSpaces(ground, x, y, parkedNext)) { park(v); yield; }
    const capital = Math.hypot(x - 358000, y - 407500) < 5900;
    const planting=treeStands(ground,x,y,tier,add);
    let n = 0;
    // 草场边的羊圈栏：木桩四米一根，三道铁丝；按路段决定哪一侧有、退多远。
    const fenceStarts = [new Map(), new Map()];
    const firstPost = seg => (4 - (seg.along % 4)) % 4;
    let reservedPosts = 0;
    function sheepFence(s, a) {
      const near = tier === 0 ? 220 : 430;
      if (Math.hypot(s.x - x, s.y - y) > near + s.len + s.half + 18) return;
      const ux = s.dx / s.len, uy = s.dy / s.len;
      function wet(px, py, h) {
        const geo = ground.geo;
        if (geo.waterDepth(px, py) > 0) return true;
        // 百米地类格仍是草场时，低地可能已在海里。留出着色器的岸线扰动和过渡带。
        if (h >= 5) return false;
        const coast = geo.coastDistance(px, py);
        const shore = geo.relief.coastal.value ? geo.relief.sample(px, py, coast, 1) : coast;
        return shore < 10 && (h ?? ground.height(px, py)) < 5;
      }
      for (const side of [-1, 1]) {
        const seed = (Math.imul(s.edge.id * 2 + (side > 0), 2654435761) >>> 0) / 4294967296;
        if (seed > .72) continue;
        const off = side * (s.half + 7 + 11 * ((seed * 13) % 1));
        const at = (seg, d) => {
          if (d >= seg.len) return null;
          const t = d / seg.len;
          const px = seg.x + seg.dx * t - seg.dy / seg.len * off, py = seg.y + seg.dy * t + seg.dx / seg.len * off;
          if ((px-x)**2 + (py-y)**2 > near*near) return null;
          const type = ground.geo.type(px, py);
          if (type < 4 || type > 7 || junctionClearance(ground.roads, seg, px, py) < 4 ||
              ground.roads.nearest(px, py, 7)) return null;
          const h = ground.height(px, py);
          if (wet(px, py, h) || blocksLane(ground, px, py, h-.06, h+1.06)) return null;
          return [px, py, h];
        };
        // 路段按格子遍历，不保证先后顺序。提前用到下一段的首桩时，为它留出实例。
        const heads = fenceStarts[side > 0 ? 1 : 0], limit = batches.fence.instanceMatrix.count;
        let d = firstPost(s), next = heads.get(s);
        if (next) reservedPosts--;
        else {
          next = at(s, d);
          heads.set(s, next);
        }
        for (; d < s.len; d += 4) {
          if (counts.fence + reservedPosts >= limit) break;
          const p = next;
          next = at(s, d + 4);
          if (!p) continue;
          const index = counts.fence;
          fixtures.fence(p[0], p[1], index, false);
          add('fence', p[0], p[1], p[2] + .5, .1, 1.12, .1, -a, 0x74675a);
          let q = null;
          if (Math.hypot(p[0]-x, p[1]-y) <= (tier ? near * .55 : 184) &&
              counts.fence + reservedPosts + 4 <= limit) {
            q = next;
            const seg = d + 4 >= s.len && s.edge.segs[s.i + 1];
            if (seg) {
              q = heads.has(seg) ? heads.get(seg) : at(seg, firstPost(seg));
              // 碰撞盒长四米加桩宽，只跨过铁丝原端点仍落在下一根桩内的接缝。
              if (q && Math.hypot(q[0]-p[0]-4*ux, q[1]-p[1]-4*uy) > .05) q = null;
            }
            if (q) {
              const mx = (p[0]+q[0])*.5, my = (p[1]+q[1])*.5, h = (p[2]+q[2])*.5;
              if (wet(mx, my) || blocksLane(ground, mx, my, h, h+1.06)) q = null;
              else if (seg && !heads.has(seg)) {
                heads.set(seg, q);
                reservedPosts++;
              }
            }
          }
          const yaw = q ? -Math.atan2(q[0] - p[0], q[1] - p[1]) : -a;
          solids.prop('fence', index, ...p, { yaw, wire:q, top:p[2]+1.06, radius:.06, material:'wood', mass:16 });
          if (!q) continue;
          fixtures.fence(p[0], p[1], counts.fence, true);
          const rise = q[2] - p[2], span = Math.hypot(q[0] - p[0], q[1] - p[1]);
          for (const h of [.42, .72, 1.0])
            add('fence', (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2 + h, .014, .014, Math.hypot(span, rise),
              yaw, 0x8b877d, Math.atan2(rise, span));
        }
      }
    }
    // 牌面和杆成对提交。图集里圆形限速牌两边的透明留白不算车能碰到的宽度。
    function sign(kind, px, py, z, yaw, poleHeight, center, w, h, slot, width = w, setback = 0) {
      if (counts[kind] >= batches[kind].instanceMatrix.count) return;
      const pole = counts.box, index = counts[kind], size = kind === 'warn' ? .08 : .1;
      const cx = px+Math.sin(yaw)*setback, cy = py-Math.cos(yaw)*setback;
      const dx = Math.cos(yaw)*width*.5, dy = Math.sin(yaw)*width*.5;
      const plateBottom = z+center-h*.5, plateTop = z+center+h*.5;
      if (blocksLane(ground, px, py, z, z+poleHeight) ||
          blocksLane(ground, cx-dx, cy-dy, plateBottom, plateTop) ||
          blocksLane(ground, cx+dx, cy+dy, plateBottom, plateTop)) return;
      // 双面桥头板的杆顶接到板底，余下的杆长埋入路肩。
      const poleTop = kind === 'warn' && Math.abs(slot) === WARNING.hazard ? plateBottom : z+poleHeight;
      if (!add('box', px, py, poleTop-poleHeight*.5, size, poleHeight, size, yaw, 0x9b9f9c)) return;
      bridgeData[pole] = 4;
      add(kind, cx, cy, z+center, w, h, 1, yaw, slot);
      solids.prop(kind, index, px, py, z, { pole, top:z+poleHeight, radius:size*.6, yaw, cx, cy, width,
        plateBottom, plateTop, material:'metal', mass:12+width*h*6 });
    }
    // 一根杆一块牌，立在行车方向右侧；(ix, iy) 是来车的行驶方向。
    function post(q, ix, iy, kind) {
      if (kind < 0) return;
      const [cx, cy] = q, hit = ground.roads.nearest(cx, cy, 12);
      if (!hit || hit.s.edge.attr[4] || hit.s.edge.attr[5]) return;
      const off = hit.s.half + 1.7, px = cx + iy * off, py = cy - ix * off;
      if (junctionClearance(ground.roads, hit.s, px, py) < 1.2) return;
      const side = ix*hit.s.dx+iy*hit.s.dy > 0 ? -1 : 1;
      const z = vergeAt(ground, hit.s, hit.t, side*off, px, py);
      sign('warn', px, py, z, -Math.atan2(ix, iy), 1.85, 2.1, 1.3, 1.3, kind, 1.16, .06);
    }
    function roadSigns(s) {
      const e = s.edge, attr = e.attr;
      const single = attr[4] && s.half < 2.1;
      const froad = attr[0].startsWith('F'), gravel = attr[2] && !e.highland && attr[0];
      if (!single && !attr[5] && !froad && !gravel) return;
      for (const [last, dir, node] of [[s.i === 0, -1, e.a], [s.i === e.segs.length - 1, 1, e.b]]) {
        if (!last) continue;
        const others = ground.roads.links[node].filter(([other]) => other !== e).map(([other]) => other);
        if (!others.length) continue;
        const end = { s, t: dir > 0 ? 1 : 0 };
        if ((single && !others.some((o) => o.attr[4])) || (attr[5] && !others.some((o) => o.attr[5]))) {
          const q = ground.roads.ahead(end, dir, single ? 90 : 55);
          const ix = -q[2], iy = -q[3];
          post(q, ix, iy, single ? WARNING.bridge : warnings.tunnel(attr[1] || attr[0], tunnelSpan(ground.roads, e).length));
          if (single) {
            // 左右两面反光斜纹都向车道下倾。负号镜像图集的同一块示警板。
            const [ex, ey, ux, uy] = ground.roads.ahead(end, dir, 1.5), h = ground.roadHeight(s, end.t);
            const shoulder = Math.max(s.half, ground.roads.nearest(ex, ey, 4)?.s.half ?? 0) + .75;
            for (const side of [-1, 1]) {
              const px = ex - uy * side * shoulder, py = ey + ux * side * shoulder;
              sign('warn', px, py, h, -Math.atan2(-ux, -uy), .6, .85, .38, 1.05, side * WARNING.hazard);
            }
          }
        } else {
          // 从铺装路拐进 F 路或砂石路的地方。
          const f = froad && others.every((o) => !o.attr[0].startsWith('F'));
          const g = !f && gravel && others.every((o) => !o.attr[2]);
          if (!f && !g) continue;
          const q = ground.roads.ahead(end, -dir, 28);
          post(q, q[2], q[3], f ? WARNING.froad : WARNING.gravel);
        }
      }
    }
    for (const p of localFords(x, y, 700)) {
      const hit = ground.roads.nearest(...p, 10);
      if (!hit || hit.s.edge.attr[4]) continue;
      for (const dir of [-1, 1]) {
        const q = ground.roads.ahead(hit, dir, 42);
        const at = ground.roads.nearest(q[0], q[1], 8);
        if (!at || fordDistance(q[0], q[1]) < 30) continue;
        const off = at.s.half + 1.4, ix = -q[2], iy = -q[3];
        const side = ix*at.s.dx+iy*at.s.dy > 0 ? -1 : 1;
        const px = q[0] + iy * off, py = q[1] - ix * off, z = vergeAt(ground, at.s, at.t, side*off, px, py);
        sign('warn', px, py, z, -Math.atan2(ix, iy), 1.65, 1.9, 1.15, 1.15, WARNING.ford, 1.03, .06);
      }
    }
    for (const gate of gates) {
      if (Math.abs(x - gate.x) > 950 || Math.abs(y - gate.y) > 950) continue;
      const { hit, ux, uy, x: px, y: py } = gate;
      const slot = signs.slot(gate.name, false, hit.s.edge.attr[0]);
      if (slot < 0) continue;
      const off = ((py-hit.y)*hit.s.dx - (px-hit.x)*hit.s.dy) / hit.s.len;
      const z = vergeAt(ground, hit.s, hit.t, off, px, py);
      sign('board', px, py, z, -Math.atan2(ux, uy), 2.1, 2.12, 3.7, .92, slot);
    }
    // 自动画质切换不改变路边车位或碰撞，统一按三档都覆盖的街道范围登记。
    const streetRange = streetRangeAt(x, y, tier), parkingRange = streetRangeAt(x, y, 0);
    // 干道灯位由地图给出，弯道修形后再按最近车道校正朝向并留出通行净空。
    for (let j = Math.floor((y - streetRange) / 256); j <= Math.floor((y + streetRange) / 256); j++)
      for (let i = Math.floor((x - streetRange) / 256); i <= Math.floor((x + streetRange) / 256); i++) {
        const lights = landuse.lamps[i + j * 8192];
        if (!lights) continue;
        for (const [east, north] of decodePoints(lights)) {
          const px = east * .25, py = north * .25;
          if ((px-x)**2 + (py-y)**2 > streetRange**2 || counts.box + 4 > boxLimit) continue;
          const hit = ground.roadHit(px, py, 15, {});
          if (!hit || hit.d < hit.s.half + .62 || junctionClearance(ground.roads, hit.s, px, py) < .65) continue;
          const z = ground.contact(px, py, ground.roadHeight(hit.s, hit.t)).h;
          if (blocksLane(ground, px, py, z - .35, z + 7.9)) continue;
          const dx = (hit.x-px)/hit.d, dy = (hit.y-py)/hit.d, yaw = Math.atan2(dy, dx);
          const lamp = [px + 1.62*dx, py + 1.62*dy, z + 7.86];
          fixtures.lamp(px, py, lamp, counts.box, 4);
          lampsNext.push(lamp);
          if (!hit.s.edge.street) poleDetails.push({ px, py, z, yaw, power:true });
          bridgeData[counts.box] = 4;
          add('box', px, py, z + 3.7, .15, 8.1, .15, yaw, 0x747c7c);
          add('box', px, py, z + .14, .26, .93, .26, yaw, 0x525858);
          add('box', px + dx*.73, py + dy*.73, z + 7.76, 1.54, .105, .11, yaw, 0x858e8f);
          add('box', lamp[0], lamp[1], z + 7.81, .70, .18, .39, yaw, 0x545955);
          solids.posts.push({ x:px, y:py, z, radius:.13, top:z+7.8 });
          yield;
          if (id !== version) return;
        }
      }
    for (const s of ground.roads.segments(x, y, 950)) {
      if (id !== version) return;
      const { attr } = s.edge,
        ux = s.dx / s.len,
        uy = s.dy / s.len,
        a = Math.atan2(ux, uy);
      // 192 米格的角距中心 136 米。长街可跨格，按每根灯杆、行道树和车位的位置判断。
      if (s.edge.street && Math.hypot(s.x - x, s.y - y) < streetRange + s.len + 12) {
        for (let along = (16 - (s.along % 16)) % 16; along < s.len; along += 16) {
          const k = Math.round((s.along + along) / 16),
            t = along / s.len,
            sign = k % 2 ? 1 : -1;
          const arcs = roadArcs(ground.roads, s);
          const off = sign * (s.half + 1.16);
          if (innerLimit(arcs, s, t, sign) < Math.abs(off)) continue;
          const p = arcFrame(s, t, arcs, roadFrame);
          const px = p.x + p.nx * off, py = p.y + p.ny * off;
          const distance = Math.hypot(px - x, py - y);
          if (distance > streetRange) continue;
          // 横向街道的路肩有时穿过主街车道，交叉口内不放树、灯和停放车辆。
          const nearest = ground.roadHit(px, py, 8, {});
          if ((nearest && nearest.d < nearest.s.half + 0.35) || junctionClearance(ground.roads,s,px,py)<.65) continue;
          const z = ground.roadHeight(s, t) + 0.15;
          if (k % 3 === 0) {
            if (counts.box + 2 > boxLimit || blocksLane(ground, px, py, z, z+4.6)) continue;
            const lx = px - p.nx*sign*.18, ly = py - p.ny*sign*.18;
            const lamp = [lx, ly, z + 4.62];
            lampsNext.push(lamp);
            fixtures.lamp(px, py, lamp, counts.box);
            if (k % 9 === 0) poleDetails.push({ px, py, z, yaw:-a, sign });
            bridgeData[counts.box] = 4;
            add('box', px, py, z + 2.3, 0.105, 4.6, 0.105, -a, 0x545955);
            solids.posts.push({ x:px, y:py, z, radius:.10, top:z+4.6 });
            add('box', lx, ly, z + 4.65, 0.48, 0.17, 0.34, -a, 0xaca999);
          } else {
            const height = 6.2 + (k % 5) * 0.54;
            if (planting.garden(px, py, z, height, height*.76, k, true) && distance<205) {
              const h=ground.contact(px,py,z);
              if (h.sidewalk) treePits.push([px,py,h.h,-Math.atan2(p.ny,-p.nx)]);
            }
          }
          if (distance <= parkingRange && k % 3 !== 0 && s.len > 10 && t > 0.1 && t < 0.86) {
            const v = curbSpace(ground, s, t, sign, parkedNext, previousCurbs, curbsNext);
            if (v) {
              v.reach = windowReach(v.x, v.y, 0, px, py);
              park(v);
            }
            yield;
            if (id !== version) return;
          }
        }
      }
      if (attr[0] && !attr[4] && !attr[5] && !s.edge.street) {
        const gap = warningBend(s) ? 25 : 50;
        for (let d = (gap - (s.along % gap)) % gap; d < s.len; d += gap) {
          const t = d / s.len, p = arcFrame(s, t, roadArcs(ground.roads, s), roadFrame);
          const ends = ground.sectionJoins(s.edge), station = s.along + d;
          const fork = ends[0].fork || ends[1].fork;
          for (const side of [-1, 1]) {
            // 两幅路肩分开前，干线内侧的桩会立在匝道上。
            if (fork?.sign === side && (ends[0].fork ? station : s.edge.length - station) < fork.split) continue;
            if (innerLimit(roadArcs(ground.roads, s), s, t, side) < s.half + .95) continue;
            const off = side * (s.half + .95),
              px = p.x + p.nx * off,
              py = p.y + p.ny * off;
            if (junctionClearance(ground.roads,s,px,py)<.35) continue;
            const z = vergeAt(ground, s, t, off, px, py);
            if (blocksLane(ground, px, py, z-.03, z+1.24)) continue;
            markers.push({ px, py, z, yaw:-Math.atan2(p.ny, -p.nx) });
          }
        }
      }
      if (attr[0] && !attr[4] && !attr[5] && !s.edge.street && !s.edge.village && !s.edge.highland)
        sheepFence(s, a);
      if (attr[0] && !attr[4] && !attr[5] && s.edge.length > 180 && s.along < 64) {
        const mouth = junctionEnd(ground.roads, s.edge, 1);
        const signAt = Math.max(16 + 1.5 * s.half, (mouth?.cut || 0) + s.half + 6);
        if (s.along <= signAt && signAt < s.along + s.len) {
          const t = (signAt - s.along) / s.len, off = -(s.half + 2.3);
          const p = arcFrame(s, t, roadArcs(ground.roads, s), roadFrame);
          const px = p.x + p.nx*off, py = p.y + p.ny*off;
          if (junctionClearance(ground.roads, s, px, py) > 1.6) {
            const z = vergeAt(ground, s, t, off, px, py), name = attr[1] || attr[0], speed = s.edge.id % 3 === 0;
            const slot = signs.slot(speed ? (attr[2] ? '80' : '90') : name, speed, attr[0]);
            if (slot >= 0) {
              sign('board', px, py, z, -Math.atan2(p.ny, -p.nx), 2.1, 2.15, speed ? 2.8 : 3.3, speed ? .7 : .83,
                slot, speed ? .7 : 3.3);
            }
          }
        }
      }
      if (railVersion === sampled && clearRails.has(s)) clearNext.add(s);
      else if (!attr[5]) {
        let clear = true;
        for (const sign of [-1, 1]) {
          const count = Math.ceil(s.len / 12);
          const bridge = attr[4], key = (s.edge.id + 1) * sign;
          if (bridge && !bridges.has(key)) {
            const saved = railVersion === sampled && bridgeRows.get(key);
            bridges.set(key, saved || (yield* bridgeRails(ground, s.edge, sign)));
          }
          const spans = bridge && bridges.get(key)[s.i];
          for (let i = 0; i < count; i++) {
            if (bridge && i % 8 === 7) yield;
            const spanData = bridge ? spans[i] : railSpan(ground, s, (i + .5) / count, sign);
            if (!spanData) continue;
            clear = false;
            let along = spanData.start;
            const inset = bridge ? .16 : 0, between = bridge && spanData.run.length - 2*inset;
            const spacing = bridge ? between / Math.ceil(between / 3) : 6;
            for (const beam of spanData.parts) {
              const { ax, ay, az, bx, by, bz, t0, t1 } = beam;
              const dx=bx-ax, dy=by-ay, rise=bz-az, span=Math.hypot(dx,dy);
              const yaw=-Math.atan2(dx,dy), first = counts.box, pitch = Math.atan2(rise,span);
              const cx = (ax+bx)*.5, cy = (ay+by)*.5, h = (az+bz)*.5, depth = Math.hypot(span,rise);
              if (!add('box',cx,cy,h+.64,.16,.28,depth+.08,yaw,0xb3b9b7,pitch)) continue;
              solids.walls.push(beam);
              // 护栏轴线在桥板外沿。缘石向内压住桥板，也接住柱脚外侧。
              if (bridge) add('box', cx + sign*Math.cos(yaw)*.045, cy + sign*Math.sin(yaw)*.045,
                h-.025,.27,.36,depth+.04,yaw,0x999992,pitch);
              // 接点归后一段，用同一截面的整数柱号避免两次浮点累加后重叠或漏柱。
              const station = bridge ? along : s.along + t0*s.len;
              const end = bridge ? (along += span) : s.along + t1*s.len;
              const stop = Math.ceil((end-inset)/spacing);
              for (let j = Math.ceil((station-inset)/spacing); j < stop; j++) {
                const u = (inset + j*spacing - station) / (end-station);
                add('box', ax + u*dx, ay + u*dy, az + u*rise + .32, .13,.65,
                  bridge ? .19 : .15, yaw, 0x828781);
              }
              bridgeData[first] = bridge ? 2 : 3;
              if (bridge) bridgeData.fill(1, first+1, counts.box);
              fixtures.road('box', (ax+bx)*.5, (ay+by)*.5, first, -1, counts.box-first);
            }
          }
        }
        if (clear) clearNext.add(s);
      }
      roadSigns(s);
      if (attr[4] && s.edge.lift) {
        // 桥面在路口也有厚度。窄一圈的箱梁跨过节点，和桥墩一起向桥下投影。
        const arcs = roadArcs(ground.roads, s), n = Math.ceil(s.len / 8);
        const rows = Array.from({ length: n + 1 }, (_, i) => i / n);
        addArcRows(rows, s, arcs, .055);
        let last;
        for (const t of rows) {
          const p = arcFrame(s, t, arcs, { h: ground.roadHeight(s, t) });
          if (last) {
            const dx = p.x - last.x, dy = p.y - last.y, dz = p.h - last.h, len = Math.hypot(dx, dy);
            const width = s.half * 2 + (s.edge.street ? -.8 : .9);
            add('box', (last.x + p.x) / 2, (last.y + p.y) / 2, (last.h + p.h) / 2 - .43,
              width, .58, Math.hypot(len, dz) + .05, -Math.atan2(dx, dy), 0x858681, Math.atan2(dz, len));
          }
          last = p;
        }
      }
      const spacing = attr[5] ? TUNNEL_SPACING : 24;
      const tube = attr[5] && tunnelSpan(ground.roads, s.edge);
      if (attr[4] || attr[5])
        for (let d = (spacing - ((s.along + (tube?.phase || 0)) % spacing)) % spacing; d < s.len; d += spacing) {
          if (tube && tube.skipStart && !s.i && !d) continue;
          const t = d / s.len, frame = arcFrame(s, t, roadArcs(ground.roads, s), roadFrame);
          const { x: px, y: py, nx, ny } = frame, yaw = -Math.atan2(ny, -nx);
          const z = ground.roadHeight(s, t);
          // 只放附近的：长隧道按整个查询范围放会超过实例上限，反而漏掉头顶的。
          if (attr[5]) { if (Math.hypot(px - x, py - y) < 560) add('tunnelLamp', px, py, z + 4.76, 0.55, 0.18, 1.8, yaw); }
          else {
            const half = s.half * .7, top = z - .4, bottom = Math.min(z - 2, ground.geo.base(px, py) - 1.5);
            if (!pierClear(ground,s,px,py,half,bottom,top)) continue;
            if (add('box', px, py, (top+bottom)*.5, half*2, top-bottom, .9, yaw, 0x8b8881)) {
              if (s.edge.lift) add('box', px, py, top - .43, 2 * half + 1.45, .66, 1.35, yaw, 0x98978e);
              const dx = nx*(half-.45), dy = ny*(half-.45);
              solids.walls.push({ ax:px-dx, ay:py-dy, bx:px+dx, by:py+dy, bottom, top, material:'concrete', radius:.45 });
            }
          }
        }
      if (++n % 4 === 0) yield;
    }
    // 按最终画出的护栏避让。桩可能正好落在相邻路段的护栏端点，不能只查本段。
    for (let i = 0; i < markers.length; i++) {
      if (i % 32 === 31) yield;
      if (id !== version) return;
      const { px, py, z, yaw } = markers[i];
      if (solids.onRail(px, py, z)) continue;
      if (add('marker', px, py, z - .03, .098, 1.22, .042, yaw))
        solids.prop('marker', counts.marker-1, px, py, z-.03, { radius:.075, top:z+1.24, material:'plastic', mass:4 });
    }
    const wallLimit = tier === 0 ? 750 : 3200;
    function wall(px, py, bottom, top, w, d, a, tint, foot, doorSide, kind, units, levels, corners) {
      const i = counts.walls;
      if (i >= wallLimit) return;
      if (corners) staging.walls.grades.set(corners,4*i);
      else staging.walls.grades.fill(bottom,4*i,4*i+4);
      wallData[i*2] = foot;
      wallData[i*2+1] = doorSide;
      styleData[i*3] = kind;
      styleData[i*3+1] = units;
      styleData[i*3+2] = levels;
      add('walls', px, py, (bottom+top)*.5, w, top-bottom, d, a, tint);
    }
    // 近海的工业楼按渔港配色。
    const shore = new Map();
    function coastal(px, py) {
      const k = Math.floor(px / 128) + ',' + Math.floor(py / 128);
      if (!shore.has(k)) shore.set(k, [0, 1, 2, 3, 4, 5, 6, 7].some((i) =>
        ground.geo.type(px + 170 * Math.cos(i * .785), py + 170 * Math.sin(i * .785)) === 0));
      return shore.get(k);
    }
    const architecture = { x, y, capital, tier, ground, add, wall, coastal, plots: new Map(), street: [], yard: [], trim: [], parking: parkedNext };
    yield* dressStreets(architecture);
    for (const row of nearFirst(x, y, tier === 0 ? 820 : 1850)) {
      if (id !== version) break;
      if (!row) { yield; continue; }
      const [px, py, w, d, a, , identity=px+py] = row;
      // 密集街区的墙批次可能在近楼范围内就满载。仍登记剩余的院树，避免在换格时截断。
      const full = counts.walls >= wallLimit;
      if (full) {
        if (Math.max(Math.abs(px-x), Math.abs(py-y)) > 256) break;
        if (++n % 32 === 0) yield;
        if (row[14] === false || Math.floor(identity) % 3 !== 0) continue;
      }
      // 整栋决定是否绘制细部，避免批次在半座门廊或爬梯处截断。
      architecture.detail = counts.box < boxLimit - 320;
      architecture.spareWall = counts.walls + 1 < wallLimit;
      homeX = px; homeY = py;
      // 多翼屋顶有共面部分，整栋按母楼中心排序，以保留各翼的原始先后关系。
      wingSector = row[10] === undefined ? undefined : buildingSector(row[10] - x, y - row[11], row[12] + row[13] + 2);
      const kind = drawBuilding(row, architecture, full);
      // 维克的院树随房屋定位，换地块时不改变树形和间距。
      const vikGardens = (px - vik[0]) ** 2 + (py - vik[1]) ** 2 < 1200 ** 2;
      const yardX = px - Math.sin(a) * d * 0.68,
        yardY = py + Math.cos(a) * d * 0.68;
      if (
        row[14] !== false && (kind === 1 || kind === 11) &&
        Math.hypot(px - x, py - y) < (vikGardens ? 950 : 380) &&
        (vikGardens || Math.floor(identity) % 3 === 0) &&
        !ground.roads.nearest(yardX, yardY, 6)
      ) {
        const crown = (vikGardens ? 4.6 : 3.7) + (identity % 5) * .55;
        planting.garden(yardX,yardY,ground.height(yardX,yardY),crown,crown*(vikGardens?1.14:.86),a,false,px,py,vikGardens);
        if (vikGardens && w > 7) {
          const tx = yardX + Math.cos(a) * w * .43, ty = yardY + Math.sin(a) * w * .43;
          if (!ground.roads.nearest(tx, ty, 5))
            planting.garden(tx,ty,ground.height(tx,ty),crown*.70,crown*.80,a+1.74,false,px,py,true);
        }
      }
      if (++n % 10 === 0) yield;
    }
    // 院内装饰按户使用剩余名额，不能挤掉带碰撞的栏杆或只画半截台阶。
    for (const parts of architecture.yard) {
      if (counts.box + parts.length > boxLimit) continue;
      for (const args of parts) add(...args);
    }
    // 杆上附件最后写，不能占用实体的名额。
    for (const { px, py, z, yaw, power, sign } of poleDetails) {
      if (counts.box + 3 > boxLimit) break;
      fixtures.accessory(px, py, counts.box);
      if (power) {
        add('box', px, py, z+6.72, 1.38, .10, .11, yaw, 0x626661);
        for (const side of [-.54,.54])
          add('box', px+side*Math.cos(yaw), py+side*Math.sin(yaw), z+6.86, .09,.19,.09,yaw,0x3b4647);
      } else {
        const u=px+sign*.215*Math.cos(yaw), v=py+sign*.215*Math.sin(yaw);
        add('box', u, v, z+.61, .34,.52,.39,yaw,0x384645);
        add('box', u, v, z+.91, .31,.10,.36,yaw,0x171e1e);
        add('box', u, v, z+.99, .38,.06,.43,yaw,0x58625e);
      }
    }
    boxCapacity = batches.box.instanceMatrix.count;
    for (const [px, py, z, yaw] of treePits) {
      if (counts.box >= boxCapacity) break;
      bridgeData[counts.box] = 5;
      add('box',px,py,z-.022,.72,.16,1.02,yaw,0x51483a);
    }
    for (const parts of architecture.trim) {
      if (counts.box + parts.length > boxCapacity) break;
      for (const args of parts) add(...args);
    }
    yield* planting.populate();
    if (id !== version) return;
    for (const [key, target] of Object.entries(staging)) {
      if (target.range.arrange(order, counts[key], target, wallData, styleData)) yield;
      if (id !== version) return;
    }
    for (const [key, mesh] of Object.entries(batches)) {
      const target = staging[key];
      if (!target) continue;
      [mesh.instanceMatrix.array, target.matrix] = [target.matrix, mesh.instanceMatrix.array];
      mesh.count = counts[key];
      mesh.visible = mesh.count > 0;
      uploadInstances(mesh.instanceMatrix, mesh.count);
      target.range.commit();
      if (mesh.instanceColor) {
        [mesh.instanceColor.array, target.color] = [target.color, mesh.instanceColor.array];
        uploadInstances(mesh.instanceColor, mesh.count);
      }
      if (target.style) {
        const attribute = mesh.geometry.getAttribute('roofStyle');
        [attribute.array, target.style] = [target.style, attribute.array];
        uploadInstances(attribute, mesh.count);
      }
    }
    [bridgePart.array, bridgeData] = [bridgeData, bridgePart.array];
    uploadInstances(bridgePart, counts.box);
    [warnSlot.array, warnData] = [warnData, warnSlot.array];
    uploadInstances(warnSlot, counts.warn);
    [uvSlot.array, slots] = [slots, uvSlot.array];
    uploadInstances(uvSlot, counts.board);
    [grades.array,staging.walls.grades]=[staging.walls.grades,grades.array];
    uploadInstances(grades, counts.walls);
    [wallInfo.array,wallData]=[wallData,wallInfo.array];
    uploadInstances(wallInfo, counts.walls);
    [wallStyle.array, styleData]=[styleData, wallStyle.array];
    uploadInstances(wallStyle, counts.walls);
    warnings.commit();
    signs.commit();
    fixtures.commit();
    ground.fixtures = solids.commit();
    treeLOD.commit(x, y, tier);
    ground.treeSolids = treeLOD.solids;
    parked.commit();
    ground.street = architecture.street;
    streetLamps = lampsNext;
    clearRails = clearNext;
    bridgeRows = bridges;
    curbs = curbsNext;
    railVersion = sampled;
    bx = x;
    by = y;
    revision++;
  }
  return {
    root,
    lamps: () => streetLamps,
    get revision() { return revision; },
    get hasBuildings() { return batches.walls.count > 0; },
    get hasWoodland() { return treeLOD.woodland; },
    update(x, y, ox, oy, tier) {
      // 自动换档期间保留覆盖较远的那组候选，等树木按实际车位渐隐后再缩小登记范围。
      tier = Math.ceil(climate.u.sceneryLevel?.value ?? tier);
      if (treeLOD.update(x, y)) revision++;
      // 车位按距离渐隐，不在第 2 层的城镇投影中。
      parked.update(x, y);
      const cx = Math.round(x / 192) * 192,
        cy = Math.round(y / 192) * 192,
        k = cx + ',' + cy + ',' + ground.geo.version + ',' + tier;
      if (k !== tag) {
        tag = k;
        jobs.add(build(cx, cy, ++version, tier), -1, 'objects', build);
      }
      fixtures.update(x, y, climate.u.sceneryLevel?.value ?? tier);
      if (ground.fixtures?.update()) revision++;
      if (root.position.x !== bx - ox || root.position.z !== oy - by) {
        root.position.set(bx - ox, 0, oy - by);
        root.updateMatrix();
      }
    },
  };
}
