// 直接比较实岛树木的实例矩阵与驾驶内核收到的碰撞体，不需图形设备。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { world, objects, project, motion, plain, OX, OY, run } from './island.mjs';
import { createObstacles } from '../../src/core/collide.js';

globalThis.fetch = async name => new Response(await readFile(new URL('../../public/' + name, import.meta.url)));
T.TextureLoader.prototype.load = () => new T.Texture();
const jobs = {
  add(work, priority, kind) {
    if (!['objects', 'generate', 'parked'].includes(kind)) return Promise.resolve();
    let step;
    do step = work.next(); while (!step.done);
    return Promise.resolve(step.value);
  },
};
const { ground, focus } = await world();
const town = objects.objects(new T.Scene(), ground, jobs, { u: { detailLevel: { value: 2 } } });
const car = motion(ground, 'D');
let narrow, wide;
for (const [label, [x, y]] of [
  ['密林', project(64.0194231, -16.9910018)],
  ['林缘', project(64.0189865, -16.9887908)],
  ['城镇', [357312, 407424]],
  ['重合树点', [357574, 407576]],
  ['院落', project(63.419, -19.006)],
]) {
  await focus(x, y);
  car.reset(x, y, 0);
  let first;
  for (const tier of [0, 1, 2]) {
    const ox = Math.floor(x), oy = Math.floor(y);
    town.update(x, y, ox, oy, tier);
    const query = ground.treeSolids;
    car.solids();
    assert.equal(car.set.treeSolids, query);
    const visible = new Map();
    for (const mesh of town.root.children) {
      if (!mesh.geometry.attributes.treeSurface || !mesh.visible) continue;
      const m = mesh.instanceMatrix.array;
      for (let p = 0; p < mesh.count * 16; p += 16) {
        const tx = ox + town.root.position.x + m[p + 12], ty = oy - town.root.position.z - m[p + 14];
        if (Math.hypot(tx - car.set.cx, ty - car.set.cy) > 48) continue;
        const low = mesh.geometry.attributes.treeReach.getZ(p / 16);
        assert(!low || Math.hypot(tx - x, ty - y) <= .76 * low, '流畅档近树未完全显现');
        assert(!visible.has([tx, ty].join()), '同位置重复种树');
        visible.set([tx, ty].join(), { z: m[p + 13] - m[p + 5] * .5, h: m[p + 5], w: Math.hypot(m[p], m[p + 2]) });
      }
    }
    const solids = [];
    query(car.set.cx, car.set.cy, 90, (tx, ty, r, z, top, material) => {
      const key = [tx, ty].join(), tree = visible.get(key);
      assert(tree, label + ' 出现未绘制的树干 ' + key);
      assert.equal(z, tree.z);
      assert(r > 0 && r < tree.w * .2);
      assert(top > z && top <= z + tree.h);
      assert.equal(material, 'post');
      const road = ground.roads.nearest(tx, ty, 17);
      if (road && !road.s.edge.attr[5]) assert(road.d >= road.s.half + r, '树干侵入车道');
      assert(car.set.posts.some(p => p.x === tx - OX && p.z === OY - ty && p.radius === r &&
        p.y0 === z && p.y1 === top && p.material === material));
      solids.push([tx, ty, r, z, top]);
      if (!narrow || r < narrow.r) narrow = { r, h: top - z };
      if (!wide || r > wide.r) wide = { r, h: top - z };
      visible.delete(key);
    });
    assert.equal(visible.size, 0, label + ' 漏树');
    assert(solids.length, label + ' 无样本');
    solids.sort();
    first ??= solids;
    assert.deepEqual(solids, first, label + ' 换档时改变了近处树干');
    town.update(x + 5, y + 3, ox, oy, tier);
    assert.equal(ground.treeSolids, query, label + ' 近远模型切换不应重建碰撞');
  }
  console.log(label, first.length, '株，三档一致');
}

// 将实岛上抽到的最细、最粗树干平移到平地，排除周围其他障碍物的影响。
for (const { r, h } of [narrow, wide]) {
  for (const offset of [0, 1.4 + r]) {
    const m = motion(plain(0), 'D');
    m.reset(OX, OY - 8, 0);
    m.settle(OX, OY - 8, 0, 30);
    m.set = createObstacles();
    m.set.post(offset, 0, r, { material: 'post', y0: -.07, y1: h - .07 });
    run(m, .55);
    if (offset) assert(!m.collisions && m.y > OY, '树冠误挡车辆');
    else assert(m.collisions && m.y < OY, '车辆穿过树干');
  }
}
console.log('树干半径', narrow.r.toFixed(3), '至', wide.r.toFixed(3), '米，正撞及擦身通过');
