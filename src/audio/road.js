import { createAudio as createChassis, SURFACE_SOUND } from '../core/kit/audio.js';
import { voices, unit } from './voices.js';
import { MIX } from './mix.js';
import { surfaceShares } from '../drive/surfaces.js';

const chips = [0, 1, .38, 0, 1.24, 0, 0];

// 下标同 drive/surfaces。泥不是新物理台面，雨后土路、苔藓低地按积水量变软。
export function createRoad(ctx, to, recorded) {
  const surfaces = [0, 2, 5, 4, 8, 6, 7].map(i => ({ ...SURFACE_SOUND[i] }));
  Object.assign(surfaces[2], { grit: .6, gritHz: 1050 });
  Object.assign(surfaces[4], { howl: .25, low: .7, lowHz: 125, high: .3, highHz: 900, grit: .85, gritSlide: 1, gritHz: 1350, gritRate: .9, scrub: .5, gain: .32 });
  // 停在原地听环境时，先不建内核的八个常驻循环。踩油门、移动或碰撞时才预热。
  let chassis;
  function start() {
    if (!chassis) chassis = createChassis({ context: ctx, output: to, surfaces });
  }
  const { band, hit } = voices(ctx);
  const shares = new Float32Array(7);
  let splashes = 0, acc = 0, wet = -1, lastCar, deck = 0;
  const jointTime = [-1, -1];
  const blend = (i, dry, soaked, t) => {
    const a = SURFACE_SOUND[dry], b = SURFACE_SOUND[soaked];
    for (const k in a) surfaces[i][k] = a[k] + (b[k] - a[k]) * t;
  };
  return {
    step(car) {
      if (car.tel.hit || car.tel.worldHit || car.tel.carHit || car.tel.impact > 2.2 || car.tel.propImpulse || car.controls?.throttle) start();
      if (chassis) chassis.step(car);
    },
    update(dt, f, on) {
      const car = f.car, depth = car.tel.wade || 0;
      const amount = unit((f.wet || 0) * (1 - f.cover) + depth * 3);
      if (Math.abs(wet - amount) > .01) {
        wet = amount;
        blend(0, 0, 1, wet);
        blend(1, 2, 11, wet * .7);
        blend(3, 4, 11, wet);
      }
      if (!chassis && on && (Math.abs(car.tel.speed) > .01 || Math.abs(car.tel.vLat) > .01)) start();
      if (chassis) chassis.update(dt, car, on);
      const speed = on ? Math.abs(car.tel.speed) : 0;
      if (on && lastCar === car) {
        if (f.splashes > splashes) hit(to, 'splash', MIX.splash * unit(speed / 14));
        // 前后轴分别跨过桥头或桥尾才触发。轴距、倒车、斜着上桥由接地点决定。
        const changed = deck ^ f.deck;
        if (changed && speed > 1.5) for (let i = 0; i < 2; i++) {
          if (!(changed & (1 << i)) || ctx.currentTime - jointTime[i] < .14) continue;
          const a = car.wheels[i * 2], b = car.wheels[i * 2 + 1];
          const load = (a.contact ? a.load : 0) + (b.contact ? b.load : 0);
          if (!(load > 0)) continue;
          const strength = (.13 + .28 * unit(speed / 24)) * Math.min(1.2, Math.sqrt(load / 6200));
          const pitch = (i ? .96 : 1.04) + .1 * unit(speed / 35);
          if (!recorded.strike(i ? 'joint2' : 'joint', strength, pitch))
            hit(to, 'plank', strength, pitch);
          jointTime[i] = ctx.currentTime;
        }
      } else jointTime.fill(-1);
      lastCar = on ? car : null;
      deck = f.deck || 0;
      splashes = f.splashes;
      if ((acc += dt) < 1 / 30) return;
      const elapsed = acc;
      acc = 0;
      const [, gravel, , grass, , snow] = surfaceShares(car.wheels, shares);
      const shoulder = f.shoulder || 0, pan = f.shoulderPan || 0;
      let left = shoulder * .29 * (1 - pan), right = shoulder * .29 * (1 + pan);
      for (const wheel of car.wheels) {
        if (!wheel.contact || wheel.load <= 0) continue;
        const mix = wheel.mix || 0;
        const grit = chips[wheel.surface] * (1 - mix) + (mix ? chips[wheel.other] * mix : 0);
        if (wheel.left) left += .25 * grit;
        else right += .25 * grit;
      }
      const v = unit(speed / 28), rate = .59 + .78 * unit(speed / 52);
      const stones = left + right;
      if (stones && Math.random() < stones * (1 - .8 * wet) * v * elapsed * 5) {
        const side = (Math.random() * stones < left ? -1 : 1) * (.42 + .32 * Math.random());
        const bright = Math.random() < .56, pitch = (bright ? .98 : 1.55) + Math.random() * .55;
        const strength = (.11 + Math.random() * .29) * v;
        if (!recorded.strike(bright ? 'chip' : 'chip2', strength, pitch, side))
          hit(to, 'stone', strength, pitch, side);
      }
      band('crunch', to, 'grain', 1480, .59, (recorded.has('drift') ? .11 : .17) * snow * v, rate);
      band('mud', to, 'roof', 490, 1.2, .45 * wet * (gravel + grass) * v, rate);
      band('verge', to, 'grain', 630 + 420 * v, .87, .46 * v * shoulder, rate, .032, .72 * pan);
      band('deck', to, 'deck', 190, .7, .42 * v * (f.bridge || 0), speed / 20, .027);
    },
  };
}
