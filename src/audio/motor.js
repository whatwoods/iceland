// 电机只在车轮转动时起振，收油时带回收声。
export function createMotor(ctx, to) {
  let out, lp, tones;
  return (car, on, level) => {
    const t = ctx.currentTime, tel = car.tel, hz = Math.max(0, tel.rpm || 0) / 60, load = tel.throttle || 0;
    const v = Math.min(1, Math.abs(tel.speed || 0) / 6), regen = load < .05 ? .35 : 0;
    if (!on || !level || v < .006) {
      if (!tones) return;
      out.gain.setTargetAtTime(0, t, .035);
      for (const { o } of tones) o.stop(t + .3);
      tones = out = lp = null;
      return;
    }
    if (!tones) {
      out = ctx.createGain(); lp = ctx.createBiquadFilter();
      out.gain.value = 0; lp.connect(out); out.connect(to);
      tones = [['triangle', 4, .5], ['sine', 9.6, .32], ['sawtooth', 24, .06]].map(([type, order, gain]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; g.gain.value = gain; o.connect(g); g.connect(lp); o.start(t);
        return { o, order };
      });
    }
    out.gain.setTargetAtTime(level * v * (.12 + .55 * load + regen * .5), t, .05);
    lp.frequency.setTargetAtTime(900 + 3800 * load + hz * 4, t, .06);
    for (const { o, order } of tones) o.frequency.setTargetAtTime(Math.min(9000, 30 + hz * order), t, .02);
  };
}
