// 实地核对跟车目的地、停车与本次游戏里相邻两次见面。node tools/roam-destination-check.mjs
import assert from 'node:assert/strict';
import records from '../docs/data/landmarks.json' with { type: 'json' };
import { world, project, nav, events, coursePoint } from './drive/island.mjs';
import { landmarkPosition } from '../src/game/discovery-models.js';
import { place, arrived } from '../src/game/arrive.js';
const { roam } = await import('../src/game/roam.js');
const { newProgress } = await import('../src/game/progress.js');
const { wayAhead, sizeOf, shoulder } = await import('../src/game/roam-road.js');
const { bodyOverlap } = await import('../src/game/race.js');
const { rockGround, solidRocks } = await import('../src/world/rocks.js');
const { roads, ground, focus } = await world();
rockGround(ground, () => false);
const sites = records.map(s => place(roads, { ...s, start: landmarkPosition(s), view: project(s.camera.lat, s.camera.lon) }));
const val = value => ({ value });
const env = {
  u: { daylight: val(1), sun: val({ y: .6 }), cloud: val(.2), curtain: val(0) },
  read: () => ({ hour: 13, season: 'summer', weather: 'clear', region: 'Suðurland' }),
};
function rig(hit, dir, seed) {
  const rnd = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const p = newProgress();
  p.intro = 5;
  const c = { id: 'C', spec: { grade: 'C' }, speed: 18, hit, x: hit.x, y: hit.y, heading: Math.atan2(hit.s.dx * dir, hit.s.dy * dir) };
  const g = roam({
    roads, ground, env, rnd, sites, camps: events.camps, car: () => c, settings: () => ({ difficulty: 'normal' }),
    progress: () => p, traffic: () => [], route: () => null, rock: (x, y) => !!solidRocks(x, y, .9).length,
    staged: () => false, chime() {}, save() {}, say() {}, chip() {},
  });
  g.step(.01, false);
  return { g, p, c };
}

// 从景点两侧实际道路后退，再从车头方向找目的地。停在领路车后面几辆车长都应在发现圈内。
const names = new Set();
let led = 0, named = 0;
for (const s of sites) {
  if (s.kind === 'relic' || s.far) continue;
  const hit = nav.snapRoad(roads, ...s.stop);
  await focus(hit.x, hit.y);
  for (const from of [-1, 1]) {
    const back = wayAhead(roads, hit, from, 3550);
    for (const meters of [2150, 2540, 3040]) {
      if (back.length < meters + 2) continue;
      const q = coursePoint(back, meters), a = nav.snapRoad(roads, q.x, q.y);
      if (a.s.edge.street || a.s.edge.attr[5]) continue;
      const { g } = rig(a, -back.parts[q.index].dir, a.s.edge.id + meters + from);
      if (!g.raise('follow', false)) continue;
      led++;
      const { way, spot, site } = g.scene;
      if (!site) continue;
      assert(site.kind !== 'relic' && !site.far);
      for (const lag of [8, 10, 16, 22]) {
        const at = coursePoint(way, spot.m - lag);
        assert(arrived(site, at.x + at.uy * 1.4, at.y - at.ux * 1.4), site.id);
      }
      names.add(site.id);
      named++;
    }
  }
}
assert(led >= 70 && named >= 35 && names.size >= 10);
console.log('跟车 ' + led + ' 场，其中 ' + named + ' 场带到 ' + names.size + ' 个实际发现点，4 种停车间距均可打卡');

function ringAt(lat, lon) {
  const [x, y] = project(lat, lon);
  const s = roads.edges.filter(e => e?.attr[0] === '1').flatMap(e => e.segs)
    .reduce((a, b) => Math.hypot(a.x - x, a.y - y) < Math.hypot(b.x - x, b.y - y) ? a : b);
  return { s, t: .5, x: s.x + s.dx * .5, y: s.y + s.dy * .5, d: 0 };
}

// 同一路段、不同跟车间距。三辆车各自回到已验的路肩，不能跟着玩家间距改变目标。
const dt = 1 / 15;
let teams = 0;
for (const at of [[63.78, -20.2], [63.6, -19.45], [63.55, -18.9], [65.6, -19.6], [64.9, -21.6], [65.35, -20.2], [64, -16.2], [63.95, -21]]) {
  const a = ringAt(...at);
  await focus(a.x, a.y);
  for (const dir of [-1, 1]) for (const gap of [14, 30, 48]) {
    const { g, c, p } = rig(a, dir, a.s.edge.id + dir);
    if (!g.raise('follow', true)) continue;
    const e = g.scene, crew = e.actors;
    assert.equal(new Set(crew.map(v => v.model)).size, 3);
    let m = 0;
    for (let t = 0; g.scene === e && !e.s.result && t < 390; t += dt) {
      const lead = crew[0], left = lead.meters - m;
      const want = e.s.stopped ? (left > 12 ? 6 : 0) : Math.max(0, Math.min(28, lead.speed + (left - gap) * .33));
      c.speed += Math.max(-6 * dt, Math.min(3.5 * dt, want - c.speed));
      m += c.speed * dt;
      const q = coursePoint(e.way, m), pos = e.way.parts[q.index];
      Object.assign(c, {
        x: q.x + q.uy * 1.2, y: q.y - q.ux * 1.2, heading: Math.atan2(q.ux, q.uy), vx: q.ux * c.speed, vy: q.uy * c.speed,
        hit: { s: pos.s, t: pos.a + pos.dir * (m - pos.start) / pos.s.len },
      });
      g.step(dt, false);
      for (let i = 1; i < crew.length; i++) {
        const v = crew[i], other = crew[i - 1];
        assert(!bodyOverlap({ ...v, bounds: sizeOf(v.model) }, { ...other, bounds: sizeOf(other.model) }));
      }
    }
    assert(e.s.result?.success && p.roam.kinds.follow.done === 1);
    for (const [i, v] of crew.entries()) {
      assert(v.parked && v.speed < .1 && Math.abs(v.meters - e.spot.m - i * 8.6) < 1.1);
      assert(shoulder(e.way, v.meters, 1, sizeOf(v.model), e.w.land), '停不下 ' + a.s.edge.id + '/' + v.model);
    }
    teams++;
  }
}
assert(teams >= 24);
console.log(teams + ' 支三车队全部停稳，3 种跟车间距下均未碰撞、未越过预选车位');

// 同路段、同存档。不连着重复人名、货种或普通领车，本区主人保留固定座驾。
const hit = ringAt(63.78, -20.2);
await focus(hit.x, hit.y);
for (const kind of ['dash', 'help', 'follow']) {
  const { g } = rig(hit, 1, 202612), models = new Set(), tasks = new Set();
  let last, met = 0, repeated = 0;
  for (let i = 0; i < 120; i++) {
    if (!g.raise(kind, kind === 'follow')) continue;
    const e = g.scene, model = e.actors[0].model;
    assert.notEqual(last?.who, e.who);
    if (last?.model === model) { assert(e.w.host); repeated++; }
    if (e.cargo) {
      tasks.add(e.cargo);
      assert.notEqual(last?.cargo, e.cargo);
    }
    models.add(model);
    met++;
    last = { who: e.who, model, cargo: e.cargo };
    g.clear();
  }
  assert(met > 90 && repeated < 15 && models.size >= (kind === 'follow' ? 10 : 5));
  if (kind === 'help') assert.equal(tasks.size, 4);
  console.log(kind, met + ' 次，' + models.size + ' 款领车，主人座驾连续出现 ' + repeated + ' 次，普通领车、人物、货种连续重复 0 次');
}
