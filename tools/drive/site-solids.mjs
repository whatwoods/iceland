// node tools/drive/site-solids.mjs。真实地标、比赛起点和路遇。物件显示、落地、退出应与驾驶同帧。
import assert from 'node:assert/strict';
import * as T from 'three';
import { readFile } from 'node:fs/promises';
import { world, motion, plain, run, OX, OY } from './island.mjs';
const { sites, makeSite } = await import('../../src/world/landmarks.js');
const { raceWorld } = await import('../../src/game/race-world.js');
const { roamWorld } = await import('../../src/game/roam-world.js');
const { buildSolids } = await import('../../src/drive/solids.js');
const { geo, ground, focus } = await world(), car = motion(ground, 'D');
const close = (a,b) => Math.abs(a-b) < .001;
const present = p => p.bx === undefined
  ? car.set.posts.some(o => close(o.x,p.x-OX) && close(o.z,OY-p.y) && o.y1 === p.top)
  : car.set.walls.some(o => close(o.x0,p.x-OX) && close(o.z0,OY-p.y) && close(o.x1,p.bx-OX) && close(o.z1,OY-p.by) && o.y1 === p.top);
let total = 0;
for (const id of ['keflavik-airport', 'harpa', 'akureyrarkirkja', 'vikurkirkja', 'reykjavik-harbour', 'husavik-harbour',
                  'seljalandsfoss', 'skogafoss', 'gullfoss']) {
  const site = sites.find(s => s.id === id);
  await focus(site.x, site.y);
  for (const level of [1, 2]) {
    const gen = makeSite(site, level, geo, null);
    let step;
    do step = gen.next(); while (!step.done);
    const { fixtures, geometry } = step.value;
    if (id === 'seljalandsfoss' && level === 1) {
      assert(!fixtures.length, '塞里雅兰瀑布远景不画栈道，不能挡车');
      geometry.dispose();
      continue;
    }
    assert(fixtures.length, id + ' 没有碰撞');
    assert(fixtures.every(p => Number.isFinite(p.x+p.y+p.r+p.bottom+p.top) && p.top > p.bottom));
    if (id === 'harpa') {
      assert.equal(fixtures.filter(p => close(p.top-p.bottom,.93)).length, 6, '长椅按高度收口');
      assert.equal(fixtures.filter(p => close(p.top-p.bottom,3.23)).length, 6, '灯柱');
    }
    if (id === 'keflavik-airport') assert.equal(fixtures.filter(p => close(p.top-p.bottom,9.44)).length, 9);
    geo.siteFixtures = new Map([[site, fixtures]]);
    const sample = fixtures[Math.floor(fixtures.length/2)];
    car.reset(sample.x, sample.y, 0);
    car.solids();
    for (const p of fixtures) {
      if (Math.max(Math.abs(p.x-car.x),Math.abs(p.y-car.y)) > 88) continue;
      assert(present(p), id + ' 物件未提交');
      total++;
    }
    const active = car.set;
    geo.siteFixtures = null;
    car.solids();
    assert(car.set !== active && !present(sample), id + ' 卸载后仍然挡车');
    geometry.dispose();
    console.log(id, level, fixtures.length);
  }
}

// 在平地上撞倒实际渲染的比赛旗，经过浮动原点变化和地形重采样仍然倒伏。
const u = { daylight:{value:1}, seconds:{value:0} };
let groundHeight = 0;
const flat = { geo:{}, roads:{ nearest:()=>null, segments:()=>[] }, contact:()=>({h:groundHeight}) };
const empty = { nearBuildings:()=>[] };
globalThis.fetch = async name => new Response(await readFile(new URL('../../public/' + name, import.meta.url)));
const jobs = { async add(gen) {
  let step;
  do step = gen.next(); while (!step.done);
  return step.value;
} };
const scene = new T.Scene(), draw = raceWorld(scene, flat, jobs, { u });
const beacon = { start:[OX, OY] };
draw(null, car, OX, OY, beacon);
assert.equal(flat.raceProps.length, 2);
const flags = scene.children.find(m => m.count === 2);
assert(flags);
const initial = flat.raceProps, p = initial[0], c = motion(plain(0), 'D');
const build = () => buildSolids(flat, empty, OX, OY);
c.reset(p.x, p.y-7, 0);
c.settle(p.x, p.y-7, 0, 30);
c.set = build();
let impacts = 0;
run(c, .4, () => {
  impacts += c.core.tel.contacts.filter(t => t.prop).length;
  return {};
});
assert.equal(impacts, 1);
assert(p.body.released && c.speed > 20);
draw(null, car, OX, OY, beacon);
assert.equal(flat.raceProps, initial);
u.seconds.value = .4;
groundHeight = .14;
draw(null, car, OX-40, OY+30, beacon);
assert.equal(build().props.length, 1, '旗杆重复参与碰撞');
const matrix = new T.Matrix4();
flags.getMatrixAt(0, matrix);
assert(Math.abs(matrix.elements[5]) < .001, '旗杆未倒伏');
draw(null, car, OX, OY, null);
assert(!flat.raceProps && !build().props.length);
const roam = roamWorld(new T.Scene(), flat, {}, { u });
const event = { s:{}, actors:[], sheep:[], pen:{ x:OX, y:OY, R:5, ux:1, uy:0, off:11, side:1, road:3 } };
roam(event, car, OX, OY, .1, null, true);
assert.equal(build().walls.length, 15, '羊圈的 13 片围栏与两翼');
roam(event, car, OX, OY, .1, null, false);
assert.equal(build().walls.length, 0);
roam(null, car, OX, OY, .1, null, true);
assert(!flat.roamProps);
console.log({ total, impacts, pen:15 });
