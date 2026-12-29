// 单声道纹理按需生成。各层随机错位，尾巴多做 80 ms 等功率叠到开头。
const SR = 24000, rand = Math.random;
export const unit = x => Math.min(1, Math.max(0, x));
export function texture(ctx, kind) {
  // 每两米一道板缝，前后轴相隔半拍，连续变速不受画面帧率限制。
  if (kind === 'deck') {
    const b = ctx.createBuffer(1, SR, SR), d = b.getChannelData(0);
    const plank = impact(ctx, 'plank').getChannelData(0);
    for (let j = 0; j < 20; j++) {
      const offset = Math.round(j * SR / 20), gain = (j % 2 ? .48 : .85) + rand() * .22;
      for (let i = 0; i < plank.length; i++) d[(offset + i) % SR] += plank[i] * gain;
    }
    return b;
  }
  const n = Math.round(SR * (2.4 + rand() * 1.4)), fade = 1920;
  const b = ctx.createBuffer(1, n, SR), d = b.getChannelData(0), a = new Float32Array(n + fade);
  const grain = kind === 'grain' || kind === 'roof';
  let lp = 0, env = 0;
  for (let i = 0; i < a.length; i++) {
    const x = rand() * 2 - 1;
    lp += .021 * (x - lp);
    if (grain) {
      env *= .963;
      if (rand() < (kind === 'roof' ? .006 : .023)) env += rand() ** 3;
      a[i] = (env + .022) * x;
    } else a[i] = kind === 'body' ? 4 * lp : x;
  }
  d.set(a.subarray(0, n));
  for (let i = 0; i < fade; i++) {
    const t = i / fade * Math.PI * .5;
    d[i] = a[n + i] * Math.cos(t) + a[i] * Math.sin(t);
  }
  return b;
}

// 一次只用一个源放完一组声响，包括泛音和回弹。包络两头归零。
export function note(ctx, to, buffer, level, rate = 1, pan = 0, delay = 0) {
  const s = ctx.createBufferSource(), g = ctx.createGain();
  s.buffer = buffer; s.playbackRate.value = rate; g.gain.value = level;
  const p = pan && ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  s.connect(g);
  if (p) { p.pan.value = pan; g.connect(p); p.connect(to); } else g.connect(to);
  s.onended = () => { s.disconnect(); g.disconnect(); if (p) p.disconnect(); };
  s.start(ctx.currentTime + delay);
  return { source:s, gain:g.gain };
}

// 实录泥泡多在 130–300 Hz，水滴约 1 kHz。碰撞用非整数倍频模拟不同材质。
const hits = {
  bubble: [.24, 123, 1.7, .08], drip: [.23, 830, 1.45, .012],
  floe: [.45, 278, .96, .25], stone: [.11, 860, .9, .46],
  plank: [.16, 125, .88, .28], splash: [.53, 210, .62, .96],
};
function impact(ctx, kind) {
  const [seconds, hz, ratio, hiss] = hits[kind], n = Math.round(SR * seconds);
  const b = ctx.createBuffer(1, n, SR), d = b.getChannelData(0);
  let phase = 0, lp = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n, t = i / SR;
    phase += 2 * Math.PI * hz * (1 + (ratio - 1) * (1 - Math.exp(-u * 6))) / SR;
    const x = rand() * 2 - 1;
    lp += (.06 + .76 * Math.exp(-u * 5)) * (x - lp);
    const ring = Math.sin(phase) + .45 * Math.sin(phase * 2.31) + .24 * Math.sin(phase * 4.67);
    const body = kind === 'floe' ? .37 * Math.sin(phase * 13.3) + .13 * Math.sin(phase * 18.1) : 0;
    const env = Math.min(1, t * (kind === 'splash' ? 45 : 1000)) * Math.exp(-u * 6) * (1 - u);
    d[i] = env * ((ring * .52 + body) * (1 - hiss) + lp * hiss);
  }
  return b;
}

export function voices(ctx) {
  const loops = new Map(), buffers = new Map();
  function hit(to, kind, level, rate = 1, pan = 0, delay = 0) {
    if (level < .001) return;
    if (!buffers.has(kind)) buffers.set(kind, impact(ctx, kind));
    note(ctx, to, buffers.get(kind), level, rate, pan, delay);
  }
  function band(id, to, kind, hz, q, amount, rate = 1, tc = .12, pan = null) {
    const t = ctx.currentTime;
    let v = loops.get(id);
    if (amount < .0005) {
      if (!v) return;
      if (v.end === 0) {
        v.g.gain.setTargetAtTime(0, t, .055);
        v.end = t + .45;
      }
      if (t >= v.end) { v.s.stop(t); loops.delete(id); }
      return;
    }
    if (!v) {
      if (!buffers.has(kind)) buffers.set(kind, texture(ctx, kind));
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = buffers.get(kind); s.loop = true; s.playbackRate.value = rate;
      f.type = q ? 'bandpass' : 'lowpass'; f.frequency.value = hz; f.Q.value = q;
      g.gain.value = 0; s.connect(f); f.connect(g);
      const p = pan !== null && ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (p) { g.connect(p); p.connect(to); } else g.connect(to);
      s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); if (p) p.disconnect(); };
      s.start(t, rand() * s.buffer.duration);
      v = { s, f, g, p };
      loops.set(id, v);
    }
    v.end = 0;
    v.g.gain.setTargetAtTime(amount, t, tc);
    v.f.frequency.setTargetAtTime(hz, t, tc);
    v.s.playbackRate.setTargetAtTime(rate, t, tc);
    if (v.p) v.p.pan.setTargetAtTime(pan, t, tc);
  }
  return { band, hit };
}
