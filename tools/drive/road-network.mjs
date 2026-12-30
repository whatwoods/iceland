// node tools/drive/road-network.mjs。路网几何按近景采样，不计入已经裁入路口的折点。
import assert from 'node:assert/strict';
import { world } from './island.mjs';
import { foot } from '../../src/world/roads.js';
import { roundabouts } from '../../src/world/directions.js';
import { arcFrame, arcHit, addArcRows, innerLimit, roadArcs } from '../../src/world/road-arc.js';
import { roadJoinNormal, junctionEnd, junctionStation } from '../../src/world/road-junction.js';
import { profiledRoad } from '../../src/world/road-section.js';
import { laneCount, roadLayout, runStation } from '../../src/world/road-markings.js';
import { wheelGap } from '../../src/world/road-state.js';

const { roads, ground } = await world();
// 细分缓存只应缩短扫描，接缝的等距路段仍按原桶顺序选取。
for (const [key, bucket] of roads.grid) {
  const x0 = key % 8192 * 256, y0 = Math.floor(key / 8192) * 256;
  const n = bucket.length > 24 ? 64 : 2;
  for (let i = 0; i < n; i++) {
    const x = x0 + (i % 8) * 32 + (i % 2) * 16, y = y0 + Math.floor(i / 8) * 32;
    for (const margin of [0, 15.999]) {
      const full = roads.nearest(x + margin, y + margin, 14, {}, bucket);
      const hit = roads.nearest(x + margin, y + margin, 14);
      assert.ok(hit?.s === full?.s && hit?.t === full?.t && hit?.d === full?.d, `最近路段 ${x},${y}`);
    }
  }
}

let runs = 0, reversed = 0, through = 0;
function endpoint([edge, dir]) {
  const s = dir > 0 ? edge.segs[0] : edge.segs.at(-1), arcs = roadArcs(roads, s);
  const n = Math.ceil(s.len / 16) * (profiledRoad(s) ? 2 : 1);
  const rows = Array.from({ length: n + 1 }, (_, i) => i / n);
  addArcRows(rows, s, arcs);
  const normal = roadJoinNormal(roads, s, dir < 0, [-s.dy / s.len, s.dx / s.len]);
  const p = arcFrame(s, dir > 0 ? 0 : 1, arcs, {}, normal);
  const q = arcFrame(s, dir > 0 ? rows[1] : rows.at(-2), arcs, {});
  return { p, x: q.x - p.x, y: q.y - p.y };
}
for (const links of roads.links) {
  if (links.length !== 2) continue;
  const [[a, da], [b, db]] = links;
  if (junctionEnd(roads, a, da)?.through) {
    const [l, r] = links.map(endpoint);
    const angle = Math.atan2(l.x * r.y - l.y * r.x, -l.x * r.x - l.y * r.y);
    assert(Math.abs(angle) < 5 * Math.PI / 180, '跨边折角 ' + a.id);
    assert(Math.hypot(l.p.x - r.p.x, l.p.y - r.p.y) + a.half *
      Math.hypot(l.p.nx * da + r.p.nx * db, l.p.ny * da + r.p.ny * db) < .001, '跨边拼缝 ' + a.id);
    through++;
  }
  if (a === b || a.attr[2] !== b.attr[2] || a.attr[5] || b.attr[5] ||
      roundabouts.has(a.id) || roundabouts.has(b.id)) continue;
  const u = runStation(a, da > 0 ? 0 : a.length), v = runStation(b, db > 0 ? 0 : b.length);
  assert(Math.abs(u - v) < .001 && a.runDir * da === -b.runDir * db, '分边处虚线不连续 ' + a.id);
  runs++;
  if (da === db) reversed++;
}
assert(through && reversed && runs > reversed);

let contacts = 0, error = 0;
function checkContact(s, arcs) {
  const a = arcs?.start;
  if (!a?.tight) return;
  for (const f of [0, .01, .06, .1, .24, .5, .7, .85, .95]) {
    const t = f * a.span / s.len, p = arcFrame(s, t, arcs, {});
    for (const side of [-1, 1]) for (const ratio of [.3, .92]) {
      const d = side * ratio * Math.min(s.half, innerLimit(arcs, s, t, side));
      const x = p.x + p.nx * d, y = p.y + p.ny * d;
      const u = foot(s, x, y), v = foot(a.other, x, y);
      const hit = arcHit(roads, u.d < v.d ? u : v, x, y);
      error = Math.max(error, Math.hypot(p.x - hit.x, p.y - hit.y), Math.abs(hit.d - Math.abs(d)));
      contacts++;
    }
  }
}

