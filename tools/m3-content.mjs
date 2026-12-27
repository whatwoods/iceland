import { ringCoverage } from './m3-coverage.mjs';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import places from '../src/generated/places.js';
import graph from '../src/generated/roads.js';
import { Roads, foot } from '../src/world/roads.js';
import { shortest, snapRoad } from '../src/world/navigation.js';
import { roadDirection } from '../src/world/directions.js';
import { project, unproject } from '../src/world/projection.js';
import { waypoint, region, airport } from '../src/world/itineraries.js';
import { Race, advanceDriver } from '../src/game/race.js';
import { buildCourse, coursePoint } from '../src/game/course.js';

const roads = new Roads();
for (const _ of roads.build(graph)) {
}
// 用车库等级和实赛步长定标，金牌截止时间同时受最快对手到线时刻约束。
// 这里算的牌线只是草稿。写完 events.js 以后要接着跑：
//   node tools/race-lines.mjs（五场越野绕开深水和房子），再 node tools/race-tune.mjs all（牌线和对手配速，约十分钟）。
process.on('exit', (code) => { if (!code) console.log('接着跑 node tools/race-lines.mjs，再跑 node tools/race-tune.mjs all'); });
function tune(event) {
  function reference(factor) {
    const course = buildCourse(roads, event), race = new Race(event, course, event.class), car = {};
    race.auto.factor = factor;
    for (let i = 0; i < 900000 && race.phase !== 'result'; i++)
      race.step(1/30, car, {autopilot:true});
    if (race.phase !== 'result') throw Error('定标未完赛 ' + event.id);
    return race;
  }
  const race = reference(1.18 + .035 * 'DCBAS'.indexOf(event.class)), skilled = race.elapsed;
  const novice = reference(.77).elapsed;
  if(race.rank !== 1) throw Error('熟练参照未夺冠 '+event.id);
  while(race.ai.length && !race.ai.some(d=>d.finish) && race.elapsed < novice*2){
    for(const d of race.ai) advanceDriver(d,race,1/30,null,race.ai);
    race.elapsed+=1/30;
  }
  const first=Math.min(...race.ai.filter(d=>d.finish).map(d=>d.finish));
  event.medals=[Math.ceil(novice*1.11),Math.ceil(novice*.53+skilled*.47),
    Math.min(Math.ceil(skilled*1.055), Math.max(Math.ceil(skilled*10)/10, Math.floor(first*10)/10))];
}
if(process.argv.includes('--tune')) {
  const data=(await import('../src/generated/events.js')).default;
  for(const event of data.events.filter(e=>!e.special&&!e.elite)) tune(event);
  fs.writeFileSync('src/generated/events.js','export default '+JSON.stringify(data)+';\n');
  process.exit(0);
}
const regions = [
  'capital',
  'golden',
  'south',
  'southeast',
  'eastfjords',
  'north',
  'snaefellsnes',
  'highlands',
];
const labels = [
  'Reykjanes',
  'Gullni hringurinn',
  'Suðurland',
  'Suðausturland',
  'Austfirðir',
  'Norðurland',
  'Snæfellsnes',
  'Hálendið',
];
const area = (x, y) => regions[labels.indexOf(region(x, y))];
const km = (n) => Math.round(n * 10) / 10;
function walk(hit, direction, meters) {
  let { s, t } = hit,
    dir = roadDirection(s.edge.id) || direction,
    remaining = meters;
  const edges = [],
    traversed = new Set();
  while (remaining > 0.02) {
    const available = (dir > 0 ? 1 - t : t) * s.len,
      take = Math.min(remaining, available);
    if (take > 0.001) {
      const a = s.along + s.len * t,
        b = a + dir * take,
        previous = edges.at(-1);
      if (previous?.[0] === s.edge.id && Math.abs(previous[2] - a) < 0.1) previous[2] = b;
      else edges.push([s.edge.id, a, b]);
    }
    remaining -= take;
    traversed.add(s.edge.id * 2 + Number(dir > 0));
    const next = roads.next(
      s,
      dir,
      (other, sign) =>
        roadDirection(other.edge.id) !== -sign && !traversed.has(other.edge.id * 2 + Number(sign > 0)),
    );
    if (!next) break;
    [s, dir] = next;
    t = dir > 0 ? 0 : 1;
  }
  return edges.map(([id, a, b]) => [id, km(a), km(b)]);
}
function routeBetween(hits) {
  const edges = [];
  for (let i = 1; i < hits.length; i++) {
    for (const { s, a, b } of shortest(roads, hits[i - 1], hits[i]).parts) {
      const start = s.along + a * s.len,
        end = s.along + b * s.len,
        previous = edges.at(-1);
      if (
        previous?.[0] === s.edge.id &&
        Math.abs(previous[2] - start) < 0.01 &&
        (end - start) * (previous[2] - previous[1]) > 0
      )
        previous[2] = end;
      else edges.push([s.edge.id, start, end]);
    }
  }
  return edges.map(([id, a, b]) => [id, km(a), km(b)]);
}
const total = (edges) => edges.reduce((sum, [, a, b]) => sum + Math.abs(b - a), 0);
function referenceEdges(edges) {
  return edges.map(([id, a, b]) => {
    const e = roads.edges[id], scale = e.referenceLength / e.length;
    return [id, km(a * scale), km(b * scale)];
  });
}
function circuit(hit, wide) {
  const scored = [];
  for (const e of roads.edges) {
    if (!e.segs.length) continue;
    const s = e.segs[0],
      d = Math.hypot(s.x - hit.x, s.y - hit.y);
    if (d < 3500 && !e.attr[2] && e.length > 60) scored.push([d, e]);
  }
  scored.sort((a, b) => a[0] - b[0]);
  for (const [, e] of scored) {
    // 从两个合法转向拼闭合环，过滤重复经过的边和过短的街坊。
    const oneway = roadDirection(e.id) || 1;
    for (const distance of [950, 1250, 1550, 700]) {
      const begin = { s: e.segs[0], t: 0 };
      const half = walk(begin, oneway, distance);
      if (half.length < 2) continue;
      const last = half.at(-1),
        endEdge = roads.edges[last[0]],
        lastSeg = endEdge.segs.find((s) => s.along + s.len >= last[2]) || endEdge.segs.at(-1);
      const endHit = { s: lastSeg, t: Math.max(0, Math.min(1, (last[2] - lastSeg.along) / lastSeg.len)) };
      // 环路回程封住去程中间一条边，寻找真正的另一条街。
      const block = roads.edges[half[half.length >> 1][0]],
        old = [roads.links[block.a], roads.links[block.b]];
      try {
        roads.links[block.a] = old[0].filter(([v]) => v !== block);
        roads.links[block.b] = old[1].filter(([v]) => v !== block);
        const back = routeBetween([endHit, begin]),
          edges = [...half, ...back],
          len = total(edges);
        const duplicate = back.reduce(
          (s, [id, a, b]) => s + (half.some((row) => row[0] === id) ? Math.abs(a - b) : 0),
          0,
        );
        if (
          !edges.some(([id, a, b], i) => {
            const [next, c, d] = edges[(i + 1) % edges.length];
            return next === id && (b - a) * (d - c) < 0;
          }) &&
          len >= 2000 &&
          len <= 4000 &&
          duplicate < 40 &&
          (!wide || edges.every(([id]) => roads.edges[id].half >= 2.8))
        )
          return edges;
      } catch {
      } finally {
        [roads.links[block.a], roads.links[block.b]] = old;
      }
    }
  }
  throw Error('找不到闭合街道 ' + hit.x);
}
const centers = [
  ['凯夫拉维克', 64.0, -22.55, '41', 0],
  ['塞尔福斯', 63.938, -21.004, '1', 1],
  ['维克', 63.4197, -19.0035, '1', 2],
  ['霍芬', 64.26, -15.22, '1', 3],
  ['埃伊尔斯塔济', 65.264, -14.4, '1', 4],
  ['阿库雷里', 65.68, -18.09, '1', 5],
  ['博尔加内斯', 64.539, -21.916, '1', 6],
  ['凯尔灵山', 64.645, -19.3, '35', 7],
  ['斯科加', 63.526, -19.52, '1', 2],
  ['米湖', 65.64, -16.91, '1', 5],
  ['海拉', 63.836, -20.398, '1', 2],
  ['教堂镇', 63.79, -18.05, '1', 3],
  ['布伦迪欧斯', 65.66, -20.28, '1', 5],
  ['霍尔斯沃德吕尔', 63.751, -20.225, '1', 2],
  ['雷克雅未克', 64.14, -21.915, '', 0],
  ['哈夫纳菲厄泽', 64.068, -21.944, '', 0],
  ['格伦达菲厄泽', 64.924, -23.261, '54', 6],
  ['勒伊加湖', 64.217, -20.733, '37', 1],
  ['厄克西山口', 64.83, -14.66, '939', 4],
  ['基亚尔维古尔', 64.7652, -19.3847, '35', 7],
];
const events = [],
  camps = [];
