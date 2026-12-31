// node tools/drive/roadside-props.mjs
// 读取实际路边实例，覆盖树木、庭院、车位、房屋和护栏。此处只看几何，贴图和阴影另测。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { world, motion, OX, OY, project, objects, events, buildCourse, coursePoint } from './island.mjs';
import { Jobs } from '../../src/world/jobs.js';
import { loadCar } from '../../src/fleet.js';
const { parkedCars } = await import('../../src/world/settlement-parking.js');
const { houses } = await import('../../src/world/settlement-data.js');
const { nearGround } = await import('../../src/world/near-ground.js');

const island = await world(), { ground, roads } = island;
const jobs = new Jobs(), climate = { u: { winter: { value: 0 }, wetness: { value: 0 }, daylight: { value: 1 } } };
nearGround(new Scene(), ground, climate, new Jobs());
// 仅把浏览器请求映射到同一份本地停车模型，正常走车身解码和远档简化。
const oldFetch = globalThis.fetch;
try {
  globalThis.fetch = async url => new Response(readFileSync(new URL('../../public/' + url, import.meta.url)));
  await Promise.all(parkedCars.map(id => loadCar(id, '-dot')));
} finally {
  globalThis.fetch = oldFetch;
}
document.createElementNS = () => document.createElement('img');
const enqueue = jobs.add.bind(jobs);
jobs.add = (g, priority, label, owner) =>
  label === 'treeAtlas' ? Promise.resolve() : enqueue(g, priority, label, owner);
const model = objects.objects(new Scene(), ground, jobs, climate);
function drain() { while (jobs.queue.length) jobs.run(1e6); }
await new Promise(resolve => setImmediate(resolve));
drain();
await new Promise(resolve => setImmediate(resolve));

const bend = roads.edges[14754].segs[9];
const narrow = roads.edges[11487].segs[0];
const stations = [
  ['城市干道', ...project(64.106489, -21.904278)],
  ['弯道护栏', bend.x, bend.y],
  ['单车道桥', narrow.x, narrow.y],
  ['海湾桥头', ...project(65.892569, -22.852459)],
  ['冰川河岸', ...project(63.940209, -17.369670)],
  ['南岸牧场', ...project(63.523695, -19.544190)],
  ['road-06', 300], ['road-06', 1313], ['road-08', 60], ['cross-05', 200],
  ['市区', ...project(64.145, -21.94)], ['街区', ...project(64.14, -21.934)],
  ['维克', ...project(63.419, -19.01)], ['阿库雷里', ...project(65.683, -18.09)],
  ['雷尼斯', 497749, 322124],
];

