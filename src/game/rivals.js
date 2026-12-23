// 普通赛事的对手开多快：看弯、看路面、看自己那台车。玩家快慢不影响对手，没有追赶。
// 名路十场走 elite.js 的 wish，终章八段还是固定车速（race.js 的 pace）。
import { advice } from '../world/advice.js';
import { SPECS } from '../drive/specs.js';

// ===== 数字都在这里，等用户真机定 =====
/** 难度：车速整体乘多少。 */
export const LEVEL = { easy: 0.8, normal: 0.97, hard: 1.07 };
/** 比普通玩家快的那几台，快出来的部分留几成：困难照实跑，普通和简单往中间收，领头的才追得上。 */
export const LEAD = { easy: 0.4, normal: 0.4, hard: 1 };
/** 野地上难开，普通和简单再松一点。 */
export const EASE = { cross: 0.95 };
/**
 * 普通难度下每台对手开到什么水平，和试玩驾驶员同一把尺子：0.45 很慢，0.6 普通，0.8 熟练。
 * 从慢到快，发车也按这个顺序。中间一台总跟普通玩家差不多快，最快的只比熟练玩家慢一点。
 * 改完跑 node tools/race-tune.mjs rivals，它把水平换成每场每台车的配速（events.js 的 vs）。
 */
export const FIELD = {
  road: [0.41, 0.47, 0.58, 0.61, 0.66, 0.73],
  circuit: [0.41, 0.5, 0.6, 0.65, 0.74],
  cross: [0.42, 0.6, 0.72],
  duel: [0.575],
};
/** 首赛拿第一才领 GTI，单独放松：水平 0.45 也要能赢。 */
export const FIRST = [0.3, 0.33, 0.35, 0.37, 0.39, 0.405];
export const levels = (e) => (e.intro ? FIRST : FIELD[e.type]) || [];
/** 第 i 台的配速：1 是水平 0.6 的开法。没有实测过的赛事按水平粗算。 */
export const paceOf = (e, i, level = 'hard') => {
  const v = e.vs?.[i] ?? Math.sqrt((levels(e)[i] ?? 0.6) / 0.6);
  return (v > 1 ? 1 + (v - 1) * LEAD[level] : v) * (level !== 'hard' && EASE[e.type] || 1);
};
/** 玩家的车高一档，对手跟着快多少：1 是全跟，0 是不管。 */
export const FOLLOW = 0.5;
/** 弯里和直道上，车的好坏占几成；其余按同级平均算，免得 Hiace 一出发就没影。 */
const CAR = 0.3;
const PAR = { D: { top: 172, mu: 1 }, C: { top: 200, mu: 1.05 }, B: { top: 210, mu: 1.08 } };
// 普通玩家的开法：弯里用到建议车速的几成（柏油、砂石、野地），直道用到极速的几成，窄路不超过多少米每秒。
const BEND = [0.89, 0.9, 0.79], TOP = 0.7, WILD = 19.2, NARROW = 19.2;
// 弯里的极限是普通开法的多少倍（水平 1 对 0.6），任何难度都不超过。
const EDGE = Math.sqrt(1 / 0.6);
/** 每台车平路全油门到 50、100 公里时速要几秒（tools/play-rivals.mjs 实测），起步和加速照它来。 */
const GO = {
  D: [3.7, 10.4], C: [2.9, 6.6], box: [3.3, 11.1], open: [2.1, 6.1], pickup: [2.6, 8.4], camper: [5.7, 20.6], awd: [1.6, 4.2],
  B: [2.5, 7.6], coupe: [2, 5.2], gt: [1.6, 3.4], buggy: [1.5, 3.7], ev: [1.8, 3.5], classic: [1.6, 3.3], super: [1.3, 2.6],
};
const GRIP = [1, 0.85, 0.75]; // 松软路面上加速打几折

const V50 = 50 / 3.6, V100 = 100 / 3.6;
const ground = (race, d) => (race.event.points ? 2 : race.course.parts[d.q.index]?.s.edge.attr[2] ? 1 : 0);
/** 同场的车从慢到快排，和配速的次序对上：不然 Hiace 会排在最快的位子上。 */
export const slowFirst = (ids) => ids.slice().sort((a, b) => GO[b][1] - GO[a][1]);
/** 想开多快。 */
export function aim(d, race) {
  const { event: e, course } = race, on = ground(race, d), [, kmh, spec, adapt] = SPECS[d.model], par = PAR[e.class] || PAR.B;
  // 代驾自己（race.auto）只看 factor。
  const k = d === race.auto ? d.factor : race.tempo * d.factor;
  const grip = Math.sqrt(((spec.tire?.mu ?? 0.95) * (adapt?.[[0, 1, 3][on]] || 1)) / par.mu);
  const bend = advice(course, d.meters + d.speed * 0.12) * BEND[on];
  const top = on === 2 ? WILD * k : Math.min(kmh * 0.98, TOP * k * (par.top + (kmh - par.top) * CAR)) / 3.6;
  return Math.min(top, bend * Math.min(EDGE * grip, k * (1 + (grip - 1) * CAR)), d.q.half < 2 ? NARROW * k : Infinity);
}
/** 这台车此刻最多加速多快，米每秒方。 */
export function pull(d, race) {
  const [a, b] = GO[d.model], v = d.speed, top = SPECS[d.model][1] / 3.6;
  const power = (V100 ** 2 - V50 ** 2) / 2 / (b - a);
  return Math.max(0, Math.min(V50 / a, power / Math.max(1, v)) * (1 - (v / top) ** 4) * GRIP[ground(race, d)]);
}
/** 玩家的车比赛事高一档时，对手快多少。strength 见 parts.js 的 rivalStrength。 */
export const tempo = (strength, level, grade) => (LEVEL[level] || 1) * (strength / ({ D: 0.73, C: 0.88, B: 1 }[grade] || strength)) ** FOLLOW;
