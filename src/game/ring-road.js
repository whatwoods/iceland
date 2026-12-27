// 护照的绕岛导航独立于最短路。东峡湾的 939 和 95 省几十公里，但均不算一号公路里程。
import { points, CELL, MIN_KM, onRingRecord } from './ring.js';
import { foot } from '../world/roads.js';
import { snapRoad, trip } from '../world/navigation.js';

const cached = new WeakMap();
const main = e => e.attr[0] === '1';
const wrap = i => (i + points.length) % points.length;
export const completedStops = (1 << points.length) - 1;
export const stationNames = [
  '雷克雅未克', '塞尔福斯', '维克', '教堂镇', '冰河湖', '赫本', '东峡湾',
  '埃伊尔斯塔济', '米湖', '阿库雷里', '斯卡加峡湾', '布伦迪欧斯', '博尔加内斯',
];

export function ringRoad(roads) {
  if (cached.has(roads)) return cached.get(roads);
  const edges=roads.edges.filter(main);
  // 只在打开旅途页与换站时定位。道路边保留单行方向、环岛节点和真实里程。
  function snap(x,y) {
    let hit, best=Infinity;
    for (const e of edges) for (const s of e.segs) {
      const d = Math.max(Math.abs(s.x-x),Math.abs(s.y-y));
      if (d > s.len + best) continue;
      const h=foot(s,x,y);
      if (h.d<best) { hit=h; best=h.d; }
    }
    return hit;
  }
  const route = { links:roads.links.map(list=>list.filter(([e])=>main(e))) };
  const stops=points.map(([x,y])=>snap(x,y));
  const atlas = { route, stops, snap, edges };
  cached.set(roads,atlas);
  return atlas;
}

export function nextStation(r, car) {
  if (r?.mask === completedStops) return -1;
  if (r?.last != null && r.dir) return wrap(r.last+r.dir);
  const selectable = r?.last != null ? [wrap(r.last-1),wrap(r.last+1)] : points.map((_,i)=>i);
  const gap=i=>Math.hypot(points[i][0]-car.x,points[i][1]-car.y);
  return selectable.reduce((i,j)=>gap(j)<gap(i)?j:i);
}

function join(a, b) {
  for(const p of b.parts) {
    p.start += a.length;
    a.parts.push(p);
    a.segments.set(p.s,p);
  }
  a.length += b.length;
  return a;
}

export function ringSection(roads, r, car, index=nextStation(r, car)) {
  const {route,stops,snap} = ringRoad(roads);
  const finish=index===-1 ? snap(r.x,r.y) : stops[index];
  const a=snapRoad(roads,car.x,car.y);
  // 离开主路后从当前位置接回，之后只在一号路上走。避免传送和改写绕岛进度。
  const start=main(a.s.edge)?a:snap(car.x,car.y);
  const leg=trip(route,[start,finish]);
  const active=start===a ? leg : join(trip(roads,[a,start]),leg);
  active.ringTarget=index;
  return active;
}

// 只在选路时查里程格。两次刷同一段、平行匝道或旧存档都不能直接按导航长度计数。
function missing(route, r) {
  let total = 0;
  for (const {s,a,b,len} of route.parts) {
    if (!main(s.edge)) continue;
    const n=Math.ceil(len / (CELL*.5));
    for (let i=0;i<n;i++) {
      if (!onRingRecord(r,s,a+(b-a)*(i+.5)/n)) total += len/n;
    }
  }
  return total;
}

export const validKm = r => Math.min(r?.km || 0, (r?.verified ?? (r?.km || 0) * 1000) / 1000);
export const amount = r => points.reduce((n,_,i) => n+((r?.mask>>i)&1),0);
export const station = i => i===-1 ? '出发点' : stationNames[i];
export const duration = t => [Math.floor(t/3600),Math.floor(t/60)%60,Math.floor(t)%60].map(v=>String(v).padStart(2,'0')).join(':');

// 拿齐印章，优先回到出发地。若剩下的回程也凑不够里程，选能补上最多里程的一段。
// 两个方向都试算，优先从更近的一头接入。只管画线，发证完全取决于实际行车记录。
function repair(roads, r, car, home) {
  const need = (MIN_KM-validKm(r))*1000;
  if (need<0 || missing(home,r)>need) return home;
  const {route,stops} = ringRoad(roads);
  let best;
  for (let i=0;i<points.length;i++) for (const d of [1,-1]) {
    const j=wrap(i+d);
    const section=trip(route,[stops[i],stops[j]]);
    const gain=missing(section,r);
    if (gain < CELL*.5) continue;
    // 先按有效里程筛选，够补齐时让较短的方案优先。
    const credit=Math.min(need+3000,gain);
    if (best && credit < best.credit*.92) continue;
    const leg=ringSection(roads,r,car,i);
    const value=credit / (1+(leg.length+section.length)/800000);
    if (!best || value>best.value) best={value,credit,leg,section,i,j};
  }
  if (!best) return home;
  best.leg.ringPatch=best.j;
  return join(best.leg,best.section);
}

export function planRing(roads, r, car, direction=1) {
  const dir=r?.dir || (direction===-1?-1:1);
  const index = r?.last!=null && r.mask!==completedStops ? wrap(r.last+dir) : nextStation(r,car);
  // 刚转场或原地选路时，尚无行驶里程，不凭空写入绕岛记录。
  // 已从一号路站点起步时直接显示所选方向的下站，避免首段是 0 米。
  const atStation = r?.last==null && index>=0 &&
    Math.hypot(car.x-points[index][0],car.y-points[index][1])<10000 &&
    (main(car.hit?.s?.edge || snapRoad(roads,car.x,car.y).s.edge));
  let leg=ringSection(roads,r,car,atStation?wrap(index+dir):index);
  // 停在同一交叉口的支路上，不能把两个共用的端点当成一条有效导航。
  if (!atStation && r?.last==null && index>=0 && leg.length < 25)
    leg=ringSection(roads,r,car,wrap(index+dir));
  const value=index===-1 ? repair(roads,r,car,leg) : leg;
  value.ringDirection=dir;
  return value;
}

export function sectionLabel(leg) {
  return leg.ringPatch!=null ? '补走至'+station(leg.ringPatch) : station(leg.ringTarget);
}

export function renewRing(r,car,leg) {
  if (leg.ringTarget==null || leg.ringTarget<0 || !r) return false;
  const patch=leg.ringPatch!=null, index=patch?leg.ringPatch:leg.ringTarget;
  if ((!patch && r.last!==index) || leg.length - leg.progress > 450) return false;
  const end=leg.parts[leg.parts.length-1];
  // 进度只向前，偏离后不能在平行公路上提前换站。
  return !end || Math.hypot(car.x-end.s.x-end.b*end.s.dx,car.y-end.s.y-end.b*end.s.dy)<500;
}
