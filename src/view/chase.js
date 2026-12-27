// 追车、车头和座舱共用一条视线。预瞄只读导航和道路，不替玩家转向。
import { Vector3 } from 'three';
import { createCamera } from '../core/kit/camera.js';
import { OX, OY } from '../drive/terrain.js';
import { coursePoint } from '../game/course.js';
import { clearance } from './clearance.js';
export { boom } from './clearance.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ramp = (a, b, v) => { const x = clamp((v - a) / (b - a), 0, 1); return x * x * (3 - x * 2); };
// 内核用 rate × dt 线性跟随。按 60 Hz 响应换算慢帧，环顾不会一帧转到底。
const response = (rate, dt) => dt > 0 ? (1 - (1 - rate / 60) ** (60 * dt)) / dt : rate;
const mix = (a, b, t) => a + (b - a) * t;

// 没开导航，只沿当前这条路看。走到岔口不猜玩家往哪儿拐。
function along(hit, dir, length, out) {
  let s = hit.s, t = hit.t, m = length;
  for (let i = 0; i < 24; i++) {
    const left = s.len * (dir > 0 ? 1 - t : t), next = s.edge.segs[s.i + dir];
    if (m <= left || !next) {
      t = clamp(t + dir * m / s.len, 0, 1);
      out.x = s.x + s.dx * t;
      out.y = s.y + s.dy * t;
      return;
    }
    m -= left;
    s = next;
    t = dir > 0 ? 0 : 1;
  }
  out.x = s.x + s.dx * t;
  out.y = s.y + s.dy * t;
}

/** 车道中心线两段弦的夹角。过弯先看向弯心，驶近弯心后，视线自然移到出口。 */
function preview(car, route, a, b, c) {
  if (car.speed <= 6) return 0;
  const reach = clamp(car.speed * 1.6, 17, 92), short = Math.min(12, reach * .33);
  if (route?.parts?.length && Number.isFinite(route.progress)) {
    const at = route.progress;
    coursePoint(route, at, a);
    if (Math.hypot(car.x - a.x, car.y - a.y) > Math.min(9, a.half + 3)) return 0;
    coursePoint(route, at + short, b);
    coursePoint(route, at + reach, c);
  } else {
    const s = car.hit?.s;
    if (!s?.edge.segs || car.hit.d > s.half + .6) return 0;
    const dir = s.dx * Math.sin(car.heading) + s.dy * Math.cos(car.heading) >= 0 ? 1 : -1;
    along(car.hit, dir, 0, a);
    along(car.hit, dir, short, b);
    along(car.hit, dir, reach, c);
  }
  if (Math.hypot(c.x - b.x, c.y - b.y) < 5) return 0;
  const start = Math.atan2(b.x - a.x, b.y - a.y), end = Math.atan2(c.x - b.x, c.y - b.y);
  const forward = 1 - ramp(.31, 1, Math.abs(wrap(start - car.heading)));
  return clamp(wrap(end - start) * .43, -.155, .155) * forward * ramp(6, 22, car.speed);
}

// 两台右舵车的内镜离驾驶员很近。沿方向盘上缘后移眼点，兼顾转向时仪表的可读性。
// span 为看全镜面所需的水平半视角正切值，按 4:3 至超宽屏补足，不随加减速收放。
const seats = {
  awd: { back: .078, rise: .034, span: 1.02 },
  coupe: { back: .078, rise: .010, span: .99 },
};
export function cockpitFov(id, aspect) {
  const seat = seats[id];
  return seat ? Math.max(54, Math.atan(seat.span / Math.max(4 / 3, aspect)) * 360 / Math.PI) : 54;
}

