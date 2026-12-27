// 按“下一步”从新档一路到八章，核对全印记、两场组的独占车及收集之后的开销。
// node tools/career-tour-check.mjs [--list]。以实际路网算里程，输入保守的奖牌、星级和旅行速度，非实车圈速测试。
import assert from 'node:assert/strict';
import sites from '../docs/data/landmarks.json' with { type: 'json' };
import data from '../src/generated/events.js';
import graph from '../src/generated/roads.js';
import { cars } from '../src/drivetrain.js';
import { PARTS, entryGrade } from '../src/drive/parts.js';
import { fresh, validate } from '../src/store.js';
import { project } from '../src/world/projection.js';
import { Roads } from '../src/world/roads.js';
import { snapRoad, trip } from '../src/world/navigation.js';
import { tell } from '../src/game/bus.js';
import { place } from '../src/game/arrive.js';
import { campApproach } from '../src/game/drop.js';
import { buildCourse, coursePoint } from '../src/game/course.js';
import { trips, arrivals, arrivalOf, tripMedals, tripRoute, settleTrip } from '../src/game/trips.js';
import { Challenges } from '../src/game/activities.js';
import { chart, capitalOf, finale, lockOf, marks, nextGoal, pace, regions, second, silver, stamp, stampCount, won } from '../src/game/career.js';
import { aimAt, aimRegion, markGarage, pickAfter, pickMark, ran, suits, winterGoal } from '../src/game/next.js';
import { claimRelic, landmarkPosition, relicRewards } from '../src/game/discovery-models.js';
import { rows, settle, taken } from '../src/game/elite.js';
import { legs, legEvent } from '../src/game/finale.js';
import { addCar, award, equipPrice, settleRace } from '../src/game/progress.js';
import { clock, EPOCH, thisWeek } from '../src/game/week.js';
import { check, recorder } from '../src/game/feats.js';
import { fitPart, priceOf } from '../src/game/workshop.js';

