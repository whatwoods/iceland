// 车辆熟练和天赋：开着哪台车做事，熟练点就记给哪台。
// 效果全从 perks(p, 车号) 出，连段、结算、奖励只读它，不在别处判断是哪台车。
// 只动连段、克朗、经验和旅行，不碰手感和赛事用时。数字待用户真机定。
import { reward, payouts } from './progress.js';
import { on } from './bus.js';

/** 熟练点怎么来、每格多少点。 */
export const GAIN = {
  chain: (points) => (points < 60 ? 0 : Math.min(34, Math.round(Math.sqrt(points) * 0.55))),
  race: (seconds, medal, first) => Math.round(8 + (seconds / 60) * 4.5 + medal * 6 + (first ? 8 : 0)),
  // 没跑完也给一点路上的。
  lost: (seconds) => Math.round(Math.min(20, (seconds / 60) * 3)),
  challenge: (stars, old) => stars + Math.max(0, stars - old) * 6,
  trip: (seconds, medal) => Math.round(Math.min(150, (seconds / 60) * 4.5) + medal * 6),
};
export const COST = [90, 300, 760, 1500];
/** 最后一格要先点亮几格。 */
export const LAST_NEEDS = 6;
/** 头一次开着这台车在一个区做成事，给多少。 */
const WELCOME = 3000;

// 没有天赋时的值：1 的相乘，0 的相加。
const PLAIN = {
  hold: 0, guard: 0, top: 0, all: 1,
  drift: 1, jump: 1, rough: 1, near: 1, pass: 1, draft: 1, bend: 1, fast: 1,
  snowDrift: 1, gravel: 1, snow: 1, sand: 1, driftGrow: 0, bendStep: 0, wade: 0, fastTime: 0,
  raceMoney: 1, raceXp: 1, clean: 1, find: 1, challenge: 1, trip: 1, welcome: 0, travel: 0,
};
export const NONE = Object.freeze({ ...PLAIN });

