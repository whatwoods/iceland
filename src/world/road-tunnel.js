// 隧道里的光：顶灯每 12 米一盏，路面和洞壁在材质里按里程直接算；
// 这里把车旁的四盏灯写进近处灯表，并压低洞里的天光和日光，让车身也落在淡暖白的灯下。
import { junctionEnd } from './road-junction.js';
import { roadJoinNormal } from './road-section.js';
import { MathUtils } from 'three';
import { lightSlots } from './light-slots.js';

export const TUNNEL_SPACING = 12;

// 一座隧道可能被路网拆成好几条边。直通时累计到出口，地下岔口只报到分岔处的距离。
// 顶灯、车上的光照和路面纹理共用同一个起算位置。两条独立的同名隧道仍各自起算。
const spans = new WeakMap();
export function tunnelSpan(roads, edge) {
  if (!roads?.links) return { portalA: true, portalB: true, length: edge.length, phase: 0 };
  const saved = spans.get(edge);
  if (saved) return saved;
  function arm(node) {
    let last = edge, length = 0;
    for (;;) {
      const more = roads.links[node].filter(([e]) => e !== last && e.attr[5]);
      if (more.length !== 1 || more[0][0] === edge) return { node, length, open: !more.length };
      last = more[0][0];
      length += last.length;
      node = last.a === node ? last.b : last.a;
    }
  }
  const a = arm(edge.a), b = arm(edge.b);
  const portalA = a.open && !a.length, portalB = b.open && !b.length;
  // 有岔口就从岔口排灯。连续隧道选同一洞口，反向边的相位取负。
  const fromA = !a.open || (b.open && a.node < b.node);
  const offset = portalA && portalB ? 0 : fromA ? a.length : -(edge.length + b.length);
  const phase = (offset % TUNNEL_SPACING + TUNNEL_SPACING) % TUNNEL_SPACING;
  // 三岔路的两条边可能都从同一处起算，中心灯只放一次。
  const skipStart = !portalA && !phase && roads.links[edge.a].some(([e]) =>
    e.attr[5] && e.a === edge.a && e.id < edge.id);
  const span = { portalA, portalB, length: a.length + edge.length + b.length, phase, skipStart };
  spans.set(edge, span);
  return span;
}

const wings = [[0, .7, 5.55, 1], [2.7, 1.15, 3.72, .65], [5.7, 1.96, 1.80, .33], [9, 3, .12, 0]];

// 洞外有弯道和匝道。翼墙顺着本侧最外一条来路展开，拱口、翼墙和驾驶共用同一截面。
export function portalProfile(ground, s, exit) {
  const e = s.edge, out = exit ? 1 : -1, roads = ground.roads;
  const ux = s.dx/s.len, uy = s.dy/s.len, left = [-uy, ux];
  const normal = junctionEnd(roads, e, -out)?.cut ? left : roadJoinNormal(roads, s, exit, left);
  const x = s.x + s.dx * exit, y = s.y + s.dy * exit, z = ground.roadHeight(s, exit);
  const width = s.half + (e.street || e.access ? 0 : .85);
  function approach(sign) {
    let tx = ux, ty = uy, bend = -Infinity;
    for (const [road, dir] of roads.links[exit ? e.b : e.a]) if (road !== e) {
      const adj = dir > 0 ? road.segs[0] : road.segs.at(-1);
      const dx = adj.dx * dir / adj.len, dy = adj.dy * dir / adj.len;
      const turn = sign * (left[0] * dx + left[1] * dy);
      if (turn > bend && out * (ux * dx + uy * dy) > .35) {
        tx = out * dx;
        ty = out * dy;
        bend = turn;
      }
    }
    const dx = normal[0] * sign, dy = normal[1] * sign;
    const points = wings.map(([distance, flare, cap, rise]) => {
      const px = x + tx * out * distance + dx * (width + flare);
      const py = y + ty * out * distance + dy * (width + flare);
      const grade = ground.natural(px, py);
      return { x:px, y:py, top:(z-grade)*rise + grade + cap, foot:Math.min(z, grade)-1.24,
        distance, reach:2.5 + 5.8 * rise };
    });
    return { tx, ty, dx, dy, points };
  }
  return { x, y, z, out, normal, width, negative:approach(-1), positive:approach(1) };
}

