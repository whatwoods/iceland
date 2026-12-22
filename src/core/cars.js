import { varyCar } from './vary.js';

// Cars, in physical units. Springs and dampers are given as ride frequency and
// damping ratio, so a car of any weight comes out sensibly sprung.
import { withAltezzaCalibration } from './altezza-measured.js';

export const coupe = {
  name: '后驱轿跑',
  mass: 1300, // kg
  wheelbase: 2.6, // m
  frontWeight: 0.52, // share of the weight on the front axle
  cgHeight: 0.48, // m above the ground, standing
  size: [1.8, 1.3, 4.4], // width, height, length: inertia and where the body touches down
  clearance: 0.14,
  maxSteer: 0.61, // rad at the front wheels
  ackermann: 1, // 1: the inner wheel turns further, as the geometry of a turn asks; 0: both the same
  rollInfluence: 1, // 1 is physical; lower and cornering leans and loads the outer tyres less
  pitchInfluence: 1,
  front: { track: 1.54, radius: 0.32, freq: 1.7, damping: [0.45, 0.75], bump: 0.09, droop: 0.09, arb: 20000 },
  rear: { track: 1.56, radius: 0.32, freq: 1.9, damping: [0.45, 0.75], bump: 0.09, droop: 0.09, arb: 6000 },
  // freq: ride frequency, Hz. damping: ratio of critical, [bump, rebound]. arb: N per metre of left-right difference.
  // grip (optional): this axle's tyres against the car's, 1 when absent.
  tire: {
    mu: 1.12, // peak grip at the nominal load
    peakAngle: 0.14, // rad of slip angle at the peak (8 degrees)
    peakRatio: 0.1, // slip ratio at the peak
    rise: 2.2, // how sharply grip builds
    slideGrip: 0.82, // of the peak, sliding
    falloff: 2.5, // in peak-slips
    loadSens: 0.15, // grip lost per doubling of load
    relax: 0.25, // m of travel for slip to build
  },
  wheelInertia: 1.2, // kg m^2
  drive: 'rwd', // 'fwd' | 'rwd' | 'awd'
  awdFront: 0.4, // share of the torque to the front, when 'awd'
  diff: { lock: 60, preload: 40, ratio: 0.3 }, // N m s/rad across the axle, capped at preload + ratio * drive torque
  engine: { power: 200, redline: 7200, idle: 900, launch: 3800, inertia: 0.15, braking: 60, cylinders: 6 }, // kW, rpm, kg m^2, N m off the throttle at the redline; cylinders: for the sound
  gearbox: { ratios: [3.63, 2.19, 1.54, 1.21, 1.0, 0.82], final: 3.73, reverse: 3.4, shiftTime: 0.16, minGap: 0.35, efficiency: 0.9, up: [0.55, 0.97], down: [0.3, 0.68] },
  // up / down: shift points as a share of the redline, [off the throttle, flat out]
  brakes: { maxG: 1.5, bias: 0.68, handbrakeG: 1 }, // what the brakes could hold, in g; share to the front
  aero: { dragArea: 0.62, downArea: 0.25, balance: 0.45 }, // Cd*A and Cl*A in m^2; share of the downforce on the front
};

// The others are the coupe with what differs written out.
const vary = varyCar;

// Front drive: nose-heavy, pushes wide on the throttle, turns in when it is lifted.
export const hatch = vary(coupe, {
  name: '前驱钢炮',
  mass: 1180,
  wheelbase: 2.55,
  frontWeight: 0.62,
  cgHeight: 0.5,
  size: [1.76, 1.42, 4.05],
  front: { track: 1.5, radius: 0.31, freq: 1.75, arb: 16000 },
  rear: { track: 1.5, radius: 0.31, freq: 2.0, arb: 14000 },
  drive: 'fwd',
  diff: { lock: 80, preload: 30, ratio: 0.35 },
  engine: { power: 150, redline: 6800, launch: 3400, cylinders: 4 },
  gearbox: { ratios: [3.4, 2.05, 1.45, 1.1, 0.88, 0.72], final: 4.1 },
  brakes: { bias: 0.72 },
  aero: { dragArea: 0.68, downArea: 0.1, balance: 0.5 },
});

