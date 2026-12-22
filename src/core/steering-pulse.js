/** Replay-only approximation for a 400 ms full-throttle C461 keyboard turn starting at 18 km/h.
 * Angles are centre road-wheel radians, right positive (FH6 coordinates). */
export const altezzaSteeringPulse = Object.freeze({
    targetAngle: 29 / (180 / Math.PI),
    riseSeconds: .115,
    returnRadPerSecond: 3.45,
});
/** Advance one constant-key interval. Split intervals at observed key edges. */
export function advanceSteeringPulse(angle, key, seconds) {
    if (!Number.isFinite(angle) || !Number.isFinite(seconds) || seconds < 0 ||
        (key !== -1 && key !== 0 && key !== 1)) {
        throw new RangeError('Expected a finite angle, a digital direction, and a non-negative duration');
    }
    if (key === 0) {
        return Math.sign(angle) * Math.max(0, Math.abs(angle) - altezzaSteeringPulse.returnRadPerSecond * seconds);
    }
    const gap = key * altezzaSteeringPulse.targetAngle - angle;
    return angle - gap * Math.expm1(-seconds / altezzaSteeringPulse.riseSeconds);
}
