const f32 = Math.fround;
const smallestReportedSlip = f32(1e-4);
/** Sample as float32, matching the observed Data Out convention. Supply out to reuse a sample. */
export function readWheelSlip(wheel, out) {
    const longitudinal = f32(wheel.normalizedSlipRatio);
    const lateral = f32(wheel.normalizedSlipAngle);
    const squared = f32(f32(longitudinal * longitudinal) + f32(lateral * lateral));
    const combined = longitudinal === 0 && lateral === 0 ? 0 : Math.max(smallestReportedSlip, f32(Math.sqrt(squared)));
    if (!out)
        return { longitudinal, lateral, combined };
    out.longitudinal = longitudinal;
    out.lateral = lateral;
    out.combined = combined;
    return out;
}