function placements(x, y, ox, oy) {
  const list = { trees: [], walls: [], parked: [], rails: [], supports: [], signs: [], markers: [], lamps: [], fences: [], wires: [] };
  for (const m of model.root.children) {
    if (!m.isInstancedMesh || !m.visible || !m.count) continue;
    const attrs = m.geometry.attributes, a = m.instanceMatrix.array;
    for (let i = 0; i < m.count; i++) {
      const k = i * 16, px = a[k+12] + model.root.position.x + ox, py = oy - a[k+14] - model.root.position.z;
      if (Math.hypot(px - x, py - y) > 90) continue;
      const size = j => Math.hypot(a[k+j], a[k+j+1], a[k+j+2]), w = size(0), h = size(4);
      const box = (width, height) => Math.abs(w - width) < .0005 && Math.abs(h - height) < .0005;
      const kind = attrs.treeSurface ? 'trees' : attrs.buildingInfo ? 'walls' : attrs.signSlot ? 'signs'
        : attrs.bodyPaint ? 'parked' : box(.16, .28) ? 'rails' : box(.105, 4.6) || box(.15, 8.1) ? 'lamps'
          : box(.1, 1.12) ? 'fences' : box(.014, .014) ? 'wires'
            : box(.14, 1.22) ? 'markers' : attrs.bridgePart?.getX(i) && h > .45 ? 'supports' : null;
      if (!kind) continue;
      if (kind === 'supports') assert(m.castShadow && m.receiveShadow && attrs.fixtureCut.getX(i) === 0);
      const row = { x: px, y: py, dx: a[k+8], dy: -a[k+10] };
      if (kind === 'parked') {
        // 33–48 米内同一辆车使用互补的两档模型。核实姿态和覆盖率后才允许合并。
        const mask = attrs.roadSignal.getY(i);
        assert.ok(mask && Math.abs(mask) <= 1);
        const other = list.parked.find(p => p.x === px && p.y === py);
        row.mask = mask;
        row.matrix = a.slice(k, k+16);
        row.cover = mask < 0 ? 1+mask : mask;
        if (other) {
          assert.ok(!other.pair && other.mask === -mask, '停放车辆两档像素没有互补');
          assert.deepEqual(other.matrix, row.matrix, '停放车辆两档姿态不一致');
          other.pair = true;
          other.cover += row.cover;
          totals.pairs++;
          continue;
        }
      }
      list[kind].push(row);
    }
  }
  return list;
}
const totals = { pairs: 0, buildings: 0, rails: 0, parked: 0, trees: 0, signs: 0, markers: 0, lamps: 0 };
for (const [tag, a, b] of stations) {
  const event = events.events.find(e => e.id === tag);
  const { x, y } = event ? coursePoint(buildCourse(roads, event), a) : { x: a, y: b };
  await island.focus(x, y);
  const ox = Math.round(x / 1024) * 1024, oy = Math.round(y / 1024) * 1024;
  model.update(x, y, ox, oy, 2);
  drain();
  model.update(x, y, ox, oy, 2);
  const visual = placements(x, y, ox, oy);
  if (tag === '城市干道') assert(visual.lamps.length >= 4, '干道路段有连续照明');
  const car = motion(ground, 'D');
  car.reset(x, y, 0);
  car.solids();
  const near = (rows, cx, cy, tol = .002) => rows.find(v => Math.hypot(cx - v.x, cy - v.y) < tol);
  // 海湾桥头的百米格仍是草场，水深为零的桩也可能落在画面里的海面上。
  const fence = car.set.props.map(p => p.fixture).filter(f => f?.kind === 'fence');
  for (const p of visual.fences) assert(near(fence, p.x, p.y), tag + ' 木桩缺碰撞');
  for (const f of fence) {
    if (Math.hypot(f.x-x, f.y-y) > 90) continue;
    assert(near(visual.fences, f.x, f.y), tag + ' 缺木桩');
    assert.equal(ground.geo.waterDepth(f.x, f.y), 0, tag + ' 桩在水中');
    assert(f.z >= 5 || ground.geo.coastDistance(f.x, f.y) >= 0, tag + ' 桩在海中');
    if (!f.wire || Math.hypot(f.wire[0]-x, f.wire[1]-y) > 90) continue;
    const [qx, qy] = f.wire;
    assert(near(visual.fences, qx, qy), tag + ' 铁丝末端缺桩');
    const mx = (f.x+qx)/2, my = (f.y+qy)/2;
    assert.equal(ground.geo.waterDepth(mx, my), 0, tag + ' 铁丝跨水');
    assert.equal(visual.wires.filter(w => Math.hypot(w.x-mx, w.y-my) < .002).length, 3, tag + ' 铁丝与碰撞错位');
  }
  if (tag === '南岸牧场') assert(visual.fences.length > 40 && visual.wires.length > 90, '牧场围栏缺失');
  const walls = new Set(car.set.walls);
  function box(cx, cy, w, d, c, s, material) {
    const corners = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([u, v]) =>
      [cx + w * u * c - d * v * s, cy + w * u * s + d * v * c]);
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = corners[i], [bx, by] = corners[(i + 1) % 4];
      const face = car.set.walls.find(f => f.material === material &&
        Math.hypot(f.x0 + OX - ax, OY - f.z0 - ay, f.x1 + OX - bx, OY - f.z1 - by) < .002);
      assert(face, [tag, material, cx, cy].join(' '));
      walls.delete(face);
    }
  }
  // 房屋主体有时按楼翼分割，基础墙必须在占地范围内找到。景点独立立面不在这批实例里。
  for (const [cx, cy, w, d, angle] of houses(x, y, 140)) {
    if (Math.hypot(cx - x, cy - y) > 90) continue;
    assert(near(visual.walls, cx, cy, Math.min(w, d) * .2), [tag, '缺房屋', cx, cy].join(' '));
    box(cx, cy, w * .46, d * .46, Math.cos(angle), Math.sin(angle), 'concrete');
    totals.buildings++;
  }
  const parked = (ground.parked || []).filter(v => Math.hypot(v.x - x, v.y - y) <= 90);
  assert.equal(visual.parked.length, parked.length, tag + ' 车库实例未同步');
  for (const v of parked) {
    const rendered = near(visual.parked, v.x, v.y);
    assert(rendered, tag + ' 停车位缺实例');
    assert.ok(Math.abs(rendered.cover - v.cover) < 1e-6, tag + ' 车位覆盖率未同步');
    assert.equal(!!rendered.pair, v.detail > 0 && v.detail < 1, tag + ' 车位换档漏画');
    box(v.x, v.y, v.length * .49, v.width * .46, v.ux, v.uy, 'car');
    totals.parked++;
  }
  // 逐段比对实际护栏中点和方向。靠采样圆周边界的停放车辆另按车心归属。
  const remaining = new Set(visual.rails);
  for (const w of walls) {
    if (w.material !== 'rail') continue;
    const cx = (w.x0 + w.x1) * .5 + OX, cy = OY - (w.z0 + w.z1) * .5;
    if (Math.hypot(cx - x, cy - y) > 90) continue;
    if (ground.parked?.some(v => Math.hypot(v.x - cx, v.y - cy) < v.radius)) continue;
    const r = near(visual.rails, cx, cy);
    assert(r && Math.abs(r.dx * w.dx - r.dy * w.dz) > .999 * Math.hypot(r.dx, r.dy), tag + ' 护栏错位');
    remaining.delete(r);
    totals.rails++;
  }
  assert.equal(remaining.size, 0, tag + ' 护栏缺碰撞');
  // 61 号公路出口曾有四米悬臂。按实际画出的柱心检查两端和接缝。
  if (tag === '单车道桥') for (const side of [-1, 1]) {
    const s = narrow, first = objects.railSpan(ground,s,0,side), last = objects.railSpan(ground,s,1,side);
    const posts = visual.supports.filter(p => side*((p.y-s.y)*s.dx - (p.x-s.x)*s.dy) > 0)
      .sort((a,b) => (a.x-b.x)*s.dx + (a.y-b.y)*s.dy);
    const gap = (p,q) => Math.hypot(p.x-q.x,p.y-q.y);
    assert(posts.length >= 2 && gap(posts[0],{x:first.ax,y:first.ay}) < .3 &&
      gap(posts.at(-1),{x:last.bx,y:last.by}) < .3, '桥头缺少端柱');
    for (let i=1; i<posts.length; i++) {
      const d = gap(posts[i-1],posts[i]);
      assert(d > .5 && d < 3.01, '桥栏立柱重叠或缺失');
    }
  }
  for (const kind of ['trees', 'markers', 'signs', 'lamps', 'parked']) {
    for (const { x: px, y: py } of visual[kind]) {
      const q = ground.roadHit(px, py, 18, {});
      if (q && !q.s.edge.attr[5]) assert(q.d >= q.s.half, [tag, kind, px, py, q.d - q.s.half].join(' '));
    }
    if (kind !== 'parked') totals[kind] += visual[kind].length;
  }
}
for (const n of Object.values(totals)) assert(n > 0, '样本缺失');
console.log(stations.length, '处实岛实例与碰撞', JSON.stringify(totals));
