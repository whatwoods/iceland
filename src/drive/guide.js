// 建议速度只影响路面引导带和路牌。主机离线测四种辅助，行车时查表，不在手机上跑台架。
import { brakeDeceleration } from '../core/speed-profile.js';
import limits from '../generated/drive-limits.js';
import parts from '../generated/parts-sheet.js';
import { writeSurfaces } from './surfaces.js';

const profiles = new WeakMap();
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** 换车、装件会重建 core。辅助在途中也能改，按玩家正在用的档位取值。 */
export function driverGuide(car) {
  const core = car?.core, row = limits[car?.id];
  if (!core || !row) return null;
  const level = car.level || 'easy', was = profiles.get(core);
  if (was?.level === level) return was;
  const [low, high, slowBrake, fastBrake] = row[level] || row.normal;
  const dry = writeSurfaces([], core.spec, car.setup);
  // 测量时全关辅助有时所有转角都甩尾，返回 0。取标准档保守值，剔除漂移尖峰。
  const stable = level === 'easy' ? row.easy : row.normal;
  const slow = clamp(low, row.normal[0] * .8, stable[0]);
  const fast = clamp(high, slow * .88, Math.min(stable[1], slow * 1.1));
  const bite = car.setup?.brakes ? parts[car.id].brakes[car.setup.brakes - 1][2] : 1;
  function surface(grip, loose) {
    // 给刹车和过弯都留余量。砂石用游戏自己的路面配方，刹车套件的额外抓地只作用在柏油。
    const side = grip * (loose ? .72 : .74);
    const stop = grip * (loose ? .72 : .74 / bite);
    return {
      low: side * slow, high: side * (loose ? Math.min(fast, slow) : fast),
      brake: { lowSpeed: 14.4, highSpeed: 27.2, lowDecel: slowBrake * stop, highDecel: fastBrake * stop },
    };
  }
  const guide = { level, dry, road: surface(dry[0].grip, false), gravel: surface(dry[1].grip, true), cache: new WeakMap() };
  profiles.set(core, guide);
  return guide;
}

/** 当前路面剩余抓地力。车轮下有冰雪时按实际接触份额折算，速度随抓地力的平方根变化。 */
export function weatherScale(car, guide) {
  if (!guide) return 1;
  const { surfaces, core } = car;
  let grip = car.surface === 1 ? 1 : surfaces[0].grip / guide.dry[0].grip;
  for (const w of core.wheels) {
    if (!w.contact || (w.surface < 5 && (!w.mix || w.other < 5))) continue;
    const a = surfaces[w.surface].grip, mixed = w.mix ? a + w.mix * (surfaces[w.other].grip - a) : a;
    const gravel = w.surface === 1 || w.other === 1;
    grip = Math.min(grip, mixed / guide.dry[gravel ? 1 : 0].grip);
  }
  return Math.sqrt(clamp(grip, .15, 1));
}

/** 曲率给出的速度和车速给出的横向极限相互依赖，以低速值估算一次再插值。 */
export function turnSpeed(guide, loose, k) {
  const s = loose ? guide.gravel : guide.road;
  const f = clamp((Math.sqrt(s.low / k) - 18) / 16, 0, 1);
  return Math.sqrt((s.low + f * (s.high - s.low)) / k);
}
export function slowdown(guide, loose, speed) {
  return brakeDeceleration((loose ? guide.gravel : guide.road).brake, speed);
}
