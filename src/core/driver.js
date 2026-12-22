// Between the player's thumbs and the car: what makes on/off input drivable.
//
//   - steering moves at a limited rate, slower at speed, faster coming back;
//   - the front wheels are kept within reach of their grip peak: past it more lock
//     only scrubs, and keys or a swipe cannot feel that the way a hand on a wheel does;
//   - into a corner the fronts get their grip as the rears take theirs, so the car
//     turns onto its line once, and not past it and back;
//   - with the wheel let go the fronts turn toward the way the car is going, as
//     caster does on a real car, so a slide straightens rather than spins;
//   - with the wheel held and the tail further out than it is allowed, the fronts
//     are wound back and then onto opposite lock: the catch a driver would make;
//   - the handbrake pulled with the wheel turned is taken as meant: the tail is let
//     out (handbrakeSlide) and the rear wheels may spin, until it is back in line;
//   - the brake backs the car up once it has stopped.
//
// Anti-lock, traction control, stability control and the in-air assist live in the
// car (car.assist): they need the wheel loop's rate. LEVELS below sets both layers
// at once, as the driving difficulty a game offers.
//
// Input is { steer: -1..1 (right +), throttle: 0..1, brake: 0..1, handbrake: 0..1 }, and
// reverse: true/false when options.autoReverse is off. shift: +1 / -1 on the one input a
// gear is asked for, with options.gears 'manual' (the box then holds its gear until asked).
// steerAngle (rad, left +) requests a road-wheel angle directly, through the same rate and slip limits.
// analogSteer / analogThrottle / analogBrake: true when that axis comes from a thumb or stick and not
// from keys. The rates above are what turn a key into a hand on a wheel; an input that is
// already a position is followed at analogRate, or the car feels a beat behind the thumb.
// The set of assists follows Godot Easy Vehicle Physics (MIT, DAShoe1).

import {keyboardSteeringWeight,keyboardReturnAngle} from './recorded-steering.js';

export const ASSIST = {
  steerRate: 6, // full lock per second, standing
  steerReturn: 12, // the same, toward centre or across it
  steerSpeedDecay: 0.06, // both divided by (1 + speed * this)
  speedLock: 0.30, // the stick's full travel is the lock a corner at this speed can use, plus this much of slipLimit; 0: always the car's full lock. Needs slipLimit
  steerExponent: 1.3, // > 1 is gentler around the centre
  gamepadSteering: null, // optional raw-stick calibration; touch and keys use steerExponent
  rackMotion: null, // { turnRadS, returnRadS, rampSeconds }: the fronts turn no faster than this (roadResponse: 105 deg/s)
  holdSteeringSpeed: false, // a stick held one way keeps the lock range of the speed it was put over at
  manualHandbrakeSteer: false, // with the handbrake held the fronts are all the driver's, steered or not
  manualSlideRecovery: false, // after the handbrake, steering the other way is the driver's catch, not the assist's
  slipLimit: 0.85, // front slip angle allowed, in grip peaks; 0 turns the limiter off
  countersteer: 0.8, // 0..1 how far the fronts follow the car's travel with the wheel let go
  turnIn: 0.5, // front slip allowed ahead of the rear's, in grip peaks; 0: all of slipLimit at once
  settle: 0.4, // s of the tail's rate the fronts give way to (with turnIn)
  catch: 1, // 0..1 opposite lock put on when the tail is out past the tyres' peak (or car.assist.slide); needs slipLimit
  handbrakeSlide: 0.6, // rad the tail may go out to after the handbrake is pulled with the wheel turned, until it is back in line; 0: caught as any other slide
  handbrakeSave: 0, // 1: held too long, the handbrake is let off before the car spins (the easy level)
  handbrakeTurn: 0.4, // of the handbrake, pulled at speed with the wheel turned; 1: all of it
  lift: 0, // 0..1 of the throttle taken off with more lock asked for than the fronts can use; needs slipLimit. Off at every level: the pedal is the driver's
  assistFrom: 3, // m/s where the two above start
  assistFull: 12, // and are fully on
  analogRate: 30, // per second, for a steering or pedal input that is already a position
  throttleRate: 10, // per second
  brakeRate: 12,
  autoReverse: true, // false: input.reverse picks the direction (a gear lever)
  reverseWait: 0.3, // s on the brake at a stop before backing up
  autoHold: true, // holds the car still when nothing is pressed; false lets an idling engine creep it along
  hillHold: 0, // s the brakes stay on after the pedal is let up at a stop, while the throttle comes in
  gears: 'auto', // 'manual': the driver changes gear (input.shift); the clutch stays automatic
};

