// 每周：按日期推出这一周的季节、主赛、单子、挑战、公路之旅，记进度、发奖。
// 全岛同一刻换周：北京时间周四晚八点。内容只由周号决定，不需要服务器。
// 存档在 p.week：
//   i 第几周；done 做完的位；gifts 领过的礼物位；paid 主赛已发的份数；main 三场成绩；
//   car 单子认的那台车；count 单子第二件的计数；from 坐进这台车时的里程；
//   follow 自由驾驶跟不跟本周季节；own 自己选的季节；snow 章数不够也要下雪的那一周；log 旧周 { 周号: [done, gifts, paid] }；days 每日领过的位。
import content from '../generated/events.js';
import locations from '../../docs/data/landmarks.json' with { type: 'json' };
import { cars, isTwoWheel } from '../drivetrain.js';
import { project } from '../world/projection.js';
import { trips } from './trips.js';
import { on, tell } from './bus.js';
import { seasonOpen } from './career.js';
import { deal, dice, shuffle } from './deal.js';
import { dayShare, levelOf, reward, share } from './progress.js';
import { addLivery, addTickets, cash, spaced, wallet } from './prizes.js';
import { weekLivery } from './liveries.js';

/** 测试里换掉它就能拨钟。 */
export const clock = { now: () => Date.now() };
export const EPOCH = Date.UTC(2026, 11, 17, 12);
const WEEK = 7 * 86400000;
export const weekAt = (ms) => Math.floor((ms - EPOCH) / WEEK);
export const weekEnds = (i) => EPOCH + (i + 1) * WEEK;
const mod = (a, n) => ((a % n) + n) % n;
export const seasons = ['summer', 'autumn', 'winter', 'spring'];
export const seasonName = { summer: '夏', autumn: '秋', winter: '冬', spring: '春' };
export const seasonAt = (i) => seasons[mod(i, 4)];

// ===== 数字都在这里 =====
// 分：每件值多少，合计 100。份：额外奖励，一份是一场 D 级金牌。
export const points = { main: 10, list: 7, spot: 5, trip: 12, day: 3 };
export const pays = {
  main: [2.5, 1.8, 1.3, 0.9, 0.7, 0.6, 0.5], // 主赛总分第几名
  list: 0.4,
  spot: 0.25,
  trip: 0.5,
  gifts: [
    { at: 50, share: 0.5, tickets: 1 },
    { at: 80, share: 1, tickets: 1, livery: true },
  ],
};
export const placePoints = [10, 8, 6, 5, 4, 3, 2];
// 对手按干路面开；这几种天气让他们慢一点（冬天的数是 tools/drive/race.mjs 加雪路跑出来的）。
const pace = { winter: 0.9, rain: 0.95, fog: 0.95 };
// 做完的位：主赛 0–2，单子 3–6，挑战 7–9，公路 10，每日 11–15。
const bit = { main: 0, list: 3, spot: 7, trip: 10, day: 11 };
const size = { main: 3, list: 4, spot: 3, trip: 1, day: 5 };

