import { createAudio as createChassis, SURFACE_SOUND } from '../core/kit/audio.js';
import { voices, unit } from './voices.js';
import { MIX } from './mix.js';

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
  let splashes = 0, acc = 0, wet = -1;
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
      if (on && f.splashes > splashes) hit(to, 'splash', MIX.splash * unit(speed / 14));
      splashes = f.splashes;
      if ((acc += dt) < 1 / 30) return;
      const elapsed = acc;
      acc = 0;
      let stones = 0, snow = 0, contact = 0, mud = 0;
      for (const wheel of car.wheels) {
        if (!wheel.contact) continue;
        contact += .25;
        const m = wheel.surface;
        if (m === 1 || m === 2 || m === 4) stones += m === 4 ? .31 : m === 1 ? .25 : .095;
        if (m === 5) snow += .25;
        if (m === 1 || m === 3) mud += wet * .25;
      }
      const v = unit(speed / 28), load = v * contact, rate = .59 + .78 * unit(speed / 52);
      if (stones && Math.random() < stones * (1 - .8 * wet) * v * elapsed * 5) {
        hit(to, 'stone', (.11 + Math.random() * .29) * v, .64 + Math.random() * .94, Math.random() - .5);
      }
      band('crunch', to, 'grain', 1480, .59, (recorded.has('drift') ? .11 : .17) * snow * v, rate);
      band('mud', to, 'roof', 490, 1.2, .45 * mud * v, rate);
      band('verge', to, 'grain', 630 + 420 * v, .87, .46 * load * (f.shoulder || 0), rate, .032);
      band('deck', to, 'deck', 190, .7, .42 * load * (f.bridge || 0), .18 + speed / 20, .027);
    },
  };
}
