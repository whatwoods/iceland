// 实岛格界回归。生成器、实例上限和公路网全部走正式代码，省去贴图解码和 GPU。
// node tools/town-stream-check.mjs [--wide] [--moving]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { world, objects } from './drive/island.mjs';
const { streetSlots } = await import('../src/world/streets.js');
import { arcFrame, roadArcs } from '../src/world/road-arc.js';
import { junctionStation } from '../src/world/road-junction.js';
const { portalWalls } = await import('../src/world/road-tunnel.js');
const { pavement } = await import('../src/world/pavement.js');
const { parkedCars } = await import('../src/world/settlement-parking.js');
const { loadCar } = await import('../src/fleet.js');
const { ground, roads, focus } = await world();
const wide = process.argv.includes('--wide');
const moving = process.argv.includes('--moving');
const jobs = {
  add(work, _priority, kind) {
    if (!['objects', 'generate', 'parked'].includes(kind)) return Promise.resolve();
    let step;
    do step = work.next(); while (!step.done);
    return Promise.resolve(step.value);
  },
};
globalThis.fetch = async p => new Response(fs.readFileSync(new URL('../public/' + p, import.meta.url)));
T.TextureLoader.prototype.load = () => new T.Texture();
const ctx = new Proxy({}, { get: (obj, k) => obj[k] ?? (() => ctx) });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
const climate = { u: { detailLevel: { value: 0 } } };
const town = objects.objects(new T.Scene(), ground, jobs, climate);
await Promise.all(parkedCars.map(id => loadCar(id, '-dot')));
await new Promise(r => setImmediate(r));
const road = pavement(new T.Scene(), ground, jobs, climate);
const results = { crossings: 0, close: {}, moved: {}, capacity: 0, walks: 0 };
const samples = [];
const kinds = new Map([[0x545955, 'lamp'], [0xaca999, 'lamp'], [0xb3b9b7, 'rail'], [0x828781, 'post'], [0x9b9f9c, 'sign']]);
function readBatch(x, y, crossing, radius = 160) {
  const data = [];
  for (const m of town.root.children) {
    assert.equal(m.visible, m.count > 0, '地物批次可见性应与实例数一致');
    if (!m.visible) continue;
    assert.deepEqual(m.instanceMatrix.updateRanges, [{ start: 0, count: 16 * m.count }], '只更新本批实例');
    const g = m.geometry.attributes;
    const name = g.buildingInfo ? 'wall' : g.roofStyle ? 'roof' : g.treeSurface ? 'tree' : g.signSlot ? 'board'
      : m.material.isMeshBasicMaterial ? 'tunnel' : m.geometry.type === 'BoxGeometry' ? 'box' : m.instanceColor ? 'parked' : 'marker';
    if (!!crossing !== (name === 'tree' || name === 'parked')) continue;
    if (name === 'box' && m.count === m.instanceMatrix.count) results.capacity++;
    for (let i = 0; i < m.count; i++) {
      const mtx = m.instanceMatrix.array, b = i * 16;
      const px = x + mtx[b + 12], py = y - mtx[b + 14];
      if (Math.abs(px - x) > radius || Math.abs(py - y) > radius) continue;
      if (crossing) {
        const distance = Math.hypot(crossing.x - px, crossing.y - py);
        const reach = g.treeReach?.getX(i);
        if (distance >= 55 || (reach && distance >= reach)) continue;
      }
      const tint = m.instanceColor && new T.Color().fromArray(m.instanceColor.array, i * 3).getHex();
      const slot = g.signSlot?.getX(i);
      const k = name === 'box' ? kinds.get(tint) ?? 'detail' : slot >= streetSlots ? 'shop' : name;
      data.push({ k, slot, tint, x: px, y: py, z: mtx[b + 13], w: Math.hypot(mtx[b], mtx[b + 2]), h: Math.abs(mtx[b + 5]),
        d: Math.hypot(mtx[b + 8], mtx[b + 10]), side: g.buildingInfo?.getY(i), foot: g.buildingInfo?.getX(i) });
    }
  }
  return data;
}

