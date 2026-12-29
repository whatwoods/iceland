import { Matrix4, Euler, Vector3 } from 'three';

export const boneCount = 23;
const bones = Array.from({ length: boneCount }, () => new Matrix4());
const angles = new Euler(), origin = new Vector3(), pivot = new Vector3();
const { sin, cos, PI } = Math;
const tau = PI * 2;
const sat = n => Math.max(0, Math.min(1, n));
const blend = (a, b, t) => a + (b - a) * t;
function ease(v) {
  const t = sat(v);
  return t * t * (3 - 2 * t);
}

// 绑定位姿是所有网格的共同坐标系。子骨骼绕静止关节旋转后再继承父骨骼的运动。
function joint(index, parent, x, y, z, pitch, yaw = 0, roll = 0, scale = 1, squash = 1, order = 'YXZ') {
  const m = bones[index].makeRotationFromEuler(angles.set(pitch, yaw, roll, order));
  if (scale !== 1 || squash !== 1) m.scale(pivot.set(scale, scale * squash, scale));
  origin.set(x, y, z);
  m.setPosition(origin.sub(pivot.copy(origin).applyMatrix4(m)));
  if (index) m.premultiply(bones[parent]);
  return m;
}

const footfall = [[.25,.75,0,.5], [.5,1,0,.5], [.37,.51,0,.125]];
// 用实际行程驱动相位。脚掌在支撑期相对身体的后移量等于车道方向上的前进量。
export function strideLength(horse, speed) {
  const scale = horse ? 1 : .53;
  const v = speed / scale;
  return scale * Math.max(v/3.35, 1.46 + .26 * Math.min(v, 19) + .82 * ease((v - 3) / 6));
}

const foot = { y: 0, z: 0, pitch: 0, beat: 0 };
export function hoofTarget(horse, i, speed, cycle) {
  const front = i < 2;
  const scale = horse ? 1 : .53, v = speed / scale;
  const moving = ease(v / .63), trot = ease((v - 1.45) / 1.65), run = ease((v - 4) / 2.8);
  const step = strideLength(horse, speed) * moving;
  const duty = Math.min(.66 - .21 * trot - .2 * run, (front ? 1.12 : 1.04) * scale / Math.max(.01, step));
  // 环形相位始终取最短差，避免转换步态时腿抢走半圈。
  const walkAt = footfall[0][i], trotAt = footfall[1][i];
  const at = blend(horse ? walkAt : blend(walkAt, trotAt, trot), footfall[2][i], run);
  foot.beat = Math.floor(cycle - at);
  const p = cycle - at - foot.beat;
  const swing = sat((p - duty) / (1 - duty));
  const lift = sin(PI * swing);
  const extent = step * duty;
  // 在触地两端保留反向速度，腾空中段收腿。限制高速时肩和髋的最大伸展。
  const edge = Math.min(swing, 1 - swing);
  const carry = step * (1 - duty) * edge * Math.exp(-edge * (8 + 6 * run));
  const travel = p < duty ? .5 * extent - p * step
    : extent * (ease(swing) - .5) - carry * cos(PI * swing);
  const reach = (front ? .079 : -.066) * run - (front ? .126 : -.107) * lift * run;
  foot.y = lift * lift * moving * scale * (.102 + .125 * trot + .141 * run) * (1 + (front ? .23 : -.16) * cos(PI * swing));
  foot.z = travel + reach * scale;
  foot.pitch = lift * moving * (front ? .55 + .84 * cos(PI * swing) : .35 + .52 * cos(PI * swing));
  // 系关节翻转时，趾尖会先下探。补上旋转所需的净空，支撑期的高度仍然是零。
  const tip = foot.pitch > 0 ? .137 : -.052;
  const clearance = tip*sin(foot.pitch)-.145*(1-cos(foot.pitch));
  foot.y = Math.max(foot.y,scale*clearance);
  return foot;
}

