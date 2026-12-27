// Modelled engine sound (browser): the engine of the car being driven and of the cars near it,
// rendered offline from a physical model of the exhaust (engine-model.js) into short loops, two
// per rev band (on and off the throttle), played back pitched to the revs and cross-faded between
// bands. The car being driven also gets the upshift ignition cut, the rev limiter, the downshift
// blip, overrun burble and crackle, the gearbox clunk, intake roar and gear whine. From 半岛环线
// (半岛环线 app/src/audio/index.js), where it was one 9000 rpm V8; here each engine is a car's
// spec.engine (cylinders, layout, idle, redline). The model follows engine-sound-generator by
// Antonio R. (MIT).
//
//   const engines = createEngineAudio({ context: () => audio.context, output: () => audio.output });
//   engines.step(car);                     // every physics step (optional): catches each gear change as it starts
//   engines.update(dt, car, on, others);   // every frame; others: the cars to be heard around it
//
// Loops are rendered a few milliseconds at a time (the car being driven first, its lowest band
// first), so the sound comes in a moment after the start and fills in as the bands arrive. Cars
// with the same engine share one set of loops; a few sets are kept for cars coming back.
// context: an AudioContext, or a function giving one (or null until there is one); output the
// same. kit/audio.js gives both (tyres, wind and knocks are there). Without a context the sound
// makes its own on the first key or touch.

import { bandsFor, engineLayout, engineLoopSteps, renderPop, renderShift } from './engine-model.js';

export { bandsFor, engineLayout } from './engine-model.js';

const ENGINE_SR = 24000; // the exhaust's useful band, half the work of 48 kHz
const FX_SR = 48000; // one-shots keep their crack
const XFADE = 0.5; // share of each band gap (log rpm) spent cross-fading
const SLICE_MS = 4; // synthesis work per slice
const TICK = 1 / 30;
const KEEP = 6; // sets of loops kept

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const DEFAULTS = { cylinders: 4, idle: 900, redline: 7000 };
const keyOf = (e) => (e.electric ? 'electric' : [e.cylinders, e.layout || '', e.idle, e.redline].join('/'));

