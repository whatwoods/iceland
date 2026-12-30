// 一条路线的海拔线：柏油冰白、砂石铜色，走过的亮、没走的暗。赛事条和首页卡片共用。
import { coursePoint } from '../game/course.js';
import { theme } from './theme.js';
const N = 120, kept = new WeakMap();
export function routeHeight(geo, x, y) {
  const b = geo.base800;
  if (!b) return geo.coarseHeight(x, y);
  // 全岛没读完时用 800 m 高程。
  const w = geo.w / 4, u = (x - geo.x) / 800, v = (y - geo.y) / 800, i = Math.floor(u), j = Math.floor(v), a = u - i, c = v - j, k = j * w + i;
  if (i<0 || j<0 || i>=w-1 || j>=geo.h/4-1) return 0;
  return ((1 - a) * b[k] + a * b[k + 1]) * (1 - c) + ((1 - a) * b[k + w] + a * b[k + w + 1]) * c;
}
function survey(route, geo) {
  let s = kept.get(route);
  const rough = !!geo.base800;
  if (s && s.rough === rough) return s;
  s = { rough, h: new Float32Array(N), loose: new Uint8Array(N), low: Infinity, high: -Infinity };
  for (let i = 0; i < N; i++) {
    const q = coursePoint(route, (i * route.length) / (N - 1));
    const h = (s.h[i] = routeHeight(geo, q.x, q.y));
    s.loose[i] = route.parts[q.index].s.edge.attr[2] !== 0;
    s.low = Math.min(s.low, h);
    s.high = Math.max(s.high, h);
  }
  kept.set(route, s);
  return s;
}
/** at：走到的里程，null 整条都亮。marks：检查点里程。 */
export function drawRidge(canvas, route, geo, at = null, marks = [], size = canvas) {
  const s = survey(route, geo), k = Math.min(2, devicePixelRatio || 1), W = size.clientWidth, H = size.clientHeight;
  if (!W || !H) return;
  if (canvas.width !== Math.round(W * k)) canvas.width = Math.round(W * k);
  if (canvas.height !== Math.round(H * k)) canvas.height = Math.round(H * k);
  const g = canvas.getContext('2d');
  g.setTransform(k, 0, 0, k, 0, 0);
  g.clearRect(0, 0, W, H);
  // 平路不放大成山。
  const span = s.high - s.low, amp = Math.max(0.12, Math.min(1, span / 160)) * (H - 9), x = (i) => 4 + (i * (W - 8)) / (N - 1);
  const y = (i) => H - 4 - ((s.h[i] - s.low) / Math.max(1, span)) * amp;
  const done = at === null ? N - 1 : (at / route.length) * (N - 1);
  g.beginPath();
  g.moveTo(x(0), H);
  for (let i = 0; i < N; i++) g.lineTo(x(i), y(i));
  g.lineTo(x(N - 1), H);
  g.fillStyle = 'rgba(238,243,245,.08)';
  g.fill();
  g.lineWidth = 2;
  g.lineJoin = 'round';
  for (let i = 0; i < N - 1; ) {
    let e = i + 1;
    const lit = i < done;
    while (e < N - 1 && s.loose[e] === s.loose[i] && e < done === lit) e++;
    g.beginPath();
    for (let j = i; j <= e; j++) g.lineTo(x(j), y(j));
    g.globalAlpha = lit ? 1 : 0.4;
    g.strokeStyle = s.loose[i] ? '#d09a63' : '#eef3f5';
    g.stroke();
    i = e;
  }
  g.globalAlpha = 0.7;
  g.fillStyle = '#eef3f5';
  for (const m of marks) {
    const i = (m / route.length) * (N - 1);
    g.fillRect(x(i) - 0.5, y(Math.round(i)) - 4, 1, 8);
  }
  g.globalAlpha = 1;
  if (at === null) return;
  const a = Math.min(N - 2, Math.floor(done)), f = done - a;
  g.beginPath();
  g.arc(x(done), y(a) + (y(a + 1) - y(a)) * f, 4, 0, 7);
  g.fillStyle = theme.y;
  g.fill();
}
