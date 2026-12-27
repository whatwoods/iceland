// 一条路线的建议车速和下一个弯。每 10 m 一格，按 2 km 一段用到才算。
import { coursePoint } from '../game/course.js';
import { driverGuide, slowdown, turnSpeed, weatherScale } from '../drive/guide.js';
const STEP = 10, BLOCK = 200, AHEAD = 60;
// 对手、目标配速和连段一直走这张固定表。玩家路牌和引导带另按驾驶辅助、轮胎和制动计算。
const side = (loose) => (loose ? 4.6 : 7.2), stop = (loose) => (loose ? 4.4 : 6.6);
const cache = new WeakMap();
const q = {};
function heading(route, m) {
  coursePoint(route, m, q);
  return Math.atan2(q.ux, q.uy);
}
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function curve(route, m) {
  const a = Math.max(0, m - 12), b = Math.min(route.length, m + 12);
  return b - a < 4 ? 0 : wrap(heading(route, b) - heading(route, a)) / (b - a);
}
const loose = (route, m) => route.parts[coursePoint(route, m, q).index].s.edge.attr[2] !== 0;
function sheet(route, guide) {
  const sheets = guide?.cache || cache;
  let s = sheets.get(route);
  if (!s) {
    const n = Math.ceil(route.length / STEP) + 1;
    sheets.set(route, (s = { n, guide, k: new Float32Array(n), v: new Float32Array(n), done: new Uint8Array(Math.ceil(n / BLOCK)) }));
  }
  return s;
}
function fill(route, s, block) {
  if (s.done[block]) return;
  s.done[block] = 1;
  const from = block * BLOCK, to = Math.min(s.n, from + BLOCK), last = Math.min(s.n, to + AHEAD);
  const v = new Float32Array(last - from), { guide } = s;
  for (let i = from; i < last; i++) {
    const m = i * STEP, k = curve(route, m);
    if (i < to) s.k[i] = k;
    const rough = loose(route, m), magnitude = Math.max(1e-4, Math.abs(k));
    v[i - from] = Math.min(75, guide ? turnSpeed(guide, rough, magnitude) : Math.sqrt(side(rough) / magnitude));
  }
  // 从后往前：到弯前要刹得下来。
  for (let i = last - from - 2; i >= 0; i--) {
    const rough = loose(route, (i + from) * STEP);
    const brake = guide ? slowdown(guide, rough, v[i + 1]) : stop(rough);
    v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * brake * STEP));
  }
  s.v.set(v.subarray(0, to - from), from);
}
function cell(route, i, guide) {
  const s = sheet(route, guide), j = Math.max(0, Math.min(s.n - 1, i));
  fill(route, s, Math.floor(j / BLOCK));
  return [s, j];
}
/** 路线里程 m 处的建议车速，米每秒。 */
export function advice(route, m, guide) {
  const [s, i] = cell(route, Math.round(m / STEP), guide);
  return s.v[i];
}
/** 前方第一个要减速的弯：{ at 距离, dir 1 右 −1 左, radius, speed }，没有回 null。 */
export function nextBend(route, from, speed, car) {
  const guide = driverGuide(car), scale = weatherScale(car, guide);
  let reach = 45 + 3.6 * speed;
  // 结冰时给足减速距离。最远看 600 m，与每段限速表向前看的长度相同。
  if (guide) {
    const brake = scale ** 2 * slowdown(guide, loose(route, from), speed * .75);
    reach = Math.max(reach, Math.min(STEP * AHEAD, speed + speed ** 2 / (2 * brake)));
  }
  for (let i = Math.floor(from / STEP) + 1; i * STEP < Math.min(route.length, from + reach); i++) {
    let [s, j] = cell(route, i, guide);
    const dir = Math.sign(s.k[j]);
    if (Math.abs(s.k[j]) < 1 / 160) continue;
    let turn = 0, most = 0, end = i;
    for (; end * STEP < route.length && end < i + 60; end++) {
      [s, j] = cell(route, end, guide);
      if (Math.sign(s.k[j]) !== dir || Math.abs(s.k[j]) < 1 / 200) break;
      turn += Math.abs(s.k[j]) * STEP;
      most = Math.max(most, Math.abs(s.k[j]));
    }
    const rough = loose(route, i * STEP);
    const v = guide ? scale * turnSpeed(guide, rough, most) : Math.sqrt(side(rough) * (1 / most));
    if (turn > 0.35 && v < speed * 0.85) {
      const n = { at: Math.max(0, i * STEP - from), dir, radius: 1 / most, speed: v };
      if (guide) n.brake = scale ** 2 * slowdown(guide, loose(route, from), (speed + v) * .5);
      return n;
    }
    i = end;
  }
  return null;
}
/** 目标配速：把建议车速跑完的时间拉到 seconds，给出跑到 m 时的用时。 */
export function pace(route, seconds) {
  const n = Math.ceil(route.length / STEP), t = new Float32Array(n + 1);
  // 直路上的车速封顶到总用时对得上；前面一段从静止起步。
  function run(top) {
    for (let i = 0; i < n; i++) t[i + 1] = t[i] + STEP / Math.min(advice(route, i * STEP + 5), top, 4 + Math.sqrt(8 * i * STEP));
    return t[n];
  }
  let lo = 5, hi = 75;
  for (let i = 0; i < 12; i++) run((lo + hi) / 2) > seconds ? (lo = (lo + hi) / 2) : (hi = (lo + hi) / 2);
  const k = seconds / run(hi);
  return (m) => {
    const f = Math.max(0, Math.min(n - 1e-3, m / STEP)), i = Math.floor(f);
    return (t[i] + (t[i + 1] - t[i]) * (f - i)) * k;
  };
}
/** 录下的用时线：每 step 秒的里程。 */
export function traced({ step, points }) {
  let i = 0;
  return (m) => {
    while (i > 0 && points[i * 2] > m) i--;
    while (i * 2 + 3 < points.length && points[i * 2 + 2] < m) i++;
    const a = points[i * 2], b = points[i * 2 + 2] ?? a;
    return (i + (b > a ? Math.max(0, Math.min(1, (m - a) / (b - a))) : 0)) * step;
  };
}
/** 要追的目标：有自己的幽灵就追它；没拿满奖牌追下一块；拿满了追个人最佳。lines 从铜到金。 */
export function target(route, lines, best, ghost) {
  if (ghost?.points?.length > 4) return { tier: 'pb', at: traced(ghost) };
  const medal = best?.medal || 0;
  if (medal > 2 && best.phys && best.seconds < lines[2]) return { tier: 'pb', at: pace(route, best.seconds) };
  const i = Math.min(2, medal);
  return { tier: 'tier' + i, at: pace(route, lines[i]) };
}
