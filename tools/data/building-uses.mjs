import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { scan, simplify } from './osm.mjs';
import { buildingBox } from './places.mjs';
import { buildingWings } from './building-wings.mjs';
import { project, unproject } from '../../src/world/projection.js';

// 单独补 Kópavogur 时只重建涉及的格，避免把新版 PBF 的全岛变化混入旧路网。
const districtOnly = process.argv.includes('--kopavogur');
const dir = path.resolve(process.argv.slice(2).find((arg) => arg !== '--kopavogur') || 'src/generated');
const placesFile = path.join(dir, 'places.js');
const { default: places } = await import(pathToFileURL(placesFile));
if (districtOnly && !places.structure) throw Error('局部更新需要现有的全岛建筑数据');
const { default: extra } = await import(pathToFileURL(path.join(dir, 'settlements.js')));
const types = new Map();
for (const [i, names] of [
  [1, 'residential house detached bungalow farm summer_cottage summer_house cabin hut'],
  [2, 'apartments dormitory'],
  [3, 'commercial retail office supermarket kiosk'],
  [
    4,
    'school kindergarten university college hospital public government civic fire_station museum theatre sports_hall sports_centre nursing_home transportation library rescue_center',
  ],
  [5, 'industrial warehouse hangar data_center storage service'],
  [6, 'farm_auxiliary barn stable cowshed pigsty sty riding_hall'],
  [7, 'garage garages carport shed container'],
  [8, 'church chapel cathedral mosque synagogue temple'],
  [9, 'greenhouse'],
  [10, 'storage_tank silo'],
  [11, 'terrace terraced_house row_house semidetached_house'],
  [12, 'hotel guest_house hostel'],
])
  for (const name of names.split(' ')) types.set(name, i);
const roofIds = { flat: 1, gabled: 2, hipped: 3, 'half-hipped': 3, pyramidal: 3, skillion: 4 };
const publicAmenity = new Set(
  'school kindergarten university college hospital clinic library theatre arts_centre community_centre courthouse fire_station police townhall social_facility nursing_home'.split(
    ' ',
  ),
);
const businessAmenity = new Set('bank restaurant cafe bar pub fast_food pharmacy marketplace'.split(' '));
function occupancy(t) {
  if (t.amenity === 'place_of_worship') return 8;
  if (publicAmenity.has(t.amenity) || t.tourism === 'museum' || t.leisure === 'sports_centre') return 4;
  if (t.industrial || t.craft || t.power === 'plant') return 5;
  if (['hotel', 'guest_house', 'hostel'].includes(t.tourism)) return 12;
  if ((t.shop && t.shop !== 'no' && t.shop !== 'vacant') || t.office || businessAmenity.has(t.amenity))
    return 3;
  return 0;
}
function zoneUse(t) {
  if (publicAmenity.has(t.amenity)) return 4;
  return { industrial: 5, retail: 3, commercial: 3, farmyard: 6, garages: 7 }[t.landuse] || 0;
}
function inside(x, y, ring) {
  let hit = false;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1],
      [bx, by] = ring[i];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}
const ways = new Map(),
  relations = [],
  positions = new Map(),
  points = new Map(),
  grounds = new Map();
const gridKey = (x, y) => Math.floor(x / 256) + 8192 * Math.floor(y / 256);
function index(table, key, entry) {
  if (!table.has(key)) table.set(key, []);
  table.get(key).push(entry);
}
await scan((o) => {
  const t = o.tags || {};
  if (o.type === 'node') {
    const use = occupancy(t);
    if (use) {
      const [x, y] = project(o.lat, o.lon);
      index(points, gridKey(x, y), [x, y, use]);
    }
  } else if ((t.building && t.building !== 'no') || zoneUse(t)) {
    if (o.type === 'way') ways.set(o.id, { refs: o.refs, t });
    else if (o.type === 'relation' && t.type === 'multipolygon')
      relations.push({ members: o.members.filter((m) => m.type === 'way'), t });
  }
});
const missing = new Set(relations.flatMap((r) => r.members.map((m) => m.id)).filter((id) => !ways.has(id)));
if (missing.size)
  await scan((o) => {
    if (o.type === 'way' && missing.has(o.id)) ways.set(o.id, { refs: o.refs, t: {} });
  });
