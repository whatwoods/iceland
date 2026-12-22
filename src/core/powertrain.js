// Engine, clutch, gearbox and the split of torque between the wheels.
//
// With the clutch closed, the engine's revs are the
// driven wheels' revs through the gears, and its inertia rides on those wheels.
// Below the revs the clutch would bite at, the clutch slips and the engine
// holds those revs instead (pulling away, or a gear too high).
// A configured full-pedal upshift frees the engine and progressively couples it again.
//
// The automatic box decides on road speed rather than wheel speed, so spinning
// the tyres does not shift up. Approach from Godot Easy Vehicle Physics (MIT).
// gearbox.spinUp (s, optional) is the exception, for a strong car on snow: that long on the
// limiter with the wheels spinning and it does change up, once the road speed is enough for
// the next gear to be kept.
//
// A car with spec.driveline has a transfer case and real differentials (the wheel
// loop in vehicle.js solves them): here that adds the low range, a gear that can be
// held, drag that does not fade with the revs (what holds a car back down a hill
// in low first) and an idle governor, so the car walks along with no pedal pressed.
//
// Manual (st.manual): the box stays in its gear until asked, request(+1 / -1). Asking
// again mid-shift queues it, so two quick taps are two gears. A downshift that would
// take the engine over the redline is refused (st.denied on that step). The clutch is
// still automatic: no stalling, it slips when the gear is too tall to pull away in.

import { createUpshift, createBrakingDownshift, coastReverseEngine } from './upshift.js';

const RPM = 60 / (2 * Math.PI);
const DEFAULT_CURVE = [[0, 0.55], [0.15, 0.72], [0.35, 0.92], [0.55, 1], [0.72, 0.97], [0.88, 0.86], [1, 0.72]];
const lerp = (a, b, t) => a + (b - a) * t;
const SPIN_MARGIN = 0.03; // of the redline, a change up on wheelspin clears the point it would change back down at by
const IDLE_BAND = 0.25; // of the idle revs: over this much above idle the governor hands over to engine drag