// 1999 Altezza C461, from the in-game car card and logged steady road segments.
// Retain the coupe's nominal final drive: telemetry identifies only its product
// with each gear. Sixth gear remains provisional.
export const altezza = vary(coupe, {
  name: 'Altezza C461',
  mass: 1360, frontWeight: 0.50,
  front: { radius: 0.3126994 },
  engine: { power: 155, cylinders: 4, idle: 800, redline: 9500,
    // Full-pedal road medians between 4445 and 8266 rpm. Outside that range
    // retain the old low-rpm shape and extrapolate the final measured slope.
    curve: [[0,113.23],[1425,148.23],[3325,189.40],[4445,204.03],[5073,210.13],
      [5576,213.12],[6003,215.18],[6512,215.45],[7078,207.35],[7478,197.18],
      [7996,183.15],[8266,174.54],[9500,135.19]].map(([rpm,nm])=>[rpm/9500,nm/216]) },
  gearbox: { reverse: 15.05520 / coupe.gearbox.final,
    ratios: [15.88340 / coupe.gearbox.final, 8.91750 / coupe.gearbox.final,
    6.08440 / coupe.gearbox.final, 5.01430 / coupe.gearbox.final,
    4.10000 / coupe.gearbox.final, coupe.gearbox.ratios[5]], up: [0.55, 8022 / 9500] },
});

// The same Altezza with everything fitted to its FH6 recordings switched on (src/altezza-measured.js).
// Only this car carries per-car corrections; cars.altezza and every other car stay generic.
export const altezzaMeasured = withAltezzaCalibration(vary(altezza, { name: 'Altezza 实测' }));

// Four-wheel drive on long, soft suspension, geared short: for loose surfaces and jumps.
export const rally = vary(coupe, {
  name: '四驱拉力',
  mass: 1280,
  wheelbase: 2.55,
  frontWeight: 0.55,
  cgHeight: 0.52,
  size: [1.8, 1.42, 4.2],
  clearance: 0.19,
  front: { track: 1.56, radius: 0.33, freq: 1.55, damping: [0.5, 0.8], bump: 0.14, droop: 0.13, arb: 9000 },
  rear: { track: 1.56, radius: 0.33, freq: 1.65, damping: [0.5, 0.8], bump: 0.14, droop: 0.13, arb: 6000 },
  tire: { mu: 1.05, peakAngle: 0.16, slideGrip: 0.88 },
  drive: 'awd',
  awdFront: 0.45,
  diff: { lock: 150, preload: 60, ratio: 0.45 },
  engine: { power: 230, redline: 7000, launch: 4500, cylinders: 4 },
  gearbox: { ratios: [3.3, 2.2, 1.6, 1.25, 1.0, 0.84], final: 5.0 },
  brakes: { bias: 0.62 },
  aero: { dragArea: 0.75, downArea: 0.35, balance: 0.45 },
});

// A racing car: slicks, wings, stiff and low. Grip grows with speed.
export const gt = vary(coupe, {
  name: 'GT 赛车',
  mass: 1250,
  wheelbase: 2.7,
  frontWeight: 0.46,
  cgHeight: 0.38,
  size: [1.98, 1.18, 4.6],
  clearance: 0.08,
  maxSteer: 0.5,
  front: { track: 1.68, radius: 0.33, freq: 2.7, damping: [0.6, 0.9], bump: 0.05, droop: 0.05, arb: 45000 },
  rear: { track: 1.66, radius: 0.345, freq: 3.0, damping: [0.6, 0.9], bump: 0.05, droop: 0.05, arb: 25000 },
  tire: { mu: 1.6, peakAngle: 0.11, peakRatio: 0.09, rise: 2.4, slideGrip: 0.8, falloff: 2.2, loadSens: 0.18, relax: 0.2 },
  diff: { lock: 200, preload: 80, ratio: 0.5 },
  engine: { power: 400, redline: 8200, idle: 1200, launch: 4800, inertia: 0.12, braking: 80, cylinders: 8 },
  gearbox: { ratios: [3.1, 2.2, 1.7, 1.38, 1.15, 0.98], final: 3.6, shiftTime: 0.08 },
  brakes: { maxG: 2.6, bias: 0.6 },
  aero: { dragArea: 0.85, downArea: 2.6, balance: 0.42 },
});

