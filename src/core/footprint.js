export function polygon(capacity = 16) {
    return { count: 0, x: new Float64Array(capacity), z: new Float64Array(capacity), padding: 0 };
}
// Four vertices per quarter circle. The two radii specify a smooth rounded
// rectangle, and the inscribed chords bound the cost of each narrow-phase test.
export function roundedFootprint(spec) {
    const w = spec.width / 2, l = spec.length / 2;
    if (![w, l, spec.frontRadius, spec.rearRadius, spec.offsetZ].every(Number.isFinite) ||
        w <= 0 || l <= 0 || Math.min(spec.frontRadius, spec.rearRadius) < 0 ||
        Math.max(spec.frontRadius, spec.rearRadius) > w || spec.frontRadius + spec.rearRadius > 2 * l) {
        throw new RangeError('Invalid horizontal footprint dimensions');
    }
    const p = polygon();
    for (let corner = 0; corner < 4; corner++) {
        const side = corner === 0 || corner === 3 ? 1 : -1;
        const end = corner < 2 ? 1 : -1;
        const r = end > 0 ? spec.frontRadius : spec.rearRadius;
        for (let j = 0; j <= (r ? 3 : 0); j++) {
            const a = (corner + j / 3) * Math.PI / 2;
            const i = p.count++;
            p.x[i] = side * (w - r) + r * Math.cos(a);
            p.z[i] = end * (l - r) + r * Math.sin(a);
        }
    }
    return p;
}
/** Ordered convex perimeter in metres, measured from the middle of the wheelbase. */
export function createConvexFootprint(points) {
    if (points.length < 3 || points.some(([x, z]) => !Number.isFinite(x) || !Number.isFinite(z))) {
        throw new RangeError('A vehicle footprint requires at least three finite vertices');
    }
    let minZ = Infinity, maxZ = -Infinity, halfWidth = 0, area = 0;
    for (const [i, [x, z]] of points.entries()) {
        const [nextX, nextZ] = points[(i + 1) % points.length];
        area += x * nextZ - z * nextX;
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
        halfWidth = Math.max(halfWidth, Math.abs(x));
    }
    const direction = Math.sign(area);
    for (const [i, [x, z]] of points.entries()) {
        const [nextX, nextZ] = points[(i + 1) % points.length];
        for (let j = 0; j < points.length; j++) {
            if (j === i || j === (i + 1) % points.length)
                continue;
            const cross = (nextX - x) * (points[j][1] - z) - (nextZ - z) * (points[j][0] - x);
            if (!(direction * cross > 0))
                throw new RangeError('Supply a strictly convex perimeter in boundary order');
        }
    }
    const offsetZ = (minZ + maxZ) / 2;
    const vertices = Object.freeze(points.map(([x, z]) => Object.freeze([x, z - offsetZ])));
    return Object.freeze({ width: 2 * halfWidth, length: maxZ - minZ, offsetZ, frontRadius: 0, rearRadius: 0, vertices });
}
export function footprintPolygon(spec) {
    if (!spec.vertices)
        return roundedFootprint(spec);
    const p = polygon(spec.vertices.length);
    p.count = spec.vertices.length;
    for (const [i, [x, z]] of spec.vertices.entries()) {
        p.x[i] = x;
        p.z[i] = z;
    }
    return p;
}
// Altezza horizontal envelope, registered to the axle midpoint and rounded to millimetres.
export const altezzaMeasuredFootprint = createConvexFootprint([
    [-.880, -1.570], [-.752, -2.234], [-.544, -2.310], [0, -2.329],
    [.544, -2.310], [.752, -2.234], [.880, -1.570], [.880, 1.613],
    [.797, 1.907], [.411, 2.074], [0, 2.093], [-.411, 2.074], [-.797, 1.907], [-.880, 1.613],
]);
export function placeFootprint(out, pose, local) {
    out.count = local ? local.count : 4;
    if (out.x.length < out.count) {
        out.x = new Float64Array(out.count);
        out.z = new Float64Array(out.count);
    }
    out.padding = 0;
    for (let i = 0; i < out.count; i++) {
        const x = local ? local.x[i] : (i === 0 || i === 3 ? pose.hw : -pose.hw);
        const z = local ? local.z[i] : (i < 2 ? pose.hl : -pose.hl);
        out.x[i] = pose.cx + pose.lx * x + pose.fx * z;
        out.z[i] = pose.cz + pose.lz * x + pose.fz * z;
    }
}
export function obstacleFootprint(out, x0, z0, x1, z1, radius) {
    out.count = x0 === x1 && z0 === z1 ? 1 : 2;
    out.padding = radius;
    out.x[0] = x0;
    out.z[0] = z0;
    out.x[1] = x1;
    out.z[1] = z1;
}
function axis(a, b, x, z, hit) {
    const len = Math.hypot(x, z);
    if (len < 1e-12)
        return true;
    x /= len;
    z /= len;
    let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
    for (let i = 0; i < a.count; i++) {
        const v = a.x[i] * x + a.z[i] * z;
        aMin = Math.min(aMin, v);
        aMax = Math.max(aMax, v);
    }
    for (let i = 0; i < b.count; i++) {
        const v = b.x[i] * x + b.z[i] * z;
        bMin = Math.min(bMin, v);
        bMax = Math.max(bMax, v);
    }
    const pad = a.padding + b.padding;
    const up = bMax - aMin + pad, down = aMax - bMin + pad;
    if (up <= 0 || down <= 0)
        return false;
    if (up < hit.depth) {
        hit.depth = up;
        hit.nx = x;
        hit.nz = z;
    }
    if (down < hit.depth) {
        hit.depth = down;
        hit.nx = -x;
        hit.nz = -z;
    }
    return true;
}
const fa = { plane: 0, lo: 0, hi: 0 }, fb = { plane: 0, lo: 0, hi: 0 };
function feature(p, nx, nz, sign, f) {
    let top = -Infinity, lo = 0, hi = 0;
    for (let i = 0; i < p.count; i++) {
        const v = sign * (nx * p.x[i] + nz * p.z[i]);
        const t = nx * p.z[i] - nz * p.x[i];
        if (v > top + 1e-8) {
            top = v;
            lo = hi = t;
        }
        else if (v >= top - 1e-8) {
            lo = Math.min(lo, t);
            hi = Math.max(hi, t);
        }
    }
    f.plane = sign * (top + p.padding);
    f.lo = lo;
    f.hi = hi;
}
export function contactOnNormal(a, b, nx, nz, hit) {
    feature(a, nx, nz, -1, fa);
    feature(b, nx, nz, 1, fb);
    const lo = Math.max(fa.lo, fb.lo), hi = Math.min(fa.hi, fb.hi);
    const tangent = (lo + hi) / 2, plane = (fa.plane + fb.plane) / 2;
    hit.nx = nx;
    hit.nz = nz;
    hit.depth = fb.plane - fa.plane;
    hit.span = Math.max(0, (hi - lo) / 2);
    hit.px = nx * plane - nz * tangent;
    hit.pz = nz * plane + nx * tangent;
}
/** a is a polygon, b is a polygon, capsule or disk. Writes a normal from b to a. */
export function footprintContact(a, b, hit) {
    hit.depth = Infinity;
    for (let k = 0; k < 2; k++) {
        const p = k ? b : a;
        const edges = p.count > 2 ? p.count : p.count - 1;
        for (let i = 0; i < edges; i++) {
            const j = (i + 1) % p.count;
            if (!axis(a, b, p.z[j] - p.z[i], p.x[i] - p.x[j], hit))
                return false;
        }
    }
    // The closest features of a rounded endpoint and a polygon can both be
    // vertices; their separating axis need not be a face normal.
    if (b.count <= 2 && b.padding > 0) {
        for (let j = 0; j < b.count; j++) {
            let nearest = 0, best = Infinity;
            for (let i = 0; i < a.count; i++) {
                const dx = a.x[i] - b.x[j], dz = a.z[i] - b.z[j], d = dx * dx + dz * dz;
                if (d < best) {
                    nearest = i;
                    best = d;
                }
            }
            if (!axis(a, b, a.x[nearest] - b.x[j], a.z[nearest] - b.z[j], hit))
                return false;
        }
    }
    contactOnNormal(a, b, hit.nx, hit.nz, hit);
    return true;
}
