// 生涯推演：四种玩法各走完八枚章，看用时、收入和每区节奏。改奖励或印记门槛前后都跑一遍。
// node tools/career-sim.mjs
import fs from 'node:fs';
import assert from 'node:assert';
import data from '../src/generated/events.js';
import { arrivalOf, settleTrip, trips } from '../src/game/trips.js';
import { byId, capitalOf, chart, focus, lockOf, marks, nextGoal, pace, regions, stamp, stampCount } from '../src/game/career.js';
import { check, open } from '../src/game/feats.js';
import { award, levelOf, newProgress, settleRace } from '../src/game/progress.js';
import { cars } from '../src/drivetrain.js';

const sites = JSON.parse(fs.readFileSync(new URL('../docs/data/landmarks.json', import.meta.url)));
const index = chart(data.events, data.challenges, sites);
// 分钟：每件事连带路上的时间；skill 是平均奖牌，mix 是先比赛、再挑战、再景点的配比。
const players = {
  比赛为主: { medal: 2.4, stars: 2, races: 1, chal: 0.3, see: 0.2 },
  什么都来: { medal: 2, stars: 2, races: 0.5, chal: 0.5, see: 0.6 },
  逛岛为主: { medal: 1.5, stars: 1.5, races: 0.2, chal: 0.6, see: 1 },
  爱开长路: { medal: 1.8, stars: 1.5, races: 0.3, chal: 0.4, see: 0.6 },
  新手: { medal: 1.1, stars: 1.2, races: 0.5, chal: 0.5, see: 0.5 },
};
const minutes = { race: 4, retry: 3, chal: 2, see: 6, arrive: 12, camp: 3 };
const roads = { 爱开长路: true };
let failed = 0;
const need = (ok, text) => { if (!ok) { failed++; console.log('  不合格：' + text); } };
for (const [who, style] of Object.entries(players)) {
  const p = newProgress();
  open(p);
  let time = 5, seed = 7, feat = 0;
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
  const rows = [], bought = [];
  while (stampCount(p) < 8) {
    const id = focus(p), r = byId[id], t0 = time, m0 = p.money;
    p.camps.push(id); award(p, 'camp'); time += minutes.camp;
    const way = arrivalOf(id), long = trips.find((t) => t.region === id);
    if (way) { settleTrip(p, way, 15000, 15 / way.pace[1] * 3600 - 1, 'D'); time += minutes.arrive; }
    if (roads[who]) { settleTrip(p, long, 60000, 60 / long.pace[1] * 3600 - 1, 'D'); time += 60 / long.pace[1] * 60 + 2; }
    const todo = { races: index[id].events.filter((e) => !p.finishes[e.id] && !lockOf(p, e)), chal: index[id].challenges.slice(), see: index[id].sites.slice() };
    assert(todo.races.length || marks(p, id).ran, id + ' 没有能跑的赛事');
    let guard = 0;
    while (!marks(p, id).ready && guard++ < 200) {
      const force = !marks(p, id).ran && marks(p, id).full;
      if (todo.races.length && (force || rnd() < style.races || guard > 60)) run(todo.races.shift(), Math.max(1, around(style.medal, 3)));
      else if (todo.chal.length && rnd() < style.chal) { const c = todo.chal.shift(), stars = around(style.stars, 3); p.best[c.id] = { score: 1, stars }; award(p, c.type, stars / 3); time += minutes.chal; }
      else if (todo.see.length && rnd() < style.see) { const s = todo.see.shift(); p.discoveries.push(s.id); award(p, s.kind); if (s.kind === 'relic') p.owned.push('box'); time += minutes.see; }
      pace(p, id);
    }
    need(marks(p, id).ready, who + ' 在' + r.name + '攒不满');
    const cap = data.events.find((e) => e.id === r.cap);
    if (style.medal < 2) time += cap.medals[2] / 60 + minutes.retry;
    assert.equal(nextGoal(p, id).kind, 'cap');
    run(cap, Math.max(2, around(style.medal, 3)));
    stamp(p, id);
    honour();
    const best = Object.entries(cars).filter(([k, c]) => !p.owned.includes(k) && c.price <= p.money && !regions.some((q) => q.prize === k) && !['box', 'camper', 'coupe', 'classic', 'super'].includes(k)).sort((a, b) => b[1].price - a[1].price)[0];
    rows.push([r.name, Math.round(time - t0) + ' 分', '+' + Math.round((p.money - m0) / 1000) + 'k', marks(p, id).have + '/' + r.need].join(' '));
    need(time - t0 > 25 && time - t0 < (roads[who] ? 130 : who === '新手' ? 120 : 100), who + ' ' + r.name + ' 用了 ' + Math.round(time - t0) + ' 分');
    if (best) { p.money -= best[1].price; p.owned.push(best[0]); bought.push(best[1].name); }
  }
  console.log(who, (time / 60).toFixed(1) + ' 小时', '等级 ' + levelOf(p.xp), '总收入 ' + Math.round(p.earned / 1000) + 'k', '其中成就 ' + Math.round(feat / 1000) + 'k', '余 ' + Math.round(p.money / 1000) + 'k', '买了：' + (bought.join('、') || '无'));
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
