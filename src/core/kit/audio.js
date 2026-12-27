// The sound of a car around its engine, made in the browser as it is driven: no audio files
// (the mini-tool container takes none). Tyres, road surfaces, wind, knocks and scrapes.
// The engines (the car being driven and the cars near it) are kit/engine-audio, which plays
// through this one's output.
//
//   const audio = createAudio();
//   audio.step(car);                       // every physics step: a knock lasts one step
//   audio.update(dt, car, on);             // every frame; on: false mutes
//
// It starts on the first key or touch (browsers allow nothing sooner) and goes quiet while the
// page is hidden. A game with an AudioContext of its own passes it as options.context (and where
// to play into as options.output), and looks after starting and pausing it itself.
// audio.context and audio.output are there to hand to kit/engine-audio once the sound has started.
//
// SURFACE_SOUND is by surface index, in the order of the core's SURFACES:
//   howl  0..1 how much the surface sings under a sliding tyre
//   roll  loudness just rolling;  slide  loudness added sliding;  tone  Hz the rumble sits at
// Extra fields refine low chassis rumble, high air-pumping/spray hiss, granular grit and scrub;
// gain trims the rolling noise so every surface rolls about as loud at 72 km/h;
// custom surface tables with only the four original fields still work.

export const SURFACE_SOUND = [
  // 0 tarmac: smooth cavity rumble, mid-high air pumping, clean (no grit), full dry squeal & scrub
  { howl: 1, roll: 0.05, slide: 0.12, tone: 260, low: 0.2, lowHz: 170, high: 0.25, highHz: 1080, grit: 0, gritSlide: 0, gritHz: 1800, gritRate: 1, scrub: 1, gain: 1.28 },
  // 1 wet: strong hydrodynamic spray hiss, high-rate wheel-well droplet patter, heavily damped squeal
  { howl: 0.1, roll: 0.3, slide: 0.25, tone: 2600, low: 0.18, lowHz: 180, high: 1.0, highHz: 2550, grit: 0.28, gritSlide: 0.55, gritHz: 3400, gritRate: 1.9, scrub: 0.5, gain: 0.49 },
  // 2 gravel: dense crushed-stone rattle + occasional wheel-well pings, full low-mid body
  { howl: 0, roll: 0.5, slide: 0.6, tone: 950, low: 0.52, lowHz: 155, high: 0.38, highHz: 680, grit: 0.88, gritSlide: 1.0, gritHz: 1750, gritRate: 1.05, scrub: 0.12, gain: 0.265 },
  // 3 dirt: warm earthy rumble, medium clod/grit scatter, softer than rocky gravel
  { howl: 0, roll: 0.3, slide: 0.5, tone: 520, low: 0.42, lowHz: 145, high: 0.36, highHz: 520, grit: 0.52, gritSlide: 0.78, gritHz: 860, gritRate: 0.92, scrub: 0.16, gain: 0.445 },
  // 4 grass: soft damped low end, fibrous brushing rustle
  { howl: 0, roll: 0.25, slide: 0.35, tone: 420, low: 0.22, lowHz: 135, high: 0.34, highHz: 920, grit: 0.26, gritSlide: 0.4, gritHz: 1080, gritRate: 0.95, scrub: 0.1, gain: 0.88 },
  // 5 sand: thick shushing drag and fine dry grain wash
  { howl: 0, roll: 0.35, slide: 0.45, tone: 340, low: 0.38, lowHz: 130, high: 0.44, highHz: 1120, grit: 0.46, gritSlide: 0.72, gritHz: 1300, gritRate: 1.15, scrub: 0.1, gain: 0.49 },
  // 6 snow: porous high-frequency absorption, dense low-pitched packed-snow crunch
  { howl: 0, roll: 0.3, slide: 0.35, tone: 700, low: 0.26, lowHz: 118, high: 0.18, highHz: 460, grit: 0.58, gritSlide: 0.68, gritHz: 520, gritRate: 0.78, scrub: 0.08, gain: 0.58 },
  // 7 ice: very quiet rolling, crisp high skate/scrape on slip
  { howl: 0.12, roll: 0.08, slide: 0.2, tone: 1500, low: 0.08, lowHz: 190, high: 0.14, highHz: 1850, grit: 0.1, gritSlide: 0.28, gritHz: 2550, gritRate: 1.35, scrub: 0.26, gain: 1.7 },
  // 8 rock
  { howl: 0.65, roll: 0.18, slide: 0.26, tone: 380, low: 0.44, lowHz: 165, high: 0.24, highHz: 980, grit: 0.22, gritSlide: 0.35, gritHz: 1600, gritRate: 0.95, scrub: 0.85, gain: 0.58 },
  // 9 wetRock
  { howl: 0.18, roll: 0.32, slide: 0.3, tone: 2200, low: 0.36, lowHz: 170, high: 0.72, highHz: 2300, grit: 0.26, gritSlide: 0.45, gritHz: 2900, gritRate: 1.6, scrub: 0.45, gain: 0.53 },
  // 10 cobble
  { howl: 0.35, roll: 0.45, slide: 0.45, tone: 320, low: 0.68, lowHz: 120, high: 0.28, highHz: 860, grit: 0.48, gritSlide: 0.55, gritHz: 1150, gritRate: 0.82, scrub: 0.5, gain: 0.37 },
  // 11 mud
  { howl: 0, roll: 0.4, slide: 0.55, tone: 460, low: 0.48, lowHz: 125, high: 0.46, highHz: 1450, grit: 0.4, gritSlide: 0.7, gritHz: 920, gritRate: 0.85, scrub: 0.12, gain: 0.49 },
  // 12 softSand
  { howl: 0, roll: 0.4, slide: 0.5, tone: 320, low: 0.46, lowHz: 120, high: 0.42, highHz: 1100, grit: 0.48, gritSlide: 0.76, gritHz: 1250, gritRate: 1.1, scrub: 0.1, gain: 0.43 },
  // 13 kerb
  { howl: 0.85, roll: 0.32, slide: 0.25, tone: 210, low: 0.64, lowHz: 105, high: 0.25, highHz: 920, grit: 0.22, gritSlide: 0.25, gritHz: 780, gritRate: 1.0, scrub: 0.9, gain: 0.515 },
  // 14 kerbHigh
  { howl: 0.7, roll: 0.45, slide: 0.35, tone: 180, low: 0.78, lowHz: 95, high: 0.28, highHz: 860, grit: 0.34, gritSlide: 0.38, gritHz: 720, gritRate: 0.92, scrub: 0.8, gain: 0.42 },
  // 15 trap (gravel trap)
  { howl: 0, roll: 0.65, slide: 0.75, tone: 920, low: 0.66, lowHz: 140, high: 0.3, highHz: 1100, grit: 1.0, gritSlide: 1.1, gritHz: 1680, gritRate: 1.05, scrub: 0.12, gain: 0.23 },
  // 16 wetKerb
  { howl: 0.2, roll: 0.4, slide: 0.32, tone: 2100, low: 0.55, lowHz: 110, high: 0.74, highHz: 2350, grit: 0.3, gritSlide: 0.45, gritHz: 2600, gritRate: 1.5, scrub: 0.45, gain: 0.445 },
  // 17 wetGrass
  { howl: 0, roll: 0.32, slide: 0.42, tone: 1100, low: 0.28, lowHz: 130, high: 0.54, highHz: 1750, grit: 0.32, gritSlide: 0.52, gritHz: 1850, gritRate: 1.25, scrub: 0.12, gain: 0.61 },
];

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const fastTanh = (x) => (x <= -3 ? -1 : x >= 3 ? 1 : (x * (27 + x * x)) / (27 + 9 * x * x));

