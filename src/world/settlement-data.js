import extra from '../generated/settlements.js';
import places from '../generated/places.js';
import { towns } from './itineraries.js';
import { project } from './projection.js';
import { heroFootprint } from './landmarks.js';

const cells = new Map(),
  farms = new Map(),
  mapped = new Map();
const key = (x, y) => Math.floor(x / 256) + Math.floor(y / 256) * 8192;
for (const p of extra.farms) {
  const k = key(...p);
  if (!farms.has(k)) farms.set(k, []);
  farms.get(k).push(p);
}
function add(x, y, w, d, angle, use) {
  const k = key(x, y);
  if (!cells.has(k)) cells.set(k, []);
  cells.get(k).push([x, y, w, d, angle, w * d, x + y, use, 0, 0]);
}
function* rings(x, y, r) {
  const a = Math.floor(x / 256),
    b = Math.floor(y / 256),
    n = Math.ceil(r / 256);
  for (let j = 0; j <= n; j++)
    for (let by = -j; by <= j; by++)
      for (let bx = -j; bx <= j; bx++) if (Math.max(Math.abs(bx), Math.abs(by)) === j) yield [a + bx, b + by];
}
function footprints(i, j) {
  const k = i + j * 8192;
  if (mapped.has(k)) return mapped.get(k);
  const structure = places.structure?.[k];
  if (!places.cells[k] && !extra.cells[k] && !structure) return [];
  const buildings = [];
  const rows = [places.cells[k] || []];
  if (extra.cells[k]) rows.push(Uint8Array.from(atob(extra.cells[k]), (c) => c.charCodeAt(0)));
  const data = structure ? Uint8Array.from(atob(structure), (c) => c.charCodeAt(0)) : null;
  let cursor = 0;
  function integer() {
    let n = 0,
      shift = 0,
      b;
    do {
      b = data[cursor++];
      n |= (b & 127) << shift;
      shift += 7;
    } while (b & 128);
    return n;
  }
  if (data) {
    const length = integer() * 5;
    if (length) rows.push(data.subarray(cursor, cursor + length));
    cursor += length;
  }
  for (const row of rows)
    for (let n = 0; n < row.length; n += 5) {
      const flags = data ? integer() : 0,
        use = flags & 15,
        levels = (flags >> 4) & 63,
        roof = (flags >> 10) & 7;
      let wings;
      if (flags & 8192) {
        const count = data[cursor++];
        wings = [];
        for (let i = 0; i < count; i++) {
          const dx = (data[cursor++] << 24) >> 24,
            dy = (data[cursor++] << 24) >> 24;
          wings.push([dx, dy, data[cursor++], data[cursor++]]);
        }
      }
      const x = i * 256 + row[n],
        y = j * 256 + row[n + 1];
      if (heroFootprint(x, y)) continue;
      const w = row[n + 2],
        d = row[n + 3],
        angle = (row[n + 4] * Math.PI) / 128;
      wings ??= extra.wings?.[k]?.find(
        ([px, py]) => Math.abs(px - row[n]) + Math.abs(py - row[n + 1]) < 4,
      )?.[2];
      if (wings) {
        const main = wings.reduce((best, wing) => (wing[2] * wing[3] > best[2] * best[3] ? wing : best));
        for (const wing of wings) {
          const [dx, dy, a, b] = wing;
          buildings.push([
            x + dx * 0.92,
            y + dy * 0.92,
            a,
            b,
            angle,
            w * d,
            x + y,
            use,
            levels,
            roof,
            x,
            y,
            w,
            d,
            wing === main,
          ]);
        }
      } else buildings.push([x, y, w, d, angle, w * d, x + y, use, levels, roof]);
    }
  if (mapped.size >= 512) mapped.delete(mapped.keys().next().value);
  mapped.set(k, buildings);
  return buildings;
}
export function* houses(x, y, r) {
  for (const [i, j] of rings(x, y, r))
    for (const rows of [footprints(i, j), cells.get(i + j * 8192) || []])
      for (const row of rows) {
        if (Math.abs(x - row[0]) <= r && Math.abs(y - row[1]) <= r) yield row;
      }
}
export function nearbyBuildingCount(x, y) {
  let n = 0;
  for (const row of houses(x, y, 260)) if (row[7] < 14 && ++n > 11) break;
  return n;
}
export function* nearbyFarms(x, y, r) {
  for (const [i, j] of rings(x, y, r))
    for (const p of farms.get(i + j * 8192) || []) if (Math.hypot(p[0] - x, p[1] - y) < r) yield p;
}
export function* prepareSettlements(ground) {
  function place(x, y, w, d, angle, use = 1) {
    const hit = ground.roads.nearest(x, y, Math.max(w, d) * 0.7 + 8);
    if (hit && hit.d < hit.s.half + Math.max(w, d) * 0.52) return;
    if (ground.geo.type(x, y) < 2 || heroFootprint(x, y)) return;
    add(x, y, w, d, angle, use);
  }
  // 农舍旁的草捆和草顶屋。占地进同一张格网，看到的和撞到的一致。
  function yard(x, y) {
    const n = Math.floor(x * 3 + y * 7), turn = (n % 63) / 10;
    function free(px, py, r) {
      for (const row of houses(px, py, r + 24))
        if (Math.hypot(px - row[0], py - row[1]) < r + Math.max(row[2], row[3]) * .6) return false;
      return true;
    }
    function put(w, d, use, from) {
      for (let k = 0; k < 6; k++) {
        const a = turn + from + k * 1.05, r = 30 + (k * 7 + n) % 19;
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (!free(px, py, Math.max(w, d) * .6 + 3)) continue;
        const before = cells.get(key(px, py))?.length || 0;
        place(px, py, w, d, a, use);
        if ((cells.get(key(px, py))?.length || 0) > before) return;
      }
    }
    if (n % 5 < 3) put(9 + n % 6, 2.8 + 1.35 * (n % 3), 14, 0);
    if (n % 13 === 4) put(8.5, 5.4, 15, 2.6);
  }
  for (const [, lat, lon] of towns) {
    yield;
    const [x, y] = project(lat, lon);
    if (!houses(x, y, 230).next().done) continue;
    let count = 0;
    for (const s of ground.roads.segments(x, y, 510)) {
      if (s.len < 32 || s.edge.attr[4] || s.edge.attr[5]) continue;
      const a = Math.atan2(s.dy, s.dx),
        side = s.i % 2 ? 1 : -1;
      place(s.x + s.dx * 0.5 - Math.sin(a) * side * 19, s.y + s.dy * 0.5 + Math.cos(a) * side * 19, 11, 7, a);
      if (++count === 30) break;
    }
  }
  for (const [x, y] of extra.farms) {
    yield;
    if (!houses(x, y, 46).next().done) { yard(x, y); continue; }
    const s = ground.roads.nearest(x, y, 65)?.s;
    const a = s ? Math.atan2(s.dy, s.dx) : x % 5;
    place(x, y, 11, 7, a);
    place(x + 26 * Math.cos(a), y + 26 * Math.sin(a), 18, 9, a, 6);
    yard(x, y);
  }
}