/** @param {{ engine?: object, context?: AudioContext | (() => AudioContext | null), output?: AudioNode | (() => AudioNode | null), volume?: number, voices?: number, reach?: number }} [options] voices: other cars heard at once; reach: m beyond which a car is not heard (it would be 30 dB down) */
export function createEngineAudio(options = {}) {
  const o = Object.assign({ volume: 0.6, voices: 3, reach: 120 }, options);
  let ctx = null, n = null, jobs = [], pumping = false, shiftBufs = null, shiftRaw = null;
  const sets = new Map(); // engine key -> { engine, layout, ready: [bands by rpm], pops, used }
  let mine = null, mineSpec = null, heard = null; // the driven car's set, and the set its voice is playing (the old one until the new has a band)
  const player = { nodes: new Map(), out: null };
  const others = [];
  let lastGear = 0, liftArmed = false, popT = 0, popMax = 1, blipT = 0, limNext = 0, ignBusy = 0, wander = 0, clock = 0;
  let driven = null, stepped = false, shiftSeen = 0, quiet = 0, disposed = false, timer = 0;
  const listeners = [];

  // ---------- offline synthesis ----------
  function want(spec, first) {
    const engine = Object.assign({}, DEFAULTS, spec), key = keyOf(engine);
    let set = sets.get(key);
    if (!set) {
      set = { key, engine, layout: engineLayout(engine), ready: [], pending: [], pops: null, popRaw: null, used: clock };
      sets.set(key, set);
      const list = [];
      // electric: no loops, the game makes that sound itself (tyres, wind and the cars around still play)
      (engine.electric ? [] : bandsFor(engine)).forEach((rpm, i) => {
        const band = { rpm, set };
        for (const on of [true, false]) {
          let g = null;
          list.push(() => {
            // the overrun loop shares its band's on-load scale (rendered first)
            if (!g) g = engineLoopSteps(ENGINE_SR, rpm, on, 1000 + i * 2 + (on ? 0 : 1), on ? null : { ref: band.on.norm }, set.layout);
            const r = g.next();
            if (r.done) { band[on ? 'on' : 'off'] = r.value; if (!on) set.pending.push(band); }
            return r.done;
          });
        }
      });
      set.jobs = list;
      jobs = first ? list.concat(jobs) : jobs.concat(list);
      trim();
    } else if (first && set.jobs.some((j) => jobs.indexOf(j) >= 0)) {
      // move what is left of it to the front
      const left = jobs.filter((j) => set.jobs.indexOf(j) >= 0);
      jobs = left.concat(jobs.filter((j) => set.jobs.indexOf(j) < 0));
    }
    if (first && !engine.electric && !set.pops && !set.popRaw) {
      const job = () => { set.popRaw = { big: [1, 2, 3, 4].map((s) => renderPop(FX_SR, 30 + s, true, set.layout)), small: [1, 2, 3, 4, 5].map((s) => renderPop(FX_SR, 40 + s, false, set.layout)) }; return true; };
      set.jobs.push(job);
      jobs.splice(set.jobs.filter((j) => jobs.indexOf(j) >= 0).length, 0, job);
    }
    if (!shiftBufs && !shiftRaw && first) jobs.push(() => { shiftRaw = [renderShift(FX_SR, 41), renderShift(FX_SR, 42)]; return true; });
    set.used = clock;
    if (!pumping && jobs.length && !disposed) { pumping = true; timer = setTimeout(pump, 0); }
    return set;
  }
  // forget the sets no car has used for longest, past KEEP
  function trim() {
    if (sets.size <= KEEP) return;
    const idle = [...sets.values()].filter((s) => s !== mine && s !== heard && !others.some((v) => v.set === s)).sort((a, b) => a.used - b.used);
    for (const s of idle.slice(0, sets.size - KEEP)) {
      sets.delete(s.key);
      jobs = jobs.filter((j) => s.jobs.indexOf(j) < 0);
    }
  }
  function pump() {
    const t0 = performance.now();
    while (jobs.length && performance.now() - t0 < SLICE_MS) {
      let done = true;
      try { done = jobs[0](); } catch (e) { console.warn('engine audio', e); }
      if (done) jobs.shift();
    }
    realize();
    if (jobs.length && !disposed) timer = setTimeout(pump, ctx ? 0 : 16);
    else pumping = false;
  }

  // ---------- the graph ----------
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  const filter = (type, f, q, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (to) b.connect(to); return b; };
  function open() {
    if (ctx) return true;
    ctx = typeof o.context === 'function' ? o.context() : o.context || null;
    if (!ctx) return false;
    n = {};
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.006; comp.release.value = 0.25;
    const out = typeof o.output === 'function' ? o.output() : o.output;
    comp.connect(out || ctx.destination);
    n.comp = comp;
    n.master = gain(0, comp);
    // bands -> eng -> ignition -> tilt -> low-pass (also stops the 24 kHz images)
    n.engLP = filter('lowpass', 6000, 0.6, n.master);
    n.tilt = filter('highshelf', 2000, 0.7, n.engLP);
    n.tilt.gain.value = 0;
    n.ign = gain(1, n.tilt);
    n.eng = gain(0.9, n.ign);
    player.out = n.eng;
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = noise.getChannelData(0);
    let a = 11;
    for (let i = 0; i < d.length; i++) { a = (Math.imul(a, 1664525) + 1013904223) | 0; d[i] = (a >>> 8) / 8388608 - 1; }
    n.white = ctx.createBufferSource(); n.white.buffer = noise; n.white.loop = true; n.white.start(0);
    n.intake = gain(0, n.eng);
    n.white.connect(filter('bandpass', 650, 0.9, n.intake));
    n.whine = gain(0, n.master);
    n.whineOsc = ctx.createOscillator(); n.whineOsc.type = 'triangle'; n.whineOsc.frequency.value = 400;
    n.whineOsc.connect(filter('bandpass', 1500, 1.5, n.whine));
    n.whineOsc.start(0);
    n.pops = gain(1, n.master);
    n.fx = gain(1, n.master);
    // the cars around: each its own level, muffling and side
    for (let i = 0; i < o.voices; i++) {
      const out = gain(0);
      let pan = null;
      if (ctx.createStereoPanner) { pan = ctx.createStereoPanner(); out.connect(pan); pan.connect(n.master); } else out.connect(n.master);
      const lp = filter('lowpass', 4000, 0.6, out);
      others.push({ car: null, set: null, out, pan, lp, nodes: new Map() });
    }
    realize();
    return true;
  }
  const makeBuffer = (chans, sr) => {
    const b = ctx.createBuffer(chans.length, chans[0].length, sr);
    chans.forEach((c, i) => b.getChannelData(i).set(c));
    return b;
  };
  function realize() {
    if (!n) return;
    if (shiftRaw) { shiftBufs = shiftRaw.map((x) => makeBuffer([x], FX_SR)); shiftRaw = null; }
    for (const set of sets.values()) {
      if (set.popRaw) { set.pops = { big: set.popRaw.big.map((x) => makeBuffer([x], FX_SR)), small: set.popRaw.small.map((x) => makeBuffer([x], FX_SR)) }; set.popRaw = null; }
      if (!set.pending.length) continue;
      for (const b of set.pending) {
        set.ready.push({ lr: Math.log(b.on.rpm), on: { buf: makeBuffer(b.on.ch, b.on.sr), rpm: b.on.rpm }, off: { buf: makeBuffer(b.off.ch, b.off.sr), rpm: b.off.rpm || b.on.rpm } });
      }
      set.pending = [];
      set.ready.sort((a, b) => a.lr - b.lr);
    }
  }

  // ---------- band voices ----------
  function voice(band, rpm, dest) {
    const layer = (l) => {
      const g = gain(0, dest), s = ctx.createBufferSource();
      s.buffer = l.buf; s.loop = true;
      s.playbackRate.value = clamp(rpm / l.rpm, 0.25, 4);
      s.connect(g);
      s.start(0, Math.random() * l.buf.duration);
      return { g, s, rpm: l.rpm };
    };
    return { on: layer(band.on), off: layer(band.off), idle: 0 };
  }
  function drop(v, tc) {
    const t = ctx.currentTime;
    for (const l of [v.on, v.off]) {
      l.g.gain.setTargetAtTime(0, t, tc);
      try { l.s.stop(t + tc * 8); } catch (e) { /* stopped */ }
      const g = l.g;
      l.s.onended = () => { try { g.disconnect(); } catch (e) { /* gone */ } };
    }
  }
  function dropAll(nodes, tc) { nodes.forEach((v) => drop(v, tc)); nodes.clear(); }
  /** Play a set at rpm: the pair of ready bands around it, cross-faded over the middle XFADE of their gap. */
  function play(nodes, set, dest, rpm, ld, level, pitch, dt, t, single) {
    const bands = set.ready;
    if (!bands.length) return;
    const lr = Math.log(rpm), last = bands.length - 1;
    const onG = Math.pow(ld, 0.6) * level, offG = Math.sqrt(1 - ld) * 1.1 * level; // overrun loops are ~10 dB down already
    let i0 = 0, w0 = 1, w1 = 0;
    if (lr >= bands[last].lr) i0 = last;
    else if (lr > bands[0].lr) {
      while (i0 < last - 1 && lr >= bands[i0 + 1].lr) i0++;
      const u = (lr - bands[i0].lr) / (bands[i0 + 1].lr - bands[i0].lr);
      const s = clamp((u - (1 - XFADE) / 2) / XFADE, 0, 1);
      w0 = Math.cos((s * Math.PI) / 2); w1 = Math.sin((s * Math.PI) / 2);
      // a far car: only the nearer band of the two, half the voices
      if (single) { if (w1 > w0) i0++; w0 = 1; w1 = 0; }
    }
    for (let i = 0; i < bands.length; i++) {
      const b = bands[i], w = i === i0 ? w0 : i === i0 + 1 ? w1 : 0;
      let v = nodes.get(b);
      if (w > 0.001 && !v) { v = voice(b, rpm * pitch, dest); nodes.set(b, v); }
      if (!v) continue;
      if (w <= 0.001) { v.idle += dt; if (v.idle > 0.35) { drop(v, 0.02); nodes.delete(b); continue; } } else v.idle = 0;
      v.on.g.gain.setTargetAtTime(w * onG, t, 0.025);
      v.off.g.gain.setTargetAtTime(w * offG, t, 0.025);
      v.on.s.playbackRate.setTargetAtTime(clamp((rpm * pitch) / v.on.rpm, 0.25, 4), t, 0.015);
      v.off.s.playbackRate.setTargetAtTime(clamp((rpm * pitch) / v.off.rpm, 0.25, 4), t, 0.015);
    }
  }

  // ---------- events ----------
  function oneShot(b, dest, g, rate, when) {
    if (!b) return;
    const s = ctx.createBufferSource(), gg = gain(g, dest);
    s.buffer = b; s.playbackRate.value = rate || 1;
    s.connect(gg);
    s.start(when || ctx.currentTime);
    s.onended = () => { try { gg.disconnect(); } catch (e) { /* gone */ } };
  }
  // big: a low afterfire bang (burble), else a sharp crackle
  function pop(level, when, big) {
    const p = heard && heard.pops;
    if (!p) return;
    const set = big ? p.big : p.small;
    oneShot(set[Math.floor(Math.random() * set.length)], n.pops, 1.3 * level * (0.45 + Math.random() * 0.55), (big ? 0.85 : 0.9) + Math.random() * 0.35, when);
  }
  function crackle(sec) { popT = Math.max(popT, sec); popMax = Math.max(popT, 0.01); }
  // ignition cut: chop the engine on a [seconds, gain, …] pattern from t
  function ignCut(t, pattern) {
    const g = n.ign.gain;
    g.cancelScheduledValues(t);
    let at = t;
    for (let i = 0; i < pattern.length; i += 2) { g.setTargetAtTime(pattern[i + 1], at, 0.0025); at += pattern[i]; }
    g.setTargetAtTime(1, at, 0.006);
    ignBusy = Math.max(ignBusy, at);
  }

  // ---------- the car being driven ----------
  function drive(dt, car, t) {
    const set = (p, v, tc) => p.setTargetAtTime(v, t, tc || 0.04);
    if (mine.engine.electric) {
      if (heard) { dropAll(player.nodes, 0.05); heard = null; }
      driven = null; popT = 0;
      set(n.intake.gain, 0); set(n.whine.gain, 0);
      return;
    }
    if (heard !== mine && mine.ready.length) { if (heard) dropAll(player.nodes, 0.05); heard = mine; }
    if (!heard) return;
    const tel = car.tel, E = heard.engine, R = E.redline, idle = E.idle;
    if (car !== driven) { driven = car; lastGear = tel.gear || 0; liftArmed = false; popT = blipT = 0; shiftSeen = 0; }
    const v = Math.abs(tel.speed || 0), thr = clamp(tel.throttle || 0, 0, 1);
    const pedal = car.controls ? clamp(car.controls.throttle || 0, 0, 1) : thr;
    let rpm = clamp(tel.rpm || idle, idle * 0.6, R * 1.07);

    // shifts: as each starts (step()), or else a change of gear between two forward gears
    let shift = 0;
    if (stepped) { shift = shiftSeen; shiftSeen = 0; } else {
      const dg = (tel.gear || 0) - lastGear;
      shift = dg !== 0 && lastGear > 0 && tel.gear > 0 ? Math.sign(dg) : 0;
    }
    lastGear = tel.gear || 0;
    if (shift > 0) {
      oneShot(shiftBufs && shiftBufs[0], n.fx, 0.45, 1, t);
      // the pedal, not the engine's load: a shift profile takes the load off while it shifts
      if (pedal > 0.5) {
        // flat-shift ignition cut: a stutter of misfires while the dogs swap, a pop or two
        const r = () => 0.006 + Math.random() * 0.008;
        ignCut(t, [r(), 0.22, r(), 0.8, r(), 0.18, r(), 0.65, r() + 0.01, 0.25, r(), 0.85, 0.02, 0.4]);
        pop(0.8, t + 0.015 + Math.random() * 0.02, true);
        if (Math.random() < 0.6) pop(0.6, t + 0.05 + Math.random() * 0.04, false);
      }
    } else if (shift < 0) {
      oneShot(shiftBufs && shiftBufs[1], n.fx, 0.3, 0.9, t);
      blipT = 0.13;
      crackle(0.5);
    }
    // lift-off on the brakes from high revs: a short burble, then crackle
    if (thr > 0.6) liftArmed = true;
    else if (liftArmed && thr < 0.35) {
      liftArmed = false;
      if (rpm > 0.47 * R && car.controls && car.controls.brake > 0.1) crackle(0.45 + Math.random() * 0.8);
    }
    // the limiter: an ignition cut bounce at ~13 Hz, the revs sag on every cut
    if (rpm >= 0.985 * R && thr > 0.9 && pedal > 0.9) {
      if (limNext < t) limNext = t;
      while (limNext < t + TICK + 0.02) {
        const cut = 0.026 + Math.random() * 0.012;
        ignCut(limNext, [cut, 0.2, 0.001, 1]);
        if (Math.random() < 0.45) pop(0.6, limNext + 0.005, Math.random() < 0.4);
        limNext += cut + 0.045 + Math.random() * 0.012;
      }
      rpm -= (150 + 120 * Math.random()) * (R / 9000);
    } else if (t > ignBusy) set(n.ign.gain, 1, 0.01);
    // downshift blip: the throttle stabs open, the revs flare
    let ld = thr;
    if (blipT > 0) {
      blipT -= dt;
      ld = Math.max(ld, 0.75);
      rpm += 500 * (R / 9000) * clamp(blipT / 0.13, 0, 1);
    }
    // idle hunting
    wander += dt;
    if (rpm < idle + 500) rpm += Math.sin(wander * 8.2) * 25 + Math.sin(wander * 2.3) * 20;

    play(player.nodes, heard, player.out, rpm, ld, 0.45 + 0.55 * Math.pow(clamp(rpm / R, 0, 1.1), 0.9), 1, dt, t);
    set(n.tilt.gain, -6 + 6 * ld + (o.mix?.tilt || 0), 0.05);
    // Insert once on opt-in. Leave a flat response when returning to stock.
    if (o.mix && !n.speechBand) {
      n.speechBand = filter('peaking',1300,.58,n.engLP);
      n.tilt.disconnect(n.engLP);
      n.tilt.connect(n.speechBand);
    }
    if (n.speechBand) set(n.speechBand.gain, o.mix?.speaking ? -5 : 0, o.mix?.speaking ? .025 : .16);
    if (o.mix || n.focused) {
      set(n.eng.gain, .9 * (o.mix?.engineGain ?? 1), .045);
      n.focused = !!o.mix;
    }
    set(n.engLP.frequency, 2600 + 6000 * Math.pow(ld, 1.4) + 1000 * (rpm / R), 0.05);
    set(n.intake.gain, 0.06 * ld * Math.pow(clamp(rpm / R, 0, 1.1), 1.6), 0.04);
    // gear whine: output-shaft speed, louder on the overrun
    set(n.whineOsc.frequency, 60 + v * 27, 0.05);
    set(n.whine.gain, 0.025 * clamp(v / 60, 0, 1) * (0.5 + 0.9 * (1 - ld)), 0.08);
    // overrun stream: big burble bangs first, then thinning crackle
    if (popT > 0) {
      const f = popT / popMax;
      let p = 22 * f * clamp((rpm - 0.28 * R) / (0.44 * R), 0.2, 1) * dt;
      while (p > 0) {
        if (Math.random() < Math.min(1, p)) {
          const big = Math.random() < 0.25 + 0.6 * f * f;
          pop((big ? 0.7 : 0.5) + 0.35 * (rpm / R), t + Math.random() * dt, big);
        }
        p -= 1;
      }
      popT -= dt;
    }
  }

  // ---------- the cars around: the nearest few, quieter and duller with distance, to the side they are on ----------
  function around(dt, car, list, t) {
    const near = [];
    if (list) {
      for (const other of list) {
        if (other === car || !other.spec) continue;
        const dx = other.body.x - car.body.x, dz = other.body.z - car.body.z, d = Math.hypot(dx, dz);
        if (d < o.reach) near.push({ other, dx, dz, d });
      }
      near.sort((p, q) => p.d - q.d);
    }
    const heardNow = near.slice(0, others.length);
    // a voice stays with its car while that car is near, so a pitch never jumps between two
    for (const e of others) {
      if (e.car && !heardNow.some((p) => p.other === e.car)) { e.car = null; e.set = null; dropAll(e.nodes, 0.05); e.out.gain.setTargetAtTime(0, t, 0.05); }
    }
    const heading = car.tel.heading || 0;
    for (const p of heardNow) {
      let e = others.find((v) => v.car === p.other);
      const far = p.d > 20;
      if (!e) { e = others.find((v) => !v.car); e.car = p.other; e.out.gain.setValueAtTime(0, t); }
      const set = want(p.other.spec.engine, false);
      if (e.set !== set) { dropAll(e.nodes, 0.05); e.set = set; }
      const tel = p.other.tel, E = set.engine, d = Math.max(p.d, 1);
      const closing = -((p.other.body.vx - car.body.vx) * p.dx + (p.other.body.vz - car.body.vz) * p.dz) / d;
      const rpm = clamp(tel.rpm || E.idle, E.idle * 0.6, E.redline * 1.07), ld = clamp(tel.throttle || 0, 0, 1);
      // Bounded radial Doppler and closer lateral separation for the optional mix.
      const doppler = o.mix ? clamp(340 / (340 - clamp(closing,-75,75)),.83,1.23) : 1 + clamp(closing / 340, -.12, .12);
      play(e.nodes, set, e.lp, rpm, ld, 0.45 + 0.55 * Math.pow(clamp(rpm / E.redline, 0, 1.1), 0.9), doppler, dt, t, far);
      e.out.gain.setTargetAtTime(o.mix ? .78 / (1 + (d/9)**1.7) : 0.7 / (1 + (d / 10) ** 2), t, 0.05);
      e.lp.frequency.setTargetAtTime(1200 + 7000 / (1 + d / 15), t, 0.05);
      // x is to the left here; a panner's +1 is the right ear
      if (e.pan) e.pan.pan.setTargetAtTime(clamp(-(p.dx * Math.cos(heading) - p.dz * Math.sin(heading)) / (d + (o.mix ? .9 : 4)), -1, 1), t, o.mix ? .022 : .05);
    }
  }

  if (!o.context && typeof window !== 'undefined') {
    const AC = window.AudioContext || window.webkitAudioContext;
    let own = null;
    o.context = () => own;
    const wake = () => {
      if (!own && AC) own = new AC();
      if (own && own.state !== 'running' && !document.hidden) { const p = own.resume(); if (p && p.catch) p.catch(() => {}); }
    };
    const shown = () => {
      if (!own) return;
      const p = document.hidden ? own.suspend() : own.resume();
      if (p && p.catch) p.catch(() => {});
    };
    for (const name of ['keydown', 'pointerdown', 'pointerup', 'touchend']) { addEventListener(name, wake); listeners.push([window, name, wake]); }
    document.addEventListener('visibilitychange', shown);
    listeners.push([document, 'visibilitychange', shown]);
  }
  if (o.engine) { mine = want(o.engine, true); mineSpec = o.engine; }

  return {
    options: o,
    /** The driven car's engine (with the defaults filled in), and its firing layout. */
    get engine() { return mine && mine.engine; },
    get layout() { return mine && mine.layout; },
    /** Rev bands of the driven car's engine ready to play. */
    get bands() { return mine ? mine.ready.length : 0; },
    /** Sets of loops kept (one per engine heard), and synthesis steps still to do. */
    get cached() { return sets.size; },
    get queued() { return jobs.length; },
    /** Cars around being heard now. */
    get nearby() { return others.filter((e) => e.car && e.nodes.size).length; },
    /** Loop voices playing now (two buffer sources each), the driven car's and the others'. */
    get voices() { return player.nodes.size + others.reduce((a, e) => a + e.nodes.size, 0); },
    /** The driven car's engine; update() also picks it up from the car. */
    setEngine(spec) { mine = want(spec, true); mineSpec = spec; },
    /** Every physics step of the driven car (optional): a gear change is heard as it starts, not when the new gear is in. */
    step(car) {
      stepped = true;
      if (car.tel.shift) shiftSeen = car.tel.shift;
    },
    /** Every frame. on: false fades it all out (and lets the voices go). others: cars to be heard (the driven one is skipped). */
    update(dt, car, on = true, list) {
      if (disposed) return;
      clock++;
      if (car.spec.engine !== mineSpec) {
        mineSpec = car.spec.engine;
        if (!mine || keyOf(Object.assign({}, DEFAULTS, mineSpec)) !== mine.key) mine = want(mineSpec, true);
      }
      mine.used = clock;
      if (!open() || ctx.state !== 'running') return;
      const t = ctx.currentTime;
      n.master.gain.setTargetAtTime(on ? o.volume : 0, t, 0.05);
      // muted: once faded, let every voice go and do nothing until it is on again
      quiet = on ? 0 : quiet + dt;
      if (quiet > 0.3) {
        if (player.nodes.size || others.some((e) => e.car)) {
          dropAll(player.nodes, 0.02);
          for (const e of others) { dropAll(e.nodes, 0.02); e.car = null; e.set = null; }
        }
        driven = null;
        return;
      }
      drive(dt, car, t);
      around(dt, car, list, t);
    },
    /** Stop and let go of everything (the context is left to whoever made it). */
    dispose() {
      if (disposed) return;
      disposed = true;
      jobs = [];
      clearTimeout(timer);
      for (const [target, name, f] of listeners) target.removeEventListener(name, f);
      if (!n) return;
      dropAll(player.nodes, 0.02);
      for (const e of others) dropAll(e.nodes, 0.02);
      try { n.white.stop(); n.whineOsc.stop(); n.master.disconnect(); n.comp.disconnect(); } catch (e) { /* gone */ }
      sets.clear();
    },
  };
}
