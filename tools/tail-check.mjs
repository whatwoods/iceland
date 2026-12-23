// 贴尾和飞跃的计数：挂在慢车后面十分钟挣多少，和认真比赛比。node tools/tail-check.mjs
import assert from 'node:assert/strict';
import data from '../src/generated/events.js';
import { AIR, Combo, DRAFT } from '../src/game/activities.js';
import { newProgress, settleRace } from '../src/game/progress.js';

const dt = 1 / 60, hit = { s: {} };
/** 跟着一串慢车开 minutes 分钟：每 swap 秒前面换一台（0 不换），离开 gone 秒再跟上。 */
function follow(minutes, { swap = 0, gone = 0, v = 20 } = {}) {
  const c = new Combo(), p = newProgress(), cars = [];
  c.top = 50;
  for (let t = 0; t < minutes * 60; t += dt) {
    const car = { id: 'C', x: 0, y: v * t, heading: 0, speed: v, slip: 0, impact: 0, hit, km: (v * t) / 1000, surface: 0 };
    const k = swap ? Math.floor(t / swap) : 0, away = swap && t % swap < gone;
    cars[k] ||= {};
    Object.assign(cars[k], { x: 0, y: car.y + (away ? 35 : 10), ux: 0, uy: 1 });
    c.step(dt, car, p, null, [cars[k]], false, null);
  }
  c.timer = 0;
  c.step(0, { id: 'C', speed: 0, slip: 0, impact: 0, hit, km: 0 }, p);
  return p;
}
const race = newProgress();
settleRace(race, data.events[0], 180, 2, 2, true);
const perTen = (race.xp / data.events[0].medals[1]) * 600;
const one = follow(10), swapped = follow(10, { swap: 40, gone: 4 });
console.log('跟一台慢车十分钟：' + one.xp + ' 经验，最高连段 ' + one.topChain);
console.log('每四十秒换一台跟，十分钟：' + swapped.xp + ' 经验，最高连段 ' + swapped.topChain);
console.log('D 级公路赛跑银牌，折成十分钟：' + Math.round(perTen) + ' 经验，另有 ' + Math.round((race.money / data.events[0].medals[1]) * 600) + ' 克朗');
assert(one.xp < perTen * 0.1 && swapped.xp < perTen, '跟车比比赛还划算');
assert(one.topChain < 800, '跟车白拿“一口气”');
// 离开够久再算一回。
{ const c = new Combo(), p = newProgress(), o = {}; let n = 0; const add = c.add.bind(c); c.add = (...a) => { n++; add(...a); };
  const go = (s, gap) => { for (let t = 0; t < s; t += dt) { Object.assign(o, { x: 0, y: gap, ux: 0, uy: 1 }); c.step(dt, { id: 'C', x: 0, y: 0, heading: 0, speed: 20, slip: 0, impact: 0, hit, km: 0 }, p, null, [o]); } };
  go(20, 10); assert.equal(n, DRAFT.times); go(10, 39); go(20, 10); assert.equal(n, DRAFT.times, '离开十秒不重算'); go(DRAFT.away + 2, 39); go(20, 10); assert.equal(n, DRAFT.times * 2, '离开够久重算'); }
// 小跳给分不计数，半秒以上才计数。
for (const [air, points, jumps] of [[0.1, false, 0], [0.3, true, 0], [0.6, true, 1]]) {
  const c = new Combo(), p = newProgress();
  for (let t = 0; t < air; t += dt) c.step(dt, { id: 'C', x: 0, y: 0, heading: 0, speed: 20, slip: 0, impact: 0, hit: null, km: 0, air: true }, p);
  c.interval = 9; c.kinds = {};
  c.step(dt, { id: 'C', x: 0, y: 0, heading: 0, speed: 20, slip: 0, impact: 0, hit, km: 0, air: false }, p);
  assert.equal(!!c.kinds['飞跃'], points); assert.equal(p.jumps, jumps, air + ' 秒');
}
console.log('滞空 ' + AIR.trick + ' 秒给连段分，' + AIR.count + ' 秒以上才算飞起来一次');
console.log('贴尾检查全部通过');
