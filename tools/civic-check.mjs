// 阿库雷里教堂与哈帕码头。复用实际地表和路网检查地标近远两档。
// node tools/civic-check.mjs
import assert from 'node:assert/strict';
import { world, objects, project, motion, run } from './drive/island.mjs';
import { LandmarkMesh } from '../src/world/site-mesh.js';
const { architecture, plaza } = await import('../src/world/site-buildings.js');
const { pavingContact, approachStone } = await import('../src/world/plaza-contact.js');
const { harpaLamps } = await import('../src/world/harpa-quay.js');
const { sites } = await import('../src/world/landmarks.js');
const { geo, roads, ground, focus } = await world();

for (const id of ['akureyrarkirkja', 'harpa']) {
  const s = sites.find(p => p.id === id);
  const hall = id === 'harpa';
  await focus(s.x, s.y);
  const pos = (x, z) => [s.x + s.cs * x + s.sn * z, s.y + s.sn * x - s.cs * z];
  const elev = (x, z) => geo.base(...pos(x, z));
  const base = hall ? elev(0, 0) : Math.min(elev(0, 0), elev(0, s.size.width_m * .34));
  const grade = (x, z) => elev(x, z) - base;
  const near = objects.nearBuildings(s.x, s.y);
  const houses = near.filter(row => typeof row[5] === 'number');
  const blocks = (x, z) => !!objects.buildingHit(...pos(x, z), near);
  const [px, py] = project(s.camera.lat, s.camera.lon);
  assert(!objects.buildingHit(px, py, near), id + ' 明信片机位被地标挡住');
  if (hall) {
    assert(blocks(-18, 27.6) && !blocks(-18, 29), '前厅和雨棚外缘');
    for (const [x, z, side] of harpaLamps) {
      assert(blocks(x, z) && blocks(x + side * 1.41, z), '广场石凳和灯位');
      assert(!blocks(x - side * 2.4, z), '灯旁通行');
    }
    for (let i = 0; i <= 45; i++) {
      assert(blocks(3 + i, 44 - i * .2), '幕墙边线');
      assert(!blocks(3 + i, 45.6 - i * .2), '幕墙与接送车道之间留空');
    }
  } else {
    assert(blocks(0, 69.4) && !blocks(0, 71), '阶梯下口');
    assert(!blocks(2, 81), '冬季街口');
    assert(blocks(-5.18, 53.92) && blocks(6.07, 69.67) && !blocks(8, 69.67), '花台端墙与外侧空地');
  }
  for (const detail of [false, true]) {
    const m = new LandmarkMesh();
    if (hall) for (const _ of plaza(m, elev, base));
    for (const _ of architecture(m, s, detail, grade, geo));
    let step, gen = m.build();
    do { step = gen.next(); } while (!step.done);
    const g = step.value, { position: p, surface, normal } = g.attributes;
    assert(p.array.every(Number.isFinite) && normal.array.every(Number.isFinite));
    const triangles = g.index.count / 3;
    let gap = Infinity, edge = Infinity;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), level = p.getY(i);
      if (z < 10 || level > 7) continue;
      const [X, Y] = pos(x, z);
      const q = roads.nearest(X, Y, 16, {});
      if (q) edge = Math.min(edge, q.d - q.s.half);
      if (!hall && z > 45) for (const [cx, cy, w, d, angle] of houses) {
        const cs = Math.cos(angle), sn = Math.sin(angle), dx = X - cx, dy = Y - cy;
        const span = Math.abs(dx * cs + dy * sn) - w * .46;
        const depth = Math.abs(dx * sn - dy * cs) - d * .46;
        gap = Math.min(gap, Math.max(span, depth));
      }
    }
    // 楼梯中央不含灯座与扶手。每个前缘最高点决定落差，最后一级必须和街道入口相接。
    if (!hall) {
      const profile = new Map();
      for (let j = 0; j < g.index.count; j += 3) {
        const a = g.index.array[j], b = g.index.array[j + 1], c = g.index.array[j + 2];
        if (surface.getZ(a) !== 61 || Math.abs(normal.getY(a)) < .99) continue;
        const xs = [a, b, c].map(i => p.getX(i));
        if (Math.max(...xs) < 3 || Math.min(...xs) > -3) continue;
        const z = Math.max(...[a, b, c].map(i => p.getZ(i)));
        if (z <= 69.576) profile.set(z, p.getY(a));
      }
      let pathY;
      for (let i = 0; i < p.count; i++) {
        if (surface.getZ(i) === approachStone && Math.abs(p.getX(i)) < .05 && Math.abs(p.getZ(i) - 69.575) < .001) pathY = p.getY(i);
      }
      assert(Number.isFinite(pathY), '人行道起点');
      const line = [...profile].sort((a, b) => a[0] - b[0]);
      const ys = line.map(v => v[1]).concat(pathY);
      const rises = ys.slice(1).map((v, i) => ys[i] - v);
      const curb = pathY + base - ground.height(...pos(0, 69.575));
      console.log('阶梯', rises.filter(r => r > 1e-4).length, '级，最大落差', Math.max(...rises).toFixed(3),
        '下口', curb.toFixed(3), '长屋净距', gap.toFixed(3));
      assert(Math.abs(ys[0] - .10) < .04 && line.at(-1)[0] > 69.5, '门槛或末端');
      assert.equal(rises.filter(r => r > .0001).length, 55);
      assert(rises.every(r => r >= -.001 && r <= .18), '台阶落差');
      assert(Math.abs(curb) < .2 && gap > .3, '阶梯未接地或穿入长屋');
    } else {
      // 三角形顶点与内部都要取样。只测顶点发现不了地形从石铺广场中央穿出。
      let cover = Infinity, samples = 0;
      for (let j = 0; j < g.index.count; j += 3) {
        const [a, b, c] = g.index.array.subarray(j, j + 3);
        if (surface.getZ(a) !== 55) continue;
        for (const [u, v] of [[1, 0], [.5, 0], [0, .5], [.5, .5], [1 / 3, 1 / 3]]) {
          const sample = k => p.array[3 * a + k] * u + p.array[3 * b + k] * v + p.array[3 * c + k] * (1 - u - v);
          const x = sample(0), z = sample(2);
          const margin = sample(1) + base - ground.height(...pos(x, z));
          cover = Math.min(cover, margin);
          samples++;
        }
      }
      assert(samples > 20000 && cover >= 0, '广场被地形穿透');
      console.log('铺地采样', samples, '最低净空', cover.toFixed(3));
    }
    assert(edge > .6 && triangles < 8000, '车道被压或网格过密');
    console.log(id, detail ? '近' : '远', triangles, '三角，最近车道净距', edge.toFixed(3));
    const route = roads.edges[hall ? 16287 : 10520];
    const baseline = [], prior = hall ? pos(-69.5, 46) : pos(2, 108.5);
    const original = ground.contact(...prior).h;
    for (const t of route.segs) for (let i = 0; i < t.len; i += .5) {
      for (const side of [-1, 0, 1]) {
        const off = side * (t.half - .06);
        const x = t.x + (t.dx * i - t.dy * off) / t.len;
        const y = t.y + (t.dy * i + t.dx * off) / t.len;
        baseline.push([x, y, ground.contact(x, y).h]);
      }
    }
    gen = pavingContact(s, g, base);
    do { step = gen.next(); } while (!step.done);
    geo.cityPaving = step.value;
    geo.siteFixtures = new Map([[s, m.siteFixtures(s, base)]]);
    const lift = ground.contact(...prior).h - original;
    assert(lift > (hall ? .9 : .3), '地标铺面没有接住轮胎');
    for (const [x, y, h] of baseline) assert.equal(ground.contact(x, y).h, h, '车道高度改变');
    console.log('修正高度', lift.toFixed(3), '车道不变', baseline.length);
    let eligible = 0;
    for (let j = 0; j < g.index.count; j += 3) {
      const [a, b, c] = g.index.array.subarray(j, j + 3);
      if (surface.getZ(a) !== (hall ? 55 : approachStone)) continue;
      const avg = i => (p.array[3 * a + i] + p.array[3 * b + i] + p.array[3 * c + i]) / 3;
      const [x, y] = pos(avg(0), avg(2));
      const contact = ground.contact(x, y);
      assert(contact.h >= avg(1) + base - .0001, '铺面穿入轮胎');
      eligible++;
    }
    assert(eligible > 300);
    // 分别驶向哈帕入口，或教堂台阶与右侧花台。
    const targets = hall ? [[-18, 38, 27.7]] : [[0, 80, 69.5], [6.25, 80, 69.80]];
    if (detail) for (const [lane, z, face] of targets) {
      const car = motion(ground, 'D');
      const start = pos(lane, z);
      const heading = Math.atan2(-s.sn, s.cs);
      car.reset(...start, heading);
      car.settle(...start, heading, 7);
      let peak = 0, at = Infinity;
      run(car, 3, () => {
        peak = Math.max(peak, car.impact);
        at = Math.min(at, (car.x - s.x) * s.sn - (car.y - s.y) * s.cs);
        return { gas: .11 };
      });
      const clearance = at - face;
      assert(peak > .25 && clearance > 1.45 && clearance < 2.45, id + ' 抵近实体');
      console.log(id, '横向位置', lane, '实车碰撞强度', peak.toFixed(2), '车心距墙', clearance.toFixed(2));
    }
    geo.cityPaving = null;
    geo.siteFixtures = null;
    assert.equal(ground.contact(...prior).h, original, '地标卸载后仍有碰撞面');
    g.dispose();
  }
}
