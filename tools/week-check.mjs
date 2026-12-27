// 每周活动和转盘的逻辑检查：node tools/week-check.mjs（几秒钟）。用固定日期推 60 周，不看今天几号。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cars, colors, freeColors } from '../src/drivetrain.js';
import { tell } from '../src/game/bus.js';
import { dailyBook, dateKey, newProgress, reward, share, dayShare, payouts } from '../src/game/progress.js';
import { EPOCH, claim, clock, count, firstThing, has, levelTickets, listOf, pays, place, points, roamSeason, score, scoreOf, seasonAt, stage, standings, thisWeek, weekAt, weekEnds, weekOf } from '../src/game/week.js';
import { FULL, PITY, TRADE, addTickets, cash, draw, pick, pool, wallet } from '../src/game/prizes.js';
import { liveries, weekLivery, wheelLiveries } from '../src/game/liveries.js';
import { validate, fresh } from '../src/store.js';

const DAY = 86400000, WEEK = 7 * DAY, WEEKS = 60;
const start = Date.UTC(2026, 11, 24, 12), first = weekAt(start);
const say = (name, text) => console.log('通过  ' + name + '：' + text);
const at = (ms) => ((clock.now = () => ms), ms);
const rich = (owned) => Object.assign(newProgress(), { intro: 9, owned });

