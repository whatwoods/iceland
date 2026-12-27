// 生涯推演：五种玩法各走完八枚章，领终章车，看用时、买车、改装和每区节奏。改奖励或印记门槛前后都跑一遍。
// node tools/career-sim.mjs
import fs from 'node:fs';
import assert from 'node:assert';
import data from '../src/generated/events.js';
import { arrivalOf, settleTrip, trips } from '../src/game/trips.js';
import { byId, capitalOf, chart, focus, lockOf, marks, nextGoal, pace, regions, stamp, stampCount } from '../src/game/career.js';
import { check, open } from '../src/game/feats.js';
import { addCar, award, equipPrice, levelOf, newProgress, settleRace } from '../src/game/progress.js';
import { cars } from '../src/drivetrain.js';
import { claimRelic, relicRewards } from '../src/game/discovery-models.js';
import { fitPart, priceOf } from '../src/game/workshop.js';

const sites = JSON.parse(fs.readFileSync(new URL('../docs/data/landmarks.json', import.meta.url)));
const index = chart(data.events, data.challenges, sites);
// 分钟：每件事连带路上的时间；medal 是平均奖牌，races、chal、see 是依次选比赛、挑战、景点的概率。
const players = {
  比赛为主: { medal: 2.4, stars: 2, races: 1, chal: 0.3, see: 0.2 },
  什么都来: { medal: 2, stars: 2, races: 0.5, chal: 0.5, see: 0.6 },
  逛岛为主: { medal: 1.5, stars: 1.5, races: 0.2, chal: 0.6, see: 1 },
  爱开长路: { medal: 1.8, stars: 1.5, races: 0.3, chal: 0.4, see: 0.6 },
  新手: { medal: 1.1, stars: 1.2, races: 0.5, chal: 0.5, see: 0.5 },
};
const minutes = { race: 4, retry: 3, chal: 2, see: 6, arrive: 12, camp: 3 };
const roads = { 爱开长路: true };
const shop = Object.values(cars).filter((c) => c.source === 'shop').sort((a, b) => b.price - a.price);
const cheapest = shop.at(-1);
const total = shop.reduce((sum, c) => sum + c.price, 0);
console.log('商店', shop.length, '台，共', total / 10000, '万克朗，最便宜的', cheapest.name, cheapest.price);
assert(Math.abs(total - 3300000) < 330000, '全车价格超出预算一成以上');
let failed = 0;
const need = (ok, text) => { if (!ok) { failed++; console.log('  不合格：' + text); } };
for (const [who, style] of Object.entries(players)) {
  const p = newProgress();
  open(p);
  let time = 5, seed = 7, feat = 0, tuning = 0;
  const rows = [], bought = [];
  const buy = (car) => {
    const price = equipPrice(p, car.id);
    assert(price > 0 && p.money >= price);
    assert(addCar(p, car.id));
    p.money -= price;
    bought.push({ ...car, time });
  };
  const discover = (s) => {
    if (p.discoveries.includes(s.id)) return;
    p.discoveries.push(s.id);
    if (s.kind === 'relic') claimRelic(p, s.id);
    award(p, s.kind);
    time += minutes.see;
  };
  // 预算留四分之一改装。从最近拿到的车开始，优先换适合路面的轮胎，再加动力和刹车。
  const garage = () => {
    for (const id of p.owned.slice().reverse()) {
      const tyres = cars[id].discipline === 'road' ? 3 : 1;
      for (const [part, level] of [['tyres', tyres], ['power', 2], ['brakes', 2], ['light', 1], ['gearbox', 1]]) {
        const cost = priceOf(id, part, level, p.setup[id]);
        if (cost && cost <= p.money && tuning + cost <= p.earned / 4) tuning += fitPart(p, id, part, level);
      }
    }
    // 第一台选便宜的，自此至少开一个半小时再换车，通关前回营地也看看能买什么。
    if (bought.length && time - bought.at(-1).time < 90 && stampCount(p) < regions.length) return;
    // 先从 D 级换到 C 级或更高，以后只考虑 B 级起步，且不往下换。
    const grade = 'DCBAS', floor = Math.max(bought.length > 1 ? 2 : 1, grade.indexOf(bought.at(-1)?.grade));
    const car = shop.find((c) => !p.owned.includes(c.id) && grade.indexOf(c.grade) >= floor && c.price <= p.money);
    if (car) buy(car);
  };
  // 成就：里程、腾空这些按开了多久折算，和真存档一样结账。每小时的数取自第七期试玩的存档（967 公里约十六小时）：
  // 路外 11 公里、擦身不到 1 次；飞起来当时记了 66 次，滞空半秒以上的约占八分之一（越野赛每小时 25 次，路上 3 次）。
  const honour = () => {
    const h = time / 60, m = p.money;
    Object.assign(p, { km: h * 55, offKm: h * 11, water: Math.floor(h * 8), jumps: Math.floor(h * 8), near: Math.floor(h), topChain: Math.min(14000, 6000 + h * 700) });
    check(p);
    feat += p.money - m;
  };
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const around = (v, top) => Math.max(top === 3 && v > 1 ? 1 : 0, Math.min(3, Math.floor(v + rnd())));
  const run = (e, medal) => { time += e.medals[2] / 60 * (1.15 - medal * 0.05) + minutes.race; settleRace(p, e, e.medals[2] * (1.3 - medal * 0.1), medal > 1 ? 1 : 3, medal, true); };
  settleRace(p, data.events[0], 200, 1, 2, true); time += 8; p.intro = 5;
  // 营地开张后，每次结算都可以看自己能不能买第一台。
  const account = (camp = false) => {
    honour();
    if (!bought.length && p.money >= cheapest.price) buy(cheapest);
    else if (camp || (bought.length && time - bought.at(-1).time >= 90)) garage();
  };
  while (stampCount(p) < regions.length) {
    const id = focus(p), r = byId[id], t0 = time, m0 = p.earned;
    p.camps.push(id); award(p, 'camp'); time += minutes.camp; account();
    const way = arrivalOf(id), long = trips.find((t) => t.region === id);
    if (way) { settleTrip(p, way, 15000, 15 / way.pace[1] * 3600 - 1, 'D'); time += minutes.arrive; account(); }
    const todo = { races: index[id].events.filter((e) => !p.finishes[e.id] && !lockOf(p, e)), chal: index[id].challenges.slice(), see: index[id].sites.slice() };
    assert(todo.races.length || marks(p, id).ran, id + ' 没有能跑的赛事');
    let guard = 0;
    while (!marks(p, id).ready && guard++ < 200) {
      const force = !marks(p, id).ran && marks(p, id).full;
      if (todo.races.length && (force || rnd() < style.races || guard > 60)) run(todo.races.shift(), Math.max(1, around(style.medal, 3)));
      else if (todo.chal.length && rnd() < style.chal) { const c = todo.chal.shift(), stars = around(style.stars, 3); p.best[c.id] = { score: 1, stars }; award(p, c.type, stars / 3); time += minutes.chal; }
      else if (todo.see.length && rnd() < style.see) discover(todo.see.shift());
      pace(p, id);
      account();
      // 每区先玩一项活动，再跑长途，首站也能在出发之前逛逛商店。
      if (roads[who] && guard === 1) {
        settleTrip(p, long, 60000, 60 / long.pace[1] * 3600 - 1, 'D');
        time += 60 / long.pace[1] * 60 + 2;
        pace(p, id);
        account();
      }
    }
    need(marks(p, id).ready, who + ' 在' + r.name + '攒不满');
    const cap = data.events.find((e) => e.id === r.cap);
    if (style.medal < 2) time += cap.medals[2] / 60 + minutes.retry;
    assert.equal(nextGoal(p, id).kind, 'cap');
    run(cap, Math.max(2, around(style.medal, 3)));
    stamp(p, id);
    // 路过东南拐去找一次遗车，爱逛景点的也在首都找一次。
    if (id === 'southeast' || (id === 'capital' && style.see >= 0.6))
      discover(index[id].sites.find((s) => relicRewards.get(s.id)?.car));
    account(true);
    rows.push([r.name, Math.round(time - t0) + ' 分', '+' + Math.round((p.earned - m0) / 1000) + 'k', marks(p, id).have + '/' + r.need].join(' '));
    need(time - t0 > 25 && time - t0 < (roads[who] ? 130 : who === '新手' ? 120 : 100), who + ' ' + r.name + ' 用了 ' + Math.round(time - t0) + ' 分');
  }
  stamp(p, 'finale');
  honour();
  const relics = p.owned.filter((id) => cars[id].source === 'relic').length;
  assert.equal(new Set(p.owned).size, p.owned.length);
  assert.equal(p.money + tuning + bought.reduce((sum, c) => sum + c.price, 0), p.earned);
  need(p.owned.length >= 14 && p.owned.length <= 17, who + ' 主线车库规模 ' + p.owned.length);
  need(bought.length >= 4 && bought.length <= 6, who + ' 买了 ' + bought.length + ' 台');
  need(relics >= 1 && relics <= 2, who + ' 找到 ' + relics + ' 台遗车');
  need(p.money < p.earned * 0.2, who + ' 还有两成以上的收入没花掉');
  need(tuning >= p.earned * 0.2 && tuning <= p.earned * 0.3, who + ' 改装开销异常 ' + tuning);
  need(bought[0]?.time <= 40, who + ' 第一台买得太晚 ' + Math.round(bought[0]?.time) + ' 分钟');
  console.log(who, (time / 60).toFixed(1) + ' 小时', '等级 ' + levelOf(p.xp), '总收入 ' + Math.round(p.earned / 1000) + 'k', '其中成就 ' + Math.round(feat / 1000) + 'k', '余 ' + Math.round(p.money / 1000) + 'k', '改装 ' + Math.round(tuning / p.earned * 100) + '%', '共有 ' + p.owned.length + ' 台，买了 ' + bought.map((c) => c.short + '(' + Math.round(c.time) + '分)').join('、'));
  console.log('  ' + rows.join('｜'));
  need(feat < p.earned * 0.15, who + ' 成就给了 ' + Math.round(feat / 1000) + 'k，太多');
  need(time / 60 > 5 && time / 60 < 14, who + ' 总时长 ' + (time / 60).toFixed(1));
}
// 任何一个区都能当第一站（首都之后随便去）。
for (const r of regions) {
  const p = newProgress(); p.stamps.push('capital');
  need(index[r.id].events.some((e) => !lockOf(p, e)), r.name + ' 第二站没赛事可跑');
}
for (const e of data.events) if (capitalOf(e)) assert(byId[e.region].cap === e.id, e.id + ' 不在自己的区');
process.exitCode = failed ? 1 : 0;
console.log(failed ? failed + ' 项不合格' : '全部合格');