function makeRng(seed) {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return ((s >>> 8) / 16777216);
  };
}

/** Simple 2-pole resonant bandpass coefficients (constant peak gain = Q-scaled). */
function bpCoefs(fc, Q, sr) {
  const w = (2 * Math.PI * clamp(fc, 20, sr * 0.46)) / sr;
  const cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * Math.max(Q, 0.2));
  const a0 = 1 + al;
  return [al / a0, 0, -al / a0, (-2 * cs) / a0, (1 - al) / a0];
}

function normalizeStereo(L, R, targetRms) {
  let sum = 0;
  for (let i = 0; i < L.length; i++) sum += L[i] * L[i] + R[i] * R[i];
  const rms = Math.sqrt(sum / (2 * L.length));
  if (rms < 1e-9) return;
  const g = targetRms / rms;
  for (let i = 0; i < L.length; i++) {
    L[i] = clamp(L[i] * g, -0.98, 0.98);
    R[i] = clamp(R[i] * g, -0.98, 0.98);
  }
}

/** Equal-power crossfade from tail (tailLen samples past loopLen) onto head for click-free looping. */
function makeSeamless(buf, loopLen, tailLen) {
  for (let i = 0; i < tailLen; i++) {
    const u = i / tailLen;
    const a = Math.sin(u * Math.PI * 0.5);
    const b = Math.cos(u * Math.PI * 0.5);
    buf[i] = buf[i] * a + buf[loopLen + i] * b;
  }
}

// ---------- procedural AudioBuffer synthesis (one texture per frame) ----------

/** Pink-sloped rumble with subtle 210 Hz tire-cavity resonance (stereo, 24 kHz). */
function buildPinkBuffer(ctx) {
  const sr = Math.min(ctx.sampleRate, 24000);
  const len = Math.round(sr * 2.5);
  const fade = Math.round(sr * 0.08);
  const total = len + fade;
  const buf = ctx.createBuffer(2, len, sr);
  const rand = makeRng(101);
  const cav = bpCoefs(210, 2.2, sr);
  for (let c = 0; c < 2; c++) {
    const tmp = new Float32Array(total);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, hp = 0, prevIn = 0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    // A rolling contact excites the cavity in short groups, not at a steady level.
    let patch = 1, next = 0;
    for (let i = -2048; i < total; i++) {
      const w = rand() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + w * 0.5362) * 0.14;
      // 32 Hz high-pass to strip sub-audible mud
      hp = 0.9916 * (hp + pink - prevIn);
      prevIn = pink;
      // subtle 210 Hz cavity peak
      const cy = cav[0] * hp + cav[1] * x1 + cav[2] * x2 - cav[3] * y1 - cav[4] * y2;
      x2 = x1; x1 = hp; y2 = y1; y1 = cy;
      if (i >= next) next = i + Math.round(sr * (0.04 + rand() * 0.35));
      patch += ((i < next - 0.03 * sr ? 0.88 : 1.6) - patch) * 0.004;
      if (i >= 0) tmp[i] = (hp + cy * 1.15) * patch;
    }
    makeSeamless(tmp, len, fade);
    buf.getChannelData(c).set(tmp.subarray(0, len));
  }
  normalizeStereo(buf.getChannelData(0), buf.getChannelData(1), 0.25);
  return buf;
}

/** Broadband air-pumping & hydrodynamic spray noise with fine turbulent shimmer (stereo, 24 kHz). */
function buildSprayBuffer(ctx) {
  const sr = Math.min(ctx.sampleRate, 24000);
  const len = Math.round(sr * 2.3);
  const fade = Math.round(sr * 0.07);
  const total = len + fade;
  const buf = ctx.createBuffer(2, len, sr);
  const rand = makeRng(203);
  const envAlpha = 1 - Math.exp((-2 * Math.PI * 38) / sr);
  const tiltAlpha = 1 - Math.exp((-2 * Math.PI * 1600) / sr);
  for (let c = 0; c < 2; c++) {
    const tmp = new Float32Array(total);
    let env = 0, lp = 0;
    for (let i = -1024; i < total; i++) {
      const w = rand() * 2 - 1;
      const e = rand() * 2 - 1;
      env += (e - env) * envAlpha;
      lp += (w - lp) * tiltAlpha;
      // mix crisp broadband with light -1.5 dB/oct body + micro-droplet shimmer
      const s = (w * 0.62 + lp * 0.55) * (0.82 + 0.55 * env);
      if (i >= 0) tmp[i] = s;
    }
    makeSeamless(tmp, len, fade);
    buf.getChannelData(c).set(tmp.subarray(0, len));
  }
  normalizeStereo(buf.getChannelData(0), buf.getChannelData(1), 0.25);
  return buf;
}

/** Turbulent airflow / A-pillar buffeting bed with slow organic stereo gusting (24 kHz). */
function buildWindBuffer(ctx) {
  const sr = Math.min(ctx.sampleRate, 24000);
  const len = Math.round(sr * 3.7);
  const fade = Math.round(sr * 0.14);
  const total = len + fade;
  const buf = ctx.createBuffer(2, len, sr);
  const rand = makeRng(307);
  const gustA = 1 - Math.exp((-2 * Math.PI * 1.1) / sr);
  const gustB = 1 - Math.exp((-2 * Math.PI * 3.4) / sr);
  for (let c = 0; c < 2; c++) {
    const tmp = new Float32Array(total);
    let b0 = 0, b1 = 0, b2 = 0, g1 = 0, g2 = 0, hp = 0, prevIn = 0;
    for (let i = -2048; i < total; i++) {
      const w = rand() * 2 - 1;
      b0 = 0.996 * b0 + w * 0.08;
      b1 = 0.972 * b1 + w * 0.18;
      b2 = 0.840 * b2 + w * 0.36;
      const n = (b0 + b1 + b2 + w * 0.22) * 0.35;
      hp = 0.992 * (hp + n - prevIn);
      prevIn = n;
      g1 += ((rand() * 2 - 1) - g1) * gustA;
      g2 += ((rand() * 2 - 1) - g2) * gustB;
      const mod = clamp(0.92 + g1 * 16 + g2 * 6, 0.52, 1.38);
      if (i >= 0) tmp[i] = hp * mod;
    }
    makeSeamless(tmp, len, fade);
    buf.getChannelData(c).set(tmp.subarray(0, len));
  }
  normalizeStereo(buf.getChannelData(0), buf.getChannelData(1), 0.25);
  return buf;
}

