// The camera for a driving game, as plain numbers: nothing here knows the renderer.
// Each frame it writes position, target, up and fov, and the game copies them over:
//
//   const cam = createCamera({ ground });
//   cam.step(car.tel);                              // every physics step: knocks last one step
//   cam.update(dt, pose, car.tel, camera.aspect);   // every frame, with car.pose()
//   camera.position.fromArray(cam.position); camera.up.fromArray(cam.up);
//   camera.lookAt(cam.target[0], cam.target[1], cam.target[2]);
//   camera.fov = cam.fov; camera.updateProjectionMatrix();
//
// chase  behind the way the car is going more than the way it points, so a slide
//        shows as the car turning in the frame; further back and wider with speed;
//        looks into the corner; falls back under power and closes up under braking;
//        lets the car rise and drop in the frame over a jump; shakes on a knock
// hood   fixed to the body
// cockpit  at the driver's eye (setEye), fixed to the body: for a car with a cabin
// top    straight down, north up
//
// look(yaw, pitch) turns the view from where the mode points it (rad, right and up +):
// the chase camera swings round the car, the hood and cockpit views turn the head.
// It eases there, and back when given 0, 0. cam.modes is what next() steps through.
//
// createCamera({ profile: 'fh6' }) swaps the chase camera's speed widening and pull-back
// for the curves in FH6's follow camera file, and adds its body-roll tilt and the
// sideways kick on a knock (CAMERA_PROFILES.fh6). Pass the car's mass to step() for the kick.

export const CAMERA = {
  distance: 6.4, // m behind the car, standing
  height: 1.9, // m above its centre of mass
  lookAhead: 3, // m ahead of the car the camera looks at
  lookHeight: 0.7,
  distanceSpeed: 0.07, // m further back per m/s
  fov: 58, // degrees, standing
  fovSpeed: 0.2, // degrees wider per m/s
  fovMost: 16,
  follow: 5, // 1/s the camera swings round behind the car at
  slip: 0.6, // 0 behind the nose, 1 behind the way the car is going
  lead: 0.3, // s of the car's turning the camera looks ahead by
  leadMost: 0.25, // rad
  pull: 0.035, // m back per m/s^2 of acceleration, forward under braking
  lift: 7, // 1/s the camera follows the car's height at
  clear: 0.8, // m kept above the ground (needs options.ground)
  shake: 1, // 0 turns the shake off
  tall: 1.7, // further back by this on a screen taller than wide
  hood: [0, 0.72, 0.4], // m from the centre of mass: left, up, forward
  hoodFov: 70,
  cockpit: [0, 0.6, 0], // m from the centre of mass: left, up, forward (setEye)
  cockpitFov: 62,
  lookRate: 14, // 1/s the view turns to where look() asks
  lookBack: 4, // 1/s it comes back when let go
  top: 46, // m up
  topFov: 50,
};

export const MODES = ['chase', 'hood', 'top'];

/**
 * Other sets of numbers for the chase camera, over CAMERA.
 *
 * fh6: the layers FH6's Gameplay_FollowCam_001.xml (media/Cinematics.zip) has switched on,
 * read on the PC (horizon-dynamics research/FEEL-FOLLOW-CAMERA-ASSET.md); the file is not
 * in this repository. What the file gives is the curves, their gains and the spring
 * constants. What it does not: the base follow, the final field of view, how the springs
 * are integrated. So the rest of this camera is unchanged, the springs are read as
 * stiffness (1/s²) and damping ratio, the yaw and roll in degrees, and which way a tilt
 * or a kick goes is our choice.
 */
