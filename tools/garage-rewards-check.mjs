// 车库获取、老档追溯、天赋和独占奖励。只用逻辑层，node tools/garage-rewards-check.mjs。
import assert from 'node:assert/strict';
import sites from '../docs/data/landmarks.json' with { type: 'json' };
import { cars } from '../src/drivetrain.js';
import data from '../src/generated/events.js';
import { fresh, validate } from '../src/store.js';
import { addCar, eliteCar, equipPrice, newProgress, settleRace, winterCar } from '../src/game/progress.js';
import { claimRelic, relicModels, relicRewards, vintagePaint } from '../src/game/discovery-models.js';
import { finale, lockOf, regions, second, silver, stamp, winterCap } from '../src/game/career.js';
import { prizes, rows, settle } from '../src/game/elite.js';
import { pool } from '../src/game/prizes.js';
import { check, featOf, open, recorder, titleOf } from '../src/game/feats.js';
import { tell } from '../src/game/bus.js';
import { Challenges } from '../src/game/activities.js';
import { clock, count, EPOCH, listOf, thisWeek, weekOf, weekTick } from '../src/game/week.js';
import { fitPart, slide, resetTune, useSet } from '../src/game/workshop.js';
import { light, listen, NONE, nodeState, perks, raceBonus, tree, TREES, weigh } from '../src/game/mastery.js';

const ids = Object.keys(cars), keys = (source) => ids.filter((id) => cars[id].source === source);
const same = (actual, expected) => assert.deepEqual(actual.slice().sort(), expected.slice().sort());
const funds = (p) => [p.money, p.earned, p.xp];
const regionsDone = regions.map((r) => r.id);
const places = sites.filter((s) => s.kind === 'relic').map((s) => s.id);
const first = data.events.find((e) => e.intro), elite = rows(data.events);
const oldPaints = ['D', 'C', 'pickup', 'open', 'awd', 'B', 'gt', 'buggy'];
const p = newProgress();
assert.deepEqual(['story', 'relic', 'winter', 'elite', 'shop'].map((key) => keys(key).length), [9, 6, 1, 1, 15]);
assert.equal(winterCar, 'baja');
assert.equal(eliteCar, 'turbo');
assert.equal(keys('story').length + keys('relic').length + keys('shop').length + 2, ids.length);
assert(pool.filter((item) => item.kind === 'car').every((item) => ['relic', 'shop'].includes(cars[item.id].source)));
for (const id of ids) {
  if (id === 'D') assert.equal(equipPrice(p, id), 0);
  else if (cars[id].source === 'shop') assert.equal(equipPrice(p, id), cars[id].price);
  else assert.throws(() => equipPrice(p, id), Error, id + ' 能在开局直接买');
}

// 旧四台遗车和八套涂装的颜色照旧。没有钥匙也能收集车漆，不能顺手把压轴车开走。
same([...relicRewards.keys()], places);
same([...relicModels.keys()], places);
const relics = newProgress();
for (const site of places) {
  const { car, livery } = claimRelic(relics, site);
  assert.equal(relicModels.get(site), car || livery);
  assert(cars[car || livery]);
  const after = structuredClone(relics);
  claimRelic(relics, site);
  assert.deepEqual(relics, after);
}
same(relics.owned, ['D', ...keys('relic')]);
same(relics.liveries, oldPaints);
oldPaints.forEach((id, i) => {
  const shade = (i + 4) % 6;
  assert.deepEqual(vintagePaint(id), { finish: 2, color: 4 + shade, stripe: 1 + shade });
});
assert.deepEqual(funds(relics), [0, 0, 0]);

