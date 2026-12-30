// 在实际岛屿数据上检查 21 个镇、教堂小巷和观景停车场。node tools/town-check.mjs [--drive] [--rebuild]
import assert from 'node:assert/strict';
import * as T from 'three';
import { parkedPlacements } from '../src/world/parked-lod.js';
import { world, project, objects, motion, run, buildCourse, coursePoint, STEP } from './drive/island.mjs';
const { houses, seaUnder, prepareSettlements } = await import('../src/world/settlement-data.js');
const { curbSpace, viewpointSpaces } = await import('../src/world/settlement-parking.js');
const { junctionClearance } = await import('../src/world/road-junction.js');
const { siteRows } = await import('../src/world/site-solids.js');
const { towns } = await import('../src/world/itineraries.js');
const { geo, ground, roads, focus } = await world();
const scan = process.argv.includes('--measure');
const check = (ok, msg) => { if (!ok) { if (scan) console.warn(msg); else assert.fail(msg); } };
const stats = { houses: 0, coast: 0, wet: 0, blocked: 0, curbs: 0, cars: 0, water: 0, low: 0, overlap: 0, alley: {}, lot: 0 };
const visual = [];
const tested = new Set();
// 同一套矩阵还原路旁车身，迟到的模型、低档远近切换、取消的生成批次和跳转都不能凭空留墙。
function parkingFixture(clock) {
  const material = new T.MeshBasicMaterial(), tag = 'parked-D';
  function mesh() {
    const m = new T.InstancedMesh(new T.BoxGeometry(1.8, 1.6, 4).translate(0, .8, 0), material, 2);
    m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(6), 3);
    return m;
  }
  const near = mesh(), far = mesh();
  const state = parkedPlacements({ [tag]: near, 'parkedlo-D': far }, ['D'], ground, clock);
  const put = v => state.put(state.groups[tag], new T.Matrix4(), new T.Color(), v);
  return { state, near, far, put };
}

function checkBatches() {
  const { state, near, far, put } = parkingFixture();
  state.update(0, 0);
  state.begin();
  put({ x: 0, y: 0 });
  put({ x: 28, y: 0 });
  put({ x: 40, y: 0 });
  state.commit();
  assert.equal(ground.parked, null);
  assert.equal(near.count + far.count, 0);
  state.ready('D');
  assert.deepEqual(ground.parked.map(v => v.x), [28]);
  assert.equal(near.count, 1);
  state.update(-24, 0);
  assert.equal(far.count, 1);
  state.begin();
  put({ x: 61, y: 0 });
  state.begin();
  put({ x: 28, y: 0 });
  assert.deepEqual(ground.parked.map(v => v.x), [28]);
  state.commit();
  assert.deepEqual(ground.parked.map(v => v.x), [28]);
  state.update(28, 0);
  assert.equal(ground.parked, null);
  assert.equal(near.count + far.count, 0);
}

// 观景区实车以 25 km/h 正对停放车辆，核对碰撞、车顶高度、未加载和撤走的情形。
function impactTest(v) {
  const { state, put } = parkingFixture();
  const { x, y, ux, uy } = v, tx = x - ux * 11, ty = y - uy * 11;
  const angle = Math.atan2(ux, uy);
  state.update(x - ux * 24, y - uy * 24);
  state.begin();
  put(v);
  state.commit();
  const m = motion(ground, 'C');
  function trial() {
    m.reset(tx, ty, angle);
    m.settle(tx, ty, angle, 7);
    let near = Infinity, peak = 0;
    run(m, 2.3, () => {
      near = Math.min(near, (x - m.x) * ux + (y - m.y) * uy);
      peak = Math.max(peak, m.impact);
      return { gas: .0 };
    });
    return { near: +near.toFixed(2), peak: +peak.toFixed(2) };
  }
  const before = trial();
  m.reset(tx, ty, angle);
  m.solids();
  const walls = m.set.count;
  state.ready('D');
  m.solids();
  assert.equal(m.set.count, walls + 4);
  const during = trial();
  m.settle(tx, ty, angle);
  state.begin();
  state.commit();
  m.solids();
  assert.equal(m.set.count, walls);
  const after = trial();
  stats.staticCar = { before, during, after };
  check(before.near < 1 && after.near < 1 && during.near > v.length * .46 + .8 && during.peak > .2, JSON.stringify(stats.staticCar));
}
checkBatches();