// 天赋格：名字、图标、一句话、效果。
const N = {
  pass: ['见缝插针', 'nav', '超车多给一半', { pass: 1.5 }],
  fast: ['大脚油门', 'speed', '全速多给一半', { fast: 1.5 }],
  purse: ['奖金车手', 'trophy', '赛事克朗多两成', { raceMoney: 1.2 }],
  study: ['边跑边学', 'star', '赛事经验多三成', { raceXp: 1.3 }],
  near: ['贴身过', 'car', '擦身多给一半', { near: 1.5 }],
  draft: ['跟车', 'next', '贴尾多给一半', { draft: 1.5 }],
  hold: ['不断气', 'ring', '连段多撑一秒', { hold: 1 }],
  hold2: ['气更长', 'ring', '连段多撑一秒半', { hold: 1.5 }],
  guard: ['扛一下', 'lock', '每串头一次撞不断', { guard: 1 }],
  top: ['再加一倍', 'bolt', '倍率上限加一', { top: 1 }],
  bend: ['会过弯', 'curve', '好弯多给一半', { bend: 1.5 }],
  drift: ['横着走', 'curve', '漂移多三成', { drift: 1.3 }],
  jump: ['飞起来', 'lift', '飞跃多给一半', { jump: 1.5 }],
  rough: ['不走正路', 'rough', '越野多四成', { rough: 1.4 }],
  travel: ['熟门熟路', 'next', '地图快速旅行免车费', { travel: 1 }],
  welcome: ['初来乍到', 'flag', '每到一个新区，多给 3,000 克朗', { welcome: 1 }],
  find: ['寻宝', 'pin', '景点、温泉、遗车多给一半', { find: 1.5 }],
  dare: ['路边高手', 'star', '路边挑战多三成', { challenge: 1.3 }],
  trip: ['长途车', 'road', '公路之旅多三成克朗', { trip: 1.3 }],
};
export const LINES = { a: '速度', b: '技巧', c: '旅途' };
/** 四种骨架，每条线从浅到深。 */
const SHAPES = {
  racer: { a: ['pass', 'purse', 'fast'], b: ['bend', 'hold', 'top'], c: ['trip', 'travel'] },
  slider: { a: ['study', 'near'], b: ['drift', 'hold', 'top'], c: ['dare', 'welcome', 'travel'] },
  scout: { a: ['near', 'study'], b: ['rough', 'guard', 'hold2'], c: ['find', 'welcome', 'travel'] },
  hauler: { a: ['draft', 'purse'], b: ['jump', 'rough', 'top'], c: ['trip', 'travel', 'find'] },
};
/** 每台车：骨架，和只有它有的最后一格。 */
export const TREES = {
  D: ['scout', '小个子', 'car', '擦身三倍，哪儿都钻得过', { near: 3 }],
  C: ['slider', '弯中王', 'curve', '好弯三倍', { bend: 3 }],
  box: ['scout', '下水', 'water', '涉水也算连段', { wade: 1 }],
  open: ['racer', '敞篷日', 'sun', '一个好弯，倍率直接加一', { bendStep: 0.75 }],
  pickup: ['hauler', '满载而归', 'pin', '景点、温泉、遗车再翻倍', { find: 2 }],
  camper: ['hauler', '开它就行', 'camp', '随便做点什么，分都双倍', { all: 2 }],
  awd: ['slider', '雪地舞', 'snow', '冰雪上漂移翻倍', { snowDrift: 2 }],
  B: ['scout', '碾过去', 'rough', '撞什么都不断连段', { guard: Infinity }],
  coupe: ['slider', '停不下来', 'curve', '一串里越漂越值，最多翻倍', { driftGrow: 0.08 }],
  gt: ['racer', '绅士', 'trophy', '不用倒带拿第一，克朗加五成', { clean: 1.5 }],
  ev: ['racer', '无声', 'bolt', '贴尾三倍，前车听不见你', { draft: 3 }],
  buggy: ['hauler', '起飞', 'lift', '飞跃再翻倍', { jump: 2 }],
  classic: ['slider', '砂石皇后', 'rough', '砂石路上，什么都多一半', { gravel: 1.5 }],
  super: ['racer', '不抬脚', 'speed', '全速翻倍，两秒算一次', { fast: 2, fastTime: 2 }],
  mini: ['slider', '钻空子', 'car', '擦身翻倍，连段多撑半秒', { near: 2, hold: 0.5 }],
  giulia: ['slider', '老派巡游', 'road', '漂移多一半，公路之旅克朗多一半', { drift: 1.5, trip: 1.5 }],
  delta: ['scout', '雪辙', 'snow', '冰雪上的动作都多六成', { snow: 1.6 }],
  rx7: ['slider', '甩尾课', 'curve', '漂移翻倍，头一次撞不断', { drift: 2, guard: 1 }],
  civic: ['racer', '抢内线', 'nav', '超车翻倍，好弯多一半', { pass: 2, bend: 1.5 }],
  stratos: ['slider', '碎石弧', 'rough', '砂石多四成，漂移再多一半', { gravel: 1.4, drift: 1.5 }],
  duster: ['scout', '探水', 'water', '涉水也算连段，分数翻倍', { wade: 2 }],
  s14: ['slider', '连环摆', 'curve', '漂移多一半，连漂再加 5%，最多翻倍', { drift: 1.5, driftGrow: 0.05 }],
  m3: ['racer', '直道突围', 'speed', '超车翻倍，全速多六成', { pass: 2, fast: 1.6 }],
  a45: ['slider', '雪岭拉力', 'snow', '砂石多一半，冰雪漂移多七成半', { snowDrift: 1.75, gravel: 1.5 }],
  f150: ['hauler', '重装腾跃', 'lift', '飞跃翻倍，连段多撑一秒', { jump: 2, hold: 1 }],
  wrangler: ['scout', '攀岩', 'rough', '越野多七成半，每串再扛一次撞', { rough: 1.75, guard: 1 }],
  testa: ['racer', '连弯', 'curve', '好弯多八成，连段多撑一秒半', { bend: 1.8, hold: 1.5 }],
  p959: ['racer', '砂砾疾驰', 'rough', '砂石多八成，公路之旅克朗多一半', { gravel: 1.8, trip: 1.5 }],
  r8: ['racer', '破风', 'next', '贴尾和超车都翻倍', { draft: 2, pass: 2 }],
  baja: ['hauler', '黑沙冲浪', 'rough', '黑沙上翻倍，飞跃再多一半', { sand: 2, jump: 1.5 }],
  turbo: ['racer', '计时圈', 'trophy', '好弯倍率多加半倍，不倒带夺冠多四成克朗', { clean: 1.4, bendStep: 0.5 }],
  raid: ['hauler', '纵横荒原', 'rough', '越野翻倍，倍率上限再加一', { rough: 2, top: 1 }],
};

