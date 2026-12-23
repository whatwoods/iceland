// 新手的头三十分钟：东西按进度一样一样露面，每样头一回出现时用一句话说清，只说一次。
// 老玩家做过的事够多，全都直接开着，也不再讲。
import { byId, classNeeds, marks, stampCount } from './career.js';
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
  ring: (p) => p.intro >= 5 && (p.stamps.length > 0 || deeds(p) >= 12),
};
export const opened = (p, key) => !gates[key] || gates[key](p);

/** 讲解。late 的是后来才有的东西，老玩家也讲一次。when 成立就排上，say 返回 [标题, 一句话]。 */
const tips = [
  { id: 'marks', when: (p) => p.intro >= 5, say: (p) => ['攒满 ' + marks(p, 'capital').need + ' 个印记', '比赛、挑战、景点都算，去哪儿看护照里的下一步'] },
  { id: 'challenge', when: (p) => Object.keys(p.best).length > 0, say: () => ['路边的牌子', '开过去就算，三颗星抵一个印记'] },
  { id: 'find', when: (p) => p.discoveries.length > 0, say: () => ['新地方', '开到跟前就记下，一处一个印记'] },
  { id: 'parts', when: (p) => p.intro >= 5 && deeds(p) >= 4 && p.money >= 5000, say: () => ['车可以改了', '开到营地，进车库装件'] },
  { id: 'talent', when: (p, x) => p.intro >= 5 && deeds(p) >= 5 && x.talent(), say: () => ['这台车能点天赋了', '开得越多越熟，到营地进车库点一格'] },
  { id: 'week', when: (p) => opened(p, 'week'), say: (p, x) => ['本周活动开了', '已经有 ' + x.score() + ' 分，满 50 有礼物，首页进'] },
  { id: 'trips', when: (p) => opened(p, 'trips'), say: () => ['公路之旅开了', '长路慢慢开，跑完一条 5 个印记，首页进'] },
  { id: 'stamp', when: (p) => p.stamps.length > 0, say: (p, x) => ['往' + byId[x.next()].name + '去', '护照里点开进去，从十五公里外出发'] },
  { id: 'elite', late: true, when: (p) => stampCount(p) >= classNeeds.A, say: () => ['名路开了', 'A 级车的六场专属赛事，首页赛事里第一栏'] },
  { id: 'eliteS', late: true, when: (p) => stampCount(p) >= classNeeds.S, say: () => ['S 级名路开了', '最后四场，留给最快的车'] },
];
const seenOf = (p) => {
  if (!p.career.seen) p.career.seen = p.intro >= 5 && (deeds(p) >= 14 || p.stamps.length > 0 || levelOf(p.xp) >= 15) ? [...tips.filter((t) => !t.late).map((t) => t.id), 'roam', 'new:garage', 'new:events', 'new:week', 'new:trips', 'new:ring'] : [];
  return p.career.seen;
};
/** 不归这里排队、别处自己说的（路遇头一回）：没讲过就记下并返回 true。 */
export const firstTime = (p, id) => !seenOf(p).includes(id) && !!seenOf(p).push(id);
/** 每秒看一次：该讲的交给 tell，讲过的记下。 */
export function guide(p, x, tell) {
  const seen = seenOf(p);
  for (const t of tips) {
    if (seen.includes(t.id) || !t.when(p, x)) continue;
    seen.push(t.id);
    tell(...t.say(p, x));
    return;
  }
}
/** 首页入口刚露面、还没点过。 */
export const fresh = (p, key) => opened(p, key) && !!gates[key] && !seenOf(p).includes('new:' + key);
export const visited = (p, key) => { if (fresh(p, key)) seenOf(p).push('new:' + key); };
