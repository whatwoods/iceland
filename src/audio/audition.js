// 赏车时只挂一台试听车。转速表和声音读同一份状态，不碰正在开的车、存档或物理世界。
import { createEngineAudio } from '../core/kit/engine-audio/index.js';
import { createMotor } from './motor.js';
import { MIX } from './mix.js';

export function testStand(spec) {
  const e = spec.engine, idle = e.electric ? 0 : e.idle, span = e.redline - idle;
  // 空载时的升转速度按发动机惯量和额定功率分档，松油门靠摩擦和泵气损失慢慢落回怠速。
  const kinetic = (e.inertia + .08) * (e.redline * Math.PI / 30) ** 2 / 2000;
  const rate = e.electric ? .98 : 1 / (.205 + kinetic / (.66 * e.power));
  let age = 0, hold = 0, decay = 0;
  const tel = { rpm: idle, throttle: 0, gear: 0, speed: 0 };
  const controls = { throttle: 0, brake: 1 };
  return {
    spec, tel, controls,
    get sounding() { return hold > 0 || decay > 0; },
    get pressed() { return hold > 0; },
    press(seconds = 7) { hold = seconds; decay = 2; age = 0; },
    release() { if (hold) hold = Math.max(0,.15-age); },
    stop() { hold = decay = 0; tel.rpm = idle; tel.speed = tel.throttle = controls.throttle = 0; },
    update(dt) {
      if (!hold && !decay) return;
      age += dt;
      controls.throttle = hold ? 1 : 0;
      tel.throttle += (controls.throttle - tel.throttle) * (1 - Math.exp(-dt * (hold ? 14 : 24)));
      let u = (tel.rpm - idle) / span;
      if (hold) {
        u = Math.min(e.electric ? .86 : .996 + .009 * Math.sin(age * 79), u + dt * rate * (.32 + tel.throttle * (1 - .3 * u)));
        hold = Math.max(0, hold - dt);
      } else {
        u = Math.max(0, (u + .055) * Math.exp(-dt * (e.electric ? 2.7 : 1.78)) - .055);
        decay = Math.max(0, decay - dt);
      }
      tel.rpm = idle + u * span;
      // 电驱试听是台架上的电机转速，仪表车速仍为零。
      tel.speed = e.electric ? u * 18 : 0;
    },
  };
}

// 与上路共用内核音色，独立淡入淡出。换车即停掉上一台的合成任务，不让旧车的声浪串到新车。
export function audition() {
  let stand, voice;
  function retire() {
    if (!voice) return;
    const { bus, motor, engines, ctx } = voice;
    const t = ctx.currentTime;
    bus.gain.setTargetAtTime(0, t, .022);
    motor(stand, false, 0);
    setTimeout(() => { engines?.dispose(); bus.disconnect(); }, 150);
    voice = null;
  }
  return {
    get queued() { return voice?.engines?.queued || 0; },
    set(next) {
      if (stand === next) return;
      retire();
      stand = next;
    },
    frame(ctx, master, active, dt, level) {
      if (!stand) return false;
      if (!active || !level) { retire(); return false; }
      const e = stand.spec.engine;
      if (!voice) {
        const bus = ctx.createGain();
        bus.gain.value = 0; bus.connect(master);
        const engines = e.electric ? null : createEngineAudio({ context: ctx, output: bus, voices: 0 });
        engines?.setEngine(e);
        voice = { bus, ctx, engines, motor: createMotor(ctx, bus) };
      }
      const play = stand.sounding;
      voice.bus.gain.setTargetAtTime(play ? MIX.drive * MIX.engine * level * .82 : 0, ctx.currentTime, play ? .035 : .09);
      voice.engines?.update(dt, stand, play);
      if (e.electric) voice.motor(stand, play, MIX.motor);
      return play;
    },
  };
}