function equals(t, p) {
  return p.k === t.k && p.slot === t.slot && p.tint === t.tint && Math.abs(p.x - t.x) < .001 && Math.abs(p.y - t.y) < .001 &&
    Math.abs(p.z - t.z) < .05 && Math.abs(p.w - t.w) < .02 && Math.abs(p.h - t.h) < .05 &&
    Math.abs(p.d - t.d) < .02 && p.side === t.side;
}
const crossings = new Map();
function pointsAt(x, y, vertical) {
  const key = [x,y,vertical].join(',');
  if (crossings.has(key)) return crossings.get(key);
  const points = [];
  for (const s of roads.segments(x, y, 150)) {
    const t = vertical ? (x - s.x) / s.dx : (y - s.y) / s.dy;
    if (!(t >= 0 && t <= 1)) continue;
    const px = s.x + s.dx * t, py = s.y + s.dy * t;
    if (Math.abs(px - x) > 96 || Math.abs(py - y) > 96) continue;
    points.push({ x: px, y: py, road: s.edge.id });
  }
  crossings.set(key, points);
  return points;
}

function inspect(x, y, tier) {
  town.update(x, y, x, y, tier);
  const result = { x, y, data: readBatch(x, y), dynamic: new Map() };
  // 树和停放车辆按车距淡出。把车移到实际道路穿越格界的位置比较两批，保留同一地块。
  // 若从两格中心各拍一次，会把镜头本身移动的 192 米也记作物件消失。
  const offset = v => Math.max(-95.999, Math.min(95.999, v));
  let lastX = x, lastY = y;
  for (const [dx,dy] of [[96,0],[0,96],[-96,0],[0,-96]]) {
    for (const q of pointsAt(x+dx, y+dy, !!dx)) {
      const ax = x+offset(q.x-x), ay = y+offset(q.y-y);
      // 连续行驶，以免把一次移过 32 米判成传送，清空落点周围的停车位。
      const n = Math.max(1, Math.ceil(Math.hypot(ax-lastX, ay-lastY) / 30));
      for (let i=1;i<=n;i++) town.update(lastX + (ax-lastX)*i/n, lastY + (ay-lastY)*i/n, x, y, tier);
      lastX=ax;
      lastY=ay;
      result.dynamic.set(q, readBatch(x,y,q));
    }
  }
  return result;
}
// 主镜头转一圈后再画近影。每次剔除之后都应恢复完整的实例和索引范围。
function checkBuildingViews(x, y) {
  town.root.updateMatrixWorld();
  const matrix = new T.Matrix4(), frustum = new T.Frustum(), box = new T.Box3();
  const camera = new T.PerspectiveCamera(52, 1.9, .22, 62000), light = new T.OrthographicCamera(-34, 34, 34, -34, .25, 200);
  camera.position.set(0, ground.height(x, y) + 2.5, 0);
  light.position.copy(camera.position).add(new T.Vector3(53, 60, 41));
  light.lookAt(camera.position);
  let skipped = 0, split = 0;
  for (const eye of [camera, light]) for (let i = 0; i < (eye === camera ? 8 : 1); i++) {
    if (eye === camera) eye.rotation.y = i * Math.PI / 4;
    eye.updateMatrixWorld();
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
    for (const mesh of town.root.children) {
      const g = mesh.geometry, a = g.attributes;
      if (!mesh.visible || !(a.buildingInfo || a.roofStyle || a.fixtureCut)) continue;
      const count = mesh.count, drawn = new Uint8Array(count);
      const attributes = () => [mesh.instanceMatrix, mesh.instanceColor, a.roofStyle, a.buildingInfo, a.buildingStyle,
        a.fixtureCut, a.bridgePart, a.signSlot].filter(Boolean);
      const buffers = attributes();
      let calls = 0;
      const renderer = {
        renderBufferDirect() {
          const first = (mesh.instanceMatrix.offset || 0) / 16;
          assert.ok(first + mesh.count <= count);
          if (++calls === 2) split++;
          assert.ok(calls <= 2);
          for (const [i, attr] of attributes().entries()) {
            assert.equal((attr.offset || 0) / attr.itemSize, first);
            assert.equal(attr.data || attr, buffers[i]);
            assert.equal(attr.normalized, buffers[i].normalized);
          }
          for (let j = first; j < first + mesh.count; j++) assert.equal(drawn[j]++, 0);
        },
      };
      if (eye === camera) mesh.onBeforeRender(renderer, null, eye, g, mesh.material);
      else mesh.onBeforeShadow(renderer, mesh, camera, light);
      if (a.buildingInfo || a.bridgePart) assert.equal(g.drawRange.count, eye === camera ? 18 : Infinity);
      renderer.renderBufferDirect();
      if (eye === camera) mesh.onAfterRender(renderer, null, eye, g, mesh.material);
      else mesh.onAfterShadow(renderer, mesh, camera, light);
      for (const [i, attr] of attributes().entries()) assert.equal(attr, buffers[i]);
      assert.equal(mesh.count, count);
      if (!g.boundingBox) g.computeBoundingBox();
      for (let j = 0; j < count; j++) if (!drawn[j]) {
        mesh.getMatrixAt(j, matrix);
        matrix.premultiply(mesh.matrixWorld);
        assert.ok(!frustum.intersectsBox(box.copy(g.boundingBox).applyMatrix4(matrix)), '裁掉了视野内的建筑');
        skipped++;
      }
      assert.equal(g.drawRange.count, Infinity);
    }
  }
  assert.ok(skipped > 0 && split > 0);
}
function checkSeam(a, b, tier) {
  const points = pointsAt((a.x + b.x) / 2, (a.y + b.y) / 2, a.x !== b.x);
  results.crossings += points.length;
  function compare(p, other, q) {
    results.close[p.k] = (results.close[p.k] || 0) + 1;
    if (other.some(t => equals(t, p))) return;
    results.moved[p.k] = (results.moved[p.k] || 0) + 1;
    if (samples.length < 6) samples.push({ tier, road: q.road, ...p });
  }
  for (const [from, to] of [[a, b], [b, a]]) {
    for (const p of from.data) {
      const radius = p.k === 'detail' ? 36 : 55;
      const q = points.find(t => (t.x - p.x) ** 2 + (t.y - p.y) ** 2 < radius ** 2);
      if (q) compare(p, to.data, q);
    }
    for (const q of points) for (const p of from.dynamic.get(q)) compare(p, to.dynamic.get(q), q);
  }
}
for (const [px, py, columns, rows] of [
  [357312, 407424, wide ? 4 : 2, wide ? 4 : 2],
  [357312, 407808, 2, 2],
  [497664, 321984, 2, 2], // 雷尼斯海滩停车场
  [335232, 389760, 2, 2], // 41 号双幅路
  [361152, 451008, 2, 2], // Borgarnes 1 号公路桥
  [726144, 509760, 2, 2], // Fáskrúðsfjarðargöng 洞口
]) {
  await focus(px, py);
  for (const tier of [0, 2]) {
    const rowsSeen = [];
    for (let j = 0; j < rows; j++) {
      rowsSeen[j] = [];
      for (let i = 0; i < columns; i++) {
        if (moving) await focus(px + i * 192, py + j * 192);
        const p = inspect(px + i * 192, py + j * 192, tier);
        if (!i && !j && px === 357312 && py === 407424) checkBuildingViews(px, py);
        if (i) checkSeam(rowsSeen[j][i - 1], p, tier);
        if (j) checkSeam(rowsSeen[j - 1][i], p, tier);
        rowsSeen[j][i] = p;
      }
    }
  }
}