const suffix = {
  road: '公路赛',
  circuit: '街道环赛',
  rally: '砂石拉力',
  cross: '越野穿越',
  expedition: '高地远征',
  duel: '对局',
};
function add(type, place, edges, extra = {}) {
  const num = events.filter((e) => e.type === type).length + 1;
  const e = {
    id: type + '-' + String(num).padStart(2, '0'),
    type,
    name: place[0] + suffix[type],
    region: regions[place[4]],
    class: num < 4 ? 'D' : num < 8 ? 'C' : 'B',
    level: num < 4 ? 1 : num < 8 ? 4 : 8,
    weather: null,
    hour: null,
    edges: edges && referenceEdges(edges),
    ...extra,
  };
  const course = buildCourse(roads, e),
    first = coursePoint(course, 0);
  e.start = [Math.round(first.x), Math.round(first.y)];
  e.length = Math.round(course.length);
  const speed = { road: 28, circuit: 17, rally: 22, cross: 18, expedition: 20, duel: 28 }[type] || 25;
  e.medals = [0.66, 0.86, 1.04].map((k) => Math.round(e.length / (speed * k) + 3));
  events.push(e);
  return e;
}
const airportRoad = routeBetween([
  snapRoad(roads, ...project(...airport)),
  waypoint(roads, [64.04, -22.05, '41']),
]);
function sliceEdges(edges, start, end) {
  let cursor = 0;
  const out = [];
  for (const [id, a, b] of edges) {
    const len = Math.abs(b - a),
      lo = Math.max(start, cursor),
      hi = Math.min(end, cursor + len);
    if (hi > lo)
      out.push([id, km(a + Math.sign(b - a) * (lo - cursor)), km(a + Math.sign(b - a) * (hi - cursor))]);
    cursor += len;
  }
  return out;
}
// 太长的赛事裁短：金牌五分钟以内，远征八到十公里。--trim 只裁超了的，裁完重算奖牌线。
const cut = { expedition: 480 }, most = 300;
function trim(e) {
  const goal = cut[e.type] || most;
  if (e.special || e.intro || e.elite || e.medals[2] <= goal) return false;
  if (e.laps > 2) e.laps = 2;
  else {
    const keep = (goal * 0.97) / e.medals[2];
    if (e.points) e.points = e.points.slice(0, Math.ceil(e.points.length * keep));
    else e.edges = sliceEdges(e.edges, 0, total(e.edges) * keep);
  }
  e.length = Math.round(buildCourse(roads, e).length);
  tune(e);
  return true;
}
if(process.argv.includes('--trim')) {
  const data=(await import('../src/generated/events.js')).default;
  for(const e of data.events) { const was=[e.length,e.medals[2]]; if(trim(e)) console.log(e.id,was.join(' '),'→',e.length,e.medals.join('/')); }
  fs.writeFileSync('src/generated/events.js','export default '+JSON.stringify(data)+';\n');
  process.exit(0);
}
// 名路十场（A、S 级）：--elite 只重做带 elite 标记的，别的一场不动。路线在 elite-list.mjs，阵容在 src/game/elite.js。
if(process.argv.includes('--elite')) {
  const { list } = await import('./elite-list.mjs'), { crewOf, MEET } = await import('../src/game/elite.js');
  const data=(await import('../src/generated/events.js')).default, old=new Map(data.events.map(e=>[e.id,e])), only=process.argv[process.argv.indexOf('--elite')+1];
  // 双向分开的街要按朝向挑哪一侧。
  const street = ([lat, lon, name, heading]) => {
    if (heading === undefined) return waypoint(roads, [lat, lon, name]);
    const [x, y] = project(lat, lon);
    let best = null;
    for (const e of roads.edges) if (e.attr[1] === name) for (const s of e.segs) {
      const dir = roadDirection(e.id) || 1, q = foot(s, x, y);
      if (Math.cos(Math.atan2(dir * s.dx, dir * s.dy) - heading * Math.PI / 180) > .5 && (!best || q.d < best.d)) best = q;
    }
    return best;
  };
  data.events=data.events.filter(e=>!e.elite);
  for (const { at, cut, ...spec } of list) {
    if (only && !only.startsWith('--') && !only.split(',').includes(spec.id) && old.has(spec.id)) { data.events.push(old.get(spec.id)); continue; }
    const way = routeBetween(at.map(street)), e = { ...spec, level: 99, elite: 1, edges: referenceEdges(cut ? sliceEdges(way, ...cut) : way), rivals: crewOf(spec).map((c) => c.model) };
    const course = buildCourse(roads, e), first = coursePoint(course, 0), plain = { ...e, rule: undefined };
    e.start = [Math.round(first.x), Math.round(first.y)];
    e.length = Math.round(course.length);
    // 定标时先不管规则：淘汰会让慢的那次跑不到终点。
    plain.medals = [900, 800, 700];
    tune(plain);
    e.medals = plain.medals;
    if (e.rule === 'catch') {
      const race = new Race(plain, buildCourse(roads, plain), e.class), aim = e.medals[2], own = [];
      for (const d of race.ai) { d.meters = 9; d.speed = 0; for (race.elapsed = 0; !d.finish; race.elapsed += 1/30) advanceDriver(d, race, 1/30, null, []); own.push(d.finish); }
      e.heads = own.map((t, i) => Math.round(MEET[own.length][i] * (t - aim) * 10) / 10);
    }
    console.log(e.id, e.name, e.length, e.medals.join('/'), e.heads ? '先走 ' + e.heads.join('/') : '');
    data.events.push(e);
  }
  fs.writeFileSync('src/generated/events.js','export default '+JSON.stringify(data)+';\n');
  process.exit(0);
}
for (const [i, k] of [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12].entries()) {
  const p = centers[k],
    hit = waypoint(roads, p.slice(1, 4));
  let dir = i % 2 ? 1 : -1;
  if (!i) dir = Math.sign(hit.s.dx);
  add(
    'road',
    p,
    i === 0
      ? sliceEdges(airportRoad, 3600, 7722) // 第一场约三分钟
      : i === 1
        ? sliceEdges(routeBetween([hit, waypoint(roads, [63.836, -20.398, '1'])]), 0, 5800)
        : walk(hit, dir, 5200 + i * 610),
    { intro: i === 0 },
  );
}
for (const k of [14, 5, 1, 15, 4, 14, 5, 1]) {
  const p = centers[k],
    prior = events.filter((e) => e.type === 'circuit' && e.region === regions[p[4]]).length;
  const hit = snapRoad(roads, ...project(p[1] + 0.006 * prior, p[2] + 0.018 * prior));
  const edges = circuit(hit, k === 15);
  add('circuit', p, edges, { laps: prior ? 3 : 2, name: p[0] + (prior ? '东街' : '中心') + '环赛' });
}
const gravel = [
  ['厄克西山口', 64.83, -14.65, '939', 4],
  ['布雷兹河谷', 64.8, -14.5, '95', 4],
  ['布迪尔', 64.82, -23.38, '', 6],
  ['斯奈山山口', 64.87, -23.34, '', 6],
  ['海克拉', 64.01, -19.8, '', 7],
  ['勒伊加湖', 64.26, -20.72, '', 1],
  ['黛提瀑布', 65.82, -16.38, '864', 5],
  ['霍芬山口', 64.36, -15.42, 'F985', 3],
  ['斯科加河谷', 63.58, -19.59, '', 2],
  ['雷克尼斯', 63.89, -22.12, '', 0],
];
function gravelHit(p) {
  let best = null;
  for (const e of roads.edges)
    if (e.attr[2] && (p[0] !== '斯奈山山口' || e.length > 4700) && (!p[3] || e.attr[0] === p[3]))
      for (const s of e.segs) {
        const q = foot(s, ...p.xy);
        if (!best || q.d < best.d) best = q;
      }
  return best;
}
for (const [i, p] of gravel.entries()) {
  p.xy = project(p[1], p[2]);
  const hit = gravelHit(p);
  const a = walk(hit, 1, 4800 + i * 350),
    b = walk(hit, -1, 4800 + i * 350);
  const score = (es) =>
    es.reduce((n, [id, a, b]) => n + (roads.edges[id].attr[2] ? 1 : 0) * Math.abs(a - b), 0);
  add('rally', p, score(a) > score(b) ? a : b);
}
for (const [i, k] of [0, 2, 3, 4, 5, 6, 7, 8, 10, 11].entries()) {
  const p = i === 2 ? ['斯卡夫塔沙原', 63.96, -16.7, '1', 3] : centers[k],
    hit = waypoint(roads, p.slice(1, 4)),
    base = buildCourse(roads, {
      edges: referenceEdges(i === 0 ? sliceEdges(airportRoad, 6000, 12500) : walk(hit, 1, 6700 + i * 310)),
    });
  const pts = [];
  for (let d = 1550; d < base.length; d += 32) {
    const q = coursePoint(base, d),
      off = pts.length ? 13 + 6 * Math.sin(d / 360) : 0;
    pts.push([Math.round(q.x + q.uy * off), Math.round(q.y - q.ux * off)]);
  }
  add('cross', p, undefined, { points: pts, gateStep: 8 });
}
for (const [i, p] of [
  ['克韦拉韦德利尔', 64.86, -19.55, '35', 7],
  ['基亚尔维古尔', 64.7652, -19.3847, '35', 7],
  ['朗曼纳劳加', 64.025, -19.08, 'F208', 7],
  ['斯普伦吉桑杜尔', 64.64, -18.15, 'F26', 7],
].entries()) {
  let q = waypoint(roads, p.slice(1, 4));
  if (i === 2) {
    const crossings = places.fords
      .map(([x, y]) => roads.nearest(x, y, 14))
      .filter((v) => v?.s.edge.attr[0] === 'F208');
    if (crossings.length)
      q = crossings.sort((a, b) => Math.hypot(a.x - q.x, a.y - q.y) - Math.hypot(b.x - q.x, b.y - q.y))[0];
  }
  add('expedition', p, walk(q, i % 2 ? -1 : 1, 21500 + i * 3700));
}
for (const [i, k] of [17, 16, 9, 18].entries()) {
  const p = centers[k],
    q = waypoint(roads, p.slice(1, 4)),
    lead = roads.ahead(q, -1, 480);
  const e = add('duel', p, walk(snapRoad(roads, lead[0], lead[1]), 1, 6400 + i * 750));
  // 米湖是当地人开自己车上阵的单挑。标定时就用拉芬的 Hiace，避免误拿更快的 GTI 定配速。
  if (e.region === 'north') e.rivals = ['camper'];
}
const specs = [
  ['plane', '南岸低空航线', 8, 'clear', 13],
  ['lava', '雷克尼斯熔岩前锋', 0, 'cloudy', 18],
  ['sunset', '斯卡塔菲尔的日落', 3, 'clear', 18],
  ['horses', '北部河谷马群', 5, 'clear', 10],
  ['storm', '逃离高地沙尘', 19, 'sandstorm', 14],
  ['aurora', '米湖极光之夜', 9, 'clear', 0],
];
for (const [special, name, k, weather, hour] of specs) {
  const p = centers[k],
    path =
      special === 'plane'
        ? [
            [63.434, -19.16, '1'],
            [63.418, -19.006, '1'],
          ]
        : special === 'horses'
          ? [
              [65.516, -18.112, '821'],
              [65.606, -18.084, '821'],
            ]
          : special === 'lava'
            ? [
                [63.91, -22.43, '43'],
                [63.85, -22.43, '43'],
              ]
            : special === 'sunset'
              ? [
                  [64.006, -16.9, '1'],
                  [63.964, -17.10, '1'],
                ]
              : special === 'aurora'
                ? [
                    [65.651, -16.785, '1'],
                    [65.666, -16.62, '1'],
                  ]
                : null;
  const anchor = waypoint(roads, p.slice(1, 4)),
    lead = roads.ahead(anchor, 1, 260);
  let edges = path
    ? routeBetween(path.map((v) => waypoint(roads, v)))
    : walk(snapRoad(roads, lead[0], lead[1]), 1, 6200);
  // 保留河谷草岸，把终点设在公路进入湿地之前。
  if (special === 'horses') edges = sliceEdges(edges, 0, 3000);
  if (special === 'sunset') edges = sliceEdges(edges, 0, 8600);
  const e = add('showcase', p, edges, { id: special, name, special, weather, hour, class: 'D', level: 1 });
  // 米湖的报名点留在原处，从镇外路段发车。
  if (special === 'aurora') e.start = [596211, 572933];
}
for (const [i, k] of [14, 17, 2, 3, 4, 5, 16, 19].entries()) {
  const p =
      i === 0
        ? ['沃加尔', 63.976, -22.38, '41', 0]
        : i === 7
          ? ['克韦拉韦德利尔', 64.8656, -19.5548, '', 7]
          : centers[k],
    q = waypoint(roads, p.slice(1, 4));
  camps.push({
    id: regions[i],
    name: (i === 7 ? '克韦拉韦德利尔' : p[0]) + '营地',
    start: [Math.round(q.x), Math.round(q.y)],
  });
}
const candidates = [];
for (const e of roads.edges) {
  if (!e.attr[0] || !e.segs.length) continue;
  const step = e.attr[0] === '1' ? 550 : 2300;
  for (let at = Math.min(e.length / 2, step / 2); at < e.length; at += step) {
    const s = e.segs.find((s) => s.along + s.len >= at),
      t = (at - s.along) / s.len;
    const x = s.x + t * s.dx,
      y = s.y + t * s.dy,
      regionId = area(x, y);
    if (!regionId) continue;
    const hit = { s, t },
      prev = roads.ahead(hit, -1, 140),
      next = roads.ahead(hit, 1, 140),
      far = roads.ahead(hit, 1, 420);
    const curve = Math.acos(Math.min(1, Math.max(-1, -prev[2] * next[2] - prev[3] * next[3])));
    candidates.push({
      hit,
      x,
      y,
      region: regionId,
      curve,
      straight: Math.hypot(far[0] - x, far[1] - y) / 420,
      prev,
      next,
    });
  }
}
const relief = JSON.parse(
  execFileSync('python3', ['tools/m3-elevation.py'], {
    input: JSON.stringify(
      candidates.flatMap((p) => [p.prev, [p.x, p.y], p.next].map(([x, y]) => unproject(x, y))),
    ),
    maxBuffer: 64e6,
  }),
);
const challenges = [],
  occupied = events.map((e) => e.start);
