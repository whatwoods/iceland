// 抓地、滚阻、悬挂激励、扬尘量分别按实际接触面取值。
export const materials = [
  { name: '柏油', grip: 1, roll: 0.015, bump: 0, dust: 0 },
  { name: '砂石', grip: 0.7, roll: 0.048, bump: 0.045, dust: 1 },
  { name: '黑沙', grip: 0.55, roll: 0.15, bump: 0.028, dust: 0.65 },
  { name: '草地苔藓', grip: 0.63, roll: 0.095, bump: 0.038, dust: 0.24 },
  { name: '熔岩', grip: 0.58, roll: 0.21, bump: 0.105, dust: 0.52 },
  { name: '雪冰', grip: 0.28, roll: 0.045, bump: 0.021, dust: 0.78 },
];
export const landSurface = [2, 2, 5, 4, 2, 3, 3, 3, 0, 5];

const catalogue = [
  ['D', '租来的小车', 'D', 10000, 0x99a58e, 6.8, 50, 0.165, 0.22, 0.93, 1],
  ['C', '拉力掀背', 'C', 48000, 0xbe3025, 9.6, 65, 0.24, 0.38, 1.19, 1.12],
  ['box', '老式方盒越野车', 'C', 46000, 0x92865f, 7.9, 41, 0.31, 0.62, 1.12, 0.83],
  ['open', '敞篷小跑车', 'C', 56000, 0xe8b03e, 9.6, 57, 0.13, 0.17, 0.87, 1.2],
  ['pickup', '皮卡', 'C', 62000, 0x63696c, 8.5, 54, 0.29, 0.53, 1.12, 0.9],
  ['camper', '开展式房车', 'D', 18000, 0xe5dfc9, 5, 35, 0.2, 0.29, 0.82, 0.76],
  ['awd', '拉力四驱', 'B', 135000, 0x2e5fae, 12.8, 65, 0.26, 0.46, 1.41, 1.08],
  ['B', '超级吉普', 'B', 172000, 0x526675, 7.8, 48, 0.49, 1.1, 1.12, 0.79],
  ['coupe', '老式后驱轿跑', 'B', 115000, 0x702f3e, 11.6, 65, 0.15, 0.23, 0.93, 1.04],
  ['gt', 'GT 跑车', 'A', 345000, 0x195e66, 15.4, 79, 0.12, 0.17, 0.86, 0.92],
  ['buggy', '沙漠越野车', 'A', 365000, 0xed8129, 14.4, 68, 0.38, 0.7, 1.32, 1.15],
  ['ev', '电动性能车', 'A', 390000, 0xcbd0d5, 23.5, 76, 0.16, 0.29, 1, 1],
  ['classic', '经典拉力王者', 'S', 910000, 0x345e46, 17.8, 76, 0.24, 0.43, 1.55, 1.24],
  ['super', '超级跑车', 'S', 1500000, 0xbc2731, 19, 93, 0.1, 0.13, 0.82, 1.33],
];
export const colors = [
  0x465447, 0xb23f26, 0xe1dacc, 0x202428, 0x8c9b9d, 0x364f70, 0x186b75, 0xd69f35, 0x77475e, 0xa6b4a1,
  0x784e39, 0xb4c8d4,
];
export const finishes = ['金属', '珠光', '哑光'];
export const cars = {};
for (const [id, name, grade, price, paint, power, top, clearance, wade, gravel, pitch] of catalogue) {
  const grip = materials.map((m) => m.grip);
  grip[1] *= gravel;
  if (['box', 'pickup', 'B', 'buggy'].includes(id)) {
    grip[2] *= 1.38;
    grip[3] *= 1.2;
    grip[4] *= 1.32;
  }
  if (['awd', 'B', 'classic'].includes(id)) grip[5] *= 1.57;
  if (['open', 'gt', 'super'].includes(id)) grip[0] *= 1.1;
  cars[id] = {
    id,
    name,
    grade,
    price,
    paint,
    power,
    top,
    clearance,
    wade,
    gravel,
    grip,
    pitch,
    filter: 5100 * pitch,
    scale: 1,
    windowOpacity: ['ev', 'super', 'gt'].includes(id) ? .96 : id === 'open' ? .29 : .88,
  };
}
export function carId(value) {
  if (Object.prototype.hasOwnProperty.call(cars, value)) return value;
  return { rental: 'D', rally: 'C', jeep: 'B', d: 'D', c: 'C', b: 'B' }[String(value).toLowerCase()] || 'D';
}
export function tune(id, setup = {}) {
  const base = cars[id],
    grip = base.grip.slice();
  if (setup.tyres === 1) {
    grip[1] *= 1.15;
    grip[2] *= 1.18;
    grip[0] *= 0.96;
  }
  if (setup.tyres === 2) {
    grip[5] *= 1.7;
    grip[0] *= 0.92;
  }
  return {
    ...base,
    grip,
    winterTyre: setup.tyres === 2,
    power: base.power * (1 + 0.12 * (setup.power || 0)),
    wade: base.wade + 0.14 * (setup.lift || 0),
    clearance: base.clearance + 0.055 * (setup.lift || 0),
  };
}
