// 环岛终章：八段连跑，每段一公里多，对手是那个区的人。剪法和开场一样：斜板转场，车已经在路上了。
import { trip, snapRoad } from '../world/navigation.js';
import { loadCar } from '../fleet.js';
import { buildCourse, coursePoint } from './course.js';
import { project } from '../world/projection.js';
import { byId } from './career.js';

// 沿环线跑回首都。from、run 是米；speed 是开场车速，m/s。
export const legs = [
  { region: 'golden', of: 'road-02', from: 1400, run: 1400, speed: 24, climate: ['summer', 'clear', 6.2], rival: 'open' },
  { region: 'south', of: 'road-03', from: 900, run: 1400, speed: 24, climate: ['summer', 'cloudy', 11], rival: 'pickup' },
  { region: 'southeast', of: 'sunset', from: 5200, run: 1500, speed: 26, climate: ['summer', 'clear', 15], rival: 'B' },
  { region: 'eastfjords', of: 'duel-04', from: 1500, run: 1100, speed: 16, climate: ['autumn', 'cloudy', 16], rival: 'awd' },
  { region: 'north', of: 'road-09', from: 1300, run: 1400, speed: 25, climate: ['winter', 'clear', 12.5], rival: 'ev' },
  { region: 'highlands', of: 'expedition-03', from: 1200, run: 1100, speed: 16, climate: ['summer', 'cloudy', 18.5], rival: 'buggy' },
  { region: 'snaefellsnes', of: 'duel-02', from: 1200, run: 1400, speed: 25, climate: ['autumn', 'clear', 18.2], rival: 'gt' },
  { region: 'capital', points: [[64.1505, -21.93], [64.1465, -21.9335], [64.1424, -21.928]], from: 0, run: 1130, short: 45, speed: 14, climate: ['summer', 'clear', 21.6], rival: 'C' },
];
const total = (edges) => edges.reduce((s, [, a, b]) => s + Math.abs(b - a), 0);
function slice(edges, start, end) {
  const out = [];
  let at = 0;
  for (const [id, a, b] of edges) {
    const len = Math.abs(b - a), lo = Math.max(start, at), hi = Math.min(end, at + len);
    if (hi > lo) out.push([id, a + Math.sign(b - a) * (lo - at), a + Math.sign(b - a) * (hi - at)]);
    at += len;
  }
  return out;
}
/** 每段拼成一场一对一的赛事，交给原来的比赛逻辑跑。 */
export function legEvent(roads, events, leg, i, grade) {
  let edges, points;
  if (leg.of) {
    const e = events.find((v) => v.id === leg.of);
    edges = slice(e.edges, leg.from, leg.from + leg.run);
  } else {
    const way = trip(roads, leg.points.map((p) => snapRoad(roads, ...project(...p))));
    edges = way.parts.map(({ s, a, b }) => { const k = s.edge.referenceLength / s.edge.length; return [s.edge.id, (s.along + a * s.len) * k, (s.along + b * s.len) * k]; });
    const end = total(edges) - leg.short;
    edges = slice(edges, Math.max(0, end - leg.run), end); // 停在教堂正前方的直街上
  }
  const event = { id: 'finale-' + i, type: 'duel', name: byId[leg.region].name, region: leg.region, class: grade, level: 1, leg: i + 1, rivals: [leg.rival], weather: null, hour: null, edges, points, medals: [400, 300, 200], intro: false };
  const course = buildCourse(roads, event), q = coursePoint(course, 0);
  event.start = [q.x, q.y];
  event.length = Math.round(course.length);
  return event;
}

/** api：roads、events、car()、game()、ready、climate、curtain、uncover、done(seconds)、quit()。 */
export function finaleRun(api) {
  let live = true, event = null, sum = 0, wake = null;
  const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
  async function leg(l, i) {
    const name = byId[l.region].name;
    api.curtain(name);
    await wait(0.35);
    loadCar(l.rival).catch(() => {});
    event = legEvent(api.roads, api.events, l, i, api.car().spec.grade);
    const game = api.game();
    api.climate(...l.climate);
    if (!game.start(event, true)) throw Error('终章这一段没开起来');
    api.climate(...l.climate);
    await api.ready();
    if (!live) return;
    if (legs[i + 1]) loadCar(legs[i + 1].rival).catch(() => {});
    const c = api.car(), r = game.race;
    // 不倒数：两台车都已经在跑。
    r.phase = 'running';
    for (const d of r.ai) d.speed = l.speed;
    c.settle(c.x, c.y, c.heading, l.speed);
    r.auto.speed = l.speed;
    game.combo.clear();
    game.combo.interval = 1.5;
    api.uncover();
    await new Promise((resolve) => (wake = resolve));
    if (!live) return;
    sum += game.race.elapsed;
  }
  async function run(from) {
    for (const [i, l] of legs.entries()) {
      if (i < from) continue;
      await leg(l, i);
      if (!live) return;
    }
    live = false;
    api.done(sum);
  }
  const self = {
    start: (from = 0) => run(from).catch((error) => { console.error(error); self.quit(); }),
    get sum() { return sum; },
    get live() { return live; },
    /** 一段跑完。 */
    next() { wake?.(); },
    /** 中途退出：不算。 */
    quit() {
      if (!live) return;
      live = false;
      wake?.();
      api.quit();
    },
  };
  return self;
}
