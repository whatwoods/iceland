// A route on the ground plan: a circuit or a stage, as evenly spaced points with
// the direction and curvature at each. AI drivers follow it, and a tracker turns a
// car's position into distance along it, distance off its centre line and laps.
//
// Curvature is positive turning left, like everything else here.

/**
 * @param {number[][]} points  [[x, z], ...] the centre line passes through, in order
 * @param {{ closed?: boolean, width?: number, step?: number, left?: number | ArrayLike<number>, right?: number | ArrayLike<number> }} [options]
 *   closed: joins the last point to the first (default true); width: of the road, m; step: spacing of the samples, m;
 *   left, right: how far the road's edges are from the centre line, m, one per point (a road that
 *   narrows and widens, off-centre); half the width when absent
 */
const GRAVITY = 9.81;
const VSPAN = 12; // m either side the vertical curvature is measured over (DEM noise, a kerb's lip)

export function createPath(points, options = {}) {
  const closed = options.closed !== false;
  const count = points.length;
  const pick = (i) => points[closed ? ((i % count) + count) % count : Math.max(0, Math.min(count - 1, i))];

  // A smooth curve through the points, finely, then stepped off evenly.
  // fu: where along the points each fine sample is (point index + share of the span), so that
  // anything given per point can be carried over to the samples.
  const fx = [], fz = [], fs = [0], fu = [];
  const spans = closed ? count : count - 1;
  for (let i = 0; i < spans; i++) {
    const p0 = pick(i - 1), p1 = pick(i), p2 = pick(i + 1), p3 = pick(i + 2);
    for (let j = 0; j < 24; j++) {
      const t = j / 24, t2 = t * t, t3 = t2 * t;
      fu.push(i + t);
      fx.push(0.5 * (2 * p1[0] + (p2[0] - p0[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * t3));
      fz.push(0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * t3));
    }
  }
  if (closed) { fx.push(fx[0]); fz.push(fz[0]); } else { fx.push(pick(count - 1)[0]); fz.push(pick(count - 1)[1]); }
  fu.push(spans);
  for (let i = 1; i < fx.length; i++) fs.push(fs[i - 1] + Math.hypot(fx[i] - fx[i - 1], fz[i] - fz[i - 1]));
  const length = fs[fs.length - 1];
  const n = Math.max(4, Math.round(length / (options.step || 2)));
  const ds = length / (closed ? n : n - 1);
  const x = new Float64Array(n), z = new Float64Array(n), tx = new Float64Array(n), tz = new Float64Array(n), k = new Float64Array(n);
  const src = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    const s = i * ds;
    while (j < fs.length - 2 && fs[j + 1] < s) j++;
    const u = (s - fs[j]) / (fs[j + 1] - fs[j] || 1);
    x[i] = fx[j] + (fx[j + 1] - fx[j]) * u;
    z[i] = fz[j] + (fz[j + 1] - fz[j]) * u;
    src[i] = fu[j] + (fu[j + 1] - fu[j]) * u;
  }
  /** Values given one per point, carried over to the samples (straight between points). A number is the same everywhere. */
  const resample = (values) => {
    const out = new Float32Array(n);
    if (typeof values === 'number') return out.fill(values);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(src[i]), f = src[i] - a;
      const va = values[closed ? a % count : Math.min(a, count - 1)], vb = values[closed ? (a + 1) % count : Math.min(a + 1, count - 1)];
      out[i] = va + (vb - va) * f;
    }
    return out;
  };
  const w0 = (options.width || 10) / 2;
  const left = resample(options.left ?? w0), right = resample(options.right ?? w0);
  // half: the road's usual half width (where the edges are given, the median), for what only wants one number
  const half = options.width ? w0 : options.left !== undefined || options.right !== undefined ? Float32Array.from(left, (l, i) => (l + right[i]) / 2).sort()[n >> 1] : w0;
  const wrap = (i) => (closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));
  const head = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = wrap(i - 1), b = wrap(i + 1);
    const l = Math.hypot(x[b] - x[a], z[b] - z[a]) || 1;
    tx[i] = (x[b] - x[a]) / l; tz[i] = (z[b] - z[a]) / l;
    head[i] = Math.atan2(tx[i], tz[i]);
  }
  for (let i = 0; i < n; i++) {
    const a = wrap(i - 1), b = wrap(i + 1);
    let d = head[b] - head[a];
    d = Math.atan2(Math.sin(d), Math.cos(d));
    k[i] = a === b ? 0 : d / ((closed || (i > 0 && i < n - 1) ? 2 : 1) * ds);
  }

  const path = {
    n, ds, length, closed, half, x, z, tx, tz, k, left, right, src, resample,
    /** The edges at distance s: out.left, out.right, m from the centre line (both positive for a road the line runs down). */
    edges(s, out) {
      let u = s / ds;
      if (closed) u = ((u % n) + n) % n; else u = Math.max(0, Math.min(n - 1, u));
      const i = Math.floor(u), j = wrap(i + 1), f = u - i;
      out.left = left[i] + (left[j] - left[i]) * f;
      out.right = right[i] + (right[j] - right[i]) * f;
      return out;
    },
    /** Index of the sample nearest (px, pz). hint: where it was last time; under 0 searches the whole path. */
    locate(px, pz, hint = -1) {
      let best = 0, bd = Infinity;
      const from = hint < 0 ? 0 : hint - 12, to = hint < 0 ? n - 1 : hint + 24;
      for (let j = from; j <= to; j++) {
        const i = wrap(j);
        const d = (x[i] - px) ** 2 + (z[i] - pz) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      // lost (reset, or thrown a long way): look everywhere
      return hint >= 0 && bd > 900 ? path.locate(px, pz) : best;
    },
    /** Distance along the path and off its centre line (left +) of (px, pz), from the sample i that locate gave. */
    project(px, pz, i, out) {
      const along = (px - x[i]) * tx[i] + (pz - z[i]) * tz[i];
      out.s = i * ds + along;
      if (closed) out.s = ((out.s % length) + length) % length;
      out.offset = (px - x[i]) * tz[i] - (pz - z[i]) * tx[i];
      return out;
    },
    /** The centre line at distance s: out.x, out.z, out.tx, out.tz, out.k. */
    at(s, out) {
      let u = s / ds;
      if (closed) u = ((u % n) + n) % n; else u = Math.max(0, Math.min(n - 1, u));
      const i = Math.floor(u), j = wrap(i + 1), f = u - i;
      out.x = x[i] + (x[j] - x[i]) * f; out.z = z[i] + (z[j] - z[i]) * f;
      out.tx = tx[i] + (tx[j] - tx[i]) * f; out.tz = tz[i] + (tz[j] - tz[i]) * f;
      out.k = k[i] + (k[j] - k[i]) * f;
      return out;
    },
    /**
     * The speed a car can carry at each sample: what the corners allow, then
     * brought down ahead of each so that it can be reached by braking.
     * @param {{ lateral: number, brake: number, top?: number, down?: number, trail?: number, y?: ArrayLike<number>, crest?: number }} limits
     *   y (0.8.0): road height at each sample, m — crests and dips change grip and braking, grades
     *   braking; crest: no faster over a crest than leaves the road by crest·g
     *   lateral, brake: m/s^2; top: m/s; down: lateral gained per (m/s)^2 as a share (downforce);
     *   trail (0..1): the tyres' grip shared between braking and cornering. Without it the
     *   braking is planned at full strength even in the turn (more than the tyres have
     *   there); 1 brakes inside the grip ellipse, braking into the turn and letting the
     *   brake off as the cornering grows; 0 lets the brake off as soon as the turn
     *   begins, in proportion (most of it done before the turn-in)
     */
    profile(limits, line) {
      const v = new Float32Array(n);
      const top = limits.top || 100, down = limits.down || 0;
      // Along a line off the centre (a racing line) the corners are wider and the
      // distances between samples differ: curvature and spacing come from that line.
      let kk = k, step = null;
      if (line) {
        const lx = new Float64Array(n), lz = new Float64Array(n);
        for (let i = 0; i < n; i++) { const o = line(i * ds); lx[i] = x[i] + tz[i] * o; lz[i] = z[i] - tx[i] * o; }
        kk = new Float64Array(n); step = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          const a = wrap(i - 1), b = wrap(i + 1);
          step[i] = Math.hypot(lx[b] - lx[i], lz[b] - lz[i]);
          if (a === i || b === i) continue;
          let d = Math.atan2(lx[b] - lx[i], lz[b] - lz[i]) - Math.atan2(lx[i] - lx[a], lz[i] - lz[a]);
          d = Math.atan2(Math.sin(d), Math.cos(d));
          kk[i] = d / (0.5 * (Math.hypot(lx[i] - lx[a], lz[i] - lz[a]) + step[i]) || 1);
        }
      }
      // Hills (limits.y, optional: road height at each sample, m). Over a crest the road falls
      // away and the tyres press less: cornering grip and braking scale by 1 + kv·v²/g, kv the
      // vertical curvature (− on a crest, measured over ±VSPAN m; dips are not counted on). limits.crest
      // (optional, share of g): no faster than lets the car leave the road over a crest by that much.
      // Downhill the brakes have gravity against them, uphill with them (grade, rise / run).
      const y = limits.y, crest = limits.crest;
      let kv = null, grade = null;
      if (y) {
        if (y.length !== n) throw new RangeError('limits.y must have a height for every sample');
        kv = new Float64Array(n); grade = new Float64Array(n);
        const h = Math.max(1, Math.round(VSPAN / ds));
        for (let i = 0; i < n; i++) {
          const a = closed ? wrap(i - h) : Math.max(0, i - h), b = closed ? wrap(i + h) : Math.min(n - 1, i + h);
          const da = closed ? h : i - a, db = closed ? h : b - i;
          if (da && db) kv[i] = 2 * ((y[b] - y[i]) / (db * ds) - (y[i] - y[a]) / (da * ds)) / ((da + db) * ds);
          const j = closed ? wrap(i + 1) : Math.min(n - 1, i + 1);
          grade[i] = j === i ? 0 : (y[j] - y[i]) / ((step ? step[i] : ds) || ds);
        }
      }
      for (let i = 0; i < n; i++) {
        // (a crest only takes grip away in a corner: on the straight it needs none — that limit is crest's)
        // (dips are not counted on: the extra load in a compression comes and goes too fast to plan on)
        const lift = kv && kv[i] < 0 ? limits.lateral * kv[i] / GRAVITY * Math.min(1, Math.abs(kk[i]) * 500) : 0;
        const c = Math.abs(kk[i]) - limits.lateral * down - lift;
        v[i] = c > limits.lateral / (top * top) ? Math.sqrt(limits.lateral / c) : top;
        // a crest: no faster than leaves the road by crest·g (1 + kv·v²/g ≥ −crest)
        if (kv && kv[i] < 0 && crest !== undefined) v[i] = Math.min(v[i], Math.sqrt((1 + crest) * GRAVITY / -kv[i]));
      }
      const trail = limits.trail;
      for (let pass = 0; pass < (closed ? 2 : 1); pass++) {
        for (let i = n - 1; i >= 0; i--) {
          const next = closed ? v[wrap(i + 1)] : i === n - 1 ? v[i] : v[i + 1];
          let brake = limits.brake;
          if (trail !== undefined) {
            // share of the cornering grip in use here at the speed it leaves at
            const u = Math.min(1, (next * next * Math.abs(kk[i])) / (limits.lateral * (1 + down * next * next)));
            const before = 1 - u, within = Math.sqrt(1 - u * u);
            brake *= Math.max(0.1, before + trail * (within - before));
          }
          if (kv) brake = brake * Math.max(0.2, 1 + Math.min(0, kv[i]) * next * next / GRAVITY) + GRAVITY * grade[i];
          v[i] = Math.min(v[i], Math.sqrt(Math.max(0, next * next + 2 * Math.max(0.5, brake) * (step ? step[i] : ds))));
        }
      }
      return v;
    },
    /**
     * A racing line: how far left of the centre (m) to be at each distance, so that the
     * line bends as little as the road allows (least total curvature; out-in-out comes
     * from that, and a long corner is taken as one wide arc rather than hugging its inside).
     * room: how far either side of the centre it may go, m; or { left, right }, how far it may go
     * to each side, each a number or one per sample (a road with edges of its own: the edges less
     * a margin). Returns s => offset, with the offsets per sample on it as .offsets.
     */
    racingLine(room) {
      const side = (r) => (typeof r === 'number' ? new Float32Array(n).fill(r) : Float32Array.from(r));
      const hi = side(typeof room === 'number' ? room : room.left), lo = side(typeof room === 'number' ? room : room.right);
      for (let i = 0; i < n; i++) {
        lo[i] = -lo[i];
        if (lo[i] > hi[i]) lo[i] = hi[i] = (lo[i] + hi[i]) / 2; // narrower than the margins: down the middle of what there is
      }
      const fit = (c, o) => (o < lo[c] ? lo[c] : o > hi[c] ? hi[c] : o);
      // Solved on coarse rings first (the bending settles slowly on a fine one), each
      // level starting from the one before, then on the samples themselves.
      const spline = (from, m, every, count, at) => {
        const out = new Float64Array(count);
        const g = (q) => from[closed ? ((q % m) + m) % m : Math.max(0, Math.min(m - 1, q))];
        for (let i = 0; i < count; i++) {
          const u = i / every, j = Math.floor(u), f = u - j;
          const p0 = g(j - 1), p1 = g(j), p2 = g(j + 1), p3 = g(j + 2);
          out[i] = fit(at(i), 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f));
        }
        return out;
      };
      // One sweep moves each point toward where it would make the bend at it and its
      // neighbours as even as possible: (-p[i-2] + 4p[i-1] + 4p[i+1] - p[i+2]) / 6,
      // across the road only, and never past the edges.
      const relax = (count, at, o, sweeps) => {
        const q = (i) => (closed ? ((i % count) + count) % count : Math.max(0, Math.min(count - 1, i)));
        const px = (i) => x[at(q(i))] + tz[at(q(i))] * o[q(i)], pz = (i) => z[at(q(i))] - tx[at(q(i))] * o[q(i)];
        for (let it = 0; it < sweeps; it++) {
          for (let i = 0; i < count; i++) {
            if (!closed && (i < 2 || i > count - 3)) continue;
            const c = at(i);
            const mx = (4 * (px(i - 1) + px(i + 1)) - px(i - 2) - px(i + 2)) / 6 - x[c];
            const mz = (4 * (pz(i - 1) + pz(i + 1)) - pz(i - 2) - pz(i + 2)) / 6 - z[c];
            const want = mx * tz[c] - mz * tx[c];
            o[i] = fit(c, o[i] + (want - o[i]) * 0.8);
          }
        }
      };
      let prev = null, prevM = 0, prevEvery = 0;
      for (const spacing of [24, 12, 6]) {
        const every = Math.max(1, Math.round(spacing / ds)), m = Math.max(5, Math.floor(n / every));
        const at = (i) => Math.min(n - 1, i * every);
        const o = prev ? spline(prev, prevM, every / prevEvery, m, at) : Float64Array.from({ length: m }, (_, i) => fit(at(i), 0));
        relax(m, at, o, 3000);
        prev = o; prevM = m; prevEvery = every;
      }
      const offsets = new Float32Array(spline(prev, prevM, prevEvery, n, (i) => i));
      const fine = Float64Array.from(offsets);
      relax(n, (i) => i, fine, 200);
      offsets.set(fine);
      const line = (s) => {
        let u = s / ds;
        if (closed) u = ((u % n) + n) % n; else u = Math.max(0, Math.min(n - 1, u));
        const i = Math.floor(u), j = wrap(i + 1);
        return offsets[i] + (offsets[j] - offsets[i]) * (u - i);
      };
      line.offsets = offsets;
      return line;
    },
  };
  return path;
}

/**
 * Follows one car along a path: where it is, how far off the centre line, which lap.
 * Call update() once a step. total is the distance covered since it started, laps included.
 */
export function createTracker(path, car) {
  const tr = { car, i: -1, s: 0, offset: 0, lap: 0, total: 0, speed: 0,
    reset() { tr.i = -1; tr.lap = 0; tr.update(); },
    update() {
      const was = tr.i < 0 ? null : tr.s;
      tr.i = path.locate(car.body.x, car.body.z, tr.i);
      path.project(car.body.x, car.body.z, tr.i, tr);
      if (was !== null && path.closed) {
        if (tr.s < was - path.length / 2) tr.lap++;
        else if (tr.s > was + path.length / 2) tr.lap--;
      }
      tr.total = tr.lap * path.length + tr.s;
      tr.speed = car.tel.speed;
      return tr;
    },
  };
  tr.update();
  return tr;
}
