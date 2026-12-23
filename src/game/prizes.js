// 转盘的奖池和存档。券只能在游戏里挣，没有任何别的来源。
// p.spins 剩几张券；p.prizes：seed 这份存档的种子；n 抽过几次；dry 连着几次没出好东西；
// liveries 有了的涂装；last 最近几次；level 等级券发到第几张。
import { cars } from '../drivetrain.js';
import { dice } from './deal.js';
import { liveryOf, wheelLiveries } from './liveries.js';
import { share } from './progress.js';

// p 是概率，界面上照这张表写；share 是几份克朗。
// 车只有这四台：Huracán、各区盖章奖励的车、九十一万的 quattro 都不进。
export const pool = [
  { id: 'small', kind: 'cash', share: 0.8, p: 0.4 },
  { id: 'middle', kind: 'cash', share: 1.6, p: 0.26 },
  { id: 'large', kind: 'cash', share: 5, p: 0.15 },
  { id: 'livery', kind: 'livery', p: 0.16, good: true },
  { id: 'camper', kind: 'car', p: 0.012, good: true },
  { id: 'box', kind: 'car', p: 0.01, good: true },
  { id: 'coupe', kind: 'car', p: 0.005, good: true },
  { id: 'B', kind: 'car', p: 0.003, good: true },
];
export const PITY = 10; // 连着九次没有涂装或车，第十次一定有
export const FULL = 1.6; // 涂装拿齐以后折几份
export const TRADE = 0.6; // 已经有的车折车价几成
/** 整百的克朗。 */
export const cash = (units) => Math.round((share()[0] * units) / 100) * 100;

export function wallet(p) {
  const z = p.prizes || (p.prizes = {});
  if (!Number.isFinite(z.seed)) z.seed = Math.floor(Math.random() * 4294967296);
  z.n = z.n || 0;
  z.dry = z.dry || 0;
  if (!z.liveries) z.liveries = [];
  if (!z.last) z.last = [];
  if (!Number.isFinite(p.spins)) p.spins = 0;
  return z;
}
export function addTickets(p, n) {
  wallet(p);
  p.spins += n;
}
/** 新的返回 true，已经有了返回 false。 */
export function addLivery(p, id) {
  const z = wallet(p);
  if (z.liveries.includes(id)) return false;
  z.liveries.push(id);
  return true;
}
/** 由种子和次数定下抽中哪一格，不看别的。 */
export function pick(seed, n, dry) {
  const next = dice(seed + ':' + n), list = dry >= PITY - 1 ? pool.filter((v) => v.good) : pool;
  let r = next() * list.reduce((s, v) => s + v.p, 0);
  return [list.find((v) => (r -= v.p) < 0) || list[list.length - 1], next];
}
/** 抽一次：扣券、发奖都在这里做完，动画只是照着结果演。没有券返回空。 */
export function draw(p) {
  const z = wallet(p);
  if (p.spins < 1) return null;
  const [slot, next] = pick(z.seed, z.n, z.dry), out = { kind: slot.kind, id: slot.id, money: 0 };
  p.spins--;
  z.n++;
  z.dry = slot.good ? 0 : z.dry + 1;
  if (slot.kind === 'cash') out.money = cash(slot.share);
  else if (slot.kind === 'livery') {
    // 先给没有的，全有了折克朗。
    const left = wheelLiveries.filter((l) => !z.liveries.includes(l.id));
    if (left.length) addLivery(p, (out.id = left[Math.floor(next() * left.length)].id));
    else Object.assign(out, { id: wheelLiveries[Math.floor(next() * wheelLiveries.length)].id, twice: true, money: cash(FULL) });
  } else if (p.owned.includes(slot.id)) Object.assign(out, { twice: true, money: Math.round((cars[slot.id].price * TRADE) / 100) * 100 });
  else p.owned.push(slot.id);
  p.money += out.money;
  p.earned += out.money;
  z.last = [out, ...z.last].slice(0, 6);
  return out;
}
export const spaced = (n) => Math.round(n).toLocaleString('en-US').replace(/,/g, '\u00a0');
export const prizeName = (o) => (o.kind === 'cash' ? spaced(o.money) : o.kind === 'livery' ? liveryOf(o.id).name : cars[o.id].name);
