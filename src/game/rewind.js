// 倒带：每 0.1 秒记一格，留最近 30 秒。车、对手、计时和连段一起倒回去。
const EVERY = 0.1, KEEP = 300, RATE = 3.2;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const mix = (a, b, k) => a + (b - a) * k;
const carKeys = ['x', 'y', 'h', 'pitch', 'roll', 'steer', 'speed', 'vx', 'vy', 'vz'];
const raceKeys = ['elapsed', 'next', 'missed', 'rank', 'brightness', 'score', 'rival', 'barrier', 'closesAt', 'flow', 'lavaFill', 'lavaFront', 'stormWidth', 'stormDensity', 'sunAltitude', 'lastProgress', 'closing', 'cut'];
const rivalKeys = ['meters', 'speed', 'lane', 'targetLane', 'finish', 'stopped', 'loose', 'yield', 'maxStopped', 'blocked', 'out'];
const pick = (from, keys) => { const o = {}; for (const k of keys) o[k] = from[k]; return o; };
export function rewinder() {
  let tape = [], clock = 0, at = 0, head = 0, on = false, least = 0;
  function record(dt, car, race, combo, route) {
    clock += dt;
    if (tape.length && clock - tape[tape.length - 1].t < EVERY) return;
    const f = { t: clock, car: pick(car, carKeys), heading: car.heading, combo: pick(combo, ['points', 'multiplier', 'timer', 'kind', 'interval', 'epoch']) };
    if (race) {
      f.race = pick(race, raceKeys);
      f.trace = race.trace.points.length;
      f.route = [race.course.progress, race.course.index];
      f.ai = race.ai.map((d) => ({ ...pick(d, rivalKeys), pose: { x: d.pose.x, y: d.pose.y, ux: d.pose.ux, uy: d.pose.uy, half: d.pose.half, index: d.pose.index } }));
    } else if (route) f.route = [route.progress, route.index, route];
    tape.push(f);
    if (tape.length > KEEP) tape.shift();
  }
  // 播放头落在哪两格之间。
  function frame() {
    let i = tape.length - 2;
    while (i > 0 && tape[i].t > at) i--;
    const a = tape[Math.max(0, i)], b = tape[Math.max(0, i) + 1] || a;
    return [a, b, b.t > a.t ? Math.max(0, Math.min(1, (at - a.t) / (b.t - a.t))) : 0];
  }
  function apply(car, race) {
    const [a, b, k] = frame();
    for (const key of carKeys) car[key] = mix(a.car[key], b.car[key], k);
    car.heading = a.heading + wrap(b.heading - a.heading) * k;
    if (race && a.ai) {
      race.elapsed = mix(a.race.elapsed, b.race.elapsed, k);
      race.rank = a.race.rank;
      race.rival = mix(a.race.rival, b.race.rival, k);
      race.course.progress = mix(a.route[0], b.route[0], k);
      race.ai.forEach((d, i) => {
        const p = a.ai[i], q = b.ai[i];
        d.meters = mix(p.meters, q.meters, k);
        d.finish = p.finish;
        d.out = p.out;
        for (const key of ['x', 'y', 'ux', 'uy']) d.pose[key] = mix(p.pose[key], q.pose[key], k);
      });
    }
    return a;
  }
  return {
    record,
    clear() { tape = []; clock = 0; on = false; },
    get on() { return on; },
    get ready() { return tape.length > 8; },
    /** 已经倒回了几秒、还能倒几秒。 */
    get back() { return head - at; },
    get left() { return at - (tape[0]?.t || 0); },
    start() {
      if (on || tape.length < 8) return false;
      on = true;
      head = at = tape[tape.length - 1].t;
      least = 2.5;
      return true;
    },
    /** 每帧一次。held 松开且至少倒了 2.5 秒就停；返回 true 表示停下来了。 */
    play(dt, held, car, race) {
      at = Math.max(tape[0].t, at - dt * RATE * (head - at < 0.6 ? 0.55 : 1));
      apply(car, race);
      return at <= tape[0].t || (!held && head - at >= least);
    },
    /** 从停下的地方接着开。 */
    finish(car, race, combo) {
      const a = apply(car, race), { x, y, heading, speed, vx, vy } = car;
      on = false;
      tape.length = tape.indexOf(a) + 1;
      clock = a.t;
      car.set = null;
      car.settle(x, y, heading, Math.abs(speed));
      car.vx = vx;
      car.vy = vy;
      car.bank = [x, y, heading];
      car.impact = car.stall = car.flipTime = 0;
      if (race && a.race) {
        Object.assign(race, a.race);
        race.trace.points.length = Math.min(race.trace.points.length, a.trace);
        [race.course.progress, race.course.index] = a.route;
        race.ai.forEach((d, i) => { const { pose, ...rest } = a.ai[i]; Object.assign(d, rest); Object.assign(d.pose, pose); });
        race.prev = null;
        race.aim();
        race.rewound = true;
      } else if (a.route) [a.route[2].progress, a.route[2].index] = a.route;
      combo.restore(a.combo);
    },
  };
}
