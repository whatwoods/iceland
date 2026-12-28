// node tools/drive/road-arcs.mjs [--all]
// 直接量发布到 GPU 的铺装顶点、轮下接地点和物理墙，不启动整包渲染。
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { world, objects, OX, OY } from './island.mjs';
const { pavement } = await import('../../src/world/pavement.js');
const { addArcRows, arcFrame, roadArcs, trimArcBank } = await import('../../src/world/road-arc.js');
const { junctionEnd } = await import('../../src/world/road-junction.js');
const { buildSolids } = await import('../../src/drive/solids.js');
const { roads, ground, focus } = await world();
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const degrees = (x, y, u, v) => Math.abs(Math.atan2(x * v - y * u, x * u + y * v)) * 180 / Math.PI;
function largestTurn(points) {
  let largest = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    largest = Math.max(largest, degrees(b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y));
  }
  return largest;
}
async function paved(id, index) {
  const s = roads.edges[id].segs[index], q = s.edge.segs[index + 1];
  const { span } = roadArcs(roads, s).end, x = q.x, y = q.y;
  await focus(x, y);
  const road = pavement(new Scene(), ground, { add(g) { for (const _ of g); } }, { u: { detailLevel: { value: 2 } } });
  road.update(x, y, x, y, ground.roadHeight(s, 1), Math.atan2(s.dx, s.dy));
  const { geometry, position } = road.mesh, { position: p, section } = geometry.attributes;
  const lines = new Map();
  let lateral = 0, height = 0, samples = 0;
  for (let i = 0; i < p.count; i++) {
    const z = section.getZ(i), offset = section.getX(i) * s.half, station = section.getY(i);
    if (z !== -2 || Math.abs(station - q.along) > span + .002) continue;
    const a = { x: x + position.x + p.getX(i), y: y - position.z - p.getZ(i) };
    if (Math.hypot(a.x - x, a.y - y) > span + s.half + 1) continue;
    const hit = ground.roadHit(a.x, a.y, 14, {});
    assert(hit.s === s || hit.s === q);
    lateral = Math.max(lateral, Math.abs(hit.d - Math.abs(offset)));
    height = Math.max(height, Math.abs(ground.contact(a.x, a.y).h - p.getY(i)));
    const line = !offset ? 0 : Math.sign(offset) * (Math.abs(offset) > s.half ? 2 : 1);
    if (!lines.has(line)) lines.set(line, new Map());
    // 相邻路段里程分别存为单精度，弯心的两份顶点应在同一个位置。
    const key = Math.abs(station - q.along) < .002 ? q.along : station;
    const previous = lines.get(line).get(key);
    if (previous) assert(gap(previous, a) < .001);
    lines.get(line).set(key, a);
    samples++;
  }
  assert.equal(lines.size, 5, '中心、双侧标线和路肩都应连续');
  const turns = [...lines.values()].map(line => {
    assert(line.size >= 7);
    return largestTurn([...line].sort((a, b) => a[0] - b[0]).map(pair => pair[1]));
  });
  const original = degrees(s.dx, s.dy, q.dx, q.dy), peak = Math.max(...turns);
  // 内侧弧线的相邻法线向弯心收敛。同一段土坡的两片三角形不能翻向相反。
  const ids = geometry.index.array;
  function area(i) {
    const a = ids[i], b = ids[i + 1], c = ids[i + 2];
    return (p.getX(a) - p.getX(c)) * (p.getZ(b) - p.getZ(c)) - (p.getX(b) - p.getX(c)) * (p.getZ(a) - p.getZ(c));
  }
  let banks = 0;
  for (let i = 0; i < ids.length; i += 6) {
    const k = ids[i];
    if (section.getZ(k) < 4.5 || section.getZ(k) > 5 || Math.abs(section.getY(k) - q.along) > span + .002) continue;
    if (Math.hypot(position.x + p.getX(k), position.z + p.getZ(k)) > span + 17) continue;
    assert(area(i) * area(i + 3) >= -2e-8, '弯内土坡翻面');
    banks++;
  }
  assert(banks > 0);
  assert(peak < 4 && peak < original / 3);
  assert(lateral < .002 && height < .002);
  // 不同视距只改变弧段内的细分。切格时弯心两侧的中心线、路肩与标线必须保持原位。
  let seam = 0;
  for (const distance of [512, 1024]) {
    road.update(x + distance, y, x, y, 0, 0);
    const { position: vertex, section: uv } = road.mesh.geometry.attributes;
    const found = new Set();
    for (let i = 0; i < vertex.count; i++) {
      if (uv.getZ(i) !== -2 || Math.abs(uv.getY(i) - q.along) >= .002) continue;
      const side = uv.getX(i);
      const key = Math.sign(side) * (Math.abs(side) > 1 ? 2 : 1);
      const point = { x: x + position.x + vertex.getX(i), y: y - position.z - vertex.getZ(i) };
      if (Math.hypot(point.x - x, point.y - y) > s.half + 2) continue;
      seam = Math.max(seam, gap(lines.get(key).get(q.along), point));
      found.add(key);
    }
    assert.equal(found.size, 5);
  }
  assert(seam < .001);
  console.log(s.edge.attr.slice(0, 2), { samples, banks, original, peak, lateral, height, seam });
  road.mesh.geometry.dispose();
  road.mesh.material.dispose();
}
await paved(21086, 71); // 1 号路，两端各约 26 米的稀疏长段。
await paved(6362, 16); // 8770 号路，44.7° 短弯。

