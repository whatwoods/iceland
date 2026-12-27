import { cars } from '../drivetrain.js';
import { tell } from './bus.js';
import { deal } from './deal.js';
export const levelXP = (level) => Math.round(75 * (level - 1) ** 1.93);
export function levelOf(xp) {
  let level = 1;
  while (level < 50 && xp >= levelXP(level + 1)) level++;
  return level;
}

export const payouts = {
  road: [7000, 320],
  circuit: [7000, 340],
  rally: [6500, 300],
  cross: [6500, 300],
  expedition: [11000, 520],
  duel: [7500, 330],
  showcase: [9000, 450],
  speed: [900, 85],
  zone: [1100, 115],
  drift: [1100, 115],
  jump: [900, 85],
  sight: [1500, 175],
  relic: [1000, 220],
  hotspring: [1200, 160],
  camp: [1800, 200],
  roadBook: [700, 120],
};
/** 只补缺少的车。旧档追溯、找遗车和独占奖励都不折现。 */
export function addCar(p, id) {
  if (!cars[id] || p.owned.includes(id)) return false;
  p.owned.push(id);
  return true;
}
export const winterCar = Object.values(cars).find((c) => c.source === 'winter')?.id;
export const eliteCar = Object.values(cars).find((c) => c.source === 'elite')?.id;

/** 营地换车与买车共用一道门槛。所有已拥有的车（包括老档买的奖励车）照常开。 */
export function equipPrice(p, id) {
  const car = cars[id];
  if (car && p.owned.includes(id)) return 0;
  if (car?.source === 'shop') return car.price;
  if (id === 'C') throw Error('首赛夺冠后解锁');
  if (car?.source === 'relic') throw Error('去荒原找这台遗车');
  if (car?.source === 'winter') throw Error('集齐八枚冬季银章');
  if (car?.source === 'elite') throw Error('拿下名路十场');
  throw Error('环岛护照奖励');
}

