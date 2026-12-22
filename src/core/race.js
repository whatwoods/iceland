// A race's rules, as numbers: grid, start lights, laps and sectors, positions and
// gaps, the finish, putting a stuck, upside-down or lost car back on the road, and
// the ghost of a lap. It never drives a car: the game steps the cars and the AI
// as it likes and calls race.step() after. From 纽博格林 / 城市赛道 src/game/.
//
//   const race = createRace(path, [{ car: player }, { car: ai, ai: true }, ...], { laps: 3 });
//   race.placeOnGrid();                       // each entry to its slot behind the line
//   every physics step:
//     if (race.holding) input = race.hold(input)        // waiting for the lights: handbrake on
//     drive and step every car; for each pair: if (race.collides(a, b)) collideCars(a.car, b.car)
//     race.step(dt);
//     for (const ev of race.events.splice(0)) ...         // go, start, sector, lap, finish, rescue, rescued, done
//   race.standings(), race.gap(a, b), race.lights (0–5)
//
// Laps count by net distance along the path (createTracker's total), so driving back
// over the line and forward again is not a lap; a jump in distance (a short cut, being
// carried) makes the lap not count.
import { createTracker } from './path.js';

export const RACE = {
  laps: 3,
  grid: { first: 4, gap: 16, side: 2.6 }, // m: first slot behind the line, same-side slots apart, off the centre
  lights: { step: 1, holdMin: 0.4, holdMax: 1.6 }, // s: between lights, then out after a random hold
  // stuck: s of no progress (an AI car), or of throttle held under walking pace (a player);
  // flip: s upside down; off: s further than offBy m outside the edges; back: m back up the road
  // it is put; ghost: s it passes through other cars after; fade: s before it is moved
  rescue: { stuck: 3, flip: 1, off: 4, offBy: 8, back: 20, ghost: 2, fade: 0.3 },
  maxLap: 600, // s: a lap longer than this does not count
  jump: 60, // m of distance in one step that is not driving
  pass: 10, // m between the marks gaps are worked out from
  seed: 7,
};

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

/**
 * Lap and sector times for one car. length: the lap; sectors: distances along the lap where
 * the sector lines are (any number, in order). update(t, total) every step returns what happened:
 *   { type: 'start' }                                   first over the line
 *   { type: 'sector', index, time, split, valid, clean } over sector line index; time into the lap, split of that sector;
 *                                                       clean: this sector had no invalidate() or penalize() in it
 *   { type: 'lap', lap, time, raw, pen, penalties, splits, valid, secValid } a lap done; time = raw + pen (penalty
 *                                                       seconds), splits are raw; secValid: each sector clean
 * options: maxLap, jump (m in one step that makes the lap not count; Infinity for a game that teleports on rescue).
 */
