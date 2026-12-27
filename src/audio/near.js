import { OX, OY } from '../drive/terrain.js';
import { makeSpec } from '../drive/specs.js';
import garage from '../generated/garage.js';

// 车流只有会车速度。赛事对手用玩家车的原厂变速箱、轮径和引擎，免去再跑一套物理。
const road = {
  i4: { engine: { cylinders: 4, idle: 850, redline: 6800 } },
  truck: { engine: { cylinders: 6, idle: 600, redline: 2600 } },
};
const ratios = [15, 9.4, 6.6, 5, 4, 3.3];
const profiles = new Map();
function profile(model) {
  if (!profiles.has(model)) {
    const data = garage[model];
    const spec = data ? makeSpec(model, data.hubs) : road[model];
    profiles.set(model, spec?.engine.electric ? null : spec || null);
  }
  return profiles.get(model);
}

export function revs(state, engine, speed, dt, wantMore) {
  const g = state.ratios || ratios, top = g.length - 1;
  const scale = speed * (state.multiplier || (engine.redline > 4000 ? 1 : .42) * 9.5493 / .33);
  // 车刚进入听距时直接找合适的挡位，避免高速掠过时从一挡扫到六挡。
  const hi = engine.redline * (wantMore ? .91 : .55), lo = engine.redline * (wantMore ? .73 : .39);
  let gear = state.gear;
  while (gear < top && scale * g[gear] > hi) gear++;
  while (gear > 0 && scale * g[gear - 1] < lo) gear--;
  const rpm = Math.max(engine.idle, Math.min(engine.redline, scale * g[gear]));
  state.rpm += (rpm - state.rpm) * (state.start ? 1 : Math.min(1, dt * (gear === state.gear ? 18 : 11)));
  state.start = false;
  state.gear = gear;
  return state.rpm;
}

export function createNear() {
  const pool = new Map(), list = [];
  let tick = 0;
  function put(key, model, p, speed, thr, dt, race, cover) {
    if (!(cover > 0)) return;
    let e = pool.get(key);
    if (!e || e.model !== model) {
      // 电车保留会车风噪，不占内燃机声道。
      const spec = profile(model), rpm = spec?.engine.idle || 0;
      const state = { gear: 0, rpm, start: true };
      if (spec?.gearbox) {
        state.ratios = spec.gearbox.ratios;
        state.multiplier = 9.5493 * spec.gearbox.final / spec.rear.radius;
      }
      e = { model, spec, body: {}, tel: { rpm, throttle: 0 }, state, heavy: model === 'truck' };
      pool.set(key, e);
    }
    if (e.seen !== tick - 1) {
      e.state.start = true;
      e.was = speed;
    }
    e.seen = tick;
    e.cover = cover;
    e.body.x = p.x - OX; e.body.z = OY - p.y; e.body.vx = p.ux * speed; e.body.vz = -p.uy * speed;
    if (race && e.was - speed > dt) thr = 0;
    e.was = speed;
    e.tel.throttle += (thr - e.tel.throttle) * Math.min(1, dt * 6);
    if (e.spec) e.tel.rpm = revs(e.state, e.spec.engine, speed, dt, race);
    list.push(e);
  }
  return {
    update(dt, x, y, race, traffic, roads) {
      list.length = 0; tick++;
      if (race) for (const d of race.ai) {
        const p = race.rivalView ? race.rivalView(d, roads) : d.finish ? null : d.pose;
        if (!p || Math.abs(p.x - x) > 130 || Math.abs(p.y - y) > 130) continue;
        const speed = d.finish === Infinity ? 0 : d.speed;
        put(d, d.model, p, speed, d.finish || d.brake ? 0 : .85, dt, true, p.fade ?? 1);
      }
      else for (const v of traffic) {
        // 静态车位和熄火的路遇车不发声。桥头让行的活车仍有怠速，来车速度与玩家车速无关。
        if (v.parked || !Number.isFinite(v.speed) || Math.abs(v.x - x) > 130 || Math.abs(v.y - y) > 130) continue;
        // 音频先于画面一步。带里程的路遇车、带渐隐进度的普通车流都要等第一次画出车身。
        const cover = v.cover ?? (v.fade != null || v.meters != null ? 0 : 1);
        const model = v.electric ? 'ev' : v.heavy ? 'truck' : garage[v.model] ? v.model : 'i4';
        put(v, model, v, v.speed, (v.target ?? v.want) > v.speed ? .5 : .15, dt, false, cover);
      }
      for (const [k, e] of pool) if (e.seen < tick - 120) pool.delete(k);
      return list;
    },
  };
}
