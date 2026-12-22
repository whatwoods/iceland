// 渔港：港池范围、石堤和木码头。位置以港中心为原点，单位米，[东, 北]。
import { project } from './projection.js';

export const harbours = {
  'stykkisholmur-harbour': {
    at: [65.07918, -22.7243],
    calm: [-62, 12, 140],
    moles: [[[-169, -56], [-169, 69], [-70, 100]]],
    piers: [[[-100, -53], [-100, 25]], [[-19, -36], [-19, 42]]],
    berths: [],
    ferry: [[52, -6], [52, 34]],
  },
  'reykjavik-harbour': {
    at: [64.1531, -21.9392],
    calm: [-70, -5, 270],
    moles: [],
    piers: [[[-255, -22], [-176, 28]], [[-285, 19], [-206, 72]]],
    // 现成的突堤（有路的那条），船贴着两侧停。
    berths: [[[-190, -124], [-78, -50]]],
    ferry: [[-60, -20], [-22, 4]],
  },
  'husavik-harbour': {
    at: [66.046, -17.347],
    calm: [12, -37, 150],
    moles: [],
    piers: [[[119, -50], [52, -50]], [[111, -100], [44, -100]]],
    berths: [[[-50, -127], [30, -122]]],
    schooner: [[86, -42], [62, -42]],
  },
};
for (const h of Object.values(harbours)) [h.x, h.y] = project(...h.at);

export function inHarbour(x, y) {
  return Object.values(harbours).some((h) => Math.hypot(x - h.x - h.calm[0], y - h.y - h.calm[1]) < h.calm[2]);
}

/** 港内平静遮罩（海水材质的入口）：1 = 港池里，没有涌浪、白浪和拍岸沫，只剩细纹和倒影。 */
export const harbourGLSL = `float harbourCalm(vec2 p){float c=0.;${Object.values(harbours)
  .map((h) => `c=max(c,1.-smoothstep(${(h.calm[2] * 0.82).toFixed(1)},${h.calm[2].toFixed(1)},distance(p,vec2(${(h.x + h.calm[0]).toFixed(1)},${(h.y + h.calm[1]).toFixed(1)}))));`)
  .join('')}return c;}`;