export function createLapTimer(length, sectors = [], options = {}) {
  const maxLap = options.maxLap ?? RACE.maxLap, jump = options.jump ?? RACE.jump;
  const marks = [...sectors, length], m = marks.length;
  const tm = {
    lap: 0, base: 0, t0: 0, next: 0, splits: new Array(m).fill(0), valid: true, last: null, laps: [],
    pen: 0, penalties: [], secOk: true, secValid: new Array(m).fill(true),
    /** This lap will not count (a short cut); it is still timed. Its sector is not clean either. */
    invalidate() { tm.valid = false; tm.secOk = false; },
    /** Adds sec seconds to this lap (a rescue, off the track): the lap still counts, this sector is not clean.
     *  penalties keeps [time into the lap, seconds] for scoredMarks(). */
    penalize(sec, t = tm.last?.t ?? tm.t0) {
      if (!tm.lap) return;
      tm.penalties.push([tm.now(t), sec]);
      tm.pen += sec;
      tm.secOk = false;
    },
    now(t) { return tm.lap > 0 ? t - tm.t0 : 0; },
    reset() { Object.assign(tm, { lap: 0, base: 0, t0: 0, next: 0, splits: new Array(m).fill(0), valid: true, pen: 0, penalties: [], secOk: true, secValid: new Array(m).fill(true), last: null, laps: [] }); },
    update(t, total) {
      const was = tm.last;
      tm.last = { t, total };
      if (!was) return null;
      if (Math.abs(total - was.total) > jump) { tm.valid = false; tm.secOk = false; return null; }
      const cross = (mark) => was.total < mark && total >= mark;
      const when = (mark) => was.t + ((mark - was.total) / (total - was.total || 1)) * (t - was.t);
      if (tm.lap === 0) {
        if (!cross(0)) return null;
        Object.assign(tm, { lap: 1, base: 0, t0: when(0), next: 0, splits: new Array(m).fill(0), valid: true, pen: 0, penalties: [], secOk: true, secValid: new Array(m).fill(true) });
        return { type: 'start' };
      }
      if (t - tm.t0 > maxLap) tm.valid = false;
      const mark = tm.base + marks[tm.next];
      if (!cross(mark)) return null;
      const at = when(mark), k = tm.next;
      let before = 0;
      for (let i = 0; i < k; i++) before += tm.splits[i];
      tm.splits[k] = at - tm.t0 - before;
      tm.secValid[k] = tm.secOk;
      tm.secOk = true;
      if (k < m - 1) { tm.next++; return { type: 'sector', index: k, time: at - tm.t0, split: tm.splits[k], valid: tm.valid, clean: tm.secValid[k] }; }
      const raw = at - tm.t0;
      const done = { type: 'lap', lap: tm.lap, time: raw + tm.pen, raw, pen: tm.pen, penalties: tm.penalties, splits: tm.splits.slice(), valid: tm.valid, secValid: tm.secValid.slice() };
      tm.laps.push(done);
      Object.assign(tm, { lap: tm.lap + 1, base: tm.base + length, t0: at, next: 0, splits: new Array(m).fill(0), valid: true, pen: 0, penalties: [], secOk: true, secValid: new Array(m).fill(true) });
      return done;
    },
  };
  return tm;
}

/** Best lap, best of each sector (valid laps only) and the ideal lap. saved: a toJSON() from before (dropped if its
 *  sector count differs). cleanSectors: a sector best also comes from an invalid or penalized lap if that sector was
 *  clean (lap.secValid), for long laps where one mistake should not throw the other sectors away. */
export function createBests(sectors = 3, saved, { cleanSectors = false } = {}) {
  if (saved?.splits && saved.splits.length !== sectors) saved = null;
  const b = { lap: saved?.lap ?? 0, splits: saved?.splits?.slice() ?? new Array(sectors).fill(0), sectors: saved?.sectors?.slice() ?? new Array(sectors).fill(0) };
  return {
    get lap() { return b.lap; },
    get splits() { return b.splits; },
    get sectors() { return b.sectors; },
    get ideal() { return b.sectors.every((x) => x > 0) ? b.sectors.reduce((a, x) => a + x, 0) : 0; },
    /** Records a lap event; returns { best, sectors: [new best each] }. Under a millisecond better is not better. */
    add(lap) {
      const ok = (i) => (cleanSectors && lap.secValid ? lap.secValid[i] : lap.valid);
      const sec = lap.splits.map((x, i) => { const better = ok(i) && x > 0 && (!b.sectors[i] || x < b.sectors[i] - 0.001); if (better) b.sectors[i] = x; return better; });
      if (!lap.valid) return { best: false, sectors: sec };
      const best = !b.lap || lap.time < b.lap - 0.001;
      if (best) { b.lap = lap.time; b.splits = lap.splits.slice(); }
      return { best, sectors: sec };
    },
    toJSON() { return { lap: b.lap, splits: b.splits, sectors: b.sectors }; },
  };
}

/** 84.317 → '1:24.317'; a difference → '+0.412' / '−1.208'. */
export function formatTime(s) {
  if (!(s > 0)) return '–:––.–––';
  const ms = Math.round(s * 1000);
  return `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}`;
}
export function formatDelta(d) { return (d < 0 ? '−' : '+') + Math.abs(d).toFixed(3); }

