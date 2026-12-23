import { gradeOf, liftBy, scoreOf } from './drive/parts.js';
// geo.type 十类地表 → 台面下标，表在 src/drive/surfaces.js。
export const landSurface = [2, 2, 5, 4, 2, 3, 3, 3, 0, 5];

const catalogue = [
  ['D', '铃木 Jimny', 'D', 10000, 0xd8dbd4, 0.21, 0.32],
  ['C', '高尔夫 GTI', 'C', 48000, 0xbe3025, 0.17, 0.26],
  ['box', '路虎卫士', 'C', 46000, 0x54684f, 0.31, 0.62],
  ['open', '马自达 MX-5', 'C', 56000, 0x2f6496, 0.13, 0.17],
  ['pickup', '起亚 Tasman', 'C', 62000, 0x6c6555, 0.29, 0.7],
  ['camper', '丰田 Hiace', 'D', 18000, 0xe9ebe8, 0.2, 0.29],
  ['awd', '斯巴鲁 22B', 'B', 135000, 0x0b3f9c, 0.2, 0.34],
  ['B', '悍马 H1', 'B', 172000, 0x8c856b, 0.49, 1.1],
  ['coupe', '日产 240Z', 'B', 115000, 0xa8260c, 0.15, 0.23],
  ['gt', '阿斯顿·马丁 Vantage', 'A', 345000, 0x155c4a, 0.12, 0.17],
  ['buggy', '福特猛禽 R', 'A', 365000, 0x721311, 0.38, 0.82],
  ['ev', '特斯拉 Model 3', 'A', 390000, 0xd5d8da, 0.16, 0.29],
  ['classic', '奥迪 quattro S1', 'S', 910000, 0xeeeeea, 0.22, 0.38],
  ['super', '兰博基尼 Huracán', 'S', 1500000, 0xffb400, 0.1, 0.13],
];
export const colors = [
  0x465447, 0xb23f26, 0xe1dacc, 0x202428, 0x8c9b9d, 0x364f70, 0x186b75, 0xd69f35, 0x77475e, 0xa6b4a1,
  0x784e39, 0xb4c8d4,
  // 往后是独有色：只跟着涂装给（liveries.js）。下标存在存档里，只能往后加。
  0x1d9c68, 0x59b9e0, 0xe4561b, 0x6a48b4, 0x14204a, 0xe6cb1e, 0x8c1222, 0xe48a90, 0xf3f5f4, 0x9c872c,
  0x5d6066, 0x34363b, 0xcdbd9c, 0xd9a441,
];
export const freeColors = 12;
export const finishes = ['金属', '珠光', '哑光'];
export const cars = {};
for (const [id, name, grade, price, paint, clearance, wade] of catalogue)
  cars[id] = {
    id, name, grade, price, paint, clearance, wade,
    scale: 1,
    windowOpacity: ['ev', 'super', 'gt'].includes(id) ? .62 : id === 'open' ? .22 : .42,
  };
export function carId(value) {
  if (Object.prototype.hasOwnProperty.call(cars, value)) return value;
  return { rental: 'D', rally: 'C', jeep: 'B', d: 'D', c: 'C', b: 'B' }[String(value).toLowerCase()] || 'D';
}
// 升高改装把底盘和涉水深度一起抬上去；车级按改装后的性能分算。其余改装在 src/drive/parts.js。
export function tune(id, setup = {}) {
  const base = cars[id], up = liftBy(setup.lift);
  return {
    ...base,
    grade: gradeOf(id, setup),
    score: scoreOf(id, setup),
    wade: base.wade + (up > 0 ? 0.14 * setup.lift : up),
    clearance: base.clearance + up,
  };
}
