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

/** 港区岸上遮罩（地面材质的入口）：1 = 码头一带，不画潮滩黑沙和湿膜，水边是铺装，往里是草坡。 */
export const harbourPortGLSL = `float harbourPort(vec2 p){float c=0.;${Object.values(harbours)
  .map((h) => `c=max(c,1.-smoothstep(${(h.calm[2] * 1.1).toFixed(1)},${(h.calm[2] * 1.35).toFixed(1)},distance(p,vec2(${(h.x + h.calm[0]).toFixed(1)},${(h.y + h.calm[1]).toFixed(1)}))));`)
  .join('')}return c;}
vec3 quayPaving(vec2 p,float grain){vec2 g=abs(fract(p/3.)-.5);float joint=smoothstep(.485,.497,max(g.x,g.y));
return vec3(.30,.29,.272)*(.82+.36*grain)*(1.-.18*joint);}`;

// 百米水域格和两百米海岸场在城里会漫到路上、房前。这些地方按胶囊形抠成干地：[起点, 终点, 半径]，米制 [东, 北] 相对区域中心。
const dryAreas = [
  // Harpa 南面的 Sæbraut 一带。
  { at: [64.1492, -21.9335], caps: [
    [[181, 6], [181, 6], 60], [[50, -12], [50, -12], 36], [[-44, 0], [-44, 0], 72], [[-125, -50], [-60, -20], 85],
  ] },
  // 塞济斯菲厄泽：潟湖上穿过的两条路（实地是堤和桥）。
  { at: [65.2612, -14.009], caps: [
    [[-59, -83], [-18, -111], 17], [[-18, -111], [62, -116], 17], [[-18, -111], [-35, -153], 16], [[-35, -153], [-88, -350], 16],
  ] },
];
const capsules = dryAreas.flatMap(({ at, caps }) => {
  const [x, y] = project(...at);
  return caps.map(([a, b, r]) => [x + a[0], y + a[1], x + b[0], y + b[1], r]);
});
const gap = (x, y, [ax, ay, bx, by]) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
};
export const townDry = (x, y) => capsules.some((c) => gap(x, y, c) < c[4]);
const n = (v) => v.toFixed(1);
export const townDryGLSL = `float dryGap(vec2 p,vec2 a,vec2 b,float r){vec2 d=b-a;float t=clamp(dot(p-a,d)/max(dot(d,d),1.),0.,1.);return 1.-smoothstep(r,r+5.,distance(p,a+d*t));}
float townDry(vec2 p){float c=0.;${capsules
  .map(([ax, ay, bx, by, r]) => `c=max(c,dryGap(p,vec2(${n(ax)},${n(ay)}),vec2(${n(bx)},${n(by)}),${n(r)}));`)
  .join('')}return c;}`;