/** Whole penalty seconds in a saved best whose lap time includes them and whose splits do not. */
export function savedPenalty(best) {
  return Math.max(0, Math.round(best.lap - best.splits.reduce((a, x) => a + x, 0)));
}

/** Times into a lap (marks, e.g. every 10 m) with the lap's penalties added where they happened, for live gaps
 *  against a penalized best; without penalties' times, pen is spread over the lap. Ghosts still play raw time. */
export function scoredMarks(marks, pen, penalties, raw) {
  if (!pen || !marks.length) return marks;
  if (!penalties?.length) return marks.map((t) => t + (pen * t) / raw);
  let i = 0, added = 0;
  return marks.map((t) => {
    while (i < penalties.length && penalties[i][0] <= t) added += penalties[i++][1];
    return t + added;
  });
}

/**
 * path: the circuit (createPath, or a createTrack's path). entries: [{ car, ai?, tracker?, ground? }];
 * ai: judged stuck by lack of progress rather than by throttle held; ground with hint(s): told before
 * the car is put somewhere. options: anything in RACE, and
 *   player: index of the entry whose finish ends the race (0); sectors: sector lines (default thirds);
 *   isOutside(surface): a wheel off the track (the track's; default: never), for off-track rescues.
 */
export function createRace(path, entries, options = {}) {
  const o = Object.assign({}, RACE, options);
  o.grid = Object.assign({}, RACE.grid, options.grid);
  o.lights = Object.assign({}, RACE.lights, options.lights);
  o.rescue = Object.assign({}, RACE.rescue, options.rescue);
  const L = path.length, rand = rng(o.seed);
  const sectors = o.sectors ?? [L / 3, (2 * L) / 3];
  const spot = { x: 0, z: 0, tx: 0, tz: 1, k: 0 }, edge = { left: 0, right: 0 };
  const field = entries.map((e, id) => Object.assign(e, {
    id, tracker: e.tracker || createTracker(path, e.car), timer: createLapTimer(L, sectors, o),
    rescueT: 0, ghostT: 0, stuckT: 0, flipT: 0, offT: 0, rescues: 0, finishT: 0, estimated: false, pass: [], progress: { t: 0, total: 0 },
  }));
  const player = field[o.player ?? 0];
  const intro = o.intro ?? 0;
  const goAt = intro + 5 * o.lights.step + o.lights.holdMin + rand() * (o.lights.holdMax - o.lights.holdMin);

  function setTotal(tr, total) {
    tr.i = -1; tr.update();
    tr.lap = Math.round((total - tr.s) / L);
    tr.total = tr.lap * L + tr.s;
  }
  const race = {
    entries: field, player, laps: o.laps, length: L, sectors,
    t: 0, goAt,
    state: 'grid', // grid → run → done
    events: [],
    /** Lights lit, 0 to 5; 0 again once they go out. */
    get lights() { return race.state === 'grid' && race.t >= intro ? Math.min(5, Math.floor((race.t - intro) / o.lights.step)) : 0; },
    get holding() { return race.state === 'grid'; },
    /** Waiting for the lights: off the pedals, handbrake on (standing on the brake is reverse in the driver layer). */
    hold(input) { return Object.assign({}, input, { throttle: 0, brake: 0, handbrake: 1 }); },
    /** Slot k on the grid (0 at the front): { s, offset } — s is behind the line, so negative. */
    slot(k) { return { s: -(o.grid.first + (k * o.grid.gap) / 2), offset: k % 2 ? -o.grid.side : o.grid.side }; },
    /** Puts entry e at s along the path (negative: before the line), offset off the centre (left +), at speed. */
    place(e, s, offset = 0, speed = 0) {
      const ss = ((s % L) + L) % L;
      if (e.ground && e.ground.hint) e.ground.hint(ss);
      path.at(ss, spot);
      e.car.reset({ x: spot.x + spot.tz * offset, z: spot.z - spot.tx * offset, heading: Math.atan2(spot.tx, spot.tz), speed });
      setTotal(e.tracker, s);
      e.timer.last = null;
      e.progress = { t: race.t, total: s };
    },
    /** Every entry to its slot, in the order given. */
    placeOnGrid() { field.forEach((e, k) => { const g = race.slot(k); race.place(e, g.s, g.offset); }); },
    /** Whether two entries should touch: not while either is coming back from a rescue. */
    collides(a, b) { return a.ghostT <= 0 && b.ghostT <= 0 && a.rescueT <= 0 && b.rescueT <= 0; },
    /** Puts a car back now (a pause menu's "back to the road"). */
    rescue(e = player) { if (e.rescueT <= 0) startRescue(e); },
    /** Order: finished ones by when, then by distance. */
    standings() {
      return field.slice().sort((a, b) => {
        if (a.finishT && b.finishT) return a.finishT - b.finishT;
        if (a.finishT || b.finishT) return a.finishT ? -1 : 1;
        return b.tracker.total - a.tracker.total;
      });
    },
    position(e) { return race.standings().indexOf(e) + 1; },
    /** Seconds b is behind a (negative: ahead), from when the one in front passed where the other is now. */
    gap(a, b) {
      const ahead = a.tracker.total >= b.tracker.total ? a : b, behind = ahead === a ? b : a;
      // when the one in front was where the other is now: between the marks either side of it
      const u = (behind.tracker.total + 50 * o.pass) / o.pass, k = Math.floor(u);
      const t0 = ahead.pass[k], t1 = ahead.pass[k + 1];
      const tA = t0 === undefined ? undefined : t1 === undefined ? t0 : t0 + (t1 - t0) * (u - k);
      const g = tA !== undefined ? race.t - tA : 0;
      return ahead === a ? g : -g;
    },
    step(dt) {
      race.t += dt;
      const t = race.t;
      if (race.state === 'grid' && t >= goAt) { race.state = 'run'; race.events.push({ type: 'go' }); }
      for (const e of field) {
        e.tracker.update();
        const k = Math.floor((e.tracker.total + 50 * o.pass) / o.pass);
        while (e.pass.length <= k) e.pass.push(t);
        if (race.state !== 'grid') timing(e, t);
        watch(e, dt);
      }
      if (race.state === 'run' && player.finishT) finish(t);
    },
  };

  function timing(e, t) {
    const ev = e.timer.update(t, e.tracker.total);
    if (!ev) return;
    race.events.push(Object.assign({ who: e.id }, ev));
    if (ev.type === 'lap' && ev.lap >= o.laps && !e.finishT) {
      e.finishT = e.timer.t0;
      race.events.push({ type: 'finish', who: e.id, place: race.position(e) });
    }
  }
  // The player is over the line: the race is done. The others still running are given a
  // finishing time at their last lap's pace.
  function finish(t) {
    race.state = 'done';
    for (const e of field) {
      if (e.finishT) continue;
      const last = e.timer.laps[e.timer.laps.length - 1];
      const v = last ? L / last.time : Math.max(5, e.tracker.total / Math.max(1, t - goAt));
      e.finishT = t + (o.laps * L - e.tracker.total) / v;
      e.estimated = true;
    }
    race.events.push({ type: 'done', place: race.position(player) });
  }
  function watch(e, dt) {
    const r = o.rescue, c = e.car;
    if (e.ghostT > 0) e.ghostT -= dt;
    if (e.rescueT > 0) { e.rescueT -= dt; if (e.rescueT <= 0) finishRescue(e); return; }
    if (race.state === 'grid' || e.finishT) { e.progress = { t: race.t, total: e.tracker.total }; e.stuckT = e.flipT = e.offT = 0; return; }
    const b = c.body, upY = 1 - 2 * (b.qx * b.qx + b.qz * b.qz);
    e.flipT = upY < 0 ? e.flipT + dt : 0;
    if (!e.ai) e.stuckT = c.tel.groundSpeed < 2 / 3.6 && c.controls.throttle > 0.05 ? e.stuckT + dt : 0;
    else if (race.t - e.progress.t >= r.stuck) {
      e.stuckT = e.tracker.total - e.progress.total < 2 ? r.stuck : 0;
      e.progress = { t: race.t, total: e.tracker.total };
    }
    path.edges(e.tracker.s, edge);
    const off = e.tracker.offset, beyond = off >= 0 ? off - edge.left : -off - edge.right;
    const wheelsOut = o.isOutside ? c.wheels.every((w) => o.isOutside(w.surface)) : true;
    e.offT = beyond > r.offBy && wheelsOut ? e.offT + dt : 0;
    if (e.flipT > r.flip || e.stuckT >= r.stuck || e.offT > r.off) startRescue(e);
  }
  function startRescue(e) {
    e.rescueT = o.rescue.fade;
    e.stuckT = e.flipT = e.offT = 0;
    e.timer.invalidate();
    race.events.push({ type: 'rescue', who: e.id });
  }
  function finishRescue(e) {
    // On the centre line back up the road; further back while another car is within 20 m.
    let total = e.tracker.total - o.rescue.back;
    for (let k = 0; k < 20; k++) {
      if (!field.some((x) => x !== e && Math.abs(x.tracker.total - total) < 20 && x.rescueT <= 0)) break;
      total -= 10;
    }
    const timed = e.timer.last;
    race.place(e, total);
    e.timer.last = timed ? { t: race.t, total } : null;
    e.ghostT = o.rescue.ghost;
    e.rescues++;
    race.events.push({ type: 'rescued', who: e.id });
  }
  return race;
}

