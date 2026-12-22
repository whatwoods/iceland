// geo.type 十类地表 → 台面下标，表在 src/drive/surfaces.js。
export const landSurface = [2, 2, 5, 4, 2, 3, 3, 3, 0, 5];

const catalogue = [
  ['D', '租来的小车', 'D', 10000, 0x99a58e, 0.165, 0.22],
  ['C', '拉力掀背', 'C', 48000, 0xbe3025, 0.24, 0.38],
  ['box', '老式方盒越野车', 'C', 46000, 0x92865f, 0.31, 0.62],
  ['open', '敞篷小跑车', 'C', 56000, 0xe8b03e, 0.13, 0.17],
  ['pickup', '皮卡', 'C', 62000, 0x63696c, 0.29, 0.53],
  ['camper', '开展式房车', 'D', 18000, 0xe5dfc9, 0.2, 0.29],
  ['awd', '拉力四驱', 'B', 135000, 0x2e5fae, 0.26, 0.46],
  ['B', '超级吉普', 'B', 172000, 0x526675, 0.49, 1.1],
  ['coupe', '老式后驱轿跑', 'B', 115000, 0x702f3e, 0.15, 0.23],
  ['gt', 'GT 跑车', 'A', 345000, 0x195e66, 0.12, 0.17],
  ['buggy', '沙漠越野车', 'A', 365000, 0xed8129, 0.38, 0.7],
  ['ev', '电动性能车', 'A', 390000, 0xcbd0d5, 0.16, 0.29],
  ['classic', '经典拉力王者', 'S', 910000, 0x345e46, 0.24, 0.43],
  ['super', '超级跑车', 'S', 1500000, 0xbc2731, 0.1, 0.13],
];
export const colors = [
  0x465447, 0xb23f26, 0xe1dacc, 0x202428, 0x8c9b9d, 0x364f70, 0x186b75, 0xd69f35, 0x77475e, 0xa6b4a1,
  0x784e39, 0xb4c8d4,
];
export const finishes = ['金属', '珠光', '哑光'];
export const cars = {};
for (const [id, name, grade, price, paint, clearance, wade] of catalogue)
  cars[id] = {
    id, name, grade, price, paint, clearance, wade,
    scale: 1,
    windowOpacity: ['ev', 'super', 'gt'].includes(id) ? .96 : id === 'open' ? .29 : .88,
  };
export function carId(value) {
  if (Object.prototype.hasOwnProperty.call(cars, value)) return value;
  return { rental: 'D', rally: 'C', jeep: 'B', d: 'D', c: 'C', b: 'B' }[String(value).toLowerCase()] || 'D';
}
// 升高改装把底盘和涉水深度一起抬上去，其余改装在 src/drive/specs.js。
export function tune(id, { lift = 0 } = {}) {
  const base = cars[id];
  return { ...base, wade: base.wade + 0.14 * lift, clearance: base.clearance + 0.055 * lift };
}
