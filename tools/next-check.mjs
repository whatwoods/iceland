// “下一步”：没跑过优先、输了换别的、车不合适不指、开车途中不跳、终章以后先指没跑过的。
// node tools/next-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import data from '../src/generated/events.js';
import { cars } from '../src/drivetrain.js';
import { project } from '../src/world/projection.js';
import { newProgress } from '../src/game/progress.js';
import { adopt, capitalOf, chart, lockOf, marks, nextGoal, regions } from '../src/game/career.js';
import { entryGrade } from '../src/drive/parts.js';
import { aimAt, aimOf, aimRegion, pickAfter, pickMark, ran, suits, triesOf } from '../src/game/next.js';

const sites = JSON.parse(fs.readFileSync(new URL('../docs/data/landmarks.json', import.meta.url))).map((s) => ({ ...s, start: project(s.lat, s.lon) }));
const index = chart(data.events, data.challenges, sites);
const grade = 'DCBAS', wild = ['cross', 'expedition'];
const world = (p, car, c) => ({
  events: data.events, challenges: data.challenges, sites, c,
  can: (e) => p.camps.includes(e.region) && !lockOf(p, e) && grade.indexOf(entryGrade(car, p.setup[car])) >= grade.indexOf(e.class),
  fits: (e) => suits(e, car, p.setup[car]), taken: (e) => p.finishes[e.id]?.place === 1,
});
const camp = (id) => data.camps.find((v) => v.id === id).start, at = (id) => ({ x: camp(id)[0], y: camp(id)[1] });
const here = (c) => data.camps.reduce((a, k) => (!a || Math.hypot(k.start[0] - c.x, k.start[1] - c.y) < Math.hypot(a.start[0] - c.x, a.start[1] - c.y) ? k : a), null).id;
const goal = (p, car, c) => nextGoal(p, aimRegion(p, here(c)), (r, m) => pickMark(p, r, m, world(p, car, c)));
const start = (id = 'capital') => { const p = newProgress(); p.intro = 5; p.camps.push(id); p.finishes['road-01'] = { medal: 3, place: 1, seconds: 160, phys: 3 }; return p; };
const lose = (p, e) => { p.finishes[e.id] ||= { medal: 1, place: 4, seconds: 400, phys: 3 }; ran(p, e); };

// 车合不合适。
const cross = data.events.find((e) => e.type === 'cross'), fit = Object.keys(cars).filter((id) => suits(cross, id));
for (const id of ['D', 'box', 'pickup', 'B', 'buggy']) assert(fit.includes(id), id + ' 能越野');
for (const id of ['C', 'open', 'camper', 'coupe', 'gt', 'super']) assert(!fit.includes(id), id + ' 不该去越野');
assert(Object.keys(cars).every((id) => suits(data.events[0], id)), '公路赛不挑车');
console.log('越野和远征只指给：' + fit.map((id) => cars[id].name).join('、'));

// 每个区、每台够级的车：每趟都输，看指了什么。
let steps = 0, again = 0, worst = 0;
for (const r of regions) for (const car of ['D', 'C', 'open', 'B', 'gt']) {
  const p = start(r.id);
  p.stamps = regions.filter((v) => v.id !== r.id).map((v) => v.id);
  const c = at(r.id), seen = [];
  let streak = 1;
  for (let i = 0; i < 24; i++) {
    const g = goal(p, car, c);
    if (g.kind !== 'marks') break;
    const t = g.target;
    assert(t, r.id + car + ' 没有下一步');
    if (t.medals) {
      const all = index[r.id].events.filter((e) => world(p, car, c).can(e)), good = all.filter((e) => world(p, car, c).fits(e));
      assert(world(p, car, c).can(t), '指了跑不了的 ' + t.id);
      assert(!good.length || good.includes(t), car + ' 指了不合适的 ' + t.id);
      const fresh = good.filter((e) => !triesOf(p, e));
      assert(!fresh.length || fresh.includes(t), '还有没跑过的，却指了 ' + t.id);
      streak = seen.at(-1) === t.id && good.length > 1 ? streak + 1 : 1;
      if (seen.includes(t.id)) again++;
      worst = Math.max(worst, streak);
      lose(p, t);
    } else if (t.stars) { p.best[t.id] = { score: 1, stars: 1 }; aimAt(p, t.region); } else p.discoveries.push(t.id);
    seen.push(t.id);
    steps++;
  }
  assert(new Set(seen).size > 1, r.id + car);
}
assert.equal(worst, 1, '同一场连着指');
console.log('八个区、五台车、次次输：指了 ' + steps + ' 次，没有一次连着指同一场；跑过又回来的 ' + again + ' 次，都在没跑过的跑完以后');

// 漂移没拿到星，不连着指漂移；同区别的挑战做完了才回来。
{
  const p = start(), c = at('capital'), seen = [], mine = data.challenges.filter((o) => o.region === 'capital'), first = mine.find((o) => o.type === 'drift');
  for (const e of data.events) if (e.region === 'capital') p.finishes[e.id] = { medal: 3, place: 1 };
  for (const v of sites) if (v.region === 'capital') p.discoveries.push(v.id);
  p.best[first.id] = { score: 5, stars: 0 };
  aimAt(p, 'capital');
  for (let i = 0; i < mine.length; i++) {
    const t = pickMark(p, 'capital', { ran: 9, race: 9, need: 10 }, world(p, 'C', c));
    seen.push(t.type);
    p.best[t.id] = t.type === 'drift' ? { score: 5, stars: 0 } : { score: 900, stars: 3 };
    aimAt(p, 'capital');
  }
  const others = mine.filter((o) => o.type !== 'drift').length;
  assert(!seen.slice(0, others).includes('drift') && seen.includes('drift'), '漂移没成还连着指：' + seen.join());
  console.log('漂移没拿到星以后，先指别的 ' + others + ' 个挑战，再回到漂移');
}

