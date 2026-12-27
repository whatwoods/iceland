// “下一步”：没跑过优先、输了换别的、车不合适不指、开车途中不跳、终章以后先指没跑过的。
// node tools/next-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import data from '../src/generated/events.js';
import { cars } from '../src/drivetrain.js';
import { project } from '../src/world/projection.js';
import { newProgress } from '../src/game/progress.js';
import { adopt, capitalOf, chart, lockOf, marks, nextGoal, pace, regions, silver } from '../src/game/career.js';
import { SPECS } from '../src/drive/specs.js';
import { entryGrade, liftBy, PARTS } from '../src/drive/parts.js';
import { afterRace, aimAt, aimOf, aimRegion, markGarage, pickAfter, pickMark, postGarage, ran, suits, triesOf, winterGoal } from '../src/game/next.js';

import { taken } from '../src/game/elite.js';
import { trips } from '../src/game/trips.js';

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
for (const c of Object.values(cars)) if (c.discipline === 'offroad') assert(fit.includes(c.id), c.name + ' 应推荐越野');
for (const id of ['C', 'open', 'camper', 'coupe', 'gt', 'super']) assert(!fit.includes(id), id + ' 不该去越野');
assert(Object.keys(cars).every((id) => suits(data.events[0], id)), '公路赛不挑车');
console.log('越野和远征只指给：' + fit.map((id) => cars[id].name).join('、'));

// 升高、低趴都按内核的实际驱动参数判断，旧车型继承原型参数。
for (const c of Object.values(cars)) for (const lift of PARTS.lift.order) {
  const [base, , spec] = SPECS[c.id];
  const match = c.clearance + liftBy(lift) >= .20 && (c.discipline === 'offroad' || (spec.drive ?? base.drive) !== 'rwd');
  for (const type of wild) assert.equal(suits({ type }, c.id, { lift }), match, [c.id, lift, type].join('/'));
}
console.log('32 台车、4 档悬挂的越野和远征推荐均符合驱动和离地间隙');