/**
 * Assist levels. car: the car's own assists; driver: this layer's, over ASSIST; grip: the tyres'
 * grip against the car's own (the easy level's help, 1 when not given).
 * 'normal' is what a car and a driver are created with; games put the player at 'easy' to start.
 */
export const LEVELS = {
  // 2026-12-07 the user's: the old easy level (esc 1, slipLimit 0.75, steerRate 5) turned worse than normal. This one is
  // 城市赛道's, test-driven there: tyres 1.2 × grip (grip: the player's car only, see applyLevel), the fronts free to
  // use their peak, quicker hands, more lock at speed and lock that opens up as the car slows. Games start here.
  easy: { label: '新手', grip: 1.2, car: { abs: true, tcs: true, wheelspin: 0, esc: 0.6, slide: 0, air: 1 }, driver: { slipLimit: 0.95, countersteer: 1, steerRate: 8, speedLock: 0.5, holdSteeringSpeed: false, handbrakeSave: 1, manualHandbrakeSteer: false, manualSlideRecovery: false } },
  normal: { label: '标准', car: { abs: true, tcs: true, wheelspin: 0, esc: 0.6, slide: 0, air: 0.5 }, driver: { manualHandbrakeSteer: true } },
  sport: { label: '进阶', car: { abs: true, tcs: false, wheelspin: 0, esc: 0, slide: 0, air: 0.2 }, driver: { slipLimit: 1.3, countersteer: 0.4, catch: 0, lift: 0, steerRate: 7, manualHandbrakeSteer: true, manualSlideRecovery: true } },
  raw: { label: '全关', car: { abs: false, tcs: false, wheelspin: 0, esc: 0, slide: 0, air: 0 }, driver: { slipLimit: 0, countersteer: 0, catch: 0, lift: 0, handbrakeTurn: 1, steerRate: 8, manualHandbrakeSteer: true, manualSlideRecovery: true } },
};

/**
 * Puts a car and its driver at an assist level. A feel preset (feel.js) can be
 * given: its driver settings sit under the level's, and its car settings on top.
 * A preset's car settings say how far the assists let the car go, not whether
 * they are on: that stays the level's. A preset's keep is what it holds at every level.
 */
export function applyLevel(car, driver, name, feel) {
  const level = LEVELS[name] || LEVELS.normal;
  Object.assign(car.assist, level.car, feel ? feel.car : null);
  Object.assign(driver.options, ASSIST, feel ? feel.assist : null, level.driver, feel ? feel.keep : null);
  car.assist.grip = level.grip ?? 1;
}

const CATCH_BAND = 0.6; // of the tyre's peak slip angle, from the catch starting to full opposite lock
const CATCH_LEAD = 0.12; // s it looks ahead along the rate the tail is going out at
const DRIFT_CALM = 0.4; // s
const HAND_SAVE = 0.8; // of handbrakeSlide
const HAND_GAS = 0.2; // of the handbrake more with the throttle flat
const HAND_LEAD = 0.25; // extra front slip in grip peaks while dragging the rear wheels
const HAND_RETURN = 3 / 60; // s to hand the fronts back from their actual angle
const DRIFT_OUT = 1.2; // s over which a slide that was meant stops being let go
const CENTRE_FROM = 0.7; // of the tyres' peak slip angle: the tail this far out is still a corner on grip
const CENTRE_LEAST = 0.25; // of it, always: what settles the car on a rough surface
const CENTRE_BAND = 0.6; // and this much further is a slide
const LIFT_BAND = 0.3; // of the tyre's peak slip angle asked for past the limit, to the throttle fully eased

/**
 * The angle the fronts are turned to with the wheel let go (left +): toward the way
 * the car is going, by as much as the tail is out further than a corner taken on grip
 * puts it. On grip the car straightens by itself, and steering it straight as well
 * swings the nose back past the line.
 */