// 在腿的矢状面做两段逆解。前膝向前折，后飞节向后收，蹄子绕系关节独立翻转。
function segment(id, y, z, ty, tz, dy, dz, vy, vz) {
  const inv = 1 / (dy * dy + dz * dz);
  const c = (dy * vy + dz * vz) * inv, s = (dy * vz - dz * vy) * inv;
  const m = bones[id].makeRotationX(0), e = m.elements;
  e[5] = e[10] = c;
  e[6] = s;
  e[9] = -s;
  e[13] = ty - c * y + s * z;
  e[14] = tz - s * y - c * z;
}
function legs(horse, speed, cycle, terrain) {
  for (let i = 0; i < 4; i++) {
    const front = i < 2, sign = i % 2 ? 1 : -1;
    const x = sign * (horse ? front ? .194 : .187 : front ? .139 : .133);
    const y = horse ? front ? .958 : 1.014 : front ? .46 : .487;
    const z = horse ? front ? .515 : -.536 : front ? .282 : -.289;
    const ky = horse ? front ? .488 : .515 : front ? .222 : .244;
    const kz = horse ? front ? .569 : -.67 : front ? .307 : -.363;
    const ay = horse ? front ? .153 : .15 : front ? .077 : .076;
    const az = horse ? front ? .54 : -.58 : front ? .3 : -.32;
    const target = hoofTarget(horse, i, speed, cycle);
    const fz = az+target.z;
    const fy = ay+target.y+(terrain?.(x,fz,target.y) ?? 0);
    const hip = pivot.set(x, y, z).applyMatrix4(bones[0]);
    const dy = fy - hip.y, dz = fz - hip.z, d2 = Math.max(.001, dy * dy + dz * dz);
    const l1 = (ky - y) ** 2 + (kz - z) ** 2, l2 = (ay - ky) ** 2 + (az - kz) ** 2;
    const k = .5 + (l1 - l2) / (2 * d2);
    const bend = (front ? 1 : -1) * Math.sqrt(Math.max(0, l1 / d2 - k * k));
    const kneeY = hip.y + k * dy + dz * bend, kneeZ = hip.z + k * dz - dy * bend;
    const id = 11 + i * 3;
    segment(id, y, z, hip.y, hip.z, ky - y, kz - z, kneeY - hip.y, kneeZ - hip.z);
    segment(id + 1, ky, kz, kneeY, kneeZ, ay - ky, az - kz, fy - kneeY, fz - kneeZ);
    segment(id + 2, ay, az, fy, fz, 1, 0, cos(target.pitch), sin(target.pitch));
  }
}

