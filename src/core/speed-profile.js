// Six dry straight-line windows from two Altezza sessions. Freeze the fitted
// end values outside the measured interval. Includes drag and drivetrain losses.
export const altezzaGuideBrake = Object.freeze({
    lowSpeed: 13.3, highSpeed: 52.5, lowDecel: 11.587, highDecel: 14.511,
});
function checkCurve(curve) {
    if (![curve.lowSpeed, curve.highSpeed, curve.lowDecel, curve.highDecel].every(Number.isFinite) ||
        curve.lowSpeed < 0 || curve.highSpeed <= curve.lowSpeed || Math.min(curve.lowDecel, curve.highDecel) <= 0)
        throw new RangeError('Invalid braking curve');
}
export function brakeDeceleration(curve, v) {
    const f = Math.max(0, Math.min(1, (v - curve.lowSpeed) / (curve.highSpeed - curve.lowSpeed)));
    return curve.lowDecel + f * (curve.highDecel - curve.lowDecel);
}
/** Road distance needed to reduce speed on a constant grade (rise / horizontal run). */
export function brakingDistance(entry, exit, curve, grade = 0, scale = 1) {
    checkCurve(curve);
    if (![entry, exit, grade, scale].every(Number.isFinite) || Math.min(entry, exit) < 0 || scale <= 0)
        throw new RangeError('Invalid braking distance inputs');
    if (entry <= exit)
        return 0;
    const gravity = 9.81 * grade / Math.hypot(1, grade);
    let distance = 0, lo = exit;
    for (const upper of [curve.lowSpeed, curve.highSpeed, entry]) {
        const hi = Math.min(entry, upper);
        if (hi <= lo)
            continue;
        const b0 = scale * brakeDeceleration(curve, lo) + gravity, b1 = scale * brakeDeceleration(curve, hi) + gravity;
        if (Math.min(b0, b1) <= 0)
            return Infinity;
        const dv = hi - lo, r = (b1 - b0) / b0;
        // Integral of v / b(v). The series avoids cancellation on a nearly flat table.
        const log = Math.log1p(r);
        const f = Math.abs(r) < 1e-4 ? 1 - r / 2 + r * r / 3 : log / r;
        const g = Math.abs(r) < 1e-4 ? .5 - r / 3 + r * r / 4 : (r - log) / (r * r);
        distance += dv / b0 * (lo * f + dv * g);
        lo = hi;
        if (lo === entry)
            break;
    }
    return distance;
}
/** Positive bankTan inclines the road normal into a positive-curvature bend.
 * The caller supplies horizontal segment lengths and elevations in metres. */
export function planPathSpeeds(k, ds, closed, limits) {
    const n = k.length, v = new Float32Array(n), top = limits.top || 100, down = limits.down || 0;
    const heights = limits.heights, curve = limits.brakeCurve, scale = limits.brakeScale ?? 1;
    if (!n)
        return v;
    if (curve) {
        checkCurve(curve);
        if (!Number.isFinite(scale) || scale <= 0)
            throw new RangeError('Invalid braking curve scale');
    }
    if (!Number.isFinite(ds) || ds < 0)
        throw new RangeError('Invalid road sample spacing');
    if (limits.endSpeed !== undefined && (!Number.isFinite(limits.endSpeed) || limits.endSpeed < 0))
        throw new RangeError('Invalid end speed');
    for (const values of [heights, limits.distances, limits.bankTan])
        if (values && values.length !== n)
            throw new RangeError('Road samples must have equal length');
    for (let i = 0; i < n; i++) {
        if (!Number.isFinite(k[i]) || (heights && !Number.isFinite(heights[i])) ||
            (limits.bankTan && !Number.isFinite(limits.bankTan[i])) ||
            (limits.distances && (!Number.isFinite(limits.distances[i]) || limits.distances[i] < 0)))
            throw new RangeError('Invalid road geometry');
        const bank = (limits.bankTan?.[i] ?? 0) * Math.sign(k[i]);
        const mu = limits.lateral / 9.81;
        // Resolve gravity and centripetal acceleration in the banked road plane.
        const lateral = bank === 0 ? limits.lateral : Math.max(0, (limits.lateral + 9.81 * bank) / Math.max(1e-9, 1 - mu * bank));
        const c = Math.abs(k[i]) - lateral * down;
        v[i] = c > lateral / (top * top) ? Math.sqrt(lateral / c) : top;
    }
    if (!closed && limits.endSpeed !== undefined)
        v[n - 1] = Math.min(v[n - 1], Math.max(0, limits.endSpeed));
    for (let pass = 0; pass < (closed ? 2 : 1); pass++) {
        for (let i = closed ? n - 1 : n - 2; i >= 0; i--) {
            const next = (i + 1) % n, dx = limits.distances?.[i] ?? ds, dy = heights ? heights[next] - heights[i] : 0;
            const length = dy === 0 ? dx : Math.hypot(dx, dy), v1 = v[next];
            if (length <= 0) {
                v[i] = Math.min(v[i], v1);
                continue;
            }
            if (!curve) {
                v[i] = Math.min(v[i], Math.sqrt(Math.max(0, v1 * v1 + 2 * (limits.brake * length + 9.81 * dy))));
                continue;
            }
            // Midpoint integration of kinetic energy backwards along this segment.
            // Subdivide coarse caller-supplied paths; sampled Web tracks use ~2 m.
            const steps = Math.max(1, Math.min(128, Math.ceil(length / 4))), h = length / steps, gravity = 9.81 * dy / length;
            let energy = v1 * v1;
            for (let s = 0; s < steps; s++) {
                const start = scale * brakeDeceleration(curve, Math.sqrt(energy)) + gravity;
                const mid = Math.sqrt(Math.max(0, energy + h * start));
                energy = Math.max(0, energy + 2 * h * (scale * brakeDeceleration(curve, mid) + gravity));
            }
            v[i] = Math.min(v[i], Math.sqrt(energy));
        }
    }
    return v;
}