for (const w of ways.values()) for (const id of w.refs) positions.set(id, null);
await scan((o) => {
  if (o.type === 'node' && positions.has(o.id)) positions.set(o.id, project(o.lat, o.lon));
});
function polygon(refs) {
  if (refs.length < 4 || refs[0] !== refs.at(-1)) return null;
  const ring = refs.map((id) => positions.get(id));
  return ring.every(Boolean) ? ring : null;
}
function rings(members) {
  const parts = members
      .map((m) => ways.get(m.id)?.refs)
      .filter(Boolean)
      .map((refs) => refs.slice()),
    out = [];
  while (parts.length) {
    const refs = parts.pop();
    while (refs.at(-1) !== refs[0]) {
      const tip = refs.at(-1),
        i = parts.findIndex((seg) => seg[0] === tip || seg.at(-1) === tip);
      if (i < 0) break;
      const [next] = parts.splice(i, 1);
      if (next[0] !== tip) next.reverse();
      for (let j = 1; j < next.length; j++) refs.push(next[j]);
    }
    const ring = polygon(refs);
    if (ring) out.push(ring);
  }
  return out;
}
const overlays = [],
  subsumed = new Set();
for (const rel of relations) {
  const outer = rings(rel.members.filter((m) => m.role !== 'inner')),
    inner = rings(rel.members.filter((m) => m.role === 'inner'));
  for (const ring of outer) {
    const member =
      rel.t.building &&
      rel.members.find((m) => {
        const refs = ways.get(m.id)?.refs;
        return m.role !== 'inner' && refs && refs[0] === refs.at(-1) && positions.get(refs[0]) === ring[0];
      });
    if (member) subsumed.add(member.id);
    overlays.push({
      ring,
      holes: inner.filter((h) => inside(...h[0], ring)),
      t: { ...(member && ways.get(member.id).t), ...rel.t },
    });
  }
}
function extents(ring) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of ring) {
    minX = Math.min(x, minX);
    minY = Math.min(y, minY);
    maxX = Math.max(x, maxX);
    maxY = Math.max(y, maxY);
  }
  return [minX, minY, maxX, maxY];
}
function registerGround(t, ring, holes = []) {
  const use = zoneUse(t);
  if (!use || t.building || !ring) return;
  const [x0, y0, x1, y1] = extents(ring),
    zone = { ring, holes, use, size: (x1 - x0) * (y1 - y0) };
  for (let j = Math.floor(y0 / 256); j <= Math.floor(y1 / 256); j++)
    for (let i = Math.floor(x0 / 256); i <= Math.floor(x1 / 256); i++) index(grounds, i + 8192 * j, zone);
}
for (const { refs, t } of ways.values()) if (zoneUse(t)) registerGround(t, polygon(refs));
for (const { ring, t, holes } of overlays) registerGround(t, ring, holes);
for (const zones of grounds.values()) zones.sort((a, b) => a.size - b.size);
const settlements = new Map();
function cell(key) {
  if (!settlements.has(key)) {
    const rows = [...(places.cells[key] || []), ...Buffer.from(extra.cells[key] || '', 'base64')];
    settlements.set(key, { rows, original: rows.length / 5, meta: [], wings: [] });
  }
  return settlements.get(key);
}
const farmSites = new Map();
for (const p of extra.farms) index(farmSites, gridKey(...p), p);
function nearFarm(x, y) {
  const k = gridKey(x, y);
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++)
      if (farmSites.get(k + i + j * 8192)?.some(([a, b]) => (a - x) ** 2 + (b - y) ** 2 < 120 ** 2))
        return true;
  return false;
}
function match(box) {
  if (!box) return -1;
  const [key, x, y, w, d] = box,
    rows = cell(key).rows;
  for (let i = 0; i < rows.length; i += 5)
    if (rows[i] === x && rows[i + 1] === y && Math.abs(rows[i + 2] - w) + Math.abs(rows[i + 3] - d) <= 2)
      return i / 5;
  return -1;
}
// 40 号路旁 Hlíðarvegur 西端的人行道（OSM 223939129）超出首都采集范围，车库与主屋需一并保留。
const [westX, westY] = project(64.1075112, -21.9047992);
const examples = {},
  count = Array(13).fill(0);
