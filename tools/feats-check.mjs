// 成就检查：每一枚都照玩法真拿一遍，再查老存档、合并、隐藏、缺数据、开销和总奖金。
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';


import content from '../src/generated/events.js';
import locations from '../docs/data/landmarks.json' with { type: 'json' };
import { cars } from '../src/drivetrain.js';
import { entryGrade } from '../src/drive/parts.js';
import { project } from '../src/world/projection.js';
import { place, arrived } from '../src/game/arrive.js';
import { trails } from '../src/world/wild-trails.js';
import { tell } from '../src/game/bus.js';
import { chart, regions } from '../src/game/career.js';
import { liveries, liveryOf } from '../src/game/liveries.js';
import { newProgress } from '../src/game/progress.js';
import { points } from '../src/game/ring.js';
import { trips } from '../src/game/trips.js';
import { notices } from '../src/game/notices.js';
import { thisWeek } from '../src/game/week.js';
import * as F from '../src/game/feats.js';

let n = 0;
const ok = (v, why) => { n++; assert(v, why); };
const same = (a, b, why) => { n++; assert.deepEqual(a, b, why); };
chart(content.events, content.challenges, locations.map((s) => ({ ...s, start: project(s.lat, s.lon) })));
const D = Object.fromEntries(F.feats.map((f) => [f.id, f]));

// ===== 假的路和车 =====
const sky = { season: 'summer', hour: 12, weather: 'clear', sun: 0.5, curtain: 0, rain: 0, sand: 0, wind: 0.2, flakes: 0, view: 'chase', forest: false };
const road = (ref, unpaved = 0, highland = false) => ({ s: { edge: { highland, attr: [ref, '', unpaved, 2, 0, 0, 'primary'] } } });
const car = { id: 'D', x: 0, y: 0, km: 0, speed: 0, impact: 0, slip: 0, air: 0, surface: 0, righted: 0, hit: road('1') };
const parking = locations.filter((s) => s.kind !== 'relic').map((s) =>
  place(null, { ...s, start: project(s.lat, s.lon), view: project(s.camera.lat, s.camera.lon) }));
const rec = F.recorder({ sites: parking, car: () => car, season: () => sky.season, hour: () => sky.hour, weather: () => sky.weather, sun: () => sky.sun, curtain: () => sky.curtain, rain: () => sky.rain, sand: () => sky.sand, wind: () => sky.wind, flakes: () => sky.flakes, view: () => sky.view, forest: () => sky.forest });
let p;
function begin(more = {}) {
  Object.assign(sky, { season: 'summer', hour: 12, weather: 'clear', sun: 0.5, curtain: 0, rain: 0, sand: 0, wind: 0.2, flakes: 0, view: 'chase', forest: false });
  Object.assign(car, { id: 'D', x: 0, y: 0, km: 0, speed: 0, impact: 0, slip: 0, air: 0, surface: 0, righted: 0, hit: road('1') });
  p = Object.assign(newProgress(), more);
  rec.enter(p);
}
/** 按 v 公里/时开 km 公里，每步 0.25 秒；each 每步改点什么。 */
function drive(km, v = 80, each = null, race = null) {
  const steps = Math.ceil((Math.abs(km) / Math.abs(v)) * 3600 / 0.25);
  for (let i = 0; i < steps; i++) {
    car.speed = v / 3.6;
    car.km += Math.abs(car.speed) * 0.25 / 1000;
    car.x += car.speed * 0.25;
    p.km = Math.max(p.km, car.km);
    each?.(i / steps, i);
    rec.step(0.25, p, race);
  }
}
const stop = (x = car.x, y = car.y, s = 5) => { car.x = x; car.y = y; car.speed = 0; for (let i = 0; i < s * 4; i++) rec.step(0.25, p, null); };
const event = (cls = 'C', more = {}) => ({ ...content.events.find((e) => e.class === cls && e.type === 'road' && !e.special), ...more });
/** 跑一场：opt 里写名次、半程名次、碰撞和难度。 */
function race(opt = {}) {
  const { e = event(), rank = 1, half = 2, field = 6, gap = 2, id = car.id, hard = false, during = null } = opt;
  car.id = id;
  const L = 2000, r = { event: e, phase: 'countdown', elapsed: 0, rank: half, fieldSize: field, medal: rank === 1 ? 3 : 0, success: rank <= 3, hard, rewound: false, course: { length: L, progress: 0 }, ai: Array.from({ length: field - 1 }, (_, i) => ({ finish: null, meters: L - gap * 30 - i * 40, speed: 30 })) };
  rec.step(0.02, p, r);
  r.phase = 'running';
  for (let i = 0; i < 280; i++) {
    r.elapsed += 0.25;
    r.course.progress = Math.min(L, r.course.progress + 7.5);
    if (r.course.progress > L * 0.7) r.rank = rank;
    car.speed = 30; car.x += 7.5; car.km += 0.0075;
    during?.(r, i);
    rec.step(0.25, p, r);
  }
  r.phase = 'result'; r.elapsed = 70;
  r.ai.forEach((d, i) => (d.finish = rank === 1 ? 70 + gap + i : 60 + i));
  p.races++;
  if (rank === 1) p.won++;
  if (r.success) p.finishes[e.id] = { medal: Math.max(r.medal, p.finishes[e.id]?.medal || 0), place: rank, seconds: 70, phys: 3 };
  tell('race', { p, race: r, reward: {}, car: car.id, first: false });
  return r;
}
const got = (id) => { F.check(p); return p.feats.got[id] || 0; };
/** 到第 i 档前一点不给，到了就给。set(数) 把那个数推到那儿。 */
function ladder(id, set, slack = 1) {
  begin();
  const f = D[id];
  f.steps.forEach((want, i) => {
    if (i && want === f.steps[i - 1]) return;
    set(want - slack);
    same(got(id), i, id + ' 差一点就给了第 ' + (i + 1) + ' 档');
    set(want);
    ok(got(id) >= i + 1, id + ' 第 ' + (i + 1) + ' 档拿不到');
  });
  return f.id;
}
const site = (kind) => locations.filter((s) => s.kind === kind).map((s) => s.id);
const at = (s) => project(s.lat, s.lon);
const first = (k, list) => list.slice(0, k);

