import { note, unit } from './voices.js';

const rand = Math.random;
// 每一声重做音高曲线、颤音和气声。海鹦低哑，鸥的第二泛音突出，金鸻一声长哨。
const calls = {
  gull: [680, .53, [.09, .69, .37, .23, .23, .18, .15, .11]],
  puffin: [143, .83, [.23, .56, .52, .21, .2, .09]],
  plover: [2400, .37, [.85, .12, .04]],
  sheep: [285, .79, [.15, .28, .61, .44, .34, .24, .28, .24, .2, .13, .11, .09]],
};

function call(ctx, kind) {
  const [base, length, harmonics] = calls[kind], hz = base * (.9 + .2 * rand());
  const sr = 16000, n = Math.round(sr * length * (.7 + .54 * rand()));
  const b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
  const wobble = 5 + rand() * 4, rough = kind === 'puffin' || kind === 'sheep';
  let phase = 0, jitter = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n, wave = Math.sin(i * wobble * 6.283 / sr);
    const air = rand() - .5;
    jitter += .09 * (air - jitter);
    const bend = kind === 'gull' ? .73 + .38 * unit(u * 5) - .44 * u ** 2 :
      kind === 'plover' ? 1 - .22 * u + .12 * Math.sin(3.14 * u) : .88 + .21 * Math.sin(u * 3.9);
    phase += 6.283 * hz / sr * (bend + wave * (rough ? .047 : .009) + jitter * (rough ? .4 : .09));
    let y = 0;
    for (let j = 0; j < harmonics.length; j++) y += Math.sin(phase * (j + 1)) * harmonics[j];
    d[i] = (y + air * (rough ? .14 : .035)) * unit(u * 11) * unit((1 - u) * 4) * (.44 + (rough ? .13 : .045) * wave);
  }
  return b;
}

export function wildlife(ctx, room) {
  let next = 0, caller = null, horn = false, alarm = false;
  const honk = ctx.createBuffer(1, 5760, 16000);
  const samples = honk.getChannelData(0);
  for (let i=0; i<samples.length; i++) {
    const t = i/16000, phase = 2*Math.PI*t;
    const wave = Math.sin(phase*406)+.8*Math.sin(phase*508)+.4*Math.sin(phase*812)+.16*Math.sin(phase*1524);
    samples[i] = Math.tanh(wave)*unit(t*64)*unit((.36-t)*18);
  }
  const pulses = [];
  return (f, dt, level) => {
    if (f.horn>0 && !horn && f.mode==='drive') note(ctx,room,honk,.21,1);
    horn = f.horn>0;
    if (f.animalKick>0 && !alarm) next = 0;
    alarm = f.animalKick>0;
    if (caller) {
      caller.call = 0;
      for (const pulse of pulses) {
        const progress = (ctx.currentTime-pulse.start)/pulse.duration;
        if (progress > 0 && progress < 1) caller.call = Math.sin(Math.PI*progress);
      }
      if (ctx.currentTime > pulses[pulses.length-1].end) {
        pulses.length = 0;
        caller = null;
      }
    }
    if ((next -= dt) > 0 || level < .03 || caller) return;
    const closest = {};
    for (const a of f.animals || []) {
      if (a.horse || a.kind) continue;
      const dx = a.x-f.x, dy = a.y-f.y, d = Math.hypot(dx,dy);
      const kind = a.bird || 'sheep';
      if (d < 90 && (!closest[kind] || closest[kind].d > d)) {
        const side = (dx*Math.cos(f.heading)-dy*Math.sin(f.heading))/Math.max(d,1);
        closest[kind] = { d, actor:a, side:side*.86 };
      }
    }
    const choice = [];
    // 听得见的个体优先。远处海崖和草地仍可传来视野之外的鸟鸣。
    for (const kind of Object.keys(closest)) choice.push([kind,1-closest[kind].d/105]);
    if (!choice.length) {
      if (f.cliff > .08) choice.push(['gull', f.cliff]);
      if (f.puffin > .08) choice.push(['puffin', f.puffin]);
      if (f.meadow) choice.push(['plover', f.meadow]);
    }
    if (!choice.length) return;
    next = 8 + rand() * 31;
    const [kind, strength] = choice[Math.floor(rand() * choice.length)];
    caller = closest[kind]?.actor;
    const side = closest[kind]?.side ?? rand() * 1.6 - .8;
    const count = kind === 'gull' ? 1 + Math.floor(rand() * 3) : rand() > .78 ? 2 : 1;
    let delay = rand() * .25;
    for (let i = 0; i < count; i++) {
      const b = call(ctx, kind);
      note(ctx, room, b, (.083 + rand() * .05) * strength * level, 1, side, delay);
      if (caller) pulses.push({ start:ctx.currentTime+delay, duration:b.duration, end:ctx.currentTime+delay+b.duration });
      delay += b.duration + .08 + rand() * .26;
    }
  };
}