/** Particulate impulse field: dense crushed gravel, dirt grit, snow crunch, wheel-well pings. */
function buildGritBuffer(ctx) {
  const sr = Math.min(ctx.sampleRate, 24000);
  const len = Math.round(sr * 3.1);
  const buf = ctx.createBuffer(2, len, sr);
  const rand = makeRng(409);
  for (let c = 0; c < 2; c++) {
    const out = buf.getChannelData(c);
    // continuous dense granular crunch floor so particles never pop out of silence
    let lp = 0, env = 0;
    const envA = 1 - Math.exp((-2 * Math.PI * 55) / sr);
    for (let i = 0; i < len; i++) {
      const w = rand() * 2 - 1;
      lp += (w - lp) * 0.28;
      env += ((rand() * 2 - 1) - env) * envA;
      out[i] = (w * 0.45 + lp * 0.55) * (0.055 + 0.09 * env);
    }
    // Most stones arrive in sprays, with gaps between patches.
    const count = 1100;
    let patch = 0;
    for (let g = 0; g < count; g++) {
      if (g % 12 === 0) patch = rand() * len;
      const start = Math.floor(patch + rand() * sr * 0.05) % len;
      const kind = rand();
      let durMs, fc, Q, amp, tickMix;
      if (kind < 0.62) {
        durMs = 1.4 + rand() * 3.2;
        fc = 600 + rand() * 3600;
        Q = 0.85 + rand() * 1.1;
        amp = 0.14 + rand() * 0.24;
        tickMix = 0;
      } else if (kind < 0.94) {
        durMs = 4.0 + rand() * 9.0;
        fc = 320 + rand() * 1650;
        Q = 0.75 + rand() * 0.95;
        amp = 0.22 + rand() * 0.34;
        tickMix = 0;
      } else {
        durMs = 1.6 + rand() * 2.8;
        fc = 2400 + rand() * 2600;
        Q = 2.6 + rand() * 2.4;
        amp = 0.34 + rand() * 0.42;
        tickMix = 0.14;
      }
      const n = Math.max(10, Math.round((durMs * 0.001) * sr));
      const cf = bpCoefs(fc, Q, sr);
      const decMul = Math.exp(-4.6 / n);
      const tDecMul = Math.exp((-4.6 * 1.6) / n);
      const wPhase = (2 * Math.PI * fc) / sr;
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0, e = 1, te = 1;
      for (let i = 0; i < n; i++) {
        const atk = i < 4 ? i * 0.25 : 1;
        const envNow = atk * e;
        const raw = (rand() * 2 - 1) * envNow;
        const y = cf[0] * raw + cf[1] * x1 + cf[2] * x2 - cf[3] * y1 - cf[4] * y2;
        x2 = x1; x1 = raw; y2 = y1; y1 = y;
        const tick = tickMix > 0 ? Math.sin(wPhase * i) * envNow * te * tickMix : 0;
        const idx = (start + i) % len;
        out[idx] += (y * 1.9 + tick * 0.4) * amp;
        e *= decMul;
        te *= tDecMul;
      }
    }
  }
  normalizeStereo(buf.getChannelData(0), buf.getChannelData(1), 0.22);
  return buf;
}

/** Nonlinear stick-slip tire squeal texture around f0 = 1000 Hz (stereo, 24 kHz). */
function buildSquealBuffer(ctx) {
  const sr = Math.min(ctx.sampleRate, 24000);
  const len = Math.round(sr * 2.7);
  const fade = Math.round(sr * 0.12);
  const total = len + fade;
  const buf = ctx.createBuffer(2, len, sr);
  const rand = makeRng(521);
  const modeBase = [
    [738, 7, 0.66],
    [986, 19, 1.00],
    [1273, 12, 0.64],
    [2035, 8, 0.38],
  ];
  const gritF = bpCoefs(2150, 0.95, sr);
  const modAlpha = 1 - Math.exp((-2 * Math.PI * 32) / sr);
  const roughAlpha = 1 - Math.exp((-2 * Math.PI * 75) / sr);
  for (let c = 0; c < 2; c++) {
    const tmp = new Float32Array(total);
    const filters = modeBase.map(([f, q, g]) => {
      const detune = c === 0 ? 1 : (0.992 + rand() * 0.016);
      return { cf: bpCoefs(f * detune, q, sr), g, x1: 0, x2: 0, y1: 0, y2: 0 };
    });
    let gx1 = 0, gx2 = 0, gy1 = 0, gy2 = 0;
    let mod = 0, rough = 0, ph = rand() * 6.2832;
    let bite = 0, next = 0, pitch = 1, target = 1;
    const baseInc = (2 * Math.PI * (c === 0 ? 997 : 1004)) / sr;
    for (let i = -2048; i < total; i++) {
      const w = rand() * 2 - 1;
      mod += ((rand() * 2 - 1) - mod) * modAlpha;
      rough += ((rand() * 2 - 1) - rough) * roughAlpha;
      // gritty stick-slip relaxation wave with stochastic micro-slip jitter
      if (i >= next) {
        next = i + sr * (0.06 + rand() * 0.19);
        target = 0.92 + rand() * 0.14;
      }
      pitch += (target - pitch) * 0.002;
      bite += ((next - i > sr * 0.025 ? 1 : 0.1) - bite) * 0.006;
      ph += baseInc * (pitch + mod * 0.32 + rough * 0.08);
      if (ph > 6.2831853) ph -= 6.2831853;
      const relax = Math.sin(ph) + 0.34 * Math.sin(2 * ph + 0.45) + 0.14 * Math.sin(3 * ph + 0.9);
      const exc = w * 0.68 + relax * 0.19 * bite;
      let modal = 0;
      for (let m = 0; m < filters.length; m++) {
        const ft = filters[m], cf = ft.cf;
        const y = cf[0] * exc + cf[1] * ft.x1 + cf[2] * ft.x2 - cf[3] * ft.y1 - cf[4] * ft.y2;
        ft.x2 = ft.x1; ft.x1 = exc; ft.y2 = ft.y1; ft.y1 = y;
        modal += y * ft.g;
      }
      // asymmetric rubber saturation generates gritty biting upper partials
      const sat = fastTanh(modal * 3.4 + 0.12 * modal * modal);
      // prominent dry rubber-tearing grit locked to the stick-slip envelope
      const gr = gritF[0] * w + gritF[1] * gx1 + gritF[2] * gx2 - gritF[3] * gy1 - gritF[4] * gy2;
      gx2 = gx1; gx1 = w; gy2 = gy1; gy1 = gr;
      if (i >= 0) tmp[i] = (sat * (0.36 + 0.47 * bite) + gr * 0.36) * clamp(0.86 + mod * 1.05 + rough * 0.45, 0.52, 1.32);
    }
    makeSeamless(tmp, len, fade);
    buf.getChannelData(c).set(tmp.subarray(0, len));
  }
  normalizeStereo(buf.getChannelData(0), buf.getChannelData(1), 0.26);
  return buf;
}

