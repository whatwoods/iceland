// 新手引导的逻辑检查：露面次序、讲解只说一次、老玩家不被打扰、提示一次一条。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import data from '../src/generated/events.js';
import { newProgress } from '../src/game/progress.js';
import { chart, regions } from '../src/game/career.js';
import { deeds, firstTime, fresh, guide, opened, visited } from '../src/game/guide.js';
import { notices } from '../src/game/notices.js';

const sites = JSON.parse(fs.readFileSync(new URL('../docs/data/landmarks.json', import.meta.url)));
chart(data.events, data.challenges, sites);
const plain = data.events.filter((e) => !e.special), x = { talent: () => true, score: () => 10, next: () => 'golden' };
const race = (p, n) => plain.slice(0, n).forEach((e) => (p.finishes[e.id] = { medal: 2, place: 2, seconds: 300 }));
const keys = ['garage', 'events', 'week', 'trips'], shown = (p) => keys.filter((k) => opened(p, k)).join();
const told = (p) => { const out = []; for (let i = 0; i < 20; i++) guide(p, x, (t) => out.push(t)); return out; };

const p = newProgress();
p.intro = 3;
assert.equal(shown(p), '');
assert.deepEqual(told(p), [], '第一场之前不讲');
race(p, 1); p.intro = 4;
assert.equal(shown(p), 'garage');
assert.deepEqual(told(p), [], '没开营地不讲');
p.intro = 5; p.camps.push('capital');
assert.equal(shown(p), 'garage,events');
assert.deepEqual(told(p), ['攒满 10 个印记'], '开营地只讲印记');
assert(firstTime(p, 'roam') && !firstTime(p, 'roam'), '路遇怎么答应只讲一次');
p.money = 9000; race(p, 2);
assert.deepEqual(told(p), ['车可以改了']);
race(p, 3);
assert.equal(shown(p), 'garage,events,week');
assert.deepEqual(told(p), ['这台车能点天赋了', '本周活动开了']);
race(p, 4);
assert.equal(shown(p), 'garage,events,week,trips');
assert.deepEqual(told(p), ['公路之旅开了']);
assert.deepEqual(told(p), [], '不重复');
assert(fresh(p, 'week')); visited(p, 'week'); assert(!fresh(p, 'week'));
assert.deepEqual(JSON.parse(JSON.stringify(p)).career.seen, p.career.seen);

// 不比赛的人也会一样样露面。
const walker = newProgress(); walker.intro = 5; race(walker, 1);
walker.discoveries.push(...sites.slice(0, 6).map((s) => s.id));
assert.equal(shown(walker), 'garage,events,week,trips');
// 老玩家：什么都开着，一句都不讲。
const old = newProgress(); old.intro = 5; race(old, 12);
assert(deeds(old) >= 14); assert.equal(shown(old), keys.join()); assert.deepEqual(told(old), []); assert(!firstTime(old, 'roam')); assert(keys.every((k) => !fresh(old, k)));

// 领过六场或十场奖励的老存档，不要再播开通通知。玩家已经参加过该组也不提示。
for (const step of [0, 1, 2]) {
  const p = newProgress();
  p.intro = 5;
  p.stamps = [...regions.map((r) => r.id), 'finale'];
  p.career.elite = step;
  const entered = structuredClone(p), lines = [];
  assert.deepEqual(told(p), ['名路开了', 'S 级名路开了'].slice(step));
  guide(entered, { ...x, triedElite: () => true }, (t) => lines.push(t));
  assert.deepEqual(lines, []);
}