// 从开局跑到终章。首赛没夺冠、冬季未开放、重复交卷都不提前给车。
settleRace(p, first, 300, 2, 1, true);
assert(!p.owned.includes('C'));
const firstCash = p.money, firstWin = settleRace(p, first, 200, 1, 3, true);
assert(p.owned.includes('C'));
assert.equal(p.money - firstCash, firstWin.money);
const alreadyWon = newProgress();
alreadyWon.intro = 5;
const normal = settleRace(alreadyWon, first, 200, 1, 3, true);
assert.equal(firstWin.money - normal.money, 5000);
assert.deepEqual(settleRace(p, first, 200, 1, 3, true).money, settleRace(alreadyWon, first, 200, 1, 3, true).money);
const cold = winterCap(data.events.find((e) => e.id === regions[0].cap));
for (const id of regionsDone) {
  stamp(p, id);
  const was = funds(p);
  assert.equal(stamp(p, id), null);
  assert.deepEqual(funds(p), was);
}
assert(lockOf(p, cold));
assert.equal(silver(p, regionsDone[0]), null);
assert(!p.owned.includes(finale.prize));
stamp(p, finale.id);
same(p.owned, keys('story'));
assert(!lockOf(p, cold));
assert.equal(silver(p, '不存在的区'), null);
for (const [i, id] of regionsDone.slice().reverse().entries()) {
  const last = i === regionsDone.length - 1, before = funds(p), gift = silver(p, id);
  assert.equal(gift.car, last ? winterCar : undefined);
  assert.equal(p.money - before[0], last ? 300000 : 60000);
  assert.equal(p.xp - before[2], 400);
  assert.equal(p.owned.includes(winterCar), last);
  const was = funds(p);
  assert.equal(silver(p, id), null);
  assert.deepEqual(funds(p), was);
}
same(second(p), regionsDone);

// 名路十场允许先跑 S 级。独自爬山的铜牌不算，其他场即使拿金也须第一。
assert.equal(settle(p, []), null);
for (const e of elite) p.finishes[e.id] = { place: 1, medal: 3, seconds: 200 };
const solo = elite.find((e) => !e.rivals.length), firstA = elite.find((e) => e.class === 'A');
assert.equal(settle(p, elite.slice(0, -1)), null);
assert.equal(settle(p, [...elite, firstA]), null);
p.finishes[solo.id].medal = 1;
p.finishes[firstA.id].place = 2;
assert.equal(settle(p, data.events), null);
assert.equal(featOf['race-elite'].now(p), elite.length - 2);
const lateA = structuredClone(p);
p.finishes[firstA.id].place = 1;
assert.equal(settle(p, data.events).money, prizes.A);
assert(!p.owned.includes(eliteCar));
p.finishes[solo.id].medal = 2;
assert.equal(featOf['race-elite'].now(p), elite.length);
const prize = settle(p, data.events);
assert.equal(prize.car, eliteCar);
assert.equal(prize.money, prizes.all);
assert(p.prizes.liveries.includes(prizes.livery));
// 先拿四场 S，最后一场 A 同时跨过两档，也要按相同的标准结算。
lateA.finishes[solo.id].medal = 2;
assert.equal(settle(lateA, data.events), null);
lateA.finishes[firstA.id].place = 1;
const together = settle(lateA, data.events);
assert.equal(together.money, prizes.A + prizes.all);
assert.equal(together.car, eliteCar);
assert.equal(settle(lateA, data.events), null);
assert.deepEqual(lateA, p);
const paid = structuredClone(p);
assert.equal(settle(p, data.events), null);
assert.deepEqual(p, paid);
for (const id of places) claimRelic(p, id);
for (const id of keys('shop')) {
  const price = equipPrice(p, id);
  assert(price > 0);
  assert(addCar(p, id));
  assert(!addCar(p, id));
}
same(p.owned, ids);
for (const id of ids) assert.equal(equipPrice(p, id), 0);

