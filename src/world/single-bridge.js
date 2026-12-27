// 单车道桥的两端需要能会车，桥面上则一次只放行一个方向。
// 没有可供车流驶离的出口，或桥头本身是复杂路口时，仍按原路网通行限制处置。
import { roadDirection } from './directions.js';
const RAMP = 24, STOP = 33;
export function bridgeTraffic(roads) {
  const decks = new Set(), ends = new Map(), priority = new Map(), places = new Map();
  const rampAt = (e, node) => {
    const arms = roads.links[node];
    if (arms?.length !== 2) return null;
    const road = arms[arms[0][0] === e ? 1 : 0][0];
    if (road.attr[4] || roadDirection(road.id) || road.length < 45 || (road.half < 2.5 && !road.highland)) return null;
    return road;
  };
  // 长车在小半径弯道上会扫到对向车道，优先把停车点留在桥口外较直的路段。
  function holding(road, node) {
    let stop = STOP, score = Infinity;
    for (let d = STOP; d <= Math.min(72, road.length - 12); d += 9) {
      const along = road.a === node ? d : road.length - d;
      let first, cost = .001 * (d - STOP);
      const dir = road.a === node ? 1 : -1;
      for (let i = dir > 0 ? 0 : road.segs.length - 1; road.segs[i]; i += dir) {
        const s = road.segs[i];
        if (dir > 0 ? s.along > along + 13 : s.along + s.len < along - 13) break;
        if (s.along + s.len < along - 13 || s.along > along + 13) continue;
        first ||= s;
        cost += 1 - (s.dx * first.dx + s.dy * first.dy) / (s.len * first.len);
      }
      if (cost < score) { score = cost; stop = d; }
      if (cost < .005) break;
    }
    return stop;
  }
  for (const e of roads.edges) {
    if (!e?.attr?.[4] || e.half >= 2.5 || roadDirection(e.id)) continue;
    const a = rampAt(e, e.a), b = rampAt(e, e.b);
    if (!a || !b) continue;
    decks.add(e);
    ends.set(e.a, { road: a, deck: e, dir: 1, stop: holding(a, e.a) });
    ends.set(e.b, { road: b, deck: e, dir: -1, stop: holding(b, e.b) });
  }
  // 在桥头之前回到中央。桥面不留半个车位，驶出桥后再逐渐回本侧车道。
  function lane(s, t) {
    const e = s.edge;
    if (decks.has(e)) return 0;
    const a = ends.get(e.a), b = ends.get(e.b);
    if (!a && !b) return 1;
    const m = s.along + s.len * t;
    const d = Math.min(a?.road === e ? m : Infinity, b?.road === e ? e.length - m : Infinity);
    const k = Math.max(0, Math.min(1, (d - 3) / (RAMP - 3)));
    return k * k * (3 - 2 * k);
  }
  function locate(v, at) {
    if (!at) return null;
    const { s, t } = at, e = s.edge;
    const dir = at.dir || (s.dx * Math.sin(v.heading) + s.dy * Math.cos(v.heading) < 0 ? -1 : 1);
    if (decks.has(e)) return { deck: e, dir, inside: true, d: 0 };
    const from = ends.get(dir > 0 ? e.a : e.b), to = ends.get(dir > 0 ? e.b : e.a);
    if (!from && !to) return null;
    const m = s.along + s.len * t;
    const d = dir > 0 ? e.length - m : m;
    // 相邻两座桥只有几十米间距时，驶离上一座就先看下一座的来车。
    if (from?.road === e && e.length - d < from.stop + 25 && !(to?.road === e && d < 100))
      return { deck: from.deck, dir: -from.dir, inside: true, d: 0 };
    if (to?.road === e && d < 135) return { deck: to.deck, dir: to.dir, inside: false, d, stop: to.stop };
    return null;
  }
  let playerLimit = Infinity;
  function update(car, traffic) {
    const waiting = new Map();
    places.clear();
    playerLimit = Infinity;
    for (const v of [...traffic, car]) {
      const p = locate(v, v === car ? car.hit : v);
      if (!p) continue;
      p.v = v;
      p.eta = p.d / Math.max(4, v.speed);
      if (!waiting.has(p.deck)) waiting.set(p.deck, []);
      waiting.get(p.deck).push(p);
      places.set(v, p);
    }
    for (const e of priority.keys()) if (!waiting.has(e)) priority.delete(e);
    for (const [deck, queue] of waiting) {
      // 已上桥的整队先行，避免车尾还在桥上就放对向车。车还远时，按预计到达时间让行。
      const entered = queue.find(p => p.inside);
      const prior = queue.find(p => p.v === priority.get(deck) && p.d < 90 && (p.v.speed > .5 || p.d < RAMP));
      const first = entered || prior || queue.reduce((a, b) => a.eta <= b.eta ? a : b);
      priority.set(deck, first.v);
      const opposing = queue.some(p => p.dir !== first.dir);
      if (!opposing) continue;
      for (const p of queue) {
        p.meeting = true;
        if (p.inside || p.dir === first.dir) continue;
        const gap = Math.max(0, p.d - p.stop);
        const speed = Math.min(gap * .72, Math.sqrt(gap * 7.6));
        p.wait = true;
        p.decel = Math.min(p.v.heavy ? 8 : 10.5, p.v.speed * p.v.speed / Math.max(.2, gap * 1.9));
        if (p.v === car) playerLimit = speed;
        else p.v.stopSpeed = Math.min(p.v.stopSpeed, speed);
      }
    }
  }
  return {
    lane, update,
    allows: e => decks.has(e),
    // 等待车辆在减速阶段就向路肩靠。停下后车轮不能再横移。
    margin(v) {
      const p = places.get(v);
      if (!p?.meeting || p.d > 110) return 0;
      if (p.wait) return .74;
      if (p.inside && !decks.has(v.s.edge)) return .36;
      return 0;
    },
    brake: v => places.get(v)?.decel || 0,
    limit: () => playerLimit,
    // 等待方在桥外已让出车道。不能把出桥车辆当作正对着它的障碍。
    separated(a, b) {
      const p = places.get(a), q = places.get(b);
      return !!p && !!q && p.deck === q.deck && p.dir !== q.dir &&
        ((p.wait && p.d >= RAMP) || (q.wait && q.d >= RAMP));
    },
    clear() {
      priority.clear();
      places.clear();
      playerLimit = Infinity;
    },
  };
}
