// 平地台架上量一套改装：0–100、极速、100–0、各路面侧向加速度。parts-sheet.mjs 和 p3-check.mjs 共用。
import { motion, plain, run, OX, OY, STEP } from './island.mjs';
const { SPECS } = await import('../../src/drive/specs.js');
export const K = 3.6;
export function rig(id, setup, surface = 0, kmh = 0) {
  const m = motion(plain(surface), id);
  m.settings.steeringAssist = true;
  m.reset(OX, OY, 0);
  if (setup) m.build(setup);
  m.settle(OX, OY, 0, kmh / K);
  return m;
}
/** 跑得过两百六的车量 0–200，其余 0–100：再快的车零到一百只看轮胎。 */
export const mark = (id) => (SPECS[id][1] > 260 || id === 'buggy' ? 200 : 100);
export function sprint(id, setup, sec = 60) {
  const m = rig(id, setup), to = mark(id);
  let at = 0;
  run(m, sec, (t) => {
    if (!at && m.speed * K >= to) at = t - STEP * (m.speed * K - to) / Math.max(.01, m.speed * K - m.was);
    m.was = m.speed * K;
    return { gas: 1 };
  });
  return [at || sec, m.speed * K];
}
export function stop(id, setup) {
  const m = rig(id, setup, 0, 100);
  run(m, 12, () => m.speed > .2 && { brake: 1 });
  return m.y - OY;
}
/** 六十公里转到底，后四秒侧向加速度的中位数：甩一下的尖峰不算。 */
export function lateral(id, setup, surface) {
  const m = rig(id, setup, surface, 60), all = [];
  run(m, 7, (t) => {
    if (t > 3) all.push(Math.abs(m.core.tel.ax) / 9.81);
    return { gas: Math.max(0, Math.min(1, .3 + (60 / K - m.speed) * .4)), steer: Math.min(1, t / 3) };
  });
  return all.sort((a, b) => a - b)[all.length >> 1];
}
/** [加速秒（0–100 或 0–200）, 极速, 刹停米, 柏油 g, 松软 g, 雪 g] */
export function measure(id, setup) {
  const [acc, top] = sprint(id, setup);
  return [acc, top, stop(id, setup), lateral(id, setup, 0), [1, 2, 3, 4].reduce((s, i) => s + lateral(id, setup, i), 0) / 4, lateral(id, setup, 5)];
}
