import { hoofTarget } from '../world/animal-pose.js';

// 声画共用蹄子接地的相位。每帧只取最近的落点，给打滑、换挡和撞击保留声道。
export function animalSteps(ctx, read, play) {
  const previous = new WeakMap();
  let hoofAt = 0, snortAt = 0, wingsAt = 0, alternate = 0, rustleAt = 0, splashAt = 0;
  return (f, air) => {
    const now = ctx.currentTime;
    let hoof, nearest = 51;
    for (const a of f.animals) {
      const dx = a.x-f.x, dy = a.y-f.y, d = Math.hypot(dx,dy);
      if (d>(a.kind==='whale' ? 400 : 65)) continue;
      const pan = .9*(dx*Math.cos(f.heading)-dy*Math.sin(f.heading))/Math.max(d,1);
      let before = previous.get(a);
      const continuous = before && now-before.time<.28 && a.time>=before.clock;
      if (!before) {
        before = { beats:[] };
        previous.set(a,before);
      }
      if (a.swim) {
        const whale = a.kind==='whale', swan = a.kind==='swan';
        const down = whale ? 'slap' : swan ? 'swim' : 'dive';
        read(down);
        if (whale) read('spout');
        const dive = a.dive>.32;
        const splash = dive && !before.dive ? down : whale && !dive && before.dive ? 'spout' : null;
        if (continuous && splash && now>=splashAt) {
          const volume = whale ? .35*(1-d/420) : .22*(1-d/70);
          if (play(splash,air*volume,.94+.1*a.seed,pan)) splashAt = now+1.7;
        }
        before.dive = dive;
      } else if (a.horse) {
        read('hoof'); read('hoof2');
        if (!a.kind && d<33) read('snort');
        const speed = a.gait/a.size;
        let contact = false;
        for (let i=0; i<4; i++) {
          const beat = hoofTarget(true,i,speed,a.cycle).beat;
          if (beat===before.beats[i]+1) contact = true;
          before.beats[i] = beat;
        }
        if (continuous && contact && a.gait>.58 && d<nearest) {
          nearest = d;
          hoof = { pan, speed:a.gait, seed:a.seed };
        }
        if (!a.kind && continuous && ((a.watch>.55 && before.watch<=.55 && a.gait<2.6) || a.jump>.33) && now>=snortAt && d<26) {
          if (play('snort',air*.27*(1-d/30),.93+.16*a.seed,pan)) {
            snortAt = now+5.7;
          }
        }
        before.watch = a.watch;
      } else if (a.bird) {
        if (!a.airborne) read('wings');
        if (continuous && !before.airborne && a.airborne && now>=wingsAt && d<29) {
          if (play('wings',air*.22*(1-d/32),a.bird==='gull' ? .91 : 1.18,pan)) wingsAt = now+1.33;
        }
        before.airborne = a.airborne;
      } else if (d<32) {
        const name = a.kind==='fox' || a.lamb ? 'paws' : 'scramble';
        read(name);
        if (continuous && a.gait>1.5 && now>=rustleAt && play(name,air*.19*(1-d/33),.86+.25*a.seed,pan))
          rustleAt = now+(name==='paws' ? .77 : 1.43);
      }
      before.time = now;
      before.clock = a.time;
    }
    if (hoof && now>=hoofAt) {
      const energy = .54+.46*Math.min(1,hoof.speed/7);
      const volume = air*energy*.31*(1-nearest/54)**1.6;
      const name = alternate++%2 ? 'hoof2' : 'hoof';
      if (play(name,volume,.86+.182*hoof.seed+.12*energy,hoof.pan)) hoofAt = now+.084;
    }
  };
}
