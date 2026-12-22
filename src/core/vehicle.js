// One car: a rigid body on four sprung wheels, stepped at a fixed rate with no
// dependencies, so it runs the same in a browser and in Node.
//
// Frame: right-handed, x to the car's left, y up, z forward (three.js and glTF).
// Yaw, steer angles and lateral values are positive to the left.
//
// Each physics substep:
//   1. every wheel finds the ground along the suspension axis; spring, damper,
//      anti-roll bar and bump stop give its load;
//   2. the tyres and wheel spin run a few finer steps on their own: slip builds up
//      over a relaxation length, which is what lets a tyre hold a parked car still
//      and gives it a moment's lag at speed; the engine, brakes and differential
//      turn the wheels;
//   3. the forces move the body.
// Steering does not turn the car: the tyres do.
//
// A car with spec.driveline has a transfer case and a differential on each axle,
// open or locked. Its four wheel speeds are then not free of one another: they are
// written in terms of the shafts that can actually turn (a carrier, and the
// difference across each open differential), and each wheel step solves those
// together. An open differential comes out as it is: both sides get the same
// torque, so a wheel with nothing under it takes the drive from the one with grip.
//
// With spec.wheelContact 'arc' a wheel is a disc and not a point under the axle: the
// ground under it is read at several places fore and aft, the edge of anything that
// stands up from it is found, and the tyre presses on that outline as a spring would.
// A ledge is then met by the front of the tyre, which climbs it; a face taller than
// the axle stops the wheel. An axle marked solid ties its two wheels together: one
// going up pushes the other down, with the springs set in from the wheels.
//
// Four assists live here because they need this loop's rate or reach into it:
// anti-lock, traction control, stability control (brakes the outer front wheel when
// the tail steps out) and an in-air one that turns the car's underside to the ground
// it is about to land on. The last is the only one that is not physics.
//
// The assist set, the automatic gearbox and the suspension set-up by frequency and
// damping ratio follow Godot Easy Vehicle Physics (MIT, DAShoe1); the tyre model
// grew out of the brush model in Godot Advanced Vehicle (MIT, Dechode).
import { SURFACES, bumps, tireCurve } from './tire.js';
import { createPowertrain } from './powertrain.js';
import { rollingCutAuthority } from './rolling-traction.js';
import { solveAxleShaft } from './axle-shaft.js';
import { brakeGripScale, stepFrontBrakePressure, stepAbsPulse } from './braking-response.js';
import { rearDriveRecoveryWeight, straightRecoveryWeight } from './rear-drive-recovery.js';
import { poweredLateralGain, peakLateralGain } from './powered-cornering.js';
import { groundSample } from './ground.js';

export const GRAVITY = 9.81;
const AIR = 1.2; // kg/m^3
const SLIP_CAP = 1.5; // slip a sliding tyre's state settles at (ratio, or tan of the angle)
const CREEP_V = 2; // m/s under which a standing tyre's damping fades in
const CONTACT_DAMPING = 0.6; // of critical, for that damping
const TIRE_SPRING = 250000; // N/m, the tyre's own give as a wheel touches down
const HULL_SPRING = 300000; // N/m per body corner on the ground
const HULL_FRICTION = 0.45;
// A point of spec.hull that comes into the ground from the side (the ground where it was a
// moment ago is lower than where it is now by more than a slope of HULL_FACE accounts for) has
// met a face: a ledge, the side of a rock. It is held there and not lifted over.
const HULL_FACE = 1.2; // rise over run, about 50 degrees
const HULL_STEP = 0.03; // m of that rise before it counts
const HULL_PROBE = 0.2; // m either side, to find which way the face looks
// The underside (spec.hull) is steel on rock: much stiffer than a body corner, so the car sits on
// a crest and not 4 cm into it. That stiffness is for the few points a crest or a rock touches;
// with more of them down at once (flat on its belly) they share it. Each point is also kept as
// soft as the car's mass there (turning included) lets one substep follow, so it never rings.
const BELLY_SPRING = 1.2e6; // N/m under one point
const BELLY_SHARE = 3; // points that press that hard before it is shared out
const BELLY_DAMPING = 0.5; // of critical
const BELLY_REACH = 0.5; // the fastest it may ring, radians per substep, all the points down together
const BELLY_FRICTION = 0.6; // steel on rock and earth
const BELLY_CREEP = 0.1; // m/s under which that friction fades (it has no stiction)
const ASSIST_HOLD = 0.97; // of the tyre's peak, where anti-lock and traction control aim
const TAIL_FROM = 1; // m/s on the ground plan, below which a slip direction is unreliable
const HAND_SPIN_ANGLE = 0.6; // rad of intended slide for the full wheelspin allowance
const ESC_FROM = 6; // m/s, stability control is off below this
const ESC_BAND = 0.6; // of the tyre's peak slip angle, from where it starts to its full effort
const ESC_LEAD = 0.12; // s it looks ahead along the rate the tail is going out at
const AIR_LEVEL = 14; // 1/s^2, how hard the in-air assist rights the car
const AIR_DAMP = 5; // 1/s
const AIR_AFTER = 0.12; // s off the ground before it starts
const AIR_YAW_GAIN = 8; // 1/s, how fast the in-air spin reaches what the stick asks

const ARC_N = 9; // places along the wheel where the ground is read
const ARC_SPAN = 0.97; // of the radius, to either side
const ARC_JUMP = 0.04; // m: a rise this sudden between two of them, and steeper than ARC_STEEP, is a face to be found
const ARC_STEEP = 1;
const ARC_BISECT = 5; // halvings to find it (to 1/32 of the spacing)
const ARC_DEEP = 0.6; // of the radius: the most the tyre is taken to be pressed in
const ARC_MAX = 40;
// Soft ground (a surface with softDepth): a tyre pressing on it harder than it bears sinks in.
const SINK_ROLL = 1.6; // rolling resistance per wheel diameter sunk
const SINK_CREEP = 0.1; // m/s under which that resistance fades (it holds nothing still)
const SINK_IN = 0.3; // s to settle into it
const SINK_OUT = 3; // s to come back up standing (rolling, it climbs out a radius at a time)
const DIG_RATE = 0.04; // m/s a spinning wheel digs itself in
const DIG_SLIP = 0.5; // m/s of wheel spin before it digs, and as much again to dig at the full rate
const CARCASS = 30; // kPa the tyre's own walls add to its air pressure at the ground
const DEFAULT_CONTACT = 250; // kPa, a road tyre at 2.2 bar
// Water (a ground whose samples carry water above h): the body floats a little and is dragged.
const WATER = 1000; // kg/m^3
const FLOAT = 0.3; // of the body's volume under the water that holds water out (engine bay, cabin, tyres)
const WATER_DRAG = 1; // drag coefficient, across and along
const WATER_LIFT = 1.2; // and up and down
// A tether (winch rope) is steel: stiff, but kept inside what one substep can follow.
const ROPE_SPRING = 200000; // N/m
const ROPE_DAMPING = 0.5; // of critical

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

/**
 * @param {object} spec    a car in physical units (cars.js)
 * @param {import('./ground.js').Ground} ground
 * @param {{ substeps?: number, wheelSteps?: number, surfaces?: import('./tire.js').Surface[], obstacles?: { collide: (car: object, dt: number) => void } }} [options]
 *   obstacles: what the car can run into (collide.js), checked at each physics substep
 */
