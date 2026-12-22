export const altezzaRearDriveRecovery = Object.freeze({
    slidingGrip: .977794,
    fullUntilLateralSlip: .5,
});
export const altezzaRearForceRelease = Object.freeze({
    ...altezzaRearDriveRecovery,
    releaseLengthM: .125,
});
export function withRearDriveRecovery(spec, profile) {
    if (!(Number.isFinite(profile.slidingGrip) && profile.slidingGrip >= 0 && profile.slidingGrip <= 1 &&
        Number.isFinite(profile.fullUntilLateralSlip) && profile.fullUntilLateralSlip >= 0 && profile.fullUntilLateralSlip < 1 &&
        (profile.releaseLengthM === undefined || (Number.isFinite(profile.releaseLengthM) && profile.releaseLengthM > 0))))
        throw new RangeError('Invalid rear drive recovery profile');
    return { ...spec, rear: { ...spec.rear, tarmacDriveRecovery: profile } };
}
/** Both inputs are normalized: 1 is the corresponding tyre force peak. */
export function straightRecoveryWeight(sideSlip, profile) {
    return Math.max(0, Math.min(1, (1 - Math.abs(sideSlip)) / (1 - profile.fullUntilLateralSlip)));
}
export function rearDriveRecoveryWeight(longSlip, sideSlip, profile) {
    return Math.min(1, Math.max(0, longSlip - 1)) * straightRecoveryWeight(sideSlip, profile);
}
