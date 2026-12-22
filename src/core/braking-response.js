export const altezzaRoadBraking = Object.freeze({
    restGain: 1, referenceGain: 1.66, referenceSpeed: 55,
});
export function brakeGripScale(profile, speed, pedal) {
    if (speed <= 0 || pedal <= 0)
        return 1;
    const fraction = Math.min(1, speed / profile.referenceSpeed);
    return 1 + Math.min(1, pedal) * (profile.restGain - 1 + (profile.referenceGain - profile.restGain) * fraction);
}
export function withRoadBraking(spec, profile) {
    const { restGain, referenceGain, referenceSpeed } = profile;
    if (![restGain, referenceGain, referenceSpeed].every(v => Number.isFinite(v) && v > 0))
        throw new RangeError('Invalid road braking response');
    return { ...spec, tire: { ...spec.tire, tarmacBraking: profile }, gearbox: { ...spec.gearbox, partThrottleUpshiftOnAcceleration: true } };
}
export const altezzaFrontAbs = Object.freeze({
    threshold: 2, duration: .015, floor: .4, recovery: .04,
});
export function withFrontBrakeModulation(spec, profile) {
    const { threshold, duration, floor, recovery } = profile;
    if (![threshold, duration, recovery].every(v => Number.isFinite(v) && v > 0) ||
        !(Number.isFinite(floor) && floor >= 0 && floor <= 1))
        throw new RangeError('Invalid front brake modulation');
    return { ...spec, brakes: { ...spec.brakes, frontAbs: profile } };
}
/** A wheel triggers release at full pressure. Recovery is in pressure fractions per second. */
export function stepFrontBrakePressure(wheel, slip, profile, dt) {
    if (wheel.absReleaseTime <= 0 && wheel.abs >= 1 && slip > profile.threshold)
        wheel.absReleaseTime = profile.duration;
    if (wheel.absReleaseTime > 0) {
        wheel.absReleaseTime = Math.max(0, wheel.absReleaseTime - dt);
        wheel.abs = profile.floor;
    }
    else {
        wheel.abs = Math.min(1, wheel.abs + dt / profile.recovery);
    }
}
/** ABS that lets the pressure off when a front wheel locks, for a moment, then builds
 * it back at a rate: threshold (slip over the tyre's peak), duration s, floor (share of
 * pressure left), recovery s back to full. On tarmac, front wheels. Rounded from the Altezza fit. */
export const ABS_PRESSURE = Object.freeze({ threshold: 2, duration: .02, floor: .4, recovery: .05 });
/** The same rhythm for the vibration only (spec.brakes.absPulse): while the anti-lock is
 * working, the wheel's absPulse drops to the floor for duration s and builds back at the
 * recovery rate, then drops again; brake torque is not touched. */
export function stepAbsPulse(wheel, working, profile, dt) {
    if (wheel.absPulseTime > 0) {
        wheel.absPulseTime = Math.max(0, wheel.absPulseTime - dt);
        wheel.absPulse = profile.floor;
    }
    else if (wheel.absPulse >= 1) {
        if (working) {
            wheel.absPulseTime = profile.duration;
            wheel.absPulse = profile.floor;
        }
    }
    else {
        wheel.absPulse = Math.min(1, wheel.absPulse + dt / profile.recovery);
    }
}
export function withAbsPressure(spec, profile = ABS_PRESSURE) {
    return withFrontBrakeModulation(spec, profile);
}
