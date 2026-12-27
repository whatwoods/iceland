import { tyreContact } from '../gt/tyre-contact.js';

// 材质编号与 drive/surfaces.js 一致。雪粉单独按积雪比例生成，裸冰不扬粉。
export const tones = [[.30, .29, .28], [.51, .47, .39], [.29, .27, .24], [.41, .40, .31], [.42, .38, .31], [.84, .89, .93], [.84, .89, .93]];
export const water = [.72, .79, .82], dustiness = [0, 1, .57, .16, .40, 0, 0];
const smoke = [.67, .68, .69], slush = [.64, .68, .71];
const unit = (x) => Math.min(1, Math.max(0, x));
const share = (p, id) => (p.surface === id ? 1 - p.mix : 0) + (p.other === id ? p.mix : 0);

// 一只轮子可同时压在两种地面。每轮每种扬起物独立累积，不会把前一段路的余量带给另一种材质。
export function tyrePlumes(put) {
  const left = new Float64Array(16), p = {};
  const reset = () => left.fill(0);
  function update(car, ox, oy, dt, density, wet) {
    for (let i = 0; i < 4; i++) {
      const slot = i * 4;
      if (!tyreContact(car, i, ox, oy, p) || p.depth > .02) {
        left.fill(0, slot, slot + 4);
        continue;
      }
      const speed = Math.hypot(p.vLong, p.vLat), dir = p.vLong < 0 ? -1 : 1;
      const trailing = (i >= 2) === (dir > 0);
      const slip = Math.max(Math.abs(p.spin) * .72, Math.abs(p.vLat));
      const slide = unit((slip - 1.8 - speed * .064) / (2.8 + speed * .14));
      const load = density * Math.sqrt(Math.min(1, p.load));
      const rear = (trailing ? .78 : .22) * load;
      const road = share(p, 0), snow = share(p, 5);
      const loose = dustiness[p.surface] * (1 - p.mix) + (dustiness[p.other] || 0) * p.mix;
      const earth = dustiness[p.surface] ? p.surface : p.other;
      const dust = loose * (1 - wet) ** 2 * unit((speed + slip * .4 - 2.8) / 24);
      const powder = snow * unit((speed + slip * .5 - 2.5) / 25);
      const mist = wet * (road + .69 * loose) * unit((speed - 7) / 24);
      const rubber = road * (1 - wet) ** 2 * slide * slide;
      release(slot, 'dust', 39 * rear * dust, tones[earth], dt, car, ox, oy);
      release(slot + 1, 'snow', 41 * rear * powder, wet > .4 ? slush : tones[5], dt, car, ox, oy);
      release(slot + 2, 'mist', 45 * rear * mist, water, dt, car, ox, oy);
      release(slot + 3, 'smoke', 25 * load * rubber, smoke, dt, car, ox, oy);
    }
  }
  function release(slot, kind, rate, color, dt, car, ox, oy) {
    if (!(rate > 0)) return;
    left[slot] += rate * dt;
    if (left[slot] < 1 - 1e-9) return;
    const { fx, fz, vLong, vLat } = p;
    const dir = vLong < 0 ? -1 : 1, side = Math.sign(car.wheels[slot >> 2].x);
    const vx = fx * vLong + fz * vLat, vz = fz * vLong - fx * vLat;
    const strength = unit(Math.max(Math.abs(vLong), Math.abs(vLat) * 2, Math.abs(p.spin)) / 24);
    const smoke = kind === 'smoke', dust = kind === 'dust';
    const carry = smoke ? .12 : dust ? .21 : .38;
    const outward = smoke ? .7 : dust ? .95 : 1.6;
    const sky = 1 / Math.max(.55, p.ny);
    while (left[slot] >= 1 - 1e-9) {
      // 以本帧内真正跨过发射阈值的时刻回推胎印，低帧率时一帧内的烟尘也能沿轨迹展开。
      left[slot] = Math.max(0, left[slot] - 1);
      const lag = left[slot] / rate;
      const scatter = (Math.random() - .5) * p.width;
      const heel = p.radius * .38 * dir;
      const dx = fz * scatter - fx * heel - vx * lag, dz = -fx * scatter - fz * heel - vz * lag;
      const height = p.y + .04 - (dx * p.nx + dz * p.nz) * sky;
      const kick = side * (.14 + outward * Math.random());
      const x = vx * carry + fz * kick, z = vz * carry - fx * kick;
      const rise = (.44 + Math.random() * (smoke || dust ? .86 : 1.6)) * (.55 + .64 * strength);
      const lift = rise - (x * p.nx + z * p.nz) * sky;
      put(kind, ox + p.x + dx, oy - p.z - dz, height, x, -z, lift, color,
        .49 + .75 * strength, .68 + .58 * strength, lag);
    }
  }
  return { update, reset };
}