function record(ring, t, holes = []) {
  if (!ring || !t.building || t.building === 'no') return;
  const whole = buildingBox(ring.map((p) => p.map(Math.round)));
  if (!whole) return;
  let box = whole,
    idx = match(box);
  if (idx < 0) {
    const short = buildingBox(simplify(ring, 0.8).map((p) => p.map(Math.round)));
    const alt = match(short);
    if (alt >= 0) {
      idx = alt;
      box = short;
    }
  }
  const [k, dx, dy, w, d, a] = box,
    x = (k % 8192) * 256 + dx,
    y = Math.floor(k / 8192) * 256 + dy;
  let use = types.get(t['building:use']) || types.get(t.building) || occupancy(t);
  if (!use && t.building === 'yes') {
    const pointUses = new Set(),
      [x0, y0, x1, y1] = extents(ring);
    for (let j = Math.floor(y0 / 256); j <= Math.floor(y1 / 256); j++)
      for (let i = Math.floor(x0 / 256); i <= Math.floor(x1 / 256); i++)
        for (const [a, b, kind] of points.get(i + j * 8192) || [])
          if (inside(a, b, ring) && !holes.some((h) => inside(a, b, h))) pointUses.add(kind);
    if (pointUses.size === 1) use = pointUses.values().next().value;
    if (!use) {
      const zone = grounds.get(k)?.find((g) => inside(x, y, g.ring) && !g.holes.some((h) => inside(x, y, h)));
      // 综合商业街的小住宅常与商店共用零售地块，地块本身不能证明这栋房子有橱窗。
      if (
        zone &&
        (zone.use !== 3 || w * d >= 210 || zone.size < w * d * 2.3) &&
        (zone.use !== 6 || w * d >= 140)
      )
        use = zone.use;
    }
  }
  const floors = Number(t['building:levels']),
    levels = floors > 0 && floors <= 63 ? Math.max(1, Math.floor(floors)) : 0;
  const b = cell(k);
  // 城镇之外补实际的生产、商业和公共建筑，农场点附近保留实际房屋轮廓。
  if (idx < 0) {
    if (['no', 'construction', 'roof', 'ruins', 'bridge'].includes(t.building)) return;
    const localHome = t['addr:city'] === 'Kópavogur' && [1, 2, 11].includes(use) &&
      Math.hypot(x - westX, y - westY) < 128;
    if (
      !(
        (use >= 3 && use <= 10) ||
        use === 12 ||
        localHome ||
        ['farm', 'farm_auxiliary'].includes(t.building) ||
        nearFarm(x, y)
      )
    )
      return;
    if (localHome) b.localHomes = true;
    idx = b.rows.length / 5;
    b.rows.push(...box.slice(1));
  }
  const prior = b.meta[idx] || 0;
  b.meta[idx] =
    (use || prior & 15) |
    ((levels || (prior >> 4) & 63) << 4) |
    ((roofIds[t['roof:shape']] || (prior >> 10) & 7) << 10);
  if (
    [2, 3, 4, 5, 6, 8, 11, 12].includes(use) &&
    !extra.wings?.[k]?.some(([u, v]) => Math.abs(u - dx) + Math.abs(v - dy) < 4)
  ) {
    const parts = buildingWings(ring, (a * Math.PI) / 128, holes, w * d > 1500 ? 16 : 7);
    if (parts) b.wings[idx] = parts;
  }
  if (use) {
    count[use]++;
    if (!examples[use] && Math.hypot(x - 357000, y - 407000) < 2100 && w * d > 100)
      examples[use] = [...unproject(x, y), w, d, t.building];
  }
}
for (const [id, { refs, t }] of ways) if (t.building && !subsumed.has(id)) record(polygon(refs), t);
for (const { ring, t, holes } of overlays) record(ring, t, holes);
const structure = districtOnly ? places.structure : {};
let added = 0,
  shapes = 0;
function varint(bytes, n) {
  while (n >= 128) {
    bytes.push((n & 127) | 128);
    n >>>= 7;
  }
  bytes.push(n);
}
for (const [k, b] of settlements) {
  if (districtOnly && !b.localHomes) continue;
  const addedRows = b.rows.length / 5 - b.original;
  added += addedRows;
  if (!addedRows && !b.meta.some(Boolean) && !b.wings.some(Boolean)) continue;
  const bytes = [];
  varint(bytes, addedRows);
  bytes.push(...b.rows.slice(b.original * 5));
  for (let i = 0; i < b.rows.length / 5; i++) {
    const parts = b.wings[i];
    varint(bytes, (b.meta[i] || 0) | (parts ? 8192 : 0));
    if (parts) {
      shapes++;
      bytes.push(parts.length, ...parts.flat());
    }
  }
  structure[k] = Buffer.from(bytes).toString('base64');
}
places.structure = structure;
await writeFile(placesFile, 'export default ' + JSON.stringify(places) + ';\n');
console.log(JSON.stringify({ added, shapes, cells: Object.keys(structure).length, count, examples }));
