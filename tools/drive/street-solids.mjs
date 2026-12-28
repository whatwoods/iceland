// 实岛街景和牧场。对照已提交的实例矩阵，切画质、离开地图后再核对驾驶内核。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { world, objects, motion, project, run, OX, OY } from './island.mjs';
const { roadLife } = await import('../../src/world/road-life.js');
const { parkedCars } = await import('../../src/world/settlement-parking.js');
const { loadCar } = await import('../../src/fleet.js');
const { junctionClearance } = await import('../../src/world/road-junction.js');
const { ground, focus } = await world();
globalThis.fetch = async name => new Response(await readFile(new URL('../../public/' + name, import.meta.url)));
T.TextureLoader.prototype.load = () => new T.Texture();
const jobs = {
  add(work, _priority, kind) {
    if (kind !== 'objects' && kind !== 'parked') return Promise.resolve();
    let step;
    do step = work.next(); while (!step.done);
    return Promise.resolve(step.value);
  },
};
const climate = { u: { detailLevel: { value: 2 }, seconds: { value: 1 } } };
const town = objects.objects(new T.Scene(), ground, jobs, climate);
await Promise.all(parkedCars.map(id => loadCar(id, '-dot')));
await new Promise(r => setImmediate(r));
const car = motion(ground, 'C');
const totals = { posts: 0, fences: 0, docks: 0, impacts: 0 };

function drive(x, y, heading, material) {
  car.reset(x - Math.sin(heading) * 6, y - Math.cos(heading) * 6, heading);
  car.settle(car.x, car.y, heading, 11);
  let contact;
  run(car, .8, t => {
    if (t > 0) contact ??= car.core.tel.contacts[0];
    assert((x - car.x) * Math.sin(heading) + (y - car.y) * Math.cos(heading) > 1, '车头穿过障碍');
    return {};
  });
  assert.equal(contact?.material, material);
  assert(Math.hypot(contact.x + OX - x, OY - contact.z - y) < 1.5);
  assert(car.collisions);
  totals.impacts++;
}

for (const [x, y] of [project(64.14405, -21.92985), [357504, 407434], project(63.419, -19.006), [499937, 323764]]) {
  await focus(x, y);
  for (const tier of [2, 0, 2]) {
    town.update(x, y, x, y, tier);
    car.reset(x, y, 0);
    car.solids();
    assert.equal(car.set.street, ground.street);
    const boxes = [];
    for (const mesh of town.root.children) {
      if (!mesh.visible || mesh.geometry.type !== 'BoxGeometry') continue;
      const m = mesh.instanceMatrix.array;
      for (let j = 0; j < mesh.count * 16; j += 16)
        boxes.push([x + town.root.position.x + m[j + 12], y - town.root.position.z - m[j + 14], m[j + 13]]);
    }
    for (const p of ground.street) {
      const px = p.bx === undefined ? p.x : (p.x + p.bx) / 2;
      const py = p.by === undefined ? p.y : (p.y + p.by) / 2;
      if (Math.hypot(px - x, py - y) > 85) continue;
      assert(boxes.some(([a, b, h]) => Math.hypot(px - a, py - b) < .001 && h > p.bottom && h < p.top), '碰撞无模型 ' + JSON.stringify(p));
      const hit = ground.roadHit(px, py, 12, {});
      if (hit && !hit.s.edge.attr[4]) {
        assert(hit.d >= hit.s.half + (p.r || 0));
        assert(junctionClearance(ground.roads, hit.s, px, py) >= 0);
      }
      if (p.bx !== undefined) {
        totals.fences++;
        assert(car.set.walls.some(w => w.material === 'post' && w.x0 === p.x - OX && w.z1 === OY - p.by));
      } else if (p.w) {
        totals.docks++;
        const corner = Math.hypot(p.w, p.d) / 2;
        assert.equal(car.set.walls.filter(w => w.material === 'concrete' && w.y1 === p.top &&
          Math.abs(Math.hypot(w.x0 + OX - p.x, OY - w.z0 - p.y) - corner) < .001).length, 4);
      } else {
        totals.posts++;
        assert(car.set.posts.some(q => q.x === p.x - OX && q.z === OY - p.y && q.radius === p.r && q.material === p.material));
      }
    }
  }
  for (const v of ground.parked || []) for (const p of ground.street) {
    if (p.bx === undefined) continue;
    const dx = p.bx - p.x, dy = p.by - p.y;
    const t = Math.min(1, Math.max(0, ((v.x - p.x) * dx + (v.y - p.y) * dy) / (dx * dx + dy * dy)));
    assert(Math.hypot(p.x + t * dx - v.x, p.y + t * dy - v.y) >= v.radius, '院栏穿过车位');
  }
  if (y > 407800) {
    for (const [cx, cy, r] of [[357421.55, 407880.35, .1], [357433.91, 407873.85, .055]]) {
      const p = ground.street.find(p => p.r === r && Math.hypot(p.x - cx, p.y - cy) < .05);
      assert(p, '彩虹街的石桩或路灯未登记');
      const near = ground.roadHit(p.x, p.y, 12, {});
      drive(p.x, p.y, Math.atan2(p.x - near.x, p.y - near.y), p.material);
    }
  }
}
assert(totals.fences && totals.posts && totals.docks);

const x = 483102, y = 421509;
await focus(x, y);
const life = roadLife(new T.Scene(), ground, climate, jobs);
life.render({ x, y }, x, y, 0, 2, true, 'summer');
const [row] = ground.pens, px = (row[2].x + row[3].x) / 2, py = row[2].y;
drive(px, py, 0, 'post');
assert.equal(car.set.walls.filter(w => w.material === 'post').length, 24);
life.render({ x, y }, x, y, 0, 2, false, 'summer');
car.solids();
assert(!car.set.walls.some(w => w.material === 'post'), '关掉牧场后仍有围栏');
life.render({ x: px, y: py }, x, y, 0, 2, true, 'summer');
assert(!ground.pens, '恢复牧场时围栏出现在车身上');
console.log(totals);
