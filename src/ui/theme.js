// 界面的强调色跟着车漆走。画布里的图也从这里取色。
export const theme = { y: '#ffc21a', k: '#15130f' };
const spare = '#ffc21a';
function hsl(hex) {
  const r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255;
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function rgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  return [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h / 60) % 6].map((v) => v + m);
}
const light = ([r, g, b]) => { const f = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
/** 车漆换算成强调色：黑白灰的车用默认黄；深色提亮到压得住墨字（对比度 4.5 以上）。 */
export function accentOf(paint) {
  const [h, s, l] = hsl(paint);
  if (s * (1 - Math.abs(2 * l - 1)) < 0.16) return spare;
  const sat = Math.max(0.82, s);
  let k = Math.max(0.5, l), c = rgb(h, sat, k);
  while (light(c) < 0.22 && k < 0.86) c = rgb(h, sat, (k += 0.01));
  return '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}
export function paintAccent(paint) {
  const y = accentOf(paint);
  if (y === theme.y) return;
  theme.y = y;
  document.documentElement.style.setProperty('--y', y);
}
