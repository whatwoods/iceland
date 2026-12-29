// 路遇的检查：真路网上跑。话的长短、什么时候来什么、每种怎么开始怎么结束、半路出事能不能收干净、二十小时的次数和间隔。
// 用法：node tools/roam-check.mjs [小时，默认 20]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { world, project, coursePoint } from './drive/island.mjs';
const { roam, fitting, payOf, openRoam, roamLog, EVERY } = await import('../src/game/roam.js');
const { hosts, kinds, lines, people, place } = await import('../src/game/roam-text.js');
const { newProgress, share } = await import('../src/game/progress.js');
const { on } = await import('../src/game/bus.js');
const { default: content } = await import('../src/generated/events.js');
const { SPECS } = await import('../src/drive/specs.js');
const { wayAhead } = await import('../src/game/roam-road.js');
const hours = +process.argv[2] || 20;

// ===== 话 =====
const longest = { place: '一二三四五六七八'.slice(0, place), name: '一二三四五六七八九十一', n: '15' };
let said = 0;
const count = (kind, sets) => { for (const [key, list] of Object.entries(sets)) for (const t of list) {
  const full = t.replace(/\{(\w+)\}/g, (_, k) => { assert(longest[k], t); return longest[k]; });
  assert([...full].length <= 20, kind + '.' + key + ' 超过二十个字：' + full);
  assert(!/[她他]|破折|——/.test(t), t);
  said++;
} };
for (const [kind, sets] of Object.entries(lines)) {
  assert(kinds[kind]);
  for (const [key, list] of Object.entries(sets)) assert(list.length >= 4 && new Set(list).size === list.length, kind + '.' + key + ' 少于四句或重复');
  count(kind, sets);
}
for (const [id, own] of Object.entries(hosts)) for (const [kind, sets] of Object.entries(own)) {
  for (const key of Object.keys(sets)) assert(lines[kind][key], id + kind + key);
  count(id + '.' + kind, sets);
}
console.log('话：' + said + ' 句，每组至少四句，都不超过二十个字');

// ===== 什么时候来什么 =====
const base = { season: 'summer', weather: 'clear', zone: 'Suðurland', day: 1, sun: 0.6, cloud: 0.2, curtain: 0 }, can = (o) => fitting({ ...base, ...o }).map((k) => k[0]);
assert(!can({ season: 'winter' }).includes('herd') && !can({ season: 'spring' }).includes('herd'), '冬天春天没有羊');
assert(!can({ day: 0.2, season: 'autumn' }).includes('herd'), '夜里没有羊');
assert(!can({ season: 'summer', curtain: 0 }).includes('light'), '白夜没有极光');
assert(can({ season: 'winter', day: 0, curtain: 0.9, sun: -0.4 }).includes('light'), '冬夜有极光');
assert(!can({ season: 'winter', day: 0, curtain: 0, cloud: 0.9, weather: 'cloudy', sun: -0.4 }).includes('light'), '阴天的冬夜没有极光');
assert(can({ weather: 'cloudy', cloud: 0.8, sun: 0.4 }).includes('light') && !can({ weather: 'clear' }).includes('light'), '阴天才有天窗');
assert(can({}).includes('front') && !can({ zone: 'Vestfirðir' }).includes('front') && !can({ day: 0.2 }).includes('front'), '沙墙只在南岸和高地的白天');
for (const w of ['fog', 'sandstorm']) assert(!can({ weather: w }).some((k) => ['dash', 'herd', 'follow', 'help', 'front'].includes(k)), w);
const race = share()[0];
for (const g of 'DCBAS') for (const k of Object.keys(kinds)) assert(payOf(k, 1.2, g, false)[0] < race * { D: 1, C: 1.6, B: 2.4, A: 3.2, S: 4 }[g] * 0.75, '比同车级一场比赛少');

