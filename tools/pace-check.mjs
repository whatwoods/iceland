// 进区路的节奏：七条路各开几遍，看最长多久没事、来几件、计时和到达有没有被打断。
// node tools/pace-check.mjs [每条开几遍，默认 12]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { world, project, coursePoint } from './drive/island.mjs';
import { arrivals, tripRoute } from '../src/game/trips.js';
import { arrived, place } from '../src/game/arrive.js';
const { roam, openRoam, EVERY, TOUR } = await import('../src/game/roam.js');
const { newProgress } = await import('../src/game/progress.js');
const { notices } = await import('../src/game/notices.js');
const { on } = await import('../src/game/bus.js');
const { follow } = await import('../src/world/navigation.js');
const { default: content } = await import('../src/generated/events.js');
const rounds = +process.argv[2] || 12;
const w = await world(), { roads, ground } = w;
let seed = 5;
const rnd = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
const val = (value) => ({ value });
const sky = { season: 'summer', weather: 'clear', zone: '' };
const env = { u: { daylight: val(1), sun: val({ x: 0.4, y: 0.6, z: 0.69 }), cloud: val(0.2), curtain: val(0), rain: val(0), mist: val(0.00004), wind: val(0.3), sand: val(0), flakes: val(0) }, read: () => ({ hour: 13, season: sky.season, weather: sky.weather, region: sky.zone }), setTime() {}, hour: () => 13, season: () => sky.season };
const sites = JSON.parse(fs.readFileSync(new URL('../docs/data/landmarks.json', import.meta.url))).map((s) => place(roads, { ...s, start: project(s.lat, s.lon), view: project(s.camera.lat, s.camera.lon) }));
const zones = { south: 'Suðurland', southeast: 'Suðausturland', highlands: 'Hálendið' };
let ended = null;
on('roam', (d) => (ended = d));