// --- the ghost: a lap's poses, played back by time ---
// Format 1: 20 a second, 26 bytes a frame (position 3 × float32, rotation 4 × int16, steer, wheel spin, brake 3 × int16).
// Format 2 (from 纽博格林, laps of 7–10 minutes): 10 a second, 14 bytes a frame — position as whole-mm deltas 3 × int16
// (a frame beyond ±32 m goes in 64 mm steps, for a rescue; deltas are taken from the decoded position so error does
// not build up), rotation 3 × int16 (qw ≥ 0 rebuilt), steer int8 (1/200 rad), flags uint8 (brake). Wheel spin is not
// stored: playback turns the wheels by the distance driven. A 9-minute lap is about 64 KB.
const STRIDE = 26, STRIDE2 = 14, HEAD2 = 16, Q = 32767, STEER = 200, COARSE = 64;

/** Records poses (car.pose()) every step; finish() packs them. options.format: 1 (default) or 2 (compact, see above;
 *  give it hz 10). sample(t, pose, braking) picks its own frames: frame i is exactly i/hz s, between the two steps around it. */
export function createGhostRecorder(hz = 20, { format = 1 } = {}) {
  if (format === 2) return recorderV2(hz);
  let frames = [], prev = null;
  return {
    start() { frames = []; prev = null; },
    /** t: seconds into the lap; pose: car.pose(); braking: brake lights on. */
    sample(t, pose, braking) {
      const w = pose.wheels;
      const cur = [pose.x, pose.y, pose.z, pose.qx, pose.qy, pose.qz, pose.qw, w[0].steer, w[2].spin, braking ? 1 : 0];
      if (prev && cur[3] * prev.f[3] + cur[4] * prev.f[4] + cur[5] * prev.f[5] + cur[6] * prev.f[6] < 0) for (let k = 3; k < 7; k++) cur[k] = -cur[k];
      for (;;) {
        const at = frames.length / hz;
        if (t < at) break;
        if (!prev || t === prev.t) { frames.push(cur.slice()); continue; }
        const a = Math.max(0, (at - prev.t) / (t - prev.t));
        frames.push(cur.map((v, k) => (k === 9 ? v : prev.f[k] + (v - prev.f[k]) * a)));
      }
      prev = { t, f: cur };
    },
    finish() {
      const buf = new ArrayBuffer(4 + frames.length * STRIDE), dv = new DataView(buf);
      dv.setUint16(0, hz, true); dv.setUint16(2, 1, true);
      frames.forEach((f, i) => {
        const o = 4 + i * STRIDE;
        dv.setFloat32(o, f[0], true); dv.setFloat32(o + 4, f[1], true); dv.setFloat32(o + 8, f[2], true);
        for (let k = 0; k < 4; k++) dv.setInt16(o + 12 + k * 2, Math.round(f[3 + k] * Q), true);
        dv.setInt16(o + 20, Math.round(Math.max(-1, Math.min(1, f[7])) * Q), true);
        const spin = ((f[8] % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        dv.setInt16(o + 22, Math.round((spin / Math.PI - 1) * Q), true);
        dv.setInt16(o + 24, f[9], true);
      });
      return buf;
    },
    get length() { return frames.length; },
  };
}

function recorderV2(hz) {
  let frames = [], prev = null;
  return {
    start() { frames = []; prev = null; },
    sample(t, pose, braking) {
      const w = pose.wheels;
      const cur = [pose.x, pose.y, pose.z, pose.qx, pose.qy, pose.qz, pose.qw, w[0].steer, braking ? 1 : 0];
      for (;;) {
        const at = frames.length / hz;
        if (t < at) break;
        if (!prev || t === prev.t) { frames.push(cur.slice()); continue; }
        const a = Math.max(0, (at - prev.t) / (t - prev.t));
        const dot = cur[3] * prev.f[3] + cur[4] * prev.f[4] + cur[5] * prev.f[5] + cur[6] * prev.f[6];
        frames.push(cur.map((v, k) => (k === 8 ? v : k >= 3 && k < 7 && dot < 0 ? prev.f[k] + (-v - prev.f[k]) * a : prev.f[k] + (v - prev.f[k]) * a)));
      }
      prev = { t, f: cur };
    },
    finish() {
      const n = frames.length, buf = new ArrayBuffer(HEAD2 + n * STRIDE2), dv = new DataView(buf);
      dv.setUint16(0, hz, true); dv.setUint16(2, 2, true);
      const mm = (v) => Math.round(v * 1000);
      const p = n ? [mm(frames[0][0]), mm(frames[0][1]), mm(frames[0][2])] : [0, 0, 0];
      for (let k = 0; k < 3; k++) dv.setInt32(4 + k * 4, p[k], true);
      frames.forEach((f, i) => {
        const o = HEAD2 + i * STRIDE2;
        const d = [0, 1, 2].map((k) => mm(f[k]) - p[k]);
        const coarse = d.some((v) => Math.abs(v) > Q);
        for (let k = 0; k < 3; k++) {
          const q = coarse ? Math.max(-Q, Math.min(Q, Math.round(d[k] / COARSE))) : d[k];
          dv.setInt16(o + k * 2, q, true);
          p[k] += coarse ? q * COARSE : q;
        }
        const sg = f[6] < 0 ? -1 : 1, l = Math.hypot(f[3], f[4], f[5], f[6]) || 1;
        for (let k = 0; k < 3; k++) dv.setInt16(o + 6 + k * 2, Math.round((sg * f[3 + k] / l) * Q), true);
        dv.setInt8(o + 12, Math.max(-127, Math.min(127, Math.round(f[7] * STEER))));
        dv.setUint8(o + 13, (f[8] ? 1 : 0) | (coarse ? 2 : 0));
      });
      return buf;
    },
    get length() { return frames.length; },
  };
}

/** Plays a recorded lap back (either format): at(t, out) writes { x, y, z, qx, qy, qz, qw, steer, spin, brake }; false
 *  past the end. Format 2 positions are a Catmull-Rom curve through the frames (10 a second would cut corners);
 *  wheelRadius turns its wheels. endTime is the time of the last pose; duration includes its frame interval. */
export function createGhostPlayer(buf, { wheelRadius = 0.34 } = {}) {
  const STRIDE1 = STRIDE, WHEEL_R = wheelRadius;
  const dv = new DataView(buf), hz = dv.getUint16(0, true), ver = dv.getUint16(2, true);
  if (ver !== 1 && ver !== 2) throw new Error('ghost format ' + ver);
  const stride = ver === 1 ? STRIDE1 : STRIDE2, head = ver === 1 ? 4 : HEAD2;
  const n = Math.floor((buf.byteLength - head) / stride);
  const P = new Float64Array(n * 3), R = new Float32Array(n * 4), steer = new Float32Array(n), brake = new Uint8Array(n), spin = new Float64Array(n);
  const p = ver === 2 ? [0, 1, 2].map((k) => dv.getInt32(4 + k * 4, true)) : null;
  for (let i = 0; i < n; i++) {
    const o = head + i * stride;
    if (ver === 1) {
      for (let k = 0; k < 3; k++) P[i * 3 + k] = dv.getFloat32(o + k * 4, true);
      for (let k = 0; k < 4; k++) R[i * 4 + k] = dv.getInt16(o + 12 + k * 2, true) / Q;
      steer[i] = dv.getInt16(o + 20, true) / Q;
      spin[i] = (dv.getInt16(o + 22, true) / Q + 1) * Math.PI;
      brake[i] = dv.getInt16(o + 24, true) > 0 ? 1 : 0;
    } else {
      const fl = dv.getUint8(o + 13), u = fl & 2 ? COARSE : 1;
      for (let k = 0; k < 3; k++) { p[k] += dv.getInt16(o + k * 2, true) * u; P[i * 3 + k] = p[k] / 1000; }
      let s2 = 0;
      for (let k = 0; k < 3; k++) { const v = dv.getInt16(o + 6 + k * 2, true) / Q; R[i * 4 + k] = v; s2 += v * v; }
      R[i * 4 + 3] = Math.sqrt(Math.max(0, 1 - s2));
      steer[i] = dv.getInt8(o + 12) / STEER;
      brake[i] = fl & 1;
      if (i) { const d = Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 1] - P[i * 3 - 2], P[i * 3 + 2] - P[i * 3 - 1]); spin[i] = spin[i - 1] + (fl & 2 ? 0 : d / WHEEL_R); }
    }
  }
  const endTime = Math.max(0, (n - 1) / hz), q = new Float64Array(4);
  return {
    duration: n / hz,
    endTime,
    at(t, out) {
      if (!n || !(t >= 0 && t <= endTime)) return false;
      // The round trip from the last timestamp to the frame can overshoot (31 / 30 * 30).
      const u = Math.min(n - 1, t * hz);
      const i = Math.floor(u), j = Math.min(n - 1, i + 1), a = u - i;
      const h = Math.max(0, i - 1), m = Math.min(n - 1, j + 1);
      for (let k = 0; k < 3; k++) {
        const p1 = P[i * 3 + k], p2 = P[j * 3 + k];
        if (ver === 1) { out['xyz'[k]] = p1 + (p2 - p1) * a; continue; }
        const p0 = P[h * 3 + k], p3 = P[m * 3 + k], a2 = a * a, a3 = a2 * a;
        out['xyz'[k]] = 0.5 * (2 * p1 + (p2 - p0) * a + (2 * p0 - 5 * p1 + 4 * p2 - p3) * a2 + (3 * p1 - p0 - 3 * p2 + p3) * a3);
      }
      let dot = 0;
      for (let k = 0; k < 4; k++) dot += R[i * 4 + k] * R[j * 4 + k];
      const sg = dot < 0 ? -1 : 1;
      let l = 0;
      for (let k = 0; k < 4; k++) {
        const v = R[i * 4 + k] + (sg * R[j * 4 + k] - R[i * 4 + k]) * a;
        q[k] = v; l += v * v;
      }
      l = Math.sqrt(l) || 1;
      out.qx = q[0] / l; out.qy = q[1] / l; out.qz = q[2] / l; out.qw = q[3] / l;
      out.steer = steer[i] + (steer[j] - steer[i]) * a;
      if (ver === 1) {
        let d = spin[j] - spin[i]; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
        out.spin = spin[i] + d * a;
      } else out.spin = (spin[i] + (spin[j] - spin[i]) * a) % (2 * Math.PI);
      out.brake = brake[i] > 0;
      return true;
    },
  };
}

/** ArrayBuffer ↔ base64, for saves (needs only btoa / atob). */
export function toBase64(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(str) {
  const s = atob(str), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b.buffer;
}
