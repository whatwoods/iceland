// 名路十场（A、S 级专属赛事）的检查。node tools/elite-check.mjs
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { buildCourse, coursePoint, events as data, Race, world } from './drive/island.mjs';
import { advanceDriver } from '../src/game/race.js';
import { cars } from '../src/drivetrain.js';
import { chart, classNeeds, lockOf, marks, regions } from '../src/game/career.js';
import { newProgress } from '../src/game/progress.js';
import { crewOf, count, last, LAST, pageOf, prizes, rows, settle, taken } from '../src/game/elite.js';
import { liveryOf } from '../src/game/liveries.js';
import { seat } from '../src/game/locals.js';
import { listOf, weekOf } from '../src/game/week.js';
let failed = 0, passed = 0;
const ok = (name, good, note = '') => { good ? passed++ : failed++; if (!good) console.log('不过  ' + name + (note !== '' ? '：' + note : '')); };
const { ground } = await world(), { roads } = ground, all = data.events, elite = rows(all), old = all.filter((e) => !e.elite);
const make = (e, setting) => new Race(e, buildCourse(roads, e), e.class, setting);

// ===== 路线 =====
const used = new Map();
for (const e of old) if (!e.points) for (const p of buildCourse(roads, e).parts) used.set(p.s, e.id);
ok('旧赛事一场没少', old.length === 54, old.length);
ok('A 级六场、S 级四场', elite.filter((e) => e.class === 'A').length === 6 && elite.filter((e) => e.class === 'S').length === 4);
ok('八个区都有', regions.every((r) => elite.some((e) => e.region === r.id)));
const mine = new Map();
for (const e of elite) {
  const c = buildCourse(roads, e), a = {}, b = {};
  let gap = 0, own = 0, twice = 0;
  for (let i = 1; i < c.parts.length; i++) {
    const p = c.parts[i - 1], q = c.parts[i];
    coursePoint(c, p.start + p.len - 0.01, a); coursePoint(c, q.start + 0.01, b);
    gap = Math.max(gap, Math.hypot(a.x - b.x, a.y - b.y));
  }
  for (const p of c.parts) { if (used.has(p.s)) own += p.len; if (mine.has(p.s) && mine.get(p.s) !== e.id) twice += p.len; mine.set(p.s, e.id); }
  ok('路线连通 ' + e.id, gap < 1.5, gap.toFixed(2));
  ok('长度和表里一致 ' + e.id, Math.abs(c.length - e.length) < 2 && e.length > 5000 && e.length < 17000, c.length);
  ok('和旧赛事重合不到一成 ' + e.id, own / c.length < 0.1, (own / c.length * 100).toFixed(1) + '%');
  ok('名路之间不重合 ' + e.id, twice / c.length < 0.02);
  const road = c.parts.reduce((s, p) => s + (p.s.half < 2 ? p.len : 0), 0);
  ok('单车道路段不到一成 ' + e.id, road / c.length < 0.1, Math.round(road) + ' 米');
  ok('起点在路线头上 ' + e.id, Math.hypot(coursePoint(c, 0, a).x - e.start[0], a.y - e.start[1]) < 2);
  ok('铜银金依次变快 ' + e.id, e.medals[0] > e.medals[1] && e.medals[1] > e.medals[2]);
  ok('金牌三到六分钟 ' + e.id, e.medals[2] >= 180 && e.medals[2] <= 360, e.medals[2]);
  console.log([e.id, e.class, e.name, (e.length / 1000).toFixed(1) + ' 公里', '重合 ' + (own / c.length * 100).toFixed(0) + '%', '牌 ' + e.medals.join('/')].join('  '));
}

// ===== 阵容 =====
const rank = (m) => 'DCBAS'.indexOf(cars[m].grade);
for (const e of elite) {
  const crew = crewOf(e), page = pageOf(e), r = make(e);
  ok('阵容和表里一致 ' + e.id, crew.map((c) => c.model).join() === e.rivals.join() && r.ai.length === crew.length && r.fieldSize === crew.length + 1);
  ok('每人有名字有短评，不重名 ' + e.id, crew.every((c) => c.name && c.line) && new Set(crew.map((c) => c.name)).size === crew.length);
  ok('同一车型不超过七台 ' + e.id, Math.max(0, ...Object.values(Object.groupBy(crew, (c) => c.model)).map((l) => l.length)) < 7);
  // 从 Hiace 追到 Huracán 那场是故意从慢到快；别的场不低于本级两级，至少一台同级。
  if (crew.length) ok('有同级的车 ' + e.id, crew.some((c) => rank(c.model) === 'DCBAS'.indexOf(e.class) || (e.class === 'S' && c.model === 'super')));
  if (e.id !== 'elite-10') ok('对手不低于 C 级 ' + e.id, crew.every((c) => rank(c.model) >= ('DCBAS'.indexOf(e.class) - 2)), crew.map((c) => c.model + cars[c.model].grade).join());
  ok('没有性别代词、感叹号 ' + e.id, !/[他她！!]/.test(page.line + page.big + page.small + crew.map((c) => c.line).join('')));
  ok('当地人不来 ' + e.id, !seat(make(e), newProgress()));
  ok('困难加钱判得对 ' + e.id, make(e, 'hard').hard === crew.length > 0);
}

