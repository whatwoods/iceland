// 演出镜头：赛前扫赛道、冲线绕车、提新车、开场。每个镜头是 (秒) → 机位和注视点，这里负责避地面和切回追车镜头。
import { Quaternion, Vector3 } from 'three';
import { coursePoint } from '../game/course.js';
import garage from '../generated/garage.js';
import { clearance } from './clearance.js';
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const rad = Math.PI / 180;
const ease = (t) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
const mix = (a, b, t) => a + (b - a) * t;

/** 绕着车转：bearing 相对车头，度。 */
export function around(car, {
  bearing = 150, sweep = 24, near = 6.4, height = 1.1, look = 0.8, fov = 42, seconds = 5, side = 0,
  finish = false, rank = 1, success = true, shake = 1, opening = false, holdAngle = false,
}) {
  const win = success && rank === 1;
  return {
    seconds, fov, track: car, enter: finish ? .78 : 0,
    at(t, out, aspect = 16 / 9) {
      const c = car(), size = c.core?.spec?.size, high = size?.[1] || 1.5, long = size?.[2] || 4.4;
      let angle = bearing + sweep * (holdAngle ? ease(t / seconds) : t / seconds);
      let radius = near, lift = height, target = look, across = side;
      // 绕车用车身外接圆固定整段的最小拍摄距离。把让给领奖文字的偏心角也算进去，
      // 避免平板上切掉车头。整圈不按当前方位拉焦。
      if (!opening && !holdAngle) {
        const tan = Math.tan(fov * rad / 2) * .92, half = Math.atan(tan * aspect);
        // 碰撞宽度不含后视镜，构图用完整车宽。
        const body = Math.hypot(garage[c.id]?.width || size?.[0] || 1.9, long) * .5;
        const yawScale = Math.hypot(1, side / near);
        radius = Math.max(radius, (body * yawScale + Math.abs(side) * Math.cos(half)) / Math.sin(half));
        if (!finish) {
          const raise = Math.max(0, high * .46 - lift);
          lift += raise;
          target += raise;
          radius = Math.max(radius, yawScale * (body + Math.max(target, high - target) / tan));
        }
      }
      if (finish) {
        // 冲线先稳住车尾，冠军让到侧前方，其他名次留在后侧。结算页停住，不绕车转个没完。
        const k = ease(t / (win ? 4.5 : 3.7)), amount = .45 + .55 * shake;
        angle = 152 - k * (win ? 104 : 26) * amount;
        radius = Math.max(radius, long * 1.25) + (1 - k) * .65;
        lift = mix(high * .85 + .55, Math.max(height, high * (win ? .49 : .73)), k);
        target = Math.max(look, high * .42);
        across *= ease(t / 2.8);
        out.fov = mix(51, fov, k);
      } else if (opening) {
        // 交车之前先让出前方的路。最后的机位与驾驶内核按同一个车身尺寸取景。
        const k = ease((t / seconds - .13) / .87);
        angle = mix(bearing, 180, k);
        radius = mix(Math.max(near, long * 1.25), 6.4 * (.4 + .6 * long / 4.4), k);
        lift = mix(Math.max(height, high * .58), high * 1.2 + .82, k);
        target = mix(Math.max(look, high * .48), high * .67 + .53, k);
        out.fov = mix(fov, 58, k);
      }
      const a = c.heading + angle * rad;
      out.eye.set(c.x + Math.sin(a) * radius, c.y + Math.cos(a) * radius, c.h + lift);
      out.aim.set(c.x + Math.cos(a) * across, c.y - Math.sin(a) * across, c.h + target);
    },
  };
}
/** 赛前：先从高处顺赛道落到车阵，再贴着车阵低飞，最后停在自己车旁。 */
export function gridShots(race, car, ground) {
  // 追车时对手已经先走了，只拍还在线上的。
  const here = race.grid.filter((d) => d.meters < 120).map((d) => d.meters), q = {}, r = {}, first = Math.max(...here), last = Math.min(...here);
  const point = (m, side, lift, v) => { coursePoint(race.course, Math.max(0, m), q); const x = q.x + q.uy * side, y = q.y - q.ux * side; v.set(x, y, ground.contact(x, y).h + lift); };
  return [
    {
      seconds: 4.2, fov: 50,
      at(t, o) {
        const k = ease(t / 4.2);
        point(first + mix(150, 24, k), mix(10, -5, k), mix(26, 2.6, k), o.eye);
        point(mix(first + 20, (first + last) / 2, k), 0, 1, o.aim);
      },
    },
    ...(here.length > 1 ? [{
      seconds: 4.4, fov: 34,
      at(t, o) {
        const m = mix(first + 9, last + 5, t / 4.4);
        point(m, 6.2, 0.75, o.eye);
        coursePoint(race.course, Math.max(0, m - 5), r);
        o.aim.set(r.x - r.uy * 1.2, r.y + r.ux * 1.2, ground.contact(r.x, r.y).h + 0.85);
      },
    }] : []),
    around(car, { bearing: 128, sweep: 31, near: 6.3, height: 1.48, look: 1, fov: 46, seconds: 6, side: .7, holdAngle: true }),
  ];
}

