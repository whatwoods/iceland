export const altezzaPoweredCornering = Object.freeze({
    lateralFraction: .975, peakLateralFraction: .975,
});
/** Smoothly replaces the ordinary road lateral scale as the tyre approaches its lateral peak. */
export function peakLateralGain(lateral, fraction) {
    const x = Math.max(0, Math.min(1, 2 * Math.abs(lateral) - 1));
    return 1 + (fraction - 1) * x;
}
export function withPoweredCornering(spec, response) {
    if (!Number.isFinite(response.lateralFraction) || response.lateralFraction < 0 || response.lateralFraction > 1) {
        throw new RangeError('Powered cornering fraction must be between zero and one');
    }
    if (response.peakLateralFraction !== undefined &&
        (!Number.isFinite(response.peakLateralFraction) || response.peakLateralFraction <= 0)) {
        throw new RangeError('Peak lateral force fraction must be positive');
    }
    const tire = response.peakLateralFraction === undefined ? spec.tire :
        { ...spec.tire, tarmacPeakLateralFraction: response.peakLateralFraction };
    return { ...spec, tire, rear: { ...spec.rear, tarmacPoweredCornering: { lateralFraction: response.lateralFraction } } };
}
/** Slip components are normalized to their own peaks. A pure lateral or longitudinal input gives unit gain. */
export function poweredLateralGain(longitudinal, lateral, response) {
    const drive = Math.min(1, Math.max(0, longitudinal));
    const side = Math.min(1, Math.abs(lateral));
    return 1 - (1 - response.lateralFraction) * drive * side;
}
