// An AI driver. It follows a path and drives through the same driver layer a
// player does (steer / throttle / brake), so it has the car's real limits and the
// same assists, and loses grip and time the way a player would.
//
//   steering   aims at a point ahead on the line it wants (pure pursuit)
//   speed      from a profile of what each corner allows and where to brake for it
//   traffic    moves over for a car ahead and passes on the side with room; with
//              no room it sits behind
//   stuck      backs up and tries again
//
// skill is how much of the car it uses, 0.6 (cautious) to 1; pace scales its target
// speed from outside (a game's catch-up logic, or createCatchUp in catch-up.js).
// The rest make it drive more like a person (all off unless given; AI_LEVELS has sets):
//   reaction      s it takes to go when the lights go out (wait() while they are on)
//   brakeScatter  m: each corner it brakes a little earlier or later than the last time
//   lineScatter   m: and takes it a little to one side of its line
//   mistakes      chance at each braking point of getting the corner wrong: in too fast
//                 and running wide, or on the brakes much too soon
//   lineUse       0..1 of the racing line it is given it follows (the rest is the middle
//                 of the road): a novice does not use the whole road
//   trail         0..1 how it brakes into a corner: 0 all the braking done in a straight
//                 line before turning in; 1 braking on into the turn, letting the brake
//                 off as the cornering grows (the tyres' grip shared between the two)
//   racecraft     0..1 how it races: over 0 it sits in the slipstream of a car ahead on its
//                 line, then pulls out to the inside of the next corner and stays that side
//                 until by (from 0.7 it waits for the corner or the car's braking); from 0.5
//                 it covers the inside before a corner when a car is close behind (one move,
//                 never across a car alongside)
import { createDriver, applyLevel } from './driver.js';
import { createTracker } from './path.js';
import { GRAVITY } from './vehicle.js';

