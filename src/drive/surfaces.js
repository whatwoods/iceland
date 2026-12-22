// 下标沿用 longroad/src/drivetrain.js 的 materials：0 柏油 1 砂石 2 黑沙 3 草地苔藓 4 熔岩 5 雪 6 冰
export const BASE = [
  { name: 'tarmac', grip: 1, peak: 1, roll: .013 },
  { name: 'gravel', grip: .66, peak: 1.8, slide: 1.06, roll: .035, relax: 1.5, rough: .012, wave: 2.3 },
  { name: 'sand', grip: .55, peak: 2.3, slide: 1.1, roll: .075, relax: 1.9, rough: .015, wave: 4.2 },
  { name: 'moss', grip: .56, peak: 1.5, slide: .95, roll: .055, relax: 1.4, rough: .018, wave: 3.1 },
  { name: 'lava', grip: .62, peak: 1.4, slide: .9, roll: .085, relax: 1.3, rough: .02, wave: 1.7 },
  { name: 'snow', grip: .38, peak: 1.8, slide: 1.03, roll: .04, relax: 1.5, rough: .008, wave: 2.9 },
  { name: 'ice', grip: .24, peak: 1.3, slide: .9, roll: .012, relax: 1.2 },
];
const TYRES = [null, { 0: { grip: .95 }, 1: { grip: 1.12 }, 2: { grip: 1.15, roll: .8 }, 3: { grip: 1.08 }, 4: { grip: 1.08 } }, { 0: { grip: .92 }, 5: { grip: 1.6, slide: .93 }, 6: { grip: 1.7 } }];
export function writeSurfaces(out, spec, setup = {}, weather = {}) {
  const tyre = TYRES[setup.tyres || 0];
  for (let i = 0; i < BASE.length; i++) {
    const s = Object.assign(out[i] ||= {}, BASE[i]), t = tyre?.[i];
    s.grip *= spec.adapt?.[Math.min(i, 5)] ?? 1;
    if (t) { s.grip *= t.grip ?? 1; s.roll *= t.roll ?? 1; if (t.slide) s.slide = t.slide; }
    if (i === 0 && weather.wet) s.grip *= 1 - .16 * weather.wet;
  }
  return out;
}