export function chaseView(ground, near) {
  // 驾驶内核负责弹簧、车身尺寸和碰撞响应。高速微微拉远，FOV 趋于平缓，减少频繁收放油门时的推拉。
  const cam = createCamera({
    fovCurve: [[0, 0], [20, .1], [63, .57], [100, .83], [170, 1]], fovGain: 16, fovSpring: [70, 1.2],
    distanceSpeed: 0, backCurve: [[0, 0], [25, .04], [85, .54], [160, 1]], backGain: .86,
    rollCurve: [[0, 0], [.12, .08], [.6, 1]], rollSpring: [130, .93],
    knockCurve: [[.65, 0], [2, .37], [5.4, 1]], knockSpring: [240, 1],
    knockWorld: [24, 1.45], knockCar: [16, 1], lookRate: 14,
  });
  const o = cam.options, pose = {}, tel = { vLat: 0 }, place = clearance(ground, near), at = {};
  const a = {}, b = {}, c = {}, eye = new Vector3(), aim = new Vector3(), up = new Vector3();
  let id = '', mode = '', start = 0, rear = false, distance = 0, height = 0, peek = 0;
  let headX = 0, headZ = 0, rewind = false, gain = 1, gaze = 0, pitch = 0;
  let altitude = 0, liftOffset = 0, handoff = false, pullback = 0;

  function inside(camera, car, ox, oy, dt, opt, snap, motion) {
    const t = car.core.tel, q = car.body.quaternion, k = snap ? 1 : 1 - Math.exp(-dt * 7);
    headX = mix(headX, clamp((t.ax || 0) / 14, -1, 1) * motion, k);
    headZ = mix(headZ, clamp((t.az || 0) / 12, -1, 1) * motion, k);
    // 局部 +X 指向车身左侧。右摇杆与拖动的正方向是右、下，和车头视角一致。
    const target = (opt.look || 0) + (opt.turn || 0) + peek * .4;
    gaze += wrap(target - gaze) * (snap ? 1 : 1 - Math.exp(-dt * (target ? 17 : 9)));
    pitch = mix(pitch, -(opt.tilt || 0) - .035, snap ? 1 : 1 - Math.exp(-dt * 12));
    const yaw = gaze + (rear ? Math.PI : 0);
    const seat = seats[id];
    eye.set(car.eye[0] + headX * .032, car.eye[1] + car.eyeLift + (seat?.rise || 0),
      car.eye[2] - (seat?.back || 0) - headZ * .03).applyQuaternion(q);
    aim.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(q);
    camera.position.set(car.x - ox, car.h + car.lift, oy - car.y).add(eye);
    camera.up.copy(up.set(0, 1, 0).applyQuaternion(q));
    camera.up.lerp(up.set(0, 1, 0), .54 - .28 * motion).normalize();
    camera.lookAt(aim.add(camera.position));
    return cockpitFov(id, camera.aspect) + (opt.fov || 0) * .5 + (opt.wide || 0);
  }
  return {
    step(core) {
      if (o.shake > 0 && !rewind) cam.step(core.tel, core.spec.mass);
    },
    /** 每帧写 camera，返回纵向视角。route 可为赛道或导航，倒带没有本帧的动力学读数。 */
    update(camera, car, ox, oy, dt, opt) {
      const spec = car.core.spec, t = car.core.tel, close = opt.mode === 'near';
      const resumed = rewind && !opt.rewind;
      const snap = (opt.snap && !resumed) || id !== car.id || mode !== opt.mode || rear !== !!opt.rear;
      if (id !== car.id) {
        id = car.id;
        cam.fit(spec);
        distance = o.distance;
        height = Math.max(o.height, spec.size[1] * 1.05);
      }
      mode = opt.mode;
      rear = !!opt.rear;
      rewind = !!opt.rewind;
      gain = rewind ? 0 : snap ? 1 : mix(gain, 1, 1 - Math.exp(-dt * 6));
      const feel = clamp(opt.shake ?? 1, 0, 1), motion = feel * gain;
      const locked = rear || opt.count || opt.turn || opt.aim || Math.abs(opt.look || 0) > .02;
      const want = locked ? 0 : preview(car, opt.route, a, b, c) * gain;
      peek = mix(peek, want, snap ? 1 : 1 - Math.exp(-dt * (locked ? 10 : 5.5)));
      o.shake = motion * .56;
      // 内核把角速度与侧向冲量独立于震屏处理，三者都服从同一个晃动滑块。
      o.knockWorld[0] = 24 * motion; o.knockWorld[1] = 1.45 * motion;
      o.knockCar[0] = 16 * motion; o.knockCar[1] = motion;
      if (mode === 'cockpit') return inside(camera, car, ox, oy, dt, opt, snap, motion);
      if (snap) cam.reset();
      cam.mode = mode === 'hood' && !rear ? 'hood' : 'chase';
      // 侧滑时视野跟随地速。倒放不使用已经过期的轮胎读数。
      tel.vLat = rewind ? (car.vy || 0) * Math.sin(car.heading) - (car.vx || 0) * Math.cos(car.heading) : t.vLat || 0;
      const speed = Math.hypot(car.speed, tel.vLat);
      const pace = ramp(3, 21, speed), forward = ramp(-.18, .42, car.speed / Math.max(1, speed));
      const fast = pace * forward;
      start = mix(start, opt.count ? 1 : 0, snap ? 1 : 1 - Math.exp(-dt * 2.6));
      o.distance = (rear ? 6 : (close ? distance * .74 : distance) * (opt.far || 1)) + start * 3.6;
      o.height = (rear ? 1.9 : close ? height * .86 : height + (opt.high ? .6 : 0)) + start * 2.2;
      o.lookHeight = .7;
      if (cam.mode === 'chase' && camera.aspect >= 1) {
        // 预留半幅视野的 94% 给车尾，低速最多再俯视半幅的 62%。
        // 车高或镜头太近时再补距离，保留用户调节远近的余量。
        const lens = (o.fov + (opt.wide || 0)) * Math.PI / 360;
        const z = o.height + spec.cgHeight + car.lift - .12, half = spec.size[2] * .5;
        const min = half + z / Math.tan(1.56 * lens);
        o.distance += Math.max(0, min - o.distance) * .88;
        const down = Math.min(lens * .62, Math.atan2(z, o.distance - half) - lens * .94);
        const focus = o.height - Math.tan(down) * (o.distance + o.lookAhead);
        o.lookHeight = mix(Math.min(.7, focus), .7, ramp(4, 34, speed));
      }
      // 大角度侧滑和腾空给车身留白。收回比拉远慢，避免轮胎刚落地就推镜。
      const drift = ramp(.14, .63, Math.abs(t.beta || 0)) * fast;
      const airborne = ramp(.08, .38, t.airTime || 0);
      const space = rear ? 0 : motion * Math.max(.36 * drift, .62 * airborne);
      pullback = mix(pullback, space, snap ? 1 : 1 - Math.exp(-dt * (space > pullback ? 5 : 3)));
      o.distance += pullback;
      o.lookRate = response(14, dt);
      o.lookBack = response(9 - pace * 3, dt);
      o.follow = response(8.5 - pace * 3.2, dt);
      o.slip = .53 * fast;
      o.lead = .05 + .135 * fast;
      o.leadMost = .06 + fast * .12;
      o.pull = .033 * motion;
      o.rollGain = .8 * motion;
      o.fovGain = 9 + 7 * feel;
      const q = car.body.quaternion;
      Object.assign(pose, { x: car.x - OX, y: car.h + car.lift + spec.cgHeight, z: OY - car.y, qx: q.x, qy: q.y, qz: q.z, qw: q.w });
      // 车速低、倒车和倒带时不跟随轮滑；否则滑移角在零速两侧跳变会把镜头甩出去。
      tel.heading = Math.PI - car.heading + (rear ? Math.PI : 0) - peek;
      tel.speed = car.speed;
      tel.beta = rear ? 0 : clamp(t.beta || 0, -.7, .7) * gain;
      tel.yawRate = rear ? 0 : (t.yawRate || 0) * gain * ramp(1, 7, speed) * forward;
      tel.az = rear ? 0 : t.az || 0;
      const turn = (opt.look || 0) + (opt.turn || 0) + (cam.mode === 'hood' ? peek * .4 : 0);
      // 环顾叠加赛事取景可能跨过正后方，包角会在一帧内从右极限甩到左极限。
      cam.look(clamp(turn, -Math.PI, Math.PI), -(opt.tilt || 0));
      cam.update(dt, pose, tel, camera.aspect, car.core.wheels);
      const P = cam.position, G = cam.target;
      at.x = P[0] + OX;
      at.y = OY - P[2];
      // 内核的高度跟随使用绝对海拔。倒带时车每帧沿坡反向快移，若把这当成真实的
      // 上下跳动，镜头会在按下和松开时猛抬头。按相同的跟随系数扣除播放速度带来的
      // 高差，保留车在正常行驶时的垂直速度。松手后的首个插值帧也要覆盖。
      if (snap || cam.mode !== 'chase') liftOffset = 0;
      else if (dt > 0 && (rewind || resumed || handoff || liftOffset)) {
        const extra = rewind || resumed || handoff ? car.h - altitude - (car.vz || 0) * dt : 0;
        liftOffset = (liftOffset + extra) * (1 - Math.min(1, dt * o.lift));
        if (Math.abs(liftOffset) < .00001) liftOffset = 0;
      }
      handoff = resumed;
      altitude = car.h;
      at.z = P[1] + liftOffset;
      const lensFov = cam.fov + (opt.fov || 0) + (opt.wide || 0);
      if (cam.mode === 'chase') {
        const edge = camera.near * camera.aspect * Math.tan(lensFov * Math.PI / 360);
        place(car, at, dt, snap, clamp(edge, .2, .9));
      }
      camera.position.set(at.x - ox, at.z, oy - at.y);
      camera.up.set(cam.up[0], cam.up[1], cam.up[2]);
      if (cam.mode === 'hood') camera.up.lerp(up.set(0, 1, 0), .54 - .28 * motion).normalize();
      let lookY = G[1] + (opt.aim || 0);
      if (cam.mode === 'chase' && !opt.aim) {
        const d = Math.hypot(at.x - car.x, at.y - car.y);
        const before = Math.hypot(P[0] - pose.x, P[2] - pose.z);
        if (d < before - .02) {
          // 贴墙收镜时，不让车身中心掉出画面。机位越近，取景越靠近车顶。
          const angle = Math.atan2(at.z - car.h - car.lift - spec.size[1] * .5, d);
          const floor = angle - (cam.fov + (opt.wide || 0)) * Math.PI / 360 * .6;
          const bound = at.z - Math.tan(floor) * Math.hypot(G[0] + OX - at.x, G[2] - OY + at.y);
          lookY = mix(lookY, Math.min(lookY, bound), ramp(0, .26, 1 - d / before));
        }
      }
      camera.lookAt(G[0] + OX - ox, lookY, G[2] - OY + oy);
      return lensFov;
    },
  };
}
