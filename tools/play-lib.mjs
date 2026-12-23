// 试玩员共用：真物理比赛，记每 5 秒和前后车的时间差、卡住、放回、对手快慢。只测不改。
import { world, motion, events, Race, buildCourse, coursePoint, STEP } from './drive/island.mjs';
const at = (p) => import(new URL('../src/' + p, import.meta.url));
const { gradeOf, rivalStrength } = await at('drive/parts.js');
const { SPECS } = await at('drive/specs.js');
const { advice, nextBend } = await at('world/advice.js');
const { Combo } = await at('game/activities.js');
const { newProgress } = await at('game/progress.js');
const { nearBuildings, buildingHit } = await at('world/objects.js');
const { rockGround, solidRocks } = await at('world/rocks.js');
const { seat } = await at('game/locals.js');
export { events, coursePoint, STEP, SPECS, solidRocks };
const wrap = (v) => Math.atan2(Math.sin(v), Math.cos(v)), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wild = ['cross', 'rally', 'expedition'];
/** 每级拿玩家多半会开的车，和 drive/race.mjs 一致。 */
export const pick = (e) => ({ D: 'D', C: wild.includes(e.type) ? 'C' : 'open', B: e.type === 'rally' ? 'awd' : wild.includes(e.type) ? 'B' : 'coupe', A: wild.includes(e.type) ? 'buggy' : 'gt', S: wild.includes(e.type) ? 'classic' : 'super' })[e.class];
let w;
export async function island() {
  w ||= await world();
  // 赛道两侧十米自动不放石头；景点避让区（浏览器里才算）这里没有，石头只会多不会少。
  rockGround(w.ground, () => false);
  return w;
}
/**
 * 跑一场。skill：.6 新玩家，.8 普通，1 贴极限。level：easy normal hard。
 * lane：越野赛是否绕障；watch(t, m, race) 每步回调。
 */
