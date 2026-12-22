/** Web calibration for the low-speed residential gate with the Altezza C461. */
export const altezzaGateResponse = Object.freeze({ supportShare: 1, shearArm: 0, edgeShearArm: .2 });
/** The transverse projection is sin(incidence angle). Opposite approaches mirror. */
export function panelShearArm(centre, edge, transverse) {
    return centre + (edge - centre) * transverse * transverse;
}
/** Apply the accumulated world X/Z angular impulse after all panels have finished solving. */
export function applyPanelMoment(body, inertia, lx, lz) {
    const { qx, qy, qz, qw } = body;
    const Xx = 1 - 2 * (qy * qy + qz * qz), Xy = 2 * (qx * qy + qw * qz), Xz = 2 * (qx * qz - qw * qy);
    const Yx = 2 * (qx * qy - qw * qz), Yy = 1 - 2 * (qx * qx + qz * qz), Yz = 2 * (qy * qz + qw * qx);
    const Zx = 2 * (qx * qz + qw * qy), Zy = 2 * (qy * qz - qw * qx), Zz = 1 - 2 * (qx * qx + qy * qy);
    const dx = (Xx * lx + Xz * lz) / inertia[0], dy = (Yx * lx + Yz * lz) / inertia[1], dz = (Zx * lx + Zz * lz) / inertia[2];
    body.wx += Xx * dx + Yx * dy + Zx * dz;
    body.wy += Xy * dx + Yy * dy + Zy * dz;
    body.wz += Xz * dx + Yz * dy + Zz * dz;
}
export function panelImpulseFraction(profile, depth, closing, dt) {
    const damping = -Math.expm1(-dt / profile.seconds);
    // Limit the residual closing speed to the remaining compression stroke per step.
    const remaining = Math.max(0, profile.travel - depth);
    return Math.max(damping, 1 - remaining / (closing * dt));
}
/** Finite-duration response ahead of the hard face. Distances are signed gaps to its surface. */
export function panelApproachStep(previousGap, gap, lead, closing, dt, result) {
    const active = previousGap > lead ? dt * Math.max(0, Math.min(1, (lead - gap) / (previousGap - gap))) : dt;
    const remaining = Math.max(0, Math.min(lead, previousGap));
    const stopTime = 2 * remaining / closing;
    result.share = stopTime > 0 ? Math.min(1, active / stopTime) : 1;
    result.correctionTime = active - .5 * Math.min(active, stopTime);
}
