import { TUNNEL_SPACING } from './road-tunnel.js';
import { junctionClearance, junctionEnd } from './road-junction.js';
import { roadJoinNormal, vergeHeight } from './road-section.js';
import { treeStands } from './tree-stands.js';
import { buildingMaterial, fittingMaterial } from './building-material.js';
import { roofGeometry, roofMaterial } from './house-roof.js';
import { drawBuilding } from './building-form.js';
import { dressStreets } from './streets.js';
import { decimate, parkedPlacements } from './parked-lod.js';
import { siteBoxes } from './site-solids.js';
import { treePlacements, treeModels } from './birch.js';
import { fadeScenery } from './camera-fade.js';
import { sunlitMaterial } from './sunlit-material.js';
import { farGeometry, loadCar } from '../fleet.js';
import { rivalMaterial } from '../game/rival-material.js';
import { SiteMesh } from './site-mesh.js';
import { WARNING, warningAtlas } from './road-signs.js';
import * as T from 'three';
import { houses as buildings, prepareSettlements } from './settlement-data.js';
import places from '../generated/places.js';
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
// 围栏桩和铁丝的顶上按同一个冬天量积一点雪。
function snowCapped(climate) {
  const material = new T.MeshLambertMaterial();
  material.onBeforeCompile = (s) => {
    s.uniforms.winter = climate.u.winter;
    s.vertexShader = 'varying float vCap;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCap=position.y;');
    s.fragmentShader = 'uniform float winter;varying float vCap;\n' + s.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.84,.88),winter*smoothstep(.40,.46,vCap));');
  };
  material.customProgramCacheKey = () => 'snowCapped';
  return material;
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
export function rail(ground, s, t, side) {
  if (s.edge.attr[5]) return false;
  // 渲染和碰撞以同一段护栏为单位；接近支路口时整段让出转弯空间。
  const count = Math.ceil(s.len / 12);
  const mid = (Math.min(count - 1, Math.floor(t * count)) + .5) / count;
  const x = s.x + s.dx * mid, y = s.y + s.dy * mid;
  const nx = -s.dy * side / s.len, ny = s.dx * side / s.len;
  if (!s.edge.attr[4] && ground.roadHeight(s, mid) -
      ground.geo.base(x + nx * (s.half + 4.5), y + ny * (s.half + 4.5)) <= 2.4) return false;
  const offset = s.half + .85;
  return junctionClearance(ground.roads, s, x + nx * offset, y + ny * offset) > .18 + .5 * s.len / count;
}
// 冰岛的路边桩：淡黄色扁桩，顶端斜切，靠顶一段白色反光片。
function stika() {
  const m = new SiteMesh();
  m.box(0, 0, 0, 1, .74, 1, 0xe0ad22);
  m.box(0, .74, 0, 1.04, .15, 1.06, 0xe6eaea);
  m.box(0, .89, 0, 1, .11, 1, 0xe0ad22);
  const g = m.geometry(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > .99) p.setY(i, 1 + p.getX(i) * .09);
  g.computeVertexNormals();
  return g;
}
function bends(s) {
  const segs = s.edge.segs;
  const a = segs[Math.max(0, s.i - 3)], b = segs[Math.min(segs.length - 1, s.i + 3)];
  const turn = Math.abs(Math.atan2(a.dx * b.dy - a.dy * b.dx, a.dx * b.dx + a.dy * b.dy));
  return turn / Math.max(60, b.along + b.len - a.along) > 1 / 420;
}
function signTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d'),
    names = new Map();
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  let cursor = 0;
  const keys = [];
  return {
    tex,
    slot(label, speed, ref = '') {
      const key = (speed ? '#' : ref) + label;
      if (names.has(key)) return names.get(key);
      const index = cursor++ % 64;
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
// 路边停的车：小模，进游戏后再下载
const parkedCars = ['yaris', 'camry', 'ev', 'cruiser', 'D', 'camper'];
const curbTones = [0xf1f2ef, 0xa9adb0, 0x54595e, 0x1b1d20, 0x7c1a1c, 0x23405f, 0xf1f2ef];
export function objects(scene, ground, jobs, climate) {
  jobs.add(prepareSettlements(ground), 1, 'settlements');
  const root = new T.Group();
  scene.add(root);
  const gates = [];
  let streetLamps = [];
  for (const [name, lat, lon] of towns) {
    const q = snapRoad(ground.roads, ...project(lat, lon));
    for (const dir of [-1, 1]) {
      for (const distance of [380, 397, 363, 415, 345]) {
        const [cx, cy, dx, dy] = ground.roads.ahead(q, dir, distance);
        const hit = ground.roads.nearest(cx, cy, 12);
        if (!hit) continue;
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
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\nif(!gl_FrontFacing) diffuseColor.rgb=vec3(.27,.30,.29);');
    s.vertexShader = 'attribute float signSlot;\n' + s.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n vMapUv=vec2((mod(signSlot,4.)+uv.x)/4.,1.-(floor(signSlot/4.)+1.-uv.y)/3.);');
  };
  plateMat.customProgramCacheKey = () => 'warning';
  const facade = new T.TextureLoader().load('./tex/facade-1.webp');
  facade.colorSpace = T.SRGBColorSpace;
  const walls = buildingMaterial(climate, facade);
  const wallBox = new T.BoxGeometry();
  const wallInfo = new T.InstancedBufferAttribute(new Float32Array(3200 * 2), 2);
  wallBox.setAttribute('buildingInfo',wallInfo);
  const wallStyle = new T.InstancedBufferAttribute(new Float32Array(3200 * 3), 3);
  wallBox.setAttribute('buildingStyle', wallStyle);
  const roofPaint = roofMaterial(climate);
  const trees = treeModels(climate);
  const batches = {};
  const curbPaint = rivalMaterial(climate);
  for (const [key, geometry, material, max] of [
    ...parkedCars.flatMap((id) => ['parked-', 'parkedlo-'].map((key) => [key + id, new T.BufferGeometry(), curbPaint, 60])),
    ...trees.batches,
    ['marker', marker, new T.MeshLambertMaterial({ vertexColors: true }), 2400],
    ['walls', wallBox, walls, 3200],
    ['roof', roofGeometry('gable'), roofPaint, 3200],
    ['hip', roofGeometry('hip'), roofPaint, 3200],
    ['flat', roofGeometry('flat'), roofPaint, 3200],
    ...Object.entries({ utility: 1800, mono: 1200, barrel: 420, glass: 600, tank: 320, spire: 80 })
      .map(([kind, limit]) => [kind, roofGeometry(kind), roofPaint, limit]),
    ['box', box, fittingMaterial(climate), 6000],
    ['fence', box, snowCapped(climate), 3600],
    ['tunnelLamp', box, new T.MeshBasicMaterial({color:0xffedc9}), 320],
    ['board', board, mat, 256],
    ['warn', plateBoard, plateMat, 96],
  ]) {
    const mesh = new T.InstancedMesh(geometry, material, max);
    mesh.count = 0;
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
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\nif(!gl_FrontFacing) diffuseColor.rgb=vec3(.27,.30,.29);');
    s.vertexShader =
      'attribute float signSlot;\n' +
      s.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n vMapUv=vec2((mod(signSlot,4.)+uv.x)/4.,1.-(floor(signSlot/4.)+1.-uv.y)/16.);',
      );
  };
  for (const material of new Set(Object.values(batches).map(mesh => mesh.material))) {
    if (!material.isMeshBasicMaterial) sunlitMaterial(material, climate, true, material === mat || material === plateMat ? '1.3' : material === batches.marker.material ? '(.6+4.*step(.55,diffuseColor.b))' : '');
    if (material !== curbPaint) fadeScenery(material);
  }
  for (const id of parkedCars) loadCar(id, '-dot').then((file) => jobs.add(farGeometry(file), -1, 'parked')).then(({ geometry }) => {
    batches['parked-' + id].geometry.dispose();
    batches['parked-' + id].geometry = geometry;
    batches['parkedlo-' + id].geometry.dispose();
    batches['parkedlo-' + id].geometry = decimate(geometry);
  }).catch(console.error);
  let revision = 0, version = 0,
    tag = '',
    bx = 0,
    by = 0;
  const temp = new T.Object3D(),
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
    };
  }
  const treeLOD = treePlacements(batches);
  const parked = parkedPlacements(batches, parkedCars);
  let slots = new Float32Array(uvSlot.count), warnData = new Float32Array(warnSlot.count), wallData = new Float32Array(wallInfo.array.length);
  let styleData = new Float32Array(wallStyle.array.length);
  function* build(x, y, id, tier) {
    const lampsNext = [];
    const counts = {};
    treeLOD.begin();
    parked.begin();
    for (const key of Object.keys(batches)) counts[key] = 0;
    function add(k, px, py, z, w, h, d, a, tint, pitch = 0, style = 0) {
      const lod = parked.groups[k] ? parked : treeLOD, group = lod.groups[k], i = counts[k];
      if (!group && i === batches[k].instanceMatrix.count) return;
      temp.position.set(px - x, z, y - py);
      temp.scale.set(w, h, d);
      temp.rotation.set(pitch, a, 0, 'YXZ');
      temp.updateMatrix();
      if (group) { lod.put(group, temp.matrix, color.setHex(tint)); return; }
      counts[k]++;
      const target = staging[k];
      temp.matrix.toArray(target.matrix, i * 16);
      if (target.color) color.setHex(tint).toArray(target.color, i * 3);
      if (target.style) target.style[i] = style;
      if (k === 'board') slots[i] = tint;
      if (k === 'warn') warnData[i] = tint;
    }
    const capital = Math.hypot(x - 358000, y - 407500) < 5900;
    const planting=treeStands(ground,x,y,tier,add);
    const vikGardens = Math.hypot(x - vik[0], y - vik[1]) < 1200;
    let n = 0;
    const roadside = {};
    function vergeAt(s, t, off, px, py) {
      ground.roadSection(s, t, Math.sign(off), roadside);
      return vergeHeight(roadside, Math.abs(off), ground.natural(px, py));
    }
    // 草场边的羊圈栏：木桩四米一根，三道铁丝；按路段决定哪一侧有、退多远。
    function sheepFence(s, a) {
      const near = tier === 0 ? 220 : 430;
      if (Math.hypot(s.x - x, s.y - y) > near + s.len) return;
      const ux = s.dx / s.len, uy = s.dy / s.len;
      for (const side of [-1, 1]) {
        const seed = (Math.imul(s.edge.id * 2 + (side > 0), 2654435761) >>> 0) / 4294967296;
        if (seed > .72) continue;
        const off = side * (s.half + 7 + 11 * ((seed * 13) % 1));
        const at = (d) => {
          const t = d / s.len, px = s.x + s.dx * t - uy * off, py = s.y + s.dy * t + ux * off;
          return [px, py, ground.height(px, py)];
        };
        for (let d = (4 - (s.along % 4)) % 4; d < s.len; d += 4) {
          const p = at(d), far = Math.hypot(p[0] - x, p[1] - y);
          const type = ground.geo.type(p[0], p[1]);
          if (far > near || type < 4 || type > 7 || junctionClearance(ground.roads, s, p[0], p[1]) < 4) continue;
          const other = ground.roads.nearest(p[0], p[1], 7);
          if (other) continue;
          add('fence', p[0], p[1], p[2] + .5, .1, 1.12, .1, -a, 0x74675a);
          if (far > near * .55) continue;
          const q = at(d + 4), rise = q[2] - p[2];
          for (const h of [.42, .72, 1.0])
            add('fence', (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2 + h, .014, .014, Math.hypot(4, rise),
              -Math.atan2(q[0] - p[0], q[1] - p[1]), 0x8b877d, Math.atan2(rise, 4));
        }
      }
    }
    // 一根杆一块牌，立在行车方向右侧；(ix, iy) 是来车的行驶方向。
    function post(q, meters, dir, ix, iy, kind) {
      const [cx, cy] = q, hit = ground.roads.nearest(cx, cy, 12);
      if (!hit) return;
      const off = hit.s.half + 1.7, px = cx + iy * off, py = cy - ix * off;
      if (junctionClearance(ground.roads, hit.s, px, py) < 1.2) return;
      const z = vergeAt(hit.s, hit.t, off, px, py);
      add('box', px, py, z + .9, .08, 1.9, .08, 0, 0x9b9f9c);
      add('warn', px - ix * .06, py - iy * .06, z + 2.1, 1.3, 1.3, 1, -Math.atan2(ix, iy), kind);
    }
    function roadSigns(s) {
      const e = s.edge, attr = e.attr;
      const single = attr[4] && s.half < 2.1;
      for (const [last, dir, node] of [[s.i === 0, -1, e.a], [s.i === e.segs.length - 1, 1, e.b]]) {
        if (!last) continue;
        const others = ground.roads.links[node].filter(([other]) => other !== e).map(([other]) => other);
        if (!others.length) continue;
        const end = { s, t: dir > 0 ? 1 : 0 };
        if ((single && !others.some((o) => o.attr[4])) || (attr[5] && !others.some((o) => o.attr[5]))) {
          const q = ground.roads.ahead(end, dir, single ? 90 : 55);
          const ix = -q[2], iy = -q[3];
          post(q, 0, dir, ix, iy, single ? WARNING.bridge : warnings.tunnel(attr[1] || attr[0], e.length));
          if (single) {
            // 桥头两侧的黄黑示警板。
            const [ex, ey, ux, uy] = ground.roads.ahead(end, dir, 1.5), h = ground.roadHeight(s, end.t);
            for (const side of [-1, 1]) {
              const px = ex - uy * side * (s.half + .75), py = ey + ux * side * (s.half + .75), yaw = -Math.atan2(ux, uy);
              add('box', px, py, h + .3, .08, .6, .08, yaw, 0x9b9f9c);
              add('warn', px, py, h + .85, .38, 1.05, 1, -Math.atan2(-ux, -uy), WARNING.hazard);
            }
          }
        } else {
          // 从铺装路拐进 F 路或砂石路的地方。
          const f = attr[0].startsWith('F') && others.every((o) => !o.attr[0].startsWith('F'));
          const g = !f && attr[2] && !e.highland && attr[0] && others.every((o) => !o.attr[2]);
          if (!f && !g) continue;
          const q = ground.roads.ahead(end, -dir, 28);
          post(q, 0, dir, q[2], q[3], f ? WARNING.froad : WARNING.gravel);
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
        const px = q[0] + iy * off, py = q[1] - ix * off, z = vergeAt(at.s, at.t, off, px, py);
        add('box', px, py, z + .8, .08, 1.7, .08, 0, 0x9b9f9c);
        add('warn', px - ix * .06, py - iy * .06, z + 1.9, 1.15, 1.15, 1, -Math.atan2(ix, iy), WARNING.ford);
      }
    }
    for (const gate of gates) {
      if (Math.abs(x - gate.x) > 950 || Math.abs(y - gate.y) > 950) continue;
      const { hit, ux, uy, x: px, y: py } = gate;
      const off = ((py-hit.y)*hit.s.dx - (px-hit.x)*hit.s.dy) / hit.s.len;
      const z = vergeAt(hit.s, hit.t, off, px, py);
      add('box', px, py, z + 1.05, 0.1, 2.1, 0.1, 0, 0x9b9f9c);
      add(
        'board',
        px,
        py,
        z + 2.12,
        3.7,
        0.92,
        1,
        -Math.atan2(ux, uy),
        signs.slot(gate.name, false, hit.s.edge.attr[0]),
      );
    }
    for (const s of ground.roads.segments(x, y, 950)) {
      if (id !== version) return;
      const { attr } = s.edge,
        ux = s.dx / s.len,
        uy = s.dy / s.len,
        a = Math.atan2(ux, uy);
      if (s.edge.street && Math.hypot(s.x - x, s.y - y) < (capital ? (tier ? 280 : 145) : 320)) {
        for (let along = (16 - (s.along % 16)) % 16; along < s.len; along += 16) {
          const k = Math.round((s.along + along) / 16),
            t = along / s.len,
            sign = k % 2 ? 1 : -1;
          const off = sign * (s.half + 1.16),
            px = s.x + s.dx * t - uy * off,
            py = s.y + s.dy * t + ux * off;
          // 横向街道的路肩有时穿过主街车道，交叉口内不放树、灯和停放车辆。
          const nearest = ground.roads.nearest(px, py, 8);
          if ((nearest && nearest.d < nearest.s.half + 0.35) || junctionClearance(ground.roads,s,px,py)<.65) continue;
          const z = ground.roadHeight(s, t) + 0.15;
          if (k % 3 === 0) {
            add('box', px, py, z + 2.3, 0.105, 4.6, 0.105, -a, 0x545955);
            lampsNext.push([px + uy * sign * .5, py - ux * sign * .5, z + 4.5]);
            add('box', px, py, z + 4.65, 0.48, 0.17, 0.34, -a, 0xaca999);
          } else {
            const height = 6.2 + (k % 5) * 0.54;
            planting.garden(px, py, z, height, height*.76, k, true);
          }
          if (k % 3 === 1 && s.len > 10 && t > 0.1 && t < 0.86) {
            const cx = px + uy * sign * 2,
              cy = py - ux * sign * 2;
            if (junctionClearance(ground.roads,s,cx,cy)<2.4) continue;
            const spin = Math.abs(Math.round(cx * 7 + cy * 13));
            add('parked-' + parkedCars[spin % parkedCars.length], cx, cy, z - .02, 1, 1, 1, Math.PI - a, curbTones[spin % curbTones.length]);
          }
        }
      }
      if (attr[0] && !attr[4] && !attr[5] && !s.edge.street) {
        const gap = bends(s) ? 25 : 50;
        for (let d = (gap - (s.along % gap)) % gap; d < s.len; d += gap) {
          for (const side of [-1, 1]) {
            const t = d / s.len,
              off = side * (s.half + .95),
              px = s.x + s.dx * t - uy * off,
              py = s.y + s.dy * t + ux * off;
            if (junctionClearance(ground.roads,s,px,py)<.35) continue;
            const z = vergeAt(s, t, off, px, py);
            add('marker', px, py, z - .03, 0.14, 1.22, 0.11, -a);
          }
        }
      }
      if (attr[0] && !attr[4] && !attr[5] && !s.edge.street && !s.edge.village && !s.edge.highland)
        sheepFence(s, a);
      if (attr[0] && !attr[5] && s.edge.length > 180 && s.along < 64) {
        const mouth = junctionEnd(ground.roads, s.edge, 1);
        const signAt = Math.max(16 + 1.5 * s.half, (mouth?.cut || 0) + s.half + 6);
        if (s.along <= signAt && signAt < s.along + s.len) {
          const t = (signAt - s.along) / s.len, off = -(s.half + 2.3);
          const px = s.x + s.dx*t - uy*off, py = s.y + s.dy*t + ux*off;
          if (junctionClearance(ground.roads, s, px, py) > 1.6) {
            const z = vergeAt(s, t, off, px, py), name = attr[1] || attr[0], speed = s.edge.id % 3 === 0;
            add('box', px, py, z + 1.05, .1, 2.1, .1, 0, 0x9b9f9c);
            add('board', px, py, z + 2.15, speed ? 2.8 : 3.3, speed ? .7 : .83, 1, -a,
              signs.slot(speed ? (attr[2] ? '80' : '90') : name, speed, attr[0]));
          }
        }
      }
      if (!attr[5]) {
        const left = [-uy, ux];
        for (const sign of [-1, 1]) {
          const count = Math.ceil(s.len / 12),
            off = (s.half + 0.85) * sign;
          for (let i = 0; i < count; i++) {
            const t = (i + 0.5) / count;
            if (!rail(ground, s, t, sign)) continue;
            const t0 = i / count, t1 = (i+1) / count;
            const start = i === 0 ? roadJoinNormal(ground.roads, s, false, left) : left;
            const end = i+1 === count ? roadJoinNormal(ground.roads, s, true, left) : left;
            const ax = s.x+s.dx*t0+start[0]*off, ay = s.y+s.dy*t0+start[1]*off;
            const bx = s.x+s.dx*t1+end[0]*off, by = s.y+s.dy*t1+end[1]*off;
            const az = vergeAt(s,t0,off,ax,ay), bz = vergeAt(s,t1,off,bx,by);
            const dx=bx-ax, dy=by-ay, rise=bz-az, span=Math.hypot(dx,dy);
            const yaw=-Math.atan2(dx,dy);
            add('box',(ax+bx)*.5,(ay+by)*.5,(az+bz)*.5+.64,.16,.28,Math.hypot(span,rise)+.08,
              yaw,0xb3b9b7,Math.atan2(rise,span));
            // 立柱按公路里程等距布置，弯道的几何细分不会把一排立柱挤在一起。
            const station = s.along+t0*s.len, length = s.len/count;
            for (let d = (6-(station%6))%6; d < length; d += 6) {
              const u=d/length;
              add('box',ax+u*dx,ay+u*dy,az+u*rise+.32,.13,.65,.15,yaw,0x828781);
            }
          }
        }
      }
      roadSigns(s);
      const spacing = attr[5] ? TUNNEL_SPACING : 24;
      if (attr[4] || attr[5])
        for (let d = (spacing - (s.along % spacing)) % spacing; d < s.len; d += spacing) {
          const t = d / s.len,
            px = s.x + s.dx * t,
            py = s.y + s.dy * t,
            z = ground.roadHeight(s, t);
          // 只放附近的：长隧道按整个查询范围放会超过实例上限，反而漏掉头顶的。
          if (attr[5]) { if (Math.hypot(px - x, py - y) < 560) add('tunnelLamp', px, py, z + 4.76, 0.55, 0.18, 1.8, -a); }
          else {
            const h = Math.max(2, z - ground.geo.base(px, py) + 1.5);
            add('box', px, py, z - h / 2, s.half * 1.4, h, 0.9, -a, 0x8b8881);
          }
        }
      if (++n % 4 === 0) yield;
    }
    const wallLimit = tier === 0 ? 750 : 3200;
    function wall(px, py, bottom, top, w, d, a, tint, foot, doorSide, kind, units, levels) {
      const i = counts.walls;
      if (i >= wallLimit) return;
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
    const architecture = { x, y, capital, tier, ground, add, wall, coastal, plots: new Map() };
    for (const row of buildings(x, y, tier === 0 ? 820 : 1850)) {
      if (id !== version || counts.walls >= wallLimit) break;
      const [px, py, w, d, a, , identity=px+py] = row;
      // 整栋决定是否绘制细部，避免批次在半座门廊或爬梯处截断。
      architecture.detail = counts.box < batches.box.instanceMatrix.count - 320;
      architecture.spareWall = counts.walls + 1 < wallLimit;
      const kind = drawBuilding(row, architecture);
      const yardX = px - Math.sin(a) * d * 0.68,
        yardY = py + Math.cos(a) * d * 0.68;
      if (
        row[14] !== false && (kind === 1 || kind === 11) &&
        Math.hypot(px - x, py - y) < (vikGardens ? 950 : 380) &&
        (vikGardens || Math.floor(identity) % 3 === 0) &&
        !ground.roads.nearest(yardX, yardY, 6)
      ) {
        const crown = (vikGardens ? 4.6 : 3.7) + (identity % 5) * .55;
        planting.garden(yardX,yardY,ground.height(yardX,yardY),crown,crown*(vikGardens?1.14:.86),a);
        if (vikGardens && tier && w > 7) {
          const tx = yardX + Math.cos(a) * w * .43, ty = yardY + Math.sin(a) * w * .43;
          if (!ground.roads.nearest(tx, ty, 5))
            planting.garden(tx,ty,ground.height(tx,ty),crown*.70,crown*.80,a+1.74);
        }
      }
      if (++n % 10 === 0) yield;
    }
    dressStreets(architecture);
    yield* planting.populate();
    if (id !== version) return;
    for (const [key, mesh] of Object.entries(batches)) {
      const target = staging[key];
      if (!target) continue;
      [mesh.instanceMatrix.array, target.matrix] = [target.matrix, mesh.instanceMatrix.array];
      mesh.count = counts[key];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        [mesh.instanceColor.array, target.color] = [target.color, mesh.instanceColor.array];
        mesh.instanceColor.needsUpdate = true;
      }
      if (target.style) {
        const attribute = mesh.geometry.getAttribute('roofStyle');
        [attribute.array, target.style] = [target.style, attribute.array];
        attribute.needsUpdate = true;
      }
    }
    [warnSlot.array, warnData] = [warnData, warnSlot.array];
    warnSlot.needsUpdate = true;
    [uvSlot.array, slots] = [slots, uvSlot.array];
    uvSlot.needsUpdate = true;
    [wallInfo.array,wallData]=[wallData,wallInfo.array];
    wallInfo.needsUpdate=true;
    [wallStyle.array, styleData]=[styleData, wallStyle.array];
    wallStyle.needsUpdate=true;
    treeLOD.commit(x, y, tier);
    parked.commit(x, y);
    streetLamps = lampsNext;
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
      if (treeLOD.update(x, y)) revision++;
      if (parked.update(x, y)) revision++;
      const cx = Math.round(x / 192) * 192,
        cy = Math.round(y / 192) * 192,
        k = cx + ',' + cy + ',' + ground.geo.version + ',' + tier;
      if (k !== tag) {
        tag = k;
        jobs.add(build(cx, cy, ++version, tier), -1, 'objects', build);
      }
      root.position.set(bx - ox, 0, oy - by);
    },
  };
}