/** 开一遍。v 米每秒；join 答不答应路上的事。返回最长的空档、来了几件、每分钟提示。 */
async function run(t, v, join) {
  const route = tripRoute(roads, t), end = coursePoint(route, route.length), said = [];
  let clock = 0, nav = route, touring = true, m = 0, speed = 0, broken = '';
  const p = newProgress();
  p.intro = 5; p.career.seen = []; p.camps = ['capital'];
  p.finishes['road-01'] = { medal: 3, place: 1 };
  openRoam(p).wait = 300;
  const q = notices((a) => said.push([clock, a]), () => {});
  const c = { id: 'C', spec: { grade: 'C' }, x: 0, y: 0, vx: 0, vy: 0, heading: 0, speed: 0, impact: 0, hit: null };
  const g = roam({ roads, ground, env, rnd, sites, camps: content.camps, car: () => c, settings: () => ({ difficulty: 'normal' }), progress: () => p, traffic: () => [], route: () => nav, setNav: (n) => { broken ||= '导航被换了'; nav = n; }, chime() {}, rock: () => false, staged: () => false, tour: () => touring, save() {}, say: q.say && ((...a) => q.say(...a)), chip() {} });
  const weather = ['clear', 'cloudy', 'clear', 'rain', 'wind'][Math.floor(rnd() * 5)], season = ['summer', 'summer', 'autumn'][Math.floor(rnd() * 3)];
  Object.assign(sky, { season, weather, zone: zones[t.region] || 'Norðurland eystra' });
  env.u.cloud.value = ['cloudy', 'rain'].includes(weather) ? 0.85 : 0.2;
  const dt = 1 / 15, busy = [], done = new Set();
  let shownFor = null, seen = null, met = 0, fx = 1e9, fy = 0, from = 0, was = null;
  while (Math.hypot(c.x - end.x, c.y - end.y) > 15 && clock < 3000) {
    const e = g.scene;
    // 答应的话照每种的规矩开，不答应就照直开过去。
    let want = v;
    if (e && join && !e.s.result && e.s.phase !== 'ignored') {
      const here = e.way.progress, stop = (at) => (at - here < 1 ? 0 : Math.min(v, Math.sqrt(4.8 * (at - here))));
      if (e.kind === 'dash') want = e.s.phase === 'go' ? 36 : v;
      if (e.kind === 'help') want = stop((e.s.phase === 'wait' ? e.actors[0] : e.actors[1]).meters - 9);
      if (e.kind === 'light') want = stop(e.spot.m);
      if (e.kind === 'radio') want = Math.min(v, 13);
      if (e.kind === 'front') want = Math.min(v, 18);
      if (e.kind === 'herd') { const gap = Math.min(...e.sheep.filter((a) => !a.home).map((a) => a.m)) - here; want = gap > 60 ? v : gap > 12 ? 4.5 : gap > 8 ? 2.4 : 0; }
      if (e.kind === 'follow') { const a = e.actors.filter((b) => !b.parked).sort((a, b) => a.meters - b.meters)[0] || e.actors[0]; want = e.s.stopped ? stop(e.actors[0].meters - 10) : Math.max(0, Math.min(28, a.speed + (a.meters - 30 - here) * 0.3)); }
    }
    // 完事的车还在前头、又在同一条车道：跟着，不穿过去（游戏里的代驾就是这样）。
    if (e && (e.s.result || e.s.phase === 'ignored')) for (const a of e.actors) {
      const ahead = a.meters - e.way.progress;
      if (!a.parked && ahead > 0 && ahead < 12 + speed * 1.2 && Math.abs(a.lane - 1.4) < 1.8) want = Math.min(want, a.speed);
    }
    speed += Math.max(-6 * dt, Math.min(3.5 * dt, want - speed));
    m = Math.min(route.length, m + speed * dt);
    const at = coursePoint(route, m);
    Object.assign(c, { x: at.x + at.uy * 1.4, y: at.y - at.ux * 1.4, heading: Math.atan2(at.ux, at.uy), vx: at.ux * speed, vy: at.uy * speed, speed, impact: 0 });
    c.hit = { s: route.parts[at.index].s, d: 0, t: 0.5 };
    if (Math.hypot(c.x - fx, c.y - fy) > 700) { fx = c.x; fy = c.y; await w.focus(fx, fy); }
    follow(route, c.x, c.y);
    if (nav !== route) broken ||= '导航没了';
    clock += dt;
    g.step(dt, false, q.busy);
    q.step(dt, false, false, g.onstage);
    const s = g.scene;
    if (s && s !== was) { met++; was = s; seen = null; }
    const over = !s || s.s.phase === 'ignored' || !!s.s.result;
    if (!over && !seen && (s.s.seen || s.s.phase === 'hail' || s.s.engaged)) seen = clock;
    if (seen && over) { busy.push([seen, clock, s?.kind || '']); seen = null; }
    if (process.env.TRACE && s && s !== shownFor) { shownFor = s; console.log('  ' + t.name + ' ' + Math.round(clock) + ' 秒摆出 ' + s.kind + '，还剩 ' + Math.round(route.length - m) + ' 米'); }
    for (const o of [...content.challenges, ...content.surveys, ...sites]) {
      if (done.has(o.id) || Math.abs(o.start[0] - c.x) > 15000) continue;
      const hit = o.stars ? Math.hypot(o.start[0] - c.x, o.start[1] - c.y) < 15 : o.rings ? o.kind === 'sight' && arrived(o, c.x, c.y) : Math.hypot(o.start[0] - c.x, o.start[1] - c.y) < 26 && !o.kind;
      if (hit) { done.add(o.id); busy.push([clock, clock + (o.stars ? 5 : 2), o.id]); }
    }
  }
  if (seen) busy.push([seen, clock]);
  busy.sort((a, b) => a[0] - b[0]);
  let gap = 0, where = 0;
  for (const [a, b] of [...busy, [clock, clock]]) { if (a - from > gap) [gap, where] = [a - from, from]; from = Math.max(from, b); }
  assert(clock < 3000 && !broken, t.name + ' ' + (broken || '开不到'));
  touring = false;
  const crowd = Math.max(0, ...said.map(([a]) => said.filter(([b]) => b >= a && b < a + 60).length));
  return { clock, gap, where, met, crowd, money: p.money, things: busy.length };
}
const bad = [];
let all = 0, over = 0, cash = 0, joined = 0;
for (const t of arrivals) {
  const rows = [];
  for (let i = 0; i < rounds; i++) {
    const join = i % 2 === 0, r = await run(t, [18, 25, 21][i % 3], join);
    rows.push(r); all++;
    if (join) cash += r.money, joined++;
    if (r.gap > 180) over++, bad.push(t.name + ' ' + Math.round(r.gap) + ' 秒，从第 ' + Math.round(r.where) + ' 秒');
    assert(r.crowd <= 2, '一分钟 ' + r.crowd + ' 条提示');
  }
  const f = (k) => rows.map((r) => Math.round(r[k])).join('/');
  console.log(t.name + '：用时 ' + rows.map((r) => (r.clock / 60).toFixed(1)).join('/') + ' 分，路遇 ' + f('met') + ' 件，最长空档 ' + f('gap') + ' 秒，挣 ' + f('money'));
}
console.log('一共 ' + all + ' 趟，空档超过三分钟的 ' + over + ' 趟' + (bad.length ? '：' + bad.join('；') : ''));
console.log('答应的话，一条进区路平均多挣 ' + Math.round(cash / joined) + ' 克朗');
assert.equal(over, 0, '进区路上不应出现超过三分钟的空档');
// 多出一次路遇会改变之后的随机序列。再用旧版这五趟出发时的种子，单独重走原来超时的路。
if (rounds >= 12) {
  const gaps = [];
  for (const [id, start, speed, accept] of [
    ['south', 2124972572, 18, true], ['south', 2631840637, 18, false],
    ['north', 3329419296, 18, false], ['north', 2451689526, 18, false], ['north', 1592309416, 21, false],
  ]) {
    seed = start;
    const t = arrivals.find((a) => a.region === id), r = await run(t, speed, accept);
    assert(r.gap <= 180 && r.crowd <= 2, t.name + ' ' + start + ' 空档 ' + r.gap + ' 秒，每分钟 ' + r.crowd + ' 条提示');
    gaps.push(Math.round(r.gap));
  }
  console.log('复跑以前超时的五趟，最长空档 ' + gaps.join('/') + ' 秒');
}
console.log('进区路检查全部通过');
process.exit(0);