// 车模迟到时近处留空，远处平滑出现。换批、换模不能打断过渡或重复碰撞。
{
  const clock = { value: 0 };
  const { state, near, far, put } = parkingFixture(clock);
  const advance = x => { clock.value += 1 / 30; state.update(x, 0); };
  const build = () => {
    state.begin();
    put({ x: 19, y: 0 });
    put({ x: 47, y: 0 });
    state.commit();
  };
  advance(0);
  build();
  advance(1);
  assert.equal(ground.parked, null);
  state.ready('D');
  const coverage = () => [near, far].reduce((a, m) => {
    if (!m.count) return a;
    const c = m.geometry.attributes.roadSignal.getY(0);
    return a + (c < 0 ? 1 + c : c);
  }, 0);
  let old = coverage(), dual = 0;
  assert.ok(old > 0 && old < .1);
  for (let x = 2; x < 37; x++) {
    advance(x);
    if (x === 4) build();
    const alpha = coverage();
    assert.ok(alpha >= old - 1e-5 && alpha < old + .15);
    if (near.count && far.count) dual++;
    old = alpha;
    assert.deepEqual(ground.parked.map(v => v.x), [47]);
  }
  assert.ok(dual > 1 && old === 1 && near.count === 1 && far.count === 0);
  state.begin();
  state.commit();
  assert.equal(ground.parked, null);
}

// 路段转到占地局部。检查端点和四角向路段所作的投影，处理短段从墙面中间穿进去的情形。
function clearance([x, y, w, d, a], s) {
  const c = Math.cos(a), n = Math.sin(a), dx = s.x - x, dy = s.y - y;
  const bx = dx * c + dy * n, by = dy * c - dx * n;
  const ux = (s.dx * c + s.dy * n) / s.len, uy = (s.dy * c - s.dx * n) / s.len;
  const ex = w * .46, ey = d * .46;
  const distance = (q) => Math.hypot(Math.max(0, Math.abs(bx + q * ux) - ex), Math.max(0, Math.abs(by + q * uy) - ey));
  let best = Math.min(distance(0), distance(s.len));
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    const xp = i * ex - bx, yp = j * ey - by;
    best = Math.min(best, distance(Math.max(0, Math.min(s.len, xp * ux + yp * uy))));
    if (ux && xp / ux > 0 && xp / ux < s.len && Math.abs(by + xp / ux * uy) <= ey) return -s.half;
    if (uy && yp / uy > 0 && yp / uy < s.len && Math.abs(bx + yp / uy * ux) <= ex) return -s.half;
  }
  return best - s.half;
}

function minGap(row) {
  const [x, y, w, d] = row, reach = Math.hypot(w, d) * .46 + 12;
  let result = Infinity;
  for (const s of roads.segments(x, y, reach)) {
    if (s.edge.attr[5] || Math.abs(s.x - x) > s.len + reach || Math.abs(s.y - y) > s.len + reach) continue;
    result = Math.min(result, clearance(row, s));
  }
  return result;
}

function checkSpace(v) {
  const { x, y, ux, uy, width, length, z, pitch, roll } = v;
  const row = [x, y, length / .92, width / .92, Math.atan2(uy, ux)];
  if (minGap(row) < .6) stats.overlap++;
  if (geo.waterDepth(x, y) > .03 || geo.type(x, y) < 2) stats.water++;
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    const a = i * length * .33, b = j * width * .4;
    const h = ground.contact(x + ux * a - uy * b, y + uy * a + ux * b).h;
    visual.push(z - a * Math.tan(pitch) + b * Math.tan(roll) - ground.height(x + ux * a - uy * b, y + uy * a + ux * b));
    if (Math.abs(h - (z - a * Math.tan(pitch) + b * Math.tan(roll))) > .26) stats.low++;
  }
}

