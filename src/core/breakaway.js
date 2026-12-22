/** First frictionless, inelastic contact with a free stationary prop.
 * An oriented prop also receives angular momentum about its centre.
 */
export function releaseBreakaway(car, box, prop, hit, push) {
    const b = car.body, { nx, nz } = hit;
    const arm = (hit.pz - b.z) * nx - (hit.px - b.x) * nz;
    const closing = -(b.vx * nx + b.vz * nz + b.wy * arm);
    if (prop.released || closing <= 0)
        return false;
    const propArm = prop.yawInertia === undefined ? 0 : (hit.pz - prop.z) * nx - (hit.px - prop.x) * nz;
    const spinPerImpulse = prop.yawInertia === undefined ? 0 : propArm / prop.yawInertia;
    const j = closing / (box.im + box.W * arm * arm + 1 / prop.mass + propArm * spinPerImpulse);
    const before = Math.hypot(b.vx, b.vz);
    push(b, box, nx * j, nz * j, arm * j);
    prop.released = true;
    prop.vx = -nx * j / prop.mass;
    prop.vz = -nz * j / prop.mass;
    if (prop.yawInertia !== undefined)
        prop.wy = -j * spinPerImpulse;
    const slip = -b.vx*nz+b.vz*nx;
    car.tel.contacts.push({ material:prop.propMaterial, prop:true, first:true, duration:0, x:hit.px, y:b.y, z:hit.pz,
        nx,nz, impulse:j, delta:j*box.im, closing, slip, shear:0, frictionWork:0,
        energy:.5*j*closing, compression:0, width:0,
        left:(hit.px-b.x)*box.lx+(hit.pz-b.z)*box.lz,
        forward:(hit.px-b.x)*box.fx+(hit.pz-b.z)*box.fz });
    car.tel.propMass += prop.mass;
    car.tel.propImpulse = Math.max(car.tel.propImpulse || 0, j);
    car.tel.propImpulseX = (car.tel.propImpulseX ?? 0) + nx * j;
    car.tel.propImpulseZ = (car.tel.propImpulseZ ?? 0) + nz * j;
    car.tel.propSpeedLoss += before - Math.hypot(b.vx, b.vz);
    car.tel.hit = Math.max(car.tel.hit, j * box.im);
    return true;
}
