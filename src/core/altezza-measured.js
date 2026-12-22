// Everything fitted to the Altezza C461's FH6 recordings, put on a car together.
// cars.altezzaMeasured is cars.altezza through this; no other car or preset gets any
// of it. Each step and where its numbers came from is in docs/fh6-research/.
//
//   createVehicle(cars.altezzaMeasured, ground)
//   Object.assign(driver.options, ALTEZZA_DRIVER)          // after applyLevel: its keyboard steering
//   world gate: obstacles.wall(…, { ...altezzaGateResponse }) // its yard-gate fit
//   G meter: createAccelerationObserver(altezzaAccelerationSeconds)
//
// The order follows the archived sandbox's "production" arm (9ca2422 sandbox/main.js):
// road lateral response → rolling traction → road braking (+ guide braking table) →
// front ABS → engine overrun → rear drive recovery with force release → measured
// upshift and braking downshift (road threshold) → corner suspension (combined) →
// power slide → powered cornering, and the 14-point body outline.
import { withLateralResponse, altezzaRoadResponse, withCornerSuspension, altezzaCornerSuspension } from './lateral-response.js';
import { withRollingTraction, altezzaRollingTraction, withRearSlide, altezzaPowerSlide } from './rolling-traction.js';
import { withRoadBraking, altezzaRoadBraking, withFrontBrakeModulation, altezzaFrontAbs } from './braking-response.js';
import { withEngineOverrun, altezzaEngineOverrun } from './engine-overrun.js';
import { withRearDriveRecovery, altezzaRearForceRelease } from './rear-drive-recovery.js';
import { altezzaRoadUpshift, altezzaBrakeDownshift, altezzaRearRollingRadius, altezzaReverseHandbrake } from './upshift.js';
import { withPoweredCornering, altezzaPoweredCornering } from './powered-cornering.js';
import { altezzaGuideBrake } from './speed-profile.js';
import { altezzaMeasuredFootprint } from './footprint.js';
import { altezzaKeyboardSteering } from './recorded-steering.js';

/** Driver-layer options of the measured car: low-speed keyboard return and steering gain (B5). */
export const ALTEZZA_DRIVER = Object.freeze({ keyboardSteering: altezzaKeyboardSteering });

/** spec: the Altezza (cars.altezza or a copy). Returns a new spec; the one passed in is not changed. */
export function withAltezzaCalibration(spec) {
  let s = withLateralResponse(spec, altezzaRoadResponse); // B1
  s = withRollingTraction(s, altezzaRollingTraction); // B4
  s = withRoadBraking(s, altezzaRoadBraking); // B7
  s = { ...s, brakes: { ...s.brakes, guideCurve: altezzaGuideBrake } };
  s = withFrontBrakeModulation(s, altezzaFrontAbs); // B7
  s = withEngineOverrun(s, altezzaEngineOverrun);
  s = withRearDriveRecovery(s, altezzaRearForceRelease); // B3
  s = { ...s, // B8, B9
    gearbox: { ...s.gearbox, upshift: altezzaRoadUpshift, brakingDownshift: altezzaBrakeDownshift, reverseHandbrake: altezzaReverseHandbrake },
    rear: { ...s.rear, rollingRadius: altezzaRearRollingRadius },
    brakes: { ...s.brakes, reverseHandbrakeScale: 1.15 },
    diff: { ...s.diff, reverseHandbrakeCarrier: true },
  };
  s = withCornerSuspension(s, altezzaCornerSuspension.combined); // B1
  s = withRearSlide(s, altezzaPowerSlide); // B4
  s = withPoweredCornering(s, altezzaPoweredCornering); // B2
  s = { ...s, footprint: altezzaMeasuredFootprint }; // B10
  return s;
}