const PREVIEW = 0.25; // s ahead the speed target is also read at
const CORNER = 0.9; // share of the tyres' grip a driver of skill 1 plans a corner at
const SPARE = 1.1; // and how much more than planned it will use getting back to its line
const ALONGSIDE = 2.3; // m between the centres of two cars side by side that it keeps at least
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const random = (seed) => { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/**
 * AI difficulty: skill, pace, the spread of skill across a field, reaction at the start (s)
 * and mistakes (chance per braking point). Easy to hard are 纽博格林's skill and pace; the
 * reactions are a club driver's to a pro's at the lights (about 0.5 to 0.2 s).
 */
// The scatter in braking points (a club driver's metres to a pro's one) is an estimate,
// for a test drive to settle, as are the rest past skill and pace.
export const AI_LEVELS = {
  easy: { label: '新手', skill: 0.7, pace: 0.9, spread: 0.02, reaction: 0.55, brakeScatter: 6, lineScatter: 0.8, mistakes: 0.06, lineUse: 0.5, trail: 0, racecraft: 0 },
  normal: { label: '普通', skill: 0.84, pace: 0.97, spread: 0.02, reaction: 0.4, brakeScatter: 3.5, lineScatter: 0.5, mistakes: 0.025, lineUse: 0.75, trail: 0.4, racecraft: 0.4 },
  hard: { label: '困难', skill: 0.95, pace: 1, spread: 0.02, reaction: 0.28, brakeScatter: 3, lineScatter: 0.3, mistakes: 0.008, lineUse: 0.95, trail: 0.85, racecraft: 0.8 },
  pro: { label: '高手', skill: 1, pace: 1, spread: 0.01, reaction: 0.2, brakeScatter: 2, lineScatter: 0.2, mistakes: 0, lineUse: 1, trail: 1, racecraft: 1 },
};
const LEVEL_KEYS = ['pace', 'reaction', 'brakeScatter', 'lineScatter', 'mistakes', 'lineUse', 'trail', 'racecraft'];

/** createRival options for the i-th of n rivals at a level: the best first, a little apart. */
export function rivalOptions(level, i = 0, n = 1) {
  const L = AI_LEVELS[level] || AI_LEVELS.normal;
  const out = { skill: clamp(L.skill + L.spread * ((n - 1) / 2 - i), 0.5, 1), seed: i + 1 };
  for (const k of LEVEL_KEYS) out[k] = L[k];
  return out;
}
const TURN = 1 / 150; // curvature (1/m) that counts as a corner, for which side is its inside

/**
 * @param {object} car  from createVehicle
 * @param {object} path from createPath
 * @param {{ skill?: number, line?: number | ((s: number) => number), grip?: number, level?: string, driver?: object }} [options]
 *   line: where across the road it likes to be, m left of centre, or a function of the distance
 *   along the path (a racing line, e.g. path.racingLine(room); its speeds are then planned along it); grip: the road's surface grip (1 tarmac);
 *   driver: the car's own driver layer, for an autopilot that shares the car with a player (it
 *   then keeps whatever assist level that driver was given, and level is not used);
 *   heights: road height at each sample of the path, m (optional, 0.8.0): plans crests, dips and
 *   grades (path.profile limits.y); crest: share of g it lets the car go light over a crest
 *   (limits.crest; absent: only the grip it loses there)
 */
export function createRival(car, path, options = {}) {
  const o = Object.assign({ skill: 0.9, line: 0, grip: 1, level: 'normal', lookahead: 4, lookaheadTime: 0.4, margin: 1.3, pace: 1, reaction: 0, mistakes: 0, seed: 1,
    brakeScatter: 0, lineScatter: 0, lineUse: 1, trail: undefined, racecraft: 0 }, options);
  const rand = random(o.seed);
  const spec = car.spec;
  const driver = o.driver || createDriver(car);
  if (!o.driver) {
    applyLevel(car, driver, o.level);
    // Pure pursuit plans its own turn-in and speed. The axle slip limit still applies.
    Object.assign(driver.options, { lift: 0, turnIn: 0, steerSpeedDecay: 0.15, handbrakeSlide: 0 });
  }
  const given = typeof o.line === 'function' ? (o.lineUse === 1 ? o.line : (s) => o.line(s) * o.lineUse) : null;
  const lineAt = given || (() => o.line);
  const mu = spec.tire.mu * o.grip;
  const grip = o.skill * CORNER * mu * GRAVITY; // m/s^2 it corners at
  const down = (0.6 * spec.aero.downArea) / (spec.mass * GRAVITY); // and what downforce adds, per (m/s)^2
  const brake = o.skill * 0.8 * Math.min(mu, spec.brakes.maxG) * GRAVITY;
  // On a racing line the speeds come from that line's own corners, which are wider than the road's.
  const limits = o.trail === undefined ? { lateral: grip, brake, down } : { lateral: grip, brake, down, trail: o.trail };
  // hills (optional): heights along the path and how far over a crest it lets the car go light
  if (o.heights) { limits.y = o.heights; if (o.crest !== undefined) limits.crest = o.crest; }
  const speeds = path.profile(limits, given);
  const tracker = createTracker(path, car);
  const input = { steerAngle: 0, throttle: 0, brake: 0, handbrake: 0 };
  const aim = { x: 0, z: 0, tx: 0, tz: 1, k: 0 };
  // want: the offset it is aiming at now; dev: how far traffic has it off its own line
  // err, wide, errT: a mistake under way (speed factor, m off to the outside, s left); go: s before it moves off
  // early, side, sideTo: this corner's scatter (m its braking point is early, m off its line now and wanted);
  // cover: the side it is defending this corner (0 none)
  const st = { want: lineAt(0), dev: 0, stuck: 0, backing: 0, target: 0, braking: false, err: 1, wide: 0, errT: 0, go: 0, early: 0, side: 0, sideTo: 0, cover: 0, held: 0, cap: Infinity, plan: 0, pass: 0, passT: 0, passing: null, passGap: 0 };
  // a normal draw, kept within 2.5 sigma
  const gauss = () => clamp(Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand()), -2.5, 2.5);
  const at = (s) => { let u = Math.round(s / path.ds); return path.closed ? ((u % path.n) + path.n) % path.n : clamp(u, 0, path.n - 1); };
  // The next corner within reach: which way (+1 left) and how far, or dir 0.
  const turn = { dir: 0, dist: 0 };
  const turnAhead = (s, reach) => {
    turn.dir = 0;
    for (let d = 0; d <= reach; d += path.ds) {
      const c = path.k[at(s + d)];
      if (c > TURN || c < -TURN) { turn.dir = c > 0 ? 1 : -1; turn.dist = d; break; }
    }
    return turn;
  };
  const held = { steerAngle: 0, throttle: 0, brake: 0, handbrake: 1 };
  // How far it will go either side of the centre at a distance: the road's edges there less the margin.
  const ed = { left: 0, right: 0 };
  const roomAt = (s, out) => { path.edges(s, ed); out.hi = ed.left - o.margin; out.lo = o.margin - ed.right; if (out.lo > out.hi) out.lo = out.hi = (out.lo + out.hi) / 2; return out; };
  const here = { lo: 0, hi: 0 }, there = { lo: 0, hi: 0 };
  const speedAt = (s) => {
    let u = s / path.ds;
    if (path.closed) u = ((u % path.n) + path.n) % path.n; else u = clamp(u, 0, path.n - 1);
    const i = Math.floor(u), j = path.closed ? (i + 1) % path.n : Math.min(i + 1, path.n - 1);
    return speeds[i] + (speeds[j] - speeds[i]) * (u - i);
  };

  const rival = {
    car, driver, tracker, input, st, speeds,
    options: o,
    pace: o.pace,
    /** The most pace it can be given and still corner inside the tyres (0.97 of their grip). */
    get safePace() { return Math.sqrt(0.97 / (o.skill * CORNER)); },
    limit: Infinity, // m/s it will not go above, whatever the road allows
    /** Back on the path at distance s, across by offset, standing or at a speed. */
    place(s, offset = 0, speed = 0) {
      path.at(s, aim);
      car.reset({ x: aim.x + aim.tz * offset, z: aim.z - aim.tx * offset, heading: Math.atan2(aim.tx, aim.tz), speed });
      driver.reset();
      tracker.reset();
      Object.assign(st, { want: offset, dev: offset - lineAt(s), stuck: 0, backing: 0, braking: false, err: 1, wide: 0, errT: 0, go: 0, early: 0, side: 0, sideTo: 0, cover: 0, held: 0, cap: Infinity, plan: 0, pass: 0, passT: 0, passing: null, passGap: 0 });
    },
    /** One step. field: the trackers of every car on the path, its own included. */
    update(dt, field) {
      if (st.go > 0) { st.go -= dt; rival.wait(dt, field, true); return; }
      rival.think(dt, field);
      driver.update(dt, input);
    },
    /**
     * One step on the grid with the lights on: pointed down its line, handbrake on. Once
     * they are out, update() waits its reaction before it goes.
     */
    wait(dt, field, going) {
      rival.think(dt, field);
      st.stuck = st.backing = 0;
      held.steerAngle = input.steerAngle;
      driver.update(dt, held);
      if (!going) st.go = o.reaction > 0 ? o.reaction * (0.8 + 0.4 * rand()) : 0;
    },
    /**
     * The same without acting on it: leaves what it wants in rival.input, for a caller that
     * has a say too (a player's brake over an autopilot) and then calls driver.update itself.
     */
    think(dt, field) {
      tracker.update();
      const v = car.tel.speed;
      // --- where to be across the road, and whether someone ahead sets the speed ---
      if (st.side !== st.sideTo) st.side += clamp(st.sideTo - st.side, -0.6 * dt, 0.6 * dt);
      const line = lineAt(tracker.s) + st.side;
      roomAt(tracker.s, here);
      let want = line, cap = Infinity, floor = -Infinity, ceil = Infinity, threat = false, blocked = false;
      const craft = o.racecraft > 0;
      if (craft) turnAhead(tracker.s, 250);
      if (field) {
        for (let i = 0; i < field.length; i++) {
          const other = field[i];
          if (other === tracker) continue;
          let gap = other.total - tracker.total;
          if (path.closed) gap -= path.length * Math.round(gap / path.length);
          const side = other.offset - tracker.offset;
          // Racing: whether the other car is on this one's line where it is (the line crosses
          // the road, so two cars 30 m apart on it are far apart across the road).
          const onLine = craft && Math.abs(other.offset - lineAt(other.s) - st.side) < 2.2;
          // close behind on its line: a car that may try the inside
          if (o.racecraft >= 0.5 && gap < -3 && gap > -20 && onLine) threat = true;
          if (gap < -5 || gap > 10 + Math.max(0, v) * 0.9) continue;
          // side by side (overlapping end to end, this one a little behind included): it does not move
          // over onto the other, whatever its line or a car ahead would have it do
          if (gap < 5 && Math.abs(side) < 3.5) {
            if (side < 0) floor = Math.max(floor, other.offset + ALONGSIDE);
            else ceil = Math.min(ceil, other.offset - ALONGSIDE);
          }
          const left = other.offset + 2.5, right = other.offset - 2.5;
          if (craft) {
            // a pass under way: to that side of the car until it is by (floor / ceil keep it off)
            if (st.pass && other === st.passing) {
              st.passGap = gap;
              // no room on that side any more (the road narrows, the car ahead moved over): give it up
              if (gap > 0 && (st.pass > 0 ? left > here.hi + 0.3 : right < here.lo - 0.3)) st.passT = 0;
              else if (gap > -4) want = st.pass > 0 ? Math.min(left, here.hi) : Math.max(right, here.lo);
            }
            // Ahead and in the way: held up (it could go faster), it sits on its line in the car's
            // wake; then out to the inside of the next corner. A good racer (racecraft 0.7 and
            // up) waits for the end of the straight, where the tow has given it the most speed,
            // or for a car close enough under braking to dive past; others go as soon as held up.
            if (gap <= 0 || !(onLine || (gap < 12 && Math.abs(side) < 2.2))) continue;
            blocked = true;
            const leftOk = left <= here.hi, rightOk = right >= here.lo;
            const late = o.racecraft >= 0.7 && st.held < 6 && !(turn.dir && turn.dist < Math.max(50, 3 * v)) && !(st.braking && gap < 8);
            if (!st.pass && st.held > 0.5 && gap < 10 && !late) {
              // committed to a pass, on one side, until it is by or it is no use (st.passT)
              if (turn.dir > 0 ? leftOk : turn.dir < 0 ? !rightOk && leftOk : leftOk && (!rightOk || side <= 0)) st.pass = 1;
              else if (rightOk) st.pass = -1;
              if (st.pass) { st.passT = 6; st.passing = other; st.passGap = gap; want = st.pass > 0 ? left : right; }
            }
          } else {
            if (gap < -3 || Math.abs(side) > 3) continue;
            const goLeft = left <= here.hi && (right < here.lo || side <= 0);
            if (goLeft) want = left;
            else if (right >= here.lo) want = right;
          }
          // nose to tail and not yet clear to the side: no faster than the car ahead
          if (gap > 0 && Math.abs(side) < (craft ? 2.1 : 2)) {
            const clear = gap - 6.5;
            // (racing: the car ahead keeps going while this one slows, and it can brake as hard;
            // what has to go within the gap is only the difference in speed)
            cap = Math.min(cap, clear > 0 ? (craft ? other.speed + Math.sqrt(brake * clear) : Math.sqrt(other.speed * other.speed + brake * clear)) : Math.max(3, other.speed + clear));
          }
        }
      }
      // held: s it has been kept from its own speed by a car in the way
      st.held = blocked && st.cap < st.plan - 0.3 && st.cap < v + 1 ? st.held + dt : blocked ? Math.max(0, st.held - dt) : 0;
      if (st.pass) {
        st.passT -= dt;
        // by, dropped back, or taking too long: back to its line
        if (st.passT <= 0 || st.passGap < -4 || st.passGap > 16) { st.pass = 0; st.held = 0; st.passing = null; }
      }
      // Defending: a car close behind and a corner coming, nothing ahead to pass: one move to
      // cover the inside, kept until the corner. Never across a car alongside (floor / ceil).
      if (threat && want === line && turn.dir && (st.braking || turn.dist < Math.max(60, 2.5 * v))) {
        if (!st.cover) st.cover = turn.dir;
        const inside = st.cover > 0 ? here.hi - 0.3 : here.lo + 0.3;
        want = line + (inside - line) * 0.6 * o.racecraft;
      } else if (!threat || !turn.dir) st.cover = 0;
      // Traffic moves it off its line gradually; the line itself is followed where it will be.
      st.dev += (clamp(want + st.wide, here.lo, here.hi) - line - st.dev) * Math.min(1, dt * 1.8);

      // --- steering: toward a point ahead on that line ---
      const ahead = o.lookahead + o.lookaheadTime * Math.max(v, 0);
      roomAt(tracker.s + ahead, there);
      st.want = clamp(lineAt(tracker.s + ahead) + st.side + st.dev, there.lo, there.hi);
      { const lo = Math.max(there.lo, floor), hi = Math.min(there.hi, ceil); if (lo <= hi) st.want = clamp(st.want, lo, hi); }
      path.at(tracker.s + ahead, aim);
      // An open stage runs through the finish along its final tangent.
      if (!path.closed && tracker.s + ahead > path.length) {
        const beyond = tracker.s + ahead - path.length;
        aim.x += aim.tx * beyond;
        aim.z += aim.tz * beyond;
      }
      const dx = aim.x + aim.tz * st.want - car.body.x, dz = aim.z - aim.tx * st.want - car.body.z;
      let off = Math.atan2(dx, dz) - car.tel.heading;
      off = Math.atan2(Math.sin(off), Math.cos(off));
      const distance = Math.hypot(dx, dz);
      input.steerAngle = distance > 1e-6 ? Math.atan(2 * spec.wheelbase * Math.sin(off) / distance) : 0;

      // --- speed ---
      // The profile where the car is and where it will be in a moment: a pedal takes
      // time to bite, and arriving a little fast is what runs a car wide.
      // And the arc from the way it is travelling now to that point: off its line,
      // getting back takes a tighter turn than the road's, and that turn has its own
      // speed. (Travelling, not pointing: a car at work points inside its own path.)
      const course = Math.atan2(dx, dz) - car.tel.heading - (v > 3 ? car.tel.beta : 0);
      const arc = distance > 1e-6 ? Math.abs(2 * Math.sin(course)) / distance : 0;
      const most = Math.sqrt((grip * SPARE) / Math.max(arc - grip * SPARE * down, grip / 1e4));
      // (early: this corner's braking point, read as the profile that much further on)
      const plan = Math.min(speedAt(tracker.s + st.early), speedAt(tracker.s + st.early + Math.max(v, 0) * PREVIEW)) * rival.pace;
      // a corner coming up: the planned speed a second and a half on well under this one
      const braking = speedAt(tracker.s + Math.max(v, 0) * 1.5) * rival.pace < v - 3;
      if (braking && !st.braking) {
        // A new corner: its own braking point and line, a little off the last one's.
        if (o.brakeScatter > 0) st.early = gauss() * o.brakeScatter;
        if (o.lineScatter > 0) st.sideTo = gauss() * o.lineScatter;
      }
      if (o.mistakes > 0) {
        // At a braking point, now and then: in too fast and wide, or on the brakes too soon.
        if (braking && !st.braking && st.errT <= 0 && rand() < o.mistakes) {
          const late = rand() < 0.4;
          st.err = late ? 1.03 + 0.15 * (1 - o.skill) : 0.85;
          st.wide = late ? -Math.sign(aim.k) * (1 + 2 * (1 - o.skill)) : 0;
          st.errT = late ? 3 : 2;
        }
        if (st.errT > 0) {
          st.errT -= dt;
          // braked too late: once in the corner, too fast for it, it has to scrub off speed there
          if (st.err > 1 && !braking && st.errT < 2.5) { st.err = 0.8; st.errT = Math.min(st.errT, 1.5); }
          if (st.errT <= 0) { st.err = 1; st.wide = 0; }
        }
      }
      st.braking = braking;
      const target = st.err === 1 ? Math.min(cap, most, rival.limit, plan)
        : Math.min(cap, most * Math.max(1, st.err), rival.limit, plan * st.err);
      st.target = target;
      st.cap = cap; // what traffic ahead allows (Infinity: nothing)
      st.plan = Math.min(most, plan); // and what it would do without it
      const err = target - v;
      // off the road or sliding: ease off until it is gathered up
      const out = tracker.offset > 0 ? tracker.offset - here.hi - o.margin : here.lo - o.margin - tracker.offset;
      const wide = clamp(out / 3, 0, 1);
      const loose = clamp((Math.abs(car.tel.beta) - 0.12) / 0.2, 0, 1);
      input.throttle = clamp(err * 0.5 + 0.12, 0, 1) * (1 - 0.6 * Math.max(wide, loose));
      input.brake = err < -0.5 ? clamp(-err * 0.5, 0, 1) : 0;
      if (input.brake > 0) input.throttle = 0;

      // --- stuck against something: back up, steering the other way, then go again ---
      if (st.backing > 0) {
        st.backing -= dt;
        input.throttle = 0;
        input.brake = 1;
        input.steerAngle = -input.steerAngle;
        if (st.backing <= 0) st.stuck = 0;
      } else {
        st.stuck = car.tel.groundSpeed < 1 && target > 3 ? st.stuck + dt : 0;
        if (st.stuck > 1.5) st.backing = 1.6;
      }
    },
  };
  return rival;
}
