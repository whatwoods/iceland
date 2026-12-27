// 只走一条没有路肩的街道。完整七条进区路另见 pace-check.mjs。
import assert from 'node:assert/strict';
import './drive/hooks.mjs';
const { roam, roamLog, payOf, TOUR } = await import('../src/game/roam.js');
import { buildCourse } from '../src/game/course.js';
import { newProgress } from '../src/game/progress.js';

function driver({ touring = true, speed = 18, busy = false, tunnel = false } = {}) {
  const p = newProgress('C'), route = buildCourse(null, { points: [[0, 0], [4000, 0]] }), s = route.parts[0].s;
  s.edge.street = true;
  s.edge.attr[5] = +tunnel;
  p.intro = 5;
  const c = { id: 'C', spec: { grade: 'C' }, x: 0, y: 0, speed, impact: 0, heading: Math.PI / 2, hit: { s, t: 0 } };
  let saved = 0, chip;
  const notes = [], sounds = [];
  const g = roam({
    roads: { next: () => null }, ground: {}, camps: [{ id: 'north', start: [4000, 0] }],
    env: { u: { daylight: { value: 1 }, cloud: { value: 0 }, curtain: { value: 0 }, sun: { value: { y: 1 } } }, read: () => ({ season: 'summer', weather: 'clear' }) },
    car: () => c, progress: () => p, settings: () => ({}), staged: () => false, tour: () => touring, route: () => route,
    setNav: () => assert.fail('路测不能更改导航'), chip: (v) => (chip = v), say: (name) => notes.push(name),
    chime: (s) => sounds.push(s), save: () => saved++,
  });
  function run(seconds, v = speed) {
    c.speed = v;
    for (let i = 0; i < seconds * 20 && c.x < route.length; i++) {
      route.progress = c.x += v / 20;
      c.hit.t = c.x / route.length;
      g.step(1 / 20, false, busy);
      g.draw();
    }
  }
  run(95);
  return { p, g, c, notes, sounds, run, leave: () => (touring = false), get chip() { return chip; }, get saves() { return saved; } };
}

// 普通驾驶、高速掠过、隧道和正在提示时不插话。
for (const o of [{ touring: false }, { speed: 34 }, { busy: true }, { tunnel: true }]) {
  const d = driver(o);
  d.run(200, o.speed);
  assert.equal(d.notes.length, 0);
  assert.equal(d.g.scene, null);
  assert.equal(d.saves, 0);
}
// 不减速只问一次，无奖励、无失败提示。驶离后不重复。
{
  const d = driver();
  assert.equal(d.g.scene.kind, 'radio');
  assert.equal(d.g.scene.actors.length, 0);
  d.run(200);
  assert.deepEqual(d.notes, ['营地电台']);
  assert.equal(d.g.scene, null);
  assert.equal(d.p.money, 0);
  assert.equal(d.saves, 0);
  assert.equal(d.sounds.length, 0);
  assert.equal(roamLog(d.p), null);
  d.p.roam.kinds.dash = { met: 1, done: 1 };
  assert(!roamLog(d.p).some((k) => k.id === 'radio'));
}
// 倒带会还原没测完的里程。完事只结算一次，奖励乘进区路折扣。
{
  const d = driver();
  d.run(18, 13);
  assert(d.g.engaged);
  const left = d.chip.side;
  d.c.x -= 6 * 13;
  d.g.scrub(6, true);
  d.run(1, 13);
  assert(d.chip.side > left + 55);
  d.run(65, 13);
  d.g.scrub(15, true);
  d.run(30, 13);
  const [money, xp] = payOf('radio', TOUR.pay, 'C', false);
  assert.deepEqual([d.p.money, d.p.xp, d.saves], [money, xp, 1]);
  assert.equal(d.g.scene, null);
  assert.equal(d.chip, null);
  assert.equal(roamLog(d.p).find((k) => k.id === 'radio').done, 1);
  assert.deepEqual(d.sounds, ['gate', 'medal']);
}
for (const fault of ['speed', 'crash', 'off', 'cancel']) {
  const d = driver();
  d.run(5, 13);
  assert(d.g.engaged);
  if (fault === 'cancel') d.leave();
  if (fault === 'off') d.c.y = 50;
  if (fault === 'crash') d.c.impact = 0.5;
  d.run(5, fault === 'speed' ? 24 : 13);
  assert.equal(d.g.scene, null);
  assert.equal(d.p.money, 0);
  assert.equal(d.p.xp, 0);
  assert.equal(d.saves, +(fault !== 'cancel'));
}
console.log('电台路测：正常驾驶、高速静默、忽略、接受、倒带、奖励、失败和取消通过');