// Tall and heavy on soft springs: rolls, takes its time, goes anywhere.
export const suv = vary(coupe, {
  name: '越野车',
  mass: 2100,
  wheelbase: 2.85,
  frontWeight: 0.53,
  cgHeight: 0.72,
  size: [1.95, 1.85, 4.8],
  clearance: 0.24,
  maxSteer: 0.6,
  front: { track: 1.64, radius: 0.39, freq: 1.35, damping: [0.4, 0.7], bump: 0.13, droop: 0.13, arb: 22000 },
  rear: { track: 1.64, radius: 0.39, freq: 1.45, damping: [0.4, 0.7], bump: 0.13, droop: 0.13, arb: 12000 },
  tire: { mu: 0.95, peakAngle: 0.17, slideGrip: 0.85, relax: 0.35 },
  wheelInertia: 2.2,
  drive: 'awd',
  awdFront: 0.45,
  diff: { lock: 80, preload: 50, ratio: 0.3 },
  engine: { power: 210, redline: 5800, idle: 750, launch: 2800, inertia: 0.25, braking: 90 },
  gearbox: { ratios: [4.0, 2.4, 1.6, 1.2, 0.95, 0.76], final: 3.9, shiftTime: 0.25 },
  brakes: { maxG: 1.3, bias: 0.65, handbrakeG: 0.9 },
  aero: { dragArea: 1.05, downArea: 0, balance: 0.5 },
});

// Off-road cars. `driveline` gives them a transfer case (2H / 4H / 4L, no centre
// differential) and an open differential on each axle that can be locked; with it
// the engine also takes `friction` (N m of drag at any revs: what holds the car back
// down a hill in low first), `creep` (N m the idle governor can find, so the car walks
// along in gear with no pedal) and the gearbox a `low` range.

// The underside of a body on a ladder frame: the lower edges of the bumpers, the two differential
// housings, the sills, and the belly: rows across it (the two rails and the middle) close enough
// together (0.3 m) that a crest cannot come up between two of them. Heights are above the ground, standing.
function underside({ wheelbase, overhang, bumper, belly, axle, half }) {
  const f = wheelbase / 2 + overhang[0], r = -(wheelbase / 2 + overhang[1]);
  const points = [
    [half * 0.8, bumper[0], f], [-half * 0.8, bumper[0], f],
    [half * 0.8, bumper[1], r], [-half * 0.8, bumper[1], r],
    [0.15, axle, wheelbase / 2], [0.15, axle, -wheelbase / 2],
  ];
  const span = wheelbase - 0.5, n = Math.round(span / 0.3);
  for (let i = 0; i <= n; i++) for (const x of [0, half * 0.5, -half * 0.5]) points.push([x, belly, (i / n - 0.5) * span]);
  for (const z of [-0.3, 0, 0.3]) points.push([half, belly + 0.06, z * span], [-half, belly + 0.06, z * span]);
  return points;
}

