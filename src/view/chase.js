// 追车镜头：内核的 fh6 镜头，加上房屋、地标和坡的避让，以及后视。
import { Vector3 } from 'three';
import { createCamera } from '../core/kit/camera.js';
import { OX, OY } from '../drive/terrain.js';
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** 从车到机位的线段先碰到哪里：0..1，1 表示没挡住。房屋是转过的盒子，地标是圆柱。 */
export function boom(ax, ay, bx, by, solids, marks, pad = 0.35) {
  const dx = bx - ax, dy = by - ay;
  let t = 1;
  for (const [cx, cy, w, h, angle] of solids) {
    if (Math.abs(ax - cx) > w + h + 12 || Math.abs(ay - cy) > w + h + 12) continue;
    const c = Math.cos(angle), s = Math.sin(angle);
    let lo = 0, hi = 1;
    for (const [p, d, e] of [
      [(ax - cx) * c + (ay - cy) * s, dx * c + dy * s, w * 0.46 + pad],
      [-(ax - cx) * s + (ay - cy) * c, -dx * s + dy * c, h * 0.46 + pad],
    ]) {
      if (Math.abs(d) < 1e-6) {
        if (Math.abs(p) > e) hi = -1;
        continue;
      }
      const a = (-e - p) / d, b = (e - p) / d;
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
    }
    if (lo < hi && lo < t) t = lo;
  }
  const q = dx * dx + dy * dy || 1;
  for (const [mx, my, r] of marks) {
    const px = ax - mx, py = ay - my, b = (px * dx + py * dy) / q, d = b * b - (px * px + py * py - r * r) / q;
    const h = -b - Math.sqrt(Math.max(0, d));
    if (d > 0 && h > 0 && h < t) t = h;
  }
  return t;
}
/** ground 高程；near(x, y) 返回 [房屋, 地标圆柱]，每走 48 m 问一次。 */
export function chaseView(ground, near) {
  const cam = createCamera({ profile: 'fh6' }), o = cam.options, pose = {}, tel = { contacts: [], vLat: 0, hit: 0, impact: 0 };
  let id = '', keep = 1, start = 0, rear = false, hood = false, qx = Infinity, qy = 0, solids = [], marks = [], distance = 0, height = 0;
  // 舱内：眼睛钉在车身上，头随加速度轻微后仰、侧倾；看后面就转过头去。
  const eye = new Vector3(), aim = new Vector3(), up = new Vector3(), head = [0, 0];
  function inside(camera, car, ox, oy, dt, opt) {
    id = '';
    const t = car.core.tel, q = car.body.quaternion, k = opt.snap ? 1 : 1 - Math.exp(-dt * 7);
    head[0] += (Math.max(-1, Math.min(1, (t.ax || 0) / 14)) - head[0]) * k;
    head[1] += (Math.max(-1, Math.min(1, (t.az || 0) / 12)) - head[1]) * k;
    const yaw = wrap((opt.look || 0) + (opt.turn || 0) + (opt.rear ? Math.PI : 0)), tilt = (opt.tilt || 0) - .035;
    eye.set(car.eye[0] + head[0] * .035, car.eye[1] + car.eyeLift, car.eye[2] - head[1] * .03).applyQuaternion(q);
    aim.set(Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt)).applyQuaternion(q);
    camera.position.set(car.x - ox, car.h + car.lift, oy - car.y).add(eye);
    camera.up.copy(up.set(0, 1, 0).applyQuaternion(q));
    camera.lookAt(aim.add(camera.position));
    return 54 + (opt.fov || 0) * .5 + (opt.wide || 0);
  }
  return {
    /** 每个物理步：把撞击交给镜头。 */
    step(core) { cam.step(core.tel, core.spec.mass); },
    /** 写 camera 的位置、朝向和视角。opt：mode、look、tilt、rear、count、high、fov、turn、aim、snap */
    update(camera, car, ox, oy, dt, opt) {
      const spec = car.core.spec;
      if (opt.mode === 'cockpit') return inside(camera, car, ox, oy, dt, opt);
      if (id !== car.id) {
        id = car.id;
        cam.fit(spec);
        // 面包车、皮卡这类高车看得过车顶。
        o.height = Math.max(o.height, spec.size[1] * 1.05);
        distance = o.distance;
        height = o.height;
      }
      const t = car.core.tel, close = opt.mode === 'near';
      start += ((opt.count ? 1 : 0) - start) * (opt.snap ? 1 : Math.min(1, dt * 2));
      if (opt.snap || rear !== !!opt.rear || hood !== (opt.mode === 'hood')) cam.reset();
      rear = !!opt.rear;
      hood = opt.mode === 'hood';
      cam.mode = hood && !rear ? 'hood' : 'chase';
      o.distance = (rear ? 6 : (close ? distance * .74 : distance) * (opt.far || 1)) + start * 3.6;
      o.shake = opt.shake ?? 1;
      o.height = (rear ? 1.9 : close ? height * .86 : height + (opt.high ? .6 : 0)) + start * 2.2;
      const q = car.body.quaternion;
      Object.assign(pose, { x: car.x - OX, y: car.h + car.lift + spec.cgHeight, z: OY - car.y, qx: q.x, qy: q.y, qz: q.z, qw: q.w });
      const back = rear ? Math.PI : 0;
      Object.assign(tel, t, { heading: Math.PI - car.heading + back, speed: car.speed, vLat: 0, contacts: tel.contacts, hit: 0, impact: 0 });
      if (rear) tel.beta = tel.yawRate = tel.az = 0;
      // 倒车时不按滑移角转镜头。
      if (t.speed < 4) tel.beta = 0;
      cam.look(wrap((opt.look || 0) + (opt.turn || 0)), -(opt.tilt || 0));
      cam.update(dt, pose, tel, camera.aspect, car.core.wheels);
      const P = cam.position, G = cam.target;
      let px = P[0] + OX, py = OY - P[2], ph = P[1];
      if (cam.mode === 'chase') {
        if (Math.hypot(car.x - qx, car.y - qy) > 48) {
          qx = car.x; qy = car.y;
          [solids, marks] = near(qx, qy);
        }
        const len = Math.hypot(px - car.x, py - car.y);
        const free = Math.min(1, boom(car.x, car.y, px, py, solids, marks) + .001);
        const want = free < 1 ? Math.max(.12, free - .25 / len) : 1;
        keep += (want - keep) * (opt.snap ? 1 : 1 - Math.exp(-dt * (want < keep ? 18 : 2.5)));
        // 太近就停下来往上抬，免得贴在车尾上。
        const flat = Math.max(Math.min(len, 2.7), len * keep), short = Math.max(0, flat - len * keep);
        const k = short > 0 ? Math.max(keep, .12) : keep;
        px = car.x + (px - car.x) * k;
        py = car.y + (py - car.y) * k;
        ph += Math.min(4, short * 1.1);
        let rise = 0;
        for (const s of [.35, .65, 1])
          rise = Math.max(rise, (ground.height(car.x + (px - car.x) * s, car.y + (py - car.y) * s) + .6 - (car.h + 1.1 + (ph - car.h - 1.1) * s)) / s);
        ph += Math.min(6, rise);
      } else keep = 1;
      camera.position.set(px - ox, ph, oy - py);
      camera.up.set(cam.up[0], cam.up[1], cam.up[2]);
      camera.lookAt(G[0] + OX - ox, G[1] + (opt.aim || 0), G[2] - OY + oy);
      return cam.fov + (opt.fov || 0) + (opt.wide || 0);
    },
  };
}