export function stockPose(a, terrain) {
  const { horse, time, cycle, graze, watch, look, seed } = a;
  const speed = a.gait / (a.size || 1);
  const v = speed / (horse ? 1 : .53), walk = ease(v / .88), run = ease((v - 4) / 3);
  const t = time + seed * 54, p = tau * cycle;
  const breath = sin(2.21 * t), step = sin(2 * p + .4), flight = -sin(p - .63);
  const pitch = walk * blend(.017 * sin(p - .74), .096 * sin(p + 1.17), run);
  const bob = walk * blend(.016 * step - .004, .073 * flight - .012, run);
  const root = joint(0, 0, 0, horse ? 1.033 : .504, 0, pitch, 0, .013 * walk * cos(p), 1, 1 + .007 * breath);
  root.elements[13] += (horse ? 1 : .53) * bob;
  const scan = .13 * sin(.86 * t) + .047 * sin(2.48 * t);
  const yaw = (look + scan * (1 - watch)) * (1 - .73 * run);
  const peck = graze * (.031 * sin(4.28 * t) - .012);
  const dip = graze * (horse ? 1.696 : 1.208) + peck;
  const nod = .037 * breath + .065*(a.call || 0) + walk * (.056 * step - .112 * sin(p + 1) * run);
  const neck = dip + (1 - graze) * (.09 - watch * .19 + run * .41 + nod);
  const head = (horse ? .785 : .847) * graze + (1 - graze) * (-.067 * watch + nod - .119 * run);
  if (horse) {
    joint(1, 0, 0, 1.16, .49, neck, yaw * .53);
    joint(2, 1, 0, 1.6, 1.02, head - neck, yaw * .47, .044 * sin(t) * (1 - run));
  } else {
    joint(1, 0, 0, .51, .265, neck, yaw * .53);
    joint(2, 1, 0, .79, .533, head - neck, yaw * .47, .065 * sin(t + .2) * (1 - run));
  }
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1;
    const twitch = Math.pow(Math.max(0, sin(t * (i ? 1.86 : 1.548))), 24);
    if (horse) joint(3 + i, 2, s * .106, 1.715, .986, .13 * watch - .93 * twitch - .4 * run, yaw * .46, -.21 * s * twitch);
    else joint(3 + i, 2, s * .093, .81, .552, .06, -.36 * s * watch, s * (.48 * watch + .61 * twitch + .27 * step * walk));
  }
  const flick = Math.pow(Math.max(0, sin(t * 1.377)), 4);
  const tail = (.112 + .78 * flick) * sin(t * 5.08) + .16 * sin(p) * walk;
  if (horse) {
    joint(5, 0, 0, 1.245, -.881, .045 + .55 * run + .19 * flick + .1 * walk * step, 0, tail);
    joint(6, 5, 0, .941, -1.064, -.065 + run * (.29 + .157 * sin(p - 1.35)), .15 * sin(t * 3.1), .33 * sin(t * 5.08 - 1.17) * flick);
    joint(10, 1, 0, 1.61, .629, .079 * sin(t * 3.8) + run * (.205 + .122 * step), 0, .105 * sin(t * 2.7));
  } else {
    joint(5, 0, 0, .654, -.497, .36 * walk + .42 * flick, 0, tail * 1.6);
    joint(9, 2, 0, .826, .545, 0, 0, 0, a.horns ?? 0);
  }
  const blink = Math.pow(Math.max(0, cos(1.3 * t + .34 * sin(t * .75))), 250);
  joint(7, 2, 0, horse ? 1.629 : .796, horse ? 1.179 : .671, 0, 0, 0, 1, 1 - blink * .965);
  const chew = (.005 + .042*graze)*(1 + sin(t*8.4)) + (a.call ?? 0)*(horse ? .074 : .162);
  joint(8, 2, 0, horse ? 1.469 : .696, horse ? 1.104 : .594, chew, graze * .021 * cos(t * 8.4));
  legs(horse, speed, cycle, terrain);
  return bones;
}

const species = {
  gull:   { base:.055, h:.198, z:.021, wrist:.31, length:.67, hip:.031, leg:.116, foot:-.033, eye:.269, face:.213 },
  puffin: { base:.052, h:.159, z:.025, wrist:.133, length:.285, hip:.038, leg:.095, foot:-.024, eye:.251, face:.094 },
  plover: { base:.041, h:.139, z:.017, wrist:.177, length:.36, hip:.017, leg:.095, foot:-.007, eye:.181, face:.098 },
};

