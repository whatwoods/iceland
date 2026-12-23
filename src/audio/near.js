import { OX, OY } from '../drive/terrain.js';
// 对手和车流没有内核车，按车速推转速，交给引擎声的「附近的车」。
const FAMILY = {
  D: 'i4', C: 'i4', box: 'i4', open: 'i4', pickup: 'v6', camper: 'f4', awd: 'f4', B: 'v8', coupe: 'i6',
  gt: 'v8', buggy: 'v6', ev: 'ev', classic: 'i5', super: 'v10',
};
const ENGINES = {
  i4: { cylinders: 4, idle: 850, redline: 6800 }, f4: { cylinders: 4, layout: 'flat', idle: 900, redline: 6800 },
  i5: { cylinders: 5, idle: 1000, redline: 7600 }, i6: { cylinders: 6, idle: 850, redline: 7000 },
  v6: { cylinders: 6, layout: 'v', idle: 800, redline: 6400 }, v8: { cylinders: 8, idle: 750, redline: 6600 },
  v10: { cylinders: 10, idle: 1000, redline: 8400 },
  truck: { cylinders: 6, idle: 600, redline: 2600 },
};
const GEARS = [15, 9.4, 6.6, 5, 4, 3.3];
export function revs(state, engine, speed, dt, wantMore) {
  const top = GEARS.length - 1, ratio = engine.redline > 4000 ? 1 : 0.42;
  const at = (g) => (speed / 0.33) * 9.549 * GEARS[g] * ratio;
  if (state.gear < top && at(state.gear) > engine.redline * (wantMore ? 0.86 : 0.5)) state.gear++;
  else if (state.gear > 0 && at(state.gear - 1) < engine.redline * (wantMore ? 0.7 : 0.36)) state.gear--;
  state.rpm += (Math.max(engine.idle, at(state.gear)) - state.rpm) * Math.min(1, dt * 14);
  return state.rpm;
}
export function createNear() {
  const pool = new Map(), list = [];
  let tick = 0;
  function put(key, family, x, y, ux, uy, speed, thr, dt, race) {
    let e = pool.get(key);
    if (!e) {
      // 电车只有会车风噪。不给 spec，内核便不会占用一条引擎声道。
      const engine = ENGINES[family], rpm = engine ? engine.idle : 0;
      e = { spec: engine ? { engine } : null, body: { x: 0, z: 0, vx: 0, vz: 0 }, tel: { rpm, throttle: 0 }, state: { gear: 0, rpm }, was: speed };
      pool.set(key, e);
    }
    e.seen = tick;
    e.body.x = x - OX; e.body.z = OY - y; e.body.vx = ux * speed; e.body.vz = -uy * speed;
    e.tel.throttle += (thr - e.tel.throttle) * Math.min(1, dt * 6);
    if (e.spec) e.tel.rpm = revs(e.state, e.spec.engine, speed, dt, race);
    e.heavy = family === 'truck';
    list.push(e);
  }
  return {
    update(dt, x, y, race, traffic) {
      list.length = 0; tick++;
      if (race) for (const d of race.ai) {
        const p = d.pose;
        if (!p || d.finish || Math.abs(p.x - x) > 130 || Math.abs(p.y - y) > 130) continue;
        const a = d.wasSpeed === undefined ? 0 : (d.speed - d.wasSpeed) / Math.max(dt, 1e-3);
        d.wasSpeed = d.speed;
        put(d, FAMILY[d.model], p.x, p.y, p.ux, p.uy, d.speed, a < -1 ? 0 : 0.85, dt, true);
      }
      else for (const v of traffic) {
        if (Math.abs(v.x - x) > 130 || Math.abs(v.y - y) > 130) continue;
        put(v, v.electric ? 'ev' : v.heavy ? 'truck' : 'i4', v.x, v.y, v.ux, v.uy, v.speed, v.target > v.speed ? 0.5 : 0.15, dt, false);
      }
      for (const [k, e] of pool) if (e.seen < tick - 120) pool.delete(k);
      return list;
    },
  };
}
