// 八位当地人的逻辑检查：台词、轮换、上场的车和强度、交手记录、老存档。node tools/locals-check.mjs，几秒钟。
import { buildCourse, events, Race, world } from './drive/island.mjs';
const { bounds, entrants } = await import('../src/game/race.js');
const { cars } = await import('../src/drivetrain.js');
const { capitalOf, regions, won, winterCap } = await import('../src/game/career.js');
const { legs } = await import('../src/game/finale.js');
const { newProgress } = await import('../src/game/progress.js');
const { tell } = await import('../src/game/bus.js');
const { CLOSE, EDGE, FAR, driveOf, duel, fill, lines, passing, recall, score, seat, settle } = await import('../src/game/locals.js');
const { stage, weekOf } = await import('../src/game/week.js');
const { fresh, validate } = await import('../src/store.js');

let failed = 0, passed = 0;
const ok = (name, good, note = '') => {
  good ? passed++ : failed++;
  if (!good) console.log('不过  ' + name + (note !== '' ? '：' + note : ''));
};
const { ground } = await world(), size = { road: 6, circuit: 5, cross: 3, duel: 1 };
const make = (e, grade = e.class) => new Race(e, buildCourse(ground.roads, e), grade);
const shape = (r) => JSON.stringify(r.ai.map((d) => [d.model, d.factor, d.meters, d.lane, d.pose.bounds]));

// ===== 台词 =====
const timed = ['capital', 'southeast', 'north', 'highlands'], all = [];
for (const r of regions) {
  const say = lines[r.id], cap = events.events.find((e) => e.id === r.cap);
  ok(r.host + ' 计时压轴才有 miss', !!say.miss === timed.includes(r.id) && (make(cap).fieldSize < 2) === timed.includes(r.id));
  for (const kind of ['first', 'close', 'win', 'big', 'lose', 'streak', 'rewind', 'stamped', ...(say.miss ? ['miss'] : [])])
    ok(r.host + ' ' + kind + ' 两到三句', say[kind]?.length >= 2 && say[kind].length <= 3 && new Set(say[kind]).size === say[kind].length), all.push(...say[kind]);
  for (const kind of ['winter', 'finale']) for (const k of ['lead', 'trail', 'even']) {
    ok(r.host + ' ' + kind + ' ' + k, !!say[kind]?.[k]);
    if (k !== 'even') ok('提到交手记录 ' + say[kind][k], /\{[wl]\}/.test(say[kind][k]));
    all.push(fill(say[kind][k], { w: 28, l: 19 }));
  }
}
for (const s of all) {
  ok('不超过二十个字 ' + s, [...s].length <= 20, [...s].length);
  ok('没有性别代词、感叹号、空位 ' + s, !/[他她！!{}]/.test(s));
}
ok('没有两句一样', new Set(all).size === all.length);