const types = ['speed', 'zone', 'drift', 'jump'];
for (let i = 0; i < candidates.length; i++) {
  const p = candidates[i],
    [before, h, after] = relief.slice(3 * i, 3 * i + 3);
  p.crest = Math.min(h - before, h - after);
  p.scores = [p.straight - Math.min(0.3, p.curve), p.straight, p.curve, p.crest];
}
for (let i = 0; i < 150; i++) {
  const type = i < 120 ? i % 4 : 0,
    tag = types[type],
    id = challenges.length;
  let best,
    score = -Infinity;
  for (const p of candidates) {
    if (p.used) continue;
    if (type === 3 && p.crest <= 0) continue;
    if (type === 2 && p.curve < 0.16) continue;
    if (type < 2 && (p.straight < 0.96 || p.curve > 0.18)) continue;
    if ((type === 1 || type === 2) && Math.hypot(p.next[0] - p.x, p.next[1] - p.y) < 85) continue;
    if ((type === 1 || type === 2) && p.straight < 0.55) continue;
    const ring = p.hit.s.edge.attr[0] === '1',
      regional = id < 32 || id % 5 === 0;
    if (regional ? p.region !== regions[id < 32 ? Math.floor(id / 4) : Math.floor(id / 5) % 8] : !ring)
      continue;
    const space = Math.min(12000, ...occupied.map(([x, y]) => Math.hypot(x - p.x, y - p.y)));
    if (space < 450) continue;
    const geometry = p.scores[type],
      quality = type === 3 ? Math.max(-1, Math.min(1, geometry / 6)) : geometry;
    const n = space / 8000 + quality * (regional ? 0.95 : 0.35);
    if (n > score) {
      score = n;
      best = p;
    }
  }
  if (!best) throw Error('缺少挑战候选 ' + id);
  best.used = true;
  const { x, y, hit } = best;
  const length = tag === 'zone' ? 430 : tag === 'drift' ? 310 : 0;
  const end = length ? roads.ahead(hit, 1, length) : [x, y];
  const row = {
    id: tag + '-' + (challenges.filter((v) => v.type === tag).length + 1),
    type: tag,
    region: best.region,
    start: [Math.round(x), Math.round(y)],
    end: end.slice(0, 2).map(Math.round),
    edge: hit.s.edge.id,
    length,
    stars: [
      [65, 95, 122],
      [60, 85, 110],
      [60, 160, 290],
      [2, 5, 9],
    ][type],
  };
  occupied.push(row.start);
  challenges.push(row);
}

