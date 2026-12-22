const limit = (value, cap) => Math.max(-cap, Math.min(cap, value));
/** Build a comparison vehicle without modifying its original differential. */
export function withAxleDifferential(spec, lockScale, carrierInertia) {
    if (spec.driveline || (spec.drive !== 'fwd' && spec.drive !== 'rwd'))
        throw new RangeError('需要单根驱动桥');
    if (!Number.isFinite(lockScale) || lockScale < 0)
        throw new RangeError('限滑倍率必须是非负有限数');
    const d = spec.diff;
    return { ...spec, diff: { ...d, carrierInertia, lock: (d?.lock ?? 0) * lockScale,
            preload: (d?.preload ?? 0) * lockScale, ratio: (d?.ratio ?? 0) * lockScale } };
}
/** A single driven axle. The propeller shaft follows the mean wheel speed.
 * Engine inertia therefore opposes common acceleration, while the clutch pack
 * can resist wheel-speed difference even at constant engine speed. */
export function solveAxleShaft(left, right, reflected, h, diff) {
    const cross = reflected * .25;
    const ml = left.aI + cross, mr = right.aI + cross;
    const determinant = left.aI * right.aI + cross * (left.aI + right.aI);
    const wl = mr / determinant, wr = ml / determinant, link = -cross / determinant;
    const il = h * (left.tq + left.drive), ir = h * (right.tq + right.drive);
    let l = left.omega + wl * il + link * ir, r = right.omega + link * il + wr * ir;
    const viscous = diff.lock * (l - r) / (1 + h * diff.lock * (wl + wr - 2 * link));
    const transfer = h * limit(viscous, diff.preload + diff.ratio * Math.abs(left.drive + right.drive));
    l -= (wl - link) * transfer;
    r += (wr - link) * transfer;
    // Solve both bounded braking impulses. With the left impulse fixed at either
    // bound the right optimum is scalar. If neither bound is active on the left,
    // the right impulse is the clipped two-wheel stopping impulse.
    let jl = -left.hold, jr = limit(-(r + link * jl) / wr, right.hold);
    if (l + wl * jl + link * jr < 0) {
        jl = left.hold;
        jr = limit(-(r + link * jl) / wr, right.hold);
        if (l + wl * jl + link * jr > 0) {
            jr = limit(-(cross * l + mr * r), right.hold);
            jl = limit(-(l + link * jr) / wl, left.hold);
        }
    }
    left.omega = l + wl * jl + link * jr;
    right.omega = r + link * jl + wr * jr;
}
/** Solve a single driven axle's two wheels with the engine and the differential together:
 * the engine's inertia resists both wheels speeding up, and the clutch pack holds their
 * difference even at steady revs. Changes the feel: one to try in a test drive. */
export function withAxleShaft(spec) {
    if (spec.driveline || (spec.drive !== 'fwd' && spec.drive !== 'rwd'))
        throw new RangeError('需要单根驱动桥');
    return { ...spec, diff: { ...spec.diff, carrierInertia: true } };
}