// 41 号路两幅分流口，主路和匝道的口沿仍然交叠。检查实际发布的路口与接线顶点。
for (const [main, ramp, dir] of [[21692, 5439, -1], [21701, 6639, 1]]) {
  const arms = [main, ramp].map(id => junctionEnd(roads, roads.edges[id], dir));
  const center = a => ({ x: a.s.x + a.s.dx * a.t, y: a.s.y + a.s.dy * a.t });
  const { x, y } = center(arms[0]);
  await focus(x, y);
  const road = pavement(new Scene(), ground, { add(g) { for (const _ of g); } }, { u: { detailLevel: { value: 2 } } });
  road.update(x, y, x, y, 0, 0);
  const { geometry, position } = road.mesh, { position: p, section } = geometry.attributes;
  const z = ground.roadHeight(arms[0].s, arms[0].t) + .04;
  for (const a of arms) for (const [dx, dy] of [a.left, a.right]) {
    const q = center(a);
    let junction = false, lane = false;
    for (let i = 0; i < p.count; i++) {
      const px = x + position.x + p.getX(i), py = y - position.z - p.getZ(i);
      if (Math.hypot(px - q.x + a.mx - dx, py - q.y + a.my - dy) > .001) continue;
      if (section.getZ(i) > 4.5) continue;
      assert(Math.abs(p.getY(i) - z) < .001, '分流口沿高差 ' + main);
      if (section.getZ(i) < -1.5) {
        lane = true;
        const u = section.getX(i);
        if (Math.sign(u) === a.fork.sign) assert(Math.abs(u) <= .88, '分流口内侧出现砾肩 ' + main);
      } else junction = true;
    }
    assert(junction && lane, '分流口接线缺失 ' + main);
  }
  geometry.dispose();
  road.mesh.material.dispose();
}

// 阿库雷里临水护栏，不能把弯道的一排短梁简化成一面笔直的碰撞墙。
const rail = roads.edges[14754].segs[9];
await focus(rail.x, rail.y);
const walls = buildSolids(ground, objects, rail.x, rail.y).walls;
const span = objects.railSpan(ground, rail, .5, -1);
assert(span.parts.length > 1);
for (const b of span.parts) {
  assert(walls.some(w => w.material === 'rail' && w.x0 === b.ax - OX && w.z0 === OY - b.ay &&
    w.x1 === b.bx - OX && w.z1 === OY - b.by));
}
console.log('护栏短梁与碰撞墙逐段相同', span.parts.length);

let joined = 0, reversed = 0, mouths = 0;
for (const links of roads.links) for (const [edge, dir] of links) {
  const s = dir > 0 ? edge.segs[0] : edge.segs.at(-1);
  const arcs = roadArcs(roads, s), a = dir > 0 ? arcs?.start : arcs?.end;
  if (links.length > 2) {
    assert(!a, '不得平滑掉多岔口');
    mouths++;
  }
  if (!a) continue;
  const b = arcFrame(s, dir > 0 ? 0 : 1, arcs, {});
  const c = arcFrame(a.other, a.way > 0 ? 0 : 1, roadArcs(roads, a.other), {});
  assert(gap(b, c) < .001);
  assert(Math.hypot(b.nx + dir * a.way * c.nx, b.ny + dir * a.way * c.ny) < .0001);
  if (dir === a.way) reversed++;
  joined++;
}
console.log('跨边端点', { joined, reversed, mouths });
assert(reversed > 0 && mouths > 0);
if (process.argv.includes('--all')) {
  let count = 0, before = 0, after = 0, clipped = 0, short = 0, sharp = 0, banks = 0;
  for (const e of roads.edges) {
    if (e.attr[4] || e.attr[5]) continue;
    for (const s of e.segs) {
      const q = e.segs[s.i + 1];
      if (!q) continue;
      const a = roadArcs(roads, s), b = roadArcs(roads, q);
      if (!e.street && !e.village && !e.access && (a?.start?.inside || a?.end?.inside || b?.end?.inside)) {
        for (const sign of [-1, 1]) {
          const l = { shoulder: .6, fillWidth: 10.85, ditchWidth: 3, ditchDepth: .5 }, r = { ...l };
          trimArcBank(roads, s, 1, sign, l);
          trimArcBank(roads, q, 0, sign, r);
          assert(l.fillWidth > 0 && Math.abs(l.fillWidth - r.fillWidth) < .001);
          banks++;
        }
      }
      if (e.attr[0] !== '1' && (!e.attr[0] || e.street || e.attr[2])) continue;
      if (Math.max(s.len, q.len) <= 20) continue;
      const turn = degrees(s.dx, s.dy, q.dx, q.dy);
      if (turn < .01) continue;
      count++;
      const left = [.5, 1], right = [0, .5];
      addArcRows(left, s, a);
      addArcRows(right, q, b);
      assert(gap(arcFrame(s, 1, a, {}), arcFrame(q, 0, b, {})) < .001);
      const points = left.map(t => arcFrame(s, t, a, {})).concat(right.slice(1).map(t => arcFrame(q, t, b, {})));
      if (turn > 5) before++;
      if (largestTurn(points) > 5) {
        after++;
        if (q.along <= junctionEnd(roads, e, 1)?.cut || e.length - q.along <= junctionEnd(roads, e, -1)?.cut) clipped++;
        else if (Math.min(s.len, q.len) < 4) short++;
        else if (turn > 80) sharp++;
      }
    }
  }
  console.log('最宽沟坡接缝', banks);
  console.log('1 号路与城外编号柏油路的稀疏采样弯道，近景折角超过 5°', { count, before, after, clipped, short, sharp });
  assert(before > 1000 && after < before * .02);
  assert.equal(after, clipped + short + sharp);
}