/** Sheet-metal on concrete/guardrail scraping bed: damped steel panels + harsh tearing concrete rasp. */
function buildScrapeBuffer(ctx) {
  const sr = Math.min(ctx.sampleRate, 24000);
  const len = Math.round(sr * 2.6);
  const fade = Math.round(sr * 0.1);
  const total = len + fade;
  const buf = ctx.createBuffer(2, len, sr);
  const rand = makeRng(631);
  // Damped stamped-steel door/fender panel modes (moderate Q so it rasps rather than whistles)
  const plateModes = [
    [610, 5.2, 0.70],
    [1060, 6.5, 0.90],
    [1640, 7.2, 1.00],
    [2380, 6.8, 0.85],
    [3390, 6.0, 0.62],
    [4620, 5.0, 0.40],
  ];
  const grindF = bpCoefs(580, 0.75, sr);
  const raspF = bpCoefs(2200, 0.85, sr);
  const chatAlpha = 1 - Math.exp((-2 * Math.PI * 38) / sr);
  const snagAlpha = 1 - Math.exp((-2 * Math.PI * 10) / sr);
  for (let c = 0; c < 2; c++) {
    const tmp = new Float32Array(total);
    const modes = plateModes.map(([f, q, g]) => {
      const detune = c === 0 ? 1 : (0.965 + rand() * 0.07);
      return { cf: bpCoefs(f * detune, q, sr), g, x1: 0, x2: 0, y1: 0, y2: 0 };
    });
    let gx1 = 0, gx2 = 0, gy1 = 0, gy2 = 0;
    let rx1 = 0, rx2 = 0, ry1 = 0, ry2 = 0;
    let chat = 0, snag = 0;
    for (let i = -2048; i < total; i++) {
      const w = rand() * 2 - 1;
      chat += ((rand() * 2 - 1) - chat) * chatAlpha;
      snag += ((rand() * 2 - 1) - snag) * snagAlpha;
      // spiky metallic stick-slip impulses + harsh abrasive tearing
      const spike = rand() < 0.025 ? (rand() * 2 - 1) * 3.6 : 0;
      const exc = fastTanh((w * 0.95 + spike) * (1.3 + Math.abs(chat) * 2.6));
      let metal = 0;
      for (let m = 0; m < modes.length; m++) {
        const ft = modes[m], cf = ft.cf;
        const y = cf[0] * exc + cf[1] * ft.x1 + cf[2] * ft.x2 - cf[3] * ft.y1 - cf[4] * ft.y2;
        ft.x2 = ft.x1; ft.x1 = exc; ft.y2 = ft.y1; ft.y1 = y;
        metal += y * ft.g;
      }
      const gr = grindF[0] * exc + grindF[1] * gx1 + grindF[2] * gx2 - grindF[3] * gy1 - grindF[4] * gy2;
      gx2 = gx1; gx1 = exc; gy2 = gy1; gy1 = gr;
      const rs = raspF[0] * exc + raspF[1] * rx1 + raspF[2] * rx2 - raspF[3] * ry1 - raspF[4] * ry2;
      rx2 = rx1; rx1 = exc; ry2 = ry1; ry1 = rs;
      const env = clamp(0.36 + snag * 13 + chat * 1.9, 0.04, 1.6);
      if (i >= 0) tmp[i] = fastTanh((metal * 0.8 + rs * 0.48 + gr * 2.4) * env);
    }
    makeSeamless(tmp, len, fade);
    buf.getChannelData(c).set(tmp.subarray(0, len));
  }
  for (let i = 0; i < 32; i++) {
    const at = 0.02 + rand() * 2.37;
    strike(buf, rand, at, 170 + rand() * 430, 0.023, 0.52, 0.65);
    strike(buf, rand, at, 800 + rand() * 1500, 0.016, 0.26, 0.54);
  }
  normalizeStereo(buf.getChannelData(0), buf.getChannelData(1), 0.26);
  return buf;
}

// Each pulse drives a damped panel with a short burst of force. Sharing the
// initial force across channels keeps the body of the hit intact in mono.
function strike(buf, rand, at, hz, decay, level, roughness) {
  const sr = buf.sampleRate;
  const start = Math.round(at * sr);
  const end = Math.min(buf.length - start, Math.ceil(6 * decay * sr));
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const pan = (rand() - 0.5) * (hz < 300 ? 0.1 : 0.85);
  const r = Math.exp(-1 / (sr * decay));
  const a = 2 * r * Math.cos(2 * Math.PI * hz / sr);
  const b = r * r;
  const force = Math.sin(2 * Math.PI * hz / sr) * level;
  const drive = Math.exp(-1.8 / (sr * decay));
  const color = Math.min(0.9, 6 * hz / sr);
  let grit = 0;
  let x = 0, y = 0, env = 1;
  for (let i = 0; i < end; i++) {
    const noise = (rand() * 2 - 1) * env * roughness;
    grit += color * (noise - grit);
    const z = a * x - b * y + force * (i ? noise * 0.22 : 1);
    y = x; x = z;
    const sample = z * (hz < 160 ? 0.9 : 0.38) + grit * level * 6;
    L[start + i] += sample * (1 - pan);
    R[start + i] += sample * (1 + pan);
    env *= drive;
  }
}

