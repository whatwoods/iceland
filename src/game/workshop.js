// 改装台：买件、换件、滑块、三套预设，只改存档里的 setup；物理数字在 drive/parts.js。
// setup：六件各装到第几档，parts 买过哪些，tune 滑块，set 现在用哪套，sets 另外几套存着的样子。
import { cars, tune } from '../drivetrain.js';
import { PARTS, SETS, SLIDES, partPrice, scoreOf } from '../drive/parts.js';
import sheet from '../generated/parts-sheet.js';

export const owned = (setup, key) => setup.parts?.[key] || [0, setup[key] || 0];
export const priceOf = (id, key, level, setup = {}) => (owned(setup, key).includes(level) ? 0 : partPrice(cars[id].price, key, level));
/** 买过这一类的任何一件，对应的滑块就开放。 */
export const canTune = (setup, slide) => owned(setup, SLIDES[slide].part).some((v) => v > 0);
/** 老存档没有选过套，按装着的胎认。 */
export const activeSet = (setup = {}) => setup.set || ['road', 'gravel', 'snow', 'road'][setup.tyres || 0];
const num = (n) => n.toLocaleString('en-US').replace(/,/g, '\u00a0');

function base(p, id) {
  if (!p.owned.includes(id)) throw Error('这台车还不是你的');
  return (p.setup[id] ||= {});
}
/** 装一件，没买过就扣钱。返回花了多少。 */
export function fitPart(p, id, key, level) {
  const setup = base(p, id);
  if (!PARTS[key]?.levels[level]) throw Error('没有这一档');
  const cost = priceOf(id, key, level, setup);
  if (p.money < cost) throw Error('还差 ' + num(cost - p.money) + ' 克朗');
  const have = owned(setup, key).slice();
  p.money -= cost;
  if (!have.includes(level)) have.push(level);
  (setup.parts ||= {})[key] = have;
  setup[key] = level;
  return cost;
}
export function slide(p, id, key, value) {
  const setup = base(p, id);
  if (!SLIDES[key] || !canTune(setup, key)) throw Error('先装' + PARTS[SLIDES[key]?.part]?.name);
  const next = { ...setup.tune }, v = Math.max(-5, Math.min(5, Math.round(value)));
  if (v) next[key] = v;
  else delete next[key];
  setup.tune = next;
}
/** 一键还原：这一套的滑块全回到中间，件不动。 */
export function resetTune(p, id) {
  base(p, id).tune = {};
}
/** 换一套：胎、悬挂和滑块一起换。头一次用某套，拿买过的件配一身合适的。 */
export function useSet(p, id, name) {
  const setup = base(p, id), now = activeSet(setup);
  if (!SETS[name]) throw Error('没有这一套');
  if (name === now) return void (setup.set = name);
  const sets = { ...setup.sets, [now]: { tyres: setup.tyres || 0, lift: setup.lift || 0, tune: { ...setup.tune } } };
  let next = sets[name];
  if (!next) {
    const plan = SETS[name], has = (key) => (owned(setup, key).includes(plan[key] ?? -1) ? plan[key] : null);
    const road = (key) => (name === 'road' ? Math.max(0, ...owned(setup, key).filter((v) => v === 3)) : setup[key] || 0);
    next = { tyres: has('tyres') ?? road('tyres'), lift: has('lift') ?? road('lift'), tune: Object.fromEntries(Object.entries(plan.tune || {}).filter(([k]) => canTune(setup, k))) };
  }
  delete sets[name];
  Object.assign(setup, { set: name, sets, tyres: next.tyres, lift: next.lift, tune: { ...next.tune } });
}

/** 车库的数字：台架量出的单件倍数乘起来，滑块按格数折算。 */
export function figures(id, setup = {}) {
  const row = sheet[id], out = row.base.slice();
  const mix = (k) => k?.forEach((v, i) => (out[i] *= v));
  for (const key of Object.keys(PARTS)) if (setup[key]) mix(row[key][setup[key] - 1]);
  for (const [key, v] of Object.entries(setup.tune || {})) if (v) mix(row[key][v > 0 ? 1 : 0].map((k) => 1 + ((k - 1) * Math.abs(v)) / 5));
  const [acc, top, stop, grip, rough, snow] = out;
  return { score: scoreOf(id, setup), grade: tune(id, setup).grade, acc, top, stop, grip, rough, snow, wade: tune(id, setup).wade };
}