// ===== 60 周的内容 =====
{
  let locks = 0, prev = null, loans = 0;
  const seen = { rule: new Set(), trip: new Set(), livery: new Set(), race: new Set(), sight: new Set() };
  for (let i = first; i < first + WEEKS; i++) {
    const w = weekOf(i);
    for (const [id, c] of Object.entries(cars)) if (c.discipline === 'gravel' && id !== 'classic') {
      const e = listOf(w,id).at(-1).race;
      assert.notEqual(e.type, 'cross', id + ' 缺长行程悬挂');
      assert(!w.races.includes(e), '指定车赛和主赛重复');
    }
    assert.equal(w.races.length, 3, i + ' 主赛不满三场');
    assert.equal(new Set(w.races.map((e) => e.id)).size, 3, i + ' 主赛重复');
    assert.equal(w.spots.length, 3);
    assert.equal(new Set(w.spots.map((s) => s.item.id)).size, 3, i + ' 挑战重复');
    for (const s of w.spots) assert(s.item.start.length === 2 && s.item.stars[s.need - 1] > 0);
    assert(w.trip && w.livery && w.sky.name && w.sight.name && w.race.wild && w.race.road);
    assert.equal(w.season, ['summer', 'autumn', 'winter', 'spring'][((i % 4) + 4) % 4]);
    // 开局一台 Jimny、赢了 GTI 以后各看一遍：单子永远能做，主赛开局车合适或赢了 GTI 就合适。
    for (const owned of [['D'], ['D', 'C']]) {
      const p = rich(owned);
      at(EPOCH + i * WEEK + 1000);
      const before = p.owned.slice(), t = thisWeek(p);
      assert.equal(t.car, w.order[0], i + ' 借用与本周指定车不符');
      if (!owned.includes(t.car)) loans++;
      assert.deepEqual(p.owned, before);
      assert(listOf(w, t.car).length === 4);
      if (!owned.some(w.rule.fits)) locks++;
      if (owned.length === 2) assert(owned.some(w.rule.fits), i + ' 主赛全锁');
      assert(['main', 'list'].includes(firstThing(p, t)));
    }
    for (const id of Object.keys(cars)) for (const s of listOf(w, id)) assert(s.name && !s.name.includes('undefined'));
    assert(w.rivals.length >= Math.max(...w.races.map((e) => ({ cross: 3, circuit: 5 })[e.type] || 6)), '对手名字不够');
    if (prev) {
      assert.notEqual(prev.rule.name, w.rule.name, i + ' 主题和上周一样');
      assert.notEqual(prev.trip.id, w.trip.id, i + ' 公路之旅和上周一样');
      assert.notEqual(prev.livery.id, w.livery.id);
    }
    prev = w;
    seen.rule.add(w.rule.name); seen.trip.add(w.trip.id); seen.livery.add(w.livery.id); seen.sight.add(w.sight.name);
    w.races.forEach((e) => seen.race.add(e.id));
  }
  assert(loans > 0, '借车没有覆盖新手');
  const cycle = Object.keys(cars).map((_, index) => weekOf(index+2).order[0]);
  assert.deepEqual(new Set(cycle), new Set(Object.keys(cars)), '扩容后每轮所有车型都能借到');
  assert.notEqual(cycle.at(-1), weekOf(cycle.length+2).order[0]);
  assert.equal(points.main * 3 + points.list * 4 + points.spot * 3 + points.trip + points.day * 5, 100);
  assert.equal(scoreOf(0xffff), 100);
  assert(100 - points.day * 5 >= pays.gifts[1].at, '不做每日也要够得着第二份');
  say('60 周内容', `主题 ${seen.rule.size} 种、公路 ${seen.trip.size} 条、涂装 ${seen.livery.size} 套、主赛用过 ${seen.race.size} 场；只有 Jimny 时有 ${locks} 周主赛进不去（其余三类都能做），有 GTI 后 0 周`);
}
// 同一周谁算都一样：换进程顺序、换时区都不影响。
{
  const print = (i) => { const w = weekOf(i); return [w.rule.name, w.races.map((e) => e.id), w.spots.map((s) => s.item.id), w.trip.id, w.sky.name, w.order, w.rivals].join('|'); };
  const a = Array.from({ length: 100 }, (_, i) => print(i)), b = Array.from({ length: 100 }, (_, i) => print(99 - i)).reverse();
  assert.deepEqual(a, b);
  const zone = process.env.TZ, stamps = ['2026-12-31T23:59:59Z', '2027-01-01T00:00:01Z', '2027-12-31T23:59:59Z', '2028-02-29T12:00:00Z'];
  for (const tz of ['UTC', 'Asia/Shanghai', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
    process.env.TZ = tz;
    for (const s of stamps) {
      const ms = Date.parse(s), i = weekAt(ms);
      assert(EPOCH + i * WEEK <= ms && ms < weekEnds(i));
      assert.equal(new Date(EPOCH + i * WEEK).toISOString().slice(11, 19), '12:00:00');
    }
    assert.equal(weekAt(Date.parse(stamps[0])), weekAt(Date.parse(stamps[1])), '跨年不该换周');
    // 每日按当地日期走，跨年连着算。
    const p = rich(['D', 'C']);
    for (let d = 0; d < 9; d++) {
      const now = new Date(2026, 11, 28 + d, 21);
      at(+now);
      const book = dailyBook(p, dateKey(now)), t = book.tasks[0];
      p[t.key] += t.target;
      dailyBook(p, dateKey(now));
    }
    assert.equal(p.streak, 9, tz + ' 跨年断了连续天数');
  }
  if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
  say('日期', '跨年、闰日、四个时区都对；换周恒在北京时间周四 20:00');
}

// ===== 走真的事件做完一周 =====
function runStage(p, n, rank) {
  const w = thisWeek(p), week = weekOf(w.i), s = stage(week, n), size = { cross: 3, circuit: 5 }[s.event.type] || 6;
  const car = p.owned.find(week.rule.fits);
  const r = { success: true, event: s.event, plan: s.plan, rank, ai: Array.from({ length: size }, (_, k) => ({ finish: 100 + ((k + n) % size), meters: 0 })) };
  tell('race', { p, race: r, car });
  return r;
}
function doWeek(p, { rank = 1, days = 5 } = {}) {
  const w = thisWeek(p), week = weekOf(w.i), list = listOf(week, w.car);
  for (let n = 0; n < 3; n++) runStage(p, n, rank);
  tell('chain', { p, car: w.car, points: 1000, kinds: { [list[1].feat]: list[1].need } });
  tell('photo', { p, car: w.car, x: week.sight.spots[1][0], y: week.sight.spots[1][1] });
  tell('race', { p, car: w.car, race: { success: true, event: list[3].race, rank: 1, ai: [] } });
  for (const s of week.spots) tell('challenge', { p, item: s.item, stars: s.need, old: 0, value: 1, car: w.car });
  tell('trip', { p, trip: week.trip, seconds: 1, medal: 'gold', car: w.car });
  const from = clock.now();
  for (let d = 0; d < days; d++) {
    at(from + d * DAY);
    const key = new Date(from + d * DAY).toISOString().slice(0, 10), t = dailyBook(p, key).tasks[0];
    if (t.key === 'xp') reward(p, 0, t.target); else p[t.key] += t.target;
    dailyBook(p, key);
  }
}
{
  at(EPOCH + first * WEEK + 1000);
  const p = rich(['D', 'C']);
  runStage(p, 0, 1);
  const r = runStage(p, 1, 3);
  assert(r.follow && r.note, '前两场结算要接下一场');
  assert.equal(standings(thisWeek(p))[0].points >= 16, true);
  const last = runStage(p, 2, 4);
  assert(!last.follow);
  const paid = thisWeek(p).paid, money = p.money, was = place(thisWeek(p));
  runStage(p, 2, 4);
  assert.equal(p.money, money, '重跑没进步不该给钱');
  runStage(p, 1, 1); runStage(p, 2, 1);
  assert.equal(place(thisWeek(p)), 1);
  assert(Math.abs(p.money - money - (was === 1 ? 0 : cash(pays.main[0] - paid))) <= 100, '只补名次差额');
  // 不合规的车、别周的场次都不算。
  const q = rich(['D', 'super']), w = thisWeek(q), week = weekOf(w.i), s = stage(week, 0);
  tell('race', { p: q, car: 'D', race: { success: true, event: s.event, plan: { tag: { week: w.i - 1, n: 0 } }, rank: 1, ai: [] } });
  tell('race', { p: q, car: 'D', race: { success: false, event: s.event, plan: s.plan, rank: 1, ai: [] } });
  if (!week.rule.fits('super')) tell('race', { p: q, car: 'super', race: { success: true, event: s.event, plan: s.plan, rank: 1, ai: [] } });
  assert.equal(count(w, 'main'), 0);
  // 单子要挨着做，换一台车做不算。
  tell('photo', { p: q, car: w.car, x: week.sight.spots[1][0], y: week.sight.spots[1][1] });
  assert(has(w, 'list', 0) && !has(w, 'list', 2));
  say('连赛和单子', '接场、重跑补差额、车不合规不算、单子挨着做');
}
// 不重复领
{
  at(EPOCH + first * WEEK + 1000);
  const p = rich(['D', 'C']);
  doWeek(p);
  const w = thisWeek(p);
  assert.equal(score(w), 100);
  assert(claim(p, 0) && claim(p, 1));
  assert.equal(claim(p, 0), null); assert.equal(claim(p, 1), null);
  const total = () => [p.money, p.spins, p.prizes.liveries.length].join();
  const money = total();
  at(EPOCH + first * WEEK + 1000);
  doWeek(p);
  assert.equal(total(), money, '同一周再做一遍不该再给');
  // 拨钟：往后两周、往前三周、再回来。
  for (const k of [2, -3, 0]) { at(EPOCH + (first + k) * WEEK + 1000); thisWeek(p); }
  assert.equal(score(thisWeek(p)), 100);
  assert.equal(claim(p, 0), null); assert.equal(claim(p, 1), null);
  doWeek(p);
  assert.equal(total(), money, '拨钟回来不该再给');
  // 存盘读回一样。
  const back = JSON.parse(JSON.stringify(p));
  at(EPOCH + first * WEEK + 1000);
  assert.equal(score(thisWeek(back)), 100);
  assert.equal(claim(back, 1), null);
  // 忘了收，换周自动给。
  const f = rich(['D', 'C']);
  at(EPOCH + first * WEEK + 1000); doWeek(f);
  const [m, s] = [f.money, f.spins];
  at(EPOCH + (first + 1) * WEEK + 1000);
  thisWeek(f);
  assert.equal(f.money - m, cash(pays.gifts[0].share) + cash(pays.gifts[1].share));
  assert.equal(f.spins - s, 2);
  assert.equal(score(thisWeek(f)), 0);
  say('领奖', '重做、拨钟、存盘读回都不重复给；没收的换周自动到账');
}
// 老存档
{
  const old = fresh(80), p = old.progress;
  for (const k of ['week', 'spins', 'prizes']) delete p[k];
  Object.assign(p, { xp: 9000, intro: 9, daily: { date: '2026-12-22', tasks: [{ key: 'km', name: '行驶', target: 12, unit: '公里', start: 0 }, { key: 'xp', start: 0, target: 650 }, { key: 'near', start: 0, target: 2 }], done: false }, streak: 2, lastDay: '2026-12-21' });
  at(Date.UTC(2026, 11, 22, 3));
  const kept = validate(JSON.parse(JSON.stringify(old)), 80).progress;
  assert.equal(score(thisWeek(kept)), 0);
  dailyBook(kept, '2026-12-22');
  assert.equal(kept.daily.tasks.length, 1);
  assert.equal(kept.streak, 2);
  const spins = kept.spins;
  assert(spins >= 1, '老存档的等级券要补');
  levelTickets(kept);
  assert.equal(kept.spins, spins);
  const chosen = rich(['D']);
  chosen.climate = { season: 'winter' };
  assert.equal(roamSeason(chosen), null, '选过季节的不跟周');
  assert.equal(roamSeason(rich(['D'])), seasonAt(weekAt(clock.now())));
  assert.equal(roamSeason(newProgress()), null, '开场没走完不换季');
  say('老存档', '三件变一件、连续天数保留、等级券补 ' + spins + ' 张且只补一次');
}

// ===== 转盘 =====
{
  assert(Math.abs(pool.reduce((s, v) => s + v.p, 0) - 1) < 1e-9, '概率加起来要是 1');
  const banned = ['super', 'classic', 'open', 'pickup', 'awd', 'ev', 'gt', 'buggy'];
  assert(!pool.some((v) => banned.includes(v.id)), '奖池里有不该有的车');
  // 不触发保底时，抽出来的比例要和界面上写的一样。
  const N = 400000, hit = {};
  for (let n = 0; n < N; n++) hit[pick(12345, n, 0)[0].id] = (hit[pick(12345, n, 0)[0].id] || 0) + 1;
  for (const v of pool) {
    const got = (hit[v.id] || 0) / N, room = 4 * Math.sqrt((v.p * (1 - v.p)) / N);
    assert(Math.abs(got - v.p) < room, `${v.id} 标 ${v.p} 抽出 ${got}`);
  }
  // 真抽：保底、刷新不能重抽。
  let dry = 0, longest = 0, lucky = 0, forced = 0;
  for (let k = 0; k < 400; k++) {
    const p = rich(['D']);
    p.prizes = { seed: k * 7919 };
    addTickets(p, 60);
    dry = 0;
    for (let n = 0; n < 60; n++) {
      const twin = JSON.parse(JSON.stringify(p)), was = p.prizes.dry, a = draw(p), b = draw(twin);
      assert.deepEqual(a, b, '同一份存档两次抽出不同结果');
      assert.equal(p.spins, 59 - n);
      if (a.kind === 'cash') longest = Math.max(longest, ++dry);
      else { if (was === PITY - 1) forced++; dry = 0; lucky++; }
    }
    assert.equal(draw(p), null, '没券还能抽');
    assert.equal(p.prizes.last.length, 6);
    assert.equal(new Set(p.owned).size, p.owned.length, '车重复进车库');
    assert.equal(new Set(p.prizes.liveries).size, p.prizes.liveries.length);
  }
  assert.equal(longest, PITY - 1);
  say('转盘', `40 万次和标注一致；最长连空 ${longest} 次，保底 ${forced} 次；同一份存档重抽结果不变`);
}
// ===== 涂装 =====
{
  assert.equal(new Set(liveries.map((l) => l.id)).size, liveries.length);
  assert.equal(new Set(liveries.map((l) => [l.color, l.finish, l.stripe].join())).size, liveries.length, '有两套长得一样');
  for (const l of liveries) assert(l.color >= freeColors && l.color < colors.length && l.finish >= 0 && l.finish <= 2 && l.stripe >= 0 && l.stripe <= 12);
  // 每周的十六套十六周发完，转盘的不和它混。
  const weekly = new Set(Array.from({ length: 16 }, (_, i) => weekLivery(first + i).id));
  assert.equal(weekly.size, 16);
  assert(wheelLiveries.every((l) => !weekly.has(l.id)) && weekly.size + wheelLiveries.length === liveries.filter((l) => /^[ws]-/.test(l.id)).length);
  say('涂装', `${liveries.length} 套都不一样，每周 16 套、转盘 14 套`);
}
// ===== 经济 =====
{
  const unit = payouts.road[0] * 1.25;
  assert.equal(share()[0], unit);
  // 一张券值几份：分“刚开始抽”和“抽了很多”。车按折价算，涂装按折价算。
  const value = (n, skip = 0) => {
    let sum = 0, times = 0;
    for (let k = 0; k < 3000; k++) {
      const p = rich(['D']);
      p.prizes = { seed: k * 104729 + 7 };
      addTickets(p, n + skip);
      for (let j = 0; j < n + skip; j++) {
        const o = draw(p);
        if (j < skip) continue;
        sum += o.money || (o.kind === 'car' ? cars[o.id].price * TRADE : unit * FULL);
        times++;
      }
    }
    return sum / times / unit;
  };
  const early = value(20), late = value(20, 100);
  assert(early > 1.7 && early < 2.3 && late > 1.7 && late < 2.3, `每张券 ${early.toFixed(2)} / ${late.toFixed(2)} 份`);
  const each = pays.main[0] + pays.list * 4 + pays.spot * 3 + pays.trip + dayShare * 7 + pays.gifts.reduce((s, g) => s + g.share, 0);
  // 真走一遍 12 周全做完，数克朗和券。
  const p = rich(['D', 'C', 'box', 'open']);
  let gained = 0, tickets = 0, level = 0;
  for (let i = first; i < first + 12; i++) {
    at(EPOCH + i * WEEK + 1000);
    thisWeek(p);
    const m = p.money, z = wallet(p), l = z.level || 0, s = p.spins;
    doWeek(p, { days: 7 });
    at(EPOCH + i * WEEK + 6.9 * DAY);
    claim(p, 0); claim(p, 1);
    gained += p.money - m; level += (z.level || 0) - l; tickets += p.spins - s;
  }
  const cashUnits = gained / 12 / unit, weekTickets = (tickets - level) / 12, all = cashUnits + weekTickets * early;
  assert(all >= 12 && all <= 15, `每周 ${all.toFixed(2)} 份`);
  const typical = pays.main[2] + pays.list * 2 + pays.spot * 2 + pays.gifts[0].share + dayShare * 3;
  say('经济', `一份 ${unit} 克朗；全做完每周克朗 ${cashUnits.toFixed(2)} 份（算式 ${each.toFixed(2)}）+ 券 ${weekTickets.toFixed(2)} 张 = ${all.toFixed(1)} 份；每张券 ${early.toFixed(2)} 份（抽过百次后 ${late.toFixed(2)}）；只做一半约 ${(typical + early).toFixed(1)} 份`);
}
// 不许出现花钱的入口。
{
  const text = ['src/shell/week.js', 'src/shell/wheel.js', 'src/game/prizes.js', 'src/game/week.js'].map((f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n');
  assert(!/充值|购买|广告|人民币|￥|requestPay|showAd/.test(text));
  say('真钱', '没有充值、广告入口');
}
console.log('全部通过');
