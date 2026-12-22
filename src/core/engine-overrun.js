export const altezzaEngineOverrun = Object.freeze({
    dragNmPerRpmAboveIdle: .00755,
    digitalThrottleReleasePerSecond: 5,
    syncLockedRpm: true,
    holdGearDuringLift: true,
});
export function withEngineOverrun(spec, profile) {
    if (!(Number.isFinite(profile.dragNmPerRpmAboveIdle) && profile.dragNmPerRpmAboveIdle >= 0 &&
        Number.isFinite(profile.digitalThrottleReleasePerSecond) && profile.digitalThrottleReleasePerSecond > 0))
        throw new RangeError('Invalid engine overrun profile');
    return { ...spec, engine: { ...spec.engine, overrun: profile } };
}
/** Calibrate forward engine drag from one signed, closed-throttle crank torque
 * measured in a coupled gear above idle. The linear drag reaches zero at idle.
 * A previous pedal or shift policy, if supplied, stays with the vehicle. */
export function withCoastTorqueSample(spec, sample) {
    const { rpm, torqueNm } = sample;
    const { idle } = spec.engine;
    if (!Number.isFinite(idle) || idle <= 0 || !Number.isFinite(rpm) || rpm <= idle ||
        !Number.isFinite(torqueNm) || torqueNm > 0)
        throw new RangeError('Expected non-positive closed-throttle torque above idle');
    const dragNmPerRpmAboveIdle = -torqueNm / (rpm - idle);
    if (!Number.isFinite(dragNmPerRpmAboveIdle))
        throw new RangeError('Engine drag slope overflow');
    const overrun = { ...spec.engine.overrun, dragNmPerRpmAboveIdle };
    return { ...spec, engine: { ...spec.engine, overrun } };
}