export function createVehicle(spec, ground, options = {}) {
  const substeps = options.substeps || 2;
  const wheelSteps = options.wheelSteps || 4;
  const surfaces = options.surfaces || SURFACES;
  const obstacles = options.obstacles || null;

  const m = spec.mass;
  const L = spec.wheelbase;
  const a = L * (1 - spec.frontWeight); // centre of mass to the front axle
  const b = L * spec.frontWeight;
  const mid = (a - b) / 2; // the middle of the wheelbase, where the body is centred
  const [width, height, length] = spec.size;
  const track = (spec.front.track + spec.rear.track) / 2;
  const iy = spec.inertia ? spec.inertia[1] : m * a * b; // yaw
  const ix = spec.inertia ? spec.inertia[0] : 0.85 * iy; // pitch
  const iz = spec.inertia ? spec.inertia[2] : m * (0.36 * track) ** 2; // roll
  const tire = spec.tire;
  const tanPeak = Math.tan(tire.peakAngle);
  const nominalLoad = (m * GRAVITY) / 4;
  const ackermann = spec.ackermann === undefined ? 1 : spec.ackermann;
  const rollArm = 1 - (spec.rollInfluence === undefined ? 1 : spec.rollInfluence);
  const pitchArm = 1 - (spec.pitchInfluence === undefined ? 1 : spec.pitchInfluence);

  const arc = spec.wheelContact === 'arc';
  const tyreK = tire.stiffness || TIRE_SPRING; // N/m, the tyre pressed against the ground (arc contact)
  const wheels = [];
  for (const [axle, z, front] of [[spec.front, a, true], [spec.rear, -b, false]]) {
    const rollingRadius = axle.rollingRadius ?? axle.radius;
    // A solid axle's springs and bump stops sit in from the wheels, so in roll they work at a shorter arm.
    const alpha = axle.solid ? ((axle.springBase || 0.63 * axle.track) / axle.track) ** 2 : 1;
    const beta = axle.solid ? (axle.stopBase || 0.67 * axle.track) / axle.track : 1;
    for (const side of [1, -1]) {
      const load = (m * GRAVITY * (front ? spec.frontWeight : 1 - spec.frontWeight)) / 2;
      const k = (load / GRAVITY) * (2 * Math.PI * axle.freq) ** 2;
      const droop = Math.min(axle.droop, load / k);
      const critical = 2 * Math.sqrt((k * load) / GRAVITY);
      const brakeForce = spec.brakes.maxG * m * GRAVITY * (front ? spec.brakes.bias : 1 - spec.brakes.bias);
      wheels.push({
        front,
        tarmacSlide: axle.tarmacSlide,
        driveRecovery: axle.tarmacDriveRecovery,
        poweredCornering: axle.tarmacPoweredCornering,
        left: side > 0,
        // Wheel centre in the body frame with the car standing on its springs.
        lx: (side * axle.track) / 2,
        ly: axle.radius - spec.cgHeight - (arc ? load / tyreK : 0), // standing, an arc wheel's tyre is pressed in by its load
        arc,
        kt: tyreK,
        solid: !!axle.solid,
        pair: null, // the other wheel of this axle
        hA: (1 + alpha) / 2, hB: (1 - alpha) / 2, // how much of this wheel's travel, and of the other's, its spring sees
        stA: (1 + beta) / 2, stB: (1 - beta) / 2, // the same for its bump stop
        xv: 0, // compression rate, m/s
        xPrev: 0,
        lz: z,
        R: axle.radius,
        R0: axle.radius,
        rollingRadius, // rolling circumference and contact-force moment arm
        rollingRadius0: rollingRadius,
        I: spec.wheelInertia,
        k,
        preload: load - k * droop,
        staticLoad: load,
        bump: axle.bump,
        droop,
        travel: axle.bump + droop,
        cBump: axle.damping[0] * critical,
        cRebound: axle.damping[1] * critical,
        kStop: 6 * k,
        cStop: critical,
        arb: axle.arb,
        brakeMax: (brakeForce * rollingRadius) / 2,
        handMax: front ? 0 : (spec.brakes.handbrakeG * m * GRAVITY * rollingRadius) / 2,
        grip: axle.grip === undefined ? 1 : axle.grip, // this axle's tyres against the car's
        // --- state ---
        x: droop, // compression, from full droop
        shown: droop, // the same, as drawn (a wheel in the air takes a moment to drop)
        load: load,
        omega: 0,
        spin: 0,
        steer: 0,
        sK: 0, // longitudinal slip the tyre has built up
        sA: 0, // lateral, as tan of the slip angle
        slip: 0, // combined, 1 at the grip peak
        normalizedSlipRatio: 0,
        normalizedSlipAngle: 0,
        slipRatio: 0,
        slipAngle: 0,
        fx: 0, // tyre force along and across the wheel, N
        fy: 0,
        contact: true,
        surface: 0,
        absReleaseTime: 0,
        abs: 1,
        absPulse: 1, // brakes.absPulse: the rhythm the vibration reads, pressure share 0..1 (1 at rest)
        absPulseTime: 0,
        brakeGripScale: 1,
        esc: 0, // brake torque stability control is asking of this wheel, N m
        room: 0, // torque the tyre has left for driving or braking, N m
        grab: 0, // all the torque its grip amounts to, N m
        rayT: axle.bump + axle.radius,
        drive: 0, // set by the powertrain
        inertia: spec.wheelInertia,
        // with a driveline: torque on the wheel this wheel step, its inertia with the crawl damping, and the brakes' reach
        tq: 0,
        aI: spec.wheelInertia,
        hold: 0,
        sink: 0, // m it has gone down into soft ground
        dug: 0, // of that, m it has dug by spinning
        wade: 0, // m of water over the ground where it stands
        mix: 0, other: 0, // the share of its contact on a second surface, and which (ground.sample's out.mix, out.other)
        // scratch
        cx: 0, cy: 0, cz: 0, nx: 0, ny: 1, nz: 0, fn: 0, vLong: 0, vLat: 0, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, sumX: 0, sumY: 0,
      });
    }
  }
  const axles = [[wheels[0], wheels[1]], [wheels[2], wheels[3]]];
  for (const [l, r] of axles) { l.pair = r; r.pair = l; }

  // --- tyre pressure (spec.tire.pressure) ---
  // The game sets car.tyres.bar (it decides how long letting down takes). Below the usual
  // pressure a tyre stands lower, grips more (surface.airDown), rolls heavier on hard ground,
  // answers later across, and presses on soft ground with less: air plus its walls' CARCASS.
  const pressure = tire.pressure || null;
  const tyres = pressure ? { bar: pressure.bar } : null;
  let contactP = DEFAULT_CONTACT, rollMul = 1, latMul = 1, airGain = 0;
  const along = (table, x) => {
    if (!table) return 1;
    if (x <= table[0][0]) return table[0][1];
    for (let i = 1; i < table.length; i++) {
      const [x1, y1] = table[i];
      if (x <= x1) { const [x0, y0] = table[i - 1]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
    }
    return table[table.length - 1][1];
  };
  function tyreState() {
    const bar = tyres.bar;
    contactP = bar * 100 + (pressure.carcass === undefined ? CARCASS : pressure.carcass);
    rollMul = along(pressure.roll, bar);
    latMul = along(pressure.lateral, bar);
    airGain = pressure.bar - bar;
    const dR = pressure.radius ? along(pressure.radius, bar) : 0;
    for (const w of wheels) {
      w.R = w.R0 + dR;
      w.rollingRadius = w.rollingRadius0 + dR;
    }
  }
  if (tyres) tyreState();

  // --- wheels as discs (spec.wheelContact: 'arc') ---
  // The ground along the wheel, as points in the wheel's own plane: s forward, u up the
  // suspension's axis, both from the wheel centre at full bump. l is how far the ground
  // there leans across the wheel (as a tangent).
  const ps = new Float64Array(ARC_MAX), pu = new Float64Array(ARC_MAX), pl = new Float64Array(ARC_MAX), tau = new Float64Array(ARC_MAX);
  const psurf = new Int32Array(ARC_MAX);
  let pn = 0;
  let qs = 0, qu = 0, ql = 0, qsurf = 0; // one reading
  let aTx = 0, aTy = 0, aTz = 0, aFx = 0, aFy = 0, aFz = 0, aYx = 0, aYy = 0, aYz = 0, aAx = 0, aAy = 0, aAz = 0, aT = 0; // the wheel being read
  let cNs = 0, cNu = 0, cNl = 0, cPs = 0, cPu = 0, cN = 0, cDeep = 0, cSurf = 0; // what the tyre's contacts add up to
  let arcTop = -Infinity, aSink = 0;
  function arcProbe(sAlong) {
    const x = aTx + aFx * sAlong - aYx * aT, z = aTz + aFz * sAlong - aYz * aT;
    ground.sample(x, z, gs);
    const under = surfaces[gs.surface] || surfaces[0];
    const hgt = (under.rough ? gs.h + under.rough * bumps(x, z, under.wave) : gs.h) - aSink;
    if (hgt > arcTop) arcTop = hgt;
    const dx = x - aTx, dy = hgt - aTy, dz = z - aTz;
    qs = dx * aFx + dy * aFy + dz * aFz;
    qu = dx * aYx + dy * aYy + dz * aYz;
    const lat = gs.nx * aAx + gs.ny * aAy + gs.nz * aAz;
    ql = clamp(lat / Math.sqrt(Math.max(0.1, 1 - lat * lat)), -1.5, 1.5);
    qsurf = gs.surface;
  }
  function arcKeep(sv, uv, lv, surf) {
    ps[pn] = sv; pu[pn] = uv; pl[pn] = lv; psurf[pn] = surf; pn++;
  }
  function arcProfile(R) {
    pn = 0;
    const gap = (2 * ARC_SPAN * R) / (ARC_N - 1);
    let s0 = -ARC_SPAN * R;
    arcProbe(s0);
    arcKeep(qs, qu, ql, qsurf);
    for (let j = 1; j < ARC_N; j++) {
      const s1 = s0 + gap;
      const fromS = ps[pn - 1], fromU = pu[pn - 1];
      arcProbe(s1);
      const rise = qu - fromU;
      if (Math.abs(rise) > ARC_JUMP && Math.abs(rise) > ARC_STEEP * Math.abs(qs - fromS)) {
        // Something stands up between these two: close in on its face from both sides.
        const endS = qs, endU = qu, endL = ql, endSurf = qsurf;
        let lo = s0, hi = s1;
        let loS = fromS, loU = fromU, loL = pl[pn - 1], loSurf = psurf[pn - 1];
        let hiS = endS, hiU = endU, hiL = endL, hiSurf = endSurf;
        for (let n = 0; n < ARC_BISECT; n++) {
          const mid = (lo + hi) / 2;
          arcProbe(mid);
          if (Math.abs(qu - loU) > Math.abs(hiU - qu)) { hi = mid; hiS = qs; hiU = qu; hiL = ql; hiSurf = qsurf; }
          else { lo = mid; loS = qs; loU = qu; loL = ql; loSurf = qsurf; }
        }
        if (lo !== s0) arcKeep(loS, loU, loL, loSurf);
        if (hi !== s1) arcKeep(hiS, hiU, hiL, hiSurf);
        arcKeep(endS, endU, endL, endSurf);
      } else arcKeep(qs, qu, ql, qsurf);
      s0 = s1;
    }
  }
  function arcAdd(N, ns, nu, k) {
    cNs += N * ns; cNu += N * nu; cNl += N * pl[k];
    cPs -= N * ns; cPu -= N * nu; // times the radius, from the centre: where on the tyre
    cN += N;
    if (N > cDeep) { cDeep = N; cSurf = psurf[k]; }
  }
  /**
   * The tyre, its centre at height uc on that outline: the force along the suspension's
   * axis from everywhere it is pressed in. With `full`, also adds up the contacts.
   * A stretch of ground counts where the centre is over it, a corner where the centre is
   * over neither of the stretches that meet there: so flat ground is one contact, a ledge
   * is the ground and its edge, a notch is its two sides.
   */
  function arcPress(uc, R, kt, full) {
    let F = 0;
    if (full) { cNs = cNu = cNl = cPs = cPu = cN = cDeep = 0; cSurf = psurf[pn >> 1]; }
    const last = pn - 1;
    for (let k = 0; k < last; k++) {
      const ds = ps[k + 1] - ps[k], du = pu[k + 1] - pu[k];
      const L2 = ds * ds + du * du;
      const rs = -ps[k], ru = uc - pu[k];
      const t = L2 > 1e-12 ? (rs * ds + ru * du) / L2 : 0;
      tau[k] = t;
      if (t <= 0 || t >= 1) continue;
      if (ds * ru - du * rs <= 0) continue; // the centre is on the wrong side of this stretch: its ends answer for it
      const es = rs - t * ds, eu = ru - t * du; // from the nearest point of the ground to the centre
      const dist = Math.hypot(es, eu);
      if (dist >= R || dist < 1e-6) continue;
      const N = kt * Math.min(R - dist, ARC_DEEP * R);
      F += (N * eu) / dist;
      if (full) arcAdd(N, es / dist, eu / dist, t < 0.5 ? k : k + 1);
    }
    for (let k = 0; k <= last; k++) {
      if (k > 0 && tau[k - 1] < 1) continue;
      if (k < last && tau[k] > 0) continue;
      const es = -ps[k], eu = uc - pu[k];
      const dist = Math.hypot(es, eu);
      if (dist >= R || dist < 1e-6) continue;
      const N = kt * Math.min(R - dist, ARC_DEEP * R);
      F += (N * eu) / dist;
      if (full) arcAdd(N, es / dist, eu / dist, k);
    }
    return F;
  }
  /** What the spring, damper, anti-roll bar and stops push the wheel down with at compression x. */
  function arcSprung(w, x, h) {
    const v = (x - w.xPrev) / h;
    const o = w.pair;
    const c = v > 0 ? w.cBump : w.cRebound;
    if (!w.solid) {
      let f = w.preload + w.k * x + c * v + w.arb * (x - o.x);
      if (x > w.travel) f += w.kStop * (x - w.travel) + (v > 0 ? w.cStop * v : 0);
      else if (x < 0) f += w.kStop * x;
      return f;
    }
    let f = w.preload + w.k * (w.hA * x + w.hB * o.x) + c * (w.hA * v + w.hB * o.xv) + w.arb * (x - o.x);
    const q = w.stA * x + w.stB * o.x, qo = w.stA * o.x + w.stB * x;
    if (q > w.travel) f += w.stA * (w.kStop * (q - w.travel) + (v > 0 ? w.cStop * v : 0));
    else if (q < 0) f += w.stA * w.kStop * q;
    if (qo > w.travel) f += w.stB * w.kStop * (qo - w.travel);
    else if (qo < 0) f += w.stB * w.kStop * qo;
    return f;
  }
  /** Finds where the wheel sits: the tyre's push up the suspension's axis equal to the suspension's push down. */
  function arcSettle(w, h) {
    const R = w.R, kt = w.kt, T = w.travel;
    w.xPrev = w.x;
    let lo = w.x - 0.012, hi = w.x + 0.012;
    let gLo = arcPress(lo - T, R, kt, false) - arcSprung(w, lo, h);
    let gHi = arcPress(hi - T, R, kt, false) - arcSprung(w, hi, h);
    let steps = 9;
    if (!(gLo > 0 && gHi < 0)) {
      // Not near where it was: look over all of its travel, and past it into the stops.
      lo = -0.4 * T; hi = 1.4 * T; steps = 15;
      gLo = arcPress(lo - T, R, kt, false) - arcSprung(w, lo, h);
      gHi = arcPress(hi - T, R, kt, false) - arcSprung(w, hi, h);
    }
    let x;
    if (gHi >= 0) x = hi;
    else if (gLo <= 0) x = lo;
    else {
      for (let n = 0; n < steps; n++) {
        const mid = (lo + hi) / 2;
        const g = arcPress(mid - T, R, kt, false) - arcSprung(w, mid, h);
        if (g > 0) { lo = mid; gLo = g; }
        else { hi = mid; gHi = g; }
      }
      x = lo + ((hi - lo) * gLo) / (gLo - gHi); // the last stretch is as good as straight
    }
    w.x = x;
    w.xv = (x - w.xPrev) / h;
    arcPress(x - T, R, kt, true);
  }
  /** A contact partly on another surface (patchy snow on a road): the grips in proportion. */
  function gripOf(w, surf) {
    const o = surfaces[w.other] || surfaces[0];
    return surf.grip + (o.grip - surf.grip) * w.mix;
  }
  const pt = createPowertrain(spec, wheels);
  const diff = { lock: 0, preload: 0, ratio: 0, ...spec.diff };
  // An axle may have its own (spec.front.diff, spec.rear.diff), over the car's: a freer front one turns in better.
  const diffs = [spec.front.diff ? { ...diff, ...spec.front.diff } : diff, spec.rear.diff ? { ...diff, ...spec.rear.diff } : diff];
  // Centre coupling, four-wheel drive without a transfer case only: { lock: N m s/rad between the axles' mean speeds,
  // capped at preload + ratio * drive torque; handbrakeRelease: true opens it while the handbrake is on }.
  const centre = spec.centre && spec.drive === 'awd' && !spec.driveline ? { lock: 0, preload: 0, ratio: 0, handbrakeRelease: false, ...spec.centre } : null;
  const drivenAxle = (diff.carrierInertia || diff.reverseHandbrakeCarrier) && !spec.driveline && (spec.drive === 'rwd' || spec.drive === 'fwd')
    ? axles[spec.drive === 'rwd' ? 1 : 0] : null;

  // --- driveline (cars with spec.driveline) ---
  // Wheel speeds = J * shaft speeds. Columns: the shaft the gearbox turns (both axles'
  // carriers in four-wheel drive, the rear one in two), then the difference across each
  // open differential, then in two-wheel drive the front carrier, rolling free.
  const dl = pt.driveline;
  const J = new Float64Array(16), M = new Float64Array(16), Mi = new Float64Array(16), W = new Float64Array(16);
  const shaft = new Float64Array(4), push = new Float64Array(4), lam = new Float64Array(4), om = new Float64Array(4), cols = new Float64Array(4);
  let dlKey = -1, dlN = 0;
  function dlBuild() {
    const key = (dl.mode === '2h' ? 0 : 4) + (dl.front ? 2 : 0) + (dl.rear ? 1 : 0);
    if (key === dlKey) return;
    dlKey = key;
    J.fill(0);
    let n = 0;
    if (dl.mode !== '2h') {
      J[n] = J[4 + n] = J[8 + n] = J[12 + n] = 1; n++;
      if (!dl.front) { J[n] = 1; J[4 + n] = -1; n++; }
      if (!dl.rear) { J[8 + n] = 1; J[12 + n] = -1; n++; }
    } else {
      J[8 + n] = J[12 + n] = 1; n++;
      if (!dl.rear) { J[8 + n] = 1; J[12 + n] = -1; n++; }
      J[n] = J[4 + n] = 1; n++;
      if (!dl.front) { J[n] = 1; J[4 + n] = -1; n++; }
    }
    dlN = n;
    for (let k = 0; k < n; k++) cols[k] = J[k] * J[k] + J[4 + k] * J[4 + k] + J[8 + k] * J[8 + k] + J[12 + k] * J[12 + k];
  }
  function dlSolve(hw) {
    dlBuild();
    const n = dlN;
    // Where the shafts are: wheels a lock has just joined are evened out here.
    for (let k = 0; k < n; k++) shaft[k] = (J[k] * wheels[0].omega + J[4 + k] * wheels[1].omega + J[8 + k] * wheels[2].omega + J[12 + k] * wheels[3].omega) / cols[k];
    // Inertia as the shafts see it, with the engine on the first; and what turns them.
    for (let k = 0; k < n; k++) {
      for (let l = k; l < n; l++) {
        const v = J[k] * wheels[0].aI * J[l] + J[4 + k] * wheels[1].aI * J[4 + l] + J[8 + k] * wheels[2].aI * J[8 + l] + J[12 + k] * wheels[3].aI * J[12 + l];
        M[k * 4 + l] = M[l * 4 + k] = v;
      }
      push[k] = hw * (J[k] * wheels[0].tq + J[4 + k] * wheels[1].tq + J[8 + k] * wheels[2].tq + J[12 + k] * wheels[3].tq);
    }
    M[0] += pt.st.reflected;
    push[0] += hw * pt.st.out;
    // Invert (symmetric, positive: no pivoting needed).
    for (let k = 0; k < n; k++) for (let l = 0; l < n; l++) Mi[k * 4 + l] = k === l ? 1 : 0;
    for (let c = 0; c < n; c++) {
      const d = 1 / M[c * 4 + c];
      for (let l = 0; l < n; l++) { M[c * 4 + l] *= d; Mi[c * 4 + l] *= d; }
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r * 4 + c];
        if (f === 0) continue;
        for (let l = 0; l < n; l++) { M[r * 4 + l] -= f * M[c * 4 + l]; Mi[r * 4 + l] -= f * Mi[c * 4 + l]; }
      }
    }
    for (let k = 0; k < n; k++) {
      let dv = 0;
      for (let l = 0; l < n; l++) dv += Mi[k * 4 + l] * push[l];
      shaft[k] += dv;
    }
    for (let i = 0; i < 4; i++) {
      let v = 0;
      for (let k = 0; k < n; k++) v += J[i * 4 + k] * shaft[k];
      om[i] = v;
      for (let j = i; j < 4; j++) {
        let w = 0;
        for (let k = 0; k < n; k++) for (let l = 0; l < n; l++) w += J[i * 4 + k] * Mi[k * 4 + l] * J[j * 4 + l];
        W[i * 4 + j] = W[j * 4 + i] = w;
      }
    }
    // Brakes, the handbrake and rolling resistance: each can take its wheel to a stop
    // and no further, through whatever that wheel is geared to. A few sweeps settle it.
    lam[0] = lam[1] = lam[2] = lam[3] = 0;
    for (let it = 0; it < 4; it++) {
      for (let i = 0; i < 4; i++) {
        const reach = wheels[i].hold;
        if (reach <= 0) continue;
        const next = clamp(lam[i] - om[i] / W[i * 4 + i], -reach, reach);
        const d = next - lam[i];
        if (d === 0) continue;
        lam[i] = next;
        for (let j = 0; j < 4; j++) om[j] += W[j * 4 + i] * d;
      }
    }
    for (let i = 0; i < 4; i++) wheels[i].omega = om[i];
  }

  // Body corners that can touch the ground, in the body frame.
  const hull = [];
  for (const sx of [1, -1]) for (const sz of [1, -1]) for (const y of [spec.clearance - spec.cgHeight, height - spec.cgHeight]) hull.push([(sx * width) / 2, y, mid + (sz * length) / 2]);
  const hullDamping = 2 * Math.sqrt(HULL_SPRING * m * 0.25);
  // spec.hull, when given, is the underside as it is: [x, height above the ground standing, z from the
  // middle of the wheelbase] for each point that can ground (bumpers' lower edges, sills, the belly,
  // the differential housings). They replace the box's lower corners; the roof's stay. Each is checked
  // every step wherever the wheels are, so a ridge between the axles holds the car up.
  const belly = spec.hull ? spec.hull.map(([x, y, z]) => ({ x, y: y - spec.cgHeight, z: mid + z, fn: 0, depth: 0, wx: NaN, wz: NaN, gh: NaN, face: false })) : null;
  const roof = belly ? hull.filter((c) => c[1] > 0) : null;
  // Water: the feet of six columns under the body, and how tall a column is.
  const bodyBottom = (spec.clearance === undefined ? 0.15 : spec.clearance) - spec.cgHeight;
  const wetFeet = [];
  for (const zf of [-0.38, 0, 0.38]) for (const xf of [0.4, -0.4]) wetFeet.push([xf * width, bodyBottom, mid + zf * length]);
  const wetFoot = (width * length) / 6;
  const wetTall = 0.8 * (height - (spec.clearance === undefined ? 0.15 : spec.clearance));
  // Forces the game adds for the next step: world point, then force, six numbers each.
  let pushes = new Float64Array(24), pushN = 0;

  const body = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 };
  // A car ahead (src/slipstream.js sets these, 0..1): the share of the drag its wake takes
  // away, and of the downforce its turbulent air takes with it.
  const air = { draft: 0, dirty: 0 };
  // airYaw: -1..1, left positive, the yaw asked for while off the ground (assist.airYaw). boost: m/s^2 pushed along the car's nose.
  const controls = { steer: 0, throttle: 0, brake: 0, handbrake: 0, reverse: false, releasingThrottle: false, shift: 0, airYaw: 0, boost: 0 };
  const assist = {
    grip: 1,
    abs: true,
    tcs: true,
    wheelspin: 0, // with traction control on: slip, in grip peaks, the driven wheels may run to (0: held at the peak).
    //               Past it they may also spin as far as they are sliding sideways, which is what holds a power slide.
    esc: 0.6, // stability control, 0..1
    slide: 0, // rad the tail may be out before it steps in; under the tyres' peak angle means at the peak
    intent: 0, // rad: the same, for as long as the driver layer says the slide is meant (a handbrake turn). Lets the driven wheels spin too.
    air: 0.5, // in-air righting, 0..1
    airYaw: 0, // rad/s the car spins about its own upright in the air at controls.airYaw = 1 (0: off). Not physics.
  };
  const tel = {
    contacts: [],
    speed: 0, // forward, m/s
    groundSpeed: 0, // speed across the ground plan, m/s
    vLat: 0,
    yawRate: 0,
    beta: 0, // angle between where the car points and where it goes
    tail: 0, // rear axle slip relative to its direction of travel, rad
    tailValid: false,
    tailRate: 0, // rad/s
    slipPeak: 0, // slip angle the tyres peak at on what is under them now, rad
    frontPeak: tire.peakAngle, // front contact peaks, eased across a surface boundary
    frontGrip: 1, // front surface grip relative to tarmac
    ax: 0, // what the driver feels, m/s^2: to the left, and forward
    az: 0,
    rpm: spec.engine.idle,
    gear: 1,
    shiftNeutral: false,
    shift: 0,
    shiftDenied: 0, // manual gearbox: 1 on the step an asked-for gear is refused
    draft: 0, // share of the drag a car ahead takes away (src/slipstream.js), 0..1
    throttle: 0,
    tcs: 0, // 0..1 how hard each assist is working
    abs: 0,
    esc: 0,
    grounded: 4,
    airTime: 0,
    impact: 0, // hardest landing this step, m/s
    belly: 0, // with spec.hull: how many of its points are on the ground, and the weight they carry, N
    bellyLoad: 0,
    wade: 0, // deepest water over the ground at a wheel, m
    waterDragAccel: 0, // horizontal acceleration from water drag alone, m/s²
    submerged: 0, // how much of the body is under water, 0..1
    hit: 0, // hardest knock from a wall or another car this step, m/s
    worldHit: 0, // peak closing speed against a fixed obstacle or terrain face, m/s
    worldImpulseX: 0, worldImpulseZ: 0, // summed normal impulse on the car from these contacts, world axes, N s
    propImpulseX: 0, propImpulseZ: 0, // summed impulse on the car from released props, world axes, N s
    carHit: 0, // peak normal impulse from another car divided by this car's mass, m/s
    carImpulseX: 0, carImpulseZ: 0, // summed normal impulse on the car from other cars, world axes, N s
    propMass: 0, // total kg released by this car during this step
    propImpulse: 0, // largest normal impulse on a released prop this step, N s
    propSpeedLoss: 0, // signed horizontal speed loss from prop impulses alone, m/s
    scrape: 0, // speed along whatever it is rubbing against, m/s
    heading: 0,
  };
  const gs = groundSample();
  const makePose = () => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, w: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
  const prev = makePose();
  const cur = makePose();

  function writePose(p) {
    p.x = body.x; p.y = body.y; p.z = body.z;
    p.qx = body.qx; p.qy = body.qy; p.qz = body.qz; p.qw = body.qw;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      p.w[i * 3] = w.shown - w.droop;
      p.w[i * 3 + 1] = w.steer;
      p.w[i * 3 + 2] = w.spin;
    }
  }

  function reset(at = {}) {
    tel.contacts.length = 0;
    car.contacts.clear(); car.previousContacts.clear();
    if (tyres) tyreState();
    const heading = at.heading || 0;
    const speed = at.speed || 0;
    ground.sample(at.x || 0, at.z || 0, gs);
    body.x = (at.x || 0) + gs.nx * spec.cgHeight;
    body.y = gs.h + gs.ny * spec.cgHeight + (at.drop || 0);
    body.z = (at.z || 0) + gs.nz * spec.cgHeight;
    // Yaw to the heading, then lean the car's up onto the ground's normal.
    const sy = Math.sin(heading / 2);
    const cy = Math.cos(heading / 2);
    let tx = gs.nz, tz = -gs.nx, tw = 1 + gs.ny;
    const tl = Math.hypot(tx, tz, tw);
    tx /= tl; tz /= tl; tw /= tl;
    body.qx = tx * cy - tz * sy;
    body.qy = tw * sy;
    body.qz = tz * cy + tx * sy;
    body.qw = tw * cy;
    if (at.roll) {
      // Tipped about its own length: for tests that start on the roof.
      const sr = Math.sin(at.roll / 2), cr = Math.cos(at.roll / 2);
      const { qx, qy, qz, qw } = body;
      body.qx = qx * cr + qy * sr;
      body.qy = qy * cr - qx * sr;
      body.qz = qz * cr + qw * sr;
      body.qw = qw * cr - qz * sr;
    }
    const { qx, qy, qz, qw } = body;
    body.vx = (at.alongGround ? 2 * (qx*qz + qw*qy) : Math.sin(heading)) * speed;
    body.vy = at.alongGround ? 2 * (qy*qz - qw*qx) * speed : 0;
    body.vz = (at.alongGround ? 1 - 2 * (qx*qx + qy*qy) : Math.cos(heading)) * speed;
    body.wx = body.wy = body.wz = 0;
    // Seed the range at the front contact patches so a start on ice needs no transition.
    let frontPeak = 0, frontGrip = 0;
    for (const w of wheels) {
      Object.assign(w, { sink: 0, dug: 0, wade: 0, x: w.droop, shown: w.droop, xv: 0, xPrev: w.droop, load: w.staticLoad, omega: speed / w.rollingRadius, spin: 0, steer: 0, sK: 0, sA: 0, slip: 0, normalizedSlipRatio: 0, normalizedSlipAngle: 0, slipRatio: 0, slipAngle: 0, fx: 0, fy: 0, contact: true, absReleaseTime: 0, abs: 1, absPulse: 1, absPulseTime: 0, esc: 0, rayT: w.bump + w.R });
      if (w.front) {
        const x = body.x + (1 - 2 * (qy * qy + qz * qz)) * w.lx - 2 * (qx * qy - qw * qz) * spec.cgHeight + 2 * (qx * qz + qw * qy) * w.lz;
        const z = body.z + 2 * (qx * qz - qw * qy) * w.lx - 2 * (qy * qz + qw * qx) * spec.cgHeight + (1 - 2 * (qx * qx + qy * qy)) * w.lz;
        ground.sample(x, z, gs);
        const surface = surfaces[gs.surface] || surfaces[0];
        frontPeak += 0.5 * Math.atan(tanPeak * surface.peak);
        frontGrip += 0.5 * surface.grip * (gs.surface === 0 ? (tire.tarmacLateralScale ?? 1) : 1);
      }
    }
    pt.reset();
    tel.wade = tel.submerged = tel.waterDragAccel = 0;
    if (belly) for (const c of belly) { c.fn = c.depth = 0; c.wx = c.wz = c.gh = NaN; c.face = false; }
    if (speed > 0) {
      const g = spec.gearbox;
      let gear = 1;
      while (gear < g.ratios.length && (speed / wheels[2].rollingRadius) * g.ratios[gear - 1] * g.final * 9.5493 > g.up[1] * spec.engine.redline * 0.92) gear++;
      pt.st.gear = pt.st.nextGear = gear;
      // A rolling start is already in gear. Seed the tachometer from the
      // driven wheels before audio, the HUD or the first physics step sees it.
      const shaft = wheels.reduce((sum, w, i) => sum + w.omega * pt.share[i], 0);
      pt.st.rpm = Math.max(spec.engine.idle, Math.min(spec.engine.redline, shaft * pt.ratio(gear) * 60 / (2 * Math.PI)));
    }
    Object.assign(controls, { steer: 0, throttle: 0, brake: 0, handbrake: 0, reverse: false, releasingThrottle: false, shift: 0, airYaw: 0, boost: 0 });
    air.draft = air.dirty = 0;
    Object.assign(tel, { speed, groundSpeed: at.alongGround ? Math.hypot(body.vx, body.vz) : Math.abs(speed), frontPeak, frontGrip, vLat: 0, yawRate: 0, beta: 0, tail: 0, tailValid: false, tailRate: 0, slipPeak: tire.peakAngle, ax: 0, az: 0, rpm: pt.st.rpm, gear: pt.st.gear, shiftNeutral: false, shift: 0, shiftDenied: 0, draft: 0, throttle: 0, tcs: 0, abs: 0, esc: 0, grounded: 4, airTime: 0, impact: 0, hit: 0, worldHit: 0, carHit: 0, scrape: 0, propMass: 0, propSpeedLoss: 0, propImpulse: 0, worldImpulseX:0, worldImpulseZ:0, propImpulseX:0, propImpulseZ:0, carImpulseX:0, carImpulseZ:0, heading });
    writePose(cur);
    writePose(prev);
  }

  // The body's axes in the world, for heavyAt (written only when something asks: a closure made in
  // the substep would be garbage 120 times a second).
  const ax9 = new Float64Array(9);
  /** How heavy the car is pushed along d at r (from the centre of mass), turning included. */
  function heavyAt(rx, ry, rz, dx, dy, dz) {
    const qx = ry * dz - rz * dy, qy = rz * dx - rx * dz, qz = rx * dy - ry * dx;
    const bx = qx * ax9[0] + qy * ax9[1] + qz * ax9[2], by = qx * ax9[3] + qy * ax9[4] + qz * ax9[5], bz = qx * ax9[6] + qy * ax9[7] + qz * ax9[8];
    return 1 / (1 / m + (bx * bx) / ix + (by * by) / iy + (bz * bz) / iz);
  }

  function substep(h) {
    let { x: px, y: py, z: pz, qx, qy, qz, qw, vx, vy, vz, wx, wy, wz } = body;
    if (tyres) tyreState();

    // Body axes in the world: X left, Y up, Z forward.
    const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
    const xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2;
    const sx = qw * x2, sy = qw * y2, sz = qw * z2;
    const Xx = 1 - (yy + zz), Xy = xy + sz, Xz = xz - sy;
    const Yx = xy - sz, Yy = 1 - (xx + zz), Yz = yz + sx;
    const Zx = xz + sy, Zy = yz - sx, Zz = 1 - (xx + yy);

    const vForward = vx * Zx + vy * Zy + vz * Zz;
    const vLeft = vx * Xx + vy * Xy + vz * Xz;
    if (belly || car.tether) { ax9[0] = Xx; ax9[1] = Xy; ax9[2] = Xz; ax9[3] = Yx; ax9[4] = Yy; ax9[5] = Yz; ax9[6] = Zx; ax9[7] = Zy; ax9[8] = Zz; }

    // Forces and torques on the body, world frame, about the centre of mass.
    let fx = 0, fy = 0, fz = 0, tx = 0, ty = 0, tz = 0;

    // --- air ---
    const speed = Math.hypot(vx, vy, vz);
    // in another car's wake (src/slipstream.js) part of the drag is gone
    const drag = 0.5 * AIR * spec.aero.dragArea * speed * (1 - air.draft);
    fx -= drag * vx; fy -= drag * vy; fz -= drag * vz;
    if (controls.boost) {
      // A boost pad's shove, along the nose (the game says for how long and how hard).
      const push = m * controls.boost;
      fx += Zx * push; fy += Zy * push; fz += Zz * push;
    }
    if (spec.aero.downArea) {
      // Pressing down along the body, split between the axles.
      const down = 0.5 * AIR * spec.aero.downArea * vForward * vForward * (1 - air.dirty);
      const at = a * spec.aero.balance - b * (1 - spec.aero.balance);
      fx -= Yx * down; fy -= Yy * down; fz -= Yz * down;
      // r = Z * at, F = -Y * down  ->  r x F = -(Z x Y) * at * down = X * at * down
      tx += Xx * at * down; ty += Xy * at * down; tz += Xz * at * down;
    }

    // --- 1. suspension ---
    let grounded = 0;
    let highest = -Infinity;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      // The wheel centre at full bump; the ray runs down the body's -Y from here.
      const top = w.ly + w.bump;
      const Tx = px + Xx * w.lx + Yx * top + Zx * w.lz;
      const Ty = py + Xy * w.lx + Yy * top + Zy * w.lz;
      const Tz = pz + Xz * w.lx + Yz * top + Zz * w.lz;
      let rx, ry, rz, cvx, cvy, cvz;
      const sd = Math.sin(w.steer), cd = Math.cos(w.steer);
      if (w.arc) {
        // The wheel's plane: forward, the suspension's axis, and across (to the left).
        aTx = Tx; aTy = Ty; aTz = Tz;
        aFx = Xx * sd + Zx * cd; aFy = Xy * sd + Zy * cd; aFz = Xz * sd + Zz * cd;
        aAx = Xx * cd - Zx * sd; aAy = Xy * cd - Zy * sd; aAz = Xz * cd - Zz * sd;
        aYx = Yx; aYy = Yy; aYz = Yz;
        aT = w.rayT;
        arcTop = -Infinity;
        aSink = w.sink;
        arcProbe(0);
        w.wade = gs.water > gs.h ? gs.water - gs.h : 0;
        // On its side (the suspension's axis within 15 degrees of lying along the ground) a wheel
        // does not stand on anything, as with a ray: the body's corners take it.
        if (Yx * gs.nx + Yy * gs.ny + Yz * gs.nz > 0.25) {
          arcProfile(w.R);
          if (arcTop > highest) highest = arcTop;
        } else pn = 0;
        arcSettle(w, h);
        w.fn = 0;
        w.sumX = w.sumY = 0;
        w.rayT = clamp(w.travel - w.x + w.R, 0.2 * w.R, w.travel + 2 * w.R);
        // The contacts as one: a push along (forward, up the axis, across), and where on the tyre.
        const Fx3 = aFx * cNs + Yx * cNu + aAx * cNl, Fy3 = aFy * cNs + Yy * cNu + aAy * cNl, Fz3 = aFz * cNs + Yz * cNu + aAz * cNl;
        const load = Math.hypot(Fx3, Fy3, Fz3);
        if (load < 1) {
          w.contact = false;
          continue;
        }
        w.contact = true;
        w.surface = cSurf;
        gs.nx = Fx3 / load; gs.ny = Fy3 / load; gs.nz = Fz3 / load;
        gs.surface = cSurf;
        w.nx = gs.nx; w.ny = gs.ny; w.nz = gs.nz;
        const down = w.travel - w.x; // the centre below where it is at full bump
        const as = (w.R * cPs) / cN, au = (w.R * cPu) / cN - down;
        rx = Tx + aFx * as + Yx * au - px; ry = Ty + aFy * as + Yy * au - py; rz = Tz + aFz * as + Yz * au - pz;
        w.cx = rx; w.cy = ry; w.cz = rz;
        cvx = vx + wy * rz - wz * ry;
        cvy = vy + wz * rx - wx * rz;
        cvz = vz + wx * ry - wy * rx;
        if (w.x > w.travel && w.xv > tel.impact) tel.impact = w.xv;
        w.fn = load;
      } else {
        const gx = Tx - Yx * w.rayT;
        const gz = Tz - Yz * w.rayT;
        ground.sample(gx, gz, gs);
        if (gs.h > highest) highest = gs.h;
        // A rough surface's small bumps: the wheels feel them, the body's corners do not.
        const under = surfaces[gs.surface] || surfaces[0];
        const gh = (under.rough ? gs.h + under.rough * bumps(gx, gz, under.wave) : gs.h) - w.sink;
        w.wade = gs.water > gs.h ? gs.water - gs.h : 0;
        const dn = -(Yx * gs.nx + Yy * gs.ny + Yz * gs.nz);
        let x = 0;
        let t = w.travel + w.R;
        if (dn < -0.25) {
          t = ((gx - Tx) * gs.nx + (gh - Ty) * gs.ny + (gz - Tz) * gs.nz) / dn;
          x = w.travel + w.R - t;
        }
        w.fn = 0;
        w.sumX = w.sumY = 0;
        if (x <= 0) {
          w.contact = false;
          w.x = 0;
          w.rayT = w.travel + w.R;
          continue;
        }
        w.contact = true;
        w.x = x;
        w.rayT = clamp(t, 0, w.travel + w.R);
        w.surface = gs.surface;
        w.mix = gs.mix; w.other = gs.other;
        w.nx = gs.nx; w.ny = gs.ny; w.nz = gs.nz;
        // Contact point, relative to the centre of mass.
        rx = Tx - Yx * t - px; ry = Ty - Yy * t - py; rz = Tz - Yz * t - pz;
        w.cx = rx; w.cy = ry; w.cz = rz;
        cvx = vx + wy * rz - wz * ry;
        cvy = vy + wz * rx - wx * rz;
        cvz = vz + wx * ry - wy * rx;
        const rate = (cvx * gs.nx + cvy * gs.ny + cvz * gs.nz) / dn; // compressing > 0
        const xs = x < w.travel ? x : w.travel;
        // The tyre's own give ramps the load in as the wheel touches down.
        let spring = w.preload + w.k * xs;
        let ramp = 1;
        const touch = TIRE_SPRING * x;
        if (touch < spring) { ramp = touch / spring; spring = touch; }
        let fn = spring + (rate > 0 ? w.cBump : w.cRebound) * rate * ramp;
        if (x > w.travel) {
          fn += w.kStop * (x - w.travel) + (rate > 0 ? w.cStop * rate : 0);
          if (rate > tel.impact) tel.impact = rate;
        }
        w.fn = fn;
      }
      // Wheel heading on the ground, and the direction across it (to the left).

      let hx = Xx * sd + Zx * cd, hy = Xy * sd + Zy * cd, hz = Xz * sd + Zz * cd;
      const hn = hx * gs.nx + hy * gs.ny + hz * gs.nz;
      hx -= gs.nx * hn; hy -= gs.ny * hn; hz -= gs.nz * hn;
      const hl = Math.hypot(hx, hy, hz) || 1;
      hx /= hl; hy /= hl; hz /= hl;
      w.ax = hx; w.ay = hy; w.az = hz;
      w.bx = gs.ny * hz - gs.nz * hy;
      w.by = gs.nz * hx - gs.nx * hz;
      w.bz = gs.nx * hy - gs.ny * hx;
      w.vLong = cvx * hx + cvy * hy + cvz * hz;
      w.brakeGripScale = tire.tarmacBraking && w.surface===0 && !w.wade
        ? brakeGripScale(tire.tarmacBraking,w.vLong,controls.brake) : 1;
      w.vLat = cvx * w.bx + cvy * w.by + cvz * w.bz;
    }
    for (const [l, r] of axles) {
      if (!l.arc && l.contact && r.contact) {
        const bar = l.arb * (Math.min(l.x, l.travel) - Math.min(r.x, r.travel));
        l.fn += bar;
        r.fn -= bar;
      }
    }
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      w.load = w.fn > 0 ? w.fn : 0;
      // Soft ground: down to where it bears the tyre, and deeper where the wheel spins. Rolling
      // on, the wheel leaves its hole behind; standing, it comes back up slowly.
      const soft = w.contact ? (surfaces[w.surface] || surfaces[0]).softDepth : 0;
      if (soft) {
        const under = surfaces[w.surface] || surfaces[0];
        const spin = Math.abs(w.omega * w.rollingRadius - w.vLong);
        if (spin > DIG_SLIP) w.dug += DIG_RATE * h * Math.min(1, (spin - DIG_SLIP) / DIG_SLIP);
        w.dug = Math.min(soft, w.dug * Math.exp((-Math.abs(w.vLong) * h) / w.R));
        const want = Math.min(soft, soft * Math.max(0, 1 - under.bearing / contactP) + w.dug);
        const rate = want > w.sink ? 1 / SINK_IN : 1 / SINK_OUT + Math.abs(w.vLong) / w.R;
        w.sink += (want - w.sink) * Math.min(1, h * rate);
      } else if (w.sink > 0) {
        w.dug = 0;
        w.sink -= w.sink * Math.min(1, h * (1 / SINK_OUT + Math.abs(w.vLong) / w.R));
        if (w.sink < 1e-4) w.sink = 0;
      }
      if (w.contact) grounded++;
      if (w.arc) { w.shown = w.x; continue; } // its own damper has already slowed the wheel
      const target = w.contact ? Math.min(w.x, w.travel) : 0;
      w.shown = Math.max(target, w.shown - 4 * h);
    }

    // --- stability control ---
    // The rear axle's slip angle says how far the tail is out. Past the tyres' peak
    // the outer front wheel is braked, which turns the car back and takes some of
    // the front's cornering away, and the throttle is eased.
    let escWork = 0;
    // Blend both limits: the slip feedback and the torque left after cornering.
    const handSpin = clamp(assist.intent / HAND_SPIN_ANGLE, 0, 1);
    wheels[0].esc = wheels[1].esc = 0;
    let peak = 0, frontAngle = 0, frontGrip = 0, fronts = 0;
    for (const w of wheels) {
      if (!w.contact) continue;
      const surface = surfaces[w.surface] || surfaces[0];
      peak += surface.peak;
      if (w.front) {
        frontAngle += Math.atan(tanPeak * surface.peak);
        frontGrip += (w.mix > 0 ? gripOf(w, surface) : surface.grip) * (w.surface === 0 ? (tire.tarmacLateralScale ?? 1) : 1);
        fronts++;
      }
    }
    if (fronts) {
      const blend = h / (0.12 + h);
      tel.frontPeak += (frontAngle / fronts - tel.frontPeak) * blend;
      tel.frontGrip += (frontGrip / fronts - tel.frontGrip) * blend;
    }
    tel.slipPeak = grounded ? (tire.peakAngle * peak) / grounded : tire.peakAngle;
    const groundSpeedSq = vx * vx + vz * vz;
    const measured = grounded >= 3 && groundSpeedSq > TAIL_FROM * TAIL_FROM;
    if (measured) {
      // Slip is relative to the axle in either direction: straight reverse has zero slip.
      const slip = Math.atan2(vLeft - b * (wx * Yx + wy * Yy + wz * Yz), Math.abs(vForward));
      if (tel.tailValid) tel.tailRate += ((slip - tel.tail) / h - tel.tailRate) * Math.min(1, h / 0.05);
      else tel.tailRate = 0;
      tel.tail = slip;
    } else {
      tel.tail = tel.tailRate = 0;
    }
    tel.tailValid = measured;
    if (assist.esc > 0 && measured && groundSpeedSq > ESC_FROM * ESC_FROM && vForward > 1 && controls.handbrake < 0.1) {
      const lim = Math.max(assist.slide, assist.intent, tel.slipPeak);
      const slip = tel.tail;
      const ahead = slip + tel.tailRate * ESC_LEAD;
      const out = Math.abs(ahead) > Math.abs(slip) ? ahead : slip;
      escWork = clamp((Math.abs(out) - lim) / (ESC_BAND * tire.peakAngle), 0, 1) * assist.esc;
      if (escWork > 0) {
        // tail out to the right (slip < 0) is a left turn over-rotating: the right front is the outer one
        const w = wheels[out < 0 ? 1 : 0];
        w.esc = escWork * 0.8 * w.brakeMax;
      }
    }

    // --- 2. powertrain, tyres, wheel spin ---
    pt.st.cutAuthority = !assist.tcs ? 0 : spec.rollingTcsAuthority === undefined ? 1 :
      rollingCutAuthority(vForward,spec.rollingTcsAuthority);
    pt.step(h, controls.throttle * (1 - 0.8 * escWork), controls.reverse, vForward,
      controls.brake, controls.handbrake, controls.releasingThrottle);
    const hw = h / wheelSteps;
    const driveDir = pt.st.gear < 0 ? -1 : 1;
    const parkingBrake = controls.handbrake * (controls.reverse ? (spec.brakes.reverseHandbrakeScale ?? 1) : 1);
    const shaftAxle = (diff.carrierInertia || (diff.reverseHandbrakeCarrier && controls.reverse && parkingBrake > 0)) && drivenAxle;
    let absWork = 0;
    // tire.speedGrip [[m/s, ×], ...]: grip rising with speed, as FH6 has it on paved roads (roadResponse).
    const speedGrip = along(tire.speedGrip, Math.abs(vForward));
    // The beginner bonus covers the road speed bonus instead of compounding it.
    const grip = assist.grip > 1 && speedGrip > 1 ? Math.max(assist.grip, speedGrip) : assist.grip * speedGrip;
    for (let n = 0; n < wheelSteps; n++) {
      let spinSlip = -1;
      for (let i = 0; i < 4; i++) {
        const w = wheels[i];
        let Fx = 0, Fy = 0, damp = 0, brakeCap = Infinity;
        if (w.contact && w.load > 0) {
          const surf = surfaces[w.surface] || surfaces[0];
          const mu = tire.mu * grip * w.grip * (w.mix > 0 ? gripOf(w, surf) : surf.grip) * (surf.airDown ? 1 + surf.airDown * airGain : 1) * clamp(1 - tire.loadSens * (w.load / nominalLoad - 1), 0.6, 1.25);
          const relax = surf.relax ? tire.relax * surf.relax : tire.relax;
          const kPeak = tire.peakRatio * surf.peak;
          const aPeak = tanPeak * surf.peak * latMul;
          const limit = mu * w.load;
          const rise = surf.rise === undefined ? tire.rise : surf.rise, falloff = surf.falloff === undefined ? tire.falloff : surf.falloff;
          const lateralScale = w.surface === 0 ? (tire.tarmacLateralScale ?? 1) : 1;
          // Slip builds toward (slip speed / travel speed) over a relaxation length.
          // Standing still that is a spring; sliding fast it settles at SLIP_CAP.
          const vsx = w.omega * w.rollingRadius - w.vLong;
          const vsy = -w.vLat;
          const vr = Math.max(Math.abs(w.vLong), Math.hypot(vsx, vsy) / SLIP_CAP);
          const q = (vr * hw) / relax;
          if (q > 1e-6) {
            const e = Math.exp(-q);
            let longitudinalDecay = e;
            if (w.driveRecovery?.releaseLengthM && w.sK > 0 && vsx < vr * w.sK &&
                w.vLong > CREEP_V && w.surface === 0 && pt.share[i] > 0 && pt.st.gear > 0 &&
                !controls.reverse && !controls.brake && !controls.handbrake) {
              const straight = straightRecoveryWeight(w.sA / aPeak, w.driveRecovery);
              const moving = Math.min(1, (w.vLong - CREEP_V) / CREEP_V);
              const rate = 1 + moving * straight * (relax / w.driveRecovery.releaseLengthM - 1);
              longitudinalDecay = Math.exp(-q * rate);
            }
            w.sK = w.sK * longitudinalDecay + (vsx / vr) * (1 - longitudinalDecay);
            w.sA = w.sA * e + (vsy / vr) * (1 - e);
          } else {
            w.sK += (vsx * hw) / relax;
            w.sA += (vsy * hw) / relax;
          }
          const nk = w.sK / kPeak, na = w.sA / aPeak;
          w.normalizedSlipRatio = nk;
          w.normalizedSlipAngle = na;
          const s = Math.hypot(nk, na);
          if (s > 1e-9) {
            const f = (limit * tireCurve(s, rise, surf.slide === undefined ? tire.slideGrip : surf.slide, falloff)) / s;
            Fx = f * nk;
            if (Fx*w.vLong < 0) Fx *= w.brakeGripScale;
            Fy = f * na;
            // Fade in the sliding curve as lateral slip approaches its peak.
            // Straight wheelspin can exceed combined slip 1 on its own.
            if (w.tarmacSlide && w.surface === 0 && s > 1) {
              const slide = w.tarmacSlide;
              const mix = slide.lateralStart === undefined ? 1 :
                clamp((Math.abs(na)-slide.lateralStart)/(1-slide.lateralStart),0,1);
              if (mix > 0) {
                const slidingForce = limit * tireCurve(s, tire.rise, slide.grip, slide.falloff) / s;
                const correction = mix*(slidingForce-f);
                Fy += correction*na;
                if (slide.drive && nk*w.vLong > 0) Fx += correction*nk;
              }
            }
            if (w.driveRecovery && w.surface === 0 && w.vLong > 0 && nk > 1 && !controls.reverse && pt.share[i] > 0) {
              const weight = rearDriveRecoveryWeight(nk, na, w.driveRecovery);
              if (weight > 0) {
                const target = limit * tireCurve(s, tire.rise, w.driveRecovery.slidingGrip, tire.falloff) * nk / s;
                Fx += weight * (target - Fx);
              }
            }
          }
          w.slip = s;
          // A tyre that is barely rolling is a spring with nothing to settle it. Damp
          // the rate its tread is deflecting at (not the slip itself, which would add
          // grip to a locked wheel), and only at a crawl.
          const crawl = 1 - (w.vLong / CREEP_V) ** 2;
          if (crawl > 0) {
            const base = 2 * CONTACT_DAMPING * w.load * crawl * crawl * Math.sqrt((mu * rise) / (relax * GRAVITY));
            damp = base / Math.sqrt(kPeak);
            Fx += damp * (vsx - vr * w.sK);
            Fy += (base / Math.sqrt(aPeak)) * (vsy - vr * w.sA);
            const mag = Math.hypot(Fx, Fy);
            if (mag > limit) { Fx *= limit / mag; Fy *= limit / mag; }
          }
          // Stretch the lateral axis after limiting in normalized friction-circle
          // coordinates. Longitudinal force and its available budget keep their units.
          Fy *= lateralScale;
          if (tire.tarmacPeakLateralFraction !== undefined && w.surface === 0 && w.vLong > 0) {
            Fy *= peakLateralGain(na, tire.tarmacPeakLateralFraction);
          }
          if (w.poweredCornering && w.surface === 0 && w.vLong > 0 && pt.share[i] > 0 &&
              pt.st.gear > 0 && !controls.reverse && !controls.brake && !controls.handbrake) {
            Fy *= poweredLateralGain(nk, na, w.poweredCornering);
          }
          // What cornering leaves for driving and braking (the friction circle), as a
          // torque at the wheel. Both assists hold the wheel just under it, and back
          // off further if the tyre gets past its peak anyway.
          const side = tireCurve(Math.min(1, Math.abs(na)), rise, 1, 1);
          w.room = ASSIST_HOLD * limit * w.rollingRadius * Math.sqrt(Math.max(0.05, 1 - side * side));
          w.grab = limit * w.rollingRadius;
          const over = Math.sqrt(Math.max(0.04, 1.21 - na * na));
          // Anti-lock, which also keeps a wheel stability control is braking from locking.
          const modulate = spec.brakes.frontAbs && w.front && w.surface === 0 && assist.abs && controls.brake > 0 && w.vLong > 2.5;
          if (!modulate) w.absReleaseTime = 0;
          if (modulate) {
            stepFrontBrakePressure(w,-nk/over,spec.brakes.frontAbs,hw);
          } else if (((assist.abs && controls.brake > 0) || w.esc > 0) && Math.abs(w.vLong) > 2.5) {
            const want = clamp(1 - (-nk * Math.sign(w.vLong) - over) / (0.6 * over + 0.2), 0, 1);
            w.abs += (want - w.abs) * Math.min(1, hw / 0.015);
            if (assist.abs) brakeCap = w.room*w.brakeGripScale;
          } else w.abs = 1;
          if (pt.share[i] > 0) {
            const normal = assist.wheelspin > 0 ? Math.max(assist.wheelspin, Math.abs(na)) : over;
            const free = normal + handSpin * (Math.max(normal, 2, Math.abs(na)) - normal);
            spinSlip = Math.max(spinSlip, (nk * driveDir - free) / (0.6 * free + 0.2));
          }
          w.sumX += Fx;
          w.sumY += Fy;
        } else {
          w.sK = w.sA = w.slip = w.room = w.grab = 0;
          w.normalizedSlipRatio = w.normalizedSlipAngle = 0;
          w.abs = 1;
          w.absReleaseTime = 0;
        }
        // Wheel spin: drive and the road's reaction, then the brake, which can hold it still.
        let surfRoll = 0;
        if (w.contact) {
          const under = surfaces[w.surface] || surfaces[0];
          surfRoll = under.roll * (under.softDepth ? 1 : rollMul) * w.load * w.rollingRadius;
        }
        const requested = controls.brake * w.brakeMax;
        const applied = Math.min(requested, brakeCap) * w.abs;
        // brakes.absPulse: while the anti-lock holds a front wheel back on tarmac, run frontAbs's
        // release-and-build rhythm for the vibration only; the brake itself is as above.
        if (spec.brakes.absPulse && w.front && w.contact && w.surface === 0 && assist.abs && controls.brake > 0 && w.vLong > 2.5) {
          stepAbsPulse(w, requested > brakeCap || w.abs < 0.99, spec.brakes.absPulse, hw);
        } else { w.absPulse = 1; w.absPulseTime = 0; }
        if (dl || (shaftAxle && pt.share[i] > 0)) {
          // The shafts are solved together below: leave what acts on this wheel.
          w.tq = -w.rollingRadius * Fx;
          w.aI = w.I + hw * w.rollingRadius * w.rollingRadius * damp;
          w.hold = hw * (applied + w.esc * w.abs + parkingBrake * w.handMax + surfRoll);
        } else {
          const free = w.omega + (hw * (w.drive - w.rollingRadius * Fx)) / (w.inertia + hw * w.rollingRadius * w.rollingRadius * damp);
          const hold = (hw * (applied + w.esc * w.abs + parkingBrake * w.handMax + surfRoll)) / w.inertia;
          w.omega = Math.abs(free) <= hold ? 0 : free - Math.sign(free) * hold;
        }
        if (requested > 0) absWork = Math.max(absWork, 1 - applied / requested);
      }
      if (dl) dlSolve(hw);
      else if (shaftAxle) solveAxleShaft(shaftAxle[0],shaftAxle[1],pt.st.reflected,hw,diff);
      // Limited slip: torque from the faster wheel of a driven axle to the slower.
      else {
        for (let k = 0; k < 2; k++) {
          const diff = diffs[k];
          const l = axles[k][0], r = axles[k][1];
          if (pt.share[k * 2] <= 0 || !(diff.lock > 0)) continue;
          const inv = 1 / l.inertia + 1 / r.inertia;
          const d = l.omega - r.omega;
          const cap = diff.preload + diff.ratio * Math.abs(l.drive + r.drive);
          const torque = clamp((d - d / (1 + diff.lock * hw * inv)) / (hw * inv), -cap, cap);
          l.omega -= (torque * hw) / l.inertia;
          r.omega += (torque * hw) / r.inertia;
        }
      }
      // Centre coupling (spec.centre, 'awd' only): the same between the two axles' mean speeds.
      if (centre && !(centre.handbrakeRelease && controls.handbrake > 0.1)) {
        const fl = wheels[0], fr = wheels[1], rl = wheels[2], rr = wheels[3];
        const invF = 0.25 * (1 / fl.inertia + 1 / fr.inertia), invR = 0.25 * (1 / rl.inertia + 1 / rr.inertia), inv = invF + invR;
        const d = 0.5 * (fl.omega + fr.omega) - 0.5 * (rl.omega + rr.omega);
        const cap = centre.preload + centre.ratio * Math.abs(fl.drive + fr.drive + rl.drive + rr.drive);
        const torque = clamp((d - d / (1 + centre.lock * hw * inv)) / (hw * inv), -cap, cap) * 0.5 * hw;
        fl.omega -= torque / fl.inertia; fr.omega -= torque / fr.inertia;
        rl.omega += torque / rl.inertia; rr.omega += torque / rr.inertia;
      }
      // Traction control: back the throttle off as the driven tyres pass their peak.
      const want = assist.tcs ? clamp(1 - spinSlip, 0, 1) : 1;
      pt.st.tcs += (want - pt.st.tcs) * Math.min(1, hw / 0.03);
    }
    // The most torque the driven tyres can put down: an open differential is held to
    // its weaker wheel, a locking one can lean on the other.
    if (assist.tcs) {
      let cap = Infinity, both = 0, spare = Infinity;
      const spin = assist.wheelspin > 0 ? 1 : handSpin;
      const acc = Math.max(0, tel.az * driveDir);
      for (let k = 0; k < 2; k++) {
        const share = 2 * pt.share[2 * k];
        if (!share) continue;
        const [l, r] = axles[k], diff = diffs[k];
        const left = l.room + spin * (l.grab - l.room) + l.inertia * acc / l.rollingRadius;
        const right = r.room + spin * (r.grab - r.room) + r.inertia * acc / r.rollingRadius;
        const weak = Math.min(left, right);
        // Half the axle torque reaches the weak tyre, less at most preload + ratio * torque.
        let axleCap = left + right;
        if (diff.lock <= 0) axleCap = 2 * weak;
        else if (diff.ratio < 0.5) axleCap = Math.min(axleCap, (weak + diff.preload) / (0.5 - diff.ratio));
        cap = Math.min(cap, axleCap / share);
        // With a centre coupling an axle short of grip passes what it cannot use to the other.
        if (centre) { both += axleCap; spare = Math.min(spare, share > centre.ratio ? (axleCap + centre.preload) / (share - centre.ratio) : Infinity); }
      }
      if (centre && cap < Infinity) cap = Math.max(cap, Math.min(both, spare));
      pt.st.cap = grounded ? cap : Infinity;
    } else pt.st.cap = Infinity;

    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      w.spin += w.omega * h;
      if (!w.contact) { w.fx = w.fy = 0; continue; }
      let Fx = (w.fx = w.sumX / wheelSteps);
      let Fy = (w.fy = w.sumY / wheelSteps);
      if (w.sink > 0) {
        // A sunk wheel pushes the ground ahead of it: that holds the car back whether the wheel turns or spins.
        const under = surfaces[w.surface] || surfaces[0];
        const plough = ((under.sinkRoll === undefined ? SINK_ROLL : under.sinkRoll) * w.sink * w.load) / (2 * w.R);
        Fx -= (plough * w.vLong) / (Math.abs(w.vLong) + SINK_CREEP);
      }
      const push = (surfaces[w.surface] || surfaces[0]).push;
      if (push) {
        // Deep loose snow: the wheel throws aside what it runs into, which takes a force growing
        // with the square of the speed, against the way it is moving (sideways too).
        const f = push * Math.hypot(w.vLong, w.vLat);
        Fx -= f * w.vLong; Fy -= f * w.vLat;
      }
      const rolling = Math.max(Math.abs(w.vLong), 1);
      w.slipRatio = (w.omega * w.rollingRadius - w.vLong) / rolling;
      w.slipAngle = Math.atan2(w.vLat, rolling);
      // Load along the ground's normal, at the contact.
      let Fwx = w.nx * w.load, Fwy = w.ny * w.load, Fwz = w.nz * w.load;
      fx += Fwx; fy += Fwy; fz += Fwz;
      tx += w.cy * Fwz - w.cz * Fwy; ty += w.cz * Fwx - w.cx * Fwz; tz += w.cx * Fwy - w.cy * Fwx;
      // Tyre forces act at the contact; rollInfluence / pitchInfluence under 1 lift
      // that point toward the centre of mass, so the body leans and loads up less.
      const beforeTx = tx, beforeTy = ty, beforeTz = tz;
      const up = -(w.cx * Yx + w.cy * Yy + w.cz * Yz);
      Fwx = w.ax * Fx; Fwy = w.ay * Fx; Fwz = w.az * Fx;
      let rx = w.cx + Yx * up * pitchArm, ry = w.cy + Yy * up * pitchArm, rz = w.cz + Yz * up * pitchArm;
      fx += Fwx; fy += Fwy; fz += Fwz;
      tx += ry * Fwz - rz * Fwy; ty += rz * Fwx - rx * Fwz; tz += rx * Fwy - ry * Fwx;
      Fwx = w.bx * Fy; Fwy = w.by * Fy; Fwz = w.bz * Fy;
      rx = w.cx + Yx * up * rollArm; ry = w.cy + Yy * up * rollArm; rz = w.cz + Yz * up * rollArm;
      fx += Fwx; fy += Fwy; fz += Fwz;
      tx += ry * Fwz - rz * Fwy; ty += rz * Fwx - rx * Fwz; tz += rx * Fwy - ry * Fwx;
      if (w.surface === 0 && tire.tarmacYawMomentScale !== undefined) {
        // Scale only this contact's tangential moment about the body-up axis.
        // Normal loads, impact impulses and airborne motion use the rigid-body tensor.
        const yaw = (tx-beforeTx)*Yx + (ty-beforeTy)*Yy + (tz-beforeTz)*Yz;
        const correction = (tire.tarmacYawMomentScale-1)*yaw;
        tx += Yx*correction; ty += Yy*correction; tz += Yz*correction;
      }
    }

    // --- body on the ground ---
    if (belly) {
      // First where each point is, so the stiffness can be shared among those that are down.
      let down = 0;
      for (let i = 0; i < belly.length; i++) {
        const c = belly[i];
        const rx = Xx * c.x + Yx * c.y + Zx * c.z;
        const ry = Xy * c.x + Yy * c.y + Zy * c.z;
        const rz = Xz * c.x + Yz * c.y + Zz * c.z;
        const gx = px + rx, gz = pz + rz;
        ground.sample(gx, gz, gs);
        const depth = (gs.h - (py + ry)) * gs.ny;
        c.depth = depth; c.rx = rx; c.ry = ry; c.rz = rz; c.nx = gs.nx; c.ny = gs.ny; c.nz = gs.nz; c.top = gs.h;
        // The ground under it has stepped up since the last look, by more than moving across a
        // slope would: it has gone in through a face. Where it last was stays as the way back out.
        if (depth <= 0) c.face = false;
        else if (!c.face && gs.h - c.gh > HULL_STEP + HULL_FACE * Math.hypot(gx - c.wx, gz - c.wz)) c.face = true;
        if (!c.face) { c.wx = gx; c.wz = gz; c.gh = gs.h; }
        if (depth > 0) down++;
      }
      let count = 0, carried = 0;
      const shared = BELLY_SPRING / Math.max(1, down / BELLY_SHARE);
      const reach = (BELLY_REACH / h) ** 2 / Math.max(1, down);
      let bellyK = 0, bellyC = 0;
      // Pushed along d at r: how heavy the car is there, turning about its centre included (heavyAt).
      // Stiffness and damping stay inside what one step can follow.
      for (let i = 0; i < belly.length; i++) {
        const c = belly[i];
        if (c.depth <= 0) continue;
        const { rx, ry, rz, nx, ny, nz, top } = c;
        const gx = px + rx, gz = pz + rz;
        const cvx = vx + wy * rz - wz * ry;
        const cvy = vy + wz * rx - wx * rz;
        const cvz = vz + wx * ry - wy * rx;
        let Fx = 0, Fy = 0, Fz = 0;
        if (c.face) {
          // Which way the face looks: down the ground around it. Pushed back toward where it was clear.
          ground.sample(gx + HULL_PROBE, gz, gs); const hxp = Math.min(gs.h, top);
          ground.sample(gx - HULL_PROBE, gz, gs); const hxm = Math.min(gs.h, top);
          ground.sample(gx, gz + HULL_PROBE, gs); const hzp = Math.min(gs.h, top);
          ground.sample(gx, gz - HULL_PROBE, gs); const hzm = Math.min(gs.h, top);
          let ox = hxm - hxp, oz = hzm - hzp;
          let ol = Math.hypot(ox, oz);
          if (ol < 1e-3) { ox = c.wx - gx; oz = c.wz - gz; ol = Math.hypot(ox, oz) || 1; }
          ox /= ol; oz /= ol;
          const heavy = heavyAt(rx, ry, rz, ox, 0, oz);
          bellyK = Math.min(shared, heavy * reach);
          bellyC = (2 * BELLY_DAMPING * Math.sqrt(bellyK * heavy)) / Math.sqrt(Math.max(1, down));
          const into = Math.max(0, (c.wx - gx) * ox + (c.wz - gz) * oz);
          const vo = cvx * ox + cvz * oz;
          const out = Math.min(bellyK * into, 3 * m * GRAVITY) - bellyC * vo;
          if (out > 0) {
            Fx = ox * out; Fz = oz * out;
            // Rubbing up or down the face.
            Fy = (-BELLY_FRICTION * out * cvy) / (Math.abs(cvy) + BELLY_CREEP);
            if (-vo > tel.worldHit) tel.worldHit = -vo;
            tel.worldImpulseX += Fx*h;
            tel.worldImpulseZ += Fz*h;
            if (-vo > tel.hit) tel.hit = -vo;
            if (out > c.fn) c.fn = out;
            count++;
          }
        } else {
          const heavy = heavyAt(rx, ry, rz, nx, ny, nz);
          bellyK = Math.min(shared, heavy * reach);
          bellyC = (2 * BELLY_DAMPING * Math.sqrt(bellyK * heavy)) / Math.sqrt(Math.max(1, down));
          const vn = cvx * nx + cvy * ny + cvz * nz;
          const fn = bellyK * c.depth - bellyC * vn;
          if (fn > 0) {
            if (-vn > tel.impact) tel.impact = -vn;
            const ux = cvx - nx * vn, uy = cvy - ny * vn, uz = cvz - nz * vn;
            const fr = (-BELLY_FRICTION * fn) / (Math.hypot(ux, uy, uz) + BELLY_CREEP);
            Fx = nx * fn + ux * fr; Fy = ny * fn + uy * fr; Fz = nz * fn + uz * fr;
            count++;
            carried += fn * ny;
            if (fn > c.fn) c.fn = fn;
          }
        }
        fx += Fx; fy += Fy; fz += Fz;
        tx += ry * Fz - rz * Fy; ty += rz * Fx - rx * Fz; tz += rx * Fy - ry * Fx;
      }
      tel.belly = count;
      tel.bellyLoad = carried;
    }
    // --- water ---
    let wet = tel.submerged > 0;
    for (let i = 0; i < 4 && !wet; i++) wet = wheels[i].wade > 0;
    tel.wade = Math.max(wheels[0].wade, wheels[1].wade, wheels[2].wade, wheels[3].wade);
    tel.submerged = 0;
    tel.waterDragAccel = 0;
    if (wet) {
      // Six columns under the body: each floats on the water over its foot and is dragged by
      // the water going past it (the current, flowX/flowZ, less the car's own motion).
      let under = 0, waterFx = 0, waterFz = 0;
      for (let i = 0; i < 6; i++) {
        const c = wetFeet[i];
        const rx = Xx * c[0] + Yx * c[1] + Zx * c[2];
        const ry = Xy * c[0] + Yy * c[1] + Zy * c[2];
        const rz = Xz * c[0] + Yz * c[1] + Zz * c[2];
        ground.sample(px + rx, pz + rz, gs);
        const d = Math.min(gs.water - (py + ry), wetTall);
        if (!(d > 0)) continue;
        under += d;
        const ux = vx + wy * rz - wz * ry - (gs.flowX || 0);
        const uy = vy + wz * rx - wx * rz;
        const uz = vz + wx * ry - wy * rx - (gs.flowZ || 0);
        const across = Math.hypot(ux, uz);
        // Facing the flow: its length side-on, its width head-on.
        const face = across > 1e-6 ? (d * (length * Math.abs(ux * Xx + uz * Xz) + width * Math.abs(ux * Zx + uz * Zz))) / (6 * across) : 0;
        const drag = 0.5 * WATER * WATER_DRAG * face * across;
        const Fx = -drag * ux, Fz = -drag * uz;
        waterFx += Fx; waterFz += Fz;
        const Fy = WATER * GRAVITY * FLOAT * wetFoot * d - 0.5 * WATER * WATER_LIFT * wetFoot * Math.abs(uy) * uy;
        fx += Fx; fy += Fy; fz += Fz;
        tx += ry * Fz - rz * Fy; ty += rz * Fx - rx * Fz; tz += rx * Fy - ry * Fx;
      }
      tel.submerged = under / (6 * wetTall);
      tel.waterDragAccel = Math.hypot(waterFx, waterFz) / m;
    }

    // --- a rope to a fixed point (car.tether: a winch) ---
    const rope = car.tether;
    if (rope) {
      const hk = rope.hook;
      const rx = Xx * hk[0] + Yx * hk[1] + Zx * hk[2];
      const ry = Xy * hk[0] + Yy * hk[1] + Zy * hk[2];
      const rz = Xz * hk[0] + Yz * hk[1] + Zz * hk[2];
      let dx = rope.anchor.x - (px + rx), dy = rope.anchor.y - (py + ry), dz = rope.anchor.z - (pz + rz);
      const d = Math.hypot(dx, dy, dz) || 1e-6;
      dx /= d; dy /= d; dz /= d;
      const opening = -((vx + wy * rz - wz * ry) * dx + (vy + wz * rx - wx * rz) * dy + (vz + wx * ry - wy * rx) * dz);
      const heavy = heavyAt(rx, ry, rz, dx, dy, dz);
      const k = Math.min(rope.stiffness || ROPE_SPRING, heavy * (0.5 / h) ** 2);
      const c = 2 * ROPE_DAMPING * Math.sqrt(k * heavy);
      // Reeling in while the drum has the strength; paying out; or held.
      if (rope.reel > 0 && !(rope.tension >= rope.pull)) rope.length = Math.max(rope.min || 0, rope.length - rope.speed * h);
      else if (rope.reel < 0) rope.length += rope.speed * h;
      let T = d > rope.length ? k * (d - rope.length) + c * opening : 0;
      // Past what the brake holds, the drum slips.
      if (T > rope.hold) { T = rope.hold; rope.length = Math.max(rope.length, d - rope.hold / k); }
      if (T < 0) T = 0;
      rope.tension = T;
      rope.distance = d;
      const Fx = dx * T, Fy = dy * T, Fz = dz * T;
      fx += Fx; fy += Fy; fz += Fz;
      tx += ry * Fz - rz * Fy; ty += rz * Fx - rx * Fz; tz += rx * Fy - ry * Fx;
    }
    // --- whatever the game pushes with (car.push) ---
    for (let i = 0; i < pushN; i++) {
      const o = i * 6;
      const rx = pushes[o] - px, ry = pushes[o + 1] - py, rz = pushes[o + 2] - pz;
      const Fx = pushes[o + 3], Fy = pushes[o + 4], Fz = pushes[o + 5];
      fx += Fx; fy += Fy; fz += Fz;
      tx += ry * Fz - rz * Fy; ty += rz * Fx - rx * Fz; tz += rx * Fy - ry * Fx;
    }

    const corners = belly ? roof : hull;
    for (let i = 0; i < corners.length; i++) {
      const c = corners[i];
      const rx = Xx * c[0] + Yx * c[1] + Zx * c[2];
      const ry = Xy * c[0] + Yy * c[1] + Zy * c[2];
      const rz = Xz * c[0] + Yz * c[1] + Zz * c[2];
      if (py + ry > highest + 0.05 && grounded > 0) continue;
      ground.sample(px + rx, pz + rz, gs);
      const depth = (gs.h - (py + ry)) * gs.ny;
      if (depth <= 0) continue;
      const cvx = vx + wy * rz - wz * ry;
      const cvy = vy + wz * rx - wx * rz;
      const cvz = vz + wx * ry - wy * rx;
      const vn = cvx * gs.nx + cvy * gs.ny + cvz * gs.nz;
      const fn = HULL_SPRING * depth - hullDamping * vn;
      if (fn <= 0) continue;
      if (-vn > tel.impact) tel.impact = -vn;
      const ux = cvx - gs.nx * vn, uy = cvy - gs.ny * vn, uz = cvz - gs.nz * vn;
      const fr = (-HULL_FRICTION * fn) / (Math.hypot(ux, uy, uz) + 0.3);
      const Fx = gs.nx * fn + ux * fr, Fy = gs.ny * fn + uy * fr, Fz = gs.nz * fn + uz * fr;
      fx += Fx; fy += Fy; fz += Fz;
      tx += ry * Fz - rz * Fy; ty += rz * Fx - rx * Fz; tz += rx * Fy - ry * Fx;
    }

    // --- 3. integrate ---
    // What the driver feels: everything but gravity, in the body frame.
    tel.ax = (fx * Xx + fy * Xy + fz * Xz) / m;
    tel.az = (fx * Zx + fy * Zy + fz * Zz) / m;
    vx += (fx / m) * h;
    vy += (fy / m - GRAVITY) * h;
    vz += (fz / m) * h;
    const bx = (tx * Xx + ty * Xy + tz * Xz) / ix;
    const by = (tx * Yx + ty * Yy + tz * Yz) / iy;
    const bz = (tx * Zx + ty * Zy + tz * Zz) / iz;
    wx += (Xx * bx + Yx * by + Zx * bz) * h;
    wy += (Xy * bx + Yy * by + Zy * bz) * h;
    wz += (Xz * bx + Yz * by + Zz * bz) * h;
    if (grounded === 0 && assist.air > 0 && tel.airTime > AIR_AFTER) {
      // Off the ground: turn the underside toward the ground below and settle the
      // tumble. Spin about the car's own upright (its heading) is left alone.
      ground.sample(px, pz, gs);
      if (Yx * gs.nx + Yy * gs.ny + Yz * gs.nz > 0) {
        const spin = wx * Yx + wy * Yy + wz * Yz;
        const k = assist.air * h;
        wx += ((Yy * gs.nz - Yz * gs.ny) * AIR_LEVEL - (wx - Yx * spin) * AIR_DAMP) * k;
        wy += ((Yz * gs.nx - Yx * gs.nz) * AIR_LEVEL - (wy - Yy * spin) * AIR_DAMP) * k;
        wz += ((Yx * gs.ny - Yy * gs.nx) * AIR_LEVEL - (wz - Yz * spin) * AIR_DAMP) * k;
      }
    }
    if (grounded === 0 && assist.airYaw > 0 && controls.airYaw && tel.airTime > AIR_AFTER) {
      // Stunt spin: steer in the air turns the car about its own upright. Let go and the spin stays.
      const spin = wx * Yx + wy * Yy + wz * Yz;
      const dw = (clamp(controls.airYaw, -1, 1) * assist.airYaw - spin) * Math.min(1, AIR_YAW_GAIN * h);
      wx += Yx * dw; wy += Yy * dw; wz += Yz * dw;
    }
    px += vx * h; py += vy * h; pz += vz * h;
    const hx2 = 0.5 * h;
    const nqx = qx + hx2 * (wx * qw + wy * qz - wz * qy);
    const nqy = qy + hx2 * (wy * qw + wz * qx - wx * qz);
    const nqz = qz + hx2 * (wz * qw + wx * qy - wy * qx);
    const nqw = qw - hx2 * (wx * qx + wy * qy + wz * qz);
    const ql = Math.hypot(nqx, nqy, nqz, nqw);
    body.x = px; body.y = py; body.z = pz;
    body.qx = nqx / ql; body.qy = nqy / ql; body.qz = nqz / ql; body.qw = nqw / ql;
    body.vx = vx; body.vy = vy; body.vz = vz;
    body.wx = wx; body.wy = wy; body.wz = wz;

    tel.groundSpeed = Math.hypot(vx, vz);
    tel.speed = vForward;
    tel.vLat = vLeft;
    tel.yawRate = wx * Yx + wy * Yy + wz * Yz;
    tel.beta = Math.atan2(vLeft, Math.max(Math.abs(vForward), 1));
    tel.heading = Math.atan2(Zx, Zz);
    tel.grounded = grounded;
    tel.airTime = grounded ? 0 : tel.airTime + h;
    tel.rpm = pt.st.rpm;
    tel.gear = pt.st.gear;
    tel.shiftNeutral = pt.st.shiftNeutral;
    if (pt.st.shift) tel.shift = pt.st.shift;
    if (pt.st.denied) tel.shiftDenied = 1;
    tel.throttle = pt.st.throttle;
    tel.tcs = pt.st.held;
    tel.abs = Math.max(tel.abs, absWork);
    tel.esc = escWork;
  }

  function syncMotion() {
    const { qx, qy, qz, qw, vx, vy, vz, wx, wy, wz } = body;
    const zx = 2 * (qx * qz + qw * qy), zy = 2 * (qy * qz - qw * qx), zz = 1 - 2 * (qx * qx + qy * qy);
    tel.speed = zx * vx + zy * vy + zz * vz;
    tel.vLat = (1 - 2 * (qy * qy + qz * qz)) * vx + 2 * (qx * qy + qw * qz) * vy + 2 * (qx * qz - qw * qy) * vz;
    tel.yawRate = 2 * (qx * qy - qw * qz) * wx + (1 - 2 * (qx * qx + qz * qz)) * wy + 2 * (qy * qz + qw * qx) * wz;
    tel.groundSpeed = Math.hypot(vx, vz);
    tel.beta = Math.atan2(tel.vLat, Math.max(Math.abs(tel.speed), 1));
    tel.heading = Math.atan2(zx, zz);
  }

  const car = {
    contacts: new Map(), previousContacts: new Map(),
    spec,
    body,
    wheels,
    controls,
    assist,
    tel,
    air,
    powertrain: pt,
    hull: belly, // null, or spec.hull's points in the body frame, each with fn: the hardest it pressed on the ground this step, N
    driveline: dl, // null, or { mode: '2h' | '4h' | '4l', front, rear (locked), hold (highest gear, 0: all), stalled }: set its fields
    geometry: { a, b, mid, inertia: [ix, iy, iz] },
    tyres, // null, or { bar }: with spec.tire.pressure, the pressure now (set it)
    /**
     * A rope from a hook on the car to a fixed point, or null. Set it to
     * { hook: [x, y, z] body frame from the centre of mass, anchor: { x, y, z }, length (m),
     *   reel: 1 in, 0 held, -1 out, speed (m/s), pull (N the drum reels in against), hold (N its brake holds),
     *   min? (m it stops reeling at), stiffness? (N/m) }.
     * The car keeps length, tension (N) and distance (m) up to date.
     */
    tether: null,
    /** Pushes on the car through the next step: at the world point (x, y, z), force (fx, fy, fz) in N. */
    push(x, y, z, fx, fy, fz) {
      if (pushN * 6 + 6 > pushes.length) { const more = new Float64Array(pushes.length * 2); more.set(pushes); pushes = more; }
      pushes.set([x, y, z, fx, fy, fz], pushN * 6);
      pushN++;
    },
    reset,
    /** After an external impulse, the next driver tick and the drawn pose need the same body state. */
    sync() { syncMotion(); writePose(cur); },
    /** Advance by dt (the game's fixed step, 1/60 s). */
    step(dt) {
      prev.x = cur.x; prev.y = cur.y; prev.z = cur.z;
      prev.qx = cur.qx; prev.qy = cur.qy; prev.qz = cur.qz; prev.qw = cur.qw;
      for (let i = 0; i < 12; i++) prev.w[i] = cur.w[i];
      tel.contacts.length = 0;
      const previous = car.previousContacts;
      car.previousContacts = car.contacts;
      car.contacts = previous;
      previous.clear();
      car.contactStep = dt;
      tel.abs = tel.impact = tel.hit = tel.worldHit = tel.carHit = tel.scrape = tel.propMass = tel.propSpeedLoss = tel.propImpulse = 0;
      tel.worldImpulseX = tel.worldImpulseZ = tel.propImpulseX = tel.propImpulseZ = tel.carImpulseX = tel.carImpulseZ = 0;
      tel.shift = tel.shiftDenied = 0;
      // manual gearbox: a gear asked for (+1 / -1) goes to the box once
      if (controls.shift) { pt.request(controls.shift); controls.shift = 0; }
      if (belly) for (let i = 0; i < belly.length; i++) belly[i].fn = 0;
      // Ackermann: the inner front wheel runs a tighter circle, so it turns further.
      const tan = Math.tan(controls.steer);
      const lean = (ackermann * spec.front.track * tan) / (2 * L);
      wheels[0].steer = Math.atan(tan / (1 - lean));
      wheels[1].steer = Math.atan(tan / (1 + lean));
      const h = dt / substeps;
      for (let n = 0; n < substeps; n++) {
        substep(h);
        if (obstacles) obstacles.collide(car,h);
      }
      pushN = 0;
      // A later suspension substep can overwrite telemetry after an early impact.
      if (tel.contacts.length) syncMotion();
      writePose(cur);
    },
    /**
     * Where to draw the car, between the last two steps (alpha 0..1).
     * out: { x, y, z, qx, qy, qz, qw, wheels: [{ x, y, z, steer, spin }] }, wheel
     * positions in the body frame.
     */
    pose(alpha, out) {
      const u = 1 - alpha;
      out.x = prev.x * u + cur.x * alpha;
      out.y = prev.y * u + cur.y * alpha;
      out.z = prev.z * u + cur.z * alpha;
      const dot = prev.qx * cur.qx + prev.qy * cur.qy + prev.qz * cur.qz + prev.qw * cur.qw;
      const s = dot < 0 ? -alpha : alpha;
      const x = prev.qx * u + cur.qx * s, y = prev.qy * u + cur.qy * s, z = prev.qz * u + cur.qz * s, w = prev.qw * u + cur.qw * s;
      const l = Math.hypot(x, y, z, w);
      out.qx = x / l; out.qy = y / l; out.qz = z / l; out.qw = w / l;
      if (!out.wheels) out.wheels = wheels.map(() => ({ x: 0, y: 0, z: 0, steer: 0, spin: 0 }));
      for (let i = 0; i < 4; i++) {
        const wh = wheels[i], o = out.wheels[i];
        o.x = wh.lx;
        o.y = wh.ly + prev.w[i * 3] * u + cur.w[i * 3] * alpha;
        o.z = wh.lz;
        o.steer = prev.w[i * 3 + 1] * u + cur.w[i * 3 + 1] * alpha;
        o.spin = prev.w[i * 3 + 2] * u + cur.w[i * 3 + 2] * alpha;
      }
      return out;
    },
  };
  return car;
}
