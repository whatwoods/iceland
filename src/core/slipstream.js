// Slipstream: a car close behind another runs in its wake, where the air already moves
// with the car ahead, and less of it has to be pushed aside. Measured: about a third off
// the trailing car's drag as it closes on the other's tail (Chrysler, SAE 710213, saloons),
// 30 % for the trailing and 15 % for the leading of two vans half a length apart (Zabat et
// al. 1995, wind tunnel; Hong et al. 1998 full scale agree), and most of it gone within a
// length or two. So the trailing car gets up to a third, falling to 1/e over 10 m of gap,
// and the leading car, its low-pressure wake filled by the car behind, up to 15 % falling
// over 3 m. The wake is narrow right behind and spreads further back; side by side there
// is none. The same turbulent air carries less onto a wing: a car with downforce loses some
// of it close behind (the "dirty air" that makes following through a fast corner hard).
// The air changes as fast as the car moves through it (a length in a tenth of a second at
// speed): the rise and fall below only smooth the jumps from one car's wake to another's.
//
//   const draft = createSlipstream();
//   every step, after the cars have moved:  draft.step(cars, dt)
//
// It writes car.air.draft and car.air.dirty (what the physics uses) and car.tel.draft
// (a game may show it, or quieten the wind with it: no real car has a lamp for it).
// gain scales it for an arcade game (2: twice the effect).

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

export const SLIPSTREAM = {
  most: 0.33, // drag taken away from the trailing car nose to tail
  length: 10, // m of gap over which it falls to 1/e
  reach: 30, // m behind the car ahead past which there is none
  lead: 0.15, // drag taken away from the leading car, nose to tail
  leadLength: 3, // m of gap over which that falls to 1/e
  body: 4.5, // m between the centres of two cars nose to tail
  width: 0.9, // m: half the wake's width right behind; a car this far to the side gets 1/e
  spread: 0.06, // m wider for every metre further back
  dirty: 0.5, // downforce lost, as a share of the drag taken away
  rise: 0.1, // s to build up
  fall: 0.15, // s to fade
  gain: 1,
};

/** @param {Partial<typeof SLIPSTREAM>} [options] */
export function createSlipstream(options = {}) {
  const o = Object.assign({}, SLIPSTREAM, options);
  let trailing = false; // set by wake(): the last answer was for a car behind the other
  /** How much of a's drag b takes away: a in b's wake, or b close on a's tail. */
  function wake(a, b) {
    const hb = b.tel.heading, fx = Math.sin(hb), fz = Math.cos(hb);
    const dx = a.body.x - b.body.x, dz = a.body.z - b.body.z;
    const behind = -(dx * fx + dz * fz); // + a behind b, - a ahead of b
    const facing = Math.cos(a.tel.heading - hb);
    if (facing <= 0 || b.tel.speed < 1 || Math.abs(behind) < o.body * 0.8 || Math.abs(behind) > o.reach) return 0;
    const gap = Math.abs(behind) - o.body > 0 ? Math.abs(behind) - o.body : 0;
    const across = dx * fz - dz * fx;
    const w = o.width + o.spread * gap;
    const line = Math.exp(-(across * across) / (w * w)) * facing * facing;
    trailing = behind > 0;
    return trailing ? o.most * Math.exp(-gap / o.length) * line : o.lead * Math.exp(-gap / o.leadLength) * line;
  }
  return {
    options: o,
    step(cars, dt) {
      for (let i = 0; i < cars.length; i++) {
        const a = cars[i];
        // the strongest wake it is in, and the strongest push from a car on its tail (a car
        // in the middle of a train has both: the most of all, as in the platoon tests)
        let behind = 0, ahead = 0;
        for (let j = 0; j < cars.length; j++) {
          if (j === i) continue;
          const w = wake(a, cars[j]);
          if (w > 0) { if (trailing) behind = Math.max(behind, w); else ahead = Math.max(ahead, w); }
        }
        const want = clamp((1 - (1 - behind) * (1 - ahead)) * o.gain, 0, 0.9);
        const now = a.air.draft;
        const tau = want > now ? o.rise : o.fall;
        const draft = now + (want - now) * Math.min(1, dt / tau);
        a.air.draft = draft < 1e-4 ? 0 : draft;
        a.air.dirty = clamp(a.air.draft * o.dirty, 0, 0.9);
        a.tel.draft = a.air.draft;
      }
    },
    /** Out of everyone's wake at once (a restart, a rescue). */
    clear(cars) { for (const c of cars) { c.air.draft = c.air.dirty = 0; c.tel.draft = 0; } },
  };
}