/** 一台车的九格：[{ id, line, depth, name, icon, text, perk, cost, after }] */
const trees = new Map();
export function tree(id) {
  if (trees.has(id)) return trees.get(id);
  const [shape, name, icon, text, perk] = TREES[id], out = [];
  for (const [line, keys] of Object.entries(SHAPES[shape]))
    keys.forEach((key, i) => {
      const [n, ic, t, k] = N[key];
      out.push({ id: line + i, line, depth: i, name: n, icon: ic, text: t, perk: k, cost: COST[i], after: i ? line + (i - 1) : null });
    });
  out.push({ id: 'x', line: 'x', depth: 3, name, icon, text, perk, cost: COST[3], after: null });
  trees.set(id, out);
  return out;
}

/** 这台车的熟练：points 还能花的，all 一共攒的，got 点亮的格，seen 去过的区。 */
export const bond = (p, id) => p.mastery[id] || { points: 0, all: 0, got: [], seen: [] };
function open(p, id) {
  const b = (p.mastery[id] ||= {});
  b.points ||= 0;
  b.all ||= 0;
  b.got ||= [];
  b.seen ||= [];
  return b;
}
/** 某格现在什么状态：got 亮了，ready 能点，poor 点不够，shut 前面的还没亮。 */
export function nodeState(p, id, node) {
  const b = bond(p, id);
  if (b.got.includes(node.id)) return 'got';
  if (node.id === 'x' ? b.got.length < LAST_NEEDS : node.after && !b.got.includes(node.after)) return 'shut';
  return b.points >= node.cost ? 'ready' : 'poor';
}
export const readyNodes = (p, id) => tree(id).filter((n) => nodeState(p, id, n) === 'ready');
/** 离下一格还差多少：给进度条。满了返回 null。 */
export function nextNode(p, id) {
  const open = tree(id).filter((n) => !['got', 'shut'].includes(nodeState(p, id, n)));
  return open.length ? open.reduce((a, b) => (b.cost < a.cost ? b : a)) : null;
}
export function light(p, id, nodeId) {
  const node = tree(id).find((n) => n.id === nodeId);
  if (!node || !p.owned.includes(id)) throw Error('这台车还不是你的');
  const state = nodeState(p, id, node);
  if (state === 'got') return node;
  if (state === 'shut') throw Error(node.id === 'x' ? '先点亮 ' + LAST_NEEDS + ' 格' : '先点亮前面那格');
  const b = open(p, id);
  if (state === 'poor') throw Error('还差 ' + (node.cost - b.points) + ' 熟练');
  b.points -= node.cost;
  b.got.push(node.id);
  return node;
}

