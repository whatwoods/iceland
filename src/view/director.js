// 演出镜头：赛前扫赛道、冲线绕车、提新车、开场。每个镜头是 (秒) → 机位和注视点，这里负责避地面和切回追车镜头。
import { Quaternion, Vector3 } from 'three';
import { coursePoint } from '../game/course.js';
const ease = (t) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
const mix = (a, b, t) => a + (b - a) * t;

/** 绕着车转：bearing 相对车头，度。 */
export function around(car, { bearing = 150, sweep = 24, near = 6.4, height = 1.1, look = 0.8, fov = 42, seconds = 5, side = 0 }) {
  return {
    seconds, fov,
    at(t, out) {
      const a = car().heading + ((bearing + sweep * t / seconds) * Math.PI) / 180, c = car();
      out.eye.set(c.x + Math.sin(a) * near, c.y + Math.cos(a) * near, c.h + height);
      out.aim.set(c.x + Math.cos(a) * side, c.y - Math.sin(a) * side, c.h + look);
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
    around(car, { bearing: 24, sweep: 30, near: 5.4, height: 0.85, look: 0.75, fov: 40, seconds: 60 / 5, side: -1.1 }),
  ];
}
export function director(ground) {
  const out = { eye: new Vector3(), aim: new Vector3() }, from = new Vector3(), turn = new Quaternion(), mine = new Quaternion(), pos = new Vector3();
  let shots = null, i = 0, t = 0, back = 0, length = 1, done = null, fov = 50, cut = true;
  return {
    get on() { return !!shots; },
    get cut() { const c = cut; cut = false; return c; },
    /** loop：最后一个镜头停住不走。then：放完时调用。 */
    play(list, { hold = true, then = null } = {}) {
      shots = list; i = t = 0; back = 0; done = then; cut = true;
      shots.hold = hold;
    },
    /** 收：用 seconds 秒滑回追车镜头。 */
    release(camera, seconds = 0.9) {
      if (!shots) return;
      shots = done = null;
      back = length = seconds;
      from.copy(camera.position);
      turn.copy(camera.quaternion);
      fov = camera.fov;
    },
    stop() { shots = done = null; back = 0; },
    shift(dx, dz) { from.x += dx; from.z += dz; },
    /** 演出中写相机并返回视角；没在演出返回 0。 */
    frame(camera, ox, oy, dt) {
      if (!shots) return 0;
      t += dt;
      if (t > shots[i].seconds) {
        if (i < shots.length - 1) { t = 0; i++; cut = true; }
        else if (!shots.hold) { const f = done; shots = done = null; f?.(); return 0; }
        else if (done) { const f = done; done = null; f(); if (!shots) return 0; }
      }
      const s = shots[i];
      s.at(shots.hold && i === shots.length - 1 ? t : Math.min(t, s.seconds), out);
      out.eye.z = Math.max(out.eye.z, ground.contact(out.eye.x, out.eye.y).h + 0.45, ground.height(out.eye.x, out.eye.y) + 0.45);
      camera.up.set(0, 1, 0);
      camera.position.set(out.eye.x - ox, out.eye.z, oy - out.eye.y);
      camera.lookAt(out.aim.x - ox, out.aim.z, oy - out.aim.y);
      return s.fov;
    },
    /** 追车镜头写完后调用：还在回程就按比例混。 */
    blend(camera, view, dt) {
      if (back <= 0) return view;
      back -= dt;
      const k = ease(1 - back / length);
      camera.position.copy(pos.lerpVectors(from, camera.position, k));
      camera.quaternion.copy(mine.slerpQuaternions(turn, camera.quaternion, k));
      return mix(fov, view, k);
    },
  };
}