export const CAMERA_PROFILES = {
  fh6: {
    fov: 58, // the player setting for the high chase camera (low: 48.5)
    fovSpeed: 0,
    // layer 13 SpeedMPH → FOV, five points, 22 (Param.x) at the top, sprung K 80, damping 2
    fovCurve: [[0, 0], [20, 0.08], [70, 0.51], [145, 0.59], [190, 1]],
    fovGain: 22,
    fovMost: 22,
    fovSpring: [80, 2],
    distanceSpeed: 0,
    // layer 16 SpeedMPH → car-space offset, z −0.5, not sprung
    backCurve: [[0.01, 0], [25.64, 0], [83.01, 0.25], [190.06, 0.9], [240, 1]],
    backGain: 0.5,
    // layer 67 lateral suspension bias (±0.6) → roll, mirrored, 1.2 at the top, K 200, damping 0.85
    rollCurve: [[0, 0], [0.25, 0], [0.6, 1]],
    rollGain: 1.2,
    rollSpring: [200, 0.85],
    // layers 74/76/84/86: sideways knock (m/s) → yaw and sideways kicks; K 400, damping 0.85.
    // World and car knocks share the curve; their gains differ.
    knockCurve: [[0.5, 0], [1.25, 0.2], [2.5, 0.55], [3.75, 0.9], [5, 1]],
    knockWorld: [50, 2.5], // yaw (°/s), sideways (m/s) at the top of the curve
    knockCar: [37.5, 1.875],
    knockSpring: [400, 0.85],
  },
};

/** y on a piecewise-linear curve of [x, y] points, held flat past its ends. */
export function curveAt(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (x <= x1) { const [x0, y0] = points[i - 1]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  }
  return points[points.length - 1][1];
}

