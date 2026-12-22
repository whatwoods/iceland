// Feel presets: one car made to drive in a different manner, for games that want
// something other than the car as it is. Each is a change to the car's numbers
// (still physics: grippier or more forgiving tyres, a locked differential, more
// lock) plus the assists that suit it.
//
//   const feel = FEELS.arcade;
//   const car = createVehicle(applyFeel(cars.coupe, 'arcade'), ground);
//   const driver = createDriver(car);
//   applyLevel(car, driver, 'normal', feel);

// Measured on FH6 for roadResponse, and used by the other road presets as well:
// the fronts turn at most this fast (both ways), and a lifted pedal takes the
// engine's load off over a fifth of a second rather than at once.
import { withShiftProfile } from './upshift.js';
import { ABS_PRESSURE } from './braking-response.js';

const RACK = { turnRadS: 105 * Math.PI / 180, returnRadS: 105 * Math.PI / 180, rampSeconds: 0.01 };
const THROTTLE_EASE = 5; // full engine load let off per second on a pedal lift
// roadResponse's grip with speed: FH6's Altezza holds 1.08 g at 80 km/h and 1.24 g at 120 and
// 160 km/h on paved roads, which no stock speed table explains; ×1.13 from 120 km/h gives the
// core's Altezza 1.24 / 1.26 g there and leaves 80 km/h and below as it was.
const SPEED_GRIP = [[80 / 3.6, 1], [120 / 3.6, 1.13]];

// keep: driver settings the preset holds at every assist level (applyLevel puts them last).
export const FEELS = {
  // The car as specified, with the rack's speed and an eased lift.
  sim: { label: '写实', tune(s) { s.engine.throttleReleaseRate = THROTTLE_EASE; }, assist: { rackMotion: RACK }, car: {} },

  roadResponse: {
    label: '实测驾驶响应',
    tune(s) {
    // Scale each car's tyre from the calibrated road reference; retain axle and surface physics.
    s.tire.mu *= 1.32 / 1.12;
    s.tire.peakAngle *= (6.5 * Math.PI / 180) / 0.14;
    s.tire.peakRatio *= (1 / 9) / 0.1;
    s.tire.relax *= 0.85 / 0.25;
    s.tire.rise = 3;
    s.tire.speedGrip = SPEED_GRIP;
    s.engine.throttleReleaseRate = THROTTLE_EASE;
    // The FH6 mechanisms the user had on after the 12-04 test drive, unless the car has its own
    // (the measured Altezza's are fitted): the shift's torque gap and downshifts under braking, the
    // front ABS's pressure release in the vibration, and a two-wheel-drive car's carrier spinning up with its wheels.
    if (!s.gearbox.upshift) s.gearbox = withShiftProfile(s).gearbox;
    // The front ABS's rhythm goes to the vibration only (absPulse): as a brake (frontAbs) it was fitted
    // braking straight and, letting the fronts run past their peak, all but took the steering away.
    if (!s.brakes.frontAbs && !s.brakes.absPulse) s.brakes.absPulse = ABS_PRESSURE;
    if (s.drive !== 'awd' && !s.driveline && s.diff.carrierInertia === undefined) s.diff.carrierInertia = true;
    },
    assist: { holdSteeringSpeed: true, manualHandbrakeSteer: true, manualSlideRecovery: true, lift: 0,
      rackMotion: RACK,
      gamepadSteering: {
        echo: [0, 0, 0, 0, 0, 0, 3, 7, 12, 18, 25, 36, 49, 62, 74, 86, 99, 113, 127, 127, 127],
        // At 80 km/h, echo 49 gives 1.86 degrees and echo 127 about 8 degrees.
        wheelExponent: Math.log(1.86 / 8) / Math.log(49 / 127),
        fullAngle: [[80 / 3.6, 8 * Math.PI / 180], [120 / 3.6, 4.88 * Math.PI / 180]],
      } },
    car: {}, wall: { friction: 0.2, restitution: 0.3, maxBounce: 8 },
  },

  // More grip than a road car has, little lost past the limit, quick to answer and
  // flat through corners: mistakes cost less and the car goes where it is pointed.
  arcade: {
    label: '街机',
    tune(s) {
      s.tire.mu *= 1.25;
      s.tire.slideGrip = 0.95;
      s.tire.falloff = 4;
      s.tire.relax *= 0.6;
      s.tire.loadSens *= 0.5;
      s.rollInfluence = 0.5;
      s.pitchInfluence = 0.7;
      s.brakes.maxG *= 1.25;
      s.aero.downArea += 0.6;
      s.engine.throttleReleaseRate = THROTTLE_EASE;
    },
    assist: { steerRate: 8, steerSpeedDecay: 0.04, slipLimit: 0.9, countersteer: 1, rackMotion: RACK },
    car: {},
  },

  // A slide costs almost no grip, the tail goes first, both rear wheels spin
  // together and there is lock to hold a big angle. The front wheels follow the way
  // the car is travelling, so steering sets the angle of the slide. Traction control
  // lets the rear wheels spin, but no further than they are sliding sideways, and
  // stability control lets the tail out a long way before it steps in: between them a
  // slide holds with the pedal flat. At the levels with those two off it is all the
  // driver's.
  drift: {
    label: '漂移',
    tune(s) {
      s.tire.slideGrip = 0.96;
      s.tire.falloff = 5;
      s.tire.peakAngle *= 1.25;
      s.rear.grip = 0.92 * (s.rear.grip === undefined ? 1 : s.rear.grip);
      s.maxSteer = Math.max(s.maxSteer, 0.85);
      s.diff = { lock: 600, preload: 150, ratio: 0.9 };
      s.engine.power *= 1.25;
      s.brakes.handbrakeG = 1.4;
      s.engine.throttleReleaseRate = THROTTLE_EASE;
    },
    // No rack limit: the fronts follow the slide's travel and must get there in time.
    assist: { slipLimit: 1.1, countersteer: 1, steerRate: 8, steerReturn: 14, lift: 0 },
    // The slide is caught for the driver after the handbrake too, at every level.
    keep: { manualSlideRecovery: false },
    car: { wheelspin: 2, slide: 0.6 },
  },
};

/** A copy of the car's spec with the preset's changes made. */
export function applyFeel(spec, name) {
  const s = JSON.parse(JSON.stringify(spec));
  (FEELS[name] || FEELS.sim).tune(s);
  return s;
}