// 两端的放坡区重叠时，高差可能被挤到短街中间。沿实际路面检查两路口之间的纵坡。
let short = 0, maxSlope = 0;
function checkSlope(a, b) {
  if (!a?.grade || !b?.grade || a.edge.attr[4] || a.edge.attr[5]) return;
  const span = a.edge.length - a.cut - b.cut;
  if (span >= 64) return;
  const n = Math.ceil(span / .38);
  let prev;
  for (let i = 0; i <= n; i++) {
    const { s, t } = junctionStation(a, a.cut + span * i / n);
    const h = ground.roadHeight(s, t);
    if (i) {
      const slope = Math.abs(h - prev) * n / span;
      assert(slope < .33, '短街纵坡过陡 ' + a.edge.id + ' 坡度 ' + slope);
      maxSlope = Math.max(maxSlope, slope);
    }
    prev = h;
  }
  short++;
}

let joins = 0, rounded = 0, peak = 0, seam = 0, backwards = 0, km = 0;
const counts = {};
for (const edge of roads.edges) {
  if (!edge.segs.length) continue;
  const { half, segs } = edge, lanes = laneCount(edge), packed = roadLayout(edge, segs[0]);
  assert(packed <= 65535 && lanes > 0 && (packed & 7) === lanes);
  assert(Math.abs((packed >> 8) * .05 - half) < .001);
  if (edge.attr[2] || roundabouts.has(edge.id)) assert.equal(packed & 56, 0, '砂石和环岛不画分隔线或边线');
  counts[lanes] = (counts[lanes] || 0) + 1;
  for (let i = 0; i < lanes; i++) for (const sign of [-1, 1]) {
    const rut = (2 * i + 1) / lanes - 1 + sign * .76 / half;
    assert(wheelGap(Math.abs(rut), half, lanes) < .0001, '轮印偏离车道 ' + edge.id);
  }
  km += edge.length / 1000;
  const a = junctionEnd(roads, edge, 1), b = junctionEnd(roads, edge, -1);
  checkSlope(a, b);
  const start = a?.cut || 0, end = b?.cut || 0;
  let last, before;
  for (const s of segs) {
    const lo = Math.max(0, (start - s.along) / s.len);
    const hi = end ? Math.min(1, (edge.length - end - s.along) / s.len) : 1;
    if (hi <= lo) continue;
    const arcs = roadArcs(roads, s), left = [-s.dy / s.len, s.dx / s.len];
    const n = Math.ceil(s.len / 16) * (profiledRoad(s) ? 2 : 1), rows = [lo];
    for (let i = Math.floor(lo * n) + 1; i <= Math.ceil(hi * n); i++) rows.push(Math.min(hi, i / n));
    addArcRows(rows, s, arcs);
    checkContact(s, arcs);
    let prev;
    for (const t of rows) {
      const normal = t === 0 || t === 1 ? roadJoinNormal(roads, s, t === 1, left) : left;
      const p = arcFrame(s, t, arcs, { t }, normal);
      if (prev) {
        for (const side of [-1, 1]) {
          const d = side * Math.min(half, innerLimit(arcs, s, t, side));
          const w = side * Math.min(half, innerLimit(arcs, s, prev.t, side));
          const x = p.x - prev.x + p.nx * d - prev.nx * w, y = p.y - prev.y + p.ny * d - prev.ny * w;
          backwards = Math.max(backwards, y * p.nx - x * p.ny, y * prev.nx - x * prev.ny);
        }
      } else if (last) {
        const next = arcFrame(s, rows[1], arcs, {});
        const x = last.x - before.x, y = last.y - before.y, u = next.x - p.x, v = next.y - p.y;
        peak = Math.max(peak, Math.abs(Math.atan2(x * v - y * u, x * u + y * v)) * 180 / Math.PI);
        seam = Math.max(seam, Math.hypot(last.x - p.x, last.y - p.y) + half * Math.hypot(last.nx - p.nx, last.ny - p.ny));
        joins++;
        if (arcs?.start) rounded++;
      }
      if (t === hi) { last = p; before = prev; }
      prev = p;
    }
  }
}
console.log('各车道数的路网边数', counts, { runs, reversed, through, km, short, maxSlope });
console.log('边内接缝、弯内翻折和急弯轮下投影', { joins, rounded, peak, seam, backwards, contacts, error });
assert(short > 0 && joins > 0 && contacts > 0 && peak < 5 && seam < .001 && backwards < .001 && error < .001);
