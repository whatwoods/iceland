// “下一步”指哪儿：没碰过的排前面，跑过的往后放，车不合适的不指；定下来就不换。
// 记在 p.career：aim { region, id } 现在指着的；tries { 赛事: 跑过几趟 }，没跑完、半路退出也算一趟。跟着平时的存档走。
import { cars } from '../drivetrain.js';
import { SPECS } from '../drive/specs.js';
import { entryGrade, liftBy } from '../drive/parts.js';
import { capitalOf, lockOf, regions, second, secondOpen, stamped, winterCap } from './career.js';

// 旧车的驱动方式可能只写在原型上，改装升高后也要按实际驱动判断。
const driveOf = (id) => SPECS[id][2].drive ?? SPECS[id][0].drive;
const wild = ['cross', 'expedition'];
const FAR = 6000;
const gap = (o, car) => Math.hypot(o.start[0] - car.x, o.start[1] - car.y);
/** 赛后按钮：近处照常导航，远处赛事、护照推荐的挑战和景点可以直接去。 */
export function afterRace(goal, car) {
  if (goal.kind === 'winter') return { ...goal, far: true };
  if (!goal.start) return null;
  const d = gap(goal, car);
  return d > 300 ? { ...goal, far: !!(goal.event || goal.target) && d > FAR } : null;
}
/** 野外赛事要底盘二十厘米以上（含升高件），后驱只推荐专用越野车；其余看级别就行。 */
export function suits(e, id, setup = {}) {
  if (!wild.includes(e.type)) return true;
  const car = cars[id];
  return car.clearance + liftBy(setup.lift) >= 0.2 && (car.discipline === 'offroad' || driveOf(id) !== 'rwd');
}
function carFor(p, e) {
  const levels = 'DCBAS';
  const fits = (id) => cars[id] && suits(e, id, p.setup[id]) && levels.indexOf(entryGrade(id, p.setup[id])) >= levels.indexOf(e.class);
  const snow = e.winter && p.owned.find((id) => fits(id) && driveOf(id) === 'awd');
  return snow || p.owned.find(fits);
}
/** 本区尚缺一次完赛，能跑的恰好全是越野。提示回营地换一台已拥有的合适车辆，玩家仍可自行报名。 */
export function markGarage(p, goal, car, camps) {
  const e = goal.target;
  if (!e?.medals || suits(e, car, p.setup[car])) return null;
  const id = carFor(p, e);
  if (!id) return null;
  const camp = camps.find((c) => c.id === goal.region);
  return { kind: 'garage', region: goal.region, name: camp.name, text: '越野建议换 ' + cars[id].short, start: camp.start };
}
export const triesOf = (p, e) => Math.max(p.career.tries?.[e.id] || 0, p.finishes[e.id] ? 1 : 0);
/** 跑过一趟：记下；它正是下一步的话就放手。 */
export function ran(p, e) {
  (p.career.tries ||= {})[e.id] = triesOf(p, e) + 1;
  aimAt(p, e.region);
}
export const aimOf = (p) => p.career.aim || null;
export const aimAt = (p, region, id = null) => { p.career.aim = { region, id }; };
/** 自选导航会改变驾驶目标，保留原本的免费目的地。否则先点导航就能绕过地图车费。 */
export function aimFromMap(p, to) {
  const old = aimOf(p);
  if (old?.id === to.id) return;
  const suggested = old?.suggested ?? old?.id ?? '';
  aimAt(p, to.region, to.id);
  if (to.id !== suggested) p.career.aim.suggested = suggested;
}
/** 现在算在哪个区：定过的区只要还没盖章就不变，免得开过区界来回跳。 */
export const aimRegion = (p, near) => {
  const r = aimOf(p)?.region;
  return r && p.camps.includes(r) && !stamped(p, r) ? r : near;
};
const nearest = (list, c) => list.reduce((a, o) => !a || gap(o, c) < gap(a, c) ? o : a, null);
/** 首都的漂移点挨得很近。连做两处同类挑战后，优先换一项，远处的仍留到最后。 */
function nearby(p, list, w) {
  const next = nearest(list, w.c);
  if (!next?.stars) return next;
  const last = Object.keys(p.best).slice(-2);
  if (last.length < 2 || !last.every((id) => w.challenges.some((o) => o.id === id && o.region === next.region && o.type === next.type))) return next;
  const other = nearest(list.filter((o) => o.type !== next.type), w.c);
  return other && gap(other, w.c) < gap(next, w.c) + 2 * FAR ? other : next;
}
/** 赛事里挑：先挑趟数最少的，一样多取最近。 */
export function freshest(p, list, c) {
  const least = Math.min(...list.map((e) => triesOf(p, e)));
  return nearest(list.filter((e) => triesOf(p, e) === least), c);
}
/**
 * 攒印记时指哪一样。w：events、challenges、sites、c 车的位置、can(赛事) 能不能跑、fits(赛事) 车合不合适。
 * 指着的那样还在单子里就一直是它。
 */
