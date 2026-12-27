// node --expose-gc tools/drive/long-check.mjs [all|first|race|tuned|wild] [每类秒数，默认 1800]
// 读真实岛屿和车库。固定 60 Hz 驾驶、赛事 30 Hz，不画 WebGL，不把 Node 计算耗时换算成手机帧率。
import assert from 'node:assert/strict';
import { performance as timer } from 'node:perf_hooks';
import { world, motion, STEP, events, Race, nav, buildCourse, coursePoint, pilot, project } from './island.mjs';
import { deviceFixture } from './input-fixture.mjs';
import { rewinder } from '../../src/game/rewind.js';
import { fresh } from '../../src/settings.js';

const routes = {
  first: ['airport','road-01','road-02','road-03'],
  race: ['road-01','road-06','road-10','road-04'],
  tuned: ['road-12','road-09','road-08','road-02'],
  wild: ['cross-01','cross-05','cross-10','cross-08'],
};
const models = {
  first: ['D'], race: ['D','C','m3','open'],
  tuned: ['rx7','turbo','m3','a45'], wild: ['wrangler','f150','raid','baja'],
};
const seconds = Number(process.argv[3] || 1800);
assert(Number.isFinite(seconds) && seconds > 0);
const ids = process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2]] : Object.keys(routes);
const island = await world(), { ground, roads } = island;
// 与 play-lib 一致，加载实心石体，不借景点的净空区减少数量。
const { rockGround } = await import('../../src/world/rocks.js');
rockGround(ground, () => false);
const settings = fresh(), tape = rewinder(), combo = { restore() {} };
const device = deviceFixture({ now: () => timer.now(), settings, act() {}, driving: () => true });
const { input, win, pad, pads, press, release, touch, deck, button } = device;
pads[0] = pad;
function focusCycle() {
  input.poll(timer.now());
  pad.axes[0] = .78;
  button('RT', .88);
  press('KeyW');
  touch(deck, 'down', 3, 750, 326);
  input.poll(timer.now());
  assert(input.read().gas > .4);
  win.emit('blur');
  input.poll(timer.now());
  assert(!input.read().enabled);
  release('KeyW');
  touch(deck, 'up', 3);
  win.emit('focus');
  input.poll(timer.now());
  assert(input.read().enabled && !input.read().gas && !input.read().steer && !input.rewinding);
  pad.axes[0] = 0;
  button('RT', 0); input.poll(timer.now());
  button('RT', .8); input.poll(timer.now());
  const back = input.read();
  assert(back.gas > .75 && !back.hand && !back.brake);
  button('RT', 0); input.poll(timer.now());
  assert(!input.read().gas);
  return back;
}
function verify(car, route) {
  assert(Number.isFinite(car.x + car.y + car.h + car.speed + car.steer + car.heading + car.pitch + car.roll +
    car.core.tel.rpm + car.core.tel.vLat + route.progress + car.km), car.id + ' 车身或路线');
  assert(route.parts[route.index] && route.progress >= -.01 && route.progress <= route.length + .01);
  for (const w of car.core.wheels) assert(Number.isFinite(w.x + w.omega + w.load), '车轮');
}
function replay(car, race, route, count) {
  assert(tape.ready && tape.start(car, race, combo, route));
  const hz = [12, 30, 60, 144][count % 4];
  let i = 0;
  do {
    assert(++i <= 3 * hz, '松开倒带后仍未恢复驾驶');
  } while (!tape.play(1 / hz, count % 2 && i < hz * 1.8, car, race));
  const { x, y, h, heading } = car, back = tape.back;
  tape.finish(car, race, combo);
  assert(back >= 2.49 && !tape.on && Math.hypot(x - car.x, y - car.y, h - car.h) < .001);
  assert(Math.cos(heading - car.heading) > .9999);
  if (race) assert(race.rewound && race.phase === 'running');
}
function tune(mode) {
  return { power: 3, brakes: 3, light: 3, tyres: 3, lift: 3, gearbox: 3,
    tune: { psi: mode, bias: -mode, lock: mode, stiff: mode, ratio: mode, tail: -mode } };
}
const MB = n => +(n / 1048576).toFixed(2), round = n => +n.toFixed(3);
for (const kind of ids) {
  assert(routes[kind]);
  let steps = 0, stages = 0, results = 0, resets = 0, rewinds = 0, focus = 0, stalls = 0;
  let rockPeak = 0, speed = 0, km = 0, paused = 0, splashes = 0, air = 0, crashed = 0;
  let car, wet = 0, loaded = 0, switches = 0, rescues = 0, repeats = 0;
  const distances = new Map();
  const climate = { wet: () => wet, winter: () => false };
  const heaps = [], cpu = process.cpuUsage(), start = timer.now();
  const total = Math.ceil(seconds / STEP);
  while (steps < total) {
    const i = stages++, tag = routes[kind][i % routes[kind].length], id = models[kind][i % models[kind].length];
    const e = events.events.find(e => e.id === tag);
    const route = e ? buildCourse(roads, e) : nav.trip(roads, [
      nav.snapRoad(roads, ...project(63.99716399, -22.62475587)), nav.snapRoad(roads, ...events.events[0].start)]);
    const racing = kind === 'race', wild = kind === 'wild', tuned = kind === 'tuned';
    const race = racing ? new Race(e, route, e.class, 'normal', null, id) : null;
    if (race) race.phase = 'running';
    wet = +!!(i % 2 && (tuned || wild));
    // 新手全程驾驶同一台车，移动场景后也复用内核。其余三组每个赛段换不同的车。
    if (car?.id !== id) {
      if (car) switches++;
      car = motion(ground, id, { climate });
    }
    const mileage = car.km;
    car.settings = settings;
    settings.assist = tuned ? ['normal','easy','sport','raw'][i % 4] : 'easy';
    if (tuned) car.build(tune(i % 2 ? 5 : -5));
    const p = race ? race.auto.pose : coursePoint(route, 0);
    let fx = p.x, fy = p.y, still = 0;
    await island.focus(fx, fy);
    tape.clear();
    input.reset();
    car.reset(fx, fy, Math.atan2(p.ux, p.uy));
    assert(!tape.ready && !tape.back && !tape.on && !car.speed && !car.water && !input.rewinding);
    assert(car.km === mileage && !car.core.controls.throttle && !car.core.controls.brake &&
      !car.driver.st.reverse && !car.driver.st.wait && !car.steer && !car.core.powertrain.st.shiftT);
    const limit = (racing ? 420 : 180) / STEP, startStep = steps, phase = rewinds % 4;
    // 前面若提前几步抵达终点，最后不足一秒的尾数在本段跑完，不另开一段。
    const budget = total - steps <= limit + 60 ? total - steps : limit;
    for (let n = 0; steps < total && n < budget; n++) {
      if (!race && route.progress >= route.length - 12 && steps + 60 < total) break;
      if (race?.phase === 'result') { results++; break; }
      if (Math.hypot(car.x - fx, car.y - fy) > 205) {
        fx = car.x; fy = car.y;
        await island.focus(fx, fy);
      }
      if (n % 2700 === 1350 && tape.ready) replay(car, race, route, rewinds++);
      if (n === 90 / STEP) {
        if (race) race.rescue(car);
        else {
          const q = coursePoint(route, route.progress);
          car.reset(q.x, q.y, Math.atan2(q.ux, q.uy));
        }
        tape.clear(); input.discard();
        resets++;
        assert(!tape.ready && !car.speed && !car.water);
      }
      const frame = n % 1680 === 615;
      const cmd = frame ? focusCycle() : pilot(car, route);
      if (frame) focus++;
      if (wild && !frame && car.speed > 10) {
        cmd.gas = 0;
        cmd.brake = Math.max(cmd.brake, Math.min(.55, .4 * (car.speed - 10)));
      }
      const splashed = car.splashes, hits = car.collisions, recovered = car.recoveries;
      car.mark();
      car.step(STEP, cmd);
      rockPeak = Math.max(rockPeak, car.set.posts.length);
      splashes += Math.max(0, car.splashes - splashed);
      rescues += Math.max(0, car.recoveries - recovered);
      crashed += Math.max(0, car.collisions - hits);
      if (race && n % 2) race.step(STEP * 2, car);
      if (!race) nav.follow(route, car.x, car.y);
      if (!race || race.phase === 'running') tape.record(STEP, car, race, combo, route);
      car.beginView((n % 8) / 8);
      car.endView();
      verify(car, route);
      steps++;
      speed = Math.max(speed, Math.abs(car.speed));
      if (car.air) air++;
      if (Math.abs(car.speed) < .35) still++;
      else still = 0;
      paused = Math.max(still, paused);
      if (still > 420) { stalls++; break; }
    }
    assert(steps > startStep, tag + ' 赛段没有推进');
    const duration = steps - startStep;
    if (!racing && duration > 120 / STEP) {
      // 同一辆车、同一路段、同一倒放采样率和步数应得到相同结果。
      const key = [id, tag, duration, phase].join('/');
      if (distances.has(key)) {
        assert(Math.abs(distances.get(key) - route.progress) < .5, key + ' 再次传送后，进度偏差超过半米');
        repeats++;
      }
      distances.set(key, route.progress);
      if (tuned && tag === 'road-08') assert(route.progress > (duration * STEP) * 18, '改装 M3 代驾持续打滑');
    }
    km += car.km - mileage;
    loaded = Math.max(loaded, island.geo.loaded.size);
    global.gc?.();
    heaps.push(MB(process.memoryUsage().heapUsed));
    console.log(kind, id, tag, Math.round(steps * STEP), Math.round(route.progress), '米', '累计卡停', stalls, 'JS MB', heaps.at(-1));
  }
  const used = process.cpuUsage(cpu);
  const report = { kind, seconds: round(steps * STEP), steps, stages, switches, resets, rewinds, focus, results, repeats, rescues,
    km: round(km), kph: round(speed * 3.6), air, splashes, crashes: crashed, longestStop: round(paused * STEP), stalls,
    secondsCPU: round((used.user + used.system) / 1e6), secondsWall: round((timer.now() - start) / 1000),
    heapMB: heaps, rockPeak, loaded, tileFailures: island.geo.failed.size };
  console.log(JSON.stringify(report));
  assert(!report.tileFailures && steps === total && !stalls);
  if (seconds >= 120) assert(rewinds && focus && resets);
  if (seconds >= 600 && kind === 'race') assert(results);
}
