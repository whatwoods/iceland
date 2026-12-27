// node tools/drive/light-continuity.mjs。检查车流淡入、车灯姿态、后视镜和湿地光池的连续性。
import assert from 'node:assert/strict';
import * as T from 'three';
import garage from '../../src/generated/garage.js';
import { lampUniforms } from '../../src/world/lamps.js';
import { nightLights } from '../../src/world/night-lights.js';
import { roadCars } from '../../src/world/road-cars.js';
import { fixtureFade } from '../../src/world/fixture-fade.js';

const u = { ...lampUniforms(), daylight: { value: 0 }, wetness: { value: 1 } };
const scene = new T.Scene(), street = [];
const light = nightLights(scene, { u }, () => street), reflect = roadCars(u);
const cloud = scene.children[0], { position, halo, color } = cloud.geometry.attributes;
const player = { id: 'D', x: 0, y: 0, h: 0, heading: 0, core: { wheels: [] }, finish: { brakeLamp: { value: 0 } } };
const car = (x, y) => ({ x, y, h: 0, ux: 0, uy: -1, width: 1.8, length: 4, cover: 1 });
const close = (a, b) => assert.ok(Math.abs(a-b) < .0001, a+' / '+b);
assert.ok(cloud.layers.isEnabled(6) && !cloud.layers.isEnabled(1));
for (const frame of [null, { height: 80 }]) {
  cloud.onBeforeRender({ domElement: { height: 720 }, getRenderTarget: () => frame });
  assert.equal(cloud.material.uniforms.pixels.value, frame?.height ?? 720);
}
let samples = 0;
for (const [id, { length, width }] of Object.entries(garage)) {
  const v = { ...car(.7, 54), length, width, pitch: .18, viewYaw: Math.PI - .19 };
  const axis = Math.sin(v.viewYaw), forward = Math.cos(v.viewYaw);
  for (const field of ['cover','fade']) for (const k of [0, .001, .25, .5, .95, 1]) {
    delete v.cover;
    v[field] = k;
    light(player, [v], -256, 512, 2, true);
    assert.equal(cloud.geometry.drawRange.count, k ? 4 : 0, id);
    assert.equal(u.lampN.value, Number(k > 0));
    samples++;
    if (!k) continue;
    close(u.lampC.value[0].x, 15*k);
    for (let i = 0; i < 4; i++) {
      const dir = i % 2 ? -1 : 1;
      close(color.getX(i), dir > 0 ? k : .855*k);
      close(halo.getY(i), dir);
      close(halo.getZ(i), dir * axis);
      close(halo.getW(i), -dir * forward);
      const center = dir * length * .5, h = dir > 0 ? .66 : .76;
      close(position.getY(i), Math.cos(v.pitch)*h - Math.sin(v.pitch)*center);
      const x = position.getX(i) - 256 - v.x, y = 512 - position.getZ(i) - v.y;
      close(center*Math.cos(v.pitch) + h*Math.sin(v.pitch), x*axis + y*forward);
      close(Math.abs(x*forward - y*axis), width*.345);
    }
  }
}
let step = 0, previous = 0;
for (let d=1802; d>=1400; d--) {
  light(player, [car(0, d)], 0, 0, 2, true);
  const c = cloud.geometry.drawRange.count ? color.getX(0) : 0;
  assert.ok(c >= previous);
  step = Math.max(step, c-previous);
  previous = c;
}
assert.ok(step < .005 && previous === 1);
street.push(...[0,20,30,40,50].map(y => [5,y,5]));
let switchPower = 0;
for (const tier of [1,2]) for (const delta of [-.001, .001]) {
  player.y = (tier === 1 ? 15 : 25) + delta;
  light(player, [], 0, 0, tier, true);
  assert.equal(u.lampN.value, tier*2);
  switchPower = Math.max(switchPower, u.lampC.value[tier*2-1].x);
  assert.ok(u.lampC.value[0].x > 19.9);
}
assert.ok(switchPower < .0001);
street.length = 0;
player.y = 0;
const eye = new T.Vector3(0,2.7,6.5);
let energy = 0;
for (const delta of [-.001,.001]) {
  const others = [car(-3,8),car(-3,18),car(3,18+delta)];
  reflect(player,others,0,0,eye,true);
  // 最近对向车保留完整高光。两台 18 米外的车互换次序时不能跳过中间状态。
  close(u.wetLamp.value[2].w,6);
  const [left,right] = u.wetLamp.value.slice(4).sort((a,b) => a.x - b.x);
  close(left.x,-3); close(right.x,3);
  close(left.z,-16); close(right.z,-16-delta);
  close(left.w,6); close(right.w,6);
  energy = left.w + right.w;
  others.push(car(7,1));
  reflect(player,others,0,0,eye,true);
  assert.ok(u.nearCar.value[3].w < .0001);
}
close(energy,12);
// 逐毫米跨过灯束合并、分配与分离的阈值，合计能量与一阶位置不能阶跃。
let old;
for (let j = -8000; j <= 8000; j++) {
  reflect(player,[car(-3,8),car(-3,18),car(3,18+j/1000)],0,0,eye,true);
  const tail = u.wetLamp.value.slice(4);
  close(tail[0].w+tail[1].w,12);
  const x = tail.reduce((a,b) => a+b.x*b.w,0)/12;
  if (old != null) assert.ok(Math.abs(x-old)<.002);
  old = x;
}