export function createPowertrain(spec, wheels) {
  const e = spec.engine;
  const g = spec.gearbox;
  const curve = e.curve || DEFAULT_CURVE;
  const shape = (x) => {
    if (x <= curve[0][0]) return curve[0][1];
    for (let i = 1; i < curve.length; i++) {
      if (x <= curve[i][0]) {
        const [x0, y0] = curve[i - 1];
        const [x1, y1] = curve[i];
        return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
      }
    }
    return curve[curve.length - 1][1];
  };
  // Scale the curve so its peak power is the spec's.
  let best = 0;
  for (let i = 1; i <= 200; i++) best = Math.max(best, shape(i / 200) * ((e.redline * i) / 200 / RPM));
  const maxTorque = (e.power * 1000) / best;
  const torqueAt = (rpm) => maxTorque * shape(rpm / e.redline);
  // Turbo (optional): the curve is the torque at full boost. One rotor state n builds
  // toward the pedal (times (rpm / full)^2, so the boost is not there at low revs) as
  // dn/dt = (u - n^2) / spool, and the boost is n^2: slow to start, quick to finish,
  // which is how FH6's boost pressure rises (docs/fh6-research, PC FEEL-BOOST-STATE.md).
  // full is a share of the redline, not rpm. keep (default 0): what a recirculating-air or
  // anti-lag system still feeds the turbine with the throttle shut, as a share of full throttle.
  const turbo = e.turbo ? Object.assign({ boost: 0.35, spool: 0.2, full: 0.5, keep: 0 }, e.turbo) : null;
  if (turbo && !(turbo.full > 0 && turbo.full <= 1)) throw new RangeError('engine.turbo.full is a share of the redline, 0..1 (not rpm)');
  let rotor = 0;
  const boosted = turbo ? (rpm) => torqueAt(rpm) * (1 - turbo.boost * (1 - rotor * rotor)) : torqueAt;
  const upshift = g.upshift ? createUpshift(g.upshift) : null;
  const downshift = g.brakingDownshift ? createBrakingDownshift(g.brakingDownshift) : null;
  let previousForward = null;
  let onLimit = 0; // s at the redline with the clutch home (spinUp)
  let pending = 0; // manual: gears asked for and not yet begun, + up, - down

  const front = spec.drive === 'fwd' ? 1 : spec.drive === 'awd' ? spec.awdFront : 0;
  const share = [front / 2, front / 2, (1 - front) / 2, (1 - front) / 2];
  // mode: '2h' rear drive | '4h' both axles on one shaft | '4l' the same through the low range.
  // front / rear: that axle's differential locked. hold: highest gear the box may use (0: all of them).
  // stalled: the engine is dead and only drags (a game sets it: water in the intake).
  const dl = spec.driveline ? { mode: spec.driveline.mode || '4h', front: !!spec.driveline.front, rear: !!spec.driveline.rear, hold: 0, stalled: false } : null;
  let shared = '';
  function split() {
    if (dl.mode === shared) return;
    shared = dl.mode;
    const f = dl.mode === '2h' ? 0 : 0.5;
    share[0] = share[1] = f / 2;
    share[2] = share[3] = (1 - f) / 2;
  }
  if (dl) split();

  const st = {
    gear: 1,
    nextGear: 1,
    shiftT: 0,
    shiftNeutral: false,
    sinceShift: 1,
    rpm: e.idle,
    tcs: 1, // traction control: trim on the ceiling below, written by the wheel loop
    cap: Infinity, // and the ceiling itself, N m at the wheels
    held: 0, // share of the engine's torque it is holding back
    cutAuthority: 1, // fraction of excess drive torque removed at the traction ceiling
    throttle: 0, // what reaches the engine
    boost: 0, // turbo boost, 0..1 of full (0 without a turbo)
    engaged: false,
    torque: 0, // at the crank
    shift: 0, // +1 / -1 on the step a shift starts
    manual: false, // the driver picks the gear (request); false: the automatic box
    denied: 0, // 1 on the step a requested gear is refused
    out: 0, // torque leaving the gearbox, N m at the wheels
    reflected: 0, // the engine's inertia as the wheels carry it, kg m^2 (0 with the clutch slipping)
  };

  const range = () => (dl && dl.mode === '4l' ? g.low || 1 : 1);
  const ratio = (gear) => (gear > 0 ? g.ratios[gear - 1] * g.final : gear < 0 ? -g.reverse * g.final : 0) * range();

  function begin(gear, dir, pedal = 0) {
    st.nextGear = gear;
    if (upshift && dir > 0 && pedal >= .98) upshift.start(st.rpm);
    else st.shiftT = g.shiftTime;
    st.shift = dir;
  }

  function deliver(out, engaged, G, dir, inertia) {
    st.held = 0;
    if (out * dir > st.cap * st.tcs) {
      const limit = st.cap * st.tcs * dir;
      st.held = (1 - limit / out) * st.cutAuthority;
      out = limit + (out-limit)*(1-st.cutAuthority);
    }
    st.engaged = engaged;
    st.reflected = engaged ? inertia * G * G : 0;
    for (let i = 0; i < 4; i++) {
      wheels[i].drive = out * share[i];
      wheels[i].inertia = wheels[i].I + st.reflected * share[i];
    }
    st.out = out;
  }

  return {
    st,
    share,
    driveline: dl,
    maxTorque,
    torqueAt,
    ratio,
    /** Manual: ask for the next gear up (+1) or down (-1). */
    request(dir) {
      if (!dir) return;
      const most = g.ratios.length;
      pending = Math.max(-most, Math.min(most, pending + (dir > 0 ? 1 : -1)));
    },
    reset() {
      previousForward = null;
      pending = onLimit = 0;
      if (upshift) upshift.reset();
      if (downshift) downshift.reset();
      rotor = 0; st.boost = 0;
      st.shiftNeutral = false;
      st.cutAuthority = 1;
      Object.assign(st, { gear: 1, nextGear: 1, shiftT: 0, sinceShift: 1, rpm: e.idle, tcs: 1, cap: Infinity, held: 0, throttle: 0, engaged: false, torque: 0, shift: 0, denied: 0, out: 0, reflected: 0 });
      if (dl) {
        Object.assign(dl, { mode: spec.driveline.mode || '4h', front: !!spec.driveline.front, rear: !!spec.driveline.rear, hold: 0, stalled: false });
        split();
      }
    },
    /**
     * Sets each wheel's drive torque and inertia for this substep.
     * @param {number} h substep, s
     * @param {number} throttle 0..1
     * @param {boolean} reverse the driver wants to back up
     * @param {number} vForward the car's forward speed, m/s
     * @param {number} [brake] 0..1, for a car with a driveline: the idle governor lets go as the brake goes on
     * @param {number} [handbrake] effective parking-brake input, 0..1
     */
    step(h, throttle, reverse, vForward, brake = 0, handbrake = 0, releasingThrottle = false) {
      const gainingSpeed = previousForward !== null && vForward > previousForward;
      previousForward = vForward;
      st.sinceShift += h;
      st.shift = 0;
      st.denied = 0;
      st.shiftNeutral = false;
      if (dl) split();
      if (reverse && upshift && upshift.state.active) upshift.reset();
      if (reverse && downshift && downshift.state.active) downshift.reset();
      if (reverse && st.gear > 0) { st.gear = st.nextGear = -1; st.shiftT = 0; st.sinceShift = 0; }
      if (!reverse && st.gear < 0) { st.gear = st.nextGear = 1; st.shiftT = 0; st.sinceShift = 0; }

      let G = ratio(st.gear);
      const dir = st.gear < 0 ? -1 : 1;
      let radius = 0, omega = 0;
      for (let i = 0; i < 4; i++) {
        const w = wheels[i];
        radius += (w.rollingRadius ?? w.R) * share[i];
        omega += w.omega * share[i];
      }
      const rpmRoad = (Math.max(0, vForward * dir) / radius) * Math.abs(G) * RPM;

      if (st.shiftT > 0) {
        st.shiftT -= h;
        if (st.shiftT <= 0) {
          st.gear = st.nextGear;
          st.sinceShift = 0;
          G = ratio(st.gear);
        }
      } else if (st.manual) {
        if (st.gear < 0) pending = 0;
        else if (pending && !(upshift && upshift.state.active) && !(downshift && downshift.state.active)) {
          const dirReq = pending > 0 ? 1 : -1, next = st.gear + dirReq;
          pending -= dirReq;
          if (next < 1 || next > g.ratios.length) st.denied = 1;
          else if (dirReq < 0 && (rpmRoad * g.ratios[next - 1]) / g.ratios[st.gear - 1] > e.redline) { st.denied = 1; pending = 0; }
          else if (dirReq < 0 && downshift && brake > .1 && throttle < .5) { st.nextGear = next; st.shift = -1; downshift.start(st.rpm); }
          else begin(next, dirReq, throttle);
        }
      } else if (st.gear > 0 && st.sinceShift > g.minGap && !(upshift && upshift.state.active) && !downshift?.state.active) {
        const top = dl && dl.hold > 0 ? Math.min(dl.hold, g.ratios.length) : g.ratios.length;
        const fullPedalTrigger = upshift && g.upshift.triggerRpm > 0 && throttle >= .98;
        const aboveShiftPoint = fullPedalTrigger ? st.engaged && omega * G * RPM >= g.upshift.triggerRpm
          : rpmRoad > lerp(g.up[0], g.up[1], throttle) * e.redline;
        if (st.gear > top) {
          // A gear above the one being held: down as soon as the lower one would not over-rev.
          if ((rpmRoad * g.ratios[st.gear - 2]) / g.ratios[st.gear - 1] < e.redline) begin(st.gear - 1, -1);
        } else if (downshift && brake > .1 && throttle < .5 && st.gear < g.brakingDownshift.entryKmh.length) {
          if (st.gear > 1 && vForward*3.6 <= g.brakingDownshift.entryKmh[st.gear]) {
            st.nextGear = st.gear-1; st.shift = -1;
            downshift.start(st.rpm);
          }
        } else if (g.spinUp && st.gear < top && onLimit > g.spinUp && rpmRoad > (lerp(g.down[0], g.down[1], throttle) + SPIN_MARGIN) * e.redline) begin(st.gear + 1, 1, throttle);
        else if (st.gear < top && aboveShiftPoint && !releasingThrottle &&
            (!g.partThrottleUpshiftOnAcceleration || !upshift || fullPedalTrigger || gainingSpeed)) begin(st.gear + 1, 1, throttle);
        else if (st.gear > 1) {
          const lower = (rpmRoad * g.ratios[st.gear - 2]) / g.ratios[st.gear - 1];
          if (lower < lerp(g.down[0], g.down[1], throttle) * e.redline) begin(st.gear - 1, -1);
        }
      }

      const cut = st.shiftT > 0;
      if (downshift?.state.active) {
        const nextG = ratio(st.nextGear);
        const s = downshift.step(h,Math.max(0,vForward)*nextG*RPM/radius,boosted,e.idle,e.redline);
        st.shiftNeutral = s.active;
        if (!s.active) st.gear = st.nextGear;
        st.sinceShift = 0;
        st.rpm = s.rpm; st.torque = s.torque; st.throttle = s.throttle;
        deliver(0,false,nextG,dir,g.brakingDownshift.inertia);
        return;
      }
      if (upshift && upshift.state.active) {
        const nextG = ratio(st.nextGear);
        const s = upshift.step(h, omega*nextG*RPM, throttle, boosted, e.idle, e.redline);
        if (s.inNext) st.gear = st.nextGear;
        st.shiftNeutral = s.neutral;
        st.sinceShift = 0;
        st.throttle = s.throttle; st.torque = s.crankTorque; st.rpm = s.rpm;
        deliver(s.shaftTorque * nextG * g.efficiency, s.locked, nextG, dir, g.upshift.inertia);
        return;
      }
      const rpmWheels = omega * G * RPM;
      const reverseHold = reverse && g.reverseHandbrake && !dl?.stalled && handbrake >= .98 && throttle === 0;
      const residualPedal = reverseHold ? Math.max(0, st.throttle - h * g.reverseHandbrake.pedalReleasePerSecond) : 0;
      if (reverseHold && rpmWheels < g.reverseHandbrake.releaseRpm) {
        const profile = g.reverseHandbrake;
        const releaseSpeed = st.engaged ? Math.min(st.rpm, profile.releaseRpm) : st.rpm;
        st.rpm = coastReverseEngine(releaseSpeed, e.idle, h, profile);
        st.throttle = 0;
        st.torque = -profile.dragNmPerRpmAboveIdle * (st.rpm - e.idle);
        deliver(0, false, G, dir, e.inertia);
        return;
      }
      const bite = e.idle + throttle * (e.launch - e.idle);
      const engaged = !cut && rpmWheels >= bite;
      const rpm = Math.max(rpmWheels, bite);
      onLimit = engaged && throttle > 0.5 && rpmWheels > 0.97 * e.redline ? onLimit + h : 0;
      let thr = cut ? 0 : reverseHold ? residualPedal : throttle;
      // A falling engine load can trail the pedal. Keep shifts, brakes and gear selection on the driver's input.
      if (e.throttleReleaseRate > 0 && st.gear > 0 && !cut) {
        thr = Math.max(thr, st.throttle - e.throttleReleaseRate * h);
      }
      if (turbo) {
        const u = Math.max(thr, turbo.keep) * Math.min(1, (rpm / (turbo.full * e.redline)) ** 2);
        rotor = Math.max(0, Math.min(1, rotor + (h * (u - rotor * rotor)) / turbo.spool));
        st.boost = rotor * rotor;
      }
      let torque = rpm < e.redline ? boosted(rpm) * thr : 0;
      if (!dl) {
        const dragProfile = reverseHold ? g.reverseHandbrake : st.gear > 0 && e.overrun;
        const drag = dragProfile ? dragProfile.dragNmPerRpmAboveIdle * Math.max(0, rpm - e.idle) : e.braking * (rpm / e.redline);
        if (engaged) torque -= drag * (1 - thr);
      } else if (dl.stalled) {
        // Dead and in gear: it turns over against its own compression, either way.
        torque = -((e.friction || 0) + e.braking) * Math.max(-1, Math.min(1, rpmWheels / 60));
      } else if (!cut) {
        // Above idle the engine drags; at idle the governor feeds it to keep it turning,
        // which is the car creeping along in gear. One hands over to the other across a band.
        const over = Math.max(0, Math.min(1, (rpmWheels - e.idle) / (IDLE_BAND * e.idle)));
        const drag = st.gear > 0 && e.overrun
          ? e.overrun.dragNmPerRpmAboveIdle * Math.max(0, rpmWheels - e.idle)
          : ((e.friction || 0) + e.braking * (Math.max(rpmWheels, e.idle) / e.redline)) * over;
        torque -= drag * (1 - thr);
        torque += (e.creep || 0) * (1 - over) * (1 - thr) * (1 - brake);
      }
      // Losses in the gears take from the drive, and add to the drag when the wheels turn the engine.
      const out = cut ? 0 : dl && torque < 0 ? (torque * G) / g.efficiency : torque * G * g.efficiency;
      // Traction control's ceiling on what goes to the wheels (engine braking passes).
      deliver(out, engaged, G, dir, e.inertia);
      if (dl && dl.stalled) { st.engaged = true; st.reflected = e.inertia * G * G; }
      st.throttle = thr;
      st.torque = torque;
      // The revs shown and heard: between gears they fall toward the next gear's.
      const shown = cut ? Math.max(e.idle, (rpmRoad * Math.abs(ratio(st.nextGear))) / Math.max(1e-6, Math.abs(G))) : Math.max(e.idle, Math.min(rpm, e.redline));
      if (reverseHold || (e.overrun?.syncLockedRpm && st.gear > 0 && engaged)) st.rpm = shown;
      else st.rpm += (shown - st.rpm) * Math.min(1, h * (cut ? 9 : 22));
    },
  };
}
