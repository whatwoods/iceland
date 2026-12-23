// 声音总线。引擎和底盘来自内核 kit，这里只管环境、电机、提示音和音乐。
import { createAudio as createChassis, SURFACE_SOUND } from '../core/kit/audio.js';
import { createEngineAudio } from '../core/kit/engine-audio/index.js';
import { onAudio, unlockOn, suspend } from './out.js';
import { createMusic } from './music.js';
import { createNature, splash, tunnelReverb } from './nature.js';
import { createMotor } from './motor.js';
import { createNear } from './near.js';
import { MIX } from './mix.js';
const noise = (ctx, sec, brown) => {
  const n = Math.round(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  let a = brown ? 12 : 11, y = 0;
  for (let i = 0; i < n; i++) {
    a = (Math.imul(a, 1664525) + 1013904223) | 0;
    const x = (a >>> 8) / 8388608 - 1;
    d[i] = brown ? (y = 0.995 * y + 0.05 * x) : x;
  }
  if (brown) for (let i = 0; i < 2048; i++) d[i] = d[i] * (i / 2048) + d[n - 2048 + i] * (1 - i / 2048);
  const s = ctx.createBufferSource(); s.buffer = b; s.loop = true;
  if (brown) s.loopEnd = (n - 2048) / ctx.sampleRate;
  s.start(0);
  return s;
};
const NONE = [];
// 下标是 src/drive/surfaces.js 的台面：柏油 砂石 黑沙 苔藓 熔岩 雪 冰。黑沙是火山砾，比海滩沙粗。
const SURFACES = [
  SURFACE_SOUND[0], SURFACE_SOUND[2], { ...SURFACE_SOUND[5], grit: 0.6, gritHz: 1050 }, SURFACE_SOUND[4],
  { howl: 0.25, roll: 0.3, slide: 0.4, tone: 360, low: 0.7, lowHz: 125, high: 0.3, highHz: 900, grit: 0.85, gritSlide: 1, gritHz: 1350, gritRate: 0.9, scrub: 0.5, gain: 0.32 },
  SURFACE_SOUND[6], SURFACE_SOUND[7],
];
const NOTES = {
  click: [370], rewind: [990, 742, 494], count: [440], start: [880], gate: [660, 825], lastLap: [740, 554, 880], finish: [523, 659, 1047], unlock: [392, 494, 659],
};
export function createAudio(target) {
  let ctx = null, n = null, chassis = null, nature = null, motor = null, tunnel = null, volume = 0.65, acc = 0, level = { engine: 1, tyres: 1, nature: 1, effects: 1 }, splashes = 0;
  const music = createMusic(), near = createNear();
  const engines = createEngineAudio({ context: () => ctx, output: () => (n ? n.engine : null), voices: 3, reach: 120 });
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  onAudio((c, out) => {
    ctx = c; n = {};
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.006; comp.release.value = 0.25;
    comp.connect(out);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 35; hp.connect(comp);
    n.master = gain(MIX.master * volume, hp);
    n.drive = gain(0, n.master); n.engine = gain(MIX.engine, n.drive); n.chassis = gain(MIX.chassis, n.drive);
    n.room = gain(0, n.master); n.ui = gain(MIX.ui * level.effects, n.master);
    n.wild = gain(level.nature, n.room); n.wildDrive = gain(level.nature, n.drive);
    chassis = createChassis({ context: c, output: n.chassis, surfaces: SURFACES });
    nature = createNature(c, n.wild, n.wildDrive, noise(c, 2.3), noise(c, 3.1, true));
    motor = createMotor(c, n.drive);
    tunnel = tunnelReverb(c, n.drive, n.master);
  });
  unlockOn(target);
  return {
    mix: MIX, engines,
    step(car) { if (chassis) chassis.step(car); engines.step(car); },
    /** f：{ mode, car, x, y, race, traffic, splashes, cover, stalled, hood, wind, rain, sand, surf, stream, fall, planeGap } */
    frame(dt, f) {
      const on = f.mode === 'drive', electric = !!f.car.spec.engine.electric;
      f.near = on ? near.update(dt, f.x, f.y, f.race, f.traffic || NONE) : NONE;
      // 内核认 engine.electric：自己的车不出引擎声，附近的车照常；电机由 motor.js 出。
      engines.update(dt, f.car, on, f.near);
      if (!ctx || ctx.state !== 'running') return;
      chassis.update(dt, f.car, on);
      if (on && f.splashes > splashes) splash(ctx, n.drive, MIX.splash * Math.min(1, Math.abs(f.car.tel.speed) / 14));
      splashes = f.splashes;
      if ((acc += dt) < 1 / 30) return;
      const t = ctx.currentTime;
      n.drive.gain.setTargetAtTime(on ? MIX.drive : 0, t, on ? 0.2 : 0.06);
      n.room.gain.setTargetAtTime(MIX.room[f.mode], t, 0.2);
      n.engine.gain.setTargetAtTime(f.stalled ? 0 : MIX.engine * level.engine, t, 0.08);
      n.chassis.gain.setTargetAtTime(MIX.chassis * level.tyres, t, 0.05);
      motor(f.car, on && electric, MIX.motor * level.engine);
      tunnel(on ? f.cover || 0 : 0);
      nature(f, acc);
      acc = 0;
    },
    chime(kind, stars = 1, delay = 0) {
      if (!n || ctx.state !== 'running') return;
      (NOTES[kind] || [659, 831, 988].slice(0, stars)).forEach((hz, i) => {
        const t = ctx.currentTime + delay + i * 0.11, length = kind === 'click' ? 0.055 : kind === 'start' ? 0.36 : 0.18;
        const o = ctx.createOscillator(), env = gain(0.0001, n.ui);
        o.frequency.setValueAtTime(hz, t);
        o.frequency.exponentialRampToValueAtTime(hz * (kind === 'click' ? 0.72 : 0.995), t + length);
        env.gain.setValueAtTime(0.0001, t);
        env.gain.exponentialRampToValueAtTime(kind === 'click' ? 0.022 : 0.062, t + 0.009);
        env.gain.exponentialRampToValueAtTime(0.0001, t + length);
        o.connect(env); o.start(t); o.stop(t + length);
        o.onended = () => { o.disconnect(); env.disconnect(); };
      });
    },
    /** 分组音量：engine、tyres、nature、effects，0–1。 */
    setLevel(key, v) {
      level[key] = v;
      if (!n) return;
      if (key === 'effects') n.ui.gain.setTargetAtTime(MIX.ui * v, ctx.currentTime, 0.05);
      if (key === 'nature') for (const g of [n.wild, n.wildDrive]) g.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
    },
    race: music.race, setMusicVolume: music.setVolume, suspend,
    setVolume(v) { volume = v; if (n) n.master.gain.setTargetAtTime(MIX.master * v, ctx.currentTime, 0.05); },
  };
}