// 只给真正的洞口加外拱和翼墙。下坡墙顶分成短段，车在墙尾可以越过压顶。
export function portalWalls(ground, s, x, y, range, wall) {
  if (s.i !== 0 && s.i !== s.edge.segs.length - 1) return;
  const span = tunnelSpan(ground.roads, s.edge);
  for (const exit of [0, 1]) {
    if (exit ? !span.portalB || s.i !== s.edge.segs.length - 1 : !span.portalA || s.i !== 0) continue;
    if (Math.max(Math.abs(s.x + s.dx * exit - x), Math.abs(s.y + s.dy * exit - y)) > range + 18) continue;
    const p = portalProfile(ground, s, exit);
    for (const { dx, dy, tx, ty, points } of [p.negative, p.positive]) {
      const ax = p.x + dx * (p.width + .25), ay = p.y + dy * (p.width + .25);
      wall(ax, ay, ax + tx * p.out * 2.8, ay + ty * p.out * 2.8, p.z - .1, p.z + 3.35, 'concrete', .25);
      for (let j = 1; j < points.length; j++) {
        const a = points[j-1], b = points[j];
        const n = Math.max(1, Math.ceil(Math.abs(b.top - a.top)/.45));
        for (let i = 0; i < n; i++) {
          const u = i/n, v = (i+1)/n;
          const top = a.top + (b.top - a.top) * (u + v) * .5 + .055;
          wall(a.x + (b.x-a.x)*u, a.y + (b.y-a.y)*u, a.x + (b.x-a.x)*v, a.y + (b.y-a.y)*v,
            Math.min(a.foot, b.foot), top, 'concrete');
        }
      }
    }
  }
}

// 在路段的实际灯位上取样。弯道不能把整排近光沿当前切线投射到墙外。
// 查询到相邻的地下路段，含地下三岔口，洞外不延长灯列。
const reach = 2 * TUNNEL_SPACING;
function collect(near, roads, segment, at, extra = 0) {
  const edge = segment.edge, { phase, skipStart } = tunnelSpan(roads, edge);
  const start = Math.max(0, at - reach + extra), stop = Math.min(edge.length, at + reach - extra);
  let i = segment.i;
  while (i > 0 && edge.segs[i].along > start) i--;
  const first = Math.ceil((start + phase) / TUNNEL_SPACING) * TUNNEL_SPACING - phase;
  for (let station = first; station < stop - .0001; station += TUNNEL_SPACING) {
    if (skipStart && !station) continue;
    while (i+1 < edge.segs.length && edge.segs[i+1].along <= station) i++;
    const slot = near.insert(extra + Math.abs(station-at));
    if (!slot) continue;
    const s = edge.segs[i];
    slot.s = s;
    slot.t = (station-s.along) / s.len;
  }
}

function neighbors(near, roads, edge, node, distance) {
  if (distance >= reach) return;
  for (const [e,dir] of roads.links[node]) {
    if (e === edge || !e.attr[5]) continue;
    if (dir > 0) collect(near, roads, e.segs[0], 0, distance);
    else collect(near, roads, e.segs[e.segs.length-1], e.length, distance);
  }
}

export function tunnelLighting(climate, light, ambient) {
  const u = climate.u, near = lightSlots(4, reach);
  // 天气每帧重写灯的强度；暂停时不重写，记下原值免得连乘。
  const kept = [light, ambient].map((of) => ({ of, base: of.intensity, wrote: NaN }));
  return (car, ox, oy) => {
    const hit = car.hit, s = hit?.s;
    const roads = car.ground?.roads;
    let depth = 0, station = 0, local = 0;
    if (s?.edge.attr[5]) {
      const { portalA, portalB, phase } = tunnelSpan(roads, s.edge);
      local = s.along + s.len * hit.t;
      depth = Math.max(0, Math.min(38, portalA ? local : 38, portalB ? s.edge.length - local : 38) / 38);
      station = local + phase;
    }
    for (const [i, k] of kept.entries()) {
      if (k.of.intensity !== k.wrote) k.base = k.of.intensity;
      k.of.intensity = k.wrote = k.base * (1 - (i ? .66 : .95) * depth);
    }
    const lamp = car.finish.tunnel?.value;
    lamp?.set(depth, depth ? .5 + .5 * Math.cos(station / TUNNEL_SPACING * 2 * Math.PI) : 0);
    if (!depth) return;
    // 洞门处先减弱外部车灯，再交给内部灯列。近光名额不变。
    if (depth <= .05) {
      const gain = 1 - MathUtils.smoothstep(depth, 0, .05);
      for (let i=0; i<u.lampN.value; i++) u.lampC.value[i].multiplyScalar(gain);
      return;
    }
    near.clear();
    collect(near, roads, s, local);
    if (roads?.links) {
      neighbors(near, roads, s.edge, s.edge.a, local);
      neighbors(near, roads, s.edge, s.edge.b, s.edge.length - local);
    }
    const gain = depth * MathUtils.smoothstep(depth,.05,.15);
    let n = 0;
    for (; n<4 && near.list[n].d<reach; n++) {
      const { s: seg, t } = near.list[n], weight = gain * near.weight(n);
      const h = car.ground.roadHeight(seg,t);
      u.lampP.value[n].set(seg.x + seg.dx*t - ox, h + 4.66, oy - seg.y - seg.dy*t, 1 / 196);
      u.lampC.value[n].set(14.5 * weight, 12.6 * weight, 9.6 * weight, 0);
    }
    u.lampN.value = n;
  };
}