// ===== 这一周有什么 =====
const skies = {
  summer: [['午夜太阳', 'clear', 23.2], ['海风', 'wind', 16], ['阴天', 'cloudy', 11], ['晨雾', 'fog', 7.5]],
  autumn: [['落日', 'clear', 18], ['秋雨', 'rain', 14], ['大风', 'wind', 12.5], ['多云', 'cloudy', 15]],
  winter: [['下雪', 'snow', 12.5], ['极光夜', 'clear', 21.5], ['晴雪', 'clear', 13], ['寒风', 'wind', 14]],
  spring: [['雨后', 'cloudy', 10.5], ['早雾', 'fog', 8.5], ['长傍晚', 'clear', 18.5], ['春雨', 'rain', 13]],
};
const wild = id => cars[id]?.discipline === 'offroad';
const upTo = (g) => (id) => 'DCBAS'.indexOf(cars[id].grade) <= 'DCBAS'.indexOf(g);
// 每个主题至少容得下开局的 Jimny 或首赛赢的 GTI，新手也进得去。
export const rules = [
  { name: '小车杯', limit: 'C 级以下', fits: upTo('C'), types: ['road', 'circuit'], classes: 'DC' },
  { name: '越野杯', limit: '只收越野车', fits: wild, types: ['cross'], classes: 'DCB' },
  { name: '街道杯', limit: '什么车都行', fits: () => true, types: ['circuit'], classes: 'DCB' },
  { name: '两驱杯', limit: '只收两驱车', fits: isTwoWheel, types: ['road', 'circuit'], classes: 'DC' },
  { name: '泥地杯', limit: 'C 级以下', fits: upTo('C'), types: ['cross'], classes: 'DC' },
  { name: '长路杯', limit: 'B 级以下', fits: upTo('B'), types: ['road'], classes: 'CB' },
];
const drivers = ['比亚尼', '希尔达', '斯诺里', '卡特拉', '托尔', '弗蕾娅', '阿斯塔', '马格努斯', '莉娅', '埃利', '索尔维', '古纳尔'];
// 单子第二件：这台车拿手的事。kind 是连段里的名字（activities.js 的 tricks）。
const feats = { 漂移: 12, 飞跃: 4, 越野: 20, 好弯: 5, 全速: 4, 擦身: 4 };
// 第一版的发车顺序用于保持赛历随机数序列和已经发出的单子。新车单独洗牌。
const launch = {
  D: ['越野', '飞跃'], C: ['好弯', '漂移'], box: ['越野', '飞跃'], open: ['好弯', '漂移'], pickup: ['飞跃', '越野'], camper: ['擦身', '好弯'], awd: ['漂移', '越野'],
  B: ['越野', '飞跃'], coupe: ['漂移', '好弯'], gt: ['全速', '好弯'], buggy: ['飞跃', '越野'], ev: ['全速', '擦身'], classic: ['漂移', '越野'], super: ['全速', '漂移'],
};
const launchIds = Object.keys(launch), fleet = Object.keys(cars);
const traits = {
  road: ['好弯', '擦身'], gravel: ['漂移', '好弯'], offroad: ['越野', '飞跃'],
};
const strong = {
  ...launch, rx7: ['漂移', '好弯'], s14: ['漂移', '擦身'], m3: ['全速', '漂移'], f150: ['飞跃', '越野'],
  p959: ['好弯', '全速'], r8: ['全速', '好弯'], baja: ['飞跃', '越野'], turbo: ['好弯', '全速'],
};
const site = (id) => locations.find((s) => s.id === id);
const ordinary = content.events.filter((e) => !e.special && !e.intro && !e.elite);
const kept = new Map();
/** 第 i 周的内容。谁算都一样，只和周号有关。 */
export function weekOf(i) {
  if (kept.has(i)) return kept.get(i);
  const roll = dice('week' + i), season = seasonAt(i), rule = rules[deal(i, rules.length, 'rule')];
  const [skyName, weather, hour] = skies[season][deal(Math.floor(i / 4), 4, 'sky' + season)];
  const trip = trips[deal(i, trips.length, 'trip')];
  const pool = ordinary.filter((e) => rule.types.includes(e.type) && rule.classes.includes(e.class));
  const races = shuffle(pool, roll).slice(0, 3).sort((a, b) => a.length - b.length);
  // 三个挑战：同一片地方，一个拼速度、一个漂移、一个飞跃。
  const near = (types) => shuffle(content.challenges.filter((c) => c.region === trip.region && types.includes(c.type)), roll)[0];
  const spots = [near(['speed', 'zone']), near(['drift']), near(['jump'])].map((c) => ({ item: c, need: ['speed', 'zone'].includes(c.type) ? 2 : 1 }));
  // 拍照的地方：公路之旅的终点，终点没有名字就用起点。
  const named = trip.stops.filter((s) => typeof s === 'string'), sight = site(typeof trip.stops[trip.stops.length - 1] === 'string' ? named[named.length - 1] : named[0]);
  // 已经排好的赛程、对手和打卡点不能因为扩车库一起换掉。
  const oldOrder = shuffle(launchIds, roll);
  const order = i < 2 ? oldOrder : shuffle(fleet, dice('garage' + i));
  const star = i < 2 ? launchIds[deal(i, launchIds.length, 'star')] : fleet[deal(i - 2, fleet.length, 'loan')];
  const race = Object.fromEntries(['wild', 'road'].map((kind) => {
    const list = ordinary.filter((e) => !races.includes(e) && (kind === 'wild' ? ['cross', 'rally'] : ['road', 'circuit']).includes(e.type));
    const here = list.filter((e) => e.region === trip.region);
    return [kind, shuffle(here.length ? here : list, roll)[0]];
  }));
  const w = {
    i, season, trip, rule, races, spots, race, order: [star, ...order.filter((id) => id !== star)],
    sky: { name: skyName, season, weather, hour, pace: (pace[season] || 1) * (pace[weather] || 1) },
    sight: { id: sight.id, name: sight.name_zh, spots: [project(sight.lat, sight.lon), project(sight.camera.lat, sight.camera.lon)], reach: Math.max(400, Math.min(1500, sight.size.width_m)) },
    rivals: shuffle(drivers, roll).slice(0, Math.max(...races.map((e) => ({ cross: 3, circuit: 5 })[e.type] || 6))),
    livery: weekLivery(i),
    feat: Math.floor(roll() * 2),
  };
  if (kept.size > 80) kept.clear();
  kept.set(i, w);
  return w;
}
/** 单子跟着本周的车，借车也能做。 */
export function listOf(week, id) {
  const kind = (strong[id] || traits[cars[id].discipline])[week.feat];
  // 保留已发布车单的抽签顺序。新砂石车可以跑拉力，遇到需要长行程悬挂的越野赛就用同周的公路赛。
  const rough = wild(id) || id === 'classic' || (!launch[id] && cars[id].discipline === 'gravel' && week.race.wild.type === 'rally');
  const race = week.race[rough ? 'wild' : 'road'];
  return [
    { kind: 'sit', name: '开上' + cars[id].name, km: 1 },
    { kind: 'feat', feat: kind, need: feats[kind], name: kind + ' ' + feats[kind] + ' 次' },
    { kind: 'photo', name: '拍一张它和' + week.sight.name },
    { kind: 'race', race, name: '跑一场' + race.name },
  ];
}