// ===== 上场 =====
const rank = (g) => 'DCBA'.indexOf(g), out = {};
for (const e of events.events) {
  if (e.elite) { ok('名路没有当地人 ' + e.id, !seat(make(e), newProgress())); continue; }
  const plain = make(e), r = make(e), again = make(e), p = newProgress(), id = e.region, host = regions.find((x) => x.id === id).host;
  const d = seat(r, p);
  p.career.duels = { [id]: { w: 1, l: 0, run: 1, said: {} } };
  const d2 = seat(again, p);
  if (!size[e.type]) { ok('没有对手就不出现 ' + e.id, !d && !d2); continue; }
  ok('有名字而且只有一个 ' + e.id, d?.name === host && r.ai.filter((o) => o.name).length === 1);
  if (capitalOf(e) || e.intro) {
    ok((e.intro ? '第一场' : '压轴') + '的对手没动 ' + e.id, shape(r) === shape(plain) && shape(again) === shape(plain));
    if (e.intro) ok('第一场开的也是这个人的车', d.model === driveOf(id, e.class));
    continue;
  }
  (out[id] ||= []).push(e.class + ' ' + cars[d.model].name);
  const field = entrants[e.class].map((m) => rank(cars[m].grade));
  if (e.type === 'duel') ok('单挑标定车型与当地人一致 ' + e.id, plain.ai[0].model === d.model);
  ok('开自己的车 ' + e.id, d.model === driveOf(id, e.class, e.type === 'cross' ? r.auto.model : null));
  ok('车级合赛事 ' + e.id, rank(cars[d.model].grade) >= Math.min(...field) && rank(cars[d.model].grade) <= Math.max(...field), cars[d.model].grade + ' 进 ' + e.class);
  ok('碰撞盒跟着车换 ' + e.id, r.ai.every((o) => o.pose.bounds === bounds[o.model]));
  ok('同场没有第二台 ' + e.id, r.ai.filter((o) => o.model === d.model).length === 1);
  const top = plain.ai.at(-1).factor, slot = r.ai.indexOf(d), others = (x, me) => x.ai.every((o, i) => o === me || o.factor === plain.ai[i].factor);
  ok('没赢过时在玩家前一位 ' + e.id, d.meters > r.auto.meters && r.ai.every((o) => o === d || o.meters >= d.meters || o.meters < r.auto.meters));
  ok('没赢过时照那一位的配速 ' + e.id, d.factor === plain.ai[slot].factor && others(r, d));
  ok('赢过以后排头位 ' + e.id, again.ai.every((o) => o.meters <= d2.meters));
  ok('赢过以后略高一点 ' + e.id, d2.factor > top && d2.factor <= top * (1 + EDGE) + 1e-9 && others(again, d2));
  const w = make(e);
  ok('本周连赛不来 ' + e.id, !seat(w, p, stage(weekOf(1), 0).plan) && shape(w) === shape(plain) && w.ai.every((o) => !o.name));
}
for (const r of regions) {
  ok('每个区平时都有 ' + r.id, !!out[r.id]);
  const cold = winterCap(events.events.find((e) => e.id === r.cap)), a = make(cold), b = make(cold);
  seat(b, newProgress());
  ok('冬天压轴的对手没动 ' + r.id, shape(a) === shape(b));
}
for (const [i, l] of legs.entries()) {
  const from = events.events.find((e) => e.region === l.region && e.type === 'road') || events.events.find((e) => e.region === l.region && size[e.type]);
  const e = { ...from, id: 'finale-' + i, type: 'duel', leg: i + 1, rivals: [l.rival], intro: false }, a = make(e), b = make(e);
  seat(b, newProgress());
  ok('终章的对手没动 ' + l.region, shape(a) === shape(b) && b.ai[0].model === l.rival && !!b.ai[0].name);
}

