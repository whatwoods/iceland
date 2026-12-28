// 路网的边、路段和里程仍是导航及存档的索引。只在用到的接点上生成对称二次曲线。
// 两侧共用同一个转向量和切线，沿原路段里程采样，横断面始终与行进方向垂直。
import { junctionEnd } from './road-junction.js';

// 路段本身常驻。限制缓存上限，长途驾驶不保留途经城镇的全部弯道。
const cache = new Array(8192);

function limitAtMouth(roads, edge, at, span) {
  // 裁剪后的横断面需要与路口网格精确拼合。不要在路口内部绕第二个弯。
  if (at < span + 40 && roads.links[edge.a]?.length > 1) {
    const cut = junctionEnd(roads, edge, 1)?.cut;
    if (cut) span = Math.min(span, at - cut);
  }
  if (edge.length - at < span + 40 && roads.links[edge.b]?.length > 1) {
    const cut = junctionEnd(roads, edge, -1)?.cut;
    if (cut) span = Math.min(span, edge.length - at - cut);
  }
  return span;
}

function bend(roads, s, end) {
  const edge = s.edge, dir = end ? 1 : -1;
  let other = edge.segs[s.i + dir], way = dir;
  if (!other) {
    const arms = roads.links[end ? edge.b : edge.a];
    if (arms?.length !== 2 || !junctionEnd(roads, edge, -dir)?.through) return;
    const [e, sign] = arms[arms[0][0] === edge ? 1 : 0];
    if (e === edge || e.attr[4] !== edge.attr[4] || e.attr[5]) return;
    other = e.segs[sign > 0 ? 0 : e.segs.length - 1];
    way = sign;
  }
  const dx = way * other.dx / other.len - dir * s.dx / s.len;
  const dy = way * other.dy / other.len - dir * s.dy / s.len;
  const turn = Math.sqrt(dx * dx + dy * dy);
  if (turn < .005 || turn > 1.1) return;
  // 近处中心线到原始顶点的距离为 span * turn / 4。城镇还要给路缘外车位留出净空。
  const reach = edge.street ? .2 : edge.attr[2] ? .44 : .72;
  let span = Math.min(38, s.len * .5, other.len * .5, 4 * reach / turn);
  const at = end ? (edge === other.edge ? other.along : edge.length) : s.along;
  span = limitAtMouth(roads, edge, at, span);
  if (edge !== other.edge) span = limitAtMouth(roads, other.edge, way > 0 ? 0 : other.edge.length, span);
  // 内侧曲率半径不足以容纳整幅路面时保留真实拐角，避免路肩翻折。
  const rim = s.half + (edge.street ? 1.48 : .85);
  const radius = 2 * span * (1 - .25 * turn * turn) / turn;
  if (radius <= rim || span * turn < .024) return;
  const inside = radius < s.half + 12 ? Math.sign(s.dx * dy - s.dy * dx) * radius : 0;
  return { dx, dy, span, turn, shift: span * turn * .25, other, way, inside };
}

export function roadArcs(roads, s) {
  const key = (s.edge.id * 1543 + s.i) & 8191;
  const saved = cache[key];
  if (saved?.s === s) return saved.arcs;
  if (!s.edge.segs || !roads.links || s.edge.attr[5]) return null;
  const start = bend(roads, s, false), end = bend(roads, s, true);
  const arcs = start || end ? { start, end } : null;
  cache[key] = { s, arcs };
  return arcs;
}

// 弯心两侧等里程的内法线相交于对称轴。土坡到这里收口，不能越过交点折回路面。
function bankLimit(a, d, sign) {
  const r = a && a.inside * sign;
  if (!(r > 0) || d >= 2 * a.span) return Infinity;
  // 离开弧段后，在另一端接点前平顺放回原有沟宽。最宽的沟坡小于 12 米。
  const exit = Math.max(0, d / a.span - 1);
  return Math.sqrt(r * r + d * d * (1 - .25 * a.turn * a.turn)) + 12 * exit * exit;
}
export function trimArcBank(roads, s, t, sign, section) {
  const a = roadArcs(roads, s);
  if (!a?.start?.inside && !a?.end?.inside) return;
  const width = Math.min(bankLimit(a.start, t * s.len, sign), bankLimit(a.end, (1 - t) * s.len, sign))
    - s.half - section.shoulder;
  if (width >= section.fillWidth) return;
  const ratio = width / section.fillWidth;
  section.ditchWidth *= ratio;
  section.ditchDepth *= ratio;
  section.fillWidth = width;
}