// 以实岛 13877 号街道的格界为起点，模拟每秒 54 米、晚 58 帧才登记的灯位。
// 入场期间再次提交同一盏灯，新旧批次相同位置的覆盖率应继续上升。
const group = () => new T.InstancedMesh(new T.BoxGeometry(), new T.MeshLambertMaterial(), 16);
const box = group(), board = group(), fence = group(), clock = { value: 1 };
const batches = { box, board, fence, marker: group(), warn: group(), tunnelLamp: group() };
const fixtures = fixtureFade(batches, clock);
let source, maxChange = 0, last = 0;
for (let i = 0; i < 100; i++) {
  clock.value = 1 + i/60;
  if (i === 0 || i === 70 || i === 73) {
    fixtures.begin();
    if (i) {
      source = [357514.58,408120.2255,24];
      fixtures.lamp(source[0],source[1],source,0);
      fixtures.shop(source[0],source[1],source[0],source[1],2,0);
      fixtures.fence(source[0],source[1],0,true);
    }
    fixtures.commit();
  }
  fixtures.update(357610-i*.9,408081.93,0);
  if (!source) continue;
  const cover = source.cover ?? 1;
  const cut = m => m.geometry.attributes.fixtureCut;
  close(1-cut(box).getX(0),cover);
  close(1-cut(box).getX(1),cover);
  close(cut(box).getX(2),cut(board).getX(0));
  close(cut(fence).getX(0),cut(fence).getX(2));
  maxChange = Math.max(maxChange, Math.abs(cover-last));
  assert.ok(cover >= last);
  last = cover;
}
assert.ok(last === 1 && maxChange < .11);
// 每次向前移动一米，三种路牌与支柱、护栏与柱脚、洞口灯列均不能突然出现。
fixtures.begin();
fixtures.road('marker',0,0,0);
fixtures.road('tunnelLamp',0,0,0);
fixtures.road('board',0,0,0,0);
fixtures.road('warn',0,0,0,1);
fixtures.road('ford',0,0,1,2);
fixtures.road('box',0,0,3,-1,3);
fixtures.commit();
const read = (kind, i=0) => batches[kind].geometry.attributes.fixtureCut.getX(i);
let prev;
for (let x=950; x>=0; x--) {
  fixtures.update(x,0,0);
  const covers = [read('marker'),read('tunnelLamp'),read('board'),read('warn'),read('warn',1),read('box',3)];
  close(covers[2],read('box'));
  close(covers[3],read('box',1));
  close(covers[4],read('box',2));
  close(covers[5],read('box',4));
  close(covers[5],read('box',5));
  for (const [i,cut] of covers.entries()) {
    if (x>=900 || x<=350) assert.equal(cut,Number(x>=900));
    if (prev) assert.ok(cut<=prev[i] && prev[i]-cut<.035);
  }
  prev=covers;
}
console.log({ samples, step, switchPower, energy, maxChange });