/** 在车的局部坐标里接镜头。车在跑，上一镜的机位也随车平移和转向；绕车走圆弧，不从车身穿过。 */
function transition(ground, near) {
  const start = new Vector3(), end = new Vector3(), up = new Vector3(0, 1, 0);
  const turn = new Quaternion(), rot = new Quaternion(), eye = {}, clear = clearance(ground, near);
  let track = null, heading = 0, fov = 50, time = 0, duration = 0;
  return {
    begin(camera, actor, seconds, ox, oy, pose = null) {
      start.copy(camera.position);
      turn.copy(camera.quaternion);
      track = actor;
      fov = camera.fov;
      duration = seconds;
      time = 0;
      if (track) {
        const c = pose || track();
        start.x -= c.x - ox;
        start.y -= c.h;
        start.z -= oy - c.y;
        heading = c.heading;
        // 座舱切外景只能切镜，不要从车内穿出。
        if (Math.hypot(start.x, start.z) < 1.8) duration = 0;
      }
    },
    shift(dx, dz) {
      if (!track) { start.x += dx; start.z += dz; }
    },
    stop() { duration = 0; track = null; },
    blend(camera, view, dt, ox, oy) {
      if (time >= duration) return view;
      const first = !time;
      time += dt;
      const k = ease(time / duration);
      end.copy(camera.position);
      if (track) {
        const c = track(), dx = end.x + ox - c.x, dz = end.z - oy + c.y;
        const delta = wrap(c.heading - heading), a = Math.atan2(start.x, -start.z) + delta;
        const b = a + k * wrap(Math.atan2(dx, -dz) - a);
        const r = mix(Math.hypot(start.x, start.z), Math.hypot(dx, dz), k);
        eye.x = c.x + Math.sin(b) * r;
        eye.y = c.y + Math.cos(b) * r;
        eye.z = mix(c.h + start.y, end.y, k);
        clear(c, eye, dt, first);
        camera.position.set(eye.x - ox, eye.z, oy - eye.y);
        rot.setFromAxisAngle(up, -delta).multiply(turn);
      } else {
        camera.position.lerpVectors(start, end, k);
        camera.position.y = Math.max(camera.position.y, ground.height(camera.position.x + ox, oy - camera.position.z) + .55);
        rot.copy(turn);
      }
      camera.quaternion.copy(rot.slerp(camera.quaternion, k));
      return mix(fov, view, k);
    },
  };
}

export function director(ground, near) {
  const out = { eye: new Vector3(), aim: new Vector3(), fov: 50 };
  const clear = clearance(ground, near), move = transition(ground, near), last = {};
  let displayed = false;
  let shots = null, i = 0, t = 0, done = null, cut = true, holding = true, lastX = 0, lastY = 0;
  return {
    get on() { return !!shots; },
    get cut() { const c = cut; cut = false; return c; },
    play(list, { hold = true, then = null } = {}) {
      shots = list;
      i = t = 0;
      done = then;
      cut = true;
      displayed = false;
      holding = hold;
      move.stop();
    },
    /** 收镜。then 回调执行时镜头还在，允许自动交车走同一条路径。 */
    release(camera, seconds = .9) {
      if (!shots) return;
      // 用上一帧拍到的车位。高速时，两次绘制之间车已经往前走了一截。
      if (displayed) move.begin(camera, shots[i].track, seconds, lastX, lastY, last);
      else move.stop();
      shots = done = null;
    },
    stop() { shots = done = null; move.stop(); },
    shift(dx, dz) {
      lastX -= dx;
      lastY += dz;
      move.shift(dx, dz);
    },
    frame(camera, ox, oy, dt) {
      lastX = ox;
      lastY = oy;
      if (!shots) return 0;
      if (!displayed && shots[i].enter) move.begin(camera, shots[i].track, shots[i].enter, ox, oy);
      t += dt;
      if (t >= shots[i].seconds) {
        if (i < shots.length - 1) {
          t -= shots[i].seconds;
          i++;
          cut = true;
        } else {
          const f = done, current = shots;
          done = null;
          f?.();
          if (shots === current && !holding) shots = null;
          if (!shots) return 0;
        }
      }
      const s = shots[i];
      out.fov = s.fov;
      s.at(t, out, camera.aspect);
      if (s.track) {
        const c = s.track();
        last.x = c.x;
        last.y = c.y;
        last.h = c.h;
        last.heading = c.heading;
        clear(c, out.eye, dt, cut);
      } else out.eye.z = Math.max(out.eye.z, ground.contact(out.eye.x, out.eye.y).h + .45, ground.height(out.eye.x, out.eye.y) + .45);
      camera.up.set(0, 1, 0);
      camera.position.set(out.eye.x - ox, out.eye.z, oy - out.eye.y);
      camera.lookAt(out.aim.x - ox, out.aim.z, oy - out.aim.y);
      displayed = true;
      return move.blend(camera, out.fov, dt, ox, oy);
    },
    blend(camera, view, dt) { return move.blend(camera, view, dt, lastX, lastY); },
  };
}