// ===== 规则 =====
/** 自动驾驶参照跑一遍真规则。 */
function run(e, factor, setting) {
  const r = make(e, setting), car = {};
  r.auto.factor = factor;
  for (let i = 0; i < 30 * 900 && r.phase !== 'result'; i++) {
    r.step(1 / 30, car, { autopilot: true });
    if (r.cuts) ok.live = Math.max(ok.live || 0, r.ai.filter((d) => d.out).length - r.cut);
  }
  return r;
}
for (const e of elite) {
  const good = run(e, 1.215), slow = run(e, 0.7);
  ok('熟练参照拿第一 ' + e.id, good.phase === 'result' && good.success && good.rank === 1, good.rank);
  ok('没有对手卡死 ' + e.id, good.ai.every((d) => d.out || d.maxStopped < 8), good.ai.map((d) => d.maxStopped.toFixed(0)).join());
  if (e.rule === 'out') {
    ok('每道线出局一台，剩下的冲终点 ' + e.id, good.cut === good.cuts.length && good.ai.filter((d) => d.out).length === e.rivals.length + 1 - LAST[e.class]);
    ok('慢的那台自己出局，不给奖牌 ' + e.id, slow.dropout && !slow.success && slow.medal === 0);
    ok('线离终点有一段 ' + e.id, good.course.length - good.cuts.at(-1) > 1500 && good.cuts[0] > 2000);
  } else ok('慢的也能到终点 ' + e.id, slow.phase === 'result' && slow.success);
  if (e.rule === 'catch') {
    const r = make(e), at = r.ai.map((d) => d.meters);
    ok('出发前都在前面，先走的在更前面或更慢 ' + e.id, r.rank === e.rivals.length + 1 && at.every((m) => m > 500), at.map(Math.round).join());
    ok('先走的秒数从大到小 ' + e.id, e.heads.length === e.rivals.length && e.heads.every((v, i) => !i || v <= e.heads[i - 1]), e.heads.join());
    r.stage();
    ok('重摆一次位置不变 ' + e.id, r.ai.every((d, i) => Math.abs(d.meters - at[i]) < 0.01));
  }
}
ok('同一步不会多出局', ok.live === 0 || ok.live === undefined, ok.live);
{
  const e = elite.find((v) => v.rule === 'out'), r = make(e);
  ok('没起跑时不提示最后一名', !last(r));
}

// ===== 等级锁 =====
for (const e of elite) {
  const need = classNeeds[e.class], p = newProgress(), ids = regions.map((r) => r.id);
  p.stamps = ids.slice(0, need - 1);
  ok('差一枚章就写差一枚 ' + e.id, lockOf(p, e) === '再盖 1 枚章', lockOf(p, e));
  p.career.old = 50;
  ok('老存档的等级不顶用 ' + e.id, !!lockOf(p, e));
  p.stamps = ids.slice(0, need);
  ok('章够就开 ' + e.id, lockOf(p, e) === '');
}

// ===== 印记不变 =====
{
  const sites = JSON.parse(fs.readFileSync(new URL('../docs/data/landmarks.json', import.meta.url))), p = newProgress();
  for (const e of all) p.finishes[e.id] = { seconds: 1, medal: 3, place: 1 };
  chart(old, data.challenges, sites);
  const a = regions.map((r) => JSON.stringify(marks(p, r.id))).join();
  chart(all, data.challenges, sites);
  ok('全拿金牌，印记也不多一个', a === regions.map((r) => JSON.stringify(marks(p, r.id))).join());
}

// ===== 拿下和收尾奖励 =====
{
  const p = newProgress(), money = () => p.money;
  p.career = {};
  const finish = (list, place = 1, medal = 2) => { for (const e of list) p.finishes[e.id] = { seconds: 200, medal, place }; };
  const A = elite.filter((e) => e.class === 'A'), S = elite.filter((e) => e.class === 'S');
  finish(A, 2, 3);
  ok('金牌但不是第一，不算拿下', count(p, all) === 0 && !settle(p, all));
  finish(A);
  let was = money(), s = settle(p, all);
  ok('A 级齐了发一次', s?.step === 1 && money() - was === prizes.A && !settle(p, all));
  finish(S);
  const solo = S.find((e) => !e.rivals.length);
  p.finishes[solo.id].medal = 1;
  ok('独自爬山铜牌不算', !taken(p, solo) && !settle(p, all));
  p.finishes[solo.id].medal = 2;
  was = money(); s = settle(p, all);
  ok('十场齐了发一次，带涂装', s?.step === 2 && money() - was === prizes.all && p.prizes.liveries.includes(prizes.livery) && !!liveryOf(prizes.livery) && !settle(p, all));
  const q = newProgress(); q.career = {};
  Object.assign(q.finishes, p.finishes);
  ok('一次补齐两份都给', settle(q, all)?.money === prizes.A + prizes.all);
}

// ===== 每周题目和加赛事以前逐周一样 =====
{
  const base = JSON.parse(fs.readFileSync(new URL('../docs/data/week-base.json', import.meta.url))), weeks = base.weeks || base;
  let bad = 0, n = 0;
  // 拍照点会跟着地标微调，坐标不算进指纹。
  for (const [i, v] of Object.entries(weeks)) {
    const now = weekOf(+i), w = { ...now, sight: { id: now.sight.id, name: now.sight.name } }, hash = createHash('sha1').update(JSON.stringify([w, Object.keys(cars).map((id) => listOf(w, id))])).digest('hex').slice(0, 16);
    n++;
    if (hash !== v.at(-1)) bad++;
  }
  ok('每周题目逐周一致', !bad && n > 150, bad + '/' + n);
  console.log('每周题目比过 ' + n + ' 周');
}
console.log(failed ? failed + ' 项不过' : passed + ' 项全过');
process.exit(failed ? 1 : 0);
