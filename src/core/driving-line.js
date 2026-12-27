// Driving line: the arrows on the road that show where to drive and how fast.
// The colours, colour thresholds, braking-table share 0.85 and arrow geometry were
// read from the FH6 game files; the line itself is the path's racing line and the
// speeds are planned here (src/speed-profile.js), counting slope and banking.
//
//   const guide = createDrivingLine(path, car.spec, { height });   // once per track and car
//   guide.update(car);                                             // each frame
//   guide.cueAt(i, car.tel.groundSpeed)  // -1 red (brake) … 0 yellow … 1 green
//   kit/driving-line.js draws it with three.js.
import { createPath } from './path.js';
import { planPathSpeeds } from './speed-profile.js';
import { GRAVITY } from './vehicle.js';

/** Write four pre-projection strip corners in the FH6 geometry shader's emit order.
 * The producer supplies its transverse input and three material controls. */
export function writeDrivingLineQuad(out, offset, start, next, transverse, widthScale, lengthScale, lift) {
    const dx = next.x - start.x, dy = next.y - start.y, dz = next.z - start.z;
    const { x: nx, y: ny, z: nz } = transverse;
    const ax = ny * dz - nz * dy, ay = nz * dx - nx * dz, az = nx * dy - ny * dx;
    const al = Math.hypot(ax, ay, az);
    if (!(al > 1e-10))
        return false;
    const bx = dy * az - dz * ay, by = dz * ax - dx * az, bz = dx * ay - dy * ax;
    const bl = Math.hypot(bx, by, bz);
    const scale = Math.fround(.6), span = widthScale * scale / bl, along = lengthScale * scale;
    const x = start.x + lift * ax / al, y = start.y + lift * ay / al, z = start.z + lift * az / al;
    for (let i = 0; i < 4; i++) {
        const lateral = (i % 2 === 0 ? -span : span), forward = i < 2 ? 0 : along;
        out[offset++] = x + lateral * bx + forward * dx;
        out[offset++] = y + lateral * by + forward * dy;
        out[offset++] = z + lateral * bz + forward * dz;
    }
    return true;
}
// A display aid. These colours and speed-delta endpoints come from the game
// constructors. The choice of m/s, blending and braking-only rule are ours.
export const drivingLineDefaults = {
    greenBegin: 0, greenFull: 6, redBegin: -1, redFull: -7,
    greenBeginAlt: 0, greenFullAlt: 6, redBeginAlt: -6, redFullAlt: -12,
    green: 0x2c932c, yellow: 0xc0a434, red: 0xc02734,
    brakingTableScale: Math.fround(.85), lateralTableScale: 1,
};
export function drivingLineCue(speed, target, alt = false) {
    const d = drivingLineDefaults, delta = target - speed;
    const redBegin = alt ? d.redBeginAlt : d.redBegin, redFull = alt ? d.redFullAlt : d.redFull;
    const greenBegin = alt ? d.greenBeginAlt : d.greenBegin, greenFull = alt ? d.greenFullAlt : d.greenFull;
    if (delta < redBegin)
        return -Math.min(1, (delta - redBegin) / (redFull - redBegin));
    if (delta > greenBegin)
        return Math.min(1, (delta - greenBegin) / (greenFull - greenBegin));
    return 0;
}
/**
 * The line a car should take round a path and the speed it can carry at each point of it.
 * options: margin (m kept from each edge beyond half the car's width, default 0.45);
 *   height(x, z) for slope and banking (flat when absent); room (override racingLine's room);
 *   measured (drive-limits.js: what the car really does at the player's assist level) with share, how much
 *   of the measured cornering to advise (0.7; less where nothing catches a mistake). Without it the limits are
 *   estimated from the tyre's mu, which overrates quick cars' brakes and does not know the assist level;
 *   lateral, brake (m/s², override either);
 *   brakeCurve (a speed-dependent table, see speed-profile.js), alt (the alternative colour thresholds).
 *   offsets: the line already worked out, one offset from the centre per path sample, signed as
 *   racingLine's offsets: a game that stores its line skips racingLine (slow on a long track).
 * Returns { line, speeds, index, update(car), cueAt(i, speed), braking(i, speed), pathSpeeds() }.
 */
export function createDrivingLine(path, spec, options = {}) {
  const d = drivingLineDefaults;
  let offsets = options.offsets;
  if (!offsets) {
    const half = spec.size[0] / 2 + (options.margin ?? 0.45);
    const edge = (e) => (e && e.length ? Float32Array.from(e, (v) => Math.max(0, v - half)) : Math.max(0, path.half - half));
    const room = options.room ?? (path.left ? { left: edge(path.left), right: edge(path.right) } : Math.max(0, path.half - half));
    offsets = path.racingLine(room).offsets;
  }
  const points = Array.from({ length: path.n }, (_, i) => {
    const o = offsets[i];
    return [path.x[i] + path.tz[i] * o, path.z[i] - path.tx[i] * o];
  });
  const line = createPath(points, { closed: path.closed, width: path.half * 2, step: path.ds });
  const h = options.height, heights = h ? Float32Array.from(line.x, (x, i) => h(x, line.z[i])) : undefined;
  // Rise across a metre of road, left minus right: positive leans the road into a left bend.
  const bankTan = h ? Float32Array.from(line.x, (x, i) => {
    const z = line.z[i], dx = 0.5 * line.tz[i], dz = -0.5 * line.tx[i];
    return h(x - dx, z - dz) - h(x + dx, z + dz);
  }) : undefined;
  const grip = Math.min(spec.tire.mu, spec.brakes.maxG ?? spec.tire.mu);
  const m = options.measured, brakeCurve = options.brakeCurve ?? (options.brake === undefined ? m?.brake : undefined);
  const limits = {
    lateral: options.lateral ?? (m ? (options.share ?? 0.7) * m.lateral : undefined) ?? 0.85 * d.lateralTableScale * spec.tire.mu * GRAVITY,
    brake: options.brake ?? d.brakingTableScale * grip * GRAVITY,
    brakeCurve, brakeScale: brakeCurve ? d.brakingTableScale : undefined,
    heights, bankTan,
  };
  const speeds = planPathSpeeds(line.k, line.ds, line.closed, limits);
  const guide = {
    line, speeds, limits, index: -1, alt: !!options.alt,
    /** Find the car on the line; returns the sample index. */
    update(car) { guide.index = line.locate(car.body.x, car.body.z, guide.index); return guide.index; },
    cueAt: (i, speed) => drivingLineCue(speed, speeds[i], options.alt),
    /** The speeds again, one per sample of the path the line was made from (the slowest line sample
     *  nearest each): for a game that draws the line in its road shader by the path's distance. */
    pathSpeeds() {
      const out = new Float32Array(path.n).fill(NaN);
      let h = -1;
      for (let j = 0; j < line.n; j++) { h = path.locate(line.x[j], line.z[j], h); out[h] = Number.isNaN(out[h]) ? speeds[j] : Math.min(out[h], speeds[j]); }
      const first = out.findIndex((v) => !Number.isNaN(v));
      for (let i = first + 1; i < path.n; i++) if (Number.isNaN(out[i])) out[i] = out[i - 1];
      if (first > 0) out.fill(out[path.closed ? path.n - 1 : first], 0, first);
      return out;
    },
    /** Braking-only mode shows an arrow only where the car is too fast for it. */
    braking: (i, speed) => drivingLineCue(speed, speeds[i], options.alt) < 0,
  };
  return guide;
}
