import { animalSteps } from './animal-steps.js';
import { blowOff } from '../core/kit/sound-pack/feedback.js';
import { surfaceShares } from '../drive/surfaces.js';
import { loops } from '../generated/audio.js';
import { sampleReader, source } from './samples.js';
import { unit } from './voices.js';

const impacts = { rail: 'steel', metal: 'steel', car: 'panels', wood: 'timber', post: 'timber', plastic: 'marker', concrete: 'masonry' };

// 接在现有总线的音量、车内隔音、洞穴混响之前。下载和解码不能直接发声，
// 每一帧按当下的接触、天气与操作重新判断，避免把上个路口的声音带过来。
export function recordings(ctx, n) {
  const read = sampleReader(ctx, 24000), buffers = new Map(), active = new Map(), shots = new Set();
  const release = blowOff(), share = new Float32Array(7);
  let lastCar, splashes = 0, alternative = 0, lastSplash = -10;
  let enabled = true, lastWiper, stroke=0;
  let driving, hand, contact, force = 0, grind = 0, landing = 0, shift = 0;
  let lastBump = -1, lastHit = -1, lastLanding = -1, lastShift = -1, lastGrind = -1, grinding = 0;
  const second = new Set();
  const variant = name => {
    if (second.delete(name)) return name + '2';
    second.add(name);
    return name;
  };
  function clearEvents() {
    contact = null;
    force = grind = landing = shift = 0;
  }
  // 接触只存活一个物理步。两次混音之间同一次冲击可能碰到多根杆，取其中最重的一下。
  function step(car) {
    if (car !== driving) return;
    const tel = car.tel;
    if (tel.shift) shift = tel.shift;
    if (tel.impact > landing) landing = tel.impact;
    if (!tel.contacts?.length) return;
    for (const e of tel.contacts) {
      const kind = impacts[e.material];
      if (!kind) continue;
      if (e.first && e.closing > .82) {
        const power = e.prop ? Math.min(e.closing, Math.sqrt(e.impulse)) * .58 : e.closing;
        if (power > force) { contact = e; force = power; }
      }
      if (e.material === 'rail' && e.frictionWork > 0)
        grind = Math.max(grind, Math.min(Math.abs(e.slip), Math.sqrt(e.frictionWork) * .45));
    }
  }
  // 长途旅行会经过所有栖息地。按近期使用顺序释放闲置循环，保留需要瞬时触发的短声。
  let bytes = 0;
  function get(name) {
    if (!buffers.has(name)) {
      buffers.set(name, null);
      read(name).then(b => {
        buffers.set(name,b);
        bytes += b.length*4;
        for (const [key,old] of buffers) {
          if (bytes<=12000000) break;
          if (!old || !loops[key] || active.has(key)) continue;
          buffers.delete(key);
          bytes -= old.length*4;
        }
      }, () => {});
    } else if (loops[name]) {
      const b = buffers.get(name);
      buffers.delete(name);
      buffers.set(name,b);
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
  const wildlife = animalSteps(ctx, get, (name, volume, rate, pan) => shots.size<2 && hit(n.wildDrive, name, volume, rate, pan));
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
    lastCar = lastWiper = driving = null;
    clearEvents();
    grinding = 0;
  }
  return {
    step,
    bump(car, closing, left) {
      if (driving && driving === car && closing > force && ctx.currentTime - lastBump > .32) {
        contact = { material: 'car', left };
        force = closing;
      }
    },
    shutter() { return enabled && hit(n.ui, 'shutter', .37, 1); },
    enable(on) { enabled = on; if (!on) stop(); },
    get,
    get cachedBytes() { return bytes; },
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
      if (f.mode === 'menu' && level.effects) get('shutter');
      const outside = level.nature ? 1 - unit(f.cover || 0) : 0;
      const air = outside * (1 - .48 * unit(f.snow || 0));
      const speed = Math.abs(tel.speed), v = unit(speed / 22), roll = road ? v ** .64 : 0;
      const wind = air * (f.wind || 0) * (f.open ?? 1);
      play(n.wild, 'wind', .135 * wind, .83 + .26 * wind, .32);
      play(n.wild, 'coast', .21 * air * (f.surf || 0) * (1 + .42 * (f.black || 0)), .98, .28);
      play(n.wild, 'falls', .255 * air * (f.fall || 0) ** 1.8, 1, .18);
      if (drive && air && f.animals) wildlife(f, air);
      const close = air * (1 - .72 * v);
      play(n.wild, 'glacier', .16 * close * (f.ice || 0), .94, .26);
      play(n.wild, 'steamfield', .19 * close * Math.max(f.pot || 0, .36 * (f.steam || 0)), 1, .25);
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
      play(n.chassis, 'tread', .112 * roll * tar * (1 - .85 * wet), rate, .069);
      play(n.chassis, 'turf', .21 * roll * grass * (1 - .55 * wet), rate, .061);
      play(n.chassis, 'stone', .26 * roll * (gravel + .35 * sand + .91 * lava) * (1 - .68 * wet), rate, .053);
      play(n.chassis, 'drift', .27 * roll * snow, rate, .046);
      play(n.chassis, 'ice', .17 * roll * ice, rate, .057);
      play(n.chassis, 'wet', .215 * roll * (wet * (tar + .45 * grass) + water), rate, .057);
      const petrol = drive && level.engine && !f.stalled && !car.spec.engine.electric;
      if (drive && car === driving) {
        if (road && contact && t - lastHit > .105) {
          const kind = impacts[contact.material], strength = Math.sqrt(unit(force / 17));
          const pan = Math.max(-.8, Math.min(.8, -contact.left * .76));
          hit(n.chassis, variant(kind), .52 * strength, 1.08 - .24 * strength + .07 * Math.random(), pan);
          lastHit = t;
          if (kind === 'panels') lastBump = t;
        }
        if (road && landing > 2.6 && t - lastLanding > .22) {
          hit(n.chassis, variant('landing'), .44 * unit((landing - 2) / 5), 1.13 - .27 * unit(landing / 9));
          lastLanding = t;
        }
        if (petrol && shift && t - lastShift > .12) {
          hit(n.engine, shift > 0 ? 'shift' : 'downshift', f.cabin ? .29 : .15, shift > 0 ? 1.08 : .96);
          lastShift = t;
        }
        if (!road) grinding = 0;
        else if (grind > 1.1) {
          grinding = unit(grind / 18);
          lastGrind = t;
        }
      } else {
        lastBump = lastHit = lastLanding = lastShift = -1;
        grinding = 0;
      }
      const held = car.controls?.handbrake > .5;
      if (road && car === driving && held !== hand)
        hit(n.chassis, held ? 'lever' : 'unlatch', f.cabin ? .32 : .14, 1);
      hand = held;
      driving = drive ? car : null;
      clearEvents();
      play(n.chassis, 'grind', road && t - lastGrind < .085 ? .22 * grinding : 0, .84 + .54 * v, .038);
      if (petrol && speed > 2) { get('shift'); get('downshift'); }
      if (road && !buffers.has('lever')) {
        get('lever'); get('unlatch');
        for (const name of ['steel', 'timber', 'marker', 'masonry', 'landing', 'panels']) { get(name); get(name + '2'); }
      }
      if (road && speed > 2) {
        get('grind');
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
      const turbo = petrol && e.turbo;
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
