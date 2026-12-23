import { varyCar } from '../core/vary.js';
import * as K from '../core/cars.js';
import { liftBy, refit } from './parts.js';
const loose = { 1: 1.1, 2: 1.12, 3: 1.08, 4: 1.12 };
const evCurve = [[0, 1], [.34, 1], [.45, .76], [.6, .57], [.8, .43], [1, .34]];
// vmax km/h 只定末级齿比；功率够不够由阻力说话
export const SPECS = {
  D: [K.hatch, 180, { mass: 1090, frontWeight: .57, size: [1.65, 1.7, 3.55], cgHeight: .6, clearance: .21, tire: { mu: 1.0 }, engine: { power: 75, redline: 6300, launch: 2800, cylinders: 3 }, gearbox: { ratios: [3.55, 1.95, 1.28, .95, .76], shiftTime: .22 }, brakes: { maxG: 1.2 }, aero: { dragArea: .66, downArea: 0 }, front: { freq: 1.45, bump: .1, droop: .1, arb: 11000 }, rear: { freq: 1.6, bump: .1, droop: .1, arb: 8000 } }, { 1: .97 }],
  C: [K.hatch, 225, { mass: 1040, frontWeight: .6, size: [1.63, 1.33, 3.71], cgHeight: .53, clearance: .17, tire: { mu: 1.05, slideGrip: .86 }, engine: { power: 132, redline: 7400, launch: 3800 }, front: { freq: 1.6, bump: .14, droop: .13, arb: 11000 }, rear: { freq: 1.8, bump: .14, droop: .13, arb: 13000 }, diff: { lock: 140, preload: 60, ratio: .5 } }, { 1: 1.12, 3: 1.05, 4: 1.08 }],
  box: [K.suv, 152, { rollInfluence: .6, mass: 1780, size: [1.79, 1.98, 4.6], cgHeight: .76, clearance: .31, tire: { mu: .92 }, engine: { power: 108, redline: 4800, launch: 2200, cylinders: 6 }, gearbox: { ratios: [4.1, 2.3, 1.45, 1, .8] }, front: { bump: .16, droop: .16, arb: 14000 }, rear: { bump: .16, droop: .16, arb: 7000 }, aero: { dragArea: 1.12 } }, loose],
  open: [K.coupe, 208, { mass: 990, size: [1.72, 1.23, 3.92], cgHeight: .44, clearance: .13, tire: { mu: 1.18 }, engine: { power: 122, redline: 7500, cylinders: 4 }, gearbox: { ratios: [3.14, 1.89, 1.33, 1, .81] }, aero: { dragArea: .6, downArea: .1 } }, { 1: .92 }],
  pickup: [K.suv, 190, { rollInfluence: .65, mass: 2050, wheelbase: 3.24, frontWeight: .57, size: [1.93, 1.93, 5.41], cgHeight: .74, clearance: .29, engine: { power: 158, redline: 4600, launch: 2000, cylinders: 4 }, gearbox: { ratios: [4.1, 2.35, 1.5, 1.1, .86, .7] }, front: { bump: .15, droop: .15 }, rear: { freq: 1.6, bump: .15, droop: .15, arb: 6000 }, awdFront: .4, aero: { dragArea: 1.1 } }, loose],
  camper: [K.suv, 128, { rollInfluence: .5, mass: 2150, frontWeight: .5, size: [1.7, 1.77, 4.33], cgHeight: .7, clearance: .2, maxSteer: .66, tire: { mu: .9, slideGrip: .85, loadSens: .1 }, drive: 'rwd', engine: { power: 74, redline: 4200, launch: 1900, cylinders: 4, layout: 'flat' }, gearbox: { ratios: [4.5, 2.5, 1.55, 1.05, .8], shiftTime: .32 }, brakes: { maxG: 1.05 }, front: { freq: 1.3, arb: 34000 }, rear: { freq: 1.5, arb: 24000 }, aero: { dragArea: 1.35 } }, { 1: .92 }],
  awd: [K.rally, 230, { mass: 1270, size: [1.77, 1.36, 4.37], clearance: .2, cgHeight: .55, tire: { mu: 1.08 }, engine: { power: 232, cylinders: 4, layout: 'flat', turbo: { boost: .3, spool: .18, full: .45, keep: .35 } } }, { 1: 1.2, 2: 1.08, 3: 1.08, 4: 1.1, 5: 1.22 }],
  B: [K.suv, 172, { rollInfluence: .5, mass: 2650, size: [2.2, 1.95, 4.69], cgHeight: .92, clearance: .49, tire: { mu: .9, relax: .45 }, wheelInertia: 5, engine: { power: 236, redline: 4600, launch: 1900, cylinders: 8 }, gearbox: { ratios: [4.3, 2.5, 1.6, 1.15, .86] }, front: { freq: 1.2, bump: .22, droop: .22, arb: 26000 }, rear: { freq: 1.3, bump: .22, droop: .22, arb: 15000 }, aero: { dragArea: 1.45 } }, { 1: 1.1, 2: 1.3, 3: 1.15, 4: 1.25, 5: 1.35 }],
  coupe: [K.coupe, 230, { mass: 1180, size: [1.63, 1.18, 4.14], clearance: .15, cgHeight: .47, tire: { mu: 1.1 }, engine: { power: 178, redline: 7600, cylinders: 6 } }, { 1: .96 }],
  gt: [K.coupe, 290, { mass: 1430, frontWeight: .47, size: [1.94, 1.28, 4.51], cgHeight: .43, clearance: .12, tire: { mu: 1.32, loadSens: .16 }, engine: { power: 368, redline: 8000, cylinders: 8 }, front: { freq: 2.1, bump: .075, droop: .075, arb: 32000 }, rear: { freq: 2.2, bump: .075, droop: .075, arb: 14000 }, diff: { lock: 140, preload: 80, ratio: .45 }, gearbox: { shiftTime: .1 }, brakes: { maxG: 1.8, bias: .62 }, aero: { dragArea: .66, downArea: .7 } }, { 1: .92 }],
  buggy: [K.rally, 250, { rollInfluence: .5, mass: 2700, frontWeight: .54, size: [2.2, 2.04, 5.91], cgHeight: .86, clearance: .38, tire: { mu: 1.05, loadSens: .1 }, wheelInertia: 4.5, awdFront: .4, engine: { power: 585, cylinders: 8 }, front: { freq: 1.35, bump: .24, droop: .24, arb: 30000 }, rear: { freq: 1.45, bump: .26, droop: .26, arb: 20000 }, aero: { dragArea: 1.5, downArea: .3 } }, { 1: 1.16, 2: 1.3, 3: 1.15, 4: 1.28 }],
  ev: [K.coupe, 270, { mass: 1850, frontWeight: .49, size: [1.85, 1.44, 4.69], cgHeight: .42, clearance: .16, tire: { mu: 1.26, loadSens: .1 }, drive: 'awd', awdFront: .42, engine: { power: 466, redline: 16000, idle: 40, launch: 60, inertia: .035, braking: 95, cylinders: 0, electric: true, curve: evCurve }, gearbox: { ratios: [1], reverse: 1, final: 9, shiftTime: .01, minGap: 9 }, front: { freq: 1.75, arb: 38000 }, rear: { freq: 1.85, arb: 24000 }, brakes: { maxG: 1.7 }, aero: { dragArea: .58, downArea: .3 } }, {}],
  classic: [K.rally, 268, { mass: 1140, size: [1.86, 1.37, 4.24], frontWeight: .5, clearance: .22, cgHeight: .5, tire: { mu: 1.18 }, engine: { power: 366, redline: 8200, cylinders: 5, turbo: { boost: .45, spool: .28, full: .5, keep: .5 } }, awdFront: .42, front: { freq: 1.7 }, rear: { freq: 1.8 }, aero: { dragArea: .85, downArea: 1.1 } }, { 1: 1.28, 2: 1.12, 3: 1.12, 4: 1.12, 5: 1.25 }],
  super: [K.gt, 335, { mass: 1390, frontWeight: .43, size: [1.96, 1.14, 4.52], clearance: .1, cgHeight: .4, tire: { mu: 1.48 }, engine: { power: 590, redline: 9000, cylinders: 10 }, front: { freq: 2.3, bump: .065, droop: .065 }, rear: { freq: 2.4, bump: .065, droop: .065 }, brakes: { maxG: 2.2 }, aero: { dragArea: .78, downArea: 1.6 } }, { 1: .9 }],
};
export function makeSpec(id, hubs, setup = {}) {
  const [base, vmax, change, adapt] = SPECS[id];
  const s = varyCar(base, change), n = setup.power || 0, up = liftBy(setup.lift);
  const [fl, fr, rl] = hubs;
  s.wheelbase = fl[2] - rl[2];
  s.front.track = s.rear.track = fl[0] - fr[0];
  s.front.radius = fl[1]; s.rear.radius = rl[1];
  s.engine.power *= 1 + .12 * n;
  s.clearance += up; s.cgHeight += up * .8;
  for (const ax of [s.front, s.rear]) { ax.bump += up * .6; ax.droop += up * .6; }
  const top = s.gearbox.ratios.at(-1), v = vmax / 3.6 * Math.cbrt(1 + .12 * n);
  s.gearbox.final = (s.engine.redline * .985 * 2 * Math.PI * s.rear.radius) / 60 / top / v;
  s.adapt = adapt;
  s.frontHub = fl[2];
  refit(s, setup);
  return s;
}