export function birdPose(a) {
  const b = species[a.bird], p = tau*a.cycle, t = a.time+a.seed*47;
  const fold = a.fold, flap = a.fly*(1-fold), peck = a.graze || 0;
  const wave = sin(p), stride = (a.stride || 0)*tau, walk = (a.walk || 0)*fold;
  const compact = a.bird === 'puffin';
  const lift = (compact ? .85 : .69)*flap;
  const root = joint(0,0,0,b.h,b.z,peck*.36 + .029*wave*flap + (compact ? .49 : .13)*(1-fold),
    0, walk*(compact ? .116 : .048)*sin(stride));
  root.elements[13] += (a.bird === 'gull' ? .015 : .007)*flap*wave;
  root.elements[13] += .005*walk*cos(stride*2) - (a.bird==='plover' ? peck*.014 : 0);
  const nod = .028*sin(t*2.7) + .087*walk*sin(2*stride) + peck*(compact ? .72 : 1.08) - (compact ? .374 : .138)*(1-fold);
  const turn = .16*sin(1.74*t) + .29*fold*sin(t*.64) + (a.look || 0);
  joint(2,0,0,b.h,b.z+.012,nod,turn,.064*sin(t*2.31));
  for (let i=0; i<2; i++) {
    const s = i ? 1 : -1;
    const stroke = .158+wave*lift-a.bank*s*.15;
    const sweep = .065+flap*.176*(1+cos(p-.25));
    const arm = joint(3+i,0,s*b.base,b.h,b.z,-.9*fold+.098*flap*cos(p),
      s*blend(sweep,1.546,fold),s*blend(stroke,compact ? -.16 : -.068,fold), 1, 1, 'YZX');
    // 收翼时肩、肘、腕折起，手翼向尾部叠放，停栖轮廓短于展开翼展。
    const length = 1-fold*(compact ? .35 : .563);
    pivot.set(s*b.base,b.h,b.z).applyMatrix4(arm);
    arm.scale(origin.set(length,1,1-fold*.68));
    arm.setPosition(0,0,0);
    arm.setPosition(pivot.sub(origin.set(s*b.base,b.h,b.z).applyMatrix4(arm)));
    const wrist = lift*(.69*sin(p-.88)-.38*wave) - .157;
    joint(5+i,3+i,s*b.wrist,b.h,b.z,-.22*flap*cos(p-.62),s*(.16*fold+.19*flap*(1+cos(p))),s*blend(wrist,.092,fold));
    // 着地时脚趾锁在地面，短跑中两脚轮流抬起，离地后逐渐向尾部收腿。
    const at = stride/tau+i*.5, phase = at-Math.floor(at);
    const swing = sat((phase-.58)/.42);
    const z = b.foot+.012, toeLift = walk*.027*sin(PI*swing)**2;
    const travel = walk*b.leg*1.64*(phase < .58 ? .29-phase : .58*(ease(swing)-.5));
    const leg = joint(9+i,0,s*b.hip,b.leg,b.foot,(1-fold)*1.73);
    if (!fold) joint(11+i,9+i,s*b.hip,.009,z,-1.38);
    else {
      const hip = pivot.set(s*b.hip,b.leg,b.foot).applyMatrix4(root);
      const fy = blend(origin.set(s*b.hip,.009,z).applyMatrix4(leg).y,.009+toeLift,fold);
      const fz = blend(origin.z,z+travel,fold);
      segment(9+i,b.leg,b.foot,hip.y,hip.z,.009-b.leg,.012,fy-hip.y,fz-hip.z);
      const angle = (1-fold)*.35+walk*.32*sin(swing*tau);
      segment(11+i,.009,z,fy,fz,1,0,cos(angle),sin(angle));
    }
  }
  joint(7,0,0,b.h*.87,-b.base,.18*flap*sin(p-.38)-.19*fold,-a.bank*.43);
  joint(8,2,0,b.eye-.031,b.face*.89,.39*(a.call || 0));
  joint(13,2,0,b.eye,b.face,0,0,0,1,1-.97*Math.pow(Math.max(0,cos(2.4*t)),157));
  return bones;
}

export function swimPose(a) {
  const p = a.time*(a.kind==='whale' ? 1.36 : 2.1)+tau*a.seed;
  const swan = a.kind==='swan';
  joint(0,0,0,0,0,.029*sin(p),0,.042*cos(p));
  joint(1,0,0,.21,.3,swan ? .14*sin(.43*p) : 0,.23*cos(.75*p));
  joint(2,swan ? 1 : 0,0,swan ? .86 : .23,swan ? .39 : .53,.11*sin(p),.34*cos(.82*p));
  for (const s of [-1,1]) joint(s<0 ? 3 : 4,0,s*.18,.12,0,.09*sin(p),s*.09*cos(p),s*.11*sin(p));
  joint(5,0,0,0,a.kind==='whale' ? -1.72 : -.77,.34*sin(p-.5));
  return bones;
}
