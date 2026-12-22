// Gamepad for a driving game: which pad, what it asks of the car, and moving through menus.
// Standard mapping (Xbox names): left stick steers, RT gas, LT brake, A handbrake; in menus
// the d-pad or left stick moves, A confirms, B goes back, Start, LB / RB page.
//
// A game with its own touch controls still takes the pad from here, so every game reads
// pads the same way and hands the same pad to kit/haptics.js:
//
//   let pad = null;
//   const edges = createPadEdges();
//   each step:  pad = pickGamepad(pad, PAD_SHAPED);
//               const d = readDrivePad(pad, d, PAD_SHAPED); // { steer, axis, throttle, brake, handbrake, lookX, lookY }
//               const hit = edges.step(pad);           // a press is (hit >> i) & 1, button i
//   each frame: hapticOutput.flush(now, pad, gain);
//
// Menus (DOM): createMenuPad({ move(dx, dy), confirm(), back(), start(), page(dir) }).poll(pad, now)
// every frame while a menu is up; idle() when it is not, so a button still held from driving
// (A is the handbrake) does not press the first thing on the menu. nearestInDirection picks the
// element a d-pad press goes to.
//
// Shaping (the last argument of readDrivePad, pickGamepad, isDriving): without it the stick and
// triggers are read as 0.8.1 read them. PAD_SHAPED is the one a new game should pass:
// - the steering stick's round gate made square, so a stick pushed to the rim on a diagonal still
//   steers fully, and full lock from `outer` (worn sticks, and many pads, never read 1);
// - a dead zone and a full point on each trigger (one at rest can read 0.03-0.08);
// - the look stick scaled from its dead zone's edge, so the view does not jump there;
// - curve: steer = travel ** curve past the dead zone (1: linear), for the game's own sensitivity.

export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const STICK_DEAD = 0.08; // of the left stick's travel that is still straight ahead
const LOOK_DEAD = 0.15;

/** @typedef {{ dead: number, outer: number, square: boolean, curve: number, triggerDead: number, triggerFull: number, lookDead: number, lookOuter: number, lookScale: boolean }} PadShape */

/** @type {Readonly<PadShape>} 0.8.1's reading, kept as the default: linear from a 0.08 dead zone, triggers as they come. */
export const PAD_RAW = Object.freeze({ dead: STICK_DEAD, outer: 1, square: false, curve: 1, triggerDead: 0, triggerFull: 1, lookDead: LOOK_DEAD, lookOuter: 1, lookScale: false });
/** @type {Readonly<PadShape>} What a new game passes (see the head of the file). */
export const PAD_SHAPED = Object.freeze({ dead: 0.1, outer: 0.92, square: true, curve: 1, triggerDead: 0.05, triggerFull: 0.95, lookDead: 0.15, lookOuter: 0.95, lookScale: true });

const pressed = (pad, i) => !!(pad && pad.buttons[i] && pad.buttons[i].pressed);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** True while something on the pad is being used: the steering stick past its dead zone, or any
 * button, or a trigger past its rest.
 * @param {Gamepad} pad @param {PadShape} [o] */
export function isDriving(pad, o = PAD_RAW) {
  const rest = Math.max(0.05, o.triggerDead + 0.05);
  return Math.abs(pad.axes[0] || 0) > o.dead || pad.buttons.some((b) => b.pressed || b.value > rest);
}

/** The pad to read this step: the one read last time while it is still in use, else the first
 * one in use, else the first connected. Pass the previous result back in.
 * @param {Gamepad | null} [previous] @param {PadShape} [o]
 * @returns {Gamepad | null} */
export function pickGamepad(previous = null, o = PAD_RAW) {
  /** @type {Gamepad | null} */
  let pad = null;
  try {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    pad = (previous && pads[previous.index]) || null;
    if (pad && pad.connected === false) pad = null;
    if (!(pad && isDriving(pad, o))) {
      for (const candidate of pads) {
        if (!candidate || candidate.connected === false) continue;
        if (isDriving(candidate, o)) { pad = candidate; break; }
        if (!pad) pad = candidate;
      }
    }
  } catch { pad = null; }
  return pad;
}

/** @param {Gamepad} pad @param {PadShape} [o]
 * The left stick's sideways reading, -1..1: with o.square the round gate is made square
 * (the stick pushed to its rim reads 1 sideways on a diagonal), then full at o.outer. */
export function steerTravel(pad, o = PAD_RAW) {
  const x = pad.axes[0] || 0, y = pad.axes[1] || 0;
  let sx = x;
  if (o.square) {
    const big = Math.max(Math.abs(x), Math.abs(y));
    if (big > 1e-6) sx = (x / big) * Math.min(1, Math.hypot(x, y));
  }
  return Math.sign(sx) * Math.min(1, Math.abs(sx) / o.outer);
}

/** A trigger's pull, 0..1, past its dead zone and full at triggerFull. */
function trigger(pad, i, o) {
  const v = pad.buttons[i] ? pad.buttons[i].value : 0;
  if (o.triggerDead <= 0 && o.triggerFull >= 1) return v;
  return clamp01((v - o.triggerDead) / (o.triggerFull - o.triggerDead));
}