// Short, light, steep angles: goes through anything, tips back on a climb, weak engine braking.
export const ibex = vary(coupe, {
  name: '岩羊',
  mass: 1450,
  wheelbase: 2.35,
  frontWeight: 0.52,
  cgHeight: 0.68,
  size: [1.66, 1.85, 3.75],
  clearance: 0.3,
  hull: underside({ wheelbase: 2.35, overhang: [0.62, 0.78], bumper: [0.5, 0.48], belly: 0.3, axle: 0.22, half: 0.78 }),
  maxSteer: 0.61,
  wheelContact: 'arc', // the wheels are discs: they meet a ledge with their front and climb it
  // solid: a beam axle, its springs set in from the wheels (springBase, m between them; stopBase for the bump stops)
  front: { track: 1.42, radius: 0.38, freq: 1.3, damping: [0.35, 0.6], bump: 0.11, droop: 0.14, arb: 0, solid: true, springBase: 1.02, stopBase: 1.11 },
  rear: { track: 1.42, radius: 0.38, freq: 1.3, damping: [0.35, 0.6], bump: 0.11, droop: 0.14, arb: 0, solid: true, springBase: 1.02, stopBase: 1.11 },
  tire: {
    mu: 0.95, peakAngle: 0.19, peakRatio: 0.14, rise: 2, slideGrip: 0.88, falloff: 3, loadSens: 0.1, relax: 0.4,
    // let down from 2.2 bar: lower, heavier rolling on hard ground, softer across (tables by bar)
    pressure: { bar: 2.2, radius: [[0.8, -0.025], [1.4, -0.01], [2.2, 0]], roll: [[0.8, 1.6], [1.4, 1.25], [2.2, 1]], lateral: [[0.8, 1.3], [2.2, 1]] },
  },
  wheelInertia: 2.4,
  drive: 'awd',
  awdFront: 0.5,
  diff: { lock: 0, preload: 0, ratio: 0 },
  driveline: { mode: '4h', front: false, rear: false },
  engine: { power: 82, redline: 5200, idle: 750, launch: 2200, inertia: 0.2, braking: 52, friction: 24, creep: 50, cylinders: 4, curve: [[0, 0.6], [0.2, 0.82], [0.4, 0.97], [0.55, 1], [0.75, 0.95], [0.9, 0.84], [1, 0.72]] },
  gearbox: { ratios: [3.9, 2.2, 1.4, 1.0, 0.8], final: 4.3, low: 2.6, reverse: 3.7, shiftTime: 0.3, minGap: 0.5, efficiency: 0.88, up: [0.5, 0.92], down: [0.25, 0.6] },
  brakes: { maxG: 1.1, bias: 0.6, handbrakeG: 0.6 },
  aero: { dragArea: 1.1, downArea: 0, balance: 0.5 },
});

// Long, heavy, steady: pulls hard, wades deep, holds itself back downhill; sits on its belly sooner.
export const yak = vary(ibex, {
  name: '牦牛',
  mass: 2050,
  wheelbase: 3.05,
  frontWeight: 0.55,
  cgHeight: 0.76,
  size: [1.78, 1.92, 5.05],
  clearance: 0.29,
  hull: underside({ wheelbase: 3.05, overhang: [0.8, 1.2], bumper: [0.5, 0.52], belly: 0.29, axle: 0.23, half: 0.84 }),
  front: { track: 1.52, radius: 0.4, freq: 1.25, bump: 0.12, droop: 0.16, arb: 4000, springBase: 1.09, stopBase: 1.19 },
  rear: { track: 1.52, radius: 0.4, freq: 1.25, bump: 0.12, droop: 0.16, springBase: 1.09, stopBase: 1.19 },
  wheelInertia: 2.9,
  engine: { power: 96, redline: 4000, idle: 650, launch: 1700, inertia: 0.35, braking: 93, friction: 50, creep: 124, cylinders: 6, curve: [[0, 0.7], [0.25, 0.95], [0.45, 1], [0.6, 0.98], [0.8, 0.88], [1, 0.74]] },
  gearbox: { ratios: [3.9, 2.3, 1.45, 1.0, 0.8], final: 3.9, low: 3.0 },
});
