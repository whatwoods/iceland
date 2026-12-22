// A race track from a centre line: the road with its height and banking, kerbs, a
// strip of runoff, the guard rails as walls, checkpoints, and the ground a car drives
// on. Pure numbers; kit/track-mesh.js draws it. After 纽博格林's track/track.js, without
// its track packs.
//
//   const track = createTrack(points, { width: 10, height: (x, z) => terrain(x, z), base: terrain });
//   const car = createVehicle(spec, track.groundFor(), { obstacles: track.obstacles });
//   track.line(s)                     // the racing line, m left of the centre
//   track.checkpoints                 // [{ s, x, z, tx, tz, left, right }], in order from the line
//
// Across the road from the centre: road to the edge (path.left / path.right), kerb,
// runoff, then `shoulder` metres over which the ground eases onto `base`; rails stand
// at the runoff's outer edge. Past that the base ground, or the road's edge level.
import { createPath } from './path.js';
import { createObstacles } from './collide.js';
import { SURFACE } from './tire.js';

export const TRACK = {
  width: 10, // m, when left / right are not given
  step: 2, // m between samples
  kerb: 0.9, // m wide, each side
  runoff: 4, // m of runoff past the kerb
  shoulder: 1, // m over which the ground past the runoff eases onto the base ground
  rails: true, // guard rails at the runoff's outer edge; false for none. Where another part of the
  // track comes that close (a hairpin, two straights side by side) the rail is left out
  railHeight: [-0.6, 1], // m below and above the road the rail's wall reaches
  checkpoints: 8, // evenly spaced, the first at the line
  lineMargin: 1.3, // m the racing line keeps in from the edge plus half the kerb
  surfaces: { road: SURFACE.tarmac, kerb: SURFACE.kerb, runoff: SURFACE.grass },
};

/**
 * points: [[x, z], ...] of the centre line, as createPath. options: anything in TRACK, and
 *   closed, left, right: as createPath (one per point, or a number);
 *   height: the road's centre height, a number, one per point, or (x, z) => y;
 *   bank: tan of the road's cross slope, one per point or a number; + raises the left edge;
 *   kerbLeft, kerbRight, railLeft, railRight: one per point, over kerb and rails (rail: m from the centre, −1 for none);
 *   base: the ground around the track ({ sample(x, z, out) }), for past the runoff.
 */
