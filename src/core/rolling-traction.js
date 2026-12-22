import { altezzaRearRollingRadius } from './upshift.js';
/** C461 rolling road fit. The loss fraction applies only to torque above the TCS ceiling. */
export const altezzaRollingTraction = Object.freeze({
    rollingRadius: altezzaRearRollingRadius, peakRatio: .143086, cutAuthority: .20,
});
export function withRollingTraction(spec, response) {
    const { rollingRadius, peakRatio, cutAuthority } = response;
    if (!(Number.isFinite(rollingRadius) && rollingRadius > 0 && Number.isFinite(peakRatio) && peakRatio > 0 &&
        Number.isFinite(cutAuthority) && cutAuthority >= 0 && cutAuthority <= 1))
        throw new RangeError('Invalid rolling-traction calibration');
    return { ...spec, rear: { ...spec.rear, rollingRadius }, tire: { ...spec.tire, peakRatio }, rollingTcsAuthority: cutAuthority };
}
/** The training set begins at 5 m/s forward. Blend over the preceding 1 m/s
 * so enabling the road profile does not introduce a torque step at its boundary. */
export function rollingCutAuthority(speed, movingAuthority) {
    return 1 - (1 - movingAuthority) * Math.max(0, Math.min(1, speed - 4));
}
/** C461 road fit in combined slip. Unit lateral slip is the tyre's peak. */
export const altezzaPowerSlide = Object.freeze({
    grip: .70, falloff: 1.5, drive: true, lateralStart: .5,
});
export function withRearSlide(spec, curve) {
    const { grip, falloff, lateralStart } = curve;
    if (!(Number.isFinite(grip) && grip >= 0 && grip <= 1 && Number.isFinite(falloff) && falloff > 0 &&
        typeof curve.drive === 'boolean' &&
        (lateralStart === undefined || Number.isFinite(lateralStart) && lateralStart >= 0 && lateralStart < 1))) {
        throw new RangeError('Invalid rear sliding-force curve');
    }
    return { ...spec, rear: { ...spec.rear, tarmacSlide: { ...curve } } };
}
