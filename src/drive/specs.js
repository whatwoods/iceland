import { varyCar } from '../core/vary.js';
import * as K from '../core/cars.js';
import garage from '../generated/garage.js';
import { cars } from '../drivetrain.js';
import { liftBy, refit } from './parts.js';
const loose = { 1: 1.1, 2: 1.12, 3: 1.08, 4: 1.12 };
const evCurve = [[0, 1], [.34, 1], [.45, .76], [.6, .57], [.8, .43], [1, .34]];
// 新车的车长、高度和后轮距都随车模走。车宽扣除后视镜，离地间隙取车库值。
function model(id, base, vmax, width, params, adapt) {
  const { height, length, hubs } = garage[id];
  const rear = { ...params.rear, track: hubs[2][0] - hubs[3][0] };
  return [base, vmax, { size: [width, height, length], clearance: cars[id].clearance, drive: base.drive, ...params, rear }, adapt];
}
// 台架输入是满负荷的转速与扭矩节点（r/min、N·m）。内核按峰值功率缩放，
// 涡轮泄压、离合、传动损失仍走统一的动力总成模型。改装车用改后估值。
function motor(engine, samples) {
  const peak = Math.max(...samples.map(([, torque]) => torque));
  return { ...engine, curve: samples.map(([rpm, torque]) => [rpm / engine.redline, torque / peak]) };
}
// vmax km/h 只定末级齿比；功率够不够由阻力说话
export const SPECS = {
  // 吉姆尼 1.5，按铺装路面的 2H 标定。后驱起步能利用加速时的轴荷转移，低转起步并收窄每段动力增益，保持新手赛节奏。
  D: [K.hatch, 180, {
    name: '吉姆尼 2H', drive: 'rwd', mass: 1090, frontWeight: .57, size: [1.65, 1.7, 3.55], cgHeight: .6, clearance: .21,
    tire: { mu: 1 }, engine: { power: 75, redline: 6300, launch: 1400, cylinders: 4 },
    gearbox: { ratios: [3.55, 1.95, 1.28, .95, .76], shiftTime: .22 }, brakes: { maxG: 1.2 }, aero: { dragArea: .66, downArea: 0 },
    front: { freq: 1.45, bump: .1, droop: .1, arb: 11000 }, rear: { freq: 1.6, bump: .1, droop: .1, arb: 8000 },
  }, { 1: .97 }, .09],
  C: [K.hatch, 225, { mass: 1040, frontWeight: .6, size: [1.63, 1.33, 3.71], cgHeight: .53, clearance: .17, tire: { mu: 1.05, slideGrip: .86 }, engine: { power: 132, redline: 7400, launch: 3800 }, front: { freq: 1.6, bump: .14, droop: .13, arb: 11000 }, rear: { freq: 1.8, bump: .14, droop: .13, arb: 13000 }, diff: { lock: 140, preload: 60, ratio: .5 } }, { 1: 1.12, 3: 1.05, 4: 1.08 }],
  box: [K.suv, 152, { rollInfluence: .6, mass: 1780, size: [1.79, 1.98, 4.6], cgHeight: .76, clearance: .31, tire: { mu: .92 }, engine: { power: 108, redline: 4800, launch: 2200, cylinders: 6 }, gearbox: { ratios: [4.1, 2.3, 1.45, 1, .8] }, front: { bump: .16, droop: .16, arb: 14000 }, rear: { bump: .16, droop: .16, arb: 7000 }, aero: { dragArea: 1.12 } }, loose],
  open: [K.coupe, 208, { mass: 990, size: [1.72, 1.23, 3.92], cgHeight: .44, clearance: .13, tire: { mu: 1.18 }, engine: { power: 122, redline: 7500, cylinders: 4 }, gearbox: { ratios: [3.14, 1.89, 1.33, 1, .81] }, aero: { dragArea: .6, downArea: .1 } }, { 1: .92 }],
  pickup: [K.suv, 190, { rollInfluence: .65, mass: 2050, wheelbase: 3.24, frontWeight: .57, size: [1.93, 1.93, 5.41], cgHeight: .74, clearance: .29, engine: { power: 158, redline: 4600, launch: 2000, cylinders: 4 }, gearbox: { ratios: [4.1, 2.35, 1.5, 1.1, .86, .7] }, front: { bump: .15, droop: .15 }, rear: { freq: 1.6, bump: .15, droop: .15, arb: 6000 }, awdFront: .4, aero: { dragArea: 1.1 } }, loose],
  camper: [K.suv, 128, { rollInfluence: .5, mass: 2150, frontWeight: .5, size: [1.7, 1.77, 4.33], cgHeight: .7, clearance: .2, maxSteer: .66, tire: { mu: .9, slideGrip: .85, loadSens: .1 }, drive: 'rwd', engine: { power: 74, redline: 4200, launch: 1900, cylinders: 4, layout: 'inline' }, gearbox: { ratios: [4.5, 2.5, 1.55, 1.05, .8], shiftTime: .32 }, brakes: { maxG: 1.05 }, front: { freq: 1.3, arb: 34000 }, rear: { freq: 1.5, arb: 24000 }, aero: { dragArea: 1.35 } }, { 1: .92 }],
  awd: [K.rally, 230, { mass: 1270, size: [1.77, 1.36, 4.37], clearance: .2, cgHeight: .55, tire: { mu: 1.08 }, engine: { power: 232, cylinders: 4, layout: 'flat', turbo: { boost: .3, spool: .18, full: .45, keep: .35 } } }, { 1: 1.2, 2: 1.08, 3: 1.08, 4: 1.1, 5: 1.22 }],
  B: [K.suv, 172, { rollInfluence: .5, mass: 2650, size: [2.2, 1.95, 4.69], cgHeight: .92, clearance: .49, tire: { mu: .9, relax: .45 }, wheelInertia: 5, engine: { power: 236, redline: 4600, launch: 1900, cylinders: 8 }, gearbox: { ratios: [4.3, 2.5, 1.6, 1.15, .86] }, front: { freq: 1.2, bump: .22, droop: .22, arb: 26000 }, rear: { freq: 1.3, bump: .22, droop: .22, arb: 15000 }, aero: { dragArea: 1.45 } }, { 1: 1.1, 2: 1.3, 3: 1.15, 4: 1.25, 5: 1.35 }],
  coupe: [K.coupe, 230, { mass: 1180, size: [1.63, 1.18, 4.14], clearance: .15, cgHeight: .47, tire: { mu: 1.1 }, engine: { power: 178, redline: 7600, cylinders: 6 } }, { 1: .96 }],
  gt: [K.coupe, 290, { mass: 1430, frontWeight: .47, size: [1.94, 1.28, 4.51], cgHeight: .43, clearance: .12, tire: { mu: 1.32, loadSens: .16 }, engine: { power: 368, redline: 8000, cylinders: 8 }, front: { freq: 2.1, bump: .075, droop: .075, arb: 32000 }, rear: { freq: 2.2, bump: .075, droop: .075, arb: 14000 }, diff: { lock: 140, preload: 80, ratio: .45 }, gearbox: { shiftTime: .1 }, brakes: { maxG: 1.8, bias: .62 }, aero: { dragArea: .66, downArea: .7 } }, { 1: .92 }],
  buggy: [K.rally, 250, { rollInfluence: .5, mass: 2700, frontWeight: .54, size: [2.2, 2.04, 5.91], cgHeight: .86, clearance: .38, tire: { mu: 1.05, loadSens: .1 }, wheelInertia: 4.5, awdFront: .4, engine: { power: 585, cylinders: 8 }, front: { freq: 1.35, bump: .24, droop: .24, arb: 30000 }, rear: { freq: 1.45, bump: .26, droop: .26, arb: 20000 }, aero: { dragArea: 1.5, downArea: .3 } }, { 1: 1.16, 2: 1.3, 3: 1.15, 4: 1.28 }],
  ev: [K.coupe, 270, { mass: 1850, frontWeight: .49, size: [1.85, 1.44, 4.69], cgHeight: .42, clearance: .16, tire: { mu: 1.26, loadSens: .1 }, drive: 'awd', awdFront: .42, engine: { power: 466, redline: 16000, idle: 40, launch: 60, inertia: .035, braking: 95, cylinders: 0, electric: true, curve: evCurve }, gearbox: { ratios: [1], reverse: 1, final: 9, shiftTime: .01, minGap: 9 }, front: { freq: 1.75, arb: 38000 }, rear: { freq: 1.85, arb: 24000 }, brakes: { maxG: 1.7 }, aero: { dragArea: .58, downArea: .3 } }, {}],
  classic: [K.rally, 268, { mass: 1140, size: [1.86, 1.37, 4.24], frontWeight: .5, clearance: .22, cgHeight: .5, tire: { mu: 1.18 }, engine: { power: 366, redline: 8200, cylinders: 5, turbo: { boost: .45, spool: .28, full: .5, keep: .5 } }, awdFront: .42, front: { freq: 1.7 }, rear: { freq: 1.8 }, aero: { dragArea: .85, downArea: 1.1 } }, { 1: 1.28, 2: 1.12, 3: 1.12, 4: 1.12, 5: 1.25 }],
  super: [K.gt, 335, { mass: 1390, frontWeight: .43, size: [1.96, 1.14, 4.52], clearance: .1, cgHeight: .4, tire: { mu: 1.48 }, engine: { power: 590, redline: 9000, cylinders: 10 }, front: { freq: 2.3, bump: .065, droop: .065 }, rear: { freq: 2.4, bump: .065, droop: .065 }, brakes: { maxG: 2.2 }, aero: { dragArea: .78, downArea: 1.6 } }, { 1: .9 }],
  // D 级，短轴涡轮前驱、铝皮轻量后驱和前后差速四驱。
  mini: model('mini', K.hatch, 229, 1.684, {
    mass: 1205, frontWeight: .626, cgHeight: .51, maxSteer: .6, wheelInertia: 1.02,
    tire: { mu: 1.045, peakAngle: .145, slideGrip: .852 },
    engine: motor({ power: 128, redline: 6600, launch: 2930, inertia: .16, braking: 49,
      turbo: { boost: .32, spool: .15, full: .28, keep: .34 } },
      [[0, 68], [900, 118], [1600, 240], [5000, 240], [5500, 222], [6150, 190], [6600, 158]]),
    gearbox: { ratios: [3.308, 2.13, 1.483, 1.139, .949, .816], shiftTime: .21, up: [.53, .94] },
    front: { freq: 1.73, arb: 17500 }, rear: { freq: 1.94, arb: 14200 },
    brakes: { maxG: 1.33, bias: .71 }, aero: { dragArea: .674, downArea: .035 },
  }, { 1: .96 }),
  giulia: model('giulia', K.coupe, 191, 1.58, {
    mass: 795, frontWeight: .529, cgHeight: .489, maxSteer: .671, wheelInertia: .79,
    tire: { mu: .958, peakAngle: .171, slideGrip: .865, relax: .279 },
    engine: motor({ power: 85, redline: 6900, launch: 3450, cylinders: 4, inertia: .135, braking: 38 },
      [[0, 60], [900, 82], [2300, 114], [3000, 137], [4500, 142], [6000, 135], [6900, 98]]),
    gearbox: { ratios: [3.304, 1.988, 1.355, 1, .79], shiftTime: .265, up: [.55, .946] },
    front: { freq: 1.48, bump: .1, droop: .1, arb: 10500 }, rear: { freq: 1.66, bump: .105, droop: .1, arb: 4400 },
    diff: { lock: 76, preload: 28, ratio: .34 }, brakes: { maxG: 1.15, bias: .665 }, aero: { dragArea: .725, downArea: 0 },
  }, { 1: .98, 4: .96 }),
  delta: model('delta', K.rally, 222, 1.704, {
    mass: 1340, frontWeight: .591, cgHeight: .536, awdFront: .47,
    tire: { mu: 1.013, peakAngle: .157, slideGrip: .861, relax: .302 },
    engine: motor({ power: 158, redline: 6500, launch: 3370, inertia: .188,
      turbo: { boost: .412, spool: .318, full: .43, keep: .23 } },
      [[0, 83], [900, 119], [1950, 225], [2500, 314], [3700, 306], [4750, 287], [5750, 262], [6500, 191]]),
    gearbox: { ratios: [3.5, 2.176, 1.523, 1.156, .917], shiftTime: .231 },
    front: { freq: 1.49, arb: 11600 }, rear: { freq: 1.615, arb: 8600 },
    brakes: { maxG: 1.289, bias: .672 }, aero: { dragArea: .738, downArea: .157 },
  }, { 1: 1.14, 2: 1.04, 3: 1.07, 4: 1.06, 5: 1.16 }),

  // C 级，FD 的双转子每转点火两次，音频内核按四冲程四缸的脉冲数读取。
  rx7: model('rx7', K.coupe, 276, 1.76, {
    mass: 1260, frontWeight: .497, cgHeight: .433, maxSteer: .625, wheelInertia: 1.097,
    tire: { mu: 1.132, peakAngle: .146, slideGrip: .854, relax: .253 },
    engine: motor({ power: 188, redline: 8000, launch: 3820, cylinders: 4, rotors: 2, inertia: .102, braking: 34,
      turbo: { boost: .375, spool: .199, full: .415, keep: .35 } },
      [[0, 82], [950, 114], [2300, 211], [3500, 274], [4100, 253], [5000, 294], [6500, 276], [7350, 223], [8000, 163]]),
    gearbox: { ratios: [3.483, 2.015, 1.391, 1, .719], shiftTime: .198, up: [.54, .936] },
    front: { freq: 1.79, arb: 19700 }, rear: { freq: 1.91, arb: 7780 },
    diff: { lock: 121, preload: 51, ratio: .404 }, brakes: { maxG: 1.46, bias: .633 },
    aero: { dragArea: .594, downArea: .162 },
  }, { 1: .93 }),
  s14: model('s14', K.coupe, 251, 1.73, {
    mass: 1265, frontWeight: .536, cgHeight: .476, maxSteer: .685, wheelInertia: 1.129,
    tire: { mu: 1.082, peakAngle: .161, slideGrip: .89, falloff: 1.75, relax: .268 },
    engine: motor({ power: 147, redline: 7200, launch: 3410, cylinders: 4, inertia: .165, braking: 50,
      turbo: { boost: .333, spool: .219, full: .394, keep: .285 } },
      [[0, 78], [800, 104], [2600, 225], [3600, 261], [4800, 265], [5600, 244], [6400, 219], [7200, 171]]),
    gearbox: { ratios: [3.321, 1.902, 1.308, 1, .759], shiftTime: .209 },
    front: { freq: 1.69, arb: 18200 }, rear: { freq: 1.85, arb: 9160 },
    diff: { lock: 136, preload: 63, ratio: .45 }, brakes: { maxG: 1.398, bias: .66 }, aero: { dragArea: .638, downArea: .124 },
  }, { 1: .99, 4: .93 }),
  stratos: model('stratos', K.rally, 228, 1.72, {
    mass: 980, drive: 'rwd', frontWeight: .441, cgHeight: .442, maxSteer: .628, wheelInertia: 1.045,
    tire: { mu: 1.104, peakAngle: .171, slideGrip: .891, relax: .249 },
    engine: motor({ power: 140, redline: 7800, launch: 3870, cylinders: 6, layout: 'v', inertia: .148, braking: 49 },
      [[0, 68], [980, 112], [2450, 177], [4000, 226], [5400, 218], [7000, 191], [7800, 156]]),
    gearbox: { ratios: [3.077, 2.105, 1.458, 1.129, .923], shiftTime: .224 },
    front: { freq: 1.581, arb: 9500, bump: .126, droop: .13 }, rear: { freq: 1.712, arb: 6800, bump: .14, droop: .146 },
    diff: { lock: 114, preload: 55, ratio: .419 }, brakes: { maxG: 1.439, bias: .596 },
    aero: { dragArea: .673, downArea: .277, balance: .394 },
  }, { 1: 1.235, 2: 1.08, 3: 1.082, 4: 1.13, 5: 1.113 }),
  // 1.5 dCi 四驱的低一挡担负慢速陡坡起步。
  duster: model('duster', K.suv, 177, 1.82, {
    mass: 1325, frontWeight: .589, cgHeight: .658, rollInfluence: .65, wheelInertia: 1.965, awdFront: .6,
    tire: { mu: .982, peakAngle: .169, slideGrip: .861, loadSens: .108, relax: .356 },
    engine: motor({ power: 81, redline: 4650, idle: 795, launch: 2110, cylinders: 4, inertia: .217, braking: 81,
      turbo: { boost: .353, spool: .204, full: .356, keep: .315 } },
      [[0, 84], [800, 121], [1550, 219], [1750, 240], [2580, 238], [3390, 214], [4000, 193], [4650, 126]]),
    gearbox: { ratios: [4.454, 2.588, 1.689, 1.171, .871, .674], shiftTime: .256, up: [.54, .914] },
    front: { freq: 1.375, bump: .145, droop: .154, arb: 15900 }, rear: { freq: 1.547, bump: .157, droop: .159, arb: 7900 },
    diff: { lock: 110, preload: 69, ratio: .397 }, brakes: { maxG: 1.292, bias: .688 }, aero: { dragArea: .883, downArea: .031 },
  }, { 1: 1.129, 2: 1.236, 3: 1.125, 4: 1.187, 5: 1.208 }),

  // B 级，前驱机械限滑、后驱高转直六、横置涡轮四驱。
  civic: model('civic', K.hatch, 277, 1.877, {
    mass: 1390, frontWeight: .625, cgHeight: .495, maxSteer: .595, wheelInertia: 1.215,
    tire: { mu: 1.244, peakAngle: .128, slideGrip: .847, loadSens: .131, relax: .229 },
    engine: motor({ power: 235, redline: 7000, launch: 3210, inertia: .143, braking: 61,
      turbo: { boost: .412, spool: .173, full: .353, keep: .425 } },
      [[0, 102], [870, 130], [1780, 275], [2500, 400], [4500, 400], [5480, 384], [6500, 345], [7000, 304]]),
    gearbox: { ratios: [3.625, 2.115, 1.529, 1.125, .911, .734], shiftTime: .167, up: [.52, .968] },
    front: { freq: 1.938, bump: .083, droop: .086, arb: 21600 }, rear: { freq: 2.173, bump: .086, droop: .09, arb: 22500 },
    diff: { lock: 171, preload: 66, ratio: .485 }, brakes: { maxG: 1.684, bias: .718 },
    aero: { dragArea: .721, downArea: .587, balance: .461 },
  }, { 1: .93, 2: .945 }),
  m3: model('m3', K.coupe, 294, 1.78, {
    mass: 1495, frontWeight: .502, cgHeight: .472, maxSteer: .621, wheelInertia: 1.22,
    tire: { mu: 1.186, peakAngle: .143, slideGrip: .873, relax: .248 },
    engine: motor({ power: 252, redline: 8050, launch: 3960, cylinders: 6, layout: 'inline', inertia: .156, braking: 67 },
      [[0, 112], [960, 185], [1950, 279], [3150, 332], [4900, 365], [6230, 349], [7900, 305], [8050, 279]]),
    gearbox: { ratios: [4.227, 2.528, 1.669, 1.226, 1, .828], shiftTime: .186, up: [.568, .983] },
    front: { freq: 1.802, arb: 24500 }, rear: { freq: 1.994, arb: 13200 },
    diff: { lock: 157, preload: 65, ratio: .489 }, brakes: { maxG: 1.627, bias: .65 }, aero: { dragArea: .665, downArea: .201 },
  }, { 1: .952 }),
  a45: model('a45', K.rally, 271, 1.78, {
    mass: 1555, frontWeight: .605, cgHeight: .524, awdFront: .569, wheelInertia: 1.266,
    tire: { mu: 1.149, peakAngle: .153, slideGrip: .869, relax: .262 },
    engine: motor({ power: 280, redline: 6750, launch: 3440, inertia: .169, braking: 68,
      turbo: { boost: .483, spool: .229, full: .354, keep: .387 } },
      [[0, 113], [850, 135], [1650, 278], [2250, 475], [5000, 475], [6000, 445], [6450, 407], [6750, 350]]),
    gearbox: { ratios: [3.857, 2.429, 1.729, 1.25, 1, .815, .677], shiftTime: .108, up: [.5, .951], efficiency: .886 },
    front: { freq: 1.731, bump: .117, droop: .122, arb: 18100 }, rear: { freq: 1.866, bump: .124, droop: .131, arb: 12400 },
    diff: { lock: 167, preload: 72, ratio: .47 }, brakes: { maxG: 1.664, bias: .683 }, aero: { dragArea: .737, downArea: .289 },
  }, { 1: 1.218, 2: 1.076, 3: 1.085, 4: 1.123, 5: 1.184 }),
  // 越野改装，长轴皮卡换六速变速箱，短车架牧马人装大直径泥地胎。
  f150: model('f150', K.suv, 198, 1.997, {
    mass: 2190, frontWeight: .574, cgHeight: .808, rollInfluence: .567, wheelInertia: 3.9, awdFront: .371,
    tire: { mu: .968, peakAngle: .183, slideGrip: .878, relax: .417, loadSens: .108 },
    engine: motor({ power: 271, redline: 5820, idle: 740, launch: 2460, cylinders: 8, layout: 'v', inertia: .292, braking: 106 },
      [[0, 178], [740, 310], [1780, 487], [3110, 545], [4440, 522], [5300, 488], [5820, 384]]),
    gearbox: { ratios: [4.171, 2.344, 1.521, 1.143, .867, .691], shiftTime: .237, up: [.486, .928], efficiency: .853 },
    front: { freq: 1.319, bump: .186, droop: .195, arb: 25400 }, rear: { freq: 1.564, bump: .216, droop: .221, arb: 9300 },
    diff: { lock: 127, preload: 88, ratio: .39 }, brakes: { maxG: 1.296, bias: .683 }, aero: { dragArea: 1.356, downArea: 0 },
  }, { 1: 1.119, 2: 1.227, 3: 1.081, 4: 1.176, 5: 1.151 }),
  wrangler: model('wrangler', K.suv, 169, 2.06, {
    mass: 1790, frontWeight: .535, cgHeight: .875, rollInfluence: .514, wheelInertia: 5.52, maxSteer: .651, awdFront: .497,
    tire: { mu: .935, peakAngle: .194, slideGrip: .897, relax: .447, loadSens: .101 },
    engine: motor({ power: 176, redline: 5750, idle: 755, launch: 2530, cylinders: 6, layout: 'inline', inertia: .243, braking: 86 },
      [[0, 116], [755, 212], [1640, 299], [2950, 369], [4230, 359], [5100, 329], [5750, 251]]),
    gearbox: { ratios: [3.83, 2.33, 1.44, 1, .79], shiftTime: .258, up: [.486, .934], efficiency: .865 },
    front: { freq: 1.292, bump: .215, droop: .231, arb: 21600 }, rear: { freq: 1.456, bump: .232, droop: .239, arb: 14800 },
    diff: { lock: 166, preload: 116, ratio: .54 }, brakes: { maxG: 1.32, bias: .659 }, aero: { dragArea: 1.389, downArea: 0 },
  }, { 1: 1.138, 2: 1.284, 3: 1.161, 4: 1.27, 5: 1.252 }),

  // A 级，Testarossa 的低重心与后轴载荷、959 的顺序增压和前后扭矩分配。
  testa: model('testa', K.coupe, 297, 1.908, {
    mass: 1510, frontWeight: .419, cgHeight: .435, maxSteer: .554, wheelInertia: 1.416,
    tire: { mu: 1.224, peakAngle: .138, slideGrip: .839, relax: .234 },
    engine: motor({ power: 287, redline: 7100, idle: 955, launch: 3710, cylinders: 12, layout: 'flat', inertia: .182, braking: 85 },
      [[0, 135], [955, 231], [2300, 362], [3250, 421], [4500, 490], [5550, 465], [6300, 435], [7100, 341]]),
    gearbox: { ratios: [3.139, 2.104, 1.526, 1.149, .888], shiftTime: .231, up: [.523, .951] },
    front: { freq: 1.826, bump: .081, droop: .084, arb: 24100 }, rear: { freq: 1.997, bump: .091, droop: .093, arb: 15100 },
    diff: { lock: 143, preload: 68, ratio: .435 }, brakes: { maxG: 1.649, bias: .589 },
    aero: { dragArea: .683, downArea: .207, balance: .389 },
  }, { 1: .923, 4: .931 }),
  p959: model('p959', K.rally, 315, 1.84, {
    mass: 1450, frontWeight: .404, cgHeight: .486, awdFront: .348, maxSteer: .562, wheelInertia: 1.309,
    tire: { mu: 1.243, peakAngle: .146, slideGrip: .864, loadSens: .142, relax: .249 },
    engine: motor({ power: 331, redline: 7400, launch: 4240, cylinders: 6, layout: 'flat', inertia: .163, braking: 69,
      turbo: { boost: .48, spool: .248, full: .456, keep: .368 } },
      [[0, 98], [960, 178], [2100, 283], [3250, 419], [4110, 397], [5000, 500], [6500, 486], [7400, 362]]),
    gearbox: { ratios: [3.50, 2.118, 1.444, 1.071, .861, .704], shiftTime: .188, efficiency: .879 },
    front: { freq: 1.762, bump: .12, droop: .121, arb: 16500 }, rear: { freq: 1.96, bump: .137, droop: .141, arb: 14400 },
    diff: { lock: 158, preload: 78, ratio: .461 }, brakes: { maxG: 1.788, bias: .597 },
    aero: { dragArea: .604, downArea: .331, balance: .391 },
  }, { 1: 1.231, 2: 1.128, 3: 1.112, 4: 1.157, 5: 1.186 }),
  // R8 V10 Plus 5.2 FSI，自然吸气、后偏四驱，七速双离合按两根输出轴折合齿比。
  r8: model('r8', K.coupe, 319, 1.99, {
    mass: 1595, frontWeight: .43, cgHeight: .438, drive: 'awd', awdFront: .29, maxSteer: .55, wheelInertia: 1.42,
    tire: { mu: 1.32, peakAngle: .129, slideGrip: .829, loadSens: .155, relax: .23 },
    engine: {
      power: 410, redline: 8700, launch: 4450, cylinders: 10, layout: 'v', idle: 910, inertia: .132, braking: 77,
      // 6500 r/min 约 540 N·m，8000 r/min 约 410 kW。
      curve: [[0, .45], [.15, .62], [.35, .78], [.55, .93], [.747, 1], [.82, .985], [.92, .906], [1, .79]],
    },
    gearbox: { ratios: [3.13, 2.18, 1.63, 1.29, 1.03, .84, .70], shiftTime: .095, efficiency: .89 },
    front: { freq: 2.01, bump: .077, droop: .079, arb: 29700 }, rear: { freq: 2.22, bump: .083, droop: .086, arb: 17600 },
    diff: { lock: 164, preload: 80, ratio: .455 }, brakes: { maxG: 1.86, bias: .605 }, aero: { dragArea: .705, downArea: .62, balance: .415 },
  }, { 1: .92, 2: .96, 3: .95, 4: .95 }),
  baja: model('baja', K.rally, 251, 2.375, {
    mass: 1870, frontWeight: .45, cgHeight: .77, drive: 'rwd', rollInfluence: .58, wheelInertia: 5.1, maxSteer: .67,
    tire: { mu: 1.06, peakAngle: .18, slideGrip: .89, loadSens: .1, relax: .39 },
    engine: { power: 440, redline: 7750, launch: 4400, cylinders: 4, layout: 'flat', inertia: .17, braking: 76, turbo: { boost: .46, spool: .22, full: .46, keep: .46 } },
    gearbox: { ratios: [3.1, 2.01, 1.47, 1.12, .88], shiftTime: .16, efficiency: .87 },
    front: { freq: 1.33, bump: .28, droop: .28, arb: 25700 }, rear: { freq: 1.42, bump: .31, droop: .32, arb: 17400 },
    diff: { lock: 200, preload: 126, ratio: .56 }, brakes: { maxG: 1.52, bias: .58 }, aero: { dragArea: 1.22, downArea: .42 },
  }, { 1: 1.18, 2: 1.36, 3: 1.15, 4: 1.3, 5: 1.13 }),

  // S 级，八挡 PDK 含两级超速挡。极速由空气阻力和六、七挡可用功率共同限制。
  turbo: model('turbo', K.gt, 425, 1.9, {
    mass: 1640, frontWeight: .396, drive: 'awd', awdFront: .322, cgHeight: .434, maxSteer: .555, wheelInertia: 1.413,
    tire: { mu: 1.463, peakAngle: .117, slideGrip: .829, loadSens: .151, relax: .213 },
    engine: motor({ power: 478, redline: 7200, idle: 905, launch: 4290, cylinders: 6, layout: 'flat', inertia: .136, braking: 83,
      turbo: { boost: .478, spool: .146, full: .357, keep: .535 } },
      [[0, 138], [905, 280], [1830, 553], [2500, 800], [4000, 800], [5460, 774], [6750, 676], [7200, 581]]),
    gearbox: { ratios: [4.89, 3.17, 2.15, 1.56, 1.18, .94, .76, .61], shiftTime: .083, up: [.532, .969], efficiency: .9 },
    front: { freq: 2.148, bump: .073, droop: .079, arb: 34600 }, rear: { freq: 2.325, bump: .082, droop: .087, arb: 24800 },
    diff: { lock: 179, preload: 92, ratio: .48 }, brakes: { maxG: 2.101, bias: .591 },
    aero: { dragArea: .793, downArea: .731, balance: .367 },
  }, { 1: .917, 2: .966, 3: .962, 4: .952, 5: .983 }),
  raid: model('raid', K.rally, 269, 2.208, {
    mass: 2120, frontWeight: .49, cgHeight: .77, awdFront: .43, rollInfluence: .56, wheelInertia: 4.2, maxSteer: .63,
    tire: { mu: 1.13, peakAngle: .17, slideGrip: .9, loadSens: .105, relax: .34 },
    engine: { power: 542, redline: 7300, launch: 3950, cylinders: 8, inertia: .21, braking: 104 },
    gearbox: { ratios: [3.02, 1.94, 1.4, 1.07, .86, .72], shiftTime: .135, efficiency: .88 },
    front: { freq: 1.55, bump: .23, droop: .24, arb: 31100 }, rear: { freq: 1.67, bump: .24, droop: .25, arb: 21600 },
    diff: { lock: 208, preload: 124, ratio: .56 }, brakes: { maxG: 1.74, bias: .61 }, aero: { dragArea: 1.24, downArea: .68 },
  }, { 1: 1.23, 2: 1.34, 3: 1.2, 4: 1.31, 5: 1.28 }),
};
export function makeSpec(id, hubs, setup = {}) {
  const [base, vmax, change, adapt, powerStep = .12] = SPECS[id];
  const s = varyCar(base, change), gain = 1 + powerStep * (setup.power || 0), up = liftBy(setup.lift);
  const [fl, fr, rl] = hubs;
  s.wheelbase = fl[2] - rl[2];
  s.front.track = fl[0] - fr[0];
  s.rear.track = change.rear?.track ?? s.front.track;
  s.front.radius = fl[1]; s.rear.radius = rl[1];
  s.engine.power *= gain;
  s.clearance += up; s.cgHeight += up * .8;
  for (const ax of [s.front, s.rear]) { ax.bump += up * .6; ax.droop += up * .6; }
  const top = s.gearbox.ratios.at(-1), v = vmax / 3.6 * Math.cbrt(gain);
  s.gearbox.final = (s.engine.redline * .985 * 2 * Math.PI * s.rear.radius) / 60 / top / v;
  s.adapt = adapt;
  s.frontHub = fl[2];
  refit(s, setup);
  return s;
}