export function centring(o, fade, tail, peak) {
  const out = clamp((Math.abs(tail) / peak - CENTRE_FROM) / CENTRE_BAND, 0, 1);
  return o.countersteer * fade * (CENTRE_LEAST + (1 - CENTRE_LEAST) * out * out * (3 - 2 * out)) * tail;
}

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
function smooth(x) {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}
function assistFade(speed, o) {
  if (speed <= o.assistFrom) return 0;
  if (speed >= o.assistFull) return 1;
  return smooth((speed - o.assistFrom) / (o.assistFull - o.assistFrom));
}
const toward = (x, to, step) => (to > x ? Math.min(to, x + step) : Math.max(to, x - step));

export function gamepadEcho(x, table) {
  const position = Math.min(1, Math.abs(x)) * (table.length - 1);
  const i = Math.min(Math.floor(position), table.length - 2);
  return Math.sign(x) * Math.round(table[i] + (position - i) * (table[i + 1] - table[i]));
}

function padSpan(speed, lock, points) {
  let fromSpeed = 0, fromAngle = lock;
  for (const [toSpeed, toAngle] of points) {
    if (speed <= toSpeed) return Math.min(lock, fromAngle + (toAngle - fromAngle) * (speed - fromSpeed) / (toSpeed - fromSpeed));
    fromSpeed = toSpeed;
    fromAngle = toAngle;
  }
  return Math.min(lock, fromAngle);
}