for (const row of siteRows) {
  const id = row[5], gap = minGap(row);
  check(gap >= 0, id + ' 压入路面 ' + gap);
  if (id === 'akureyrarkirkja' || id === 'hallgrimskirkja')
    stats.alley[id] = +Math.min(stats.alley[id] ?? 100, gap).toFixed(2);
}
// 两座教堂的背巷和哈帕接送回车道都要能实际开过去。前瞻 4.4 米，在中心线上以 19 km/h 跟随路线。
async function alley(id, model, reverse = false, winter = false) {
  const edge = roads.edges[id], a = reverse ? edge.referenceLength : 0;
  const path = buildCourse(roads, { edges: [[id, a, edge.referenceLength - a]] });
  const cold = { winter: () => true, wet: () => 0, cold: () => true };
  const car = motion(ground, model, winter ? { climate: cold, roadAt: o => Object.assign(o, { snow: .45, ice: 0 }) } : {});
  const start = coursePoint(path, 1.5);
  await focus(start.x, start.y);
  const heading = Math.atan2(start.ux, start.uy);
  car.reset(start.x, start.y, heading);
  car.settle(start.x, start.y, heading, 4.9);
  let progress = 1.5, peak = 0, worst = 0;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  for (let t = 0; t < path.length / 2 + 4; t += STEP) {
    const q = coursePoint(path, progress);
    progress += (car.x - q.x) * q.ux + (car.y - q.y) * q.uy;
    worst = Math.max(worst, Math.abs((car.x - q.x) * q.uy - (car.y - q.y) * q.ux));
    if (progress >= path.length - 1.6) break;
    const look = 4.4, to = coursePoint(path, progress + look);
    const turn = Math.atan2(to.x - car.x, to.y - car.y) - car.heading;
    const steer = clamp(Math.atan(5.4 * Math.sin(turn) / look) / .53, -1, 1);
    car.step(STEP, { pilot: true, steer, gas: clamp((5.2 - car.speed) / 1.6, 0, 1), brake: clamp((car.speed - 5.2) / 2, 0, 1) });
    peak = Math.max(peak, car.impact);
  }
  return { id, model, reverse, winter, done: progress >= path.length - 1.6, length: +path.length.toFixed(1), at: +progress.toFixed(1),
    worst: +worst.toFixed(2), impact: +peak.toFixed(2), hits: car.collisions, reset: car.recoveries };
}


// 一百米网格曾把沿海路堤盖成 1.58 米深水。道路、两侧人行道和实际水域分别检查。
function coastalRoads() {
  const path = (id) => buildCourse(roads, { edges: [[id, 0, roads.edges[id].referenceLength]] });
  let paved = 0, walks = 0;
  for (const id of [6733, 13821, 17835, 17836, 11848, 22757, 22758, 26692, 26693, 27982]) {
    const track = path(id);
    for (let m = 1; m < track.length; m += 2) {
      const q = coursePoint(track, m);
      for (const side of [0, -1, 1]) {
        const d = side * (q.half + (roads.edges[id].street ? 1.35 : .5));
        check(geo.waterDepth(q.x + q.uy * d, q.y - q.ux * d) < .03, id + ' 路堤进水 ' + m);
        paved++;
      }
    }
  }
  const car = motion(ground, 'open');
  const point = (x, y) => {
    if (!car.bank) car.reset(x, y, 0);
    car.x = x;
    car.y = y;
    car.h = ground.contact(x, y).h;
    car.wade(STEP);
    return car.water;
  };
  // 其余海港和河岸仍由地形和水域格控制。复用接触查询，确保离开路缘就能重新涉水。
  for (const id of [1677, 1797, 1801, 2150, 9589, 26520]) {
    const track = path(id);
    for (let m = 1; m < track.length; m += 8) {
      const q = coursePoint(track, m);
      for (const side of [-1, 1]) {
        const d = side * (q.half + .5), x = q.x + q.uy * d, y = q.y - q.ux * d;
        if (!ground.contact(x, y).sidewalk || geo.waterDepth(x, y) < .1) continue;
        check(point(x, y) === 0 && !car.centerContact.hit, id + ' 人行道涉水或被当作行车道');
        walks++;
      }
    }
  }
  check(walks > 10, '没有覆盖水域格上的人行道');
  const span = path(1661), deck = coursePoint(span, span.length / 2);
  check(geo.waterDepth(deck.x, deck.y) > 1 && point(deck.x, deck.y) === 0, '桥下有水，桥上干燥');
  check(point(deck.x + deck.uy * 25, deck.y - deck.ux * 25) > 1, '离开大桥应入海');
  const [x, y] = project(63.4035, -19.0474);
  check(point(x, y - 220) > .2, '雷尼斯黑沙滩外的海水仍可涉入');
  check(Math.abs(point(508516, 385305) - .14) < .005, 'F208 渡口的浅水仍为 14 厘米');
  return { paved, walks };
}
stats.embankments = coastalRoads();

