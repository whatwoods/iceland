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
    badges: [],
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
const milestones = [
  ['km', '上路', 10],
  ['km', '百公里', 100],
  ['km', '长途旅人', 1000],
  ['km', '横贯全岛', 3000],
  ['water', '初次涉水', 1],
  ['water', '河床常客', 20],
  ['auroraKm', '极光之下', 10],
  ['offKm', '荒原车辙', 10],
  ['offKm', '远离柏油', 100],
  ['jumps', '四轮离地', 1],
  ['jumps', '飞跃山脊', 30],
  ['near', '擦肩而过', 10],
  ['topChain', '连续漂移', 1000],
  ['topChain', '掌控节奏', 5000],
  ['won', '冲线', 1],
  ['won', '十场胜利', 10],
  ['races', '老车手', 48],
  ['earned', '第一桶金', 100000],
  ['earned', '百万克朗', 1000000],
  ['streak', '三日路书', 3],
];
export const badges = [
  ...milestones.map(([key, name, n]) => [name, (p) => p[key] >= n]),
  ['出营', (p) => p.camps.length >= 1],
  ['八方营火', (p) => p.camps.length === 8],
  ['收藏家', (p) => p.owned.length >= 8],
  ['全车库', (p) => p.owned.length === 14],
  ['筑路人', (p) => p.roads.length >= 10],
  ['道路志', (p) => p.roads.length >= 120],
  ['环岛一周', (p) => !!p.certificate],
  ['满天星', (p) => Object.values(p.best).filter((v) => v.stars === 3).length >= 30],
  [
    '南岸风景',
    (p, sites) =>
      sites
        .filter((s) => s.kind === 'sight' && s.region === 'south')
        .every((s) => p.discoveries.includes(s.id)),
  ],
  [
    '四十封明信片',
    (p, sites) => sites.filter((s) => s.kind === 'sight').every((s) => p.discoveries.includes(s.id)),
  ],
];
export function checkBadges(p, sites) {
  for (const [name, earned] of badges) {
    if (!p.badges.includes(name) && earned(p, sites)) {
      p.badges.push(name);
      reward(p, 0, 100);
    }
  }
}

// 级别越高奖金越多；没跑出更好名次的重复赛给四成。
export const classPay = { D: 1, C: 1.6, B: 2.4, A: 3.2, S: 4 };
const again = 0.4;
export const PHYS = 3;
/** 困难难度的奖金倍数：只算有对手的赛事，计时赛难度不起作用。 */
export const HARD_PAY = 1.25;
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
  };
  let unlock = '';
  if (event.intro && place === 1 && p.intro < 4) {
    if (!p.owned.includes('C')) p.owned.push('C');
    p.intro = 4;
    unlock = '高尔夫 GTI';
  }
  return { money, xp, unlock, pb, before };
}