// 老档保留自己买过的车、调校和涂装。把档案反复导入、导出，不多领钱，不丢旧成就。
const old = fresh(16), q = old.progress;
old.car = 'pickup';
q.owned = ['D', 'C', 'box', 'open', 'pickup', 'camper', 'awd', 'B', 'coupe', 'gt', 'buggy', 'ev', 'classic', 'super'];
q.money = 123;
q.xp = 456;
q.earned = 789;
q.discoveries = places.slice();
q.liveries = oldPaints.slice();
q.stamps = [...regionsDone, finale.id];
q.career = { second: regionsDone.slice(), elite: 2 };
q.setup = { D: { color: 8, stripe: 2, power: 2 }, C: { color: 1, vintage: 0 }, pickup: { lift: 2 } };
q.mastery = { C: { all: 90, points: 0, got: ['a0'], seen: [] } };
open(q);
q.feats.got['car-own'] = q.feats.got['car-all'] = 3;
q.feats.title = 'car-own';
const snapshot = structuredClone(old), restored = validate(old, 16), after = restored.progress;
assert.deepEqual(old, snapshot, '读档时改写了输入');
assert.equal(restored.car, old.car);
same(after.owned, [...q.owned, 'giulia', 'duster', winterCar, eliteCar]);
for (const field of ['mastery', 'liveries', 'setup', 'feats', 'career', 'money', 'earned', 'xp']) assert.deepEqual(after[field], q[field]);
assert.deepEqual(validate(JSON.parse(JSON.stringify(restored)), 16), restored);
assert.equal(settle(after, data.events), null);
assert.equal(silver(after, regionsDone[0]), null);
check(after);
assert.equal(titleOf(after), '全套钥匙');
assert.equal(after.feats.got['car-all'], 3);
// 同样是旧车单的 14 台，已经领的两档要保留，没领过的只能按现有数量计算。
for (const was of [0, 2]) {
  const file = fresh(16), { progress: legacy } = file;
  legacy.owned = q.owned.slice();
  legacy.km = 1426.7;
  legacy.setup = structuredClone(q.setup);
  legacy.feats = { got: { 'car-own': was } };
  file.car = 'pickup';
  const restored = validate(file, 16);
  const p = restored.progress;
  open(p);
  check(p);
  assert.equal(restored.car, file.car);
  same(p.owned, legacy.owned);
  assert.equal(p.km, legacy.km);
  assert.deepEqual(p.setup, legacy.setup);
  assert.equal(p.feats.got['car-own'], was || 1);
  for (const id of ['mini', 'delta']) addCar(p, id);
  const earned = check(p).filter((v) => v.f.id === 'car-own');
  assert.equal(earned.length, was === 2 ? 0 : 1);
  assert.equal(p.feats.got['car-own'], 2);
  assert(!titleOf(p));
}
const partial = fresh(0);
partial.progress.career = { elite: 1, second: [...regionsDone.slice(1), regionsDone[1]] };
partial.progress.discoveries = ['relic-hvalnes', 'relic-vesturdalur'];
partial.progress.setup = { D: { color: 0, power: 1 } };
const some = validate(partial, 0).progress;
same(some.owned, ['D', 'giulia']);
same(some.liveries, ['D', 'awd']);
assert.deepEqual(some.setup.D, partial.progress.setup.D);
const legacy = { ...fresh(10), version: 1, car: 'B' };
delete legacy.progress;
same(validate(legacy, 10).progress.owned, ['D', 'B']);

// 借车可以完成任务。保存时不能带走，开着借车也不能改件、调校、攒熟练或点天赋。
for (const id of [winterCar, eliteCar, 'mini', 'C', 'awd']) {
  const loan = fresh(0);
  loan.car = id;
  const b = loan.progress;
  b.money = 9999999;
  b.week = { car: id };
  const off = listen({ car: () => id });
  tell('chain', { p: b, car: id, points: 2500 });
  tell('race', { p: b, car: id, first: true, race: { success: true, event: first, ai: [], elapsed: 200, medal: 3 } });
  off();
  assert(!b.mastery[id]);
  assert.throws(() => light(b, id, 'a0'));
  assert.throws(() => fitPart(b, id, 'power', 1));
  assert.throws(() => slide(b, id, 'psi', 2));
  assert.throws(() => resetTune(b, id));
  assert.throws(() => useSet(b, id, 'snow'));
  b.mastery[id] = { got: ['x'] };
  assert.equal(perks(b, id), NONE);
  assert.equal(validate(loan, 0).car, 'D');
  delete b.owned;
  const clean = validate(loan, 0);
  assert.equal(clean.car, 'D');
  assert.deepEqual(clean.progress.owned, ['D']);
}

// 每车九格，最后一格各自有不同名字和效果。花完熟练，重复点击不再收费。
same(Object.keys(TREES), ids);
const names = new Set(), effects = new Set();
for (const id of ids) {
  const nodes = tree(id), last = nodes.at(-1);
  assert.equal(nodes.length, 9);
  assert.equal(new Set(nodes.map((n) => n.id)).size, nodes.length);
  names.add(last.name);
  effects.add(JSON.stringify(Object.entries(last.perk).sort()));
  const cost = nodes.reduce((sum, n) => sum + n.cost, 0);
  const bond = p.mastery[id] = { all: cost, points: cost, got: [], seen: [] };
  assert.equal(nodeState(p, id, last), 'shut');
  for (const node of nodes) {
    assert.equal(nodeState(p, id, node), 'ready');
    light(p, id, node.id);
    light(p, id, node.id);
  }
  assert.equal(bond.points, 0);
  assert.equal(bond.got.length, 9);
  const perksOf = perks(p, id);
  for (const key of Object.keys(last.perk)) assert(!Number.isNaN(perksOf[key]), id + '.' + key);
}
assert.equal(names.size, ids.length);
assert.equal(effects.size, ids.length);
assert.equal(weigh(perks(p, 'delta'), 'fast', 5, 1), 1.6);
assert.equal(weigh(perks(p, 'delta'), 'fast', 0, 1), 1);
assert.equal(weigh(perks(p, 'baja'), 'jump', 2, 1), 4.5);
assert.equal(weigh(perks(p, 'duster'), 'wade', 0, 1), 2);
assert.equal(weigh(perks(p, 's14'), 'drift', 0, 21), weigh(perks(p, 's14'), 'drift', 0, 1) * 2);
const gain = (rewound) => {
  const gain = { money: 1000, xp: 1 };
  raceBonus(p, { success: true, rank: 1, rewound }, gain, perks(p, 'turbo'));
  return gain.money;
};
assert.equal(gain(false), 1680);
assert.equal(gain(true), 1200);
console.log(ids.length + ' 台全可获得，' + places.length + ' 处遗车、独占领奖、旧档迁移、' + ids.length * 9 + ' 格天赋通过');

