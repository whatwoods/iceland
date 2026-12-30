// node tools/bridge-check.mjs [--all] [--measure]。全岛短桥、下穿路、实际导航网格与车轮接触。
import assert from 'node:assert/strict';
import { roadMesh } from './drive/road-mesh.mjs';
import { world, motion, run, nav, events, buildCourse, coursePoint } from './drive/island.mjs';
import { cellStep, gridHeight } from '../src/world/terrain-grid.js';
import { lowArch } from '../src/world/road-grade.js';
import { rivalSurface, rivalView } from '../src/game/rival-motion.js';
const { geo, ground, roads, focus } = await world();
const detail = process.argv.includes('--measure'), all = process.argv.includes('--all');
const check = (ok, why) => { if (!ok) { if (detail) console.warn(why); else assert.fail(why); } };
const stats = { jump: 0, short: 0, lifted: 0, kept: 0, crown: 0, wet: 0, gap: Infinity, samples: 0, low: Infinity, high: -Infinity, driving: [] };
const bridges = roads.edges.filter((e) => e.attr[4]);
const at = (e, d) => {
  const s = e.segs.find((p) => p.along + p.len >= d) || e.segs.at(-1);
  return [s, Math.max(0, Math.min(1, (d - s.along) / s.len))];
};
const slope = (e, dir) => {
  const s = dir > 0 ? e.segs[0] : e.segs.at(-1), t = dir > 0 ? 0 : 1;
  const d = Math.min(.01, s.len * .25);
  return (ground.roadHeight(s, t + dir * d / s.len) - ground.roadHeight(s, t)) / d;
};
for (const e of bridges) {
  const h0 = ground.roadHeight(...at(e, 0)), h1 = ground.roadHeight(...at(e, e.length));
  if (e.length < 130) {
    if (lowArch(e)) stats.short++;
    else stats.lifted++;
    for (const [node, dir] of [[e.a, 1], [e.b, -1]]) {
      const h = dir > 0 ? h0 : h1;
      for (const [other, face] of roads.links[node]) {
        if (other === e) continue;
        if (roads.links[node].length === 2) {
          const jump = Math.abs(slope(e, dir) + slope(other, face));
          stats.jump = Math.max(stats.jump, jump);
          check(jump < .015, e.id + ' 桥头坡度不连续 ' + jump);
        }
        const z = ground.roadHeight(...at(other, face > 0 ? 0 : other.length));
        check(Math.abs(z - h) < .002, e.id + ' 桥头台阶 ' + (z - h));
      }
    }
    const crown = ground.roadHeight(...at(e, .5 * e.length)) - (h0 + h1) / 2;
    stats.crown = Math.max(stats.crown, crown);
    check(Math.abs(crown) < 1.75, e.id + ' 短桥车道拱高异常 ' + crown);
  } else {
    stats.kept++;
    for (const f of [.25, .5, .75]) {
      const z = ground.roadHeight(...at(e, f * e.length));
      check(Math.abs(z - h0 - (h1 - h0) * f - 1.6 * Math.sin(Math.PI * f)) < 1e-5, e.id + ' 原桥下净空改变');
    }
  }
}
// 跨线桥和停车楼引桥都要与单层路床分开。
for (const id of [18550, 22126]) check(!lowArch(roads.edges[id]), id + ' 下穿道路误作低拱桥');
check(stats.short > 800 && stats.lifted > 90 && stats.kept >= 40 && stats.short + stats.lifted + stats.kept === bridges.length, '桥梁分类异常');
console.log('普通短桥、跨线短桥、长桥、最大拱高', stats.short, stats.lifted, stats.kept, stats.crown);

function ribbon(course, start, end) {
  const height = roadMesh(ground, course, start, end);
  let missing = 0, low = Infinity, high = -Infinity;
  for (let d = start + .5; d < end; d++) {
    const { line, deck } = height(coursePoint(course, d));
    if (!Number.isFinite(line - deck)) { missing++; continue; }
    low = Math.min(low, line - deck);
    high = Math.max(high, line - deck);
    stats.samples++;
  }
  if (detail) console.log('引导', start, { missing, low, high });
  stats.low = Math.min(stats.low, low);
  stats.high = Math.max(stats.high, high);
  check(!missing && low > .005 && high < .14, '引导带与桥面不贴合 ' + start + ' ' + [missing, low, high]);
}

