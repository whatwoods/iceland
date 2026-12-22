const brakeFront = [.2, 0, .5, .06, 1, .1, 8, .5];
const brakeRear = [.2, 0, .5, .04, 1, .08, 5, .4];
// brakes.absPulse: how far the left trigger swings with the anti-lock's rhythm (FH6's Altezza
// telemetry swings about 7 points of full scale peak to valley); 0.4 is the rhythm's floor.
const ABS_PULSE_TRIGGER = .12, ABS_PULSE_FLOOR = .4;
const driveSlip = [.6, 0, 1, .15, 5, .3, 40, .6];
const frontCorner = [.2, 0, 3, .15, 6, 0];
const waterLeft = [0, 0, 5, .5, 20, 1], waterRight = [0, 0, 10, .5, 50, 1];
const wall = [0, 0, 50, .6, 275, 1], wallTime = [0, .2, 50, .55, 275, .78];
const bodywork = [0, 0, 1, 1, 500, 1.8];
const carLeftTime = [1, .16, 200, .2, 500, .32], carRightTime = [1, .16, 200, .24, 500, .34];
const propLeft = [.3, 0, 7, .5, 100, 1], propRight = [.1, 0, 4.999998, .7];
const propLeftTime = [.5, 0, 3, .2, 50, .6], propRightTime = [.1, 0, 5.000002, .25];
const genericImpact = { wallScale: 1, propLeft, propRight, propLeftTime, propRightTime };
const impacts = {
    controller: genericImpact,
    '045e:0b00': { wallScale: .9, propLeft: [.3, 0, 6.999998, .5, 100, 1], propRight: [.1, 0, 4.999998, .45],
        propLeftTime: [.5, 0, 3.000002, .3, 50, .6], propRightTime: [.1, 0, 5.000002, .345] },
    '045e:02d1': { ...genericImpact, propLeft: [.3, 0, 7, .6, 100, 1], propRight: [.1, 0, 4.999998, .8] },
    wheel: { ...genericImpact, propLeft: [5, 0, 15, .3, 50, .6], propRight: [.1, 0, 4.999998, .5], propLeftTime: [5, 0, 15, .2, 50, .4] },
};
/** Generic XInput names may omit the product identity. Use the default in that case. */
export function collisionProfileForGamepad(id) {
    const ids = /\bvendor\s*:\s*([\da-f]{4})\b.*?\bproduct\s*:\s*([\da-f]{4})\b/i.exec(id)
        ?? /\bvid[_:]([\da-f]{4})&pid[_:]([\da-f]{4})\b/i.exec(id)
        ?? /^([\da-f]{4})[-:]([\da-f]{4})(?:[-:\s]|$)/i.exec(id);
    if (ids?.[1].toLowerCase() === '045e') {
        const product = ids[2].toLowerCase();
        if (product === '0b00')
            return '045e:0b00';
        if (product === '02d1')
            return '045e:02d1';
    }
    return 'controller';
}
const unit = (v) => Math.max(0, Math.min(1, v));
const ramp = (x, start, end) => unit((x - start) / (end - start));
function sample(points, x) {
    if (x <= points[0])
        return points[1];
    for (let i = 2; i < points.length; i += 2) {
        if (x <= points[i])
            return points[i - 1] + (points[i + 1] - points[i - 1]) * ramp(x, points[i - 2], points[i]);
    }
    return points[points.length - 1];
}
function pulse() {
    let level = 0, slope = 0;
    return {
        get value() { return level; },
        advance(dt) { level = Math.max(0, level - slope * dt); return level; },
        start(peak, seconds) {
            if (peak > 0 && seconds > 0 && unit(peak) >= level) {
                level = unit(peak);
                slope = level / seconds;
            }
            return level;
        },
        reset() { level = slope = 0; },
    };
}
/** Grip component for fixed-world contacts. Closing speed in m/s. */
export function createWorldImpactVibration() {
    const envelope = pulse();
    return {
        reset: envelope.reset,
        step(closing, dt, profile = 'controller') {
            if (!Number.isFinite(dt) || dt < 0)
                return envelope.value;
            envelope.advance(dt);
            if (closing > .08) {
                const x = 5 * closing;
                const scale = impacts[profile].wallScale;
                envelope.start(sample(wall, x) * scale, sample(wallTime, x) * scale);
            }
            return envelope.value;
        },
    };
}
/** A null gear denotes an open shift through neutral. Zero or reverse clears
 * the forward-gear history. Seconds of decay are a Web calibration. */
