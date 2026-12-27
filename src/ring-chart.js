// 原始海岸线每格八百米，一号路每格四百米。护照、证书和展厅车机共用一套投影。
import manifest from './generated/manifest.js';
import ringLine from './generated/ring-map.js';
import { decodeLine } from './world/line-codec.js';
import { points } from './game/ring.js';
const [west, , , north] = manifest.bounds;
export const toChart = (x,y) => [(x-west)/800,(north-y)/800];
export const at = points.map(xy=>toChart(...xy));
export const coast = decodeLine(manifest.outline);
export const line = decodeLine(ringLine).map(([x,y])=>[x*.5,y*.5]);

export function trace(g, list) {
  g.beginPath();
  for (const [x,y] of list) g.lineTo(x,y);
  g.closePath();
}
