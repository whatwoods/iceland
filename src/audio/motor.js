import { unit } from './voices.js';

// 行驶时以内核的轴端扭矩区分驱动、滑行、反拖。车库试音台只有模拟踏板和转速。
export function createMotor(ctx, to) {
  let out, lp, tones;
  return (car, on, level) => {
    const t = ctx.currentTime, tel = car.tel, hz = Math.max(0, tel.rpm || 0) / 60;
    const v = unit(Math.abs(tel.speed || 0) / 6);
    if (!on || !level || v < .006) {
      if (!tones) return;
      out.gain.setTargetAtTime(0, t, .035);
      for (const { o } of tones) o.stop(t + .3);
      tones = out = lp = null;
      return;
    }
    const pt = car.powertrain;
    const load = pt ? unit(pt.st.torque / pt.maxTorque) : tel.throttle;
    const drag = pt ? unit(-pt.st.torque / car.spec.engine.braking) : 0;
    if (!tones) {
      out = ctx.createGain(); lp = ctx.createBiquadFilter();
      out.gain.value = 0; lp.connect(out); out.connect(to);
      tones = [['triangle', 4], ['sine', 9.6], ['sine', 24]].map(([type, order]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; g.gain.value = 0; o.connect(g); g.connect(lp); o.start(t);
        return { o, order, gain: g.gain };
      });
    }
    out.gain.setTargetAtTime(level * v * (.105 + .55 * load + .31 * drag), t, .05);
    lp.frequency.setTargetAtTime(900 + 3500 * load + 1250 * drag + hz * 4, t, .06);
    tones[0].gain.setTargetAtTime(.53 - .22 * drag, t, .05);
    tones[1].gain.setTargetAtTime(.22 + .12 * load + .32 * drag, t, .05);
    tones[2].gain.setTargetAtTime(.016 + .048 * load, t, .05);
    for (const { o, order } of tones) o.frequency.setTargetAtTime(Math.min(9000, 30 + hz * order), t, .02);
  };
}