export function createShiftVibration() {
    const envelope = pulse();
    let previous = 0;
    return {
        reset() { previous = 0; envelope.reset(); },
        step(gear, dt) {
            if (!(dt >= 0 && Number.isFinite(dt)))
                return envelope.value;
            envelope.advance(dt);
            if (gear !== null) {
                if (previous > 0 && gear > 0 && gear !== previous)
                    envelope.start(.4, .09);
                previous = gear;
            }
            return envelope.value;
        },
    };
}
function defaultSurface(id) {
    if (id === 6 || id === 7)
        return 'snow';
    return id < 2 ? 'tarmac' : 'offroad';
}
/** Strong motor contribution of one loaded rear tyre. Slip is in units of
 * lateral peak slip. Idle/contact gating and mixing belong to the caller. */
export function rearCorneringVibration(slip, surface) {
    return (surface === 'offroad' ? .4 : .3) * ramp(Math.abs(slip), .8, 5);
}
/** Accumulate one supported tyre into a zeroed or partially mixed output frame. */
export function mixTireVibration(frame, w, front, driven, gear, speed, braking, accelerating, surface) {
    if (!w.contact || w.load <= 0)
        return;
    const dirt = surface === 'offroad';
    const ratio = w.normalizedSlipRatio;
    const angle = Math.abs(w.normalizedSlipAngle);
    if (speed > .5) {
        frame.strong = Math.max(frame.strong, front ? .2 * ramp(angle, 1.5, 6) : rearCorneringVibration(angle, surface));
        frame.weak = Math.max(frame.weak, front ? sample(frontCorner, angle) : .3 * ramp(ratio, .5, 50));
        frame.strong = Math.max(frame.strong, (front || dirt ? .3 : .2) * ramp(-ratio, 1, 10));
    }
    if (gear < 0) {
        if (driven)
            frame.leftTrigger = Math.max(frame.leftTrigger, .3 * ramp(-ratio, 1, 30));
    }
    else {
        if (braking) {
            let level = sample(front ? brakeFront : brakeRear, -ratio);
            if (front && w.absPulse < 1)
                level += ABS_PULSE_TRIGGER * Math.max(0, w.absPulse - ABS_PULSE_FLOOR);
            frame.leftTrigger = Math.max(frame.leftTrigger, level);
        }
        if (accelerating && driven)
            frame.rightTrigger = Math.max(frame.rightTrigger, sample(driveSlip, ratio));
    }
}
/** Call after physics and car contacts. Older telemetry uses sceneryHit captured
 * immediately after vehicle.step, before collideCars. */