stats.drives = [];
for (const id of [15270, 7668, 16287]) {
  if (process.argv.includes('--drive')) {
    for (const model of ['D', 'camper']) for (const reverse of [false, true]) {
      const r = await alley(id, model, reverse, model === 'D');
      stats.drives.push(r);
      check(r.done && !r.hits && !r.reset, '地标旁窄道实驾 ' + JSON.stringify(r));
    }
  }
  const edge = roads.edges[id], { x, y } = edge.segs[0], near = objects.nearBuildings(x, y);
  for (const s of edge.segs) for (let j = 0; j <= s.len; j += .5) {
    const px = s.x + j * s.dx / s.len, py = s.y + j * s.dy / s.len;
    check(!objects.buildingHit(px, py, near), '地标旁 ' + id + ' 小巷被房屋挡住');
  }
}
if (scan) console.log('alley', stats.alley);

// 首都采集边缘的 Hlíðarhvammur 13 号有独立车库，住宅和车库都应保留。
const lot13 = [...houses(358497, 403709, 10)];
check(lot13.some(row => row[7] === 1) && lot13.some(row => row[7] === 7), 'Kópavogur 主屋或车库缺失');
for (const row of houses(358454, 403757, 128))
  check(minGap(row) >= 0, 'Kópavogur 住宅区建筑压入道路 ' + row);

