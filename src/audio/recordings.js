import { blowOff } from '../core/kit/sound-pack/feedback.js';
import { surfaceShares } from '../drive/surfaces.js';
import { loops } from '../generated/audio.js';
import { sampleReader, source } from './samples.js';
import { unit } from './voices.js';

// 接在现有总线的音量、车内隔音、洞穴混响之前。下载和解码不能直接发声，
// 每一帧按当下的接触、天气与操作重新判断，避免把上个路口的声音带过来。
export function recordings(ctx, n) {
  const read = sampleReader(ctx, 24000), buffers = new Map(), active = new Map(), shots = new Set();
  const release = blowOff(), share = new Float32Array(7);
  let lastCar, splashes = 0, alternative = 0, lastSplash = -10;
  let enabled = true, lastWiper, stroke=0;
  function get(name) {
    if (!buffers.has(name)) {
      buffers.set(name, null);
      read(name).then(b => buffers.set(name, b), () => {});
    }
    return buffers.get(name);
  }
  function hit(to, name, gain, rate, pan = 0) {
    const b = get(name);
    if (!b || shots.size >= 4) return false;
    const v = source(ctx, to, name, b, rate, pan);
    v.gain.value = gain;
    shots.add(v);
    v.src.addEventListener('ended', () => shots.delete(v));
    v.src.start(ctx.currentTime);
    return true;
  }
  function play(to, name, amount, rate = 1, fade = .09) {
    const t = ctx.currentTime;
    let v = active.get(name);
    if (!(amount > .003)) {
      if (v) {
        active.delete(name);
        v.gain.setTargetAtTime(0, t, fade);
        v.src.stop(t + fade * 6);
      }
      return;
    }
    if (!v) {
      const b = get(name);
      if (!b) return;
      v = source(ctx, to, name, b, rate);
      active.set(name, v);
      v.src.start(t, .25 + Math.random() * loops[name]);
    }
    v.gain.setTargetAtTime(amount, t, fade);
    v.src.playbackRate.setTargetAtTime(rate, t, .1);
  }
  function stop() {
    for (const name of active.keys()) play(null, name, 0, 1, .045);
    for (const v of shots) {
      v.gain.setTargetAtTime(0, ctx.currentTime, .04);
      v.src.stop(ctx.currentTime + .25);
    }
    shots.clear();
    lastCar = lastWiper = null;
  }
  return {
    enable(on) { enabled = on; if (!on) stop(); },
    has: name => active.has(name),
    strike(name, gain, rate, pan) {
      return enabled && hit(n.chassis, name, gain, rate, pan);
    },
    update(f, audible, level) {
      if (!enabled || !audible || f.mode === 'quiet') {
        if (lastCar) stop();
        return;
      }
      const car = f.car, tel = car.tel, t = ctx.currentTime;
      const drive = f.mode === 'drive', road = drive && level.tyres;
      const outside = level.nature ? 1 - unit(f.cover || 0) : 0;
      const air = outside * (1 - .48 * unit(f.snow || 0));
      const speed = Math.abs(tel.speed), v = unit(speed / 22), roll = road ? v ** .64 : 0;
      const wind = air * (f.wind || 0) * (f.open ?? 1);
      play(n.wild, 'wind', .135 * wind, .83 + .26 * wind, .32);
      play(n.wild, 'coast', .21 * air * (f.surf || 0) * (1 + .42 * (f.black || 0)), .98, .28);
      play(n.wild, 'falls', .255 * air * (f.fall || 0) ** 1.8, 1, .18);
      play(n.wild, 'roof', (f.cabin ? .43 : .09) * outside * (f.rain || 0), .9 + .23 * (f.rain || 0), .24);

      // 胶条往返两个行程分别响一次。切车、重入和恢复时不补播先前的扫动。
      const wiper=drive && f.cabin && outside && f.wiper;
      if(wiper) {
        get('sweep'); get('return');
        if(lastWiper===wiper && stroke!==wiper.count) {
          hit(n.chassis,wiper.count%2?'sweep':'return',.16*outside,.80/wiper.period);
        }
        stroke=wiper.count;
      }
      lastWiper=wiper;

      // 接地面积作为份额。停车、飞跃、跨过雪线时，速度相同也不该听到相同的胎声。
      const [tar, gravel, sand, grass, lava, snow, ice] = surfaceShares(car.wheels, share);
      const water = unit((tel.wade || 0) * 4), rate = .72 + .61 * unit(speed / 45);
      const wet = unit((f.wet || 0) * (1 - (f.cover || 0)) + water);
      play(n.chassis, 'stone', .26 * roll * (gravel + .35 * sand + .91 * lava) * (1 - .68 * wet), rate, .053);
      play(n.chassis, 'drift', .27 * roll * snow, rate, .046);
      play(n.chassis, 'ice', .17 * roll * ice, rate, .057);
      play(n.chassis, 'wet', .215 * roll * (wet * (tar + .45 * grass) + water), rate, .057);
      if (road && speed > 2) {
        get('flood1'); get('flood2');
        get('joint'); get('joint2');
        if (gravel + sand + lava > 0 || f.shoulder) { get('chip'); get('chip2'); }
      }
      if (road && car === lastCar && splashes < f.splashes && t > lastSplash + .32) {
        hit(n.chassis, ++alternative % 2 ? 'flood1' : 'flood2', .64 * unit(speed / 14), .84 + .23 * v);
        lastSplash = t;
      }
      splashes = f.splashes || 0;

      const e = car.spec.engine;
      const turbo = drive && level.engine && !f.stalled && !e.electric && e.turbo;
      const boost = turbo ? unit(car.powertrain?.st.boost || 0) : 0;
      if (boost > .1) get('valve');
      play(n.engine, 'spool', .12 * boost * (.35 + .65 * tel.throttle), .29 + .41 * Math.sqrt(boost), .05);
      const pressure = release(turbo ? car.controls.throttle : 0, boost, t, car !== lastCar || !turbo);
      if (pressure) hit(n.engine, 'valve', .42 * pressure, .89 + .1 * pressure);
      lastCar = car;

      const race = f.race, route = race?.course;
      let cheers = 0;
      if (drive && level.nature && route && race.ai?.length && race.phase === 'running') {
        const gap = Math.min(route.progress, route.length - route.progress);
        cheers = unit((110 - gap) / 110) ** 2;
      }
      play(n.wildDrive, 'crowd', .28 * cheers, .97, .16);
    },
  };
}
