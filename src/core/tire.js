// Tyre force curve and the surfaces it runs on.
//
// Slip is normalised so the peak sits at 1: below it the force rises as
// 1 - (1 - s)^rise, past it the force falls toward slideGrip. Four numbers a
// designer can read off a plot (peak slip, peak grip, what is left when sliding,
// how fast it gets there) instead of the Magic Formula's coefficients.

/**
 * @typedef {object} Surface
 * @property {string} name
 * @property {number} grip     multiplies the tyre's mu
 * @property {number} peak     multiplies the slip at which grip peaks (loose surfaces peak later)
 * @property {number} [slide]  grip left when sliding, as a share of the peak; the tyre's own value when absent.
 *                             Over 1 on a surface that piles up ahead of a sliding tyre.
 * @property {number} [rise]   how sharply grip builds here, the tyre's own when absent (packed snow: steep at first, then a long flat top)
 * @property {number} [falloff] peak-slips past the peak to lose half of what sliding loses, the tyre's own when absent
 * @property {number} [push]   N per (m/s)^2 on each wheel to throw loose snow aside, against its motion
 * @property {number} roll     rolling resistance coefficient
 * @property {number} [relax]  multiplies the tyre's relaxation length (loose surfaces answer later)
 * @property {number} [rough]  height of the small bumps the wheels feel, m
 * @property {number} [wave]   and their length, m
 * @property {number} [softDepth] m of give under it (sand, mud): a tyre pressing harder than `bearing` sinks into it
 * @property {number} [bearing]   kPa it carries without giving way
 * @property {number} [sinkRoll]  rolling resistance added per wheel diameter sunk (1.6 when absent)
 * @property {number} [airDown]   grip gained per bar a tyre is let down below its usual pressure
 */

// Loose surfaces peak late and keep their grip when sliding (a locked wheel digs
// in), which is why anti-lock lengthens a stop on gravel and why a slide there is
// easy to hold. Ice peaks early and gives little warning.
/** @type {Surface[]} */
export const SURFACES = [
  { name: 'tarmac', grip: 1, peak: 1, roll: 0.013 },
  { name: 'wet', grip: 0.72, peak: 0.9, slide: 0.72, roll: 0.015 },
  { name: 'gravel', grip: 0.62, peak: 1.9, slide: 1.08, roll: 0.035, relax: 1.6, rough: 0.012, wave: 2.3, airDown: 0.07 },
  { name: 'dirt', grip: 0.7, peak: 1.6, slide: 0.98, roll: 0.03, relax: 1.4, rough: 0.015, wave: 3.4, airDown: 0.057 },
  { name: 'grass', grip: 0.45, peak: 1.5, slide: 0.9, roll: 0.07, relax: 1.4, rough: 0.02, wave: 3.1, airDown: 0.057 },
  { name: 'sand', grip: 0.5, peak: 2.4, slide: 1.12, roll: 0.16, relax: 2, rough: 0.015, wave: 4.2 },
  { name: 'snow', grip: 0.35, peak: 1.8, slide: 1.03, roll: 0.05, relax: 1.5, rough: 0.008, wave: 2.9 },
  { name: 'ice', grip: 0.14, peak: 0.8, slide: 0.75, roll: 0.012 },
  // Off road. A let-down tyre wraps rock and cobbles best; soft ground takes a tyre in.
  { name: 'rock', grip: 1, peak: 1.2, slide: 0.9, roll: 0.02, relax: 1.1, rough: 0.01, wave: 1.7, airDown: 0.115 },
  { name: 'wetRock', grip: 0.72, peak: 1, slide: 0.75, roll: 0.02, relax: 1.1, rough: 0.01, wave: 1.7, airDown: 0.115 },
  { name: 'cobble', grip: 0.55, peak: 1.4, slide: 0.85, roll: 0.05, relax: 1.3, rough: 0.03, wave: 0.9, airDown: 0.115 },
  { name: 'mud', grip: 0.4, peak: 2.2, slide: 1, roll: 0.04, relax: 1.8, rough: 0.01, wave: 2.6, softDepth: 0.35, bearing: 60, airDown: 0.07 },
  { name: 'softSand', grip: 0.5, peak: 2.4, slide: 1.12, roll: 0.035, relax: 2, rough: 0.015, wave: 4.2, softDepth: 0.45, bearing: 110, airDown: 0.14 },
  // Circuits. A kerb grips like the road but shakes the car; a high one (saw-tooth, sausage) throws
  // it about and grips less. A gravel trap is loose stones deep enough to stop a car that runs off
  // (about 1.5 g at speed, more than its grip alone would). Wet paint on a kerb is slippery, wet grass more so.
  { name: 'kerb', grip: 1, peak: 1, roll: 0.015, rough: 0.01, wave: 0.6 },
  { name: 'kerbHigh', grip: 0.85, peak: 1.1, slide: 0.9, roll: 0.03, relax: 1.2, rough: 0.025, wave: 0.6 },
  { name: 'trap', grip: 0.62, peak: 1.9, slide: 1.08, roll: 0.25, relax: 1.6, rough: 0.015, wave: 1.2, airDown: 0.07 },
  { name: 'wetKerb', grip: 0.6, peak: 0.9, slide: 0.7, roll: 0.017, rough: 0.01, wave: 0.6 },
  { name: 'wetGrass', grip: 0.36, peak: 1.5, slide: 0.85, roll: 0.08, relax: 1.4, rough: 0.02, wave: 3.1, airDown: 0.057 },
];

/** Index of each built-in surface by name, for a game's ground function. */
export const SURFACE = { tarmac: 0, wet: 1, gravel: 2, dirt: 3, grass: 4, sand: 5, snow: 6, ice: 7, rock: 8, wetRock: 9, cobble: 10, mud: 11, softSand: 12, kerb: 13, kerbHigh: 14, trap: 15, wetKerb: 16, wetGrass: 17 };

/** The small bumps of a rough surface at (x, z), -1..1: the same every time. */
export function bumps(x, z, wave) {
  const k = 6.2832 / wave;
  return Math.sin(x * k + 1.3 * Math.sin(z * k * 0.71)) * Math.sin(z * k * 1.13 + 1.7 * Math.sin(x * k * 0.53));
}

/**
 * Force as a fraction of the peak, for combined slip s (peak at 1).
 * @param {number} s
 * @param {number} rise      initial slope; 3 is the brush model, 2 is close to a road tyre
 * @param {number} slideGrip fraction of the peak left far past it
 * @param {number} falloff   how many peak-slips it takes to lose half of the difference
 */
export function tireCurve(s, rise, slideGrip, falloff) {
  if (s <= 1) return 1 - Math.pow(1 - s, rise);
  const d = (s - 1) / falloff;
  return slideGrip + (1 - slideGrip) / (1 + d * d);
}