// ===== 赛后 =====
const road = (id) => events.events.find((e) => e.region === id && size[e.type] && !capitalOf(e) && !e.intro);
// gap：你比当地人早几秒；rank 只影响压轴。
const race = (e, p, gap, more = {}) => {
  const r = make(e), d = seat(r, p);
  Object.assign(r, { elapsed: 200, success: true, rank: gap > 0 ? 1 : 2, medal: gap > 0 ? 3 : 1 }, more);
  if (d) d.finish = 200 + gap;
  return r;
};
for (const reg of regions) {
  const e = road(reg.id), say = lines[reg.id], cap = events.events.find((v) => v.id === reg.cap);
  for (const win of [1, 0]) {
    const p = newProgress();
    ok('头一回见 ' + reg.host, settle(p, race(e, p, win ? 1 : -1)) === say.first[win ? 0 : 1]);
  }
  const p = newProgress();
  settle(p, race(e, p, 3));
  for (const [kind, gap, more] of [['close', CLOSE / 2], ['win', (CLOSE + FAR) / 2], ['big', FAR + 2], ['rewind', 3, { rewound: true }]]) {
    const got = Array.from({ length: 7 }, () => settle(p, race(e, p, gap, more)));
    ok('情形对 ' + reg.host + ' ' + kind, got.every((s) => say[kind].includes(s)), got.join());
    ok('不连着重复 ' + reg.host + ' ' + kind, got.every((s, i) => !i || s !== got[i - 1]) && new Set(got).size === say[kind].length);
  }
  const lost = Array.from({ length: 6 }, () => settle(p, race(e, p, -2)));
  ok('先输后连输 ' + reg.host, say.lose.includes(lost[0]) && lost.slice(1).every((s, i) => say.streak.includes(s) && s !== lost[i]), lost.join());
  ok('比分 ' + reg.host, score(p, reg.id) === '你 29 : 6 ' + reg.host, score(p, reg.id));
  p.stamps = [reg.id];
  let last = '';
  const seen = new Set();
  for (let i = 0; i < 24; i++) {
    const s = settle(p, race(e, p, [1, 4, 12][i % 3]));
    ok('盖过章不连着重复 ' + reg.host, s && s !== last, s);
    seen.add(s);
    last = s;
  }
  ok('盖过章说得到 ' + reg.host, say.stamped.every((s) => seen.has(s)));
  // 压轴：输赢都记；第一次赢下由盖章页说话。
  const q = newProgress(), won1 = race(cap, q, 2), lost1 = race(cap, q, -2, { success: false });
  ok('压轴输了 ' + reg.host, (say.miss || say.lose).includes(settle(q, lost1)) && q.career.duels[reg.id].l === (say.miss ? 0 : 1));
  ok('压轴赢了 ' + reg.host, won(won1) && settle(q, Object.assign(won1, { stamp: {} })) === '' && q.career.duels[reg.id].w === 1);
  // 记得你：没交过手不说，有了就带数。
  const cold = { ...winterCap(cap) }, leg = { ...e, leg: 1 };
  ok('没交过手不提 ' + reg.host, recall(newProgress(), cold) === '' && recall(newProgress(), leg) === '' && score(newProgress(), reg.id) === '');
  for (const [w, l, k] of [[3, 1, 'lead'], [1, 3, 'trail'], [2, 2, 'even']]) {
    q.career.duels[reg.id] = { w, l, run: 1, said: {} };
    ok('冬天和终章提旧账 ' + reg.host, recall(q, cold) === fill(say.winter[k], { w, l }) && recall(q, leg) === fill(say.finale[k], { w, l }) && recall(q, e) === '' && recall(q, cap) === '');
  }
}
{
  // 走一遍事件总线；没有对手的赛事不说话不记账。
  const p = newProgress(), r = race(road('south'), p, 3);
  tell('race', { p, race: r, reward: {}, car: 'D', first: true });
  ok('结算页那行带名字', r.say === '古德伦：' + lines.south.first[0], r.say);
  const solo = make(events.events.find((e) => e.id === 'rally-09'));
  ok('计时赛不说话', settle(p, Object.assign(solo, { success: true, elapsed: 300 })) === '' && score(p, 'south') === '你 1 : 0 古德伦');
  const leg = race({ ...road('south'), leg: 2 }, p, 3);
  ok('终章的一段不记账', settle(p, leg) === '' && score(p, 'south') === '你 1 : 0 古德伦');
}
{
  // 互相超过：起步不喊，来回各喊一次，贴着蹭不喊，倒带回来不喊。
  const r = make(road('south')), d = seat(r, newProgress()), at = (t, gap) => { r.elapsed = t; d.meters = 1000 + gap; r.course.progress = 1000; return passing(r); };
  const got = [at(1, 8), at(4, 8), at(5, 2), at(6, -3), at(7, -6), at(8, -4), at(9, 3), at(10, 6), at(4, -20), at(5, -20)];
  ok('超过和被超过', got.map((g) => (g ? (g.past ? '超' : '被') : '-')).join('') === '----超--被--', JSON.stringify(got));
}
{
  // 老存档：没有 duels 也能读能记；存下去再读一样。
  const blank = fresh(8), old = JSON.parse(JSON.stringify(blank));
  delete old.progress.career;
  old.progress.stamps = ['south'];
  const p = validate(old, 8).progress;
  ok('老存档能读', !duel(p, 'south') && score(p, 'south') === '');
  const first = settle(p, race(road('south'), p, 3));
  ok('老存档已经盖过章，不再自我介绍', first && !lines.south.first.includes(first), first);
  const back = validate(JSON.parse(JSON.stringify({ ...old, progress: p })), 8).progress;
  ok('存了再读一样', score(back, 'south') === '你 1 : 0 古德伦' && JSON.stringify(back.career) === JSON.stringify(p.career));
}
console.log('当地人平时开：' + regions.map((r) => r.host + ' ' + [...new Set(out[r.id])].join('、')).join('；'));
console.log((failed ? failed + ' 项不过，' : '') + passed + ' 项通过，台词 ' + all.length + ' 句');
process.exit(failed ? 1 : 0);