export async function drive(e, { skill = .8, level = 'normal', car = '', setup = {}, dodge = true, watch = null, limit = 2.2, met = null, solo = false, lane = null } = {}) {
  const { ground } = await island(), id = car || pick(e), course = buildCourse(ground.roads, e);
  const race = new Race(e, course, gradeOf(id, setup), level, null, id);
  if (!e.special) race.strength = rivalStrength(id, setup);
  if (e.rule === 'catch') race.stage();
  if (met !== null) seat(race, { career: { duels: { [e.region]: { w: met, l: 0 } } } });
  // 定牌线时一个人跑，不受车流影响。
  if (solo) race.ai = [], race.grid = [race.auto];
  const pose = race.auto.pose, start = { x: pose.x, y: pose.y };
  await w.focus(start.x, start.y);
  const m = motion(ground, id);
  m.build(setup);
  const reset = m.reset.bind(m), log = { put: [], stuck: [], rows: [], hits: 0, back: 0 };
  let care = 1, spun = 0, why = '';
  m.reset = (...a) => {
    if (race.phase === 'running') {
      const s = course.progress;
      log.put.push([Math.round(s), why || (m.water > m.spec.wade ? '水里熄火' : m.stall ? '水里熄火' : '出线')]);
      spun = Math.max(spun, s); care = Math.max(.6, care * .9);
    }
    reset(...a);
  };
  reset(start.x, start.y, Math.atan2(pose.ux, pose.uy));
  // 车速表：曲率定过弯，倒推刹车。
  const D = 5, n = Math.ceil(course.length / D) + 1, v = new Float64Array(n), q = {}, a = {}, b = {}, spec = m.core.spec, mu = spec.tire.mu * 1.2;
  const loose = (s) => e.points ? .5 * (spec.adapt?.[3] || 1) : s.edge.attr[2] ? .66 * (spec.adapt?.[1] || 1) : 1;
  const top = e.points ? 27 * skill + 3 : SPECS[id][1] / 3.6 * Math.min(1, skill + .1);
  for (let i = 0; i < n; i++) {
    coursePoint(course, i * D, q); coursePoint(course, i * D - 9, a); coursePoint(course, i * D + 9, b);
    const turn = Math.abs(wrap(Math.atan2(b.ux, b.uy) - Math.atan2(a.ux, a.uy)));
    v[i] = Math.min(top, Math.sqrt(mu * loose(course.parts[q.index].s) * 7.85 * skill * 18 / Math.max(.02, turn)), q.half < 2 ? 32 * skill : 99);
  }
  for (let i = n - 2; i >= 0; i--) {
    coursePoint(course, i * D, q);
    v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * D * mu * loose(course.parts[q.index].s) * 6.1 * skill));
  }
  // 游戏里对手避障用的同一个判断（journey.js 的 terrain）。
  const cache = new Map();
  const field = (x, y, u) => {
    const key = Math.floor(x / 6) + ',' + Math.floor(y / 6);
    if (cache.has(key)) return cache.get(key);
    const hit = ground.roads.nearest(x, y, 8), road = hit && hit.d < hit.s.half;
    const ok = road || (!solidRocks(x, y, .9).length && ground.geo.waterDepth(x, y) < m.spec.wade && Math.abs(ground.height(x + u.ux * 6, y + u.uy * 6) - ground.height(x, y)) < 4.7 && !buildingHit(x, y, nearBuildings(x, y)));
    if (cache.size > 1800) cache.clear();
    cache.set(key, !!ok);
    return !!ok;
  };
  const combo = new Combo(), p = newProgress();
  combo.top = SPECS[id][1] / 3.6;
  const cars = race.ai, hist = cars.map(() => [[0, 0]]), mine = [[0, 0]];
  const when = (h, s) => { // 什么时候到过里程 s
    let lo = 0, hi = h.length - 1;
    if (h[hi][1] < s || s <= h[0][1]) return null;
    while (hi - lo > 1) { const k = (lo + hi) >> 1; h[k][1] < s ? (lo = k) : (hi = k); }
    const f = (s - h[lo][1]) / Math.max(1e-6, h[hi][1] - h[lo][1]);
    return h[lo][0] + f * (h[hi][0] - h[lo][0]);
  };
  const gaps = () => {
    const s = course.progress, t = race.elapsed;
    let up = null, down = null;
    cars.forEach((d, i) => {
      if (d.out) return;
      if (d.meters > s) { const k = when(hist[i], s); if (k !== null && (up === null || t - k < up)) up = t - k; }
      else { const k = when(mine, d.meters); if (k !== null && (down === null || t - k < down)) down = t - k; }
    });
    return [up, down];
  };
  let t = 0, still = 0, sx = start.x, sy = start.y, tick = 0, note = 0, close = false, tail = 0, lastHit = 0, ahead = null, side = 0, top0 = 0, lost = 0, back = 0, backAt = -99, tries = 0, pass = null;
  const f1 = (x) => x === null ? null : +x.toFixed(1);
  race.count = 0;
  while (race.phase !== 'result' && t < e.medals[0] * limit) {
    if (Math.hypot(m.x - sx, m.y - sy) > 200) { await w.focus(m.x, m.y); sx = m.x; sy = m.y; }
    const s = course.progress, fast = Math.abs(m.speed), look = clamp(4 + fast * .45, 6, 26);
    coursePoint(course, s + look, q);
    // 超车：前面近处有慢车就换到另一边。
    let want = 0, brake = 99, block = null;
    const here = coursePoint(course, s, a), off = (m.x - here.x) * here.uy - (m.y - here.y) * here.ux, room = Math.max(0, here.half - 1);
    for (const d of cars) {
      const gap = d.meters - s;
      if (d.finish || gap < -5 || gap > 30 || d.speed > fast + 4) continue;
      if (!block || gap < block.meters - s) block = d;
    }
    if (block) {
      // 往空的一边去，选定了就不来回换；并排过得去就不松油。
      if (pass?.d !== block) pass = { d: block, to: block.lane > 0 ? -1 : 1 };
      if (Math.abs(block.lane) > .8 && Math.sign(block.lane) === pass.to) pass.to = -pass.to;
      want = pass.to * Math.min(2.6, room);
      const gap = block.meters - s;
      if (gap > 3 && gap < 9 && Math.abs(block.lane - off) < 1.9) brake = Math.min(brake, block.speed + 1.5);
    }
    if (e.special === 'lava' && race.closures[race.barrier] - s < 80) want = Math.max(0, here.half - 1.05) * .9;
    if (lane !== null) want = lane;
    side += clamp(want - side, -STEP * 3, STEP * 3);
    let k = side;
    if (dodge && e.points) {
      // 野外：往前看，正前方过不去就挑最近的空当。
      const free = (o) => { for (const g of [look, look + 9, look + 18]) { coursePoint(course, s + g, b); if (!field(b.x + b.uy * o, b.y - b.ux * o, b)) return false; } return true; };
      if (!free(k)) { const c = [0, -3, 3, -6, 6, -9, 9, -13, 13, -18, 18, -24, 24, -32, 32].find(free); if (c !== undefined) k = c; }
      lost = lost + clamp(k - lost, -STEP * 9, STEP * 9); k = lost;
    }
    const tx = q.x + q.uy * k, ty = q.y - q.ux * k, err = wrap(Math.atan2(tx - m.x, ty - m.y) - m.heading);
    coursePoint(course, s + 45, b);
    const drop = Math.max(0, (m.h - ground.contact(b.x, b.y).h) / 45 - .06);
    const aim = Math.min(brake, v[Math.min(n - 1, Math.floor((s + fast * .12) / D))] * (1 - Math.min(.3, drop * 1.8)) * (s < spun + 150 ? care : 1), Math.abs(err) > 1 ? 5 : 99);
    if (s > spun + 150) care = 1;
    still = still > 8 ? still : fast < .7 && t > 2 && back <= 0 ? still + STEP : 0;
    if (still > 6) { log.stuck.push(Math.round(s)); globalThis.onStuck?.(t, m, race); why = '卡住'; race.rescue(m); why = ''; still = 0; tries = 0; backAt = -99; }
    // 顶住了就倒两秒车再走，和人一样。
    if (still > 1.5 && back <= 0) { back = 2.2; log.back++; still = 0; if (s < backAt + 25) tries++; else tries = 0; backAt = s; if (tries > 3) still = 9; }
    if (back > 0) { back -= STEP; m.step(STEP, { steer: err > 0 ? -1 : 1, gas: 0, brake: 1, hand: 0 }); }
    else m.step(STEP, { pilot: true, steer: clamp(Math.atan(5.4 * Math.sin(err) / look) / .53, -1, 1), gas: clamp((aim - m.speed) / 1.5, 0, 1), brake: clamp((m.speed - aim) / 3, 0, 1) });
    if (tick % 6 === 0) ahead = m.speed > 11 ? nextBend(course, s, 75) : null;
    combo.step(STEP, m, p, null, cars.filter((d) => d.pose).map((d) => ({ x: d.pose.x, y: d.pose.y, ux: d.pose.ux, uy: d.pose.uy })), true, ahead);
    if (m.impact > .5 && t - lastHit > 1.5) { log.hits++; lastHit = t; }
    // 比赛每 1/30 秒走一步，和游戏一样。
    if (++tick % 2 === 0) {
      race.step(STEP * 2, m, { field, combo: combo.multiplier });
      if (tick % 12 === 0) {
        cars.forEach((d, i) => d.finish || hist[i].push([race.elapsed, d.meters]));
        if (course.progress > mine.at(-1)[1]) mine.push([race.elapsed, course.progress]);
        if (course.progress > course.length * .75 && race.phase === 'running') {
          const g = gaps(); tail++;
          if (Math.min(g[0] ?? 99, g[1] ?? 99) <= 3) close = true, log.near = (log.near || 0) + 1;
        }
      }
      if (race.elapsed >= note) { note += 5; const g = gaps(); log.rows.push([Math.round(race.elapsed), Math.round(course.progress), race.rank, f1(g[0]), f1(g[1]), Math.round(m.speed * 3.6), ...(race.chase ? [Math.round(race.rival - course.progress)] : [])]); }
    }
    t += STEP; top0 = Math.max(top0, m.speed);
    watch?.(t, m, race);
  }
  const T = race.elapsed, done = race.phase === 'result', g = gaps();
  // 终点差：赢了看第二名还差几秒，输了看第一名早几秒。
  const early = cars.filter((d) => d.finish && d.finish < T && !d.out).map((d) => T - d.finish);
  const behind = cars.filter((d) => !d.out && !(d.finish && d.finish < T)).map((d) => (race.course.length - d.meters) / Math.max(5, d.meters / T) + (d.finish ? d.finish - T : 0));
  // 每台对手跑完要多久，没到的按已走的路程推。
  const own = cars.map((d) => d.finish || T * race.course.length / Math.max(1, d.meters));
  return { id: e.id, car: id, skill, level, done, medal: !done ? -1 : race.dropout ? -2 : race.medal, ok: race.success, rank: race.rank, of: race.fieldSize, time: +T.toFixed(1), medals: e.medals, cars: own, km: +(course.length / 1000).toFixed(1), at: Math.round(course.progress),
    first: early.length ? f1(-Math.max(...early)) : behind.length ? f1(Math.min(...behind)) : null, next: early.length ? f1(-Math.min(...early)) : null,
    close, near: tail ? +((log.near || 0) / tail).toFixed(2) : 0, put: log.put, stuck: log.stuck, hits: log.hits, back: log.back, top: Math.round(top0 * 3.6), rows: log.rows, score: +(race.score / course.length).toFixed(2), rec: m.recoveries, right: m.righted, race };
}
export const badge = { '-2': '出局', '-1': '未完', 0: '无', 1: '铜', 2: '银', 3: '金' };
