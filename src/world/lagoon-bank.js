import { project } from './projection.js';
import { noise } from './site-mesh.js';

export const centre = project(63.8796, -22.4481);
export const mx = centre[0] + 34, my = centre[1] - 4;
export const turns = 128;
const step = Math.PI * 2 / turns;

// 主池占用的百米水格。北侧和东侧独立水塘保留。
const reach = 215;
export const lagoonArea = (x, y) => Math.abs(x - mx) < reach && Math.abs(y - my) < reach;
export const lagoonGLSL = `
bool lagoonMesh(vec2 p,vec2 eye){
 return all(lessThan(abs(p-vec2(${mx},${my})),vec2(${reach}.))) && distance(eye,vec2(${centre}))<1600.;
}`;

export const bank = Array.from({ length: turns }, (_, j) => {
  const a = j * step, u = Math.cos(a + .45) / 134, v = Math.sin(a + .45) / 79;
  const t = Math.atan2(v, u);
  const swell = 1 + .16*Math.sin(3*t+1) + .12*Math.sin(7*t+2) + .053*Math.sin(17*t);
  // 西南观景点所在的熔岩岬伸入主池，留出干燥的观景岸。
  const cape = 25 * Math.exp(-(((a - 3.64) / .19) ** 2));
  return [Math.cos(a), Math.sin(a), swell / Math.hypot(u, v) - cape];
});
export function scallop(s) {
  const a = s * step;
  return -3.35 + 2.1 * Math.sin(a * 13 + .5) + 1.43 * Math.sin(a * 23 + .24) + .94 * Math.sin(a * 37);
}
export const margin = j => scallop(j / 3) + .96 * (noise(j, 203) - .5);
export function bankPoint(s, d) {
  const j = Math.floor(s), f = s - j, a = bank[j], b = bank[(j + 1) % turns];
  const u = (1 - f) * (a[2] + d), v = f * (b[2] + d);
  return [mx + u * a[0] + v * b[0], my + u * a[1] + v * b[1]];
}

// 按方位选中水面外圈的线段，取到该边的有符号垂距，湖内为正。
let rim;
export function lagoonInset(x, y) {
  rim ??= Array.from({length: turns * 3}, (_, j) => {
    const [a,b] = bankPoint(j / 3, .65 + margin(j));
    return [a-mx,b-my];
  });
  const u = x-mx, v = y-my, angle = Math.atan2(v,u);
  const start = Math.floor((angle < 0 ? angle + 2*Math.PI : angle)/step) * 3;
  for (let k = 0; k < 3; k++) {
    const [a,b] = rim[(start+k)%rim.length], [c,d] = rim[(start+k+1)%rim.length];
    if (k < 2 && c*v > d*u) continue;
    return (a*d-b*c + u*(b-d) + v*(c-a)) / Math.hypot(c-a,d-b);
  }
}