function buildImpactBuffers(ctx) {
  const sr = Math.min(ctx.sampleRate, 24000);
  const rand = makeRng(743);
  function make(kind) {
    const land = kind === 'land', rail = kind === 'rail', car = kind === 'car';
    const buf = ctx.createBuffer(2, Math.round(sr * (land ? 0.39 : 0.52)), sr);
    const base = land ? 56 : car ? 92 : rail ? 128 : 69;
    strike(buf, rand, 0, base, land ? 0.048 : 0.058, land ? 0.58 : car ? 0.61 : 0.43, 0.085);
    strike(buf, rand, 0.003, base * 1.72, 0.032, 0.42, 0.14);
    strike(buf, rand, 0.009, 268, 0.026, 0.27, 0.26);
    strike(buf, rand, 0.001, land ? 570 : 1320, land ? 0.023 : 0.012, land ? 0.42 : 0.24, 0.9);
    if (land) {
      for (let i = 0; i < 2; i++) {
        const at = 0.055 + i * 0.073;
        const amp = (0.12 + rand() * 0.3) * Math.exp(-at / 0.16);
        strike(buf, rand, at, base + 50 + rand() * 230, 0.023, amp, 0.25);
        strike(buf, rand, at, 500 + rand() * 300, 0.019, amp * 0.9, 0.82);
      }
    } else {
      // A light body hit is mostly a blunt impulse, with a quieter panel ring.
      strike(buf, rand, 0.006, 194, 0.042, 0.39, 0.42);
      strike(buf, rand, 0.013, 369, 0.029, 0.27, 0.35);
      strike(buf, rand, 0.002, 3460, 0.01, 0.2, 0.78);
      if (rail || car) {
        for (const f of [387, 672, 1170, 1865]) {
          strike(buf, rand, rand() * 0.016, f, rail ? 0.12 : 0.085, rail ? 0.23 : 0.11, 0.1);
        }
      }
    }
    return finish(buf);
  }

  // The shell folds in groups. Space the later buckles further apart and
  // let loose pieces settle after the large panels have stopped moving.
  function crush(kind) {
    const rail = kind === 'rail', car = kind === 'car';
    const buf = ctx.createBuffer(2, Math.round(sr * 0.96), sr);
    const folds = rail ? [0.02, 0.09, 0.21, 0.4] : car ? [0.04, 0.13, 0.19, 0.34, 0.48, 0.63] : [0.015, 0.06, 0.16, 0.285, 0.44];
    for (const at of folds) {
      const amp = Math.exp(-at / (car ? 0.37 : 0.32)) * (0.81 + 0.34 * rand());
      strike(buf, rand, at, 67 + rand() * 65, 0.045, amp * 0.34, 0.26);
      for (let j = 0; j < 9; j++) {
        const onset = at + rand() ** 1.6 * 0.11;
        strike(buf, rand, onset, 165 + rand() * 310, 0.035, amp * 0.35, 0.48);
        strike(buf, rand, onset, 505 + rand() * 1220, 0.021, amp * 0.24, 0.84);
      }
      // Dragging and tearing continue between the short panel strikes.
      strike(buf, rand, at, 910 + rand() * 900, 0.095, amp * 0.14, 0.64);
      if (rail) strike(buf, rand, at, 585 + rand() * 400, 0.104, 0.28 * amp, 0.15);
    }
    for (let k = 0; k < 84; k++) {
      const at = 0.09 + rand() * 0.77;
      const amp = (0.035 + rand() * 0.11) * Math.exp(-at / 0.49);
      strike(buf, rand, at, 820 + rand() * 5500, 0.006 + rand() * 0.024, amp, 0.33);
    }
    return finish(buf);
  }

  function finish(buf) {
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      // Short diffuse reflections carry the crunch past the initial compression.
      const early = Math.round(sr * (0.017 + ch * 0.003));
      const late = Math.round(sr * (0.043 - ch * 0.005));
      for (let i = 0; i < data.length; i++) {
        const echo = (i >= early ? data[i - early] * 0.23 : 0) + (i >= late ? data[i - late] * 0.17 : 0);
        data[i] = fastTanh(data[i] + echo);
      }
    }
    return buf;
  }
  return {
    wall: make('wall'), car: make('car'), land: make('land'), rail: make('rail'),
    crush: { wall: crush('wall'), car: crush('car'), rail: crush('rail') },
  };
}

function surfaceProps(s) {
  const roll = s.roll || 0, slide = s.slide || 0, tone = s.tone || 300;
  return {
    howl: s.howl || 0,
    low: s.low !== undefined ? s.low : clamp(0.16 + roll * 0.8, 0.08, 0.8),
    lowHz: s.lowHz !== undefined ? s.lowHz : clamp(tone * 0.45, 95, 220),
    high: s.high !== undefined ? s.high : clamp(roll * 0.7 + (tone > 1400 ? 0.35 : 0.1), 0.08, 0.95),
    highHz: s.highHz !== undefined ? s.highHz : clamp(tone, 380, 3200),
    grit: s.grit !== undefined ? s.grit : (s.howl ? 0 : clamp(roll * 1.1, 0, 1)),
    gritSlide: s.gritSlide !== undefined ? s.gritSlide : (s.howl ? 0 : clamp(slide * 1.2, 0, 1)),
    gritHz: s.gritHz !== undefined ? s.gritHz : clamp(tone * 1.5, 420, 3400),
    gritRate: s.gritRate !== undefined ? s.gritRate : 1,
    scrub: s.scrub !== undefined ? s.scrub : clamp((s.howl || 0) * 0.9 + 0.12, 0.08, 1),
    gain: s.gain !== undefined ? s.gain : 1,
    roll,
    slide,
  };
}