// ===== 进度 =====
export const has = (w, kind, n = 0) => !!(w.done & (1 << (bit[kind] + n)));
export const count = (w, kind) => Array.from({ length: size[kind] }, (_, n) => +has(w, kind, n)).reduce((a, b) => a + b);
export const scoreOf = (done) => Object.keys(bit).reduce((sum, k) => sum + count({ done }, k) * points[k], 0);
export const score = (w) => scoreOf(w.done);
/** 取本周的存档；换周时把旧的结清。 */
export function thisWeek(p, now = clock.now()) {
  const i = weekAt(now), w = p.week || (p.week = {});
  if (!w.log) w.log = {};
  levelTickets(p);
  if (w.follow === undefined) {
    // 老存档里已经选过别的季节，就不去动它。
    const chosen = p.climate?.season;
    w.follow = !chosen || chosen === 'summer';
    w.own = chosen || 'summer';
  }
  if (w.i === i) return w;
  if (Number.isFinite(w.i)) {
    pays.gifts.forEach((_, k) => give(p, w, k));
    if (w.done) w.log[w.i] = [w.done, w.gifts, w.paid];
  }
  // 拨钟回到做过的周：做完的、领过的都还在，不会再给一次。
  const [done, gifts, paid] = w.log[i] || [0, 0, 0], week = weekOf(i);
  delete w.log[i];
  Object.assign(w, { i, done, gifts, paid, main: [null, null, null], count: 0, from: null, car: week.order[0] });
  return w;
}
function finish(p, w, kind, n, name, units = 0) {
  if (has(w, kind, n)) return;
  w.done |= 1 << (bit[kind] + n);
  if (units) reward(p, cash(units), share()[1] * units);
  tell('week', { p, name, points: points[kind], money: cash(units) });
}
/** 两份礼物：够分才给，一周一次。返回给了什么。 */
function give(p, w, k) {
  const g = pays.gifts[k];
  if (w.gifts & (1 << k) || score(w) < g.at) return null;
  w.gifts |= 1 << k;
  const money = cash(g.share), livery = g.livery ? weekOf(w.i).livery : null;
  p.money += money;
  p.earned += money;
  addTickets(p, g.tickets);
  // 已经有这套了就多给一张券。
  const fresh = livery && addLivery(p, livery.id);
  if (livery && !fresh) addTickets(p, 1);
  return { money, tickets: g.tickets + (livery && !fresh ? 1 : 0), livery: fresh ? livery : null };
}
export const claim = (p, k) => give(p, thisWeek(p), k);

