// 漂移台架：手刹甩尾一段 310 m，按游戏的算法计分。node tools/drive/drift.mjs
import { cars, motion, plain, run, STEP, OX, OY, events } from './island.mjs';
const rows = {};
for (const id of Object.keys(cars)) {
  rows[id] = {};
  for (const [name, surf] of [['柏油', 0], ['砂石', 1]]) {
    const m = motion(plain(surf), id);
    m.reset(OX, OY, 0);
    m.settle(OX, OY, 0, 17);
    let d = 0, score = 0, t = 0, side = 1, last = 0, over = 0;
    while (d < 310 && t < 40) {
      const k = t % 2.2;
      if (k < last) side = -side;
      last = k;
      m.step(STEP, { gas: k > .4 ? .9 : .2, brake: 0, hand: k < .4 && m.speed > 9, steer: k < 1.3 ? side * .8 : 0 });
      const v = Math.abs(m.speed);
      d += v * STEP; t += STEP;
      if (v > 5) score += v * m.slip * STEP * 6;
      if (v > 7 && m.slip > .22) over += STEP;
    }
    rows[id][name] = Math.round(score);
    rows[id][name + '连击%'] = Math.round(100 * over / t);
  }
}
console.table(rows);
console.log('漂移段', events.challenges.filter((c) => c.type === 'drift').map((c) => c.length + ' m ' + c.stars.join('/')).slice(0, 6));
process.exit(0);