// 队列。
let now = null, log = [], t = 0;
const q = notices((a) => { assert(!now, '一次一条'); now = a; log.push([a, t]); }, () => (now = null));
const run = (s, quiet = false, racing = false) => { for (let i = 0; i < s * 10; i++) { t += 0.1; q.step(0.1, quiet, racing); } };
q.tip('讲一', ''); q.tip('讲二', ''); q.say('甲', '', 3); q.say('乙', '', 3); q.say('乙', '新', 3);
run(4, false, true);
assert.deepEqual(log.map((v) => v[0]), ['甲', '乙'], '比赛时不讲解，同名合并');
run(10); assert.equal(log.length, 2, '一分钟最多两条');
run(60); assert.equal(log[2][0], '讲一');
q.say('丙'); run(1, true); run(200);
const at = (n) => log.filter((v) => v[0] === n).map((v) => v[1]);
assert(at('讲二')[0] - at('讲一').at(-1) >= 60, '两条讲解隔开');
assert(log.some((v) => v[0] === '丙') && q.waiting === 0);
// 新档的十分钟：用固定时点模拟首赛、领车和进营地，讲解单独按实际队列计时。
{
  const p = newProgress(), shown = [];
  p.intro = 3;
  p.discoveries.push(sites[0].id);
  p.best[data.challenges[0].id] = { stars: 1, score: 70 };
  let sec = 0, saves = 0;
  const screen = notices((a, b) => shown.push({ sec, a, b }), () => {});
  const info = { ...x, save: () => saves++ };
  for (let i = 0; i < 6000; i++) {
    sec = i / 10;
    if (i === 3000) { race(p, 1); p.intro = 4; }
    if (i === 3900) {
      p.intro = 5;
      p.camps.push('capital');
      screen.say('营地', '', 5, null, { rank: 3 });
    }
    screen.step(.1, false, sec >= 80 && sec < 300);
    if (!(i % 10) && !screen.waiting) guide(p, info, screen.tip);
  }
  assert.deepEqual(shown.map((n) => n.a), ['营地', '攒满 10 个印记', '路边挑战', '新地方']);
  assert.equal(shown[0].sec, 390, '首场前路过的景点和挑战不能提早讲');
  assert(shown[1].sec >= 400 && shown[1].sec < 410, '开营地后第一个空档就讲护照');
  assert(shown[1].b.includes('护照') && shown[3].b.includes('两秒'));
  assert(shown[2].b.includes('双向') && shown[2].b.includes('三颗星'));
  assert.equal(saves, 3, '每次实际讲解完成一次存档');
  console.log('新手前十分钟', shown.map((n) => n.sec + ' 秒 ' + n.a).join('，'));
}
// 队列未读时切档、暂时不该讲、盖章后已经到达、周分改变。
{
  const p = newProgress(), lines = [];
  p.intro = 5;
  p.camps.push('capital');
  const screen = notices((a, b) => lines.push(a + ' ' + b), () => {});
  const wait = () => { for (let i = 0; i < 70; i++) screen.step(.1, false, false); };
  guide(p, x, screen.tip);
  assert(!p.career.seen.includes('marks'));
  screen.clear(true);
  wait();
  assert.equal(lines.length, 0, '读档不得闪过旧讲解');
  let touring = false;
  const info = { ...x, touring: () => touring };
  p.stamps.push('capital');
  guide(p, info, screen.tip);
  touring = true;
  wait();
  assert.equal(lines.length, 0);
  assert(!p.career.seen.includes('stamp'), '未显示的提示应能重新排');
  touring = false;
  guide(p, info, screen.tip);
  p.camps.push('golden');
  wait();
  assert.match(lines[0], /黄金圈营地已开/);
  screen.clear(true);
  race(p, 3);
  p.career.seen.push('talent');
  let points = 5;
  guide(p, { ...info, score: () => points }, screen.tip);
  points = 25;
  wait();
  assert.match(lines.at(-1), /25 分，满 50 有礼物/);
  for (const [score, expected] of [[50, /50 分，满 80 有涂装/], [80, /80 分，两份礼物都达标了/]]) {
    screen.clear(true);
    p.career.seen = p.career.seen.filter((t) => t !== 'week');
    guide(p, { ...info, score: () => points }, screen.tip);
    points = score;
    wait();
    assert.match(lines.at(-1), expected);
  }
  screen.clear(true);
  p.career.seen = p.career.seen.filter((t) => t !== 'week');
  guide(p, { ...info, score: () => 71, extraTicket: () => true }, screen.tip);
  wait();
  assert.match(lines.at(-1), /71 分，满 80 多一张券/);
}
console.log('引导检查全部通过');