// 连续换周，实际走一遍本周单子。每周换车时重读档，借来的车只算胜场，不算收藏或熟练。
const guest = fresh(16), clockBefore = clock.now;
guest.progress.intro = 5;
addCar(guest.progress, 'C');
guest.car = 'C';
let run = guest.progress, chosen;
const writing = recorder({ curtain: () => 0, rain: () => 0, season: () => 'summer' });
const stop = listen({ car: () => chosen });
const weekCars = new Set();
for (let i = 2; i < 2 + ids.length; i++) {
  clock.now = () => EPOCH + (i * 7 + 1) * 86400000;
  const w = thisWeek(run), week = weekOf(i);
  chosen = w.car;
  weekCars.add(chosen);
  const [, task, , { race: event }] = listOf(week, chosen);
  assert(!event.elite && !event.special && !event.intro && !regions.some((r) => r.cap === event.id));
  weekTick(run, { id: chosen });
  run.km += 1;
  weekTick(run, { id: chosen });
  assert.equal(count(w, 'list'), 1);
  tell('chain', { p: run, car: chosen, points: 2000, kinds: { [task.feat]: task.need } });
  const [x, y] = week.sight.spots[1];
  tell('photo', { p: run, car: chosen, x, y });
  const race = { success: true, event, ai: [{ finish: 210 }], rank: 1, elapsed: 200, medal: 3 };
  tell('race', { p: run, car: chosen, first: true, race });
  assert.equal(count(w, 'list'), 4);
  const balance = funds(run);
  tell('race', { p: run, car: chosen, first: false, race });
  assert.deepEqual(funds(run), balance);
  check(run);
  assert.equal(run.feats.got['car-all'] || 0, [3, 12, 24].filter((n) => n <= weekCars.size).length);
  assert(!run.feats.got['car-own']);
  if (!run.owned.includes(chosen)) {
    assert(!run.mastery[chosen] && !run.setup[chosen]);
    assert.equal(validate({ ...guest, car: chosen, progress: run }, 16).car, 'D');
  }
  const reload = validate(JSON.parse(JSON.stringify({ ...guest, progress: run })), 16);
  run = reload.progress;
  assert.equal(reload.car, 'C');
  same(run.owned, ['D', 'C']);
  assert.equal(count(thisWeek(run), 'list'), 4);
}
same([...weekCars], ids);
stop();
writing.stop();
clock.now = clockBefore;
console.log(weekCars.size + ' 周单子重读档后，保留原车、记录胜场，借车没计入收藏');

// 一位小数恰好压线。旧记录可能同分却少一星，重跑必须补记，之后不能反复领钱、经验或印记。
for (const c of data.challenges) {
  const game = newProgress(), trial = new Challenges(game, () => {});
  for (const [tier, need] of c.stars.entries()) {
    trial.finish(c, need - 0.06);
    assert.equal(game.best[c.id].stars, tier);
    trial.finish(c, need - 0.01);
    assert.deepEqual(game.best[c.id], { score: need, stars: tier + 1 });
    game.best[c.id].stars = tier;
    trial.finish(c, need);
    assert.equal(game.best[c.id].stars, tier + 1);
    const received = funds(game);
    trial.finish(c, need);
    trial.finish(c, need + 0.03);
    assert.deepEqual(funds(game), received);
  }
}
console.log(data.challenges.length + ' 处挑战每档边界和旧档同分补星通过');
