// 用车库车辆的实际轮位穿过同一段平路，验证压线方向和过桥轴序。
import assert from 'node:assert/strict';
import { cars, motion, plain, run, OX, OY } from './island.mjs';
const { roadContact } = await import('../../src/audio/field.js');

const road = { half: 3, edge: { attr: ['1', '', 0, 2, 0, 0] } };
const bridge = { half: 1.9, edge: { attr: ['1', '', 0, 1, 1, 0] } };
const flat = plain(0);
flat.contact = (x, y, h, r) => {
  const s = y >= OY + 10 && y < OY + 33 ? bridge : road;
  r.h = r.gravelFraction = 0;
  r.hit = Object.assign(r.nearest, { s, d: Math.abs(x - OX), x: OX, y });
  return r;
};

for (const id of Object.keys(cars)) {
  const m = motion(flat, id), f = {};
  const { front, wheelbase } = m.core.spec;
  for (const side of [-1, 1]) {
    m.reset(OX + side * (road.half + .3 - front.track / 2), OY, 0);
    run(m, .1);
    roadContact(f, m);
    assert(f.shoulder > .7 && side * f.shoulderPan > .95, id + ' 压边方向');
  }
  for (const w of m.core.wheels) { w.other = 5; w.mix = .5; }
  roadContact(f, m);
  assert(f.shoulder > .35 && f.shoulder <= .5, id + ' 半幅积雪');
  for (const w of m.core.wheels) { w.surface = 6; w.mix = 0; }
  roadContact(f, m);
  assert.equal(f.shoulder, 0, id + ' 结冰');
  for (const w of m.core.wheels) { w.surface = 0; w.load = 0; }
  roadContact(f, m);
  assert.equal(f.shoulder, 0, id + ' 离地');
  m.reset(OX, OY, 0);
  m.settle(OX, OY, 0, 20);
  const states = [], at = [];
  run(m, 2.6, () => {
    roadContact(f, m);
    if (states.at(-1) !== f.deck) {
      states.push(f.deck);
      at.push(m.y);
    }
    if (f.deck === 3) assert.equal(f.bridge, 1, id + ' 窄桥');
    assert.equal(f.shoulder, 0, id + ' 居中');
    return {};
  });
  assert.deepEqual(states, [0, 1, 3, 2, 0], id + ' 上下桥');
  for (const i of [2, 4]) assert(Math.abs(at[i] - at[i - 1] - wheelbase) < .36, id + ' 前后轴间距');
}
console.log(Object.keys(cars).length + ' 台车的压边方向、冰雪、离地静音、上下桥轴序和间距通过');