// 同一公路赛的双车道短桥，既测中心线，也测靠近左侧护栏的超车线。
function cross(course, id, side) {
  course.progress = 1267;
  course.index = 0;
  const q = coursePoint(course, course.progress), m = motion(ground, id);
  const x = q.x + q.uy * side, y = q.y - q.ux * side;
  m.reset(x, y, Math.atan2(q.ux, q.uy));
  m.settle(x, y, m.heading, 33.34);
  let up = 0, yaw = 0, steer = 0, loose = 0, slip = 0;
  const wrap = (v) => Math.atan2(Math.sin(v), Math.cos(v));
  run(m, 9, () => {
    nav.follow(course, m.x, m.y);
    const s = course.progress;
    if (s >= 1440) return;
    const aim = coursePoint(course, s + 15), p = coursePoint(course, s);
    const off = side * Math.max(0, Math.min(1, (1348 - s) / 50));
    const err = wrap(Math.atan2(aim.x + aim.uy * off - m.x, aim.y - aim.ux * off - m.y) - m.heading);
    up = Math.max(up, Math.abs(m.vz));
    steer = Math.max(steer, Math.abs(m.steer));
    yaw = Math.max(yaw, Math.abs(wrap(m.heading - Math.atan2(p.ux, p.uy))) * 180 / Math.PI);
    slip = Math.max(slip, Math.abs(m.core.tel.vLat));
    if (m.air) loose++;
    return { pilot: true, steer: Math.atan(5.4 * Math.sin(err) / 15) / .53, gas: Math.min(1, Math.max(0, (34 - m.speed) / 1.5)) };
  });
  const row = { id, side, end: course.progress, up, yaw, steer, loose, slip };
  stats.driving.push(row);
  check(course.progress >= 1440 && loose === 0 && !m.collisions && !m.recoveries && yaw < 12 && slip < 2, '直道过桥失稳 ' + JSON.stringify(row));
}
// 凯夫拉维克公路赛走桥上，雨夜首都淘汰赛走桥下。两轴取最近中线会让同一辆车跨层。
const levels = new Set();
stats.rivals = { samples: 0, step: 0, pitch: 0 };
async function crossLevel(course, part) {
  const { s, start, len } = part;
  if (levels.has(s)) return;
  levels.add(s);
  await focus(s.x, s.y);
  const d = { model: 'C', speed: 20 }, viewer = { ground };
  const race = { course, viewer, ai: [d], phase: 'running', elapsed: 0 };
  for (const lane of [-1.7, 0, 1.7]) {
    let last;
    for (let at = start; at < start + len; at += .25) {
      const q = coursePoint(course, at);
      viewer.x = q.x;
      viewer.y = q.y;
      Object.assign(d, { lane, meters: at, pose: q });
      race.viewAt = null;
      const p = rivalView(d, race, roads, 0);
      const ref = ground.roadHeight(s, part.a + part.dir * (at - start) / s.len);
      const { h, pitch } = p;
      // 另一辆车留在对层，重画同一辆车的位置和俯仰应保持不变。
      race.viewContact.nearest.s = s.otherLevel[0];
      race.viewAt = null;
      const again = rivalView(d, race, roads, 0);
      rivalSurface(race, again, ground);
      check(Math.abs(h - ref) < .5 && h === again.h && pitch === again.pitch, '对手跨层或俯仰受前车影响 ' + s.edge.id + ' ' + at);
      stats.rivals.samples++;
      stats.rivals.pitch = Math.max(stats.rivals.pitch, Math.abs(pitch));
      if (last != null) stats.rivals.step = Math.max(stats.rivals.step, Math.abs(p.h - last));
      last = p.h;
    }
  }
}
const tested = new Set();
for (const e of events.events) {
  const course = buildCourse(roads, e);
  for (const part of course.parts) if (part.s.otherLevel) await crossLevel(course, part);
  for (const { s, start } of course.parts) {
    const edge = s.edge;
    if (!lowArch(edge) || tested.has(edge.id)) continue;
    tested.add(edge.id);
    await focus(s.x, s.y);
    for (const p of edge.segs) {
      const n = Math.ceil(p.len * 2);
      if (edge.id === 13596) for (let i = 1; i <= n; i++) {
        const change = ground.roadHeight(p, i / n) - ground.roadHeight(p, (i - 1) / n);
        check(Math.abs(change) * n / p.len < .06, e.id + ' 阿库雷里桥面出现陡坡');
      }
      for (let i = 0; i <= n; i++) for (const side of [-.84, 0, .84]) {
        const t = i / n, x = p.x + p.dx * t + side * p.half * p.dy / p.len;
        const y = p.y + p.dy * t - side * p.half * p.dx / p.len;
        const top = ground.roadHeight(p, t) + .04, gap = top - ground.height(x, y);
        if (geo.waterDepth(x, y) > .01) stats.wet++;
        stats.gap = Math.min(stats.gap, gap);
        check(gap > .07, e.id + ' 水面或岸坡高于桥面 ' + edge.id);
      }
    }
    if (edge.id === 13596) {
      for (const [id, side] of [['open', 0], ['open', -2.45], ['D', 0]]) cross(course, id, side);
    }
    if (all || [13596, 1257, 13963, 26287].includes(edge.id)) ribbon(course, start, start + edge.length);
  }
}
check(stats.rivals.samples > 1000 && stats.rivals.step < .1 && stats.rivals.pitch < .25, '对手显示高度或俯仰突变');
check(stats.driving.length === 3 && stats.samples > (all ? 1000 : 150) && stats.wet > 500, '测试覆盖不足');
// 全岛粗扫中路面和连续地形最接近的位置在 943 号路的桥头。
// 这里离海面 17 米多，按米格三角形取河水和草岸的高度，海浪不会抬升它们。
async function riverClearance() {
  const bridge = roads.edges[13581], s = bridge.segs[0], a = roads.edges[6355], b = roads.edges[13580];
  await focus(s.x, s.y);
  const on = (e, d) => { const [s, t] = at(e, d); return { s, t }; };
  const from = on(a, a.length - 35), to = on(b, 35);
  const way = nav.trip(roads, [from, to]), reversed = nav.trip(roads, [to, from]);
  const end = way.parts.find(p => p.s.edge === bridge).start + bridge.length;
  const gate = coursePoint(way, end);
  let gap = Infinity, wet = 0, samples = 0, contacts = 0, travelled = 0;
  for (const half of [12, 32]) {
    const height = roadMesh(ground, way, end - 26, end + 6, half === 12 ? 0 : 1);
    for (const view of [-160, -50, -20, 0, 20, 50, 160]) {
      const cx = gate.x + gate.ux * view, cy = gate.y + gate.uy * view;
      for (let i = -245; i <= 65; i += 5) for (const side of [-1, -.96, -.5, 0, .5, .96, 1]) {
        const p = coursePoint(way, end + i * .1);
        const x = p.x + p.uy * side * s.half, y = p.y - p.ux * side * s.half;
        const z = cellStep(x, y, cx, cy, half);
        const u = Math.floor(x / z) * z, v = Math.floor(y / z) * z;
        const dx = (x - u) / z, dy = (y - v) / z;
        // clipmapGeometry 每格按右下到左上剖分，必须和渲染器使用同一条对角线。
        const h = (i, j) => gridHeight(ground, u + i * z, v + j * z, cx, cy, z, half);
        const land = dx + dy <= 1
          ? (1 - dx - dy) * h(0, 0) + dx * h(1, 0) + dy * h(0, 1)
          : (dx + dy - 1) * h(1, 1) + (1 - dy) * h(1, 0) + (1 - dx) * h(0, 1);
        const { deck } = height({ x, y });
        if (geo.waterDepth(x, y) > .02) wet++;
        gap = Math.min(gap, deck - land);
        samples++;
      }
    }
  }
  check(gap > .1 && wet > 1000, '943 桥面渗水或被岸坡盖住 ' + gap);
  for (const [id, mode] of [['D', 'dry'], ['open', 'rain'], ['pickup', 'winter']]) {
    const climate = { wet: () => mode === 'rain' ? 1 : 0, winter: () => mode === 'winter', cold: () => mode === 'winter' };
    for (const course of [way, reversed]) for (const offset of [-.5, 0, .5]) {
      const m = motion(ground, id, { climate }), q = coursePoint(course, 10);
      const x = q.x + q.uy * offset, y = q.y - q.ux * offset, heading = Math.atan2(q.ux, q.uy);
      course.progress = 10;
      course.index = 0;
      let immersed = 0, onSpan = 0, air = 0;
      const sample = m.terrain.sample;
      m.terrain.sample = (ax, ay, out) => {
        sample(ax, ay, out);
        if (Number.isFinite(out.water)) immersed++;
        contacts++;
      };
      m.reset(x, y, heading);
      m.settle(x, y, heading, 24);
      run(m, 5, () => {
        nav.follow(course, m.x, m.y);
        if (course.progress >= course.length - 14) return;
        if (m.hit?.s.edge === bridge) onSpan++;
        if (m.air) air++;
        const aim = coursePoint(course, course.progress + 11);
        const err = Math.atan2(aim.x + aim.uy * offset - m.x, aim.y - aim.ux * offset - m.y) - m.heading;
        return { pilot: true, steer: Math.atan(5.4 * Math.sin(err) / 11) / .53, gas: Math.min(1, Math.max(0, (24 - m.speed) / 1.5)) };
      });
      check(onSpan > 20 && course.progress >= course.length - 14 && !air && !m.collisions && !m.recoveries,
        '943 桥头未驶通 ' + id + ' ' + offset);
      check(!immersed && m.depthMax === 0 && !m.splashes, '943 路面误判涉水 ' + id + ' ' + mode);
      travelled++;
    }
  }
  stats.river = { samples, wet, gap, travelled, contacts };
}
if (all) await riverClearance();

console.log(JSON.stringify(stats));