export function createTrack(points, options = {}) {
  const o = Object.assign({}, TRACK, options);
  o.surfaces = Object.assign({}, TRACK.surfaces, options.surfaces);
  const path = createPath(points, { closed: o.closed, width: o.width, left: o.left, right: o.right, step: o.step });
  const n = path.n, ds = path.ds, L = path.length;
  const per = (v, fallback) => (v === undefined ? new Float32Array(n).fill(fallback) : typeof v === 'number' ? new Float32Array(n).fill(v) : path.resample(v));
  const y = typeof o.height === 'function' ? Float32Array.from({ length: n }, (_, i) => o.height(path.x[i], path.z[i])) : per(o.height, 0);
  const bank = per(o.bank, 0);
  const dzL = Float32Array.from(bank, (b, i) => b * path.left[i]), dzR = Float32Array.from(bank, (b, i) => -b * path.right[i]);
  const kerbL = per(o.kerbLeft, o.kerb), kerbR = per(o.kerbRight, o.kerb);
  const railL = o.railLeft !== undefined ? per(o.railLeft) : Float32Array.from(path.left, (e, i) => (o.rails ? e + kerbL[i] + o.runoff : -1));
  const railR = o.railRight !== undefined ? per(o.railRight) : Float32Array.from(path.right, (e, i) => (o.rails ? e + kerbR[i] + o.runoff : -1));
  const wrap = (i) => ((i % n) + n) % n;

  /** Height of the road at sample i, off the centre line (left +): the centre plus that side's slope, held flat past the edge. */
  const roadY = (i, off) => {
    if (off >= 0) return y[i] + dzL[i] * Math.min(off / Math.max(path.left[i], 0.1), 1);
    return y[i] + dzR[i] * Math.min(-off / Math.max(path.right[i], 0.1), 1);
  };
  /** World position of (s along, off the centre, lift above the road). */
  const at = (s, off = 0, lift = 0, out = [0, 0, 0]) => {
    const u = (path.closed ? ((s % L) + L) % L : Math.max(0, Math.min(L, s))) / ds;
    const i = Math.min(n - 1, Math.floor(u)), j = path.closed ? wrap(i + 1) : Math.min(n - 1, i + 1), t = u - Math.floor(u);
    const tx = path.tx[i], tz = path.tz[i];
    out[0] = path.x[i] + (path.x[j] - path.x[i]) * t + tz * off;
    out[2] = path.z[i] + (path.z[j] - path.z[i]) * t - tx * off;
    out[1] = roadY(i, off) + (roadY(j, off) - roadY(i, off)) * t + lift;
    return out;
  };

  // Whether a point is on the road or kerbs of any part of the track (with a metre to spare).
  const near = { s: 0, offset: 0 };
  const onRoad = (p) => {
    for (let i = 0; i < n; i++) {
      const dx = p[0] - path.x[i], dz = p[2] - path.z[i];
      if (dx * dx + dz * dz > 900) continue;
      path.project(p[0], p[2], i, near);
      const along = dx * path.tx[i] + dz * path.tz[i];
      if (Math.abs(along) > ds) continue;
      const e = near.offset >= 0 ? path.left[i] + kerbL[i] : path.right[i] + kerbR[i];
      if (Math.abs(near.offset) < e + 1) return true;
    }
    return false;
  };
  // Rails: a wall every two samples on each side, from below the road to above it.
  const rails = [];
  for (const [side, bar] of [[1, railL], [-1, railR]]) {
    const last = path.closed ? n : n - 1;
    for (let i = 0; i < last; i += 2) {
      const j = path.closed ? wrap(Math.min(i + 2, n)) : Math.min(i + 2, n - 1);
      if (bar[i] < 0 || bar[j] < 0) continue;
      const p = [path.x[i] + path.tz[i] * side * bar[i], roadY(i, side * bar[i]), path.z[i] - path.tx[i] * side * bar[i]];
      const q = [path.x[j] + path.tz[j] * side * bar[j], roadY(j, side * bar[j]), path.z[j] - path.tx[j] * side * bar[j]];
      if (o.railLeft === undefined && side > 0 || o.railRight === undefined && side < 0) {
        if (onRoad(p) || onRoad(q) || onRoad([(p[0] + q[0]) / 2, 0, (p[2] + q[2]) / 2])) continue;
      }
      rails.push({ p, q, side });
    }
  }
  /** Puts the rails into obstacles (createObstacles); extra: over each wall's options (friction, restitution...). */
  const addRails = (obstacles, extra) => {
    for (const { p, q } of rails) obstacles.wall(p[0], p[2], q[0], q[2], Object.assign({ y0: Math.min(p[1], q[1]) + o.railHeight[0], y1: Math.max(p[1], q[1]) + o.railHeight[1] }, extra));
    return obstacles;
  };

  const count = typeof o.checkpoints === 'number' ? o.checkpoints : o.checkpoints.length;
  const checkpoints = Array.from({ length: count }, (_, k) => {
    const s = typeof o.checkpoints === 'number' ? (L * k) / count : o.checkpoints[k];
    const c = path.at(s, {}), e = path.edges(s, {});
    return { s, x: c.x, z: c.z, tx: c.tx, tz: c.tz, left: e.left, right: e.right };
  });

  const line = path.racingLine({
    left: Float32Array.from(path.left, (e, i) => e + 0.5 * kerbL[i] - o.lineMargin),
    right: Float32Array.from(path.right, (e, i) => e + 0.5 * kerbR[i] - o.lineMargin),
  });

  // How far the track reaches, to hand anything well away from it straight to the base ground.
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, reach = 0;
  for (let i = 0; i < n; i++) {
    x0 = Math.min(x0, path.x[i]); x1 = Math.max(x1, path.x[i]); z0 = Math.min(z0, path.z[i]); z1 = Math.max(z1, path.z[i]);
    reach = Math.max(reach, path.left[i] + kerbL[i], path.right[i] + kerbR[i]);
  }
  reach += o.runoff + o.shoulder + 2;
  const { road: ROAD, kerb: KERB, runoff: RUNOFF } = o.surfaces;
  const base = o.base || null;
  const outside = { h: 0, nx: 0, ny: 1, nz: 0, surface: 0 };

  /**
   * A ground for cars on the track (createVehicle's ground). Each car may have its own, so that
   * each keeps its own place along the track; one shared by several works, only a little slower.
   */
  function groundFor() {
    let hint = -1;
    return {
      /** Before a car is put at s: where to start looking. */
      hint(s) { hint = wrap(Math.round(s / ds)); },
      sample(x, z, out) {
        if (base && (x < x0 - reach || x > x1 + reach || z < z0 - reach || z > z1 + reach)) { base.sample(x, z, out); return; }
        const i = path.locate(x, z, hint);
        hint = i;
        const tx = path.tx[i], tz = path.tz[i];
        const along = (x - path.x[i]) * tx + (z - path.z[i]) * tz;
        const off = (x - path.x[i]) * tz - (z - path.z[i]) * tx;
        const left = off >= 0, u = Math.abs(off);
        const w = left ? path.left[i] : path.right[i], kw = left ? kerbL[i] : kerbR[i];
        if (base && u > w + kw + o.runoff + o.shoulder) { base.sample(x, z, out); return; }
        const f = i + along / ds, a = path.closed ? wrap(Math.floor(f)) : Math.max(0, Math.min(n - 1, Math.floor(f)));
        const b = path.closed ? wrap(a + 1) : Math.min(n - 1, a + 1), t = f - Math.floor(f);
        const ya = roadY(a, off), yb = roadY(b, off);
        const g = (yb - ya) / ds;
        let h = ya + (yb - ya) * t, c = 0; // c: slope across, dh / d(off)
        if (u <= w) { c = left ? dzL[i] / Math.max(w, 0.1) : -dzR[i] / Math.max(w, 0.1); out.surface = ROAD; }
        else if (u <= w + kw) out.surface = KERB;
        else {
          out.surface = RUNOFF;
          const k = (u - w - kw - o.runoff) / o.shoulder;
          if (base && k > 0) {
            // easing from the road's edge level onto the ground around
            base.sample(x, z, outside);
            c = ((outside.h - h) / o.shoulder) * (left ? 1 : -1);
            h += (outside.h - h) * Math.min(1, k);
            out.surface = outside.surface;
          }
        }
        const gx = g * tx + c * tz, gz = g * tz - c * tx, l = Math.hypot(gx, 1, gz);
        out.h = h; out.nx = -gx / l; out.ny = 1 / l; out.nz = -gz / l;
        if (base) { out.water = -Infinity; out.flowX = out.flowZ = 0; }
      },
    };
  }

  const surfacesOn = new Set([ROAD, KERB]);
  return {
    path, line, rails, checkpoints, length: L, runoff: o.runoff,
    y, bank, dzL, dzR, kerbL, kerbR, railL, railR,
    obstacles: addRails(createObstacles()),
    addRails, groundFor, roadY, at,
    /** A wheel on this surface is off the track (kerbs count as on it). */
    isOutside(surface) { return !surfacesOn.has(surface); },
  };
}
