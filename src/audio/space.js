import { MIX } from './mix.js';

// 两种双声道冲激。隧道早反射密，峡谷隔一阵才听到对岸，越晚越暗。
function impulse(ctx, gorge) {
  const sr = ctx.sampleRate, n = Math.floor(sr * (gorge ? 1.95 : 1.38));
  const b = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let lp = 0, energy = 0;
    for (let i = Math.floor(sr * (gorge ? .08 : .012)); i < n; i++) {
      const t = i / sr;
      lp += (Math.random() * 2 - 1 - lp) * (.12 + .7 * Math.exp(-t * 3));
      d[i] = lp * Math.exp(-t * (gorge ? 3.4 : 5.4));
      energy += d[i] * d[i];
    }
    const k = .78 / Math.sqrt(energy || 1);
    for (let i = 0; i < n; i++) d[i] *= k;
    for (let i = 1; i <= 4; i++) d[Math.round(sr * ((gorge ? .104 : .018) * i + .003 * c))] += .57 / i;
  }
  return b;
}

export function createSpace(ctx, drive, room, master) {
  const cabin = ctx.createBiquadFilter();
  cabin.type = 'lowpass'; cabin.frequency.value = 16000; cabin.Q.value = -3;
  drive.connect(cabin); room.connect(cabin); cabin.connect(master);
  function send(gorge) {
    let ir, conv, g, end = 0;
    return level => {
      const t = ctx.currentTime;
      if (level > .01 && !conv) {
        if (!ir) ir = impulse(ctx, gorge);
        conv = ctx.createConvolver(); conv.normalize = false; conv.buffer = ir;
        g = ctx.createGain(); g.gain.value = 0;
        drive.connect(conv); conv.connect(g); g.connect(cabin);
      }
      if (!conv) return;
      if (level > .01) end = t + 1;
      g.gain.setTargetAtTime(level * MIX.tunnel, t, .135);
      if (t >= end) { drive.disconnect(conv); g.disconnect(); conv.disconnect(); conv = null; }
    };
  }
  const tunnel = send(false), canyon = send(true);
  let echo, pan, wet, hp, stop = 0;
  return (f, on) => {
    const t = ctx.currentTime, cover = on ? f.cover || 0 : 0;
    cabin.frequency.setTargetAtTime(f.cabin ? 1320 : 16000, t, .075);
    tunnel(cover);
    canyon(on ? (1 - cover) * (f.canyon || 0) * .84 : 0);
    const wall = f.wall || 0, rail = f.rail || 0, level = on ? .29 * wall + .21 * rail : 0;
    if (level > .01 && !echo) {
      echo = ctx.createDelay(.15); wet = ctx.createGain(); wet.gain.value = 0;
      hp = ctx.createBiquadFilter(); hp.type = 'highpass';
      pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      drive.connect(echo); echo.connect(hp); hp.connect(wet);
      if (pan) { wet.connect(pan); pan.connect(cabin); } else wet.connect(cabin);
    }
    if (!echo) return;
    if (level > .01) stop = t + .42;
    echo.delayTime.setTargetAtTime(wall ? .103 - .054 * wall : .036 - .025 * rail, t, .074);
    hp.frequency.setTargetAtTime(wall ? 120 : 470, t, .05);
    wet.gain.setTargetAtTime(level, t, .048);
    if (pan) pan.pan.setTargetAtTime(.86 * (f.side || 0), t, .05);
    if (t >= stop) {
      drive.disconnect(echo); echo.disconnect(); hp.disconnect(); wet.disconnect();
      if (pan) pan.disconnect();
      echo = null;
    }
  };
}