// 每个区、每台够级的车：每趟都输，看指了什么。
let steps = 0, again = 0, worst = 0;
for (const r of regions) for (const car of Object.keys(cars)) {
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
console.log(regions.length + ' 个区、' + Object.keys(cars).length + ' 台车，次次输，指了 ' + steps + ' 次，没有一次连着指同一场；跑过又回来的 ' + again + ' 次，都在没跑过的跑完以后');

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

// 已经做完两处漂移，附近还有测速就换个项目。手动选中的优先，远处不强行绕路。
{
  const p = start(), c = { x: 0, y: 0 }, tasks = ['drift', 'drift', 'drift', 'speed'].map((type, i) =>
    ({ id: type + i, region: 'capital', type, stars: [1, 2, 3], start: [1000 + i * 2200, 0] }));
  const pick = () => pickMark(p, 'capital', { ran: 1, race: 2, need: 10 }, { c, events: [], challenges: tasks, sites: [], fits: () => true });
  for (const t of tasks.slice(0, 2)) p.best[t.id] = { score: 2, stars: 2 };
  assert.equal(pick(), tasks[3]);
  aimAt(p, 'capital', tasks[2].id);
  assert.equal(pick(), tasks[2]);
  aimAt(p, 'capital');
  tasks[3].start = [45000, 0];
  assert.equal(pick(), tasks[2]);
  const road = (target) => afterRace({ target, start: target.start }, c);
  assert(!road(tasks[2]).far);
  assert(road(tasks[3]).far);
  assert(!afterRace({ start: tasks[3].start }, c).far);
  assert.equal(afterRace({ start: [3, 2] }, c), null);
  assert.equal(afterRace({ kind: 'free' }, c), null);
}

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

// 第二圈只能从护照和结算页发车，不把玩家指向重合的夏季压轴入口。
{
  const p = start(), winter = (id, c = 'capital') => winterGoal(p, world(p, id, at(c)), data.camps);
  p.stamps = p.camps = regions.map((r) => r.id);
  assert.equal(winter('ev'), null);
  p.stamps = [...p.stamps, 'finale'];
  assert.deepEqual(winter('pickup', 'north').start, camp('north'));
  assert(!winter('pickup').event);
  assert.match(winter('pickup').text, /A 级以上/);
  p.owned = ['D', 'pickup', 'gt', 'ev'];
  assert(winter('pickup').text.endsWith(cars.ev.short), '冬季优先推荐名下能参赛的四驱车');
  const missed = winter('ev').event;
  ran(p, missed);
  assert.notEqual(winter('ev').event.id, missed.id);
  const done = new Set();
  for (let i = 0; i < regions.length; i++) {
    const g = winter('ev');
    assert(g.event.winter && g.kind === 'winter' && !g.start);
    assert(afterRace(g, at(g.region)).far);
    assert(!done.has(g.region) && !lockOf(p, g.event));
    assert.equal(winter('super', 'south').event.id, g.event.id);
    done.add(g.region);
    ran(p, g.event);
    assert(silver(p, g.region));
  }
  assert.equal(winter('super'), null);
  assert.equal(winter('D'), null);
  console.log('冬季八枚银章逐场可达，未过终章不指，车不够级先去最近的营地');
}
// 任意次序开区，换到低底盘车也能找到一台真正有资格上场的已有车。
{
  let cases = 0, changed = 0;
  for (const r of regions) for (let n = 0; n < regions.length; n++) for (const car of Object.keys(cars)) {
    const p = start(r.id), c = at(r.id);
    p.stamps = regions.filter((v) => v !== r).slice(0, n).map((v) => v.id);
    p.owned = [...new Set(['D', 'C', car])];
    const g = goal(p, car, c), swap = markGarage(p, g, car, data.camps);
    assert(g.target);
    cases++;
    if (!swap) {
      if (g.target.medals) assert(suits(g.target, car));
      continue;
    }
    assert(swap.kind === 'garage' && !swap.target && !swap.event && !suits(g.target, car));
    assert.deepEqual(swap.start, camp(r.id));
    const id = p.owned.find((v) => swap.text.endsWith(cars[v].short));
    assert(id);
    const next = goal(p, id, c);
    assert(next.target.medals && world(p, id, c).can(next.target) && suits(next.target, id));
    assert.equal(markGarage(p, next, id, data.camps), null, '换车后没有回到赛事');
    changed++;
  }
  assert(changed > 0);
  console.log(cases + ' 种开区、车型与章数组合，' + changed + ' 项指向营地换车，换完都能参赛');
}
// 印记足够但缺本区完赛时，旧的挑战目标不能继续占住下一步。
for (const r of regions) {
  const p = start(r.id), b = index[r.id];
  p.finishes = {};
  p.discoveries = b.sites.map((s) => s.id);
  for (const t of b.challenges.slice(1)) p.best[t.id] = { stars: 3 };
  p.trips[trips.find((t) => t.region === r.id).id] = { medal: 3 };
  assert(marks(p, r.id).full);
  aimAt(p, r.id, b.challenges[0].id);
  const g = goal(p, 'D', at(r.id));
  assert(g.target?.medals, r.id + ' 印记已满，仍在推荐挑战');
}

// 先到半程、再开压轴与一趟公路之旅跨过两档应该获得同样的小奖。
for (const t of trips) {
  const r = t.region, p = start(r), b = index[r].events;
  p.finishes = {};
  let i = 0;
  for (let n = Math.ceil(marks(p, r).need / 2) - 1; n > 0; n -= 3) p.finishes[b[i++].id] = { medal: Math.min(n, 3) };
  assert.equal(pace(p, r), null);
  const split = structuredClone(p);
  split.finishes[b[i].id] = { medal: 1 };
  assert.equal(pace(split, r).money, 6000);
  for (const q of [p, split]) {
    q.trips[t.id] = { medal: 3 };
    const s = pace(q, r);
    assert(s.step === 2 && s.money === (q === p ? 18000 : 12000));
    assert.equal(pace(q, r), null);
    assert.equal(q.money, 18000);
    assert.equal(q.xp, 240);
  }
}
console.log('八区满印记指向完赛，公路之旅跨两档小奖和分次领取一致，重复领取为零');
// 终章和八枚银章之后，只剩一场时，提示的换车必须让该场立刻可打。
// 名路的独自爬山仅铜牌、其余场有金牌但未夺冠，均不算拿下。
{
  const c = at('capital');
  let drives = 0, swaps = 0;
  for (const e of data.events) for (const car of Object.keys(cars)) {
    const p = start();
    p.camps = data.camps.map((o) => o.id);
    p.stamps = [...p.camps, 'finale'];
    p.career.second = [...p.camps];
    p.owned = Object.keys(cars).filter((id) => ['story', 'winter'].includes(cars[id].source) || id === car);
    p.finishes = Object.fromEntries(data.events.map((o) => [o.id, { place: 1, medal: 3 }]));
    if (e.elite) p.finishes[e.id] = e.rivals.length ? { place: 2, medal: 3 } : { place: 1, medal: 1 };
    else delete p.finishes[e.id];
    const atWheel = (id) => ({ ...world(p, id, c), taken: (o) => taken(p, o) });
    const w = atWheel(car);
    let target = pickAfter(p, w);
    drives++;
    if (!target) {
      const next = postGarage(p, w, data.camps);
      assert(next && p.camps.includes(next.garage) && !/奖励|解锁|送/.test(next.text), [car, e.id].join('/'));
      const id = p.owned.find((v) => next.text.endsWith(cars[v].short));
      assert(id && id !== car);
      const ready = atWheel(id);
      assert(ready.can(e) && ready.fits(e));
      target = pickAfter(p, ready);
      swaps++;
    }
    assert.equal(target?.id, e.id, [e.id, car].join('/'));
    p.finishes[e.id] = { place: 1, medal: 3 };
    assert.equal(pickAfter(p, w), null);
    assert.equal(winterGoal(p, w, data.camps), null);
    assert.equal(postGarage(p, w, data.camps), null);
  }
  assert(swaps > 0);
  console.log('终章后 ' + drives + ' 组单场待完成，' + swaps + ' 次换车均能参赛，不重复推荐已完成场次');
}
console.log('下一步检查全部通过');