const curbCells = new Map();
for (const [name, lat, lon] of towns) {
  const [x, y] = project(lat, lon), cars = [];
  await focus(x, y);
  for (const row of houses(x, y, 450)) {
    const key = row[0] + ',' + row[1];
    if (tested.has(key)) continue;
    tested.add(key);
    stats.houses++;
    const quay = seaUnder(...row);
    if (quay) stats.coast++;
    check(!!row.quay === quay, '码头基座和水面不符');
    if (geo.waterDepth(row[0], row[1]) > .02 && !row.quay) stats.wet++;
    if (minGap(row) < 0) stats.blocked++;
  }
  for (const s of roads.segments(x, y, 410)) {
    if (!s.edge.street) continue;
    const ux = s.dx / s.len, uy = s.dy / s.len;
    for (let a = (16 - s.along % 16) % 16; a < s.len; a += 16) {
      const k = Math.round((s.along + a) / 16), t = a / s.len, sign = k % 2 ? 1 : -1;
      if (k % 3 === 0 || s.len <= 10 || t <= .1 || t >= .86) continue;
      const off = sign * (s.half + 1.16), px = s.x + s.dx * t - uy * off, py = s.y + s.dy * t + ux * off;
      if (Math.hypot(px - x, py - y) > 320) continue;
      const nearest = roads.nearest(px, py, 8);
      if ((nearest && nearest.d < nearest.s.half + .35) || junctionClearance(roads, s, px, py) < .65) continue;
      stats.curbs++;
      const v = curbSpace(ground, s, t, sign, cars);
      if (!v) continue;
      check(v.ux * ux * sign + v.uy * uy * sign < -.99, '停车方向错误');
      cars.push(v);
      const cx = Math.round(v.x / 256) * 256, cy = Math.round(v.y / 256) * 256;
      const key = cx + ',' + cy;
      if (!curbCells.has(key)) curbCells.set(key, { cx, cy, parked: [] });
      curbCells.get(key).parked.push({ v, s, t, sign });
    }
  }
  stats.cars += cars.length;
  if (scan) console.log(name, cars.length, stats.wet, stats.blocked);
}
// 按玩家驶到车位时实际建立的 2 米路床验收，不能拿百公里外尚未铺路的裸地作比较。
stats.parkingCells = curbCells.size;
for (const { cx, cy, parked } of curbCells.values()) {
  await focus(cx, cy);
  for (const { v, s, t, sign } of parked) {
    checkSpace(v);
    const current = new Map(), next = new Map();
    const close = curbSpace(ground, s, t, sign, [], null, current);
    check(!curbSpace(ground, s, t, sign, [v], current, next), '复用车位时不能忽略邻车');
    assert.deepEqual(curbSpace(ground, s, t, sign, [], next, new Map()), close);
    check(close && ['x','y','z','pitch','roll'].every(k => Math.abs(close[k]-v[k]) < 1e-5),
      '驶近后车位改变 ' + s.edge.id + ' ' + v.id + ' ' + v.x + ',' + v.y);
  }
}
const lot = [];
await focus(497735, 322110);
for (const v of viewpointSpaces(ground, 497735, 322110, lot)) { checkSpace(v); lot.push(v); }
stats.lot = lot.length;
if (lot.length) impactTest(lot[0]);
if (process.argv.includes('--rebuild')) {
  const [x, y] = project(65.2616, -14.0085);
  const stamp = () => [...houses(x, y, 260)].map(b => b.slice(0, 5).join()).sort();
  const first = stamp();
  for (const _ of prepareSettlements(ground)) {}
  assert.deepEqual(stamp(), first, '重复建镇不能重复放置房屋');
}
visual.sort((a, b) => a - b);
stats.terrain = { min: visual[0], max: visual.at(-1), p50: visual[Math.floor(.5*visual.length)], p90: visual[Math.floor(.90*visual.length)], abs15: visual.filter(a=>Math.abs(a)>.15).length };
// 同层分岔给旁路让行，跨线桥的护栏则应留在上层。
const clearanceChecks = [[2344, 0, 2, 1], [2342, 1, 0, 1], [19656, 0, 2, -1]];
for (const [id, index, piece, side] of clearanceChecks) {
  const s = roads.edges[id].segs[index], t = (piece + .5) / Math.ceil(s.len / 12);
  await focus(s.x + t * s.dx, s.y + t * s.dy);
  check(!objects.rail(ground, s, t, side) && !objects.railSpan(ground, s, t, side), id + ' 护栏伸到旁路');
}
for (const [id, piece, side] of [[11616, 2, 1], [11618, 1, -1]]) {
  const s = roads.edges[id].segs[0], t = (piece + .5) / Math.ceil(s.len / 12);
  await focus(s.x + t * s.dx, s.y + t * s.dy);
  const rail = objects.railSpan(ground, s, t, side);
  check(rail && objects.rail(ground, s, t, side), id + ' 跨线桥缺护栏');
  let samples = 0;
  for (const part of rail.parts) for (let i = 0; i <= 24; i++) {
    const x = part.ax + (part.bx - part.ax) * i / 24, y = part.ay + (part.by - part.ay) * i / 24;
    const q = roads.nearest(x, y, 12, {}, s.otherLevel);
    if (!q || q.d > q.s.half + 1) continue;
    check(part.bottom - ground.roadHeight(q.s, q.t) > 4.5, id + ' 护栏侵入下层净空');
    samples++;
  }
  check(samples, id + ' 未检测到下穿车道');
}
// 阿库雷里这座 8.54 米的短桥下面只有河水。原先桥拱陡，程序把桥头两侧的引道
// 当成了下穿车道。缓和桥面后，两侧都应该恢复护栏。
const river = roads.edges[13801].segs[0];
await focus(river.x, river.y);
for (const side of [-1, 1]) {
  const rail = objects.railSpan(ground, river, .5, side);
  check(rail && Math.abs(rail.top - ground.roadHeight(river, .5) - .95) < .001, '河桥应恢复贴合桥面的护栏');
}
const borgBridge = roads.edges[1661];
await focus(borgBridge.segs[0].x, borgBridge.segs[0].y);
stats.bridgeRails = 0;
for (const s of borgBridge.segs) {
  const n = Math.ceil(s.len / 12);
  for (let i = 0; i < n; i++) for (const sign of [-1, 1]) {
    const t = (i + .5) / n, rail = objects.railSpan(ground, s, t, sign);
    check(objects.rail(ground, s, t, sign) === !!rail, '听到的护栏和画面不同');
    if (!rail) continue;
    check(rail.bottom < rail.top && Math.hypot(rail.ax - rail.bx, rail.ay - rail.by) > 0, '空护栏');
    stats.bridgeRails++;
  }
}
check(stats.bridgeRails > 60, '大桥连续护栏缺失');
console.log(JSON.stringify(stats));
check(visual.every(height => Math.abs(height) < .045), '停车轮位高出或陷入地形');
check(stats.cars > 120 && stats.lot >= 4, '车位太少');
check(!stats.water && !stats.low && !stats.overlap, '车位靠水、悬空或压路');
check(!stats.wet, '未垫码头的水面房屋');
check(!stats.blocked && stats.houses > 8900, '占地挡住道路或房屋缺失');
