// 环岛护照：八个区的印记、压轴、区章和终章。规则见 docs/career.md。
// 印记全部由存档里已有的成绩算出，存档只记盖过的章和发过的小奖。
import { cars } from '../drivetrain.js';
import { addCar, eliteCar, levelOf, reward, winterCar } from './progress.js';
import { claimRelic } from './discovery-models.js';
import { tell } from './bus.js';
import { arrivalOf, trips } from './trips.js';

// 沿环线逆时针走一圈，最后拐进高地。
export const regions = [
  { id: 'capital', name: '雷克雅未克', host: '索拉', job: '机场拖车司机', cap: 'lava', need: 10, prize: 40000,
    hi: '钥匙拿好。这座岛一圈跑下来，护照就满了。', open: '熔岩又往公路上爬了，敢不敢抢在它前头？', done: '第一枚章。往东走，还有七枚。' },
  { id: 'golden', name: '黄金圈', host: '埃纳尔', job: '温室老板', cap: 'duel-01', need: 8, prize: 'open',
    hi: '我种番茄，也开快车。', open: '湖边那条路，咱俩单独跑一趟。', done: '输得服气，MX-5 你开走。' },
  { id: 'south', name: '南岸', host: '古德伦', job: '海岸飞行员', cap: 'plane', need: 10, prize: 'pickup',
    hi: '抬头，那架小飞机是我的。', open: '你在地上，我在天上，维克见。', done: '头一回被车追上。' },
  { id: 'southeast', name: '冰川东南', host: '约恩', job: '冰川向导', cap: 'sunset', need: 9, prize: 120000,
    hi: '冰在走，只是走得慢。', open: '太阳落海之前，赶到钻石沙滩。', done: '今天的太阳等了你一会儿。' },
  { id: 'eastfjords', name: '东峡湾', host: '西加', job: '渡轮大副', cap: 'duel-04', need: 8, prize: 'awd',
    hi: '船一周一班，剩下的日子我都在山口。', open: '厄克西山口，全是碎石和回头弯。来吗？', done: '22B 归你，雪天记得开出来。' },
  { id: 'north', name: '北部', host: '拉芬', job: '追极光的人', cap: 'aurora', need: 11, prize: 'ev',
    hi: '白天睡觉，晚上追光。', open: '今晚有极光。绕湖一圈，让它亮起来。', done: '一点声音都没有，真好。' },
  { id: 'snaefellsnes', name: '斯奈山', host: '赫尔加', job: '黑教堂看门人', cap: 'duel-02', need: 7, prize: 'gt',
    hi: '教堂不上锁，油箱也别空着。', open: '草帽山下这条路，我不让你。', done: '这台车放了好些年，该有人开了。' },
  { id: 'highlands', name: '高地', host: '奥利', job: '山地救援队', cap: 'storm', need: 10, prize: 'buggy',
    hi: '这儿没信号，出门前跟我说一声。', open: '沙暴要合拢了，你先走，我断后。', done: '护照满了。回家的路，整圈都是你的。' },
];
export const byId = Object.fromEntries(regions.map((r) => [r.id, r]));
export const finale = { id: 'finale', name: '环岛终章', prize: 'super' };
const capOf = new Map(regions.map((r) => [r.cap, r]));
export const capitalOf = (event) => capOf.get(event?.id) || null;

const find = { sight: 1, hotspring: 1, relic: 2 };
let index = null;
/** 开局时把赛事、挑战、景点按区归好，后面每次算印记都从这里取。 */
export function chart(events, challenges, sites) {
  index = Object.fromEntries(regions.map((r) => [r.id, { events: [], challenges: [], sites: [] }]));
  // 名路十场（elite）不给印记，也不挡盖章。
  for (const e of events) if (!capOf.has(e.id) && !e.elite) index[e.region].events.push(e);
  for (const c of challenges) index[c.region]?.challenges.push(c);
  for (const s of sites) if (find[s.kind]) index[s.region]?.sites.push(s);
  return index;
}
/** 公路之旅整条 5 个印记，金牌 6 个；进区路 2 个。 */
export const tripMarks = (t, medal) => (t.arrive ? 2 : medal === 3 ? 6 : 5);
export function marks(p, id) {
  const { events, challenges, sites } = index[id];
  let race = 0, ran = 0, stars = 0, seen = 0;
  for (const e of events) {
    const f = p.finishes[e.id];
    if (f) {
      ran++;
      race += Math.max(1, f.medal);
    }
  }
  for (const c of challenges) stars += p.best[c.id]?.stars || 0;
  let road = 0;
  for (const t of [...trips.filter((t) => t.region === id), arrivalOf(id)]) if (t && p.trips[t.id]) road += tripMarks(t, p.trips[t.id].medal);
  for (const s of sites) if (p.discoveries.includes(s.id)) seen += find[s.kind];
  const star = Math.floor(stars / 3), need = byId[id].need, have = race + star + seen + road;
  return { race, ran, stars, star, seen, road, have, need, full: have >= need, ready: have >= need && ran > 0 };
}
export const stamped = (p, id) => p.stamps.includes(id);
export const stampCount = (p) => regions.filter((r) => p.stamps.includes(r.id)).length;
/** 第二圈：八场压轴换成冬天、A 级以上，各盖一枚银章。 */
export const secondOpen = (p) => stamped(p, 'finale');
export const second = (p) => Array.isArray(p.career.second) ? p.career.second : [];
export const winterCap = (event) => ({ ...event, id: event.id + '-winter', class: 'A', winter: true, medals: event.medals.map((s) => Math.round(s * 0.92)) });
/** 没有对手的计时类压轴：铜牌就行（第七期重算过牌线，现在的铜牌和原来的银牌差不多快）；极光跑完就行。 */
const PASS = 1;
/** 压轴拿第一；没有对手的看 PASS。 */
export const won = (race) => race.success && (race.fieldSize > 1 || race.ai?.length ? race.rank === 1 : race.medal >= PASS);

