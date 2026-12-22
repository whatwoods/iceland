/** Blend authored vertex displacements in local coordinates, before skinning.
 * Each vertex has the same number of consecutive records [dx, dy, dz, weightIndex].
 * Inputs must remain immutable. Output storage is reused on every update.
 */
export function createBodyMorph(rest, records, targetsPerVertex) {
    if (!Number.isInteger(targetsPerVertex) || targetsPerVertex < 0 || rest.length % 3 !== 0 ||
        records.length !== rest.length / 3 * targetsPerVertex * 4) {
        throw new RangeError('Inconsistent body morph vertex layout');
    }
    let channels = 0;
    for (let i = 3; i < records.length; i += 4) {
        const index = records[i];
        if (!Number.isSafeInteger(index) || index < 0)
            throw new RangeError('Invalid body morph channel');
        channels = Math.max(channels, index + 1);
    }
    const positions = rest.slice();
    function update(weights) {
        if (weights.length < channels)
            throw new RangeError('Missing body morph weight');
        for (let i = 0, record = 0; i < rest.length; i += 3) {
            let x = 0, y = 0, z = 0;
            for (let j = 0; j < targetsPerVertex; j++, record += 4) {
                const w = weights[records[record + 3]];
                x += w * records[record];
                y += w * records[record + 1];
                z += w * records[record + 2];
            }
            positions[i] = rest[i] + x;
            positions[i + 1] = rest[i + 1] + y;
            positions[i + 2] = rest[i + 2] + z;
        }
        return positions;
    }
    return { positions, update };
}
