import { altezzaEngineOverrun } from './engine-overrun.js';
export const altezzaUpshift = Object.freeze({
    release: .16692, neutral: .12486, restore: .32880,
    drag: .0067127, inertia: .14438, clutchRate: 1828.06, triggerRpm: 7935,
});
const rpmPerRad = 30 / Math.PI;
// Separate full-pedal road recordings crossed a higher threshold on the same car.
export const altezzaRoadUpshift = Object.freeze({ ...altezzaUpshift, triggerRpm: 8260 });
export const altezzaRearRollingRadius = .31238;
export const altezzaReverseHandbrake = Object.freeze({
    releaseRpm: 4310, pedalReleasePerSecond: altezzaEngineOverrun.digitalThrottleReleasePerSecond,
    dragNmPerRpmAboveIdle: altezzaEngineOverrun.dragNmPerRpmAboveIdle, inertia: altezzaUpshift.inertia,
});
/** Free crankshaft speed after a step with drag proportional to speed above idle. */
export function coastReverseEngine(rpm, idle, dt, p) {
    const excess = Math.max(0, rpm - idle);
    return idle + excess * Math.exp(-p.dragNmPerRpmAboveIdle * rpmPerRad * dt / p.inertia);
}
/** Brake-on Altezza downshifts. Entry speeds are the midpoint of the last
 * source gear and first neutral packet, in km/h, indexed by the outgoing gear. */
export const altezzaBrakeDownshift = Object.freeze({
    entryKmh: Object.freeze([0, 0, 43.7, 85.1, 134.3, 169.8]),
    coast: altezzaUpshift.release, drag: altezzaUpshift.drag, inertia: altezzaUpshift.inertia,
});
export function createBrakingDownshift(p) {
    const state = { active: false, rpm: 0, torque: 0, throttle: 0 };
    let elapsed = 0;
    return {
        state,
        reset() { state.active = false; elapsed = 0; },
        start(rpm) { elapsed = 0; state.active = true; state.rpm = rpm; state.torque = state.throttle = 0; },
        step(dt, roadTarget, fullTorque, idle, limit) {
            if (!state.active || !(dt > 0))
                return state;
            const coasting = Math.min(dt, Math.max(0, p.coast - elapsed));
            elapsed += dt;
            state.throttle = 0;
            state.torque = -p.drag * state.rpm;
            state.rpm = Math.max(idle, state.rpm + state.torque * coasting * rpmPerRad / p.inertia);
            if (dt > coasting) {
                const target = Math.min(limit, Math.max(idle, roadTarget));
                state.throttle = 1;
                state.torque = fullTorque(state.rpm);
                state.rpm += state.torque * (dt - coasting) * rpmPerRad / p.inertia;
                if (state.rpm >= target) {
                    state.active = false;
                    state.rpm = target;
                    state.torque = state.throttle = 0;
                }
            }
            return state;
        },
    };
}
/** Integrates engine speed independently of the wheels while the clutch is open.
 * Reuses its output, including at the step on which the shift finishes. */
export function createUpshift(p) {
    let elapsed = 0;
    const s = { active: false, neutral: false, inNext: false, locked: false, rpm: 0,
        crankTorque: 0, shaftTorque: 0, throttle: 0 };
    return {
        state: s,
        reset() { elapsed = 0; s.active = s.neutral = s.inNext = s.locked = false; },
        start(rpm) {
            elapsed = 0;
            s.active = true;
            s.neutral = s.inNext = s.locked = false;
            s.rpm = rpm;
            s.crankTorque = s.shaftTorque = s.throttle = 0;
        },
        step(dt, shaftRpm, pedal, fullTorque, idle, limit) {
            if (!s.active || !(dt > 0))
                return s;
            const t = elapsed + dt * .5;
            elapsed += dt;
            const connected = t - p.release - p.neutral;
            s.inNext = connected >= 0;
            s.neutral = !s.inNext && t >= p.release;
            const blend = Math.max(0, Math.min(1, connected / p.restore));
            s.throttle = blend * pedal;
            const drag = -p.drag * s.rpm;
            s.crankTorque = drag + s.throttle * ((s.rpm < limit ? fullTorque(s.rpm) : 0) - drag);
            const capacity = Math.max(0, connected * p.clutchRate);
            const required = s.crankTorque + (s.rpm - shaftRpm) * p.inertia / (rpmPerRad * dt);
            const locked = s.inNext && shaftRpm >= idle && Math.abs(required) <= capacity;
            const transfer = Math.max(-capacity, Math.min(capacity, required));
            // Once synchronised, the wheel solver already carries the engine inertia.
            s.shaftTorque = locked && s.locked ? s.crankTorque : transfer;
            s.rpm = locked ? shaftRpm : Math.max(idle, s.rpm + (s.crankTorque - transfer) * rpmPerRad * dt / p.inertia);
            s.locked = locked;
            if (elapsed >= p.release + p.neutral + p.restore)
                s.active = false;
            return s;
        },
    };
}
/** A shift for any car, worked out from its engine: lift off (release s), a moment in
 * neutral, then the clutch takes the load again over restore s; the revs fall freely
 * meanwhile. The times are a road car's; the Altezza's own are altezzaUpshift. */
export const SHIFT = Object.freeze({ release: .12, neutral: .1, restore: .25, clutchRate: 1800 });
/**
 * The car with the shift above on full-pedal upshifts and, unless downshift: false,
 * a change down under braking when the gear below would turn at most downshiftAt
 * (0.75) of the redline. options.upshift / options.brakingDownshift override fields.
 */
export function withShiftProfile(spec, options = {}) {
    const e = spec.engine, g = spec.gearbox;
    const upshift = { ...SHIFT, inertia: e.inertia ?? .15, drag: (e.braking ?? 60) / e.redline, triggerRpm: 0, ...options.upshift };
    const out = { ...spec, gearbox: { ...g, upshift } };
    if (options.downshift === false)
        return out;
    const at = options.downshiftAt ?? .75;
    const radius = spec.drive === 'fwd' ? spec.front.radius : spec.rear.radius;
    const entryKmh = g.ratios.map((_, gear) => gear < 2 ? 0 : at * e.redline / rpmPerRad * radius / (g.ratios[gear - 2] * g.final) * 3.6);
    out.gearbox.brakingDownshift = { entryKmh, coast: upshift.release, drag: upshift.drag, inertia: upshift.inertia, ...options.brakingDownshift };
    return out;
}