/** @param {{ volume?: number, surfaces?: object[], context?: AudioContext, output?: AudioNode }} [options] */
export function createAudio(options = {}) {
  const o = Object.assign({ volume: 0.8, surfaces: SURFACE_SOUND }, options);
  let ctx = null, world, master, bufs, squash;
  let squeal, scrub, roadLow, roadHigh, grit, wind, scrape;
  let material, rubMaterial;
  let worldKnock = 0, carKnock = 0, landKnock = 0, propKnock = 0, rub = 0;
  let muted = false;
  let hitTime = 0, hitEnergy = 0;
  let wallCool = 0, carCool = 0, landCool = 0;
  let lastWall = 0, lastCar = 0, lastLand = 0;
  let suspSmooth = 0, prevCar = null;
  const prevX = [0, 0, 0, 0];
  let seed = 17;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 8) / 16777216; };

  // Dirty-check cache for permanent AudioParams to avoid redundant scheduling.
  const pCache = new Float64Array(27);
  pCache.fill(NaN);
  function setP(idx, param, val, t, tc, eps) {
    const prev = pCache[idx];
    if (prev === prev && Math.abs(val - prev) <= eps) return;
    pCache[idx] = val;
    param.setTargetAtTime(val, t, tc);
  }

  const gain = (value, to) => { const g = ctx.createGain(); g.gain.value = value; if (to) g.connect(to); return g; };
  const filter = (type, frequency, Q, to) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = frequency; f.Q.value = Q; if (to) f.connect(to); return f; };
  const loopSrc = (buffer, to, offset = 0) => { const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.connect(to); s.start(0, offset); return s; };
  const safeDisconnect = (node) => { try { node.disconnect(); } catch (e) { /* already disconnected */ } };

  function start() {
    if (ctx) return;
    const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!o.context && !AC) return;
    ctx = o.context || new AC();
    squash = ctx.createDynamicsCompressor();
    squash.connect(o.output || ctx.destination);
    master = gain(0, squash);
    world = gain(1, master);
    bufs = {};
  }

  // The textures take about 70 ms to make on a laptop, several times that on a phone: one
  // per frame from the first update on, so the first touch does not stall; then the layers.
  const BUILD = [['pink', buildPinkBuffer], ['spray', buildSprayBuffer], ['wind', buildWindBuffer], ['grit', buildGritBuffer],
    ['squeal', buildSquealBuffer], ['scrape', buildScrapeBuffer], ['impacts', buildImpactBuffers]];
  let built = 0;
  function buildNext() {
    if (built < BUILD.length) { bufs[BUILD[built][0]] = BUILD[built][1](ctx); built++; }
    if (built === BUILD.length) { layers(); built++; }
  }

  function layers() {
    // Offset the axles in the loop so a four-wheel slide does not double the same waveform.
    squeal = [0, 1].map(axle => {
      const out = gain(0, world);
      const band = filter('bandpass', 1100, 0.88, out);
      const src = loopSrc(bufs.squeal, band, axle * 1.17);
      return { src, band, out, energy: 0, slide: 0 };
    });

    roadHigh = { out: gain(0, world) };
    roadHigh.filter = filter('bandpass', 1100, 0.75, roadHigh.out);
    roadHigh.src = loopSrc(bufs.spray, roadHigh.filter);

    scrub = { out: gain(0, world) };
    scrub.filter = filter('bandpass', 2200, 1.15, scrub.out);
    scrub.src = loopSrc(bufs.grit, scrub.filter);

    // 3. Road low (chassis structure-borne rumble + tire cavity resonance) — 3 nodes
    roadLow = { out: gain(0, world) };
    roadLow.filter = filter('lowpass', 220, 1.2, roadLow.out);
    roadLow.src = loopSrc(bufs.pink, roadLow.filter);

    // 4. Particulate grit (gravel pebbles, dirt clods, snow crunch, wet wheel-well droplets) — 3 nodes
    grit = { out: gain(0, world) };
    grit.filter = filter('bandpass', 1600, 0.9, grit.out);
    grit.src = loopSrc(bufs.grit, grit.filter);

    // 5. Aerodynamic wind (A-pillar low-mid buffeting + high glass boundary-layer rush) — 5 nodes
    wind = {
      lowG: gain(0, world),
      hiG: gain(0, world),
    };
    wind.lowF = filter('bandpass', 180, 0.65, wind.lowG);
    wind.hiF = filter('bandpass', 1100, 0.55, wind.hiG);
    wind.src = loopSrc(bufs.wind, wind.lowF);
    wind.src.connect(wind.hiF);

    // 6. Metallic scrape (sheet-metal tearing + coarse concrete/body structural grind) — 5 nodes
    scrape = {
      hiG: gain(0, world),
      loG: gain(0, world),
    };
    scrape.hiF = filter('bandpass', 1550, 0.7, scrape.hiG);
    scrape.loF = filter('bandpass', 360, 0.75, scrape.loG);
    scrape.src = loopSrc(bufs.scrape, scrape.hiF);
    scrape.src.connect(scrape.loF);
  }

  function fireImpact(kind, strength) {
    const t = ctx.currentTime;
    const power = clamp((strength - 0.7) / 16, 0, 1);
    const tires = kind === 'wall' && material === 'tires';
    const rail = kind === 'wall' && material === 'rail';
    const prop = kind === 'prop';
    const soft = kind === 'land' || prop || tires;
    const rate = (prop ? 1.6 : tires ? 0.84 : 1.05 - 0.12 * power) * (0.93 + rnd() * 0.14);
    const cut = soft ? 560 + power * 1150 : 2200 + Math.sqrt(power) * 6500;
    // Heavy hits can overlap for several tenths of a second in a pile-up.
    // Reserve headroom for their tails without changing the engine mix.
    hitEnergy *= Math.exp(-(t - hitTime) / 0.28);
    hitTime = t;
    const level = (0.075 + 0.56 * power ** 0.72) * (prop ? 0.4 : tires ? 0.58 : 1) / Math.sqrt(1 + hitEnergy);
    hitEnergy += (level / 0.635) ** 2;
    const surface = soft ? 'land' : rail ? 'rail' : kind;
    playHit(bufs.impacts[surface], t, rate, cut, level, power);
    const crush = clamp((power - 0.28) / 0.72, 0, 1);
    if (!soft && crush > 0) {
      playHit(bufs.impacts.crush[surface], t + rnd() * 0.015, 0.9 + rnd() * 0.24, cut,
        level * crush * (rail ? 0.68 : 1), crush);
    }
  }

  function playHit(buffer, t, rate, cut, level, power) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const flt = filter('lowpass', cut, 0.5, null);
    const out = gain(level, world);
    out.gain.setTargetAtTime(0, t + 0.06 + power * 0.62, 0.058 + power * 0.14);
    src.connect(flt);
    flt.connect(out);
    src.onended = () => { safeDisconnect(src); safeDisconnect(flt); safeDisconnect(out); };
    src.start(t);
  }

  if (o.context) start();
  else if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    // iOS only lets sound start from the end of a touch, so every gesture gets a try.
    const wake = () => {
      start();
      if (ctx && ctx.state !== 'running' && !document.hidden) {
        const p = ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
    };
    for (const name of ['keydown', 'pointerdown', 'pointerup', 'touchend']) addEventListener(name, wake);
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      const p = document.hidden ? ctx.suspend() : ctx.resume();
      if (p && p.catch) p.catch(() => {});
    });
  }

  return {
    options: o,
    /** The AudioContext, once the sound has started (null before). */
    get context() { return ctx; },
    /** Where the car's sounds go: plays through the same compressor and volume. */
    get output() { return world || null; },
    /** Intercom input after vehicle effects, still subject to volume, mute and compression. */
    get directOutput() { return master || null; },
    /** Route the compressed mix into a post effect. Omit the node to restore the original output. */
    setOutput(node) {
      if (!squash) return;
      squash.disconnect();
      squash.connect(node || o.output || ctx.destination);
    },
    /** Every physics step of the car being driven. */
    step(car) {
      const tel = car.tel;
      const wHit = tel.worldHit || 0;
      const cHit = tel.carHit || 0;
      const generic = (wHit > 0 || cHit > 0) ? 0 : (tel.hit || 0);
      if (Math.max(wHit, generic) > worldKnock) material = tel.contacts?.find(e => e.first && e.material !== 'car')?.material;
      worldKnock = Math.max(worldKnock, wHit, generic);
      carKnock = Math.max(carKnock, cHit);
      if (tel.impact > 2.2) landKnock = Math.max(landKnock, tel.impact);
      if (tel.propImpulse > 40) propKnock = Math.max(propKnock, tel.propImpulse / 140);
      if (tel.contacts?.length) {
        for (const e of tel.contacts) {
          const level = Math.min(Math.abs(e.slip), Math.sqrt(e.frictionWork) * 0.45) * (e.material === 'tires' ? 0.2 : 1);
          if (level > rub) { rub = level; rubMaterial = e.material; }
        }
      } else if (tel.scrape > rub) { rub = tel.scrape; rubMaterial = undefined; }
    },
    /** Every frame. on: false mutes. (The old update(dt, car, others, on) still works; others are kit/engine-audio's now.) */
    update(dt, car, on, legacyOn) {
      if (typeof on !== 'boolean') on = legacyOn !== false;
      if (!ctx || (!o.context && ctx.state !== 'running') || built <= BUILD.length) {
        if (ctx && built <= BUILD.length) buildNext();
        worldKnock = carKnock = landKnock = propKnock = rub = 0;
        return;
      }
      const t = ctx.currentTime;
      if (!on) {
        worldKnock = carKnock = landKnock = propKnock = rub = 0;
        if (!muted) {
          muted = true;
          setP(0, master.gain, 0, t, 0.05, 1e-4);
        }
        return;
      }
      muted = false;
      setP(0, master.gain, o.volume, t, 0.05, 1e-4);

      const tel = car.tel;
      const dtSafe = Math.max(dt, 1e-4);
      const speed = Math.hypot(tel.speed || 0, tel.vLat || 0);

      // --- impacts (one-shot, cooldown-gated, distinct by source) ---
      wallCool = Math.max(0, wallCool - dt);
      carCool = Math.max(0, carCool - dt);
      landCool = Math.max(0, landCool - dt);
      if (worldKnock > 0.9 && (wallCool <= 0 || worldKnock > lastWall * 1.6)) {
        fireImpact('wall', worldKnock);
        wallCool = 0.065; lastWall = worldKnock;
      }
      if (carKnock > 0.9 && (carCool <= 0 || carKnock > lastCar * 1.6)) {
        fireImpact('car', carKnock);
        carCool = 0.065; lastCar = carKnock;
      }
      if (landKnock > 2.2 && worldKnock <= 2.5 && (landCool <= 0 || landKnock > lastLand * 1.5)) {
        fireImpact('land', landKnock * 1.15);
        landCool = 0.08; lastLand = landKnock;
      } else if (propKnock > 0.5 && worldKnock <= 0.9 && carKnock <= 0.9 && wallCool <= 0) {
        fireImpact('prop', propKnock * 2.5);
        wallCool = 0.07; lastWall = propKnock;
      }
      worldKnock = carKnock = landKnock = propKnock = 0;

      // --- scrape (wall/guardrail metallic tear + coarse grind, or belly drag) ---
      const bellyRub = (tel.belly > 0 && speed > 0.6) ? speed * 0.45 : 0;
      const rubEff = Math.max(rub, bellyRub);
      const rail = rub > bellyRub && rubMaterial === 'rail';
      rub = 0;
      if (rubEff > 0.35) {
        const rn = clamp(rubEff / 22, 0, 1);
        const hiGain = rn ** 0.85 * 0.115 * (bellyRub > rubEff * 0.9 ? 0.35 : 1);
        const loGain = rn ** 0.8 * 0.245;
        setP(1, scrape.src.playbackRate, 0.68 + rn * 0.72, t, 0.05, 0.015);
        setP(2, scrape.hiF.frequency, (rail ? 1800 : 930) + rn * 940, t, 0.04, 25);
        setP(3, scrape.hiG.gain, hiGain, t, 0.035, 0.004);
        setP(4, scrape.loF.frequency, (rail ? 460 : 210) + rn * 170, t, 0.05, 10);
        setP(5, scrape.loG.gain, loGain, t, 0.04, 0.004);
      } else {
        setP(3, scrape.hiG.gain, 0, t, 0.045, 0.001);
        setP(5, scrape.loG.gain, 0, t, 0.045, 0.001);
      }

      // --- wheels: tyre squeal, scrub, road low/high, granular grit, water ---
      const nomLoad = ((car.spec && car.spec.mass) ? car.spec.mass * 9.81 : 13000) * 0.25;
      for (const axle of squeal) axle.energy = axle.slide = 0;
      let scrubLvl = 0, scrubHzSum = 0;
      let lowLvl = 0, lowHzSum = 0;
      let hiLvl = 0, hiHzSum = 0;
      let gritLvl = 0, gritHzSum = 0, gritRateSum = 0, gritSpeedSum = 0;
      let suspStep = 0;

      const sameCar = car === prevCar;
      prevCar = car;
      const wheels = car.wheels || [];
      for (let i = 0; i < wheels.length; i++) {
        const w = wheels[i];
        const curX = w.x || 0;
        if (sameCar && i < 4 && w.contact) {
          suspStep += Math.abs(curX - prevX[i]) / dtSafe;
        }
        if (i < 4) prevX[i] = curX;
        if (!w.contact || w.load === 0) continue;

        const rawSurf = o.surfaces[w.surface] || o.surfaces[0] || SURFACE_SOUND[0];
        const s = surfaceProps(rawSurf);
        const vWheel = Math.abs(w.vLong || 0);
        const slide = Math.hypot((w.omega || 0) * (w.R || 0.32) - (w.vLong || 0), w.vLat || 0);
        const loadFactor = clamp((w.load !== undefined ? w.load : nomLoad) / nomLoad, 0, 1.8);

        // Combine tyre energy within an axle, keeping front scrub independent of rear spin.
        const over = clamp(((w.slip || 0) - 0.87) / 0.72, 0, 1) * clamp((slide - 0.8) / 4, 0, 1);
        const pressure = w.absPulse < 1 ? w.absPulse : (w.abs ?? 1);
        const bite = 0.6 + 0.4 * pressure;
        const energy = (s.howl * over * bite) ** 2 * loadFactor;
        const axle = squeal[w.front ? 0 : 1];
        axle.energy += energy;
        axle.slide += slide * energy;

        // 2. Dry/wet rubber scrub (warns before squeal at slip 0.45..1.0 and underpins drift)
        const preSlip = clamp(((w.slip || 0) - 0.42) / 0.75, 0, 1) * clamp(slide / 3.2, 0, 1);
        const sc = s.scrub * preSlip * bite * Math.sqrt(loadFactor) * 0.25;
        scrubLvl += sc;
        scrubHzSum += (s.howl < 0.4 ? 2100 : 1060) * sc;

        // 3. Low-frequency chassis/cavity road rumble
        const rollNorm = Math.pow(clamp(vWheel / 36, 0, 1.4), 0.85);
        const slideNorm = clamp(slide / 10, 0, 1.2);
        const lAmt = (s.low * rollNorm + s.low * 0.42 * slideNorm) * 0.25 * s.gain;
        lowLvl += lAmt;
        lowHzSum += s.lowHz * lAmt;

        // 4. Mid-high tread air-pumping / wet hydrodynamic spray
        const hiExp = s.highHz > 1800 ? 1.55 : 1.25;
        const hiRoll = Math.pow(clamp(vWheel / 32, 0, 1.5), hiExp);
        const hAmt = (s.high * hiRoll + s.high * 0.65 * slideNorm) * 0.25 * s.gain;
        hiLvl += hAmt;
        hiHzSum += s.highHz * hAmt;

        // 5. Particulate grit (gravel stones, dirt clods, snow crunch, wet wheel-well drops)
        const gAmt = (s.grit * clamp(vWheel / 24, 0, 1.35) + s.gritSlide * clamp(slide / 7.5, 0, 1.35)) * 0.25 * s.gain;
        if (gAmt > 0.0005) {
          gritLvl += gAmt;
          gritHzSum += s.gritHz * gAmt;
          gritRateSum += s.gritRate * gAmt;
          gritSpeedSum += Math.max(vWheel, slide * 1.15) * gAmt;
        }
      }

      // Smooth suspension vertical motion to pump chassis road rumble on rough surfaces/kerbs
      suspSmooth += (clamp(suspStep * 0.25, 0, 3.5) - suspSmooth) * Math.min(1, dt * 14);
      const suspBoost = 1 + suspSmooth * 0.35;

      // Deep water wading splash
      const wade = tel.wade || 0;
      const wadeRush = wade > 0.01 ? clamp(wade * 2.5, 0, 1) * clamp(speed / 12, 0, 1.4) : 0;

      for (let i = 0; i < squeal.length; i++) {
        const axle = squeal[i];
        const id = i ? 22 : 6;
        const level = Math.min(1, Math.sqrt(axle.energy * 0.5));
        if (level > 0.005) {
          const slip = Math.min(1, axle.slide / axle.energy / 16);
          const pitch = (i ? 0.99 : 1.14) - 0.23 * slip;
          setP(id, axle.src.playbackRate, pitch, t, 0.045, 0.005);
          setP(id + 1, axle.band.frequency, pitch * (890 + 370 * level), t, 0.04, 15);
        }
        setP(id + 2, axle.out.gain, level * 0.206, t, 0.035, 0.001);
      }
      if (scrubLvl > 0.004) {
        const scHz = scrubHzSum / scrubLvl;
        setP(25, scrub.src.playbackRate, 0.58 + 0.26 * Math.min(1, scrubLvl), t, 0.04, 0.01);
        setP(9, scrub.filter.frequency, scHz, t, 0.06, 25);
        setP(10, scrub.out.gain, clamp(scrubLvl, 0, 1) * 0.205, t, 0.04, 0.003);
      } else {
        setP(10, scrub.out.gain, 0, t, 0.05, 0.001);
      }

      // --- apply road low rumble ---
      const lowTotal = clamp(lowLvl * suspBoost + wadeRush * 0.35, 0, 1.35);
      if (lowTotal > 0.003) {
        setP(26, roadLow.src.playbackRate, clamp(0.63 + speed * 0.016, 0.63, 1.5), t, 0.08, 0.008);
        const lHz = lowLvl > 0.001 ? lowHzSum / lowLvl : 165;
        setP(11, roadLow.filter.frequency, clamp(lHz + speed * 2.1 + wadeRush * 90, 90, 360), t, 0.07, 8);
        setP(12, roadLow.out.gain, lowTotal * 0.47, t, 0.06, 0.003);
      } else {
        setP(12, roadLow.out.gain, 0, t, 0.06, 0.001);
      }

      // --- apply road high air-pumping / wet spray ---
      const hiTotal = clamp(hiLvl + wadeRush * 0.65, 0, 1.4);
      if (hiTotal > 0.003) {
        const hHz = hiLvl > 0.001 ? hiHzSum / hiLvl : 1800;
        const speedLift = hHz > 1800 ? speed * 18 : speed * 7;
        setP(13, roadHigh.filter.frequency, clamp(hHz + speedLift, 420, 4800), t, 0.07, 20);
        setP(14, roadHigh.out.gain, hiTotal * (hHz > 1800 ? 0.36 : 0.26), t, 0.06, 0.003);
      } else {
        setP(14, roadHigh.out.gain, 0, t, 0.06, 0.001);
      }

      // --- apply granular grit (gravel/dirt/snow/wet droplets) ---
      if (gritLvl > 0.004) {
        const gHz = gritHzSum / gritLvl;
        const gRate = gritRateSum / gritLvl;
        const gSpd = gritSpeedSum / gritLvl;
        const rate = clamp((0.42 + (gSpd / 20) * 0.58) * gRate, 0.4, 2.5);
        setP(15, grit.src.playbackRate, rate, t, 0.06, 0.015);
        setP(16, grit.filter.frequency, clamp(gHz * (0.88 + 0.25 * clamp(gSpd / 25, 0, 1)), 380, 4600), t, 0.06, 20);
        setP(17, grit.out.gain, clamp(gritLvl, 0, 1.25) * 0.52, t, 0.05, 0.004);
      } else {
        setP(17, grit.out.gain, 0, t, 0.06, 0.001);
      }

      // --- aerodynamic wind (two-layer: A-pillar buffeting + high boundary-layer glass rush) ---
      // (in another car's wake the air comes at it slower: drag goes as its square)
      const airV = Math.hypot(speed, (car.body && car.body.vy) || 0) * Math.sqrt(1 - clamp(tel.draft || 0, 0, 0.9));
      if (airV > 2.5) {
        const dragArea = (car.spec && car.spec.aero && car.spec.aero.dragArea) || 0.62;
        const aeroScale = clamp(Math.sqrt(dragArea / 0.62), 0.85, 1.35);
        const yawShare = clamp(Math.abs(tel.vLat || 0) / Math.max(airV, 8), 0, 1);
        const yawBoost = 1 + 0.35 * yawShare;
        const vNorm = clamp(airV / 55, 0, 1.5);
        const lowWindG = Math.pow(vNorm, 1.85) * 0.245 * aeroScale * yawBoost;
        const hiWindG = Math.pow(clamp(airV / 56, 0, 1.5), 2.25) * 0.19 * aeroScale * (1 + 0.2 * yawShare);
        setP(18, wind.lowF.frequency, clamp(135 + airV * 4.2, 130, 460), t, 0.1, 8);
        setP(19, wind.lowG.gain, lowWindG, t, 0.1, 0.003);
        setP(20, wind.hiF.frequency, clamp(820 + airV * 44, 800, 4200), t, 0.1, 25);
        setP(21, wind.hiG.gain, hiWindG, t, 0.1, 0.003);
      } else {
        setP(19, wind.lowG.gain, 0, t, 0.1, 0.001);
        setP(21, wind.hiG.gain, 0, t, 0.1, 0.001);
      }
    },
  };
}