// 官方停车点合影和泡汤。实岛停车圈与旅程共用，偏远温泉的公路尽头不算。
{
  let photos = 0, baths = 0;
  for (const s of parking) {
    begin();
    const [x, y] = s.far ? trails[s.id].at(-1) : s.stop;
    ok(arrived(s, x, y), '引导终点在发现范围外 ' + s.id);
    if (s.kind === 'hotspring') {
      baths++;
      sky.season = 'winter';
      if (s.far) {
        stop(...s.stop);
        same(got('view-bath'), 0, '偏远温泉仍要离开公路 ' + s.id);
      } else stop(0, 0, 10);
      rec.resetPosition();
      stop(x, y, 2);
      same(got('view-bath'), 0, '传送前的停车时间不计 ' + s.id);
      stop(x, y, 1);
      same(got('view-bath'), 1, '在实际干岸等够三秒 ' + s.id);
    } else {
      photos++;
      tell('photo', { p, car: 'D', x, y });
      tell('photo', { p, car: 'D', x, y });
      same(p.feats.n.shots?.filter((id) => id === s.id).length, 1, '停车点合影不能少算或重复算 ' + s.id);
    }
  }
  console.log(photos + ' 处发现停车位合影与 ' + baths + ' 处冬季温泉停车通过');
}
// 连续倒车不能拼接读档、停车或传送之前的里程，历史最好距离保留。
for (const reset of [begin, () => stop(), rec.resetPosition]) {
  begin();
  drive(.31, -40);
  reset();
  drive(.22, -40);
  same(got('road-back'), 0, '跨中断拼接倒车里程');
  drive(.30, -40);
  same(got('road-back'), 1);
}