/** Driving input from a pad (all 0 with none). steer has the dead zone taken out (and o.curve put
 * on); axis is the stick's travel for driver options.gamepadSteering (undefined inside the dead zone).
 * @param {Gamepad | null} pad
 * @param {any} [out]
 * @param {PadShape} [o] */
export function readDrivePad(pad, out = {}, o = PAD_RAW) {
  out.steer = 0; out.axis = undefined; out.throttle = 0; out.brake = 0; out.handbrake = 0; out.lookX = 0; out.lookY = 0;
  if (!pad) return out;
  const x = steerTravel(pad, o), ax = Math.abs(x);
  if (ax > o.dead) {
    const t = Math.min(1, (ax - o.dead) / (1 - o.dead));
    out.steer = Math.sign(x) * (o.curve === 1 ? t : t ** o.curve);
    out.axis = x;
  }
  out.throttle = trigger(pad, PAD.RT, o);
  out.brake = trigger(pad, PAD.LT, o);
  out.handbrake = pressed(pad, PAD.A) ? 1 : 0;
  const lx = pad.axes[2] || 0, ly = pad.axes[3] || 0, m = Math.hypot(lx, ly);
  if (m > o.lookDead) {
    const k = o.lookScale ? clamp01((m - o.lookDead) / (o.lookOuter - o.lookDead)) / m : 1;
    out.lookX = lx * k; out.lookY = ly * k;
  }
  return out;
}

/** Button presses since the last step, as a bit mask (bit i = button i went down). On a change
 * of pad, what is held on the new one counts as pressed: pressing it is what made it the pad. */
export function createPadEdges() {
  let was = 0, index = -1;
  return {
    /** @param {Gamepad | null} pad */
    step(pad) {
      if (!pad) { was = 0; index = -1; return 0; }
      let now = 0;
      for (let i = 0; i < pad.buttons.length && i < 31; i++) if (pad.buttons[i] && pad.buttons[i].pressed) now |= 1 << i;
      const hit = pad.index === index ? now & ~was : now;
      was = now; index = pad.index;
      return hit;
    },
    reset() { was = 0; index = -1; },
  };
}

/** Menu navigation from a pad. The d-pad or the left stick moves (held: again after `delay` ms,
 * then every `repeat` ms); A confirm, B back, Start start, LB / RB page(-1 / +1). Buttons held
 * when the menu comes up count only once let go. */
export function createMenuPad(actions, options = {}) {
  const delay = options.delay ?? 400, repeat = options.repeat ?? 130, dead = options.stick ?? 0.5;
  let armed = 0; // buttons released since the menu came up (bit mask)
  let was = 0, active = false, index = -1;
  let dir = '', nextAt = 0;
  function idle() { active = false; dir = ''; }
  /** @param {Gamepad | null} pad @param {number} [now] */
  function poll(pad, now = performance.now()) {
    if (!pad) { idle(); index = -1; return; }
    let held = 0;
    for (let i = 0; i < pad.buttons.length && i < 31; i++) if (pad.buttons[i] && pad.buttons[i].pressed) held |= 1 << i;
    if (!active || pad.index !== index) { active = true; index = pad.index; armed = ~held; was = held; dir = ''; }
    armed |= ~held;
    const down = held & ~was & armed;
    was = held;
    const bit = (i) => (down >> i) & 1;
    if (bit(PAD.A)) actions.confirm?.();
    if (bit(PAD.B)) actions.back?.();
    if (bit(PAD.START)) actions.start?.();
    if (bit(PAD.LB)) actions.page?.(-1);
    if (bit(PAD.RB)) actions.page?.(1);
    // Direction: d-pad first, else the stick past `dead`
    const on = (i) => (held >> i) & 1 & (armed >> i);
    let dx = on(PAD.RIGHT) - on(PAD.LEFT), dy = on(PAD.DOWN) - on(PAD.UP);
    if (!dx && !dy) {
      const sx = pad.axes[0] || 0, sy = pad.axes[1] || 0;
      if (Math.max(Math.abs(sx), Math.abs(sy)) > dead) { if (Math.abs(sx) > Math.abs(sy)) dx = Math.sign(sx); else dy = Math.sign(sy); }
    }
    const d = dx || dy ? dx + ',' + dy : '';
    if (d !== dir) { dir = d; if (d) { nextAt = now + delay; actions.move?.(dx, dy); } }
    else if (d && now >= nextAt) { nextAt = now + repeat; actions.move?.(dx, dy); }
  }
  return { poll, idle };
}

/** The element a move of (dx, dy) goes to from `current`: the nearest one that way, scored by
 * distance along the direction plus twice the offset across it. null when there is none. */
export function nearestInDirection(list, current, dx, dy) {
  const a = current.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, score = Infinity;
  for (const b of list) {
    if (b === current) continue;
    const r = b.getBoundingClientRect(), x = r.left + r.width / 2 - ax, y = r.top + r.height / 2 - ay;
    const along = x * dx + y * dy, across = Math.abs(x * dy) + Math.abs(y * dx);
    if (along < 4) continue;
    const s = along + across * 2;
    if (s < score) { score = s; best = b; }
  }
  return best;
}