// A damped spring toward a target: s = { x, v }; k stiffness (1/s²), z damping ratio.
function spring(s, target, k, z, dt) {
  const n = Math.ceil(dt * Math.sqrt(k) / 0.25), h = dt / n, c = 2 * z * Math.sqrt(k);
  for (let i = 0; i < n; i++) { s.v += (k * (target - s.x) - c * s.v) * h; s.x += s.v * h; }
}
const MPH = 2.2369363;

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** @param {object} [options] over CAMERA; ground: the car's ground, so the camera stays out of hillsides */
export function createCamera(options = {}) {
  const o = Object.assign({}, CAMERA, options.profile ? CAMERA_PROFILES[options.profile] : null, options);
  if (options.profile && !CAMERA_PROFILES[options.profile]) throw new Error(`no camera profile ${options.profile}`);
  // sprung extras of a profile: field of view, roll, and the yaw and sideways kick
  const surge = { x: 0, v: 0 };
  const fovS = { x: o.fov, v: 0 }, rollS = { x: 0, v: 0 }, yawS = { x: 0, v: 0 }, sideS = { x: 0, v: 0 };
  const gs = { h: 0, nx: 0, ny: 1, nz: 0, surface: 0 };
  const st = { yaw: 0, y: 0, pull: 0, fov: o.fov, shake: 0, knock: 0, time: 0, fresh: true, x: 0, z: 0 };
  const look = { yaw: 0, pitch: 0, wantYaw: 0, wantPitch: 0 };
  // v rotated by the pose's quaternion, into out
  const rotate = (p, x, y, z, out) => {
    const { qx, qy, qz, qw } = p;
    const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
    out[0] = ix * qw - iw * qx - iy * qz + iz * qy;
    out[1] = iy * qw - iw * qy - iz * qx + ix * qz;
    out[2] = iz * qw - iw * qz - ix * qy + iy * qx;
    return out;
  };
  const fwd = [0, 0, 1], side = [1, 0, 0];

  const cam = {
    options: o,
    mode: 'chase',
    modes: o.modes || MODES,
    position: [0, o.height, -o.distance],
    target: [0, o.lookHeight, o.lookAhead],
    up: [0, 1, 0],
    fov: o.fov,
    next() { cam.mode = cam.modes[(cam.modes.indexOf(cam.mode) + 1) % cam.modes.length]; return cam.mode; },
    /** The driver's eye for the cockpit view: m from the centre of mass, [left, up, forward]. */
    setEye(eye) { o.cockpit = eye.slice(); },
    /** Turn the view by yaw (right +) and pitch (up +), rad; 0, 0 brings it back. */
    look(yaw, pitch) { look.wantYaw = yaw; look.wantPitch = pitch; },
    /** Sizes the chase and hood views to a car (its spec). */
    fit(spec) {
      const [, high, long] = spec.size;
      o.distance = CAMERA.distance * (0.4 + (0.6 * long) / 4.4);
      o.height = CAMERA.height * (0.4 + (0.6 * high) / 1.3);
      o.hood = [0, high - spec.cgHeight - 0.1, 0.4];
    },
    /** Straight to behind the car at the next update: after the car has been put somewhere else. */
    reset() { st.fresh = true; },
    /** Every physics step. mass: the car's, for a profile's sideways kick. */
    step(tel, mass) {
      st.knock = Math.max(st.knock, tel.hit / 6, tel.impact > 2 ? tel.impact / 10 : 0);
      for (const e of tel.contacts || []) {
        const forward = e.nx*Math.sin(tel.heading)+e.nz*Math.cos(tel.heading);
        surge.v = clamp(surge.v-forward*e.delta*.38*o.shake,-10,10);
      }
      if (!o.knockCurve || !mass) return;
      const cx = Math.cos(tel.heading), sx = -Math.sin(tel.heading); // the car's left, in world axes
      for (const [ix, iz, gain] of [[tel.worldImpulseX, tel.worldImpulseZ, o.knockWorld], [tel.carImpulseX, tel.carImpulseZ, o.knockCar]]) {
        const lat = ((ix || 0) * cx + (iz || 0) * sx) / mass;
        const k = Math.sign(lat) * curveAt(o.knockCurve, Math.abs(lat));
        if (!k) continue;
        yawS.v += k * gain[0] * (Math.PI / 180);
        sideS.v += k * gain[1];
      }
    },
    /** Every frame. pose: from car.pose(); aspect: width over height of the picture; wheels: car.wheels, for a profile's roll. */
    update(dt, pose, tel, aspect = 1.6, wheels) {
      const speed = Math.hypot(tel.speed, tel.vLat);
      st.time += dt;
      // carried far in one frame: it was moved, not driven
      if (Math.hypot(pose.x - st.x, pose.z - st.z) > 15 + speed * dt * 2) st.fresh = true;
      st.x = pose.x; st.z = pose.z;

      const aim = tel.heading + (speed > 4 ? tel.beta * o.slip : 0) + clamp(tel.yawRate * o.lead, -o.leadMost, o.leadMost);
      const want = pose.y + o.height * (aspect < 1 ? o.tall : 1);
      if (st.fresh) {
        Object.assign(st, { yaw: tel.heading, y: want, pull: 0, shake: 0, knock: 0, fresh: false });
        fovS.v = rollS.x = rollS.v = yawS.x = yawS.v = sideS.x = sideS.v = surge.x = surge.v = 0;
        fovS.x = o.fovCurve ? o.fov + o.fovGain * curveAt(o.fovCurve, speed * MPH) : o.fov;
      } else {
        st.yaw += turn(aim - st.yaw) * Math.min(1, dt * o.follow);
        st.y += (want - st.y) * Math.min(1, dt * o.lift);
        st.pull += (clamp(tel.az, -12, 12) * o.pull - st.pull) * Math.min(1, dt * 3);
      }
      const step = Math.min(dt, 1 / 20);
      if (o.fovCurve) spring(fovS, o.fov + o.fovGain * curveAt(o.fovCurve, speed * MPH), o.fovSpring[0], o.fovSpring[1], step);
      if (o.rollCurve && wheels) {
        // lateral load transfer: share of the load on the left wheels over the right
        let l = 0, r = 0;
        for (const w of wheels) { if (w.left) l += w.load; else r += w.load; }
        const bias = l + r > 0 ? clamp((l - r) / (l + r), -0.6, 0.6) : 0;
        spring(rollS, Math.sign(bias) * curveAt(o.rollCurve, Math.abs(bias)) * o.rollGain * (Math.PI / 180), o.rollSpring[0], o.rollSpring[1], step);
      }
      spring(surge, 0, 260, .7, step);
      if (o.knockCurve) { spring(yawS, 0, o.knockSpring[0], o.knockSpring[1], step); spring(sideS, 0, o.knockSpring[0], o.knockSpring[1], step); }
      if (look.wantYaw || look.wantPitch || look.yaw || look.pitch) {
        const k = Math.min(1, dt * (look.wantYaw || look.wantPitch ? o.lookRate : o.lookBack));
        look.yaw += (look.wantYaw - look.yaw) * k; look.pitch += (look.wantPitch - look.pitch) * k;
        if (!look.wantYaw && !look.wantPitch && Math.abs(look.yaw) + Math.abs(look.pitch) < 1e-3) look.yaw = look.pitch = 0;
      }
      st.shake = Math.min(1, Math.max(st.shake * Math.exp(-dt * 5), st.knock * o.shake));
      st.knock = 0;

      const P = cam.position, G = cam.target, U = cam.up;
      if (cam.mode === 'hood' || cam.mode === 'cockpit') {
        const eye = cam.mode === 'hood' ? o.hood : o.cockpit;
        rotate(pose, eye[0], eye[1], eye[2], P);
        P[0] += pose.x; P[1] += pose.y; P[2] += pose.z;
        if (look.yaw || look.pitch) {
          const c = Math.cos(look.pitch);
          rotate(pose, -Math.sin(look.yaw) * c, Math.sin(look.pitch) - 0.06, Math.cos(look.yaw) * c, fwd);
        } else rotate(pose, 0, -0.06, 1, fwd);
        G[0] = P[0] + fwd[0] * 10; G[1] = P[1] + fwd[1] * 10; G[2] = P[2] + fwd[2] * 10;
        rotate(pose, 0, 1, 0, U);
        cam.fov = cam.mode === 'hood' ? o.hoodFov + Math.min(8, speed * 0.1) : o.cockpitFov;
      } else if (cam.mode === 'top') {
        P[0] = pose.x; P[1] = pose.y + o.top; P[2] = pose.z;
        G[0] = pose.x; G[1] = pose.y; G[2] = pose.z;
        U[0] = 0; U[1] = 0; U[2] = 1;
        cam.fov = o.topFov;
      } else {
        const tall = aspect < 1 ? o.tall : 1;
        const far = o.backCurve ? o.backGain * curveAt(o.backCurve, speed * MPH) : 0;
        const back = Math.max(2, (o.distance + speed * o.distanceSpeed + far) * tall + st.pull - surge.x);
        const yaw = look.yaw ? st.yaw + yawS.x - look.yaw : st.yaw + yawS.x;
        const sy = Math.sin(yaw), cy = Math.cos(yaw);
        // looking up brings the camera down round the car, looking down lifts it
        const rise = look.pitch ? clamp(-look.pitch, -0.15, 0.9) : 0;
        const flat = rise ? back * Math.cos(rise) : back;
        P[0] = pose.x - sy * flat + cy * sideS.x; P[2] = pose.z - cy * flat - sy * sideS.x;
        let y = rise ? st.y + back * Math.sin(rise) : st.y;
        if (o.ground) {
          o.ground.sample(P[0], P[2], gs);
          if (y < gs.h + o.clear) { y = gs.h + o.clear; if (!rise) st.y = y; }
        }
        P[1] = y;
        G[0] = pose.x + sy * o.lookAhead; G[1] = pose.y + o.lookHeight - surge.x*.65; G[2] = pose.z + cy * o.lookAhead;
        // tilted by the roll: up leans toward the car's left by rollS.x
        const sr = Math.sin(rollS.x);
        U[0] = cy * sr; U[1] = Math.cos(rollS.x); U[2] = -sy * sr;
        cam.fov = o.fovCurve ? fovS.x : o.fov + Math.min(o.fovMost, speed * o.fovSpeed);
      }
      if (st.shake > 0.01 && cam.mode !== 'top') {
        // a few sines that never line up: jolts without a random number
        const a = st.shake * st.shake * 0.22, t = st.time;
        const sx = a * (Math.sin(t * 61) + 0.5 * Math.sin(t * 97 + 1.3)), sy = a * (Math.sin(t * 73 + 0.7) + 0.5 * Math.sin(t * 113));
        side[0] = Math.cos(st.yaw); side[2] = -Math.sin(st.yaw);
        P[0] += side[0] * sx; P[2] += side[2] * sx; P[1] += sy;
        G[0] += side[0] * sx * 0.4; G[2] += side[2] * sx * 0.4; G[1] += sy * 0.4;
      }
      return cam;
    },
  };
  return cam;
}
