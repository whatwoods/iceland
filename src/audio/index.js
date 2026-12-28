// 声音总线。引擎和底盘来自内核 kit，这里只管环境、电机、提示音和音乐。
import { recordings } from './recordings.js';
import { createRoad } from './road.js';
import { createSpace } from './space.js';
import { createEngineAudio } from '../core/kit/engine-audio/index.js';
import { onAudio, unlockOn, suspend } from './out.js';
import { createMusic } from './music.js';
import { createNature } from './nature.js';
import { audition } from './audition.js';
import { createMotor } from './motor.js';
import { createNear } from './near.js';
import { MIX } from './mix.js';
const NONE = [];
const NOTES = {
  click: [370], rewind: [990, 742, 494], count: [440], start: [880], gate: [660, 825], lastLap: [740, 554, 880], finish: [523, 659, 1047], unlock: [392, 494, 659],
};
export function createAudio(target) {
  let ctx = null, n = null, chassis = null, nature = null, motor = null, space = null, volume = 0.65, acc = 0;
  let recorded, rich = true;
  const level = { engine: 1, tyres: 1, nature: 1, effects: 1 };
  const music = createMusic(), near = createNear(), studio = audition();
  const engines = createEngineAudio({ context: () => ctx, output: () => (n ? n.engine : null), voices: 3, reach: 120 });
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  onAudio((c, out) => {
    ctx = c; n = {};
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.006; comp.release.value = 0.25;
    comp.connect(out);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 35; hp.connect(comp);
    n.master = gain(MIX.master * volume, hp);
    n.drive = gain(0); n.engine = gain(MIX.engine, n.drive); n.chassis = gain(MIX.chassis, n.drive);
    n.room = gain(0); n.ui = gain(MIX.ui * level.effects, n.master);
    n.wild = gain(level.nature, n.room); n.wildDrive = gain(level.nature, n.drive);
    recorded = recordings(c, n);
    recorded.enable(rich);
    chassis = createRoad(c, n.chassis, recorded);
    nature = createNature(c, n.wild, n.wildDrive, recorded);
    motor = createMotor(c, n.engine);
    space = createSpace(c, n.drive, n.room, n.master);
  });
  unlockOn(target);
  return {
    mix: MIX, engines, audition: studio.set,
    bump({ car, closing, left }) { recorded?.bump(car.core, closing, left); },
    step(car) { chassis?.step(car); recorded?.step(car); engines.step(car); },
    /** f：{ mode, car, x, y, race, traffic, splashes, cover, stalled, cabin, wind, rain, sand, surf, stream, fall, planeGap } */
    frame(dt, f) {
      const on = f.mode === 'drive', electric = !!f.car.spec.engine.electric;
      f.near = on ? near.update(dt, f.x, f.y, f.race, f.traffic || NONE, f.roads) : NONE;
      // 内核认 engine.electric：自己的车不出引擎声，附近的车照常；电机由 motor.js 出。
      engines.update(dt, f.car, on && !!volume && !!level.engine, f.near);
      if (!ctx || ctx.state !== 'running') return;
      const listening = studio.frame(ctx, n.master, f.mode === 'menu' && volume, dt, level.engine);
      music.update();
      music.duck(listening);
      chassis.update(dt, f, on && !!volume && !!level.tyres);
      if ((acc += dt) < 1 / 30) return;
      const t = ctx.currentTime;
      const inside = f.cabin ? .73 : 1, rolling = Math.min(1, Math.abs(f.car.tel.speed) / 12);
      // 满油门、滑移和重天气叠在一起时，先给环境让出一点余量。
      const sum = level.nature * (1 - f.cover) * ((f.rain || 0) + (f.sand || 0) + (f.surf || 0) + (f.fall || 0));
      const busy = Math.min(1, sum), trim = 1 / Math.sqrt(1 + .85 * (sum - busy));
      n.drive.gain.setTargetAtTime(on ? MIX.drive * inside * trim * (1 - .24 * busy * rolling) : 0, t, on ? 0.2 : 0.06);
      n.room.gain.setTargetAtTime(MIX.room[f.mode] * trim * (listening ? .22 : 1) * (f.cabin ? .54 : 1), t, 0.2);
      n.engine.gain.setTargetAtTime(f.stalled ? 0 : MIX.engine * level.engine * (.57 + .35 * rolling), t, 0.08);
      n.chassis.gain.setTargetAtTime(MIX.chassis * level.tyres * (1 - .25 * Math.min(1, (f.snow || 0))), t, 0.05);
      motor(f.car, on && electric && volume && level.engine && !f.stalled, MIX.motor);
      space(f, on && !!volume);
      recorded.update(f, !!volume, level);
      nature(f, acc, !!volume && !!level.nature);
      acc = 0;
    },
    chime(kind, stars = 1, delay = 0) {
      if (!n || ctx.state !== 'running') return;
      if (kind === 'shutter') {
        if (!volume || !level.effects || recorded.shutter()) return;
        kind = 'click';
      }
      if (kind === 'finish') music.finish();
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
    setRecordings(v) { rich = !!v; recorded?.enable(rich); },
    setMusicMode: music.setMode, skipTrack: music.skip, trackTitle: music.title,
    race: music.race, setMusicVolume: music.setVolume, suspend,
    setVolume(v) { volume = v; if (n) n.master.gain.setTargetAtTime(MIX.master * v, ctx.currentTime, 0.05); },
  };
}