// 单行道的桩号未必沿行车方向增长。有一段顺桩号要绕 1.3 公里，同两扇门反过来刚好 310 米。
// 排完全部候选再调门，存档与周活动仍共用原编号。
for (const row of challenges) if (row.length) {
  const from = snapRoad(roads, ...row.start), to = snapRoad(roads, ...row.end);
  if (shortest(roads, from, to).length > row.length * 1.2 && Math.abs(shortest(roads, to, from).length - row.length) < 6) {
    [row.start, row.end] = [row.end, row.start];
    row.edge = to.s.edge.id;
  }
}

const groups = new Map();
for (const e of roads.edges) {
  if (!e.length || !e.attr[1] || !area(e.segs[0].x, e.segs[0].y)) continue;
  const name = e.attr[1],
    key = e.attr[0] + '|' + name;
  if (!groups.has(key)) groups.set(key, new Set());
  groups.get(key).add(e);
}
const named = [];
for (const group of groups.values())
  while (group.size) {
    const seed = group.values().next().value,
      edges = [],
      queue = [seed];
    group.delete(seed);
    while (queue.length) {
      const e = queue.pop();
      edges.push(e);
      for (const node of [e.a, e.b])
        for (const [other] of roads.links[node]) if (group.delete(other)) queue.push(other);
    }
    const length = edges.reduce((sum, e) => sum + e.referenceLength, 0);
    if (length > 1200)
      named.push({
        name: seed.attr[1],
        ref: seed.attr[0],
        length: km(length),
        edges: edges.map((e) => e.id),
      });
  }
