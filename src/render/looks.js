import { Data3DTexture, LinearFilter } from 'three';
import { toScene } from './scene-color.js';
import { emulsion } from './stock.js';

const size = 32, unit = (x) => Math.min(1, Math.max(0, x));
// 冷调：阴影偏蓝灰，草绿压一档，暖光留住。输入输出都是显示色。
function nordic(r, g, b, out, i) {
  const l = .25 * r + .66 * g + .09 * b, dark = 1 - unit(l * 2.1), c = (x) => x + .30 * x * (1 - x) * (x - .42);
  const green = Math.max(0, Math.min(g - r, g - b)), warm = Math.max(0, Math.min(r - b, g - b));
  out[i] = Math.round(255 * unit(c(r) + .10 * green - .012 * dark + .05 * warm));
  out[i + 1] = Math.round(255 * unit(c(g) - .10 * green + .002 * dark));
  out[i + 2] = Math.round(255 * unit(c(b) + .10 * green + .022 * dark - .03 * warm));
  out[i + 3] = 255;
}
const curves = { film: (r, g, b, out, i) => emulsion(toScene(r), toScene(g), toScene(b), out, i), nordic };
const tables = {};
// 坐标是显示色，网格在观感上均匀；原色不查表。
export function lookTable(id) {
  if (!curves[id]) return null;
  if (tables[id]) return tables[id];
  const a = new Uint8Array(size ** 3 * 4), n = size - 1;
  let k = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++, k += 4) curves[id](r / n, g / n, b / n, a, k);
  const t = tables[id] = new Data3DTexture(a, size, size, size);
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}