export function newProgress(car = 'D') {
  return {
    xp: 0,
    money: 0,
    km: 0,
    auroraKm: 0,
    offKm: 0,
    water: 0,
    jumps: 0,
    near: 0,
    topChain: 0,
    won: 0,
    races: 0,
    earned: 0,
    intro: 0,
    owned: [...new Set(['D', car])],
    camps: [],
    discoveries: [],
    badges: [], // 旧徽章，只用来换算成成就（feats.js）
    roads: [],
    finishes: {},
    best: {},
    ghosts: {},
    trips: {},
    dailyRace: null,
    setup: {},
    liveries: [],
    climate: null,
    coverage: '',
    daily: null,
    streak: 0,
    lastDay: '',
    ring: null,
    certificate: null,
    // 护照（career.js）、车辆熟练（mastery.js）、每周和转盘（week.js）
    stamps: [],
    career: {},
    mastery: {},
    week: null,
    spins: 0,
    prizes: {},
    // 成就（feats.js）、路遇（roam.js）
    feats: {},
    roam: {},
  };
}
export function reward(p, money, xp) {
  p.money += Math.round(money);
  p.earned += Math.round(money);
  const was = levelOf(p.xp);
  p.xp += Math.round(xp);
  for (let level = was + 1; level <= levelOf(p.xp); level++) tell('level', { p, level });
}
/** bonus 只加在钱上。 */
export function award(p, kind, multiplier = 1, bonus = 1) {
  const [money, xp] = payouts[kind];
  reward(p, money * multiplier * bonus, xp * multiplier);
  return [Math.round(money * multiplier * bonus), Math.round(xp * multiplier)];
}
const goals = [
  ['km', '行驶', 12, '公里'],
  ['offKm', '越野', 2, '公里'],
  ['jumps', '飞跃', 3, '次'],
  ['races', '完赛', 1, '场'],
  ['near', '擦身', 2, '次'],
  ['xp', '经验', 650, 'XP'],
];
export function dateKey(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
/** 奖励按“份”写：一场 D 级金牌是一份。第四期的数字都从这里换算，改 payouts 会一起动。 */
export const share = () => [payouts.road[0] * 1.25, payouts.road[1] * 1.25];
export const dayShare = 0.2;
// 每天一件小事。领过的日子按位记在 week.days 里，来回拨钟也只给一次。
export function dailyBook(p, today = dateKey()) {
  const day = Math.round(Date.parse(today) / 86400000),
    last = p.lastDay ? Math.round(Date.parse(p.lastDay) / 86400000) : -Infinity;
  const paid = (p.week || (p.week = {})).days || (p.week.days = {}),
    slot = Math.floor(day / 7),
    bit = 1 << (day - slot * 7);
  if (p.daily?.date !== today) {
    if (day - last > 1) p.streak = 0;
    const [key, name, target, unit] = goals[deal(day, goals.length, 'day')];
    p.daily = { date: today, tasks: [{ key, name, target, unit, start: p[key], done: false }], done: !!(paid[slot] & bit) };
  }
  // 老存档当天还留着三件，只看第一件。
  p.daily.tasks.length = 1;
  const task = p.daily.tasks[0];
  if (p.daily.done || p[task.key] - task.start >= task.target) task.done = true;
  if (task.done && !p.daily.done) {
    p.daily.done = true;
    if (!(paid[slot] & bit)) {
      paid[slot] |= bit;
      if (day > last) {
        p.streak = day - last === 1 ? p.streak + 1 : 1;
        p.lastDay = today;
      }
      const [money, xp] = share();
      reward(p, money * dayShare, xp * dayShare);
      tell('daily', { p, date: today, streak: p.streak, fresh: day > last });
    }
  }
  return p.daily;
}
// 级别越高奖金越多；没跑出更好名次的重复赛给四成。
export const classPay = { D: 1, C: 1.6, B: 2.4, A: 3.2, S: 4 };
const again = 0.4;
export const PHYS = 3;
/** 困难难度的奖金倍数：只算有对手的赛事，计时赛难度不起作用。 */
export const HARD_PAY = 1.25;
/** 赛道挪过的赛事（events.js 里带 rev）：旧用时不再当最佳，旧幽灵丢掉，奖牌和名次留着。 */
export function retire(p, events) {
  for (const e of events) {
    const f = p.finishes[e.id];
    if (!e.rev || !f || f.rev === e.rev) continue;
    f.phys = 0;
    f.rev = e.rev;
    delete p.ghosts[e.id];
  }
}
export function settleRace(p, event, seconds, place, medal, success, rewound = false, hard = false) {
  // 换过物理：旧的用时不和新的比，奖牌和名次留着。倒过带的用时也不和干净的比。
  const best = p.finishes[event.id],
    time = best?.phys === PHYS ? best.seconds : Infinity,
    pb = success && !rewound && seconds < time;
  if (!success) return { money: 0, xp: 0, unlock: '', pb: false, before: p.xp };
  const before = p.xp;
  p.races++;
  if (place === 1) p.won++;
  const [money, xp] = award(p, event.special ? 'showcase' : event.type, [0.45, 0.75, 1, 1.25][medal] * (classPay[event.class] || 1) * (best && best.medal >= medal ? again : 1), hard ? HARD_PAY : 1);
  p.finishes[event.id] = {
    seconds: rewound ? (time < Infinity ? time : seconds) : Math.min(time, seconds),
    phys: rewound && time === Infinity ? 0 : PHYS,
    medal: Math.max(best?.medal || 0, medal),
    place: Math.min(best?.place ?? Infinity, place),
    ...(event.rev && { rev: event.rev }),
  };
  let unlock = '', welcome = 0;
  if (event.intro && place === 1 && p.intro < 4) {
    // 首赛第一次赢随钥匙给一笔整备金，开营后直接去跑长途的人也能先逛商店。
    welcome = 5000;
    reward(p, welcome, 0);
    addCar(p, 'C');
    p.intro = 4;
    unlock = cars.C.name;
  }
  return { money: money + welcome, xp, unlock, pb, before };
}
