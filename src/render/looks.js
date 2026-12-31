import { Data3DTexture, LinearFilter } from 'three';

const size = 32, unit = (x) => Math.min(1, Math.max(0, x));
// 显示色域内的肩部保留雪和云的纹理。提亮中间调，夜景仍有黑位。
function nordic(r, g, b, out, i) {
  const l = .25 * r + .66 * g + .09 * b;
  const dark = 1 - unit(l * 2.15);
  const shoulder = unit((l - .48) * 2.7);
  const mid = unit((l - .22) / .24);
  // 只抬低中灰，接触阴影和亮云两端保留余量。
  const toe = unit((l - .044) / .116);
  const lift = .145 * mid * mid * (3 - 2 * mid) + .205 * toe * toe * (1 - unit((l - .16) / .18)) ** 2;
  const contrast = .55 * (l - .47) + .46 * dark ** 7 + lift - .58 * shoulder * shoulder - .125 * shoulder - .48 * dark * (1 - dark);
  const saturation = .96 - .12 * shoulder - .08 * dark;
  function curve(x) {
    x = l + (x - l) * saturation;
    return x + x * (1 - x) * contrast - .29 * shoulder * shoulder * (1 - l);
  }
  // 黄绿和青绿按色相分开处理，灰阶、尾灯、车漆高光不跟着草地偏黄。
  const grass = Math.max(0, Math.min(g - b, g - r + .38 * (g - b)));
  const blue = Math.max(0, Math.min(b - r, b - g));
  const sky = Math.max(0, Math.min(blue, 1.6 * (g - r))) * mid;
  out[i] = Math.round(255 * unit(curve(r) + .12 * grass + .035 * blue + .004 * dark));
  out[i + 1] = Math.round(255 * unit(curve(g) - .16 * sky - .03 * grass + .004 * dark));
  out[i + 2] = Math.round(255 * unit(curve(b) - .39 * sky + .014 * grass + .005 * dark));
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
