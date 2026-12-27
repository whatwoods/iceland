// What a car can really do at an assist level: braking and cornering measured on a flat road
// with the car itself, for the driving line's advised speeds. Estimating them from the tyre's
// mu does not know the assist level, the ABS or the load transfer: a quick car's brakes come out
// up to a third too strong (the line turns red too late to stop) and the easy level's extra grip
// is missed (it turns red too early).
//
//   const measured = measureLimits(car.spec, { level: 'normal', feel: FEELS.roadResponse, surface: SURFACE.asphalt });
//   createDrivingLine(path, car.spec, { height, measured, share: 0.7 });
//
// About 0.1 s a call on a desktop. A phone game measures offline and stores the numbers.
import { createVehicle } from './vehicle.js';
import { createDriver, applyLevel } from './driver.js';
import { flatGround } from './ground.js';

const DT = 1 / 120;

/**
 * options: level (assist level, 'normal'), feel (the preset the spec was tuned with), surface (index, 0);
 *   slow, fast: the two speeds measured at, m/s. Take them from the bends of the game's own roads.
 * brake: a curve for speed-profile.js, the mean deceleration with the pedal down.
 * lateral: m/s² held at `slow` with the tail in line. lateralFast: the same at `fast`.
 * @returns {{ brake: { lowSpeed: number, highSpeed: number, lowDecel: number, highDecel: number }, lateral: number, lateralFast: number }}
 */
export function measureLimits(spec, { level = 'normal', feel, surface = 0, slow = 20, fast = 38 } = {}) {
  if (!(slow > 0 && fast > slow)) throw new RangeError('Invalid measuring speeds');
  const run = (v0) => {
    const car = createVehicle(spec, flatGround(0, surface)), driver = createDriver(car);
    applyLevel(car, driver, level, feel);
    const step = (steer, throttle, brake) => { driver.update(DT, { steer, throttle, brake }); car.step(DT); };
    for (let i = 0; i < 60 / DT && car.tel.groundSpeed < v0; i++) step(0, 1, 0);
    return { car, step };
  };
  const braking = (v0) => {
    const { car, step } = run(v0), a = car.tel.groundSpeed;
    let n = 0;
    while (car.tel.groundSpeed > a * 0.6 && n < 10 / DT) { step(0, 0, 1); n++; }
    return { v: a * 0.8, decel: (a - car.tel.groundSpeed) / (n * DT) };
  };
  // Speed held, the wheel put over in half a second: the last second's mean, at the best of five angles.
  const cornering = (v0) => {
    let best = 0;
    for (const steer of [0.3, 0.45, 0.6, 0.8, 1]) {
      const { car, step } = run(v0);
      let sum = 0, n = 0;
      for (let i = 0; i < 3 / DT; i++) {
        step(steer * Math.min(1, i * DT / 0.5), car.tel.groundSpeed < v0 ? 1 : 0.2, 0);
        if (i * DT > 2) { sum += Math.abs(car.tel.yawRate) * car.tel.groundSpeed; n++; }
      }
      if (Math.abs(car.tel.tail) < 0.2) best = Math.max(best, sum / n); // a slide is not a corner
    }
    return best;
  };
  const b0 = braking(slow), b1 = braking(fast);
  return { brake: { lowSpeed: b0.v, highSpeed: b1.v, lowDecel: b0.decel, highDecel: b1.decel }, lateral: cornering(slow), lateralFast: cornering(fast) };
}