// Kópavogur 采集边缘的两栋独宅朝向相反，北侧门槛会埋进坡里。
if (wide) {
  const { default: yards } = await import('../src/generated/landuse.js');
  const { fillTownGround } = await import('../src/world/meadow-ground.js');
  ground.geo.townLand = new Uint8Array(yards.areas.reduce((n, [, , w, h]) => n + w * h / 4, 0));
  fillTownGround(ground.geo.townLand, 0);
  const x = 358464, y = 403584;
  await focus(x, y);
  for (const tier of [0, 2]) {
    town.update(x, y, x, y, tier);
    const batch = readBatch(x, y);
    for (const [px, py, side] of [[358500, 403705, 2], [358487, 403735, 0]]) {
      const wall = batch.find(v => v.k === 'wall' && v.x === px && v.y === py);
      assert.equal(wall.side, side);
      const sill = wall.z - wall.h * .5 + wall.foot;
      const landing = batch.find(v => v.k === 'detail' && Math.abs(v.x - px) < .6 &&
        Math.abs(py - v.y - wall.d * .5) < .7 && Math.abs(v.z + v.h * .5 - sill) < .05);
      assert.ok(landing, '平台须接上门槛');
      const h = ground.height(landing.x, landing.y);
      assert.ok(landing.z - landing.h * .5 < h && landing.z + landing.h * .5 > h, '平台须接地');
      assert.ok(!ground.street.some(v => Math.hypot(v.x - landing.x, v.y - landing.y) < 3), '院内踏步不能阻挡通行');
    }
    town.update(x + 192, y + 192, x + 192, y + 192, tier);
    const next = readBatch(x + 192, y + 192, undefined, 180);
    const house = next.find(v => v.k === 'wall' && v.x === 358487 && v.y === 403735);
    assert.equal(house.side, 0, '移出门廊加载范围时门窗不能换面');
  }
}
// 1027 的格界在 Freyjugata，上次从街心驶过时会切掉两侧 15 厘米高的人行道。
const x = 357504, y = 407434;
await focus(x, y);
const q = roads.nearest(x, y, 10);
assert.equal(q.s.edge.id, 1027);
const s = q.s;
for (const tier of [0, 2]) for (const delta of [-.4, .4]) {
  climate.u.detailLevel.value = tier;
  road.update(x + delta, y, x, y, ground.roadHeight(s, q.t), 0);
  const { mesh } = road, { position: pos, section } = mesh.geometry.attributes;
  for (const side of [-1, 1]) {
    const off = side * (s.half + .84);
    const a = q.x - s.dy / s.len * off - x - mesh.position.x;
    const b = y - q.y - s.dx / s.len * off - mesh.position.z;
    let hit = false;
    const idx = mesh.geometry.index.array;
    for (let i = 0; i < idx.length; i += 3) {
      const k = idx[i], j = idx[i + 1], l = idx[i + 2];
      if (section.getZ(k) !== -1) continue;
      const dx = a - pos.getX(k), dy = b - pos.getZ(k);
      if (Math.abs(dx) + Math.abs(dy) > 32) continue;
      const ux = pos.getX(j) - pos.getX(k), uy = pos.getZ(j) - pos.getZ(k);
      const vx = pos.getX(l) - pos.getX(k), vy = pos.getZ(l) - pos.getZ(k);
      const det = ux * vy - uy * vx;
      if (Math.abs(det) < .000001) continue;
      const u = (dx * vy - dy * vx) / det, v = (ux * dy - uy * dx) / det;
      if (u >= 0 && v >= 0 && u + v <= 1) { hit = true; break; }
    }
    if (hit) results.walks++;
  }
}
// 把每条隧道的首尾段单独送入正式铺装生成器，保留路口裁剪、方向和坡度。
if (wide) {
  climate.u.detailLevel.value = 0;
  const local = Object.create(ground), subset = Object.create(roads);
  let selection;
  subset.segments = (x, y, r) => r >= 1250 ? selection : roads.segments(x, y, r);
  local.roads = subset;
  const fixture = pavement(new T.Scene(), local, jobs, climate);
  const point = new T.Vector3(), contact = new T.Vector3(), tri = new T.Triangle();
  let mouths = 0, internal = 0, shared = 0, probes = 0, clearance = Infinity, wallGap = Infinity;
  for (const e of roads.edges) if (e.attr[5]) {
    for (const s of new Set([e.segs[0], e.segs.at(-1)])) {
      selection = [s];
      fixture.navigate(null);
      fixture.update(s.x, s.y, s.x, s.y, 0, 0);
      const { index, attributes } = fixture.mesh.geometry;
      const { position: p, section } = attributes;
      const lining = new Set(), edges = [];
      for (const node of [s.i === 0 && e.a, s.i + 1 === e.segs.length && e.b]) {
        if (node === false) continue;
        const links = roads.links[node].filter(([other]) => other !== e);
        if (links.some(([other]) => other.attr[5])) internal++;
        else edges.push(roads.links[node]);
      }
      const key = i => p.getX(i) + ',' + p.getY(i) + ',' + p.getZ(i);
      let corners = 0, joins = 0;
      for (let i = 0; i < section.count; i++) {
        const kind = section.getZ(i);
        if (kind >= 3 && kind < 3.02) lining.add(key(i));
        if (Math.abs(kind - 2.48) < .001) corners++;
        if (kind === 2 && lining.has(key(i))) joins++;
      }
      assert.equal(corners, 40 * edges.length, '挡墙压顶 ' + e.id);
      assert.equal(joins, 11 * edges.length, '外拱与衬砌 ' + e.id);
      mouths += edges.length;
      shared += joins;
      const ox = Math.round(s.x / 256) * 256, oy = Math.round(s.y / 256) * 256;
      const walls = [];
      portalWalls(local, s, s.x, s.y, s.len, (x, y, bx, by, foot, top, material, r = .1) => {
        assert(top > foot && material === 'concrete');
        walls.push({ x, y, dx:bx-x, dy:by-y, foot, top, r });
      });
      assert.equal(walls.filter(w=>w.r===.25).length, edges.length * 2, '隧道外拱碰撞数量');
      for (let i = 0; i < p.count; i++) {
        if (Math.abs(section.getZ(i) - 2.48) > .001 || Math.abs(p.getY(i) - p.getY(i-1)) > .001) continue;
        const wx = ox + p.getX(i), wy = oy - p.getZ(i);
        assert(walls.some(w => Math.min(Math.hypot(wx-w.x, wy-w.y), Math.hypot(wx-w.x-w.dx, wy-w.y-w.dy)) < .005 &&
          Math.abs(w.top - (p.getY(i)+.215)) < .25), '翼墙碰撞偏离模型 ' + e.id);
      }
      // 并排下穿时，相邻洞口的翼墙或覆土也可能横穿车道。沿弯道跨过短段继续查到翼墙以外。
      for (const links of edges) {
        const center = junctionStation({ edge: links[0][0], dir: links[0][1] }, 0);
        const { x, y } = center;
        selection = [...roads.segments(x, y, 40)].filter(q =>
          q.edge.attr[5] && Math.hypot(q.x - x, q.y - y) <= q.len + 40);
        fixture.navigate(null);
        fixture.update(x, y, x, y, 0, 0);
        const { index, attributes: { position: p, section } } = fixture.mesh.geometry;
        const ox = x + fixture.mesh.position.x, oy = y - fixture.mesh.position.z;
        const walls = [];
        for (const q of selection) portalWalls(local, q, x, y, 32, (ax, ay, bx, by, foot, top, material, r = .1) =>
          walls.push({ x: ax, y: ay, dx: bx-ax, dy: by-ay, foot, top, r }));
        for (const [road, dir] of links) for (let d = 0; d < Math.min(19, road.length); d += .32) {
          const { s: arm, t } = junctionStation({ edge: road, dir }, d);
          const loc = arcFrame(arm, t, roadArcs(roads, arm), {});
          const h = ground.roadHeight(arm, t);
          for (const lift of [.36, 1.3, 2.1]) {
            probes++;
            point.set(loc.x - ox, h + lift, oy - loc.y);
            for (let i = 0; i < index.count; i += 3) {
              const a = index.getX(i);
              if (section.getZ(a) < 2) continue;
              tri.setFromAttributeAndIndices(p, a, index.getX(i + 1), index.getX(i + 2));
              const distance = tri.closestPointToPoint(point, contact).distanceTo(point);
              clearance = Math.min(clearance, distance);
            }
            for (const w of walls) {
              if (point.y < w.foot || point.y > w.top) continue;
              const x = point.x + ox - w.x, z = oy - point.z - w.y;
              const t = Math.max(0, Math.min(1, (x*w.dx+z*w.dy)/(w.dx*w.dx+w.dy*w.dy)));
              wallGap = Math.min(wallGap, Math.hypot(x-t*w.dx, z-t*w.dy) - w.r);
            }
            assert.ok(wallGap > 1.9, '翼墙占用车道 ' + e.id);
            assert.ok(clearance > 1.9, '洞口净空 ' + e.id + ' → ' + road.id);
          }
        }
      }
    }
  }
  results.portals = { mouths, internal, shared, probes, clearance, wallGap };
  assert.ok(mouths && internal && probes);
}
console.log(JSON.stringify({ results, samples }));
assert.equal(results.walks, 8);
for (const name of ['wall', 'roof', 'lamp', 'tree', 'rail', 'post', 'marker', 'shop', 'board', 'tunnel', 'parked'])
  assert.ok(results.close[name], 'missing sample ' + name);
assert.equal(results.capacity, 0);
assert.deepEqual(results.moved, {});
