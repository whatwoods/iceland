/** Equivalent parameters fitted to a single C461 Altezza road recording. */
export const altezzaRoadResponse = Object.freeze({
    tarmacLateralScale: 1.566,
    tarmacYawMomentScale: 0.3527,
});
/** Equivalent cornering setups from the C461 suspension-travel study. */
export const altezzaCornerSuspension = Object.freeze({
    arm: Object.freeze({ rollInfluenceScale: .5, antiRollScale: 1 }),
    bar: Object.freeze({ rollInfluenceScale: 1, antiRollScale: 3 }),
    combined: Object.freeze({ rollInfluenceScale: .75, antiRollScale: 2 }),
});
export function withCornerSuspension(spec, response) {
    const { rollInfluenceScale, antiRollScale } = response;
    if (!(Number.isFinite(rollInfluenceScale) && rollInfluenceScale >= 0 &&
        Number.isFinite(antiRollScale) && antiRollScale >= 0)) {
        throw new RangeError('Corner suspension scales must be finite and nonnegative');
    }
    return { ...spec, rollInfluence: (spec.rollInfluence ?? 1) * rollInfluenceScale,
        front: { ...spec.front, arb: spec.front.arb * antiRollScale }, rear: { ...spec.rear, arb: spec.rear.arb * antiRollScale } };
}
/** Return a car specification with the road calibration. The input is reusable. */
export function withLateralResponse(spec, response) {
    const { tarmacLateralScale, tarmacYawMomentScale } = response;
    if (!(Number.isFinite(tarmacLateralScale) && tarmacLateralScale > 0 &&
        Number.isFinite(tarmacYawMomentScale) && tarmacYawMomentScale > 0)) {
        throw new RangeError('Lateral force and tyre yaw moment scales must be positive and finite');
    }
    return { ...spec, tire: { ...spec.tire, tarmacLateralScale, tarmacYawMomentScale } };
}
