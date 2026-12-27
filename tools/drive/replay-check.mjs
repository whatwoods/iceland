// 直接取主入口中的开场和改道函数。实测三段借车、重看、跳过和回到旧旅途。
// 模拟网页、存档出口和加载完成事件，复用正式路网、开场播放器和倒带。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import { parseAst } from 'vite';
import { Roads } from '../../src/world/roads.js';
import graph from '../../src/generated/roads.js';
import content from '../../src/generated/events.js';
import { airport } from '../../src/world/itineraries.js';
import { project } from '../../src/world/projection.js';
import { snapRoad } from '../../src/world/navigation.js';
import { opening } from '../../src/game/opening.js';
import { rewinder } from '../../src/game/rewind.js';
import { newProgress } from '../../src/game/progress.js';

const src = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
const body = parseAst(src).body.find(n => n.id?.name === 'startGame').body.body;
function code(name) {
  const n = body.find(n => n.id?.name === name);
  return src.slice(n.start, n.end);
}
const roads = new Roads();
for (const _ of roads.build(graph));
const start = snapRoad(roads, ...project(65.67, -18.12)), landing = snapRoad(roads, ...project(...airport));
globalThis.fetch = async () => { throw Error('模拟预取失败'); };
const fixture = compileFunction(`
  const { roads, content, airport, project, snapRoad, opening, rewinder, start, progress, mode, id: from } = f;
  const device = { pc: true }, drive = null, transferring = false, settings = { guideLine: true }, input = { state: { kind: 'touch' } };
  const keyText = x => x, keyOf = (_,a) => a;
  const gyro = 0, noop = () => {};
  const setSeason = noop, setWeather = noop, setTime = noop, view = noop, endFilm = noop;
  const ui = { show: noop }, env = { checkpoint: () => noop }, title = { show: noop, hide: noop };
  const film = { stop: noop, play: noop }, curtain = { show: noop, hide: () => queueMicrotask(stageDone) };
  const classes = new Set(), list = { add: (...ks) => ks.forEach(k=>classes.add(k)), remove: (...ks) => ks.forEach(k=>classes.delete(k)) };
  const document = { body: { classList: list } }, tripBar = { hidden: mode !== 'tour' };
  const road = { navigate(n) { this.current = n; } }, rewind = rewinder();
  const original = mode === 'fresh' || mode === 'home' ? null : { progress: 150, index: 1, ringTarget: 10 };
  const stops = [];
  const game = {
    progress, content, prepareSave() { return this.progress; }, init(p) { this.progress = p; this.previous = car.km; }, screen: { caption: noop },
  };
  const trip = mode === 'tour' ? { route: original, time: 321, moving: true } : null;
  const done = Promise.withResolvers(), pending = Promise.withResolvers(), requested = Promise.withResolvers(), stages = [];
  let intro, auto, nav = original, tripRun = trip, visited = new Uint8Array([2,0,1]), homeCar = 'D', id = from;
  let saves = 0;
  const car = { x: start.x, y: start.y, heading: 1.23, km: 546.23, speed: 19, customize(v) { this.setup = v; }, settle(x,y,h,v) { this.speed=v; } };
  function save() { saves++; done.resolve(); }
  function putOpening(x,y,heading) { Object.assign(car, { x,y,heading,speed:0 }); rewind.clear(); }
  function place(q) { putOpening(q.x,q.y,Math.atan2(q.s.dx,q.s.dy)); }
  async function switchCar(what) {
    stops.push(what);
    if (mode === 'pending' && what === 'super') { requested.resolve(); await pending.promise; }
    id = what;
  }
  function stageDone() {
    if (!intro) return;
    if (!intro.driving) { intro.step(1/60, { gas: 1 }); return; }
    stages.push(id);
    car.km += 15;
    if (game.progress.ring) game.progress.ring.km += 15;
    visited[0] = 9;
    if (mode === 'driving') intro.skip();
    else for (let i=0; i<2400; i++) intro.step(1/60, { gas: 1 });
  }
  ${code('setNav')}
  ${code('openingShow')}
  openingShow();
  const suspended = [tripRun, nav];
  if (mode === 'immediate') intro.skip();
  if (mode === 'pending') requested.promise.then(() => { intro.skip(); pending.resolve(); });
  return done.promise.then(() => ({ car, nav, id, game, tripRun, trip, tripBar, original, suspended, visited, stages, stops, saves, classes, road }));
`, ['f']);

async function run(mode) {
  const first = mode === 'fresh', from = mode === 'same' || first ? 'super' : 'rx7';
  const progress = newProgress();
  if (!first) {
    progress.intro = 5;
    if (mode !== 'borrowed') progress.owned.push(from);
    progress.setup[from] = { stripe: 3, power: 2 };
    progress.ring = { km: 725.2, mask: 511, dir: 1, last: 8, road: [-1, 3], verified: 2720 };
  }
  const r = await fixture({ roads, content, airport, project, snapRoad, opening, rewinder, start, progress, mode, id: from });
  assert.equal(r.saves, 1);
  assert.deepEqual(r.suspended, [null, null]);
  assert.equal(r.nav, r.original);
  assert.equal(r.road.current, r.original);
  assert.deepEqual(Array.from(r.visited), [2,0,1]);
  assert.equal(r.tripRun, r.trip);
  assert.equal(r.tripBar.hidden, !r.trip);
  assert.equal(r.classes.has('touring'), !!r.trip);
  assert.ok(!r.classes.has('opening'));
  assert.equal(r.car.speed, 0);
  if (first) {
    assert.equal(r.id, 'D');
    assert.equal(r.car.x, landing.x);
    assert.equal(r.car.y, landing.y);
    const [x, y] = roads.ahead(landing, 1, 10);
    assert.equal(r.car.heading, Math.atan2(x - landing.x, y - landing.y), '提车时车头应指向前方车道');
    assert.equal(r.game.progress.intro, 3);
    assert.equal(r.game.progress.ring, null);
  } else {
    assert.equal(r.id, from);
    assert.deepEqual([r.car.x, r.car.y, r.car.heading], [start.x, start.y, 1.23]);
    assert.equal(r.car.km, 546.23);
    assert.equal(r.game.previous, r.car.km);
    assert.equal(r.game.progress.ring.km, 725.2);
    assert.deepEqual(r.car.setup, mode === 'borrowed' ? undefined : progress.setup[from]);
    assert.equal(r.game.progress.intro, 5);
    if (r.original) assert.equal(r.nav.progress, 150);
    if (r.trip) assert.equal(r.tripRun.time, 321);
  }
  const skips = ['pending', 'immediate', 'driving'];
  if (!skips.includes(mode)) assert.deepEqual(r.stages, ['super', 'awd', 'box']);
  console.log(mode, r.stops.join(' → '), '通过');
}
await Promise.all(['fresh', 'home', 'driving', 'immediate', 'pending', 'same', 'borrowed', 'tour'].map(run));