const roads = new Roads();
for (const _ of roads.build(graph)) {}
const { events, challenges, camps } = data;
const found = sites.map((s) => place(roads, { ...s, start: landmarkPosition(s), view: s.camera && project(s.camera.lat, s.camera.lon) }));
const index = chart(events, challenges, found);
const list = process.argv.includes('--list');
const byEvent = (id) => events.find((e) => e.id === id);
const campOf = (id) => camps.find((c) => c.id === id);
const roster = Object.values(cars), shop = roster.filter((c) => c.source === 'shop').sort((a, b) => a.price - b.price);
const cost = shop.reduce((sum, car) => sum + car.price, 0);
const grade = (id) => 'DCBAS'.indexOf(entryGrade(id, p.setup[id]));
const load = (obj) => validate(JSON.parse(JSON.stringify(obj)), roads.edges.length);
const saved = fresh(roads.edges.length);
clock.now = () => EPOCH;
const feats = recorder({ curtain: () => 0, rain: () => 0, season: () => 'summer' });
let p = saved.progress, car = saved.car, at = camps[0].start, firstCar = null, minutes = 5;
let spent = 0, actions = 0;
p.prizes.seed = 8426;
p.intro = 3;
thisWeek(p);
feats.enter(p);
const skip = () => {
  const state = load({ ...saved, car, progress: p });
  assert.equal(state.car, car);
  assert.deepEqual(load(state), state);
  p = state.progress;
  feats.enter(p);
};
const where = () => ({ x: at[0], y: at[1] });
const eligible = (e, id) => (e.intro || e.elite || p.camps.includes(e.region)) && !lockOf(p, e) && grade(id) >= 'DCBAS'.indexOf(e.class);
const around = () => ({ events, challenges, sites: found, c: where(), can: (e) => eligible(e, car), fits: (e) => suits(e, car, p.setup[car]), taken: (e) => taken(p, e) });
const ownPrize = [];
function balance(action, region) {
  if (p.intro >= 5 && region) pace(p, region);
  for (const v of check(p)) if (v.f.id === 'car-own') ownPrize.push(p.owned.length);
  if (firstCar === null && p.intro >= 5 && p.money >= shop[0].price) firstCar = Math.ceil(minutes);
  assert.equal(p.earned, p.money + spent);
  assert.equal(p.owned.length, new Set(p.owned).size);
  if (list && minutes <= 31) console.log(Math.round(minutes), action, p.money, marks(p, 'capital').have);
}
function race(e, medal = 1) {
  assert(eligible(e, car), e.id + ' 不能跑 ' + car);
  const course = buildCourse(roads, e), end = coursePoint(course, course.length);
  assert(course.parts.length && Number.isFinite(end.x));
  const seconds = e.medals[medal - 1], ai = Array.from({ length: e.rivals?.length ?? (e.type === 'rally' || e.special ? 0 : 3) }, () => ({ finish: seconds + 2 }));
  const rank = e.intro || e.elite || e.winter || capitalOf(e) || !ai.length ? 1 : 3;
  const r = { elapsed: seconds, success: true, event: e, medal, ai, rank };
  const first = !p.finishes[e.id];
  const gain = settleRace(p, e, seconds, rank, medal, true);
  if (capitalOf(e) && won(r)) stamp(p, e.region);
  if (e.winter && won(r)) silver(p, e.region);
  if (e.elite) settle(p, events);
  tell('race', { p, car, first, race: r, reward: gain });
  ran(p, e);
  p.km += course.length / 1000;
  at = [end.x, end.y];
  minutes += seconds / 60 + 3;
  balance(e.id, e.region);
}
function journey(t, medal = 2) {
  const route = tripRoute(roads, t), q = coursePoint(route, route.length);
  const seconds = tripMedals(t, route.length)[3 - medal];
  assert(route.parts.length && Number.isFinite(q.x));
  assert.equal(settleTrip(p, t, route.length, seconds, car).medal, medal);
  p.km += route.length / 1000;
  minutes += seconds / 60 + 1;
  at = [q.x, q.y];
  balance(t.id, t.region);
}
function arrive(region) {
  const arrival = arrivalOf(region), camp = campOf(region);
  if (arrival) journey(arrival);
  else {
    // 首赛领 GTI 后镜头把车交给玩家时，已经到了距首个营地约两公里处。
    if (p.intro === 4 && region === 'capital') {
      const q = campApproach(roads, where(), camp, 2000);
      at = [q.x, q.y];
    }
    const path = trip(roads, [snapRoad(roads, ...at), snapRoad(roads, ...camp.start)]);
    if (p.intro === 4) {
      assert(Math.abs(path.length - 2000) < 10, '交车后还有两公里');
      for (let m = 0; m < path.length - 120; m += 5) {
        const q = coursePoint(path, m);
        assert(Math.hypot(q.x - camp.start[0], q.y - camp.start[1]) > 100, '隔着公路过早触发营地');
      }
    }
    const q = coursePoint(path, path.length);
    p.km += path.length / 1000;
    minutes += path.length / 1000;
    at = [q.x, q.y];
  }
  assert(Math.hypot(at[0] - camp.start[0], at[1] - camp.start[1]) < 100, region + ' 进区路没到营地');
  p.camps.push(region);
  p.intro = 5;
  aimAt(p, region);
  award(p, 'camp');
  tell('camp', { p, id: region });
  balance(region, region);
}
function site(s) {
  assert(!p.discoveries.includes(s.id));
  p.discoveries.push(s.id);
  if (s.kind === 'relic') claimRelic(p, s.id);
  award(p, s.kind);
  tell('find', { p, item: s, kind: s.kind });
  at = s.stop || s.start;
  minutes += 6;
  balance(s.id, s.region);
}
function stars(c, n) {
  const trial = new Challenges(p, () => {});
  trial.car = car;
  trial.finish(c, c.stars[n - 1]);
  aimAt(p, c.region);
  at = c.end || c.start;
  minutes += 2;
  balance(c.id, c.region);
}

// 前八章不靠抽车、停用改件，只用主线送的车。主跑铜牌，没够印记才补星和重跑。
race(events.find((e) => e.intro), 2);
assert(p.owned.includes('C') && p.intro === 4);
for (const r of regions) {
  assert.equal(nextGoal(p, r.id).kind, 'camp');
  arrive(r.id);
  car = p.owned.includes('awd') ? 'awd' : 'C';
  const tasks = [];
  while (!marks(p, r.id).ready) {
    const g = nextGoal(p, aimRegion(p, r.id), (id, m) => pickMark(p, id, m, around()));
    assert(!markGarage(p, g, car, camps), r.id + ' 主线选车还需换车');
    const t = g.target;
    assert(t && t.region === r.id && !t.far, r.id + ' 空指引 ' + tasks.join(','));
    assert(tasks.length < 36, r.id + ' 指引重复 ' + tasks.join(','));
    tasks.push(t.id);
    if (t.medals) race(t, 1 + (p.finishes[t.id]?.medal || 0));
    else if (t.stars) stars(t, 1 + (p.best[t.id]?.stars || 0));
    else site(t);
  }
  actions += tasks.length;
  const g = nextGoal(p, r.id);
  assert.equal(g.kind, 'cap');
  race(byEvent(g.event), 2);
  assert(p.stamps.includes(r.id));
  if (list) console.log(r.name, Math.round(minutes), p.earned, tasks.join(','));
  skip();
}
assert.equal(stampCount(p), regions.length);
assert.equal(nextGoal(p).kind, 'finale');
for (const [i, leg] of legs.entries()) {
  const e = legEvent(roads, events, leg, i, cars[car].grade);
  assert(e.length > 500 && buildCourse(roads, e).parts.length);
  p.km += e.length / 1000;
  minutes += e.length / 1200;
}
stamp(p, finale.id);
balance(finale.id);
assert.equal(p.owned.length, roster.filter((c) => c.source === 'story').length);
assert(firstCar && firstCar <= 30);
console.log('首车预算 ' + firstCar + ' 分，八章 ' + actions + ' 次印记指引，约 ' + Math.round(minutes) + ' 分，主线 ' + p.owned.length + ' 台，攒下 ' + p.money);
skip();