export function pickMark(p, region, m, w) {
  const all = w.events.filter((e) => e.region === region && !e.elite && !capitalOf(e) && (p.finishes[e.id]?.medal || 0) < 3 && w.can(e));
  const good = all.filter(w.fits), runs = good.length || m.ran ? good : all;
  const spots = w.challenges.filter((o) => o.region === region && (p.best[o.id]?.stars || 0) < 3);
  const views = w.sites.filter((s) => s.region === region && s.kind !== 'relic' && !s.far && !p.discoveries.includes(s.id));
  const held = aimOf(p);
  if (held?.region === region && held.id) {
    const same = [...runs, ...spots, ...views].find((o) => o.id === held.id);
    if (same && (!m.full || m.ran || runs.includes(same))) return same;
  }
  // 一种挑战试过没拿到星，同种的先往后放：车或手法还不对，别连着指。
  const flunked = new Set(w.challenges.filter((o) => o.region === region && p.best[o.id]?.stars === 0).map((o) => o.type)), easy = spots.filter((o) => !flunked.has(o.type));
  const fresh = runs.filter((e) => !triesOf(p, e)), later = runs.filter((e) => triesOf(p, e));
  const out = (!m.ran && runs.length ? freshest(p, runs, w.c) : null)
    || (m.race < m.need * 0.6 && nearest(fresh, w.c))
    || nearby(p, [...fresh, ...easy.filter((o) => !p.best[o.id]), ...views], w)
    || (later.length && freshest(p, later, w.c))
    || nearest(easy, w.c)
    || nearest(spots, w.c);
  aimAt(p, region, out?.id || null);
  return out || null;
}
/** 盖满以后：先指没跑过的赛事，再指没拿下的名路，车都得合适。w 同上，taken(e) 名路拿下了没有。 */
export function pickAfter(p, w) {
  const open = w.events.filter((e) => (e.elite ? !w.taken(e) : !p.finishes[e.id]) && w.can(e) && w.fits(e));
  const plain = open.filter((e) => !e.elite), list = plain.length ? plain : open, held = aimOf(p);
  const e = list.find((e) => e.id === held?.id) || (list.length ? freshest(p, list, w.c) : null);
  if (e) aimAt(p, null, e.id);
  return e;
}

/** 八枚银章已拿，手上的车跑不了剩下的赛事。只推荐已经入库并能参赛的车，所有赛事做完后留空。 */
export function postGarage(p, w, camps) {
  if (!secondOpen(p) || !regions.every((r) => second(p).includes(r.id))) return null;
  const left = w.events.filter((e) => (e.elite ? !w.taken(e) : !p.finishes[e.id]) &&
    p.camps.includes(e.region) && !lockOf(p, e) && carFor(p, e));
  if (!left.length) return null;
  const plain = left.filter((e) => !e.elite), list = plain.length ? plain : left;
  const e = list.find((e) => e.id === aimOf(p)?.id) || freshest(p, list, w.c);
  const camp = nearest(camps.filter((c) => p.camps.includes(c.id)), w.c);
  const car = cars[carFor(p, e)];
  if (aimOf(p)?.id !== e.id) aimAt(p, null, e.id);
  return { kind: 'garage', garage: camp.id, name: camp.name, text: (e.elite ? '名路建议换 ' : '参赛建议换 ') + car.short, start: camp.start };
}

/** 没有适合当前车的常规赛或名路时，接着引导第二圈。冬季赛只从护照或赛后直接发车，
 * 不把夏季压轴起点交给地图，否则开到那里会误进普通赛。 */
export function winterGoal(p, w, camps) {
  if (!secondOpen(p)) return null;
  const got = second(p);
  const left = w.events.filter((e) => capitalOf(e) && p.camps.includes(e.region) && !got.includes(e.region));
  if (!left.length) return null;
  const open = left.map(winterCap).filter(w.can);
  if (!open.length) {
    const camp = nearest(camps.filter((c) => p.camps.includes(c.id)), w.c);
    const id = carFor(p, winterCap(left[0]));
    const text = id ? '冬季建议换 ' + cars[id].short : '冬季银章需 A 级以上';
    return { kind: 'garage', garage: camp.id, name: camp.name, text, start: camp.start };
  }
  const held = aimOf(p)?.id;
  const e = open.find((o) => o.id === held) || freshest(p, open, w.c);
  aimAt(p, null, e.id);
  return { kind: 'winter', event: e, region: e.region, name: '冬季 · ' + e.name, text: '护照银章 ' + got.length + '/' + regions.length };
}
