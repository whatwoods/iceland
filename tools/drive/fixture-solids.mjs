// node tools/drive/fixture-solids.mjs
// 用实际岛图、场景批次和驾驶内核撞击。生成器中途换档不能把已倒伏的实物立起来。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { world, motion, cars, STEP, OX, OY, objects } from './island.mjs';
import { SPECS } from '../../src/drive/specs.js';
import { createObstacles } from '../../src/core/collide.js';

globalThis.fetch = async name => new Response(await readFile(new URL('../../public/'+name, import.meta.url)));
T.TextureLoader.prototype.load = () => new T.Texture();
T.TextureLoader.prototype.loadAsync = async () => new T.Texture();
const clock = { value:0 };
const climate = { u:{ winter:{value:0}, wetness:{value:0}, daylight:{value:1}, seconds:clock } };
const { ground, roads, focus } = await world();
let defer = false, queued;
const jobs = {
  add(work, priority, kind) {
    if (kind === 'treeAtlas') return Promise.resolve();
    if (defer && kind === 'objects') {
      queued = work;
      assert(!work.next().done);
      return;
    }
    let next;
    do next = work.next(); while (!next.done);
    return Promise.resolve(next.value);
  },
};
const model = objects.objects(new T.Scene(), ground, jobs, climate), car = motion(ground, 'D');
function nearby(x, y) {
  const o = createObstacles();
  ground.fixtures.add(o,x,y,90);
  return o;
}
async function visit(x, y) {
  await focus(x, y);
  clock.value++;
  model.update(x, y, OX, OY, 1);
  return nearby(x, y);
}
function drive(x, y, ux, uy, speed, distance, vehicle = car) {
  const heading = Math.atan2(ux,uy);
  vehicle.reset(x, y, heading);
  vehicle.settle(x, y, heading, speed);
  const hits = [];
  for (let i=0; i<distance/speed/STEP; i++) {
    vehicle.mark();
    vehicle.step(STEP, { steer:0, gas:0, brake:0 });
    hits.push(...vehicle.core.tel.contacts.filter(c => c.first));
    clock.value += STEP;
  }
  return hits;
}
function strike(p, speed, offset = 4, vehicle = car) {
  const x = (p.x ?? (p.x0+p.x1)*.5)+OX, y = OY-(p.z ?? (p.z0+p.z1)*.5);
  const q = ground.roadHit(x, y, 25, {});
  const ux = (x-q.x)/q.d, uy = (y-q.y)/q.d;
  return drive(x-ux*offset, y-uy*offset, ux, uy, speed, 8, vehicle);
}

const farm = [473941,335273], rural = await visit(...farm);
assert(rural.props.some(p => p.fixture.kind === 'marker'));
for (const p of rural.props) if (p.fixture.kind === 'marker') {
  for (const w of rural.walls) {
    if (w.material !== 'rail' || p.y1 < w.y0 || p.y0 > w.y1) continue;
    const dx = w.x1-w.x0, dz = w.z1-w.z0;
    const u = Math.max(0, Math.min(1, ((p.x-w.x0)*dx+(p.z-w.z0)*dz)/(dx*dx+dz*dz)));
    assert(Math.hypot(p.x-w.x0-u*dx,p.z-w.z0-u*dz) > p.radius+w.radius, '反光桩与护栏重叠');
  }
}
const original = ground.fixtures;
defer = true;
model.update(...farm, OX, OY, 2);
assert.equal(ground.fixtures, original);
for (const kind of ['fence', 'marker', 'board']) {
  const p = rural.props.find(p => p.fixture.kind === kind && (kind === 'fence' ? p.propOutline : !p.propOutline));
  assert(p, kind);
  const hits = strike(p, kind === 'marker' ? 110 : 65);
  assert.deepEqual(hits.map(c=>c.material), [p.propMaterial], kind);
  assert(hits[0].prop && hits[0].impulse > 0 && car.speed > 0);
  const parts = car.set.props.filter(q => q.fixture.key === p.fixture.key);
  assert.equal(parts.length, kind === 'board' ? 2 : 1);
  assert(parts.every(q => q.released));
  assert(!nearby(...farm).props.some(q => q.fixture.key === p.fixture.key));
  assert.deepEqual(strike(p, 65), [], '重复撞击倒伏物件');
}
defer = false;
for (const _ of queued);
assert.notEqual(ground.fixtures, original);
const fallen = rural.props.find(p => p.fixture.kind === 'marker').fixture;
function knockedOver() {
  const mesh = model.root.children.find(m => m.geometry?.attributes.fixtureCut && m.geometry.attributes.color);
  const data = mesh.instanceMatrix.array;
  for (let i=0; i<mesh.count*16; i+=16) {
    if (Math.hypot(data[i+12]+model.root.position.x+OX-fallen.x, OY-data[i+14]-model.root.position.z-fallen.y)<.002)
      return Math.abs(data[i+5]) < .002;
  }
  return false;
}
for (const [x, tier] of [[farm[0],2], [farm[0]-192,0], [farm[0],1]]) {
  clock.value++;
  model.update(x, farm[1], OX, OY, tier);
  assert(knockedOver(), '雪桩换格或换档后立起');
  assert(!nearby(...farm).props.some(q => q.fixture.key === fallen.key));
}

const warnings = await visit(541921,576407);
const warn = warnings.props.find(p => p.fixture.kind === 'warn');
assert.deepEqual(strike(warn, 65).map(c => c.material), ['metal']);
assert(!nearby(541921,576407).props.some(p => p.fixture.key === warn.fixture.key));
const town = await visit(357446,407554);
assert(strike(town.posts[0],110).some(c => c.material==='rail' && c.closing>100));
assert(car.speed < 1, '高速穿过灯柱');
// 故意超出原厂极速，不同起点让第一次接触落在子步的不同位置。
for (let i=0; i<=40; i++) {
  const contacts = strike(town.posts[0], 120, 3 + i*.05);
  assert(contacts.some(c => c.material==='rail' && c.closing>100), '高速撞灯柱被误判成擦边 ' + i);
}
if (process.argv.includes('--all')) {
  for (const id of Object.keys(cars)) {
    const vehicle = motion(ground, id), speed = SPECS[id][1] * 1.14 / 3.6;
    for (let i=0; i<=40; i++) {
      const contacts = strike(town.posts[0], speed, 3 + i*.05, vehicle);
      assert(contacts.some(c => c.material==='rail' && c.closing>speed*.8), id+' 正面漏撞灯柱 '+i);
    }
  }
  console.log(Object.keys(cars).length, '台车各 41 个起点高速正撞灯柱通过');
}
const waterfront = await visit(541116,576755);
for (const w of waterfront.walls) {
  const x = (w.x0+w.x1)*.5+OX, y = OY-(w.z0+w.z1)*.5;
  assert(w.y1 > ground.contact(x,y).h+.45, '滨水护栏埋在人行道下方');
}
assert(strike(waterfront.walls[0],65).some(c => c.material==='rail'));
assert(car.speed < 1, '高速穿过弯道护栏');

// 首赛附近的两层立交，桥墩原先正好生成在下穿车道上。
const ramp = roads.edges[11917].segs[1], ux = ramp.dx/ramp.len, uy = ramp.dy/ramp.len;
const x = 359672.799, y = 407289.365;
await visit(x,y);
assert.deepEqual(drive(x-9*ux,y-9*uy,ux,uy,30,17), [], '桥下通道被堵');
assert(car.speed>26);
console.log('实岛高速撞击、单次折断、跨格换档、立交净空通过');