// ===== 台子 =====
let seed = 7;
const rnd = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
const w = await world(), { roads, ground } = w;
const val = (value) => ({ value });
const sky = { season: 'summer', weather: 'clear', zone: 'Suðurland' };
const env = { u: { daylight: val(1), sun: val({ x: 0.4, y: 0.6, z: 0.69 }), cloud: val(0.2), curtain: val(0), rain: val(0), mist: val(0.00004), wind: val(0.3), sand: val(0), flakes: val(0) }, read: () => ({ hour: 13, season: sky.season, weather: sky.weather, region: sky.zone }), setTime() {}, hour: () => 13, season: () => sky.season };
const clear = (o = {}) => { Object.assign(sky, { season: 'summer', weather: 'clear', zone: 'Suðurland' }, o); const u = env.u; u.daylight.value = o.day ?? 1; u.curtain.value = o.curtain ?? 0; u.cloud.value = o.cloud ?? 0.2; u.sun.value = { x: 0.4, y: o.sun ?? 0.6, z: 0.69 }; };
const { place: locate, arrived } = await import('../src/game/arrive.js');
const { landmarkPosition } = await import('../src/game/discovery-models.js');
const sites = JSON.parse(fs.readFileSync(new URL('../docs/data/landmarks.json', import.meta.url))).map((s) => locate(roads, { ...s, start: landmarkPosition(s), view: project(s.camera.lat, s.camera.lon) }));
function rig(id = 'C') {
  const t = { notes: [], ended: [], nav: null, staged: false, race: false, busy: false, saves: 0, traffic: [], time: 0 };
  t.p = newProgress();
  t.p.intro = 5;
  const c = t.car = { id, spec: { grade: SPECS[id][0] }, x: 0, y: 0, vx: 0, vy: 0, heading: 0, speed: 0, impact: 0, hit: null };
  if (!/^[DCBAS]$/.test(c.spec.grade)) c.spec.grade = 'C';
  t.g = roam({ roads, ground, env, rnd, sites, camps: content.camps, car: () => t.car, settings: () => ({ difficulty: 'normal' }), progress: () => t.p, traffic: () => t.traffic, route: () => t.nav, setNav: (v) => (t.nav = v), chime() {}, rock: () => false, staged: () => t.staged, save: () => t.saves++, say: (...a) => t.notes.push(a), chip: (o) => (t.chip = o) });
  t.put = (x, y, dir = 1) => {
    const hit = main(x, y);
    Object.assign(t, { way: wayAhead(roads, hit, dir, 60000), m: 0, v: 0, lane: 1.4 });
    t.g.clear();
    t.sync();
  };
  t.sync = () => {
    const q = coursePoint(t.way, t.m);
    c.x = q.x + q.uy * t.lane;
    c.y = q.y - q.ux * t.lane;
    c.heading = Math.atan2(q.ux, q.uy);
    c.vx = q.ux * t.v;
    c.vy = q.uy * t.v;
    c.speed = t.v;
    c.hit = { s: t.way.parts[q.index].s, d: 0, t: 0.5 };
  };
  // 照着路线开：want 是想要的速度，pull 是加速、刹车最多多少。
  t.go = (want, dt = 1 / 30, gas = 3.5, brake = 6) => {
    t.v += Math.max(-brake * dt, Math.min(gas * dt, want - t.v));
    t.m = Math.min(t.way.length, t.m + t.v * dt);
    t.sync();
    c.impact = 0;
    t.time += dt;
    t.g.step(dt, t.race, t.busy);
    t.g.draw();
  };
  return t;
}
// 只从一号公路上出发，免得落在农场小路里。
const ring = roads.edges.filter((e) => e?.attr[0] === '1').flatMap((e) => e.segs);
const main = (x, y) => { let best = null; for (const s of ring) { const d = Math.hypot(s.x + s.dx / 2 - x, s.y + s.dy / 2 - y); if (!best || d < best.d) best = { s, d, t: 0.5 }; } return best; };
let last = null;
on('roam', (d) => (last = d));
const starts = [[63.78, -20.2], [63.6, -19.45], [63.55, -18.9], [65.6, -19.6], [64.9, -21.6], [65.35, -20.2], [64.0, -16.2], [63.95, -21.0]];
async function raise(t, kind, rare = false) {
  for (const [lat, lon] of starts) for (const dir of [1, -1]) {
    t.put(...project(lat, lon), dir);
    if (t.way.length < 9000) continue;
    await w.focus(t.car.x, t.car.y);
    for (let i = 0; i < 5; i++) {
      t.go(18);
      if (t.g.raise(kind, rare)) return t.g.scene;
      t.m += 700;
      t.sync();
    }
  }
  throw Error(kind + ' 哪儿都摆不下');
}
/** 从头玩到尾；play(e) 返回这一步想开多快。 */
function play(t, play, limit = 420) {
  const e = t.g.scene, from = t.time;
  last = null;
  while (!last && t.g.scene === e && t.time - from < limit) {
    t.go(play(e, t));
    if (e.sheep) {
      const { off,side,m,R } = e.pen, width = R*Math.tan(Math.PI/14);
      for (const a of e.sheep) {
        assert(Math.hypot(a.x-a.previousX,a.y-a.previousY)<.31,'羊单帧跳变');
        if (a.entered) assert(Math.abs(a.m-m)<width && side*(a.o-off)>-R,'羊未走过门就进圈');
      }
    }
  }
  return { seconds: t.time - from, out: last, e };
}
const ends = (t, name) => { for (let i = 0; i < 30 * 900 && t.g.scene; i++) t.go(24); assert(!t.g.scene, name + ' 最后收干净'); assert(t.nav === null, name + ' 借的导航还了'); assert(t.chip === null, name + ' 小条收了'); };
// 路遇的路线从摆出来那一刻的脚下算起。
const here = (t) => t.g.scene.way.progress;
const stopAt = (m, t, top) => (m - here(t) < 1 ? 0 : Math.min(top, Math.sqrt(2 * 2.4 * (m - here(t)))));
const good = {
  dash: (e, t) => 45,
  help: (e, t) => stopAt((e.s.phase === 'wait' ? e.actors[0] : e.actors[1]).meters - 9, t, 17),
  herd: (e, t) => { const back = Math.min(...e.sheep.filter((a) => !a.home).map((a) => a.m)), gap = back - here(t); return gap > 60 ? 20 : gap > 12 ? 4.5 : gap > 8 ? 2.4 : 0; },
  follow: (e, t) => { if (e.s.stopped) return stopAt(e.actors[0].meters - 10, t, 12); const a = e.actors.reduce((a, b) => (!b.parked && b.meters < a.meters ? b : a)); return Math.max(0, Math.min(26, a.speed + (a.meters - 30 - here(t)) * 0.3)); },
  light: (e, t) => stopAt(e.spot.m, t, 24),
  front: () => 16,
};
const times = {};
for (const [kind, set, rare] of [['dash'], ['dash', {}, true], ['help'], ['help'], ['help'], ['help'], ['herd', { season: 'autumn' }], ['herd', { season: 'autumn' }, true], ['follow'], ['follow'], ['follow', {}, true], ['light', { season: 'winter', day: 0, curtain: 0.9, sun: -0.3 }], ['light', { season: 'winter', day: 0, curtain: 0.9, sun: -0.3 }, true], ['light', { cloud: 0.85, weather: 'cloudy', sun: 0.35 }], ['light', { cloud: 0.85, weather: 'cloudy', sun: 0.35 }, true], ['front'], ['front', { season: 'winter', day: 0.8 }, true]]) {
  clear(set);
  const t = rig('B');
  await raise(t, kind, rare);
  const r = play(t, good[kind]), money = t.p.money;
  assert(r.out, kind + ' 没有结局 ' + JSON.stringify(r.e.s));
  assert(r.out.success, kind + ' 该成 ' + JSON.stringify(r.out.data) + JSON.stringify(r.e.s));
  if (kind==='herd') {
    assert.equal(r.e.s.home,r.e.sheep.length);
    assert.equal(new Set(r.e.sheep.map(a=>a.seat)).size,r.e.sheep.length,'圈内站位不能重复');
  }
  assert.deepEqual(['best', 'car', 'data', 'id', 'kind', 'p', 'region', 'success'], Object.keys(r.out).sort());
  assert(t.saves >= 1 && t.p.roam.kinds[kind].done === 1 && r.out.data.money > 0);
  for (const [a, b] of t.notes) assert(!/null|undefined|NaN|\{/.test(a + b), a + b);
  console.log(kinds[kind].name + (rare ? '（罕见）' : '') + '：做成，' + Math.round(r.seconds) + ' 秒，+' + r.out.data.money + '　' + t.notes.map((n) => n.join('｜').replace(/｜[\d.]+$/, '')).join(' / '));
  (times[kind] ||= []).push(r.seconds);
  void money;
  ends(t, kind);
}
{ // 前面真有景点就带到景点去。
  clear();
  let named = '';
  for (const name of ['众神瀑布', '纳马山地热区']) for (const from of [1, -1]) for (const dir of [1, -1]) {
    // 从景点沿路退两公里六，再朝两头各试一次。
    clear();
    const o = sites.find((v) => v.name_zh === name), back = wayAhead(roads, roads.nearest(o.start[0], o.start[1], 800), from, 2600);
    if (back.length < 2550) continue;
    const q = coursePoint(back, back.length - 20), t = rig('B');
    t.put(q.x, q.y, dir);
    await w.focus(t.car.x, t.car.y);
    t.go(15);
    if (!t.g.raise('follow', false) || !t.g.scene.site) continue;
    const r = play(t, good.follow);
    assert(r.out?.success && arrived(r.e.site, t.car.x, t.car.y), r.e.site.name_zh);
    named += r.e.site.name_zh + '（' + Math.round(r.seconds) + ' 秒，' + t.notes.at(-1)[1] + '）';
  }
  assert(named, '一处景点都没带到');
  console.log('跟车到景点：' + named);
}
// 不理它：开过去，不罚、不说第二遍、不发事件。
for (const [kind, set, how] of [['dash', {}, (e, t) => (e.actors[0].meters - here(t) > 60 ? 20 : Math.max(0, e.actors[0].speed - 1))], ['help', {}, () => 24], ['herd', { season: 'autumn' }, null], ['follow', {}, null], ['light', { cloud: 0.85, weather: 'cloudy', sun: 0.35 }, () => 0]]) {
  clear(set);
  const t = rig();
  await raise(t, kind);
  const e = t.g.scene, xp = t.p.xp, money = t.p.money;
  last = null;
  if (kind === 'dash') { for (let i = 0; i < 30 * 200 && t.g.scene === e; i++) t.go(e.s.phase === 'hail' ? 4 : 20); }
  else if (how) for (let i = 0; i < 30 * 500 && t.g.scene === e; i++) t.go(how(e, t));
  else { for (let i = 0; i < 30 * 60 && e.s.phase !== 'hail' && !e.s.seen; i++) t.go(20); for (let i = 0; i < 30 * 700 && t.g.scene === e; i++) { if (i === 30) { t.way = wayAhead(roads, roads.nearest(t.car.x, t.car.y, 30), -Math.sign(Math.sin(t.car.heading) * t.car.hit.s.dx + Math.cos(t.car.heading) * t.car.hit.s.dy), 40000); t.m = 0; } t.go(20); } }
  assert(!t.g.scene, kind + ' 不理它会自己收');
  assert(!last && t.p.money === money && t.p.xp === xp, kind + ' 不理它不罚不发事件');
  assert(t.notes.length <= 1, kind + ' 只提一次 ' + JSON.stringify(t.notes));
  assert(t.nav === null);
}
console.log('不理它：五种都自己收场，不罚，提示不超过一次');
// 答应了又走掉。
for (const [kind, set] of [['dash'], ['help'], ['herd', { season: 'autumn' }], ['follow']]) {
  clear(set);
  const t = rig();
  await raise(t, kind);
  const e = t.g.scene;
  for (let i = 0; i < 30 * 200 && !e.s.engaged; i++) t.go(good[kind](e, t));
  assert(e.s.engaged, kind);
  last = null;
  const hit = roads.nearest(t.car.x, t.car.y, 30);
  t.way = wayAhead(roads, hit, -Math.sign(Math.sin(t.car.heading) * hit.s.dx + Math.cos(t.car.heading) * hit.s.dy), 40000);
  t.m = 0;
  for (let i = 0; i < 30 * 500 && t.g.scene === e; i++) t.go(24);
  assert(last && !last.success, kind + ' 走掉算没做成');
  assert(!t.g.scene && !t.nav, kind + ' 收干净');
  console.log(kinds[kind].name + '：半路掉头，' + t.notes.at(-1).slice(0, 2).join('｜'));
}
{ // 羊：冲过去会散；撞上就不算。
  clear({ season: 'autumn' });
  const t = rig();
  await raise(t, 'herd');
  const e = t.g.scene;
  for (let i = 0; i < 30 * 200 && !e.s.engaged; i++) t.go(good.herd(e, t));
  t.lane = e.sheep[0].o;
  last = null;
  for (let i = 0; i < 30 * 60 && !last; i++) { t.lane += (Math.min(...[0]) + (e.sheep.find((a) => !a.home)?.o ?? 0) - t.lane) * 0.2; t.go(14); }
  assert(last && !last.success, '横冲直撞赶不成');
  console.log('羊：横冲直撞，' + t.notes.at(-1).slice(0, 2).join('｜'));
}
{ // 蛋糕：猛踩猛刹会坏。
  clear();
  let t;
  do { t = rig(); await raise(t, 'help'); } while (t.g.scene.cargo === 'word');
  const e = t.g.scene;
  last = null;
  for (let i = 0; i < 30 * 400 && !last; i++) e.s.phase === 'wait' ? t.go(good.help(e, t)) : t.go(e.actors[1].meters - here(t) < 60 ? good.help(e, t) : t.time % 5 < 2.5 ? 26 : 4, 1 / 30, 8, 9.5);
  assert(last?.success && last.data.whole < 0.6, '乱开应该坏 ' + last?.data.whole);
  console.log('蛋糕鸡蛋汤：乱开剩 ' + Math.round(last.data.whole * 100) + '%，' + t.notes.at(-1).slice(0, 2).join('｜'));
}
{ // 停着时车身微颤不能伤东西。
  clear();
  let t;
  do { t = rig(); await raise(t, 'help'); } while (t.g.scene.cargo === 'word');
  const e = t.g.scene;
  for (let i = 0; i < 30 * 200 && e.s.phase === 'wait'; i++) t.go(good.help(e, t));
  for (let i = 0; i < 60; i++) t.go(0);
  const was = e.s.whole;
  for (let i = 0; i < 600; i++) {
    t.go(0);
    t.car.vx += i % 2 ? 0.12 : -0.12;
  }
  assert(e.s.phase === 'go' && e.s.whole === was, '停着也掉 ' + was + ' → ' + e.s.whole);
}
{ // 不和主线抢：有提示在排队就不来，说完再让开一会儿。
  clear();
  const t = rig();
  t.put(...project(65.6006, -17.19874));
  await w.focus(t.car.x, t.car.y);
  t.g.clear();
  t.p.roam.wait = 0;
  t.car.speed = 20;
  t.car.hit = roads.nearest(t.car.x, t.car.y, 30);
  for (let i = 0; i < 30 * 200; i++) t.g.step(1 / 30, false, true);
  assert(!t.g.scene, '主线有话时不该来');
  let wait = 0;
  while (!t.g.scene && wait < 60) t.g.step(1 / 30, false, false), (wait += 1 / 30);
  assert(t.g.scene && wait > 24.9, '说完就来了 ' + wait);
  console.log('主线有提示在排队：两百秒不来，说完隔 ' + wait.toFixed(0) + ' 秒才来');
}
// ===== 半路出事 =====
for (const [name, act] of [['传送', (t) => t.put(...project(65.6, -18.1))], ['换车', (t) => { t.car = Object.assign({}, t.car, { id: 'D' }); }], ['开赛', (t) => (t.race = true)], ['公路之旅或放镜头', (t) => (t.staged = true)], ['换存档', (t) => { t.p = newProgress(); t.p.intro = 5; }]]) {
  for (const kind of ['dash', 'help', 'follow', 'front']) {
    clear();
    const t = rig();
    await raise(t, kind);
    const e = t.g.scene;
    for (let i = 0; i < 30 * 120 && !e.s.engaged; i++) t.go(good[kind](e, t));
    last = null;
    act(t);
    if (name === '传送') t.nav = null;
    t.g.step(1 / 30, t.race, false);
    t.g.draw();
    assert(!t.g.scene && !t.nav && t.chip === null && !last, name + ' ' + kind);
  }
}
console.log('传送、换车、开赛、公路之旅、换存档：当场收干净，借的导航还回去，不发奖');
{ // 倒带：退回去接着玩，还能做成；同一件事不领两次。
  clear();
  const t = rig('B');
  await raise(t, 'dash');
  const e = t.g.scene;
  for (let i = 0; i < 30 * 200 && !(e.s.phase === 'go' && e.s.t > 12); i++) t.go(45);
  const now = e.actors[0].meters, m = t.m;
  t.g.scrub(4);
  assert(e.actors[0].meters < now - 40, '对手跟着倒');
  t.g.scrub(8, true);
  assert(e.s.t < 5 && e.s.phase === 'go');
  t.m = m - (now - e.actors[0].meters);
  t.sync();
  const r = play(t, good.dash);
  assert(r.out?.success);
  const paid = t.p.money;
  t.g.scrub(20, true);
  for (let i = 0; i < 600; i++) t.go(20);
  assert.equal(t.p.money, paid, '结算后倒带不重发');
  console.log('倒带：对手和进度一起倒回去，结算后不重发');
}
{ // 路上有别的车：对手自己绕、自己让，不从别的车身上穿过去；后面的车不撞进羊群。
  clear();
  const { bodyOverlap } = await import('../src/game/race.js');
  let steps = 0, through = 0;
  for (let round = 0; round < 6; round++) {
    const t = rig('B');
    await raise(t, 'dash');
    const e = t.g.scene, way = e.way, put = (v) => { const q = coursePoint(way, Math.max(0, Math.min(way.length, v.m))), p = way.parts[q.index], off = v.way * Math.max(0.8, q.half * 0.5); Object.assign(v, { s: p.s, dir: v.way * p.dir, t: p.a + (p.dir * (v.m - p.start)) / p.s.len, x: q.x + q.uy * off, y: q.y - q.ux * off, ux: q.ux * v.way, uy: q.uy * v.way }); };
    t.traffic = [900, 1500, 2100, 2700].map((m, i) => ({ m: m + round * 60, way: 1, speed: 19, cruise: 19 + i, target: 19, length: 4.4, width: 1.8 })).concat([1800, 2400, 3300, 4200].map((m) => ({ m: m + round * 90, way: -1, speed: 21, cruise: 21, target: 21, length: 4.4, width: 1.8 })));
    t.traffic.forEach(put);
    for (let i = 0; i < 30 * 160 && t.g.scene === e && !e.s.result; i++) {
      for (const v of t.traffic) { v.target = v.cruise; v.speed += (v.target - v.speed) * 0.1; v.m += v.speed * v.way / 30; put(v); }
      t.go(40);
      const a = e.actors[0], box = (o, w, l) => ({ x: o.x, y: o.y, ux: o.ux, uy: o.uy, bounds: { width: w, length: l } });
      steps++;
      for (const v of t.traffic) through += !!bodyOverlap(box(a, 0.8, 1.9), box(v, 0.8, 2));
    }
  }
  console.log('车流：六段路、八台车，对手和别的车重叠 ' + ((through / steps) * 100).toFixed(2) + '% 的时间');
  assert(through / steps < 0.0005, '穿车太多');
}
{ // 旧存档没有这一栏。
  const p = newProgress(); delete p.roam;
  assert.equal(roamLog(p), null); openRoam(p); assert.equal(roamLog(p), null);
  assert(JSON.parse(JSON.stringify(p)).roam.wait === EVERY.first);
}

// ===== 二十小时 =====
const total = { n: 0, gaps: [], met: {}, done: {}, rare: 0, first: 0, money: 0 };
let drove = 0;
const t = rig('C');
t.put(...project(63.95, -21.0));
let day = 0, was = null, wasEnd = 0, prev = null, focusAt = -1e9, pause = 0, quiet = 0, mind = true;
const seasons = ['summer', 'autumn', 'winter', 'spring'], weathers = ['clear', 'cloudy', 'clear', 'rain', 'wind', 'fog'];
const dt = 1 / 15;
for (let i = 0; drove < hours * 3600; i++) {
  drove += dt;
  if (i % (15 * 150) === 0) {
    // 两分半换一次天气，四十分钟换一季。
    const season = seasons[Math.floor(drove / 2400) % 4], weather = weathers[Math.floor(rnd() * 6)], night = season === 'winter' && rnd() < 0.5;
    if (!t.g.scene) clear({ season, weather, day: night ? 0 : 1, curtain: night && ['clear', 'wind'].includes(weather) ? 0.9 : 0, cloud: ['clear', 'wind'].includes(weather) ? 0.2 : 0.8, sun: night ? -0.3 : 0.35, zone: rnd() < 0.4 ? 'Suðurland' : 'Norðurland eystra' });
  }
  if (Math.abs(t.m - focusAt) > 900) { focusAt = t.m; await w.focus(t.car.x, t.car.y); }
  if (t.way.length - t.m < 1500) { const [lat, lon] = starts[Math.floor(rnd() * starts.length)]; t.put(...project(lat, lon), rnd() < 0.5 ? 1 : -1); focusAt = -1e9; was = null; }
  // 每二十五分钟跑一场三分钟的比赛。
  t.race = drove % 1500 > 1320;
  if (t.race) quiet = drove;
  const e = t.g.scene;
  if (e && e !== was) {
    assert(!t.race && !t.staged, '比赛时不来');
    assert(drove - quiet >= EVERY.rest - 1, '比完歇一会儿再来 ' + (drove - quiet));
    assert(e.kind !== prev, '同一种不连着来');
    assert(fitting({ ...sky, day: env.u.daylight.value, sun: env.u.sun.value.y, cloud: env.u.cloud.value, curtain: env.u.curtain.value }).some(([k]) => k === e.kind), '条件不满足 ' + e.kind);
    for (const a of e.actors) assert(Math.hypot(a.x - t.car.x, a.y - t.car.y) > 400, '不在眼前冒出来');
    if (!total.n) total.first = drove; else total.gaps.push(drove - wasEnd);
    wasEnd = drove;
    total.n++;
    total.met[e.kind] = (total.met[e.kind] || 0) + 1;
    total.rare += e.rare;
    prev = e.kind;
    mind = rnd() < 0.7;
  }
  was = e;
  last = null;
  const plain = 21;
  t.go(e && mind && !e.s.result && e.s.phase !== 'ignored' && !t.race ? Math.min(kindTop(e), good[e.kind](e, t)) : plain, dt);
  if (last) { total.done[last.kind] = (total.done[last.kind] || 0) + last.success; total.money += last.data.money; assert(!t.race); }
}
function kindTop(e) { return e.kind === 'dash' && e.s.phase === 'go' ? 45 : 26; }
total.gaps.sort((a, b) => a - b);
const mean = total.gaps.reduce((a, b) => a + b, 0) / total.gaps.length;
console.log(hours + ' 小时：' + total.n + ' 次，第一次在 ' + (total.first / 60).toFixed(1) + ' 分钟，平均隔 ' + (mean / 60).toFixed(1) + ' 分钟（最短 ' + (total.gaps[0] / 60).toFixed(1) + '，最长 ' + (total.gaps.at(-1) / 60).toFixed(1) + '），罕见 ' + total.rare + ' 次，共 ' + total.money + ' 克朗');
assert(!total.met.radio, '自由驾驶不发进区路的电台邀请');
for (const [k, v] of Object.entries(kinds)) if (k !== 'radio') console.log('  ' + v.name + '：来 ' + (total.met[k] || 0) + ' 次，做成 ' + (total.done[k] || 0));
if (hours >= 10) {
  assert(total.first < 30 * 60, '三十分钟内第一次');
  assert(mean > 8 * 60 && mean < 13 * 60, '平均八到十二分钟上下');
  assert(Object.keys(total.met).length === 6, '六种都来过');
}
for (const [k, v] of Object.entries(times)) assert(Math.max(...v) < 330, k + ' 太长');
console.log('路遇检查全部通过');
process.exit(0);