// 级别和季节由章数开；老存档等级够的照旧。
export const classNeeds = { D: 0, C: 1, B: 3, A: 5, S: 8 };
export const seasonNeeds = { summer: 0, autumn: 2, winter: 4 };
export function lockOf(p, event) {
  if (event.winter && !secondOpen(p)) return '先跑完环岛终章';
  const cap = capOf.get(event.id);
  if (cap && !stamped(p, cap.id)) {
    const m = marks(p, cap.id);
    if (!m.full) return '还差 ' + (m.need - m.have) + ' 个印记';
    if (!m.ran) return '先跑一场' + cap.name + '的赛事';
    return '';
  }
  const need = classNeeds[event.class] || 0, have = stampCount(p);
  return have >= need || (!event.elite && (p.career.old || 0) >= event.level) ? '' : '再盖 ' + (need - have) + ' 枚章';
}
export const seasonOpen = (p, season) =>
  stampCount(p) >= (seasonNeeds[season] || 0) || (p.career.old || 0) >= ({ autumn: 10, winter: 20 }[season] || 1);

/** 发一台车；已经有了就按车价六成折现。 */
export function give(p, prize) {
  if (typeof prize === 'number') {
    reward(p, prize, 0);
    return { money: prize };
  }
  if (p.owned.includes(prize)) {
    const money = Math.round(cars[prize].price * 0.6);
    reward(p, money, 0);
    return { car: prize, money };
  }
  p.owned.push(prize);
  return { car: prize };
}
const allSilver = (p) => regions.every((r) => second(p).includes(r.id));
export function silver(p, id) {
  const got = second(p);
  if (!secondOpen(p) || !regions.some((r) => r.id === id) || got.includes(id)) return null;
  p.career.second = [...got, id];
  const full = allSilver(p), money = full ? 300000 : 60000;
  reward(p, money, 400);
  const prize = { id, silver: true, money, count: p.career.second.length };
  if (full && addCar(p, winterCar)) prize.car = winterCar;
  return prize;
}
/** 老档已探索过的遗车、已拿下的银章和名路补发新车，既不收回旧车也不重发奖金。 */
export function restoreGarage(p) {
  p.owned = [...new Set(p.owned)];
  addCar(p, 'D');
  if (p.career.second) {
    const valid = [...new Set(second(p))].filter((id) => regions.some((r) => r.id === id));
    p.career = { ...p.career, second: valid };
  }
  p.liveries = [...new Set(p.liveries)];
  p.setup = { ...p.setup };
  for (const site of p.discoveries) claimRelic(p, site);
  if (allSilver(p)) addCar(p, winterCar);
  if (p.career.elite === 2) addCar(p, eliteCar);
}
/** 盖章。已经盖过返回 null。 */
export function stamp(p, id) {
  if (stamped(p, id)) return null;
  p.stamps.push(id);
  const got = give(p, id === 'finale' ? finale.prize : byId[id].prize);
  reward(p, 0, 400);
  tell('stamp', { p, id, got });
  return { id, ...got, count: stampCount(p) };
}
/** 老存档第一次进来：记下当时的等级，按旧规矩已经能跑的赛事不收回。 */
export function adopt(p) {
  if (!Array.isArray(p.stamps)) p.stamps = [];
  p.career.old = levelOf(p.xp);
}
/** 印记过半和攒满各发一次小奖；返回这次新到的一步。 */
export function pace(p, id) {
  const m = marks(p, id), done = p.career[id] || 0;
  const now = m.ready ? 2 : m.have * 2 >= m.need ? 1 : 0;
  if (now <= done) return null;
  p.career[id] = now;
  if (stamped(p, id)) return null;
  // 一趟公路之旅可同时过半和开压轴。合在同一张结算卡里，两份奖励都要发。
  const money = (done < 1 ? 6000 : 0) + (now === 2 ? 12000 : 0);
  reward(p, money, 120 * (now - done));
  return { id, step: now, money, marks: m };
}
/** 现在在忙哪个区：正在跑的区没盖章就是它，否则沿环线找下一个。 */
export function focus(p, near) {
  if (near && !stamped(p, near) && p.camps.includes(near)) return near;
  const open = regions.find((r) => p.camps.includes(r.id) && !stamped(p, r.id));
  return (open || regions.find((r) => !stamped(p, r.id)))?.id || null;
}
/** 唯一的下一步。run 是能跑的赛事里最近的，由调用方按车和位置给。 */
export function nextGoal(p, near, pick) {
  const id = focus(p, near);
  if (!id) return stamped(p, 'finale') ? { kind: 'free' } : { kind: 'finale', name: finale.name };
  const r = byId[id];
  if (!p.camps.includes(id)) return { kind: 'camp', region: id, name: r.name + '营地' };
  const m = marks(p, id);
  if (m.ready) return { kind: 'cap', region: id, event: r.cap, marks: m };
  return { kind: 'marks', region: id, marks: m, target: pick?.(id, m) || null };
}