// ===== 主赛 =====
/** 三场总分榜：[{ name, points, me }]，同分时玩家在前。 */
export function standings(w) {
  const week = weekOf(w.i), runs = w.main.filter(Boolean);
  return [{ name: '你', me: true, points: runs.reduce((s, r) => s + r.points, 0) }]
    .concat(week.rivals.map((name, k) => ({ name, points: runs.reduce((s, r) => s + (r.ai[k] || 0), 0) })))
    .sort((a, b) => b.points - a.points || !!b.me - !!a.me);
}
export const place = (w) => standings(w).findIndex((v) => v.me) + 1;
/** 第 n 场怎么开：交给 journey.start 的那份。 */
export function stage(week, n) {
  return { event: week.races[n], plan: { tag: { week: week.i, n }, sky: week.sky } };
}
function points4(r) {
  const order = r.ai.map((d, k) => ({ k, at: d.finish || Infinity, m: d.meters })).sort((a, b) => a.at - b.at || b.m - a.m);
  order.splice(r.rank - 1, 0, { me: true });
  const ai = [];
  order.forEach((v, n) => { if (!v.me) ai[v.k] = placePoints[n] || 0; });
  return { place: r.rank, points: placePoints[r.rank - 1] || 0, ai };
}
function mainRace(p, w, week, r, car) {
  const tag = r.plan?.tag;
  if (!tag || tag.week !== w.i || !week.rule.fits(car)) return;
  const run = points4(r), was = w.main[tag.n];
  if (!was || run.points > was.points) w.main[tag.n] = run;
  finish(p, w, 'main', tag.n, week.rule.name + '第' + '一二三'[tag.n] + '场');
  const now = place(w), left = w.main.findIndex((v) => !v);
  if (left < 0) {
    // 重跑能把名次刷上去，只补差额。
    const due = pays.main[now - 1] || 0, more = Math.max(0, due - w.paid);
    if (more > 0.001) {
      reward(p, cash(more), share()[1] * more);
      w.paid = due;
      r.note = week.rule.name + '总分第' + '一二三四五六七'[now - 1] + '，+' + spaced(cash(more)) + ' 克朗';
    } else r.note = week.rule.name + '总分第' + '一二三四五六七'[now - 1];
  } else {
    r.note = week.rule.name + ' ' + standings(w)[now - 1].points + ' 分，暂列第' + '一二三四五六七'[now - 1];
    const next = stage(week, left);
    r.follow = { ...next, name: '第' + '一二三'[left] + '场 ' + next.event.name };
  }
}

