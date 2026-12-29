// 气象、岸边、地热和生灵进环境总线。车流和飞机随驾驶淡出。
import { MIX } from './mix.js';
import { unit, voices } from './voices.js';
import { wildlife } from './wildlife.js';

const rand = Math.random;
export function createNature(ctx, room, drive, recorded) {
  const { band, hit } = voices(ctx), animals = wildlife(ctx, room, recorded.get);
  let gust = .45, aim = .45, next = 0, phase = rand(), period = 6, swell = 1;
  let floe = 0, drip = 0, bubble = 0, plane = null;
  return (f, dt, enabled = true) => {
    const on = enabled && f.mode !== 'quiet', driving = on && f.mode === 'drive';
    const outside = on ? 1 - (f.cover || 0) : 0, speed = Math.abs(f.car.tel.speed);
    const snow = unit(f.snow || 0), air = outside * (1 - .48 * snow);
    if ((next -= dt) < 0) { next = .65 + rand() * 2.8; aim = rand(); }
    gust += (aim - gust) * (1 - Math.exp(-dt * (aim > gust ? 2.4 : .9)));
    const wind = (f.wind || 0) * air * (f.open ?? 1), w = wind * (.55 + gust);
    const sand = outside * (f.sand || 0), snowdrift = outside * (f.flakes || 0) * (.3 + .7 * gust);
    const rush = driving ? unit(speed / 60) : 0;
    band('wind', room, 'body', 240 + 320 * w, 0, MIX.weather * w * (recorded.has('wind') ? .7 : 1), .74 + .48 * gust, .21);
    band('gust', room, 'air', 570 + 550 * gust + 320 * rush, .62, .077 * w * (.82 + .18 * wind + rush * .42), .93 + .11 * gust);
    band('sand', room, 'grain', 2450 + 1700 * gust, .66, MIX.sand * sand * (.45 + gust), .88 + .32 * gust);
    band('drift', room, 'body', 430 + 630 * gust, 1.2, MIX.snow * snowdrift, .8 + .52 * gust);
    const rain = (f.rain || 0) * outside;
    band('rain', room, 'air', 3700, .6, MIX.rainHi * rain * (.78 + .38 * gust), .98 + .05 * gust);
    band('roof', room, 'roof', f.cabin ? 670 : 1520, .83, MIX.rainLo * (recorded.has('roof') ? .65 : 1) * rain * (f.cabin ? 2 : .74), .84 + .27 * rain);
    // 涌浪、破碎、后撤分三段。浪头间隔与强度每次重抽，退浪带走黑沙和卵石。
    if ((phase += dt / period) >= 1) { phase %= 1; period = 4.4 + 3.7 * rand(); swell = .75 + .5 * rand(); }
    const crest = unit(phase / .17) * unit((.79 - phase) / .57);
    const foam = unit((phase - .13) / .08) * unit((.88 - phase) / .59);
    const back = unit((phase - .42) / .24) * unit((1 - phase) / .29);
    const surf = (f.surf || 0) * air, black = (f.black || 0) * surf, sea = surf + .6 * black;
    band('surf', room, 'body', 270 + crest * 320, 0, MIX.surf * (recorded.has('coast') ? .73 : 1) * sea * (.42 - .2 * (f.black || 0) + crest * swell), .77 + .22 * crest);
    band('foam', room, 'air', 1300 + 640 * foam, .52, MIX.foam * sea * (.28 - .16 * (f.black || 0) + foam * swell), .94 + .12 * foam);
    band('back', room, 'grain', 2450, .76, .32 * black * back, 1.08 - .33 * phase);
    const stream = (f.stream || 0) * air, fall = (f.fall || 0) * air;
    band('river', room, 'air', 980 + 230 * gust, .78, MIX.stream * stream, .85 + .3 * gust);
    band('eddies', room, 'grain', 720, 1.6, .45 * stream, .72 + .45 * gust);
    band('mist', room, 'air', 4200 - 2300 * fall, .57, .091 * fall, .92 + .1 * gust);
    band('fall', room, 'body', 266, 0, MIX.fall * (recorded.has('falls') ? .61 : 1) * fall ** 2.45, 1 + .08 * gust);
    const ice = (f.ice || 0) * air;
    if (ice > .04 && (floe -= dt) <= 0) {
      floe = 1.6 + rand() * 4.7;
      const side = rand() * 1.6 - .8;
      hit(room, 'floe', ice * .54, .74 + rand() * .4, side);
      hit(room, 'floe', ice * .25, 1.03 + rand() * .28, side, .09 + rand() * .21);
    }
    if (ice > .04 && (drip -= dt) <= 0) {
      drip = .37 + rand() * 2.3;
      hit(room, 'drip', ice * (recorded.has('glacier') ? .13 : .28), .82 + rand() * .63, rand() - .5);
    }
    // 与 geyser.js 同步，喷柱先响，回落的水稍晚。
    const sec = ((f.seconds || 0) + 3) % 26;
    const jet = (f.jet || 0) * air * unit(sec * 7) * unit((4.9 - sec) / 3.5);
    band('jet', room, 'body', 340, 0, jet * .24, .95, .061);
    band('spray', room, 'air', 1420, .82, jet * .18, 1, .28);
    const steam = (f.steam || 0) * air;
    band('vent', room, 'body', 450, 0, steam * .17, .85 + .2 * gust);
    band('steam', room, 'air', 1640 + gust * 440, .75, steam * (.019 + .025 * gust), 1);
    const pot = (f.pot || 0) * air;
    if (pot > .02 && (bubble -= dt) <= 0) {
      bubble = .12 + rand() ** 2 * 1.25;
      hit(room, 'bubble', pot * (recorded.has('steamfield') ? .56 : 1) * (.12 + rand() * .32), .62 + rand() * 1.16, rand() - .5);
    }
    animals(f, air * (1 - .72 * unit(speed / 24)) * (1 - .66 * rain));

    // 引擎的多普勒在内核，这里只给迎面轮胎和气流加径向频移。
    let best = 0, side = 0, pitch = 1;
    const me = f.car.body, h = f.car.tel.heading;
    if (driving) for (const o of f.near) {
      const dx = o.body.x - me.x, dz = o.body.z - me.z, d = Math.hypot(dx, dz);
      const vx = o.body.vx - me.vx, vz = o.body.vz - me.vz;
      const k = (o.cover ?? 1) * unit(Math.hypot(vx, vz) / 38) ** 2 / (1 + (d / 8) ** 2) * (o.heavy ? 1.4 : 1);
      if (k <= best) continue;
      best = k; side = (dz * Math.sin(h) - dx * Math.cos(h)) / (d + .1);
      pitch = 1 / (1 + Math.max(-.24, Math.min(.24, (vx * dx + vz * dz) / (343 * (d + .1)))));
    }
    band('pass', drive, 'body', 350 * pitch, .82, MIX.pass * best, pitch, .035, side * .9);
    const gap = f.planeGap ?? Infinity, gain = driving ? MIX.prop / (1 + (gap / 65) ** 2) : 0;
    const t = ctx.currentTime;
    if (gain > .001 && !plane) {
      const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
      g.gain.value = 0; lp.frequency.value = 530; o.type = 'sawtooth';
      o.connect(lp); lp.connect(g); g.connect(drive); o.start(t);
      plane = { o, g };
    }
    if (plane) {
      plane.o.frequency.setTargetAtTime(67 + 8 * Math.tanh(gap / 35), t, .09);
      plane.g.gain.setTargetAtTime(gain, t, .12);
      if (gain <= .001) { plane.o.stop(t + .6); plane = null; }
    }
  };
}
