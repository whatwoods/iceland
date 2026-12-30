import { Data3DTexture, LinearFilter } from 'three';

const size = 32, unit = (x) => Math.min(1, Math.max(0, x));
// 冷调：阴影偏蓝灰，草绿压一档，暖光留住。输入输出都是显示色。
function nordic(r, g, b, out, i) {
  // 只在趾部抬起暗纹；车舱和夜路分得开，黑位和雪的高光仍有余量。
  const l = .25 * r + .66 * g + .09 * b, dark = 1 - unit(l * 2.1);
  const toe = .68 * dark ** 5, c = x => x + x * (1 - x) * (.70 * (x - .40) + toe);
  const green = Math.max(0, Math.min(g - r, g - b));
  const amber = Math.max(0, Math.min(r - b, g - b));
  const blue = Math.max(0, Math.min(b - r, b - g));
  // 压低蓝天的亮度和紫色分量，冷暗部与暖高光只在中间灰阶分离。
  const split = 4 * l * (1 - l) * (l - .5);
  out[i] = Math.round(255 * unit(c(r) + .07 * green + .045 * amber - .17 * blue + .036 * split));
  out[i + 1] = Math.round(255 * unit(c(g) - .055 * green + .004 * dark - .014 * split));
  out[i + 2] = Math.round(255 * unit(c(b) + .055 * green + .009 * dark - .07 * amber - .021 * split));
  out[i + 3] = 255;
}
let table;
// 坐标是显示色，网格在观感上均匀。
export function lookTable() {
  if (table) return table;
  const a = new Uint8Array(size ** 3 * 4), n = size - 1;
  let k = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++, k += 4) nordic(r / n, g / n, b / n, a, k);
  const t = table = new Data3DTexture(a, size, size, size);
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}