// 补足曲线两端和中间截面。直道仍使用路面按坡度选择的采样间距。
export function addArcRows(rows, s, arcs, error = .018) {
  if (!arcs || rows.length < 2) return;
  for (const end of [false, true]) {
    const a = end ? arcs.end : arcs.start;
    if (!a || (a.shift <= error && (error > .018 || a.turn < .08))) continue;
    // 短弯即使弦高小，斜看路肩仍能看出折角。近景每小段的转角也限制在约 3°。
    const n = Math.ceil(Math.max(Math.sqrt(a.shift / (4 * error)), error <= .018 ? 10 * a.turn : 0));
    const step = a.span / (s.len * n);
    for (let i = 1; i <= n; i++) {
      const t = end ? 1 - step * i : step * i;
      if (t <= rows[0] || t >= rows[rows.length - 1]) continue;
      let j = end ? rows.length - 1 : 1;
      if (end) while (rows[j - 1] > t) j--;
      else while (rows[j] < t) j++;
      if (Math.min(t - rows[j - 1], rows[j] - t) > .22 * step) rows.splice(j, 0, t);
    }
  }
}

export function arcFrame(s, t, arcs, out, normal) {
  let x = s.x + s.dx * t, y = s.y + s.dy * t;
  const end = t > .5, a = arcs && (end ? arcs.end : arcs.start);
  const d = (end ? 1 - t : t) * s.len;
  if (a && d < a.span) {
    const k = 1 - d / a.span, push = .25 * a.span * k * k;
    x += a.dx * push;
    y += a.dy * push;
    const f = (end ? .5 : -.5) * k;
    const ux = s.dx / s.len + f * a.dx, uy = s.dy / s.len + f * a.dy;
    const length = Math.sqrt(ux * ux + uy * uy);
    out.nx = -uy / length;
    out.ny = ux / length;
  } else {
    out.nx = normal ? normal[0] : -s.dy / s.len;
    out.ny = normal ? normal[1] : s.dx / s.len;
  }
  out.x = x;
  out.y = y;
  return out;
}

// 折线最近点只作候选。沿连续的抛物线投影，越过弯心时交给相邻路段的桩号。
export function arcHit(roads, hit, x, y) {
  hit.nx = hit.ny = undefined;
  const s = hit.s, end = hit.t > .5, arcs = roadArcs(roads, s);
  const a = arcs && (end ? arcs.end : arcs.start);
  if (!a) return hit;
  let d = (end ? 1 - hit.t : hit.t) * s.len;
  if (d >= a.span) return hit;
  const sign = end ? -1 : 1;
  const ux = sign * s.dx / s.len, uy = sign * s.dy / s.len;
  const dx = x - s.x - (end ? s.dx : 0), dy = y - s.y - (end ? s.dy : 0);
  // 牛顿法求最近点，曲线的二阶导数恒定。弯心内侧远离道路时避免跨到另一支。
  for (let i = 0; i < 4; i++) {
    const k = 1 - d / a.span, push = .25 * a.span * k * k;
    const rx = dx - d * ux - push * a.dx, ry = dy - d * uy - push * a.dy;
    const tx = ux - .5 * k * a.dx, ty = uy - .5 * k * a.dy;
    const slope = tx * tx + ty * ty - .5 * (rx * a.dx + ry * a.dy) / a.span;
    const correction = (rx * tx + ry * ty) / Math.max(.1, slope);
    d = Math.max(-a.span, Math.min(a.span, d + correction));
    if (Math.abs(correction) < .0001) break;
  }
  if (d < 0) {
    hit.s = a.other;
    hit.t = a.way > 0 ? -d / a.other.len : 1 + d / a.other.len;
  } else hit.t = end ? 1 - d / s.len : d / s.len;
  arcFrame(hit.s, hit.t, d < 0 ? roadArcs(roads, hit.s) : arcs, hit);
  hit.d = Math.hypot(x - hit.x, y - hit.y);
  return hit;
}