// 全部可领内容。按触发条件结算，保留所有券，不借车、不用商店车跑比赛。
const owner = (e) => {
  const id = p.owned.find((id) => eligible(e, id) && suits(e, id, p.setup[id]));
  assert(id, e.id + ' 缺合适的免费车');
  return id;
};
for (const s of found) if (!p.discoveries.includes(s.id)) site(s);
for (const [, gift] of relicRewards) {
  if (gift.car) assert(p.owned.includes(gift.car));
  if (gift.livery) assert(p.liveries.includes(gift.livery));
}
for (const c of challenges) if ((p.best[c.id]?.stars || 0) < 3) stars(c, 3);
for (const t of trips) journey(t, 3);
for (const e of events) {
  if (e.elite || p.finishes[e.id]?.medal === 3) continue;
  car = owner(e);
  race(e, 3);
}
let allMarks = 0;
for (const r of regions) {
  const { events, challenges, sites } = index[r.id];
  const total = events.length * 3 + challenges.length + sites.reduce((n, s) => n + (s.kind === 'relic' ? 2 : 1), 0)
    + trips.filter((t) => t.region === r.id).length * 6 + arrivals.filter((t) => t.region === r.id).length * 2;
  assert.equal(marks(p, r.id).have, total, r.id);
  allMarks += total;
}
for (const e of rows(events)) {
  car = owner(e);
  const g = pickAfter(p, around());
  assert(g && g.elite && !taken(p, g));
  race(g, 3);
}
assert.equal(p.career.elite, 2);
assert(!settle(p, events));
car = 'buggy';
assert(!pickAfter(p, around()));
for (let n = 0; n < regions.length; n++) {
  const g = winterGoal(p, around(), camps);
  assert(g && g.event.winter);
  race(g.event, 3);
  assert.equal(second(p).length, n + 1);
}
assert(!winterGoal(p, around(), camps));
assert.equal(p.owned.length + shop.length, roster.length);
skip();
console.log('全印记 ' + allMarks + '，遗车 ' + relicRewards.size + ' 处，名路 ' + rows(events).length + ' 场，银章 ' + second(p).length + ' 枚。累计 ' + p.earned + '，商店总价 ' + cost + '，未用 ' + p.spins + ' 张券');

// 实际买齐，不够时重复一场 S 级名路；全收集后再给每台车装上零件，核对重装不再扣费。
let replays = 0;
const again = rows(events).find((e) => e.type === 'road' && e.class === 'S' && !e.rule);
car = owner(again);
for (const c of shop) {
  const price = equipPrice(p, c.id);
  while (p.money < price) {
    assert(++replays < 300);
    race(again, 3);
  }
  assert(addCar(p, c.id));
  p.money -= price;
  spent += price;
  balance(c.id);
}
assert.equal(spent, cost);
assert.deepEqual(ownPrize, [5, 16, roster.length]);
assert.equal(p.owned.length, roster.length);
skip();
let available = 0;
for (const id of p.owned) for (const [key, part] of Object.entries(PARTS)) {
  for (let level = 1; level < part.levels.length; level++) available += priceOf(id, key, level, p.setup[id]);
}
for (const id of p.owned) for (const key of Object.keys(PARTS)) {
  if (priceOf(id, key, 1, p.setup[id]) > p.money) continue;
  spent += fitPart(p, id, key, 1);
  assert.equal(fitPart(p, id, key, 1), 0);
}
balance('改装');
skip();
assert.equal(p.earned, p.money + spent);
feats.stop();
console.log('补跑 ' + again.id + ' ' + replays + ' 次，' + p.owned.length + ' 台齐。可购改件总价 ' + available + '，已实购 ' + (spent - cost) + '，余额 ' + p.money);
