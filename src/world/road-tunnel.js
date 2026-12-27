// 隧道里的光：顶灯每 12 米一盏，路面和洞壁在材质里按里程直接算；
// 这里把车旁的四盏灯写进近处灯表，并压低洞里的天光和日光，让车身也落在淡暖白的灯下。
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