const sums = new WeakMap();
/** 这台车点亮的天赋合起来的效果。每帧都会问，按点亮的格数记着。 */
export function perks(p, id) {
  const got = p.mastery?.[id]?.got;
  if (!got?.length || !TREES[id] || !p.owned.includes(id)) return NONE;
  const kept = sums.get(got);
  if (kept?.n === got.length) return kept.sum;
  const sum = { ...PLAIN };
  for (const node of tree(id)) {
    if (!got.includes(node.id)) continue;
    for (const [k, v] of Object.entries(node.perk)) sum[k] = PLAIN[k] ? sum[k] * v : sum[k] + v;
  }
  sums.set(got, { n: got.length, sum });
  return sum;
}
/** 连段里一招值几倍。kind 是招数的键，surface 是脚下的路面，times 是这一串里第几次。 */
export function weigh(q, kind, surface, times) {
  let k = (q[kind] ?? 1) * q.all;
  if (kind === 'drift') {
    if (surface >= 5) k *= q.snowDrift;
    k *= Math.min(2, 1 + q.driftGrow * (times - 1));
  }
  if (surface === 1) k *= q.gravel;
  if (surface === 2) k *= q.sand;
  if (surface >= 5) k *= q.snow;
  return k;
}
/** 赛后按天赋补钱、补经验，直接记进这场的奖励里，结算页照着显示。 */
export function raceBonus(p, race, gain, q) {
  if (!race.success) return;
  const clean = race.rank === 1 && !race.rewound ? q.clean : 1;
  const money = Math.round(gain.money * (q.raceMoney * clean - 1)), xp = Math.round(gain.xp * (q.raceXp - 1));
  if (!money && !xp) return;
  reward(p, money, xp);
  gain.money += money;
  gain.xp += xp;
}

/** car() 给当前车号；onGain(车号, 涨了多少, 又有一格能点) 用来在路上提示。 */
export function listen({ car, onGain = () => {}, onBonus = () => {} }) {
  const grow = (p, id, n) => {
    if (!n || !TREES[id] || !p.owned.includes(id)) return;
    const before = readyNodes(p, id).length, b = open(p, id);
    b.points += n;
    b.all += n;
    onGain(p, id, n, readyNodes(p, id).length > before);
  };
  const pay = (p, money, xp, why) => {
    if (money < 1 && xp < 1) return;
    reward(p, money, xp);
    onBonus(Math.round(money), why);
  };
  const visit = (p, id, region) => {
    if (!region || !TREES[id] || !p.owned.includes(id) || !perks(p, id).welcome) return;
    const b = open(p, id);
    if (b.seen.includes(region)) return;
    b.seen.push(region);
    pay(p, WELCOME, 0, '头一回来');
  };
  const offs = [
    on('chain', ({ p, points, car: id }) => grow(p, id, GAIN.chain(points))),
    on('race', ({ p, race, car: id, first }) => {
      grow(p, id, race.success ? GAIN.race(race.elapsed, race.medal, first) : GAIN.lost(race.elapsed));
      if (race.success) visit(p, id, race.event.region);
    }),
    on('challenge', ({ p, item, stars, old, car: id }) => {
      grow(p, id, GAIN.challenge(stars, old));
      const more = (Math.max(0, stars - old) / 3) * (perks(p, id).challenge - 1);
      if (more > 0) pay(p, payouts[item.type][0] * more, payouts[item.type][1] * more, '路边高手');
      if (stars) visit(p, id, item.region);
    }),
    on('trip', ({ p, trip, seconds, medal, money, car: id }) => {
      grow(p, id, GAIN.trip(seconds, medal));
      pay(p, (money || 0) * (perks(p, id).trip - 1), 0, '长途车');
      visit(p, id, trip.region);
    }),
    on('find', ({ p, item, kind }) => {
      const id = car(), more = perks(p, id).find - 1;
      if (more > 0 && payouts[kind]) pay(p, payouts[kind][0] * more, payouts[kind][1] * more, '寻宝');
      visit(p, id, item.region);
    }),
  ];
  return () => offs.forEach((off) => off());
}
