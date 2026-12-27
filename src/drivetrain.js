import { gradeOf, liftBy, scoreOf } from './drive/parts.js';
// geo.type 十类地表 → 台面下标，表在 src/drive/surfaces.js。
export const landSurface = [2, 2, 5, 4, 2, 3, 3, 3, 0, 5];

// 车号写进存档。新车追加到表尾，避免改变原有编号。
// 车号、全名、车级、车价、原厂色、离地与涉水（米）、用途、获取方式、选车短名。
const catalogue = [
  ['D', '铃木 Jimny', 'D', 10000, 0xd8dbd4, 0.21, 0.32, 'offroad', 'story', 'Jimny'],
  ['C', '高尔夫 GTI', 'C', 48000, 0xbe3025, 0.17, 0.26, 'gravel', 'story', 'GTI'],
  ['box', '路虎卫士', 'C', 46000, 0x54684f, 0.31, 0.62, 'offroad', 'relic', '卫士'],
  ['open', '马自达 MX-5', 'C', 56000, 0x2f6496, 0.13, 0.17, 'road', 'story', 'MX-5'],
  ['pickup', '起亚 Tasman', 'C', 62000, 0x6c6555, 0.29, 0.7, 'offroad', 'story', 'Tasman'],
  ['camper', '丰田 Hiace', 'D', 18000, 0xe9ebe8, 0.2, 0.29, 'road', 'relic', 'Hiace'],
  ['awd', '斯巴鲁 22B', 'B', 135000, 0x0b3f9c, 0.2, 0.34, 'gravel', 'story', '22B'],
  ['B', '悍马 H1', 'B', 172000, 0x8c856b, 0.49, 1.1, 'offroad', 'shop', 'H1'],
  ['coupe', '日产 240Z', 'B', 115000, 0xa8260c, 0.15, 0.23, 'road', 'relic', '240Z'],
  ['gt', '阿斯顿·马丁 Vantage', 'A', 345000, 0x155c4a, 0.12, 0.17, 'road', 'story', 'Vantage'],
  ['buggy', '福特猛禽 R', 'A', 365000, 0x721311, 0.38, 0.82, 'offroad', 'story', '猛禽R'],
  ['ev', '特斯拉 Model 3', 'A', 390000, 0xd5d8da, 0.16, 0.29, 'road', 'story', 'Model3'],
  ['classic', '奥迪 quattro S1', 'S', 910000, 0xeeeeea, 0.22, 0.38, 'gravel', 'relic', 'S1'],
  ['super', '兰博基尼 Huracán', 'S', 1500000, 0xffb400, 0.1, 0.13, 'road', 'story', 'Huracán'],
  ['mini', 'MINI Cooper S', 'D', 18000, 0xb82e27, 0.15, 0.23, 'road', 'shop', 'Cooper S'],
  ['giulia', '阿尔法·罗密欧 Giulia Sprint', 'D', 23000, 0x8d161b, 0.165, 0.22, 'road', 'relic', 'Giulia'],
  ['delta', '蓝旗亚 Delta Integrale', 'D', 24000, 0xca2629, 0.18, 0.31, 'gravel', 'shop', 'Delta'],
  ['rx7', '马自达 RX-7 FD', 'C', 54000, 0xe8ac1f, 0.13, 0.19, 'road', 'shop', 'RX-7'],
  ['s14', '日产 Silvia S14', 'C', 49000, 0x3a6993, 0.14, 0.2, 'road', 'shop', 'S14'],
  ['stratos', '蓝旗亚 Stratos HF', 'C', 68000, 0xbcc9b7, 0.18, 0.31, 'gravel', 'shop', 'Stratos'],
  ['duster', '达契亚 Duster 4×4', 'C', 69000, 0xb97431, 0.22, 0.58, 'offroad', 'relic', 'Duster'],
  ['civic', '本田 Civic Type R FK8', 'B', 132000, 0xf1ead5, 0.13, 0.17, 'road', 'shop', 'Type R'],
  ['m3', '宝马 M3 E46', 'B', 178000, 0xc39b31, 0.12, 0.19, 'road', 'shop', 'M3'],
  ['a45', '梅赛德斯 AMG A 45', 'B', 160000, 0x305671, 0.17, 0.31, 'gravel', 'shop', 'A 45'],
  ['f150', '福特 F-150 长轴版', 'B', 150000, 0x364f72, 0.32, 0.77, 'offroad', 'shop', 'F-150'],
  ['wrangler', 'Jeep 牧马人 YJ', 'B', 115000, 0xd87816, 0.396, 0.82, 'offroad', 'shop', '牧马人'],
  ['testa', '法拉利 Testarossa', 'A', 312000, 0xde2a1c, 0.115, 0.15, 'road', 'shop', 'Testarossa'],
  ['p959', '保时捷 959', 'A', 425000, 0xe2ddd0, 0.195, 0.32, 'gravel', 'shop', '959'],
  ['r8', '奥迪 R8 V10 Plus', 'A', 392000, 0x405667, 0.12, 0.18, 'road', 'shop', 'R8'],
  ['baja', '斯巴鲁 Desert Racer', 'A', 440000, 0xf26d24, 0.42, 0.86, 'offroad', 'winter', 'Desert'],
  ['turbo', '保时捷 911 Turbo S', 'S', 1290000, 0xc4c7cc, 0.115, 0.14, 'road', 'elite', 'Turbo S'],
  ['raid', '雪佛兰 Colorado Dakar', 'S', 1050000, 0x008080, 0.39, 0.84, 'offroad', 'shop', 'Dakar'],
];
export const disciplines = { road: '公路', gravel: '砂石', offroad: '越野' };
const twoWheel = new Set(['D','C','camper','open','coupe','gt','super','mini','giulia','rx7','stratos','s14','civic','m3','testa','baja']);
export const isTwoWheel = id => twoWheel.has(id);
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
for (const [id, name, grade, price, paint, clearance, wade, discipline, source, short] of catalogue)
  cars[id] = {
    id, name, grade, price, paint, clearance, wade, discipline, source, short,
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
