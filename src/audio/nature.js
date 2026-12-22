// 环境：天气的风、雨、风沙、海浪、溪流、瀑布、螺旋桨。两份噪声供全部滤波器。
import { MIX } from './mix.js';
export function createNature(ctx, room, drive, white, brown) {
  const band = (source, type, hz, q, to) => {
    const f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = type; f.frequency.value = hz; f.Q.value = q; g.gain.value = 0;
    source.connect(f); f.connect(g); g.connect(to || room);
    return { f: f.frequency, g: g.gain };
  };
  const low = band(brown, 'lowpass', 320, 0.6), howl = band(white, 'bandpass', 620, 3.2);
  const rainHi = band(white, 'bandpass', 5200, 0.45), rainLo = band(white, 'lowpass', 1100, 0.5);
  const surf = band(brown, 'lowpass', 780, 0.55), foam = band(white, 'bandpass', 1500, 0.55);
  const stream = band(white, 'lowpass', 2800, 0.65), fall = band(brown, 'lowpass', 1500, 0.4);
  const propGain = ctx.createGain(), propLP = ctx.createBiquadFilter(), prop = ctx.createOscillator();
  propGain.gain.value = 0; propLP.type = 'lowpass'; propLP.frequency.value = 530;
  prop.type = 'sawtooth'; prop.connect(propLP); propLP.connect(propGain); propGain.connect(drive); prop.start();
  // 会车：离得近、相对速度大才响。
  const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null, pass = band(white, 'bandpass', 900, 0.7, pan || drive);
  if (pan) pan.connect(drive);
  let gust = 0, aim = 0, next = 0;
  return (f, dt) => {
    const t = ctx.currentTime, phase = 0.5 + 0.5 * Math.sin(t * 0.85), open = 1 - (f.cover || 0);
    const set = (p, v, tc) => p.setTargetAtTime(v, t, tc);
    if ((next -= dt) < 0) { next = 0.7 + Math.random() * 2.6; aim = Math.random(); }
    gust += (aim - gust) * Math.min(1, dt * 0.9);
    const w = (f.wind || 0) * open, inside = f.hood ? 0.6 : 1;
    set(low.g, MIX.weather * w * (0.45 + 0.9 * gust), 0.3);
    set(low.f, 180 + 420 * w * (0.5 + gust), 0.3);
    set(howl.g, MIX.weather * 0.22 * w * w * gust + MIX.sand * (f.sand || 0) * open, 0.3);
    set(howl.f, 430 + 520 * gust + 900 * (f.sand || 0), 0.4);
    set(rainHi.g, MIX.rainHi * (f.rain || 0) * open * inside, 0.4);
    set(rainLo.g, MIX.rainLo * (f.rain || 0) * open, 0.4);
    set(surf.g, (f.surf || 0) * (0.09 + MIX.surf * phase), 0.22);
    set(foam.g, (f.surf || 0) * MIX.foam * phase * phase * phase, 0.28);
    set(stream.g, (f.stream || 0) * MIX.stream, 0.15);
    set(fall.g, (f.fall || 0) * MIX.fall, 0.2);
    let best = 0, side = 0, rel = 0;
    const me = f.car.body, sn = Math.sin(f.car.tel.heading), cs = Math.cos(f.car.tel.heading);
    for (const o of f.near) {
      const dx = o.body.x - me.x, dz = o.body.z - me.z, d2 = dx * dx + dz * dz;
      const v = Math.hypot(o.body.vx - me.vx, o.body.vz - me.vz), k = Math.min(1.4, v / 30) ** 2 / (1 + d2 / 25) * (o.heavy ? 1.6 : 1);
      if (k > best) { best = k; rel = v; side = (dz * sn - dx * cs) / (Math.sqrt(d2) + .1); }
    }
    set(pass.g, best * MIX.pass, 0.05);
    set(pass.f, 700 + 30 * rel, 0.05);
    if (pan) set(pan.pan, side * 0.8, 0.05);
    const gap = f.planeGap === undefined ? Infinity : f.planeGap;
    set(propGain.gain, MIX.prop / (1 + (gap / 65) * (gap / 65)), 0.12);
    set(prop.frequency, 67 + 8 * Math.tanh(gap / 35), 0.09);
  };
}
/** 冲进水里那一下。 */
export function splash(ctx, to, level) {
  const n = Math.round(ctx.sampleRate * 0.4), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-6 * i / n);
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime;
  s.buffer = b; f.type = 'lowpass'; g.gain.value = level;
  f.frequency.setValueAtTime(2600, t);
  f.frequency.exponentialRampToValueAtTime(320, t + 0.35);
  s.connect(f); f.connect(g); g.connect(to);
  s.onended = () => g.disconnect();
  s.start();
}
/** 隧道冲激：1.6 秒，越往后越暗。只在隧道里接上卷积器。 */
export function tunnelReverb(ctx, drive, master) {
  let conv = null, wet = null, on = false;
  function build() {
    const sr = ctx.sampleRate, n = Math.floor(sr * 1.6), b = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let lp = 0, e = 0;
      for (let i = Math.floor(sr * 0.012); i < n; i++) {
        const u = i / sr;
        lp += (Math.random() * 2 - 1 - lp) * (0.15 + 0.8 * Math.exp(-u * 2.2));
        d[i] = lp * Math.exp(-u * 4.2); e += d[i] * d[i];
      }
      const k = 1 / Math.sqrt(e || 1);
      for (let i = 0; i < n; i++) d[i] *= k;
    }
    conv = ctx.createConvolver(); conv.normalize = false; conv.buffer = b;
    wet = ctx.createGain(); wet.gain.value = 0; conv.connect(wet); wet.connect(master);
  }
  return (cover) => {
    if (cover > 0 && !on) { if (!conv) build(); drive.connect(conv); on = true; }
    if (!on) return;
    wet.gain.setTargetAtTime(cover * MIX.tunnel, ctx.currentTime, 0.12);
    if (cover === 0 && wet.gain.value < 0.002) { drive.disconnect(conv); on = false; }
  };
}