export function createVehicleHaptics(surfaceFor = defaultSurface, collisionProfile = 'controller') {
    const frame = { strong: 0, weak: 0, leftTrigger: 0, rightTrigger: 0 };
    const wallImpact = createWorldImpactVibration(), carLeft = pulse(), carRight = pulse();
    const propL = pulse(), propR = pulse(), shift = createShiftVibration();
    const envelopes = [carLeft, carRight, propL, propR];
    let previousVy = 0, initialized = false;
    // Combine fragments of a single blow over at most one 25 Hz output interval.
    // Anchor the window at its first release; a long row of props cannot extend it.
    let fragmentAge = Infinity, fragmentX = 0, fragmentZ = 0;
    function resetCollisions() {
        fragmentAge = Infinity;
        fragmentX = fragmentZ = 0;
        wallImpact.reset();
        for (const envelope of envelopes)
            envelope.reset();
    }
    function reset() {
        initialized = false;
        shift.reset();
        resetCollisions();
        frame.strong = frame.weak = frame.leftTrigger = frame.rightTrigger = 0;
    }
    return {
        frame, reset,
        setCollisionProfile(profile) {
            if (collisionProfile === profile)
                return;
            collisionProfile = profile;
            resetCollisions();
        },
        step(car, dt, sceneryHit = car.tel.hit) {
            if (!(dt > 0 && Number.isFinite(dt)))
                return frame;
            const { body, tel, controls } = car;
            const ay = initialized ? (body.vy - previousVy) / dt : 0;
            for (const envelope of envelopes)
                envelope.advance(dt);
            const shiftLevel = shift.step(tel.shiftNeutral ? null : tel.gear, dt);
            previousVy = body.vy;
            initialized = true;
            // The XML's collision input unit is unknown. These three scales are Web tuning.
            fragmentAge += dt;
            if (tel.propImpulse > 0) {
                let impulse = tel.propImpulse;
                if (tel.propImpulseX !== undefined && tel.propImpulseZ !== undefined) {
                    if (fragmentAge >= .04 - 1e-12) {
                        fragmentAge = 0;
                        fragmentX = fragmentZ = 0;
                    }
                    fragmentX += tel.propImpulseX;
                    fragmentZ += tel.propImpulseZ;
                    impulse = Math.max(impulse, Math.hypot(fragmentX, fragmentZ));
                }
                const x = impulse / 20;
                const device = impacts[collisionProfile];
                propL.start(sample(device.propLeft, x), sample(device.propLeftTime, x));
                propR.start(sample(device.propRight, x), sample(device.propRightTime, x));
            }
            const worldHit = tel.worldHit ?? (sceneryHit > tel.propImpulse / car.spec.mass + 1e-6 ? sceneryHit : 0);
            let carHit = tel.carHit ?? (tel.hit > sceneryHit ? tel.hit : 0);
            for (const e of tel.contacts || []) {
                if (e.material === 'car' && e.first) carHit = Math.max(carHit,e.closing);
            }
            const wallLevel = wallImpact.step(worldHit, dt, collisionProfile);
            if (carHit > .08) {
                const x = .12 * carHit;
                carLeft.start(sample(bodywork, x), sample(carLeftTime, x));
                carRight.start(sample(bodywork, x), sample(carRightTime, x));
            }
            frame.strong = Math.max(wallLevel, carLeft.value, propL.value);
            frame.weak = Math.max(wallLevel, carRight.value, propR.value, shiftLevel);
            for (const e of tel.contacts || []) {
                const rub = Math.min(.28, Math.sqrt(e.frictionWork / car.spec.mass)*.18);
                frame.weak = Math.max(frame.weak, rub);
                frame.strong = Math.max(frame.strong, Math.min(1, e.delta*.08));
            }
            // The next substep can unload the tyre before the pad reads the brake pulse.
            frame.leftTrigger = controls.brake && worldHit > 0 ? frame.leftTrigger : 0;
            frame.rightTrigger = 0;
            const water = tel.waterDragAccel;
            if (water !== undefined && water > 0) {
                frame.strong = Math.max(frame.strong, sample(waterLeft, water));
                frame.weak = Math.max(frame.weak, sample(waterRight, water));
            }
            for (let i = 0; i < car.wheels.length; i++) {
                const w = car.wheels[i];
                if (!w.contact || w.load <= 0)
                    continue;
                const surface = surfaceFor(w.surface), front = i < 2;
                if (surface === 'tarmac')
                    frame.strong = Math.max(frame.strong, ramp(ay, 20, 50));
                else {
                    frame.strong = Math.max(frame.strong, .7 * ramp(ay, .05, 50));
                    frame.weak = Math.max(frame.weak, .7 * ramp(-ay, .05, 50));
                }
                mixTireVibration(frame, w, front, car.powertrain.share[i] > 0, tel.gear, tel.groundSpeed, controls.brake > 0, controls.throttle > 0, surface);
            }
            return frame;
        },
    };
}
