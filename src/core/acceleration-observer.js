// G meter: the car's net acceleration in its own axes, smoothed the way an
// accelerometer reads it. For a HUD's G-G disc and peak readout.
//
//   const g = createAccelerationObserver();
//   g.step(car.body, dt);   // once per physics step, after collideCars
//   g.body.left / g.body.forward / g.body.up   // m/s², divide by GRAVITY for g

/** Seconds, fitted on the Altezza C461 road telemetry's vertical acceleration integral. */
export const altezzaAccelerationSeconds = 0.05931849380963963;
/** Read the final world velocity once per physics step, after all contact solvers.
 * Units are m/s². The body axes are left, up, forward. The observer never writes to the vehicle.
 * seconds: the smoothing time constant (0.06 s; the Altezza fit is altezzaAccelerationSeconds). */
export function createAccelerationObserver(seconds = 0.06) {
    if (!(Number.isFinite(seconds) && seconds > 0))
        throw new RangeError('Expected a positive finite response time');
    const world = { x: 0, y: 0, z: 0 };
    const body = { left: 0, up: 0, forward: 0 };
    let vx = 0, vy = 0, vz = 0, seeded = false;
    function reset(velocity) {
        seeded = velocity !== undefined;
        if (velocity) {
            vx = velocity.vx;
            vy = velocity.vy;
            vz = velocity.vz;
        }
        world.x = world.y = world.z = body.left = body.up = body.forward = 0;
    }
    function step(m, dt) {
        if (!(dt > 0 && Number.isFinite(dt)))
            throw new RangeError('Expected a positive finite physics step');
        if (!seeded) {
            reset(m);
            return body;
        }
        const blend = -Math.expm1(-dt / seconds);
        // Holding the interval's mean net acceleration constant gives this exact exponential update.
        // Multiplying delta-v by blend/dt also avoids dividing a small delta by dt first.
        const scale = blend / dt;
        world.x += (m.vx - vx) * scale - blend * world.x;
        world.y += (m.vy - vy) * scale - blend * world.y;
        world.z += (m.vz - vz) * scale - blend * world.z;
        vx = m.vx;
        vy = m.vy;
        vz = m.vz;
        // Apply the inverse of the current body-to-world rotation after filtering in world axes.
        const { qx: x, qy: y, qz: z, qw: w } = m;
        body.left = (1 - 2 * (y * y + z * z)) * world.x + 2 * (x * y + w * z) * world.y + 2 * (x * z - w * y) * world.z;
        body.up = 2 * (x * y - w * z) * world.x + (1 - 2 * (x * x + z * z)) * world.y + 2 * (y * z + w * x) * world.z;
        body.forward = 2 * (x * z + w * y) * world.x + 2 * (y * z - w * x) * world.y + (1 - 2 * (x * x + y * y)) * world.z;
        return body;
    }
    return { world: world, body: body, step, reset };
}
