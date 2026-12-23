// “下一步”指哪儿：没碰过的排前面，跑过的往后放，车不合适的不指；定下来就不换。
// 记在 p.career：aim { region, id } 现在指着的；tries { 赛事: 跑过几趟 }，没跑完、半路退出也算一趟。跟着平时的存档走。
import { SPECS } from '../drive/specs.js';
import { liftBy } from '../drive/parts.js';
import { capitalOf, stamped } from './career.js';

const wild = ['cross', 'expedition'];
/** 野外的赛事要四驱或前驱、底盘二十厘米以上（装了升高件也算）；其余看级别就行。 */
export function suits(e, id, setup = {}) {
  if (!wild.includes(e.type)) return true;
  const [, , change] = SPECS[id];
  return change.drive !== 'rwd' && change.clearance + liftBy(setup.lift) >= 0.2;
}
export const triesOf = (p, e) => Math.max(p.career.tries?.[e.id] || 0, p.finishes[e.id] ? 1 : 0);
/** 跑过一趟：记下；它正是下一步的话就放手。 */
export function ran(p, e) {
  (p.career.tries ||= {})[e.id] = triesOf(p, e) + 1;
  aimAt(p, e.region);
}
export const aimOf = (p) => p.career.aim || null;
export const aimAt = (p, region, id = null) => { p.career.aim = { region, id }; };
/** 现在算在哪个区：定过的区只要还没盖章就不变，免得开过区界来回跳。 */
export const aimRegion = (p, near) => {
  const r = aimOf(p)?.region;
  return r && p.camps.includes(r) && !stamped(p, r) ? r : near;
};
const nearest = (list, c) => list.reduce((a, o) => (!a || Math.hypot(o.start[0] - c.x, o.start[1] - c.y) < Math.hypot(a.start[0] - c.x, a.start[1] - c.y) ? o : a), null);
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
    if (same) return same;
  }
  // 一种挑战试过没拿到星，同种的先往后放：车或手法还不对，别连着指。
  const flunked = new Set(w.challenges.filter((o) => o.region === region && p.best[o.id]?.stars === 0).map((o) => o.type)), easy = spots.filter((o) => !flunked.has(o.type));
  const fresh = runs.filter((e) => !triesOf(p, e)), later = runs.filter((e) => triesOf(p, e));
  const out = (!m.ran && runs.length ? freshest(p, runs, w.c) : null)
    || (m.race < m.need * 0.6 && nearest(fresh, w.c))
    || nearest([...fresh, ...easy.filter((o) => !p.best[o.id]), ...views], w.c)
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
