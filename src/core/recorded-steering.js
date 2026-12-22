/** Fit on Altezza C461 road data, cross-checked at full lock in slow keyboard turns. */
export const altezzaRecordedSteeringGain = 0.712172;
export const altezzaKeyboardSteering = Object.freeze({
    lock: altezzaRecordedSteeringGain, returnRate: 3.45, fullSpeed: 5.3, fadeSpeed: 7.3,
});
/** Weight of the low-speed actuator, based on the magnitude of ground speed in m/s. */
export function keyboardSteeringWeight(profile, speed) {
    const t = Math.max(0, Math.min(1, (Math.abs(speed) - profile.fullSpeed) / (profile.fadeSpeed - profile.fullSpeed)));
    return 1 - t * t * (3 - 2 * t);
}
/** Road-wheel angle after a digital release; angles are radians and dt is seconds. */
export function keyboardReturnAngle(profile, angle, centre, ordinaryAngle, weight, dt) {
    const gap = centre - angle;
    const returned = angle + Math.sign(gap) * Math.min(Math.abs(gap), profile.returnRate * dt);
    return ordinaryAngle + weight * (returned - ordinaryAngle);
}
/**
 * Estimate the centre road-wheel angle for playback of a decoded Data Out
 * steering byte. Data Out is right-positive, drive-core uses left-positive
 * radians. Pass a gain calibrated for the recorded car and input mode.
 */
export function recordedSteeringAngle(steerByte, gainRad) {
    if (!Number.isInteger(steerByte) || steerByte < -128 || steerByte > 127)
        throw new RangeError('steerByte must be a signed byte');
    if (!Number.isFinite(gainRad) || gainRad <= 0)
        throw new RangeError('gainRad must be finite and positive');
    return steerByte === 0 ? 0 : -Math.max(-1, steerByte / 127) * gainRad;
}