for (const event of events.filter(e => !e.special)) tune(event);
for (const event of events) trim(event);
const collections = named
  .sort((a, b) => b.length - a.length)
  .slice(0, 120)
  .map((r, i) => ({ ...r, id: 'roadbook-' + i }));
const surveys = [];
const sites = JSON.parse(fs.readFileSync('docs/data/landmarks.json'));
// 道路调查点只补在挑战、赛事起点与地标留下的环线空档，玩家驶过可领取发现奖励。
function coverSeeds() {
  return [...events, ...challenges, ...camps, ...surveys]
    .map((p) => p.start)
    .concat(sites.map((s) => project(s.lat, s.lon)));
}
const before = ringCoverage(roads, coverSeeds());
for (let turn = 0; turn < 350; turn++) {
  const gap = ringCoverage(roads, coverSeeds()).gaps.sort((a, b) => b.far - a.far)[0];
  if (!gap) break;
  const e = roads.edges[gap.edge],
    s = e.segs.find((s) => s.along + s.len >= gap.at) || e.segs.at(-1),
    t = (gap.at - s.along) / s.len;
  const start = [s.x + s.dx * t, s.y + s.dy * t].map(Math.round);
  surveys.push({
    id: 'survey-' + surveys.length,
    name: (e.attr[1] || 'Hringvegur') + ' · ' + unproject(...start)[0].toFixed(3) + '°N',
    region: area(...start) || 'north',
    start,
  });
}
const coverage = ringCoverage(roads, coverSeeds());
fs.writeFileSync(
  'src/generated/events.js',
  'export default ' + JSON.stringify({ events, challenges, camps, collections, surveys }) + ';\n',
);
fs.writeFileSync('data-raw/m3-coverage.json', JSON.stringify({ before, coverage }, null, 2));
console.log(events.length, challenges.length, surveys.length, collections.length, coverage);