// 没跑完、半路退出也换。
{ const p = start(), c = at('capital'), a = goal(p, 'D', c).target; assert(a.medals); ran(p, a); const b = goal(p, 'D', c).target; assert(!p.finishes[a.id] && b.id !== a.id, '没跑完也换别的'); }

// 开车途中不跳：每个区里从营地开到最远的赛事、再穿过整个区，目标不变。
let moved = 0, checked = 0;
const jumpy = (region, m, p, c) => { // 旧规则：每秒按最近的挑
  const list = [...data.events.filter((e) => e.region === region && !e.elite && !capitalOf(e) && (p.finishes[e.id]?.medal || 0) < 3 && world(p, 'D', c).can(e))];
  const near = (l) => l.reduce((a, o) => (!a || Math.hypot(o.start[0] - c.x, o.start[1] - c.y) < Math.hypot(a.start[0] - c.x, a.start[1] - c.y) ? o : a), null);
  return m.race < m.need * 0.6 && list.length ? near(list) : near([...list, ...data.challenges.filter((o) => o.region === region && (p.best[o.id]?.stars || 0) < 3), ...sites.filter((s) => s.region === region && s.kind !== 'relic')]);
};
let old = 0;
for (const r of regions) {
  const p = start(r.id), stops = [camp(r.id), ...index[r.id].sites.map((s) => s.start), ...regions.slice(0, 3).map((v) => camp(v.id))];
  p.stamps = [];
  p.camps = regions.map((v) => v.id);
  for (const e of index[r.id].events) p.finishes[e.id] = { medal: 1, place: 4 };
  let c = at(r.id), was = null, wasOld = null;
  aimAt(p, r.id);
  for (let i = 1; i < stops.length; i++) for (let k = 0; k <= 40; k++) {
    c = { x: stops[i - 1][0] + ((stops[i][0] - stops[i - 1][0]) * k) / 40, y: stops[i - 1][1] + ((stops[i][1] - stops[i - 1][1]) * k) / 40 };
    const g = goal(p, 'D', c), id = g.target?.id || g.event;
    if (was && id !== was) moved++;
    was = id;
    const o = jumpy(here(c), marks(p, here(c)), p, c)?.id;
    if (wasOld && o !== wasOld) old++;
    wasOld = o;
    checked++;
  }
}
assert.equal(moved, 0);
console.log('开着车穿来穿去 ' + checked + ' 处：目标换了 0 次（旧规则同样的路换 ' + old + ' 次）');

// 做完才换；玩家另选的照玩家的；存档读回来还是它；老存档没有这两栏也行。
{
  const p = start(), c = at('capital'), a = goal(p, 'D', c).target;
  assert.equal(goal(JSON.parse(JSON.stringify(p)), 'D', at('golden')).target.id, a.id, '读档不变');
  const s = sites.find((v) => v.region === 'capital' && v.kind === 'sight');
  aimAt(p, 'capital', s.id);
  assert.equal(goal(p, 'D', c).target.id, s.id, '另选的算数');
  p.discoveries.push(s.id);
  assert.notEqual(goal(p, 'D', c).target.id, s.id, '到过了就换');
  aimAt(p, 'capital', 'cross-01');
  assert.equal(goal(p, 'D', c).target.id, 'cross-01');
  assert.notEqual(goal(p, 'C', c).target.id, 'cross-01', '换了不合适的车就换');
  const q = start(); delete q.career; q.career = {}; adopt(q);
  assert(goal(q, 'D', c).target && !triesOf(q, data.events.find((e) => e.id === 'cross-01')) && triesOf(q, data.events[0]) === 1);
}

// 终章以后。
{
  const p = start();
  p.camps = regions.map((r) => r.id); p.stamps = [...p.camps, 'finale'];
  const c = at('capital');
  let n = 0, e;
  const list = data.events.filter((v) => !v.elite && world(p, 'pickup', c).can(v) && suits(v, 'pickup'));
  while ((e = pickAfter(p, world(p, 'pickup', c))) && !e.elite) { assert(!p.finishes[e.id]); assert.equal(pickAfter(p, world(p, 'pickup', at('north'))).id, e.id, '途中不跳'); lose(p, e); n++; assert(n < 99); }
  assert.equal(n, list.filter((v) => v.id !== 'road-01').length);
  const s = pickAfter(p, world(p, 'super', c));
  assert(!s.elite && !p.finishes[s.id], '换了车，又有能跑的没跑过');
  for (const v of data.events) if (!v.elite) p.finishes[v.id] = { medal: 1, place: 3 };
  assert(pickAfter(p, world(p, 'super', c)).elite, '都跑过了才指名路');
  assert.equal(pickAfter(p, world(p, 'D', c)), null, 'D 级车不指名路');
  console.log('终章以后：Tasman 先被指去 ' + n + ' 场没跑过的，跑完才轮到名路');
}
console.log('下一步检查全部通过');