export function createDriver(car, options = {}) {
  const o = Object.assign({}, ASSIST, options);
  const { a, b } = car.geometry;
  const baseLock = car.spec.maxSteer;
  const wheelbase = car.spec.wheelbase;
  const grip = car.spec.tire.mu * 9.81; // m/s^2 the tyres can turn the car at, near enough
  let handHeld = false, releaseFrom = 0, releaseTime = 0;
  let directLast = false, tailPeak = car.spec.tire.peakAngle;
  let rackVelocity = 0;
  let rangeDirection = 0, entrySteeringSpeed = 0;
  let handTurnSide = 0, recoverySide = null;
  const st = { held: 0, steer: 0, throttle: 0, brake: 0, reverse: false, wait: 0, limited: false, push: 0, drift: false, calm: 0, span: baseLock, intent: 0, centring: 0, saved: false };

  return {
    options: o,
    st,
    // Convert the restored road-wheel angle to the player's speed-dependent
    // stick range on the first update, just as when taking over from a pilot.
    adoptSteering(angle) {
      if (!Number.isFinite(angle)) throw new RangeError('Expected a finite road-wheel angle');
      const limit=Math.max(baseLock,o.keyboardSteering?.lock??baseLock);
      car.controls.steer = clamp(angle, -limit, limit);
      rackVelocity = 0;
      directLast = true;
    },
    reset() {
      Object.assign(st, { held: 0, steer: 0, throttle: 0, brake: 0, reverse: false, wait: 0, limited: false, push: 0, drift: false, calm: 0, intent: 0, centring: 0, saved: false });
      rackVelocity = 0;
      handHeld = directLast = false;
      rangeDirection = entrySteeringSpeed = 0;
      handTurnSide = 0;
      recoverySide = null;
      releaseTime = 0;
      st.span = baseLock;
      tailPeak = car.spec.tire.peakAngle;
      car.assist.intent = 0;
    },
    update(dt, input) {
      const tel = car.tel;
      const c = car.controls;
      const v = tel.speed;
      const speed = tel.groundSpeed;
      const peak = tel.frontPeak;
      const direct = Number.isFinite(input.steerAngle);
      const padMap = !direct && Number.isFinite(input.gamepadAxis) && o.gamepadSteering;
      const echo = padMap ? gamepadEcho(input.gamepadAxis, padMap.echo) : 0;
      // Put the measured wheel fraction in the driver's normal actuator coordinate.
      // Its existing shaper, limits and pedal assistance then see one consistent intent.
      const want = padMap ? Math.sign(echo) * (Math.abs(echo) / 127) ** (padMap.wheelExponent / o.steerExponent)
        : clamp(input.steer || 0, -1, 1);
      const rack = !direct && !input.analogSteer && o.keyboardSteering;
      const rackWeight = rack ? keyboardSteeringWeight(rack,speed) : 0;
      const lock = rackWeight ? baseLock+(rack.lock-baseLock)*rackWeight : baseLock;
      // handbrakeSave: held until the tail is nearly as far out as it is let go to, the
      // handbrake is let off for the driver, as they would have had to in time. It stays
      // off until they let go of it themselves.
      if (!(input.handbrake > 0)) st.saved = false;
      else if (o.handbrakeSave > 0 && tel.tailValid && Math.abs(tel.tail) > HAND_SAVE * o.handbrakeSlide && Math.abs(input.steer || 0) > 0) st.saved = true;
      const hand = st.saved ? 0 : clamp(input.handbrake || 0, 0, 1);

      // --- pedals ---
      let gas = clamp(input.throttle || 0, 0, 1);
      let brake = clamp(input.brake || 0, 0, 1);
      if (!o.autoReverse) st.reverse = !!input.reverse;
      else {
        if (!st.reverse) {
          st.wait = speed < 0.5 && brake > 0.5 && gas < 0.1 ? st.wait + dt : 0;
          if (st.wait > o.reverseWait) st.reverse = true;
        } else if (gas > 0.1 && brake < 0.1 && (speed < 0.5 || v > 0.5)) {
          st.reverse = false;
          st.wait = 0;
        }
        if (st.reverse) [gas, brake] = [brake, gas];
      }
      if (o.autoHold && gas < 0.02 && brake < 0.3 && speed < 0.3) brake = 0.3;
      // Hill hold: let up at a stop, the brake goes off as the throttle comes on, or after hillHold.
      if (o.hillHold > 0) {
        if (brake > 0.3 && speed < 0.3) st.held = o.hillHold;
        else if (st.held > 0) {
          st.held = speed > 1 ? 0 : st.held - dt;
          brake = Math.max(brake, 1 - Math.min(1, st.throttle / 0.3));
        }
      }
      // st.push is from the step before: the steering below is worked out after the pedals
      if (!st.reverse) gas *= 1 - o.lift * st.push;
      const gasAnalog = input.analogThrottle === undefined ? input.analogPedals : input.analogThrottle;
      const brakeAnalog = input.analogBrake === undefined ? input.analogPedals : input.analogBrake;
      let gasRate = (st.reverse ? brakeAnalog : gasAnalog) ? o.analogRate : o.throttleRate;
      const overrun = car.spec.engine.overrun;
      const digitalLift = overrun?.digitalThrottleReleasePerSecond > 0 &&
        !st.reverse && !gasAnalog && !(input.throttle > 0) && gas < st.throttle;
      if (digitalLift) gasRate = overrun.digitalThrottleReleasePerSecond;
      c.releasingThrottle = !!(digitalLift && overrun.holdGearDuringLift);
      st.throttle = toward(st.throttle, gas, gasRate * dt);
      st.brake = toward(st.brake, brake, ((st.reverse ? gasAnalog : brakeAnalog) ? o.analogRate : o.brakeRate) * dt);
      c.throttle = st.throttle;
      c.brake = st.brake;
      // Pulled with the wheel turned it is pulled part way: the rear wheels drag and
      // keep some of their grip, and the tail comes round at a rate that can be judged.
      const turn = smooth(Math.abs(want) / 0.5) * assistFade(speed, o);
      const pressure = Math.min(1, o.handbrakeTurn + HAND_GAS * st.throttle);
      c.handbrake = hand * (1 - turn * (1 - pressure));
      // And it takes the drive off, as a rally car's does: a strong engine otherwise turns
      // the rear wheels against it, and the tail stays where it is.
      c.throttle = st.throttle * (1 - c.handbrake);
      c.reverse = st.reverse;
      const manual = o.gears === 'manual';
      if (car.powertrain.st.manual !== manual) car.powertrain.st.manual = manual;
      if (manual && input.shift) c.shift = input.shift > 0 ? 1 : -1;

      // --- steering ---
      const manualFront = o.manualHandbrakeSteer && input.handbrake > 0;
      const side = Math.sign(want);
      if (!o.manualSlideRecovery || direct) {
        handTurnSide = 0;
        recoverySide = null;
      } else if (manualFront) {
        handTurnSide = side;
        recoverySide = null;
      } else {
        // On release, a new steering direction gives the driver the front axle
        // until they change direction again or the rear tyres regain grip.
        if (handTurnSide && side !== handTurnSide) recoverySide = side;
        handTurnSide = 0;
        if (side !== recoverySide || !tel.tailValid || Math.abs(tel.tail) < tel.slipPeak) recoverySide = null;
      }
      const manualRecovery = recoverySide !== null;
      const holding = !direct && (manualFront || (hand > 0 && want !== 0));
      if (holding) releaseTime = 0;
      else if (handHeld) { releaseFrom = c.steer; releaseTime = HAND_RETURN; }
      handHeld = holding;
      if (holding && turn > 0 && o.handbrakeSlide > 0) {
        st.drift = true;
        st.intent = Math.max(st.intent, hand * turn * o.handbrakeSlide);
      }
      if (st.drift) {
        st.calm = c.handbrake < 0.1 && (Math.abs(tel.tail) < 0.5 * peak || Math.abs(want) < 0.1) ? st.calm + dt : 0;
        if (st.calm > DRIFT_CALM || speed < o.assistFrom + 3 || tel.hit > 2 || o.handbrakeSlide <= 0) st.drift = false;
      }
      if (!st.drift) st.intent = o.handbrakeSlide > 0 ? Math.max(0, st.intent - (o.handbrakeSlide / DRIFT_OUT) * dt) : 0;
      car.assist.intent = st.intent;
      const fade = assistFade(v, o);
      // Which way each axle is going, as an angle off the car's nose (left +). The
      // rear's is how far the tail is out: small in a corner taken on grip, large in a
      // slide. Steering by it with the wheel let go damps the yaw and catches the tail.
      const travel = Math.atan2(tel.vLat + a * tel.yawRate, Math.max(v, 3));
      const tail = Math.atan2(tel.vLat - b * tel.yawRate, Math.max(v, 3));
      // What the whole stick is worth now: at speed a corner on the limit takes a few
      // degrees, and with the car's full lock on the stick all of them are in its first fifth.
      const direction = o.holdSteeringSpeed && input.analogSteer && !direct ? Math.sign(want) : 0;
      if (direction !== rangeDirection) {
        rangeDirection = direction;
        entrySteeringSpeed = direction && v >= o.assistFull ? v : 0;
      }
      if (v < o.assistFull) entrySteeringSpeed = 0;
      const rangeSpeed = Math.max(entrySteeringSpeed || v, 3);
      let span = padMap ? padSpan(Math.abs(entrySteeringSpeed || v), lock, padMap.fullAngle)
        : o.speedLock > 0 && o.slipLimit > 0 ? lock + (Math.min(lock, (wheelbase * grip * tel.frontGrip) / (rangeSpeed * rangeSpeed) + o.speedLock * o.slipLimit * peak) - lock) * fade : lock;
      // In reverse the steering axle trails. Leave grip for acceleration and
      // limit curvature by ground speed, even as the car starts to slide sideways.
      if (st.reverse && v < 0 && o.speedLock > 0 && o.slipLimit > 0 && !direct && !holding) {
        span = Math.min(span, Math.atan2(0.7 * wheelbase * grip * tel.frontGrip, speed * speed));
      }
      st.span = span;
      // A surface boundary should not switch the catch or caster angle in a single tick.
      tailPeak += (tel.slipPeak - tailPeak) * (dt / (0.12 + dt));
      st.centring = holding || direct || manualRecovery ? 0 : centring(o, fade, tail, tailPeak);
      const desired = direct ? clamp(input.steerAngle, -lock, lock) : -Math.sign(want) * Math.abs(want) ** o.steerExponent * span;
      const centreAngle = st.centring * (1 - Math.abs(want)) ** o.steerExponent;
      // A pilot supplies a physical angle. A thumb uses the speed-shaped span, but
      // both actuators wind back quicker than they wind on and share the limits below.
      if (directLast && !direct) {
        const stick = clamp((centreAngle - c.steer) / span, -1, 1);
        st.steer = Math.sign(stick) * Math.abs(stick) ** (1 / o.steerExponent);
      }
      directLast = direct;
      const from = direct ? c.steer : st.steer;
      const to = direct ? desired : want;
      const back = Math.abs(to) < Math.abs(from) || to * from < 0;
      const rate = !direct && input.analogSteer ? o.analogRate : (back ? o.steerReturn : o.steerRate) / (1 + Math.abs(v) * o.steerSpeedDecay);
      let angle;
      if (direct) angle = toward(from, to, lock * rate * dt);
      else {
        st.steer = toward(from, to, rate * dt);
        const shaped = Math.sign(st.steer) * Math.abs(st.steer) ** o.steerExponent;
        angle = -shaped * span + centreAngle;
        if (rackWeight && want === 0 && !st.drift) {
          angle=keyboardReturnAngle(rack,c.steer,centreAngle,angle,rackWeight,dt);
          const remaining=clamp((centreAngle-angle)/span,-1,1);
          st.steer=Math.sign(remaining)*Math.abs(remaining)**(1/o.steerExponent);
        }
      }
      st.limited = false;
      let push = 0;
      // While the handbrake is turning the car, the front wheels belong to the driver.
      if (o.slipLimit > 0 && !holding && !manualFront && !manualRecovery) {
        const reach = lock + (o.slipLimit * peak - lock) * fade;
        // Into a corner the fronts may lead the rears by turnIn and no more: given all
        // their grip at once they swing the car round faster than the rears can hold,
        // and the tail has to be caught. tail > 0 is the rear going left, a right turn.
        const most = o.slipLimit * peak;
        // And less while the tail is still on its way out (tel.tailRate), more as it comes
        // back: without that the car swings past its line and back a few times.
        const gentle = o.turnIn > 0;
        const lead = (o.turnIn + (c.handbrake > 0.1 ? HAND_LEAD : 0)) * peak; // the handbrake is the driver asking for the tail to come round
        const side = (out, rate) => clamp(Math.min(most, lead + Math.max(0, out)) - o.settle * rate, 0.25 * most, most);
        const right = gentle ? lock + (side(tail, tel.tailRate) - lock) * fade : reach;
        const left = gentle ? lock + (side(-tail, -tel.tailRate) - lock) * fade : reach;
        let lo = travel * fade - right;
        let hi = travel * fade + left;
        // The stick (not st.steer, which is held at the limit below) asking for more
        // turn than the fronts are allowed, before the catch has its say.
        if (desired !== 0) push = fade * clamp((Math.abs(desired) - (desired < 0 ? -lo : hi)) / (LIFT_BAND * peak), 0, 1);
        if (o.catch > 0 && c.handbrake < 0.1) {
          const ahead = tel.tail + tel.tailRate * CATCH_LEAD;
          const out = Math.abs(ahead) > Math.abs(tel.tail) ? ahead : tel.tail;
          const over = o.catch * fade * clamp((Math.abs(out) - Math.max(car.assist.slide, car.assist.intent, tailPeak)) / (CATCH_BAND * peak), 0, 1);
          // tail out to the right (negative) is a left turn over-rotating: close the reach to the left
          if (out < 0) hi -= 2 * reach * over;
          else lo += 2 * reach * over;
        }
        if (angle < lo || angle > hi) {
          angle = clamp(angle, lo, hi);
          st.limited = true;
          // Hold the stick's state at what the wheels are doing, so letting go answers at once.
          if (!direct) {
            const held = clamp(-angle / span, -1, 1);
            const now = Math.sign(held) * Math.abs(held) ** (1 / o.steerExponent);
            if (Math.abs(now) < Math.abs(st.steer) && now * st.steer >= 0) st.steer = now;
          }
        }
      }
      if (st.drift || c.handbrake > 0.1) push = 0;
      st.push += (push - st.push) * Math.min(1, dt / 0.15);
      angle = clamp(angle, -lock, lock);
      if (releaseTime > 0) {
        releaseTime = Math.max(0, releaseTime - dt);
        angle += (releaseFrom - angle) * (releaseTime / HAND_RETURN);
      }
      if (o.rackMotion && dt > 0) {
        const motion = o.rackMotion;
        const gap = angle - c.steer;
        const direction = Math.sign(gap);
        const returning = c.steer * gap < 0;
        const limit = returning ? motion.returnRadS : motion.turnRadS;
        const start = clamp(direction * rackVelocity, 0, limit);
        const acceleration = limit / motion.rampSeconds;
        const ramp = Math.min(dt, (limit - start) / acceleration);
        const end = start + acceleration * ramp;
        const travel = (start + end) * 0.5 * ramp + limit * (dt - ramp);
        rackVelocity = Math.abs(gap) <= travel ? 0 : direction * end;
        angle = toward(c.steer, angle, travel);
      }
      c.steer = angle;
    },
  };
}
