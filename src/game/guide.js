// 新手的头三十分钟：东西按进度一样一样露面，每样头一回出现时用一句话说清，只说一次。
// 老玩家做过的事够多，全都直接开着，也不再讲。
import { byId, classNeeds, marks, regions, stampCount } from './career.js';
import { levelOf } from './progress.js';

/** 做过多少事：一场赛事算两件，挑战、发现、公路之旅各算一件。 */
export const deeds = (p) =>
  Object.keys(p.finishes).length * 2 + p.discoveries.length + Object.values(p.best).filter((b) => b.stars).length + Object.keys(p.trips).length;
// 什么时候露面。锁的只是首页入口和提示，地图上哪儿都能去，分数照攒。
const gates = {
  garage: (p) => p.intro >= 4,
  events: (p) => p.intro >= 5,
  week: (p) => p.intro >= 5 && deeds(p) >= 6,
  trips: (p) => p.intro >= 5 && deeds(p) >= 8,
};
export const opened = (p, key) => !gates[key] || gates[key](p);

// 首赛需要低速靠近起点。有人驶过起点时导航已经结束，仍可点驾驶目标从护照直接进场。
export const entryRadius = 28, entrySpeed = 30 / 3.6;
export function firstRaceHint(meters, velocity, noRoute, unit) {
  const speed = Math.abs(velocity);
  if (noRoute && meters >= entryRadius) return '点这里，从护照去跑';
  if (meters < Math.max(150, speed * 8)) {
    if (speed >= entrySpeed) return unit === 'mile' ? '减到 18 英里/时进场' : '减到 30 公里/时以下进场';
    return meters < entryRadius ? '点“进场”，夺冠领车' : '靠近起点，点“进场”';
  }
  return '首场夺冠领车';
}

/** 讲解。late 的是后来才有的东西，老玩家也讲一次。when 成立就排上，say 返回 [标题, 一句话]。 */
const tips = [
  { id: 'marks', priority: true, when: (p) => !p.stamps.length, say: (p, x) => {
    const next = x.next(), id = p.camps.includes(next) ? next : 'capital', m = marks(p, id);
    if (m.ready) return ['八枚章解锁终章', '赢下本区压轴赛，在护照盖第一枚章'];
    if (m.full) return ['还差一次完赛', '本区印记已经够了，点下一步看护照'];
    return ['攒满 ' + m.need + ' 个印记', m.ran ? '比赛、挑战、探索都算。点下一步看护照' : '还得在本区完赛一次，点下一步看护照'];
  } },
  { id: 'challenge', when: (p) => Object.keys(p.best).length > 0, say: () => ['路边挑战', '同区每三颗星得一个印记，双向路可折返再试'] },
  { id: 'find', when: (p) => p.discoveries.length > 0, say: () => ['新地方', '景点一个印记，温泉停稳两秒也得一个，遗物两个'] },
  { id: 'parts', when: (p) => p.intro >= 5 && deeds(p) >= 4 && p.money >= 5000, say: () => ['车可以改了', '开到营地，进车库装件'] },
  { id: 'talent', when: (p, x) => p.intro >= 5 && deeds(p) >= 5 && x.talent(), say: () => ['这台车能点天赋了', '开得越多越熟，到营地进车库点一格'] },
  { id: 'week', when: (p) => opened(p, 'week'), say: (p, x) => {
    const n = x.score(), gift = n < 50 ? '满 50 有礼物' : n < 80 ? (x.extraTicket?.() ? '满 80 多一张券' : '满 80 有涂装') : '两份礼物都达标了';
    return ['本周活动开了', '已有 ' + n + ' 分，' + gift + '，首页进'];
  } },
  { id: 'trips', when: (p) => opened(p, 'trips'), say: () => ['公路之旅开了', '首页出发，跑完一条 5 个印记，金牌 6 个'] },
  { id: 'stamp', when: (p, x) => p.stamps.length > 0 && stampCount(p) < regions.length && !x.touring?.(), say: (p, x) => {
    const id = x.next(), name = byId[id].name;
    return p.camps.includes(id)
      ? [name + '营地已开', '护照里看下一步，本区至少要完赛一次']
      : ['往' + name + '去', '护照里点“开进去”，从十五公里外出发'];
  } },
  { id: 'elite', late: true, when: (p, x) => !p.career.elite && stampCount(p) >= classNeeds.A && !x.triedElite?.('A'), say: () => ['名路开了', 'A 级以上能跑六场，首页赛事里第一栏'] },
  { id: 'eliteS', late: true, when: (p, x) => p.career.elite !== 2 && stampCount(p) >= classNeeds.S && !x.triedElite?.('S'), say: () => ['S 级名路开了', '又开了四场，十场都拿下有专属车'] },
];
const seenOf = (p) => {
  if (!p.career.seen) p.career.seen = p.intro >= 5 && (deeds(p) >= 14 || p.stamps.length > 0 || levelOf(p.xp) >= 15) ? [...tips.filter((t) => !t.late).map((t) => t.id), 'roam', 'new:garage', 'new:events', 'new:week', 'new:trips'] : [];
  return p.career.seen;
};
/** 不归这里排队、别处自己说的（路遇头一回）：没讲过就记下并返回 true。 */
export const firstTime = (p, id) => !seenOf(p).includes(id) && !!seenOf(p).push(id);
/** 每秒看一次：该讲的交给 tell，讲过的记下。 */
export function guide(p, x, tell) {
  if (p.intro < 5) return;
  const seen = seenOf(p);
  for (const t of tips) {
    if (seen.includes(t.id) || !t.when(p, x)) continue;
    // 只有真正显示过才记入存档。排队时可能已经换了营地、拿了周分，或正在跑进区路。
    const read = () => {
      if (seen.includes(t.id)) return;
      seen.push(t.id);
      x.save?.();
    };
    const present = () => {
      read();
      return t.say(p, x);
    };
    const queued = tell(...t.say(p, x), 6, () => t.when(p, x), { present, priority: t.priority });
    if (queued !== true) read();
    return;
  }
}
/** 首页入口刚露面、还没点过。 */
export const fresh = (p, key) => opened(p, key) && !!gates[key] && !seenOf(p).includes('new:' + key);
export const visited = (p, key) => { if (fresh(p, key)) seenOf(p).push('new:' + key); };
