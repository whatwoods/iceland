// Catch-up: an AI car well behind the player drives a little harder, one well ahead a
// little easier, so a race stays a race. It only moves each rival's pace (how fast it
// takes the road's planned speeds), and never past the pace at which its corners would
// ask more than the tyres have (rival.safePace): it can not make a car faster than the
// car is, and it does not cheat on the straights beyond what the car pulls.
//
//   const catchUp = createCatchUp();
//   every step:  catchUp.step(dt, rivals, playerTracker)
//   catchUp.reset(rivals)   back to each rival's own pace (a new race, or catch-up off)

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

export const CATCH_UP = {
  range: 150, // m behind or ahead at which the most is applied
  up: 0.05, // most pace added, as a share of its own, behind
  down: 0.06, // most taken off, ahead
  rate: 0.02, // pace per second it moves by
  near: 15, // m either side where nothing changes
};

/** @param {Partial<typeof CATCH_UP>} [options] */
export function createCatchUp(options = {}) {
  const o = Object.assign({}, CATCH_UP, options);
  const own = new Map(); // rival -> its pace before catch-up
  return {
    options: o,
    step(dt, rivals, player) {
      for (const r of rivals) {
        if (!own.has(r)) own.set(r, r.pace);
        const base = own.get(r);
        const gap = r.tracker.total - player.total; // + ahead of the player
        const u = clamp((Math.abs(gap) - o.near) / (o.range - o.near), 0, 1);
        const want = gap < 0 ? Math.min(base * (1 + o.up * u), Math.max(base, r.safePace)) : base * (1 - o.down * u);
        r.pace += clamp(want - r.pace, -o.rate * dt, o.rate * dt);
      }
    },
    /** Each rival back on its own pace. */
    reset(rivals) {
      for (const r of rivals || own.keys()) if (own.has(r)) r.pace = own.get(r);
      own.clear();
    },
  };
}