// ===== 一枚一枚拿 =====
const tests = {
  'road-km': () => ladder('road-km', (v) => (p.km = v)),
  'road-book': () => ladder('road-book', (v) => (p.roads = first(v, content.collections.map((c) => c.id)))),
  'road-off': () => ladder('road-off', (v) => (p.offKm = v)),
  'road-ford': () => ladder('road-ford', (v) => (p.water = v)),
  'road-high'() { begin(); car.hit = road('35', 1, true); drive(4.8); same(got('road-high'), 0); drive(0.4); same(got('road-high'), 1); drive(56); same(got('road-high'), 2); drive(141, 140); same(got('road-high'), 3); },
  'road-trip'() { begin(); p.trips[trips[0].id] = { medal: 1 }; same(got('road-trip'), 1); trips.forEach((t) => (p.trips[t.id] = { medal: 2 })); same(got('road-trip'), 2); trips.forEach((t) => (p.trips[t.id].medal = 3)); same(got('road-trip'), 3); },
  'road-ring'() { begin(); p.ring = { mask: 2 ** points.length - 1 }; same(got('road-ring'), 0, '没回到原点不算'); p.certificate = true; same(got('road-ring'), 1); },
  'road-legal'() { begin(); drive(9, 85); drive(0.2, 95); drive(9, 85); same(got('road-legal'), 0, '超速要从头来'); drive(1.4, 88); same(got('road-legal'), 1); begin(); car.hit = road('1', 1); drive(12, 80); same(got('road-legal'), 0, '砂石路不算'); },
  'road-snow'() { begin(); car.hit = road('F208', 1, true); drive(6); same(got('road-snow'), 0); sky.season = 'winter'; drive(5.2); same(got('road-snow'), 1); },
  'road-back'() { begin(); drive(0.4, -30); drive(0.05, 20); drive(0.4, -30); same(got('road-back'), 0, '中间往前开了要重来'); drive(0.15, -30); same(got('road-back'), 1); },
  'race-win': () => ladder('race-win', (v) => (p.won = v)),
  'race-runs': () => ladder('race-runs', (v) => (p.races = v)),
  'race-gold': () => ladder('race-gold', (v) => first(v, content.events).forEach((e) => (p.finishes[e.id] = { medal: 3, place: 1, seconds: 1 }))),
  'race-run'() { begin(); race(); race(); same(got('race-run'), 0); race({ rank: 4 }); race(); race(); same(got('race-run'), 0, '输了断掉'); race(); same(got('race-run'), 1); for (let i = 0; i < 3; i++) race(); same(got('race-run'), 2); for (let i = 0; i < 6; i++) race(); same(got('race-run'), 3); },
  'race-hard'() { begin(); race(); same(got('race-hard'), 0); race({ hard: true }); same(got('race-hard'), 1); for (let i = 0; i < 9; i++) race({ hard: true }); same(got('race-hard'), 2); for (let i = 0; i < 20; i++) race({ hard: true }); same(got('race-hard'), 3); },
  'race-show'() { begin(); const list = content.events.filter((e) => e.special && 'DCB'.includes(e.class)); same(list.length, 6); list.forEach((e, i) => { p.finishes[e.id] = { medal: 1, place: 3, seconds: 9 }; same(got('race-show'), i < 2 ? 1 : i < 5 ? 2 : 3); }); },
  'race-elite'() { const list = content.events.filter((e) => 'AS'.includes(e.class)); begin(); same(F.visible(p, D['race-elite']), list.length > 2); list.forEach((e) => (p.finishes[e.id] = { medal: 3, place: 1, seconds: 9 })); same(got('race-elite'), list.length > 2 ? 3 : 0); },
  'race-clean'() { begin(); race({ hard: true, during: (r, i) => (car.impact = i === 60 ? 0.6 : 0) }); same(got('race-clean'), 0, '碰过还给'); race({ hard: true, field: 1 }); same(got('race-clean'), 0, '没对手不算');
    race({ hard: true, during: (r, i) => { car.impact = i === 60 ? 0.6 : 0; if (i === 64) { r.elapsed -= 4; r.course.progress -= 100; } } }); same(got('race-clean'), 1, '倒带倒掉的碰撞不该算'); begin(); race(); same(got('race-clean'), 0, '不是困难也给'); race({ hard: true }); same(got('race-clean'), 1); },
  'race-small'() { begin(); race({ e: event('C') }); race({ e: event('B'), rank: 2 }); race({ e: event('B'), id: 'awd' }); same(got('race-small'), 0); race({ e: event('B'), id: 'D' }); same(got('race-small'), 1); ok('DCB'.indexOf(best('D')) >= 2, 'Jimny 改满了进不了 B 级'); },
  'race-van'() { begin(); race({ e: event('D'), id: 'camper' }); same(got('race-van'), 0); race({ e: event('C'), id: 'camper' }); same(got('race-van'), 1); ok('DCB'.indexOf(best('camper')) >= 1, 'Hiace 改满了进不了 C 级'); },
  'race-last'() { begin(); race({ half: 5 }); same(got('race-last'), 0); race({ half: 6 }); same(got('race-last'), 1); },
  'race-nose'() { begin(); race({ gap: 0.8 }); same(got('race-nose'), 0); race({ gap: 0.3 }); same(got('race-nose'), 1); },
  'race-rain'() { begin(); race(); same(got('race-rain'), 0); sky.rain = 0.6; race(); same(got('race-rain'), 1); },
  'skill-chain': () => ladder('skill-chain', (v) => (p.topChain = v)),
  'skill-star': () => ladder('skill-star', (v) => { p.best = {}; for (let i = 0; v > 0; i++, v -= 3) p.best[content.challenges[i].id] = { stars: Math.min(3, v) }; }),
  'skill-jump': () => ladder('skill-jump', (v) => (p.jumps = v)),
  'skill-far'() { ladder('skill-far', (v) => (p.best['jump-01'] = { score: v, stars: 0 })); begin(); p.best['speed-01'] = { score: 200 }; same(got('skill-far'), 0, '测速点的数混进来了'); },
  'skill-top'() { begin(); drive(1, 129); same(got('skill-top'), 0); drive(1, 132); same(got('skill-top'), 1); drive(1, 192); same(got('skill-top'), 2); drive(1, 262); same(got('skill-top'), 3); },
  'skill-drift'() { begin(); [[4, 0], [5, 1], [12, 2], [25, 3]].forEach(([k, t]) => { tell('chain', { p, points: 100, car: 'D', kinds: { 漂移: k } }); same(got('skill-drift'), t); }); },
  'skill-mix'() { begin(); const all = ['漂移', '飞跃', '越野', '擦身', '超车', '贴尾', '好弯']; [[2, 0], [3, 1], [5, 2], [7, 3]].forEach(([k, t]) => { tell('chain', { p, points: 1, car: 'D', kinds: Object.fromEntries(first(k, all).map((v) => [v, 1])) }); same(got('skill-mix'), t); }); },
  'skill-near': () => ladder('skill-near', (v) => (p.near = v)),
  'skill-ice'() { begin(); tell('chain', { p, points: 1, car: 'D', kinds: { 漂移: 9 } }); same(got('skill-ice'), 0); sky.season = 'winter'; tell('chain', { p, points: 1, car: 'D', kinds: { 漂移: 8 } }); same(got('skill-ice'), 1); },
  'view-sight': () => ladder('view-sight', (v) => (p.discoveries = first(v, site('sight')))),
  'view-spring': () => ladder('view-spring', (v) => (p.discoveries = first(v, site('hotspring')))),
  'view-shot'() { begin(); tell('photo', { p, car: 'D', x: -9e5, y: 9e5 }); same(got('view-shot'), 0); const list = locations.filter((s) => s.kind === 'sight'); let i = 0; for (const s of list) { const [x, y] = at(s); tell('photo', { p, car: 'D', x: x + 60, y }); tell('photo', { p, car: 'D', x, y }); i++; if (i === 1) same(got('view-shot'), 1, '同一处拍两张只算一处'); } same(p.feats.n.shots.length, 40); same(got('view-shot'), 3); },
  'view-aurora': () => ladder('view-aurora', (v) => (p.auroraKm = v)),
  'view-dance'() { begin(); race(); same(got('view-dance'), 0); sky.curtain = 0.6; race({ rank: 3 }); same(got('view-dance'), 1); },
  'view-sun'() { begin(); sky.season = 'winter'; day(9, 17); same(got('view-sun'), 1); begin(); sky.season = 'winter'; day(10, 13); sky.hour = 6; sky.sun = -1; drive(0.05); same(got('view-sun'), 0, '营地拨时间也算了'); },
  'view-night'() { begin(); sky.hour = 23.9; drive(0.5, 60, () => (sky.hour = (sky.hour + 0.003) % 24)); same(got('view-night'), 1); begin(); sky.season = 'winter'; sky.sun = -1; sky.hour = 23.9; drive(0.5, 60, () => (sky.hour = (sky.hour + 0.003) % 24)); same(got('view-night'), 0); },
  'view-four'() { begin(); for (const [i, s] of ['spring', 'summer', 'autumn', 'winter'].entries()) { same(got('view-four'), 0); same(F.toward(p, D['view-four']).have, i); sky.season = s; drive(10.2, 100); } same(got('view-four'), 1); },
  'view-falls'() { begin(); const ids = ['seljalandsfoss', 'skogafoss', 'gullfoss', 'svartifoss', 'hengifoss', 'dettifoss', 'godafoss', 'kirkjufellsfoss']; ids.forEach((id) => ok(site('sight').includes(id), '没有瀑布 ' + id)); p.discoveries = ids.slice(1); same(got('view-falls'), 0); p.discoveries = ids; same(got('view-falls'), 1); },
  'view-bath'() { begin(); const [x, y] = at(locations.find((s) => s.kind === 'hotspring')); stop(x, y); same(got('view-bath'), 0); drive(0.1); sky.season = 'winter'; stop(x, y); same(got('view-bath'), 1); },
  'view-sand'() { begin(); drive(4); same(got('view-sand'), 0); sky.sand = 0.8; drive(3.1); same(got('view-sand'), 1); },
  'car-own': () => ladder('car-own', (v) => (p.owned = first(v, Object.keys(cars)))),
  'car-relic': () => ladder('car-relic', (v) => (p.discoveries = first(v, site('relic')))),
  'car-old'() { begin(); drive(99, 160); same(got('car-old'), 0); drive(1.2, 160); same(got('car-old'), 1); p.feats.n.cars.D = 399.95; drive(0.2); same(got('car-old'), 2); p.feats.n.cars.D = 1199.95; drive(0.2); same(got('car-old'), 3); },
  'car-all'() {
    begin();
    Object.keys(cars).forEach((id, i) => {
      race({ id }); race({ id });
      same(got('car-all'), [3, 12, 24].filter((n) => i + 1 >= n).length);
    });
  },
  'car-lit': () => ladder('car-lit', (v) => { p.mastery = {}; for (let i = 0; v > 0; i++, v -= 6) p.mastery[i] = { got: Array(Math.min(6, v)).fill('n') }; }),
  'car-coat': () => ladder('car-coat', (v) => (p.prizes = { ...p.prizes, liveries: first(v, liveries.map((l) => l.id)) })),
  'car-rich': () => ladder('car-rich', (v) => (p.earned = v)),
  'car-kit'() { begin(); p.setup.D = { power: 1, tyre: 1 }; same(got('car-kit'), 0); p.setup.D = Object.fromEntries(keys.map((k) => [k, 1])); same(got('car-kit'), 1); },
  'car-up'() { begin(); same(got('car-up'), 0); p.setup.D = Object.fromEntries(keys.map((k) => [k, 3])); same(got('car-up'), 1); },
  'car-broke'() { begin(); p.money = 64000; drive(0.05); p.owned.push('awd'); p.money = 3200; drive(0.05); same(got('car-broke'), 1); begin(); p.money = 4000; drive(0.05); p.owned.push('awd'); drive(0.05); same(got('car-broke'), 0, '白送的车不算'); },
  'folk-camp': () => ladder('folk-camp', (v) => (p.camps = first(v, regions.map((r) => r.id)))),
  'folk-stamp': () => ladder('folk-stamp', (v) => (p.stamps = first(v, regions.map((r) => r.id)))),
  'folk-last'() { begin(); p.stamps = regions.map((r) => r.id); same(got('folk-last'), 0); p.stamps.push('finale'); same(got('folk-last'), 1); },
  'folk-cold': () => ladder('folk-cold', (v) => (p.career.second = first(v, regions.map((r) => r.id)))),
  'folk-duel': () => ladder('folk-duel', (v) => (p.career.duels = Object.fromEntries(regions.map((r, i) => [r.id, { w: +(i < v), l: 1 }])))),
  'folk-day'() { ladder('folk-day', (v) => (p.streak = v)); begin(); p.streak = 7; got('folk-day'); p.streak = 1; same(F.toward(p, D['folk-day']).have, 7, '断了以后最好成绩要留着'); },
  'folk-week'() { begin(); thisWeek(p).done = 2 ** 28 - 1; same(got('folk-week'), 3); },
  'folk-cup'() { begin(); const w = thisWeek(p); fill(w); same(got('folk-cup'), 0); fill(w, 3); same(got('folk-cup'), 1); },
  'folk-roam'() { begin(); same(F.visible(p, D['folk-roam']), false); tell('roam', { p, kind: 'tow', success: false }); same(got('folk-roam'), 0); for (let i = 1; i <= 40; i++) { tell('roam', { p, kind: 'k' + (i % 5), id: i, success: true }); same(got('folk-roam'), i < 10 ? 1 : i < 40 ? 2 : 3); } },
  'folk-kinds'() { begin(); [0, 1, 2, 3, 3].forEach((t, i) => { tell('roam', { p, kind: 'k' + i, success: true }); same(got('folk-kinds'), [0, 1, 1, 2, 3][i]); void t; }); },
  'lore-forest'() { begin(); stop(); same(got('lore-forest'), 0); drive(0.05); sky.forest = true; stop(); same(got('lore-forest'), 1); },
  'lore-cat'() { begin(); drive(0.05); p.setup.D = { color: 3 }; drive(0.05); same(got('lore-cat'), 0); sky.season = 'winter'; drive(0.05); same(got('lore-cat'), 0); p.setup.D = { color: 4 }; drive(0.05); same(got('lore-cat'), 1); },
  'lore-elf'() { begin(); car.hit = null; car.surface = 4; drive(1.5, 50); car.impact = 0.5; drive(0.05, 50); car.impact = 0; drive(1.5, 50); same(got('lore-elf'), 0); drive(0.6, 50); same(got('lore-elf'), 1); },
  'lore-pane'() { begin(); sky.view = 'cockpit'; drive(4); same(got('lore-pane'), 0); sky.rain = 0.8; drive(3.2); same(got('lore-pane'), 1); },
  'lore-five'() { begin(); for (const w of ['clear', 'rain', 'clear', 'fog']) { sky.weather = w; drive(1); } same(got('lore-five'), 0); sky.weather = 'storm'; drive(1); same(got('lore-five'), 1); begin(); for (const w of ['clear', 'rain', 'fog', 'storm']) { sky.weather = w; drive(7, 80); } same(got('lore-five'), 0, '拖太久也给'); },
  'lore-rent'() {
    for (const [id, want] of [['B', 0], ['camper', 1], ['wrangler', 0], ['civic', 1]]) {
      begin();
      car.id = id;
      car.hit = road('F35', 1, true);
      drive(0.2);
      same(got('lore-rent'), want, id);
    }
  },
  'lore-fine'() { begin(); race({ during: (r, i) => i === 90 && car.righted++, rank: 2 }); race(); same(got('lore-fine'), 0); race({ during: (r, i) => i === 90 && car.righted++ }); same(got('lore-fine'), 1); begin(); race({ during: (r, i) => i === 90 && (car.x -= 60) }); same(got('lore-fine'), 1, '被拖回路上'); begin(); race({ during: (r, i) => { if (i === 90) { car.x -= 60; r.elapsed -= 3; } } }); same(got('lore-fine'), 0, '倒带不算拖车'); },
  'lore-dog'() { begin(); stop(); same(got('lore-dog'), 0); drive(0.05); stop(...project(64.1484, -21.9385)); same(got('lore-dog'), 1); },
  'lore-tolt'() { begin(); car.hit = road('35', 1); drive(2.5, 60); car.slip = 0.5; drive(0.05, 60); car.slip = 0; drive(2.5, 60); same(got('lore-tolt'), 0); drive(0.6, 60); same(got('lore-tolt'), 1); },
};
const keys = Object.keys((await import('../src/drive/parts.js')).PARTS);
const best = (id) => entryGrade(id, Object.fromEntries(keys.map((k) => [k, 3])));
function fill(w, k = 2) { w.main = Array.from({ length: 3 }, (_, i) => (i < k ? { points: 99, ai: [] } : null)); }
/** 从 a 点开到 b 点，太阳 11 点升、15 点落。 */
function day(a, b) {
  sky.hour = a;
  drive(((b - a) / 0.02) * 0.005, 72, () => { sky.hour += 0.02; sky.sun = sky.hour > 11 && sky.hour < 15 ? 0.1 : -0.1; });
}
same(Object.keys(tests).sort(), F.feats.map((f) => f.id).sort(), '有成就没人试过');
const only = process.argv[2];
for (const [id, run] of Object.entries(tests)) if (!only || id === only) {
  try { run(); } catch (e) { e.message = id + '：' + e.message; throw e; }
}

