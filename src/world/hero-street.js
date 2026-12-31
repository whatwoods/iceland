import baked from '../generated/settlement-houses.js';
import { walkHouses } from './streets.js';

// 潟湖边的街屋只在这里布置一次，沿街两排都交给 houses() 画、碰撞和裁草。
const rows = baked.filter(([x, y]) => !walkHouses.some(([a, b]) => a === x && b === y));
for (const [i, [x, y, w, d, angle, paint]] of walkHouses.entries()) {
  // 街口留出一条横巷，西侧黄屋退到巷口，红屋沿街后移。
  const along = i === 0 ? -2 : i === 2 ? 5 : 0;
  const side = i === 0 ? -5 : 0;
  const a = x + along * Math.cos(angle) - side * Math.sin(angle);
  const b = y + along * Math.sin(angle) + side * Math.cos(angle);
  rows.push([a, b, w, d, angle, 1, w * d, x + y, paint]);
}
export default rows;
