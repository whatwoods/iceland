// 电机：转矩基波、齿轮啮合、逆变器三路，松油门时动能回收也出声。
export function createMotor(ctx, to) {
  const out = ctx.createGain(), lp = ctx.createBiquadFilter();
  out.gain.value = 0; lp.type = 'lowpass'; lp.frequency.value = 3000; lp.connect(out); out.connect(to);
  const tones = [['triangle', 4, 0.5], ['sine', 9.6, 0.32], ['sawtooth', 24, 0.06]].map(([type, order, level]) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; g.gain.value = level; o.connect(g); g.connect(lp); o.start();
    return { o, order };
  });
  return (car, on, level) => {
    const t = ctx.currentTime, tel = car.tel, hz = Math.max(0, tel.rpm || 0) / 60, load = tel.throttle || 0;
    const v = Math.min(1, Math.abs(tel.speed || 0) / 6), regen = load < 0.05 ? 0.35 : 0;
    out.gain.setTargetAtTime(on ? level * v * (0.12 + 0.55 * load + regen * 0.5) : 0, t, 0.05);
    lp.frequency.setTargetAtTime(900 + 3800 * load + hz * 4, t, 0.06);
    for (const { o, order } of tones) o.frequency.setTargetAtTime(Math.min(9000, 30 + hz * order), t, 0.02);
  };
}
