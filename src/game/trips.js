// 公路之旅：沿真实名路从一个地标开到另一个地标，计时、按均速给奖牌
import { tell } from './bus.js';
import locations from '../../docs/data/landmarks.json' with { type: 'json' };
import { project } from '../world/projection.js';
import { snapRoad, trip } from '../world/navigation.js';
import { waypoint } from '../world/itineraries.js';
import { reward, PHYS } from './progress.js';
import content from '../generated/events.js';
import { coursePoint } from './course.js';

const site = (id) => {
  const s = locations.find((v) => v.id === id);
  if (!s) throw Error('未知地标 ' + id);
  return s;
};
// stops：地标 id，或 [lat, lon, 路号] 途经点；pace：金银铜三档平均车速 km/h
export const trips = [
  { id: 'capital', name: '机场进城', region: 'capital', stops: ['keflavik-airport', 'hallgrimskirkja'], pace: [88, 74, 60] },
  { id: 'golden', name: '黄金圈', region: 'golden', stops: ['almannagja', [64.215, -20.812, '365'], 'geysir', 'gullfoss'], pace: [78, 66, 54] },
  { id: 'falls', name: '南岸瀑布', region: 'south', stops: ['seljalandsfoss', 'skogafoss', 'vikurfjara'], pace: [86, 72, 58] },
  { id: 'glacier', name: '冰河湖', region: 'southeast', stops: ['skaftafell', 'jokulsarlon', 'diamond-beach'], pace: [88, 74, 60] },
  { id: 'fjords', name: '蓝教堂', region: 'eastfjords', stops: ['hengifoss', 'seydisfjardarkirkja'], pace: [72, 60, 48] },
  { id: 'myvatn', name: '米湖', region: 'north', stops: ['godafoss', 'skutustadagigar', 'hverir'], pace: [80, 68, 56] },
  { id: 'snaefell', name: '草帽山', region: 'snaefellsnes', stops: ['kirkjufell', 'budakirkja', 'gatklettur'], pace: [76, 64, 52] },
  { id: 'kjolur', name: '克约吕尔', region: 'highlands', stops: ['gullfoss', [64.765, -19.385, '35']], pace: [58, 48, 38] },
];

// 进区路：第一次去一个区，从风景好的一头开进营地，只取最后十五公里。
export const arrivals = [
  ['golden', '开进黄金圈', 'almannagja', [78, 66, 54]],
  ['south', '开进南岸', 'skogafoss', [86, 72, 58]],
  ['southeast', '开进冰川东南', 'jokulsarlon', [88, 74, 60]],
  ['eastfjords', '开进东峡湾', 'hengifoss', [76, 64, 52]],
  ['north', '开进北部', [65.56, -18.6, '1'], [80, 68, 56]],
  ['snaefellsnes', '开进斯奈山', 'budakirkja', [76, 64, 52]],
  ['highlands', '开进高地', 'gullfoss', [58, 48, 38]],
].map(([region, name, from, pace]) => ({ id: 'in-' + region, name, region, stops: [from], pace, arrive: true }));
export const arrivalOf = (region) => arrivals.find((t) => t.region === region) || null;
const RUN = 15000;

const cache = new Map();
export function tripRoute(roads, t) {
  if (!cache.has(t.id)) {
    const hits = t.stops.map((s) =>
      Array.isArray(s) ? waypoint(roads, s) : snapRoad(roads, ...project(site(s).lat, site(s).lon)),
    );
    if (t.arrive) {
      const camp = snapRoad(roads, ...content.camps.find((c) => c.id === t.region).start), way = trip(roads, [hits[0], camp]);
      const q = coursePoint(way, Math.max(0, way.length - RUN));
      cache.set(t.id, trip(roads, [snapRoad(roads, q.x, q.y), camp]));
    } else cache.set(t.id, trip(roads, hits));
  }
  const r = cache.get(t.id);
  r.index = 0;
  r.progress = 0;
  return r;
}
export const stopName = (s) => (Array.isArray(s) ? '' : site(s).name_zh);
// 奖牌线：秒
export function tripMedals(t, meters) {
  return t.pace.map((v) => (meters / 1000 / v) * 3600);
}
// 结算：返回奖牌（0 没有、1 铜、2 银、3 金）和奖励
export function settleTrip(p, t, meters, seconds, car) {
  const lines = tripMedals(t, meters),
    medal = seconds <= lines[0] ? 3 : seconds <= lines[1] ? 2 : seconds <= lines[2] ? 1 : 0,
    km = meters / 1000;
  const best = p.trips[t.id],
    time = best?.phys === PHYS ? best.seconds : Infinity,
    pb = seconds < time;
  const k = [0.4, 0.7, 1, 1.3][medal],
    money = Math.round(km * 450 * k),
    xp = Math.round(km * 14 * k);
  reward(p, money, xp);
  p.trips[t.id] = { seconds: Math.min(time, seconds), phys: PHYS, medal: Math.max(best?.medal || 0, medal) };
  tell('trip', { p, trip: t, seconds, medal, car, money });
  return { medal, money, xp, pb };
}