// ===== 表本身 =====
const { featArt } = await import('../src/ui/feat-icons.js');
same(new Set(F.feats.map((f) => f.id)).size, F.feats.length);
same(new Set(F.feats.map((f) => f.name)).size, F.feats.length, '名字重复');
same(new Set(F.titles.map((f) => f.title)).size, F.titles.length, '称号重复');
same(new Set(F.feats.map((f) => featArt(f.id).match(/ft-ink" d="([^"]+)/)[1])).size, F.feats.length, '图有重复');
const coats = F.feats.filter((f) => f.coat).map((f) => f.coat);
same(coats.sort(), liveries.filter((l) => l.id.startsWith('f-')).map((l) => l.id).sort(), '涂装和成就对不上');
for (const c of coats) ok(liveryOf(c));
let cash = 0, single = 0;
for (const f of F.feats) {
  ok(!/undefined|null/.test(featArt(f.id)), f.id + ' 没有图');
  f.steps.forEach((s, i) => {
    ok(!i || s > f.steps[i - 1] || Array.isArray(f.how), f.id + ' 门槛没有一档比一档高');
    const v = F.prizeOf(f, i);
    ok(!i || v.money >= F.prizeOf(f, i - 1).money);
    ok((i === f.steps.length - 1) || (!v.title && !v.coat), '称号只给最后一档');
    ok(!/\{n\}|undefined/.test(F.howOf(f, i)) && [...F.howOf(f, i)].length <= 38, f.id + ' 条件太长');
    cash += v.money;
  });
  ok(f.say && [...f.say].length <= 30, f.id + ' 那句话太长');
  if (f.steps.length === 1) single++;
}
same(D['car-own'].steps, [5, 16, Object.keys(cars).length]);
same(D['car-all'].steps, [3, 12, 24]);
const garage = Object.values(cars).filter((c) => c.source === 'shop').reduce((a, c) => a + (c.price || 0), 0);
ok(cash < garage * 0.5, '全拿满够买半个车库了：' + cash + ' / ' + garage);
ok(single * 3 >= F.feats.length, '做一件特别的事的不到三分之一：' + single);
ok(F.feats.filter((f) => f.hint).length >= 8 && F.feats.filter((f) => f.hint).length <= 10);

// ===== 老存档 =====
{
  const old = newProgress();
  delete old.feats;
  Object.assign(old, { km: 1200, won: 12, races: 60, near: 30, streak: 0, earned: 1.2e6, camps: ['capital', 'south'], badges: ['上路', '百公里', '长途旅人', '老车手', '三日路书', '冲线', '第一桶金', '不认识的'] });
  const money = old.money;
  rec.enter(old);
  same(old.feats.got['road-km'], 2);
  same(old.feats.got['folk-day'], 1, '断了的三日路书也要还在');
  same(old.feats.got['race-runs'], 2);
  ok(old.money > money);
  same(old.feats.late, Object.keys(old.feats.got).length);
  same([old.feats.wait, old.feats.fresh], [[], []], '补上的不该一枚一枚弹');
  same(F.check(old), []);
  const paid = old.money;
  rec.enter(old);
  F.open(old);
  same(old.money, paid, '重进存档又发了一遍');
  const copy = JSON.parse(JSON.stringify(old));
  F.open(copy);
  same(copy, old, '存取一遍就变了');
  const all = newProgress();
  delete all.feats;
  all.badges = ['上路', '百公里', '长途旅人', '横贯全岛', '初次涉水', '河床常客', '极光之下', '荒原车辙', '远离柏油', '四轮离地', '飞跃山脊', '擦肩而过', '连续漂移', '掌控节奏', '冲线', '十场胜利', '老车手', '第一桶金', '百万克朗', '三日路书', '出营', '八方营火', '收藏家', '全车库', '筑路人', '道路志', '环岛一周', '满天星', '南岸风景', '四十封明信片'];
  same(all.badges.length, 30);
  F.open(all);
  ok(Object.keys(all.feats.got).length >= 16);
  const bare = {};
  for (const k of ['week', 'daily', 'prizes', 'ring', 'certificate', 'badges']) bare[k] = undefined;
  F.open(Object.assign(newProgress(), bare, { feats: undefined }));
  n++;
  const blank = newProgress();
  F.open(blank);
  same([blank.feats.late, blank.money], [0, newProgress().money], '新存档不该有东西');
}
// ===== 几枚一起、路上怎么说 =====
{
  begin();
  Object.assign(p, { km: 60, near: 12, jumps: 6 });
  p.feats.n.small = 1;
  same(F.check(p).length, 4);
  p.near = 120;
  F.check(p);
  const s = F.speech(p);
  same([s.items.length, s.items[0].f.id, s.big, s.money], [4, 'race-small', true, F.PAY.hard[0] + 3 * F.PAY.tier[0][0] + F.PAY.tier[1][0]], '应该并成一条、隆重的打头');
  same(F.speech(p), null);
  ok(!F.wearTitle(p, 'race-van') && F.wearTitle(p, 'race-small') && F.titleOf(p) === '小个子');
  F.wearTitle(p, '');
  same(F.titleOf(p), '');
  // 和普通提示排队：比赛里不出，不顶掉别人，被页面打断接着说。
  const out = [], q = notices((t) => out.push(t), () => out.push('-'));
  const look = (on) => out.push(on ? '成就开' : '成就关');
  q.say('成就', '', 3, look);
  for (let i = 0; i < 300; i++) q.step(0.02, false, true);
  same(out, [], '比赛里冒出来了');
  q.say('道路收集', '', 2);
  for (let i = 0; i < 20; i++) q.step(0.02, false, true);
  same(out, ['道路收集']);
  q.clear();
  for (let i = 0; i < 60; i++) q.step(0.02, false, false);
  same(out, ['道路收集', '-', '成就开'], '清队不该丢掉成就');
  q.step(0.02, true, false);
  for (let i = 0; i < 400; i++) q.step(0.02, false, false);
  same(out.slice(3), ['成就关', '成就开', '成就关'], '打断以后没接着说');
}
// ===== 隐藏的不漏 =====
{
  registerHooks({ resolve: (s, c, next) => (s.endsWith('.css') ? { url: 'data:text/javascript,', shortCircuit: true } : next(s, c)) });
  class El { constructor(t) { this.tag = t; this.kids = []; this.attr = {}; this.style = {}; this.classList = { toggle() {}, add() {}, remove() {} }; } setAttribute(k, v) { this.attr[k] = v; } append(...k) { this.kids.push(...k); } replaceChildren(...k) { this.kids = k; } querySelector() { return { scrollIntoView() {}, append() {} }; } text() { return [this.innerHTML || '', ...Object.values(this.attr), ...this.kids.map((k) => (k instanceof El ? k.text() : String(k)))].join('|'); } find(f) { return this.kids.filter((k) => k instanceof El).flatMap((k) => [...(f(k) ? [k] : []), ...k.find(f)]); } }
  const box = new El('div'), slab = new El('aside');
  globalThis.document = { createElement: (t) => new El(t), querySelector: () => new El('x'), documentElement: new El('html'), body: new El('body'), addEventListener() {} };
  globalThis.window ??= globalThis;
  globalThis.addEventListener ??= () => {};
  globalThis.location ??= { search: '', href: 'http://x/' };
  globalThis.innerWidth ??= 844; globalThis.innerHeight ??= 390;
  globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
  let page = null;
  try { ({ featPage: page } = await import('../src/shell/feats.js')); } catch (e) { throw Error('成就页在检查里载不起来：' + e.message); }
  begin();
  const view = page({ progress: () => p, slab, box, save() {}, chime() {} });
  view.open();
  const tabs = () => box.find((e) => e.tag === 'button' && !e.attr['aria-label'] && e.onclick);
  for (let i = 0; i < 9; i++) {
    tabs()[i].onclick();
    const cards = box.find((e) => e.tag === 'button' && e.attr['aria-label']);
    for (const c of [null, ...cards.keys()]) {
      if (c !== null) box.find((e) => e.tag === 'button' && e.attr['aria-label'])[c].onclick();
      const text = box.text() + slab.text();
      ok(!/null|undefined|NaN/.test(text), '印出了空值');
      for (const f of F.feats.filter((f) => f.hint)) for (const leak of [f.how, f.say, f.title && '|' + f.title + '|', featArt(f.id).match(/ft-ink" d="([^"]+)/)[1]]) ok(!leak || !text.includes(leak), f.id + ' 漏了：' + leak);
      ok(!text.includes('路遇') || content.roam, '没有路遇时不该提');
    }
  }
}
// ===== 开销 =====
{
  begin();
  let reads = 0;
  const watched = new Proxy(p, { get: (o, k) => { if (k !== 'feats' && typeof k === 'string') reads++; return o[k]; } });
  rec.enter(watched);
  reads = 0;
  for (let i = 0; i < 60; i++) rec.step(1 / 120, watched, null);
  same(reads, 0, '每步都在翻存档');
  rec.enter(p);
  const t = performance.now();
  for (let i = 0; i < 120 * 600; i++) rec.step(1 / 120, p, null);
  const each = (performance.now() - t) / 72000;
  const u = performance.now();
  for (let i = 0; i < 500; i++) F.check(p);
  const once = (performance.now() - u) / 500;
  ok(each < 0.02 && once < 2, '太慢：' + each + ' ' + once);
  console.log('每步 ' + (each * 1000).toFixed(2) + ' 微秒，每秒结账 ' + once.toFixed(3) + ' 毫秒');
}

if (process.argv.includes('--list')) {
  const tier = ['铜', '银', '金'];
  for (const [g, name] of F.groups) {
    console.log('\n' + name);
    for (const f of F.feats.filter((f) => f.group === g)) {
      const pay = f.steps.map((_, i) => { const v = F.prizeOf(f, i); return [v.money ? v.money + ' 克朗' : v.xp + ' 经验', v.title && '称号「' + v.title + '」', v.coat && '涂装「' + liveryOf(v.coat).name + '」'].filter(Boolean).join(' + '); });
      console.log('- ' + f.name + '：' + f.steps.map((_, i) => (f.steps.length > 1 ? tier[i] + ' ' : '') + F.howOf(f, i)).join('；') + '。奖励：' + pay.join(' / '));
    }
  }
}
console.log(F.feats.length + ' 枚（特别的 ' + single + '，隐藏 ' + F.feats.filter((f) => f.hint).length + '，称号 ' + F.titles.length + '，涂装 ' + coats.length + '），奖金一共 ' + cash + ' 克朗，车库全买是 ' + garage + '；' + n + ' 项通过');
rec.stop();
process.exit(0);