// ===== 单子 =====
const nextStep = (w) => [0, 1, 2, 3].find((n) => !has(w, 'list', n));
function step(p, w, n) {
  const list = listOf(weekOf(w.i), w.car);
  finish(p, w, 'list', n, list[n].name, pays.list);
}
/** 用这台车做了点什么，第一件自然就算过了。 */
function seated(p, w, car) {
  if (car !== w.car) return false;
  if (!has(w, 'list', 0)) step(p, w, 0);
  return true;
}
/** 自由驾驶时每秒看一次：换周、坐进那台车开了一公里没有。 */
export function weekTick(p, car) {
  if (p.intro < 3) return;
  const w = thisWeek(p);
  if (has(w, 'list', 0)) return;
  if (car.id !== w.car) w.from = null;
  else if (w.from === null || w.from > p.km) w.from = p.km;
  else if (p.km - w.from >= 1) step(p, w, 0);
}

// ===== 券 =====
/** 每升五级一张。按等级对账，老存档第一次进来一并补上。 */
export function levelTickets(p) {
  const z = wallet(p), due = Math.floor(levelOf(p.xp) / 5), had = z.level || 0;
  if (due > had) {
    z.level = due;
    addTickets(p, due - had);
  }
}

on('race', ({ p, race, car }) => {
  if (!race.success) return;
  const w = thisWeek(p), week = weekOf(w.i);
  mainRace(p, w, week, race, car);
  if (seated(p, w, car) && nextStep(w) === 3 && listOf(week, w.car)[3].race.id === race.event.id) step(p, w, 3);
});
on('chain', ({ p, car, kinds }) => {
  const w = thisWeek(p);
  if (!seated(p, w, car) || nextStep(w) !== 1) return;
  const it = listOf(weekOf(w.i), w.car)[1];
  w.count += kinds[it.feat] || 0;
  if (w.count >= it.need) step(p, w, 1);
});
on('photo', ({ p, car, x, y }) => {
  const w = thisWeek(p), s = weekOf(w.i).sight;
  if (seated(p, w, car) && nextStep(w) === 2 && s.spots.some(([a, b]) => Math.hypot(a - x, b - y) < s.reach)) step(p, w, 2);
});
on('challenge', ({ p, item, stars }) => {
  const w = thisWeek(p), n = weekOf(w.i).spots.findIndex((c) => c.item.id === item.id);
  if (n >= 0 && stars >= weekOf(w.i).spots[n].need) finish(p, w, 'spot', n, '本周挑战', pays.spot);
});
on('trip', ({ p, trip }) => {
  const w = thisWeek(p);
  if (weekOf(w.i).trip.id === trip.id) finish(p, w, 'trip', 0, '公路之旅 ' + trip.name, pays.trip);
});
on('daily', ({ p, streak, fresh }) => {
  const w = thisWeek(p), n = count(w, 'day'), [money] = share();
  if (n < size.day) w.done |= 1 << (bit.day + n);
  // 连着七天多一张券。
  const seven = fresh && streak % 7 === 0;
  if (seven) addTickets(p, 1);
  tell('week', { p, name: seven ? '连着 ' + streak + ' 天，券 +1' : '今天的小事', points: n < size.day ? points.day : 0, money: Math.round(money * dayShare) });
});
on('level', ({ p }) => levelTickets(p));

// ===== 季节 =====
/** 自由驾驶该用本周的季节就返回它，否则返回空。开场没走完的不跟。 */
export function roamSeason(p) {
  const w = thisWeek(p), s = seasonAt(w.i);
  if (!w.follow || p.intro < 5) return null;
  // 冬天路滑：章数不够的默认不下雪，自己打开才下。
  return s === 'winter' && !seasonOpen(p, s) && w.snow !== w.i ? null : s;
}

/** 最值得先做的：主赛（车合适）→ 单子 → 挑战 → 公路 → 今天的小事。 */
export function firstThing(p, w) {
  const week = weekOf(w.i);
  if (count(w, 'main') < 3 && p.owned.some(week.rule.fits)) return 'main';
  return ['list', 'spot', 'trip'].find((k) => count(w, k) < size[k]) || (p.daily?.done ? 'wheel' : 'day');
}
