/** A straight road survey in metres, ordered along the direction of travel. */
export function roadProfile(points) {
    if (points.length < 2)
        throw new RangeError('At least two road heights are required');
    const distance = new Float64Array(points.length), height = new Float64Array(points.length);
    for (let i = 0; i < points.length; i++) {
        const [s, h] = points[i];
        if (!Number.isFinite(s) || !Number.isFinite(h) || (i > 0 && s <= distance[i - 1]))
            throw new RangeError('Road survey coordinates must be finite and strictly increasing');
        distance[i] = s;
        height[i] = h;
    }
    return z => {
        let lo = 0, hi = distance.length - 1;
        if (z <= distance[lo])
            return height[lo];
        if (z >= distance[hi])
            return height[hi];
        while (hi - lo > 1) {
            const mid = (lo + hi) >>> 1;
            if (z < distance[mid])
                hi = mid;
            else
                lo = mid;
        }
        return height[lo] + (height[hi] - height[lo]) * ((z - distance[lo]) / (distance[hi] - distance[lo]));
    };
}
