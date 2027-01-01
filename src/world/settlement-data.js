import extra from '../generated/settlements.js';
import additions from './hero-street.js';
import places from '../generated/places.js';
import { towns } from './itineraries.js';
import { project } from './projection.js';
import { heroFootprint } from './landmarks.js';
import { onHarpaQuay } from './harpa-quay.js';
import { townDry } from './harbours.js';
import { walkHouses, onWalk } from './streets.js';

const cells = new Map(),
  farms = new Map(),
  mapped = new Map();
const key = (x, y) => Math.floor(x / 256) + Math.floor(y / 256) * 8192;
for (const p of extra.farms) {
  const k = key(...p);
  if (!farms.has(k)) farms.set(k, []);
  farms.get(k).push(p);
}
function add(x, y, w, d, angle, use, paint) {
  // 蓝湖的房子是低矮的黑色木石建筑，由 lagoon.js 摆；地图轮廓挤成楼会不像。
  if ((x - 330619) ** 2 + (y - 379716) ** 2 < 550 ** 2) return;
  const row = [x, y, w, d, angle, w * d, x + y, use, 0, 0];
  if (paint) row[15] = paint;
  if (network && !offRoad(row, streetSegments(x, y, Math.max(w, d) + 8))) return;
  if (wet(row[0], row[1], row[2], row[3], row[4], true)) return;
  record(row);
}
function record(row) {
  const k = key(row[0], row[1]);
  if (!cells.has(k)) cells.set(k, []);
  cells.get(k).push(row);
}
function* rings(x, y, r) {
  const a = Math.floor(x / 256),
    b = Math.floor(y / 256),
    n = Math.ceil(r / 256);
  for (let j = 0; j <= n; j++)
    for (let by = -j; by <= j; by++)
      for (let bx = -j; bx <= j; bx++) if (Math.max(Math.abs(bx), Math.abs(by)) === j) yield [a + bx, b + by];
}
// 画面里的水：河湖是 100 米地类格，海面按 200 米的岸距场，和房屋轮廓对不齐。
// 只用开机就读齐的粗资料，同一栋房任何时候算出来的位置相同。
let terrain = null;
function waterAt(x, y) {
  const g = terrain, u = (x - g.x) / 100, v = (y - g.y) / 100, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  // 河口常是一半海水格、一半湖水格。车轮判水用两者之和，拆开判会遗漏岸边的房子。
  const cell = (i, j) => {
    const pair = g.classes[j * g.w + (i >> 1)];
    return i % 2 ? pair & 15 : pair >> 4;
  };
  const A = cell(i, j), B = cell(i + 1, j), C = cell(i, j + 1), D = cell(i + 1, j + 1);
  const cover = ((A < 2) * (1 - a) + (B < 2) * a) * (1 - b) + ((C < 2) * (1 - a) + (D < 2) * a) * b;
  if (cover > .47 && !onHarpaQuay(x, y) && !townDry(x, y))
    return A === 0 || B === 0 || C === 0 || D === 0 ? 1 : 2;
  const p = Math.floor(u / 2), q = Math.floor(v / 2), s = u / 2 - p, t = v / 2 - q, at = q * g.w + p;
  const c = (g.coast[at] * (1 - s) + g.coast[at + 1] * s) * (1 - t) + (g.coast[at + g.w] * (1 - s) + g.coast[at + g.w + 1] * s) * t;
  // 0 是还没读进来的格子。
  return c > 0 && (c - 127) * 3 < 1 && g.coarseHeight(x, y) < 5 && !onHarpaQuay(x, y) && !townDry(x, y) ? 1 : 0;
}
function wet(x, y, w, d, angle, any = false) {
  if (!terrain) return 0;
  const c = Math.cos(angle), n = Math.sin(angle);
  let worst = 0;
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      const u = i * w * 0.23, v = j * d * 0.23;
      worst = Math.max(worst, waterAt(x + u * c + v * n, y + u * n - v * c));
      if (worst === 2 || (any && worst)) return worst;
    }
  return worst;
}
/** 泡在水里的房子就近挪上岸：[dx, dy]。挪不上去的，港区浅水里留着（画面给它垫码头），其余返回 null。 */
function ashore(x, y, w, d, angle, others, segs, self) {
  const kind = wet(x, y, w, d, angle);
  if (!kind) return [0, 0];
  const size = Math.hypot(w, d) * 0.46;
  for (let r = 6; r <= 66; r += 6)
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (wet(px, py, w + 3, d + 3, angle, true)) continue;
      const row = [px, py, w, d, angle];
      if (!offRoad(row, segs) || row[2] !== w || row[3] !== d) continue;
      if (others.some((o) => o !== self && Math.hypot(o[0] - px, o[1] - py) < (size + Math.hypot(o[2], o[3]) * 0.46) * 0.8)) continue;
      return [px - x, py - y];
    }
  return kind === 1 && quayside(x, y) ? [0, 0] : null;
}
// 离岸不过一个多街区的海上房子多半本来就在码头填海地上。
function quayside(x, y) {
  if (waterAt(x, y) !== 1) return false;
  for (let k = 0; k < 8; k++)
    if (!waterAt(x + Math.cos(k * 0.785) * 90, y + Math.sin(k * 0.785) * 90)) return true;
  return false;
}
export const seaUnder = (x, y, w, d, angle) => wet(x, y, w, d, angle) === 1;

// 房屋资料是外接方盒，拐角楼的方盒会压住路。压到路面的一侧收进来，收不出一间房就不建。
let network = null;
// 一格房屋会轮流检查相同的道路，提前取出端点及退让宽度。退让按房屋两轴分算，
// 在世界坐标里最多伸出对角线长度。房屋只会向内缩小，首轮包围盒始终覆盖后续轮廓。
function streetSegments(x, y, radius) {
  const result = [];
  function add({ x, y, dx, dy }, gap) {
    const margin = gap * Math.SQRT2;
    result.push({ x, y, dx, dy, gap,
      left: x + Math.min(0, dx) - margin, right: x + Math.max(0, dx) + margin,
      bottom: y + Math.min(0, dy) - margin, top: y + Math.max(0, dy) + margin });
  }
  for (const s of network.segments(x, y, radius)) {
    // 城市短通道的门洞与房屋处于同一高度，楼体和碰撞一起退到净空以外。
    if (s.edge.attr[5] && (s.edge.cut || s.edge.length > 35)) continue;
    add(s, s.half + .6);
  }
  // 越野线留出左右各五米的通行范围，再加房屋碰撞的外扩量。
  for (const s of network.segments(x, y, radius, network.trails)) add(s, 5.7);
  return result;
}
function offRoad(row, segs) {
  const c = Math.cos(row[4]), n = Math.sin(row[4]);
  const w = .46 * (row[2] * Math.abs(c) + row[3] * Math.abs(n));
  const h = .46 * (row[2] * Math.abs(n) + row[3] * Math.abs(c));
  const left = row[0] - w, right = row[0] + w, bottom = row[1] - h, top = row[1] + h;
  for (const s of segs) {
    if (s.right < left || s.left > right || s.top < bottom || s.bottom > top) continue;
    const dx = s.x - row[0], dy = s.y - row[1];
    const from = [dx * c + dy * n, -dx * n + dy * c], along = [s.dx * c + s.dy * n, -s.dx * n + s.dy * c], gap = s.gap;
    let lo = 0, hi = 1;
    for (const k of [0, 1]) {
      const e = row[2 + k] * 0.46 + gap;
      if (Math.abs(along[k]) < 1e-6) {
        if (Math.abs(from[k]) >= e) hi = -1;
        continue;
      }
      const a = (-e - from[k]) / along[k], b = (e - from[k]) / along[k];
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
    }
    if (hi - lo < 1e-4) continue;
    // 四面里挑收得最少的一面。
    let axis = 0, side = 1, cut = Infinity;
    for (const k of [0, 1]) {
      const p = from[k] + along[k] * lo, q = from[k] + along[k] * hi, e = row[2 + k] * 0.46;
      const up = e - (Math.min(p, q) - gap), down = Math.max(p, q) + gap + e;
      if (up < cut) [axis, side, cut] = [k, 1, up];
      if (down < cut) [axis, side, cut] = [k, -1, down];
    }
    cut = cut / 0.92 + 0.02;
    if (row[2 + axis] - cut < 4) return false;
    row[2 + axis] -= cut;
    const shift = -side * cut * 0.46;
    row[0] += shift * (axis ? -n : c);
    row[1] += shift * (axis ? c : n);
  }
  return true;
}
function footprints(i, j) {
  const k = i + j * 8192;
  if (mapped.has(k)) return mapped.get(k);
  const structure = places.structure?.[k];
  if (!places.cells[k] && !extra.cells[k] && !structure) return [];
  let buildings = [];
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
  // 本格原始占地，挪房时不叠到别家。
  const taken = [];
  for (const row of rows)
    for (let n = 0; n < row.length; n += 5) taken.push([i * 256 + row[n], j * 256 + row[n + 1], row[n + 2], row[n + 3]]);
  const segs = network ? streetSegments((i + .5) * 256, (j + .5) * 256, 290) : [];
  let index = -1;
  for (const row of rows)
    for (let n = 0; n < row.length; n += 5) {
      index++;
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
      let x = i * 256 + row[n],
        y = j * 256 + row[n + 1];
      if (heroFootprint(x, y)) continue;
      const w = row[n + 2],
        d = row[n + 3],
        angle = (row[n + 4] * Math.PI) / 128;
      const self = taken[index];
      const shift = ashore(x, y, w, d, angle, taken, segs, self);
      if (!shift) continue;
      x += shift[0];
      y += shift[1];
      self[0] = x;
      self[1] = y;
      if (heroFootprint(x, y)) continue;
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
      } else if (Math.hypot(x - 358000, y - 407500) < 9500 || use > 1 || levels > 2)
        buildings.push([x, y, w, d, angle, w * d, x + y, use, levels, roof]);
      else scatter(buildings, x, y, w, d, angle, use, levels, roof);
    }
  // 长屋拆分、厢房偏移和临街退让都会改变实际角点。只有近岸的码头可以架在浅海上。
  if (network) buildings = buildings.filter((b) => {
    if (!offRoad(b, segs)) return false;
    const kind = wet(b[0], b[1], b[2], b[3], b[4]);
    if (!kind) return true;
    if (kind !== 1 || !quayside(b[0], b[1])) return false;
    b.quay = true;
    return true;
  });
  // 蓝湖的地图轮廓同样不建。
  buildings = buildings.filter((b) => (b[0] - 330619) ** 2 + (b[1] - 379716) ** 2 > 600 ** 2);
  if (mapped.size >= 512) mapped.delete(mapped.keys().next().value);
  mapped.set(k, buildings);
  return buildings;
}
// 镇上的长条轮廓多半是几户连着画的：拆成隔开的小屋，朝向和位置略微错开，各刷各的漆。
function scatter(out, x, y, w, d, angle, use, levels, roof) {
  const long = Math.max(w, d), short = Math.min(w, d), c = Math.cos(angle), s = Math.sin(angle);
  const n = long > 17 && long < 46 && short < 13 ? Math.ceil(long / 14) : 1;
  const piece = n > 1 ? long / n - 2.4 : long;
  for (let k = 0; k < n; k++) {
    const id = Math.floor(x + y) + k * 37, hash = Math.imul(id ^ (id >>> 7), 0x9e3779b1) >>> 0;
    const turn = long < 24 || n > 1 ? ((hash % 101) / 100 - 0.5) * 0.3 : 0;
    const along = ((k + 0.5) / n - 0.5) * long, out_ = (((hash >>> 8) % 101) / 100 - 0.5) * (n > 1 ? 4 : 2);
    const u = w >= d ? along : out_, v = w >= d ? out_ : along;
    const a = w >= d ? piece : w, b = w >= d ? d : piece;
    out.push([x + u * c + v * s, y + u * s - v * c, a, b, angle + turn, a * b, id, use, levels, roof]);
  }
}
// 流畅档可能在补齐地类前先查询传送目的地，补齐后需重新计算普通楼房的岸线退让。
let partial = false;
function refresh() {
  if (partial && terrain.whole && !terrain.pending.has('distant')) {
    partial = false;
    mapped.clear();
    town.clear();
  }
}
export function* houses(x, y, r) {
  if (terrain?.localPlace?.bales) yield* terrain.localPlace.bales(x,y,r);
  if (partial) refresh();
  for (const [i, j] of rings(x, y, r))
    for (const rows of [footprints(i, j), cells.get(i + j * 8192) || []])
      for (const row of rows) {
        if (Math.abs(x - row[0]) <= r && Math.abs(y - row[1]) <= r) yield row;
      }
}
const town = new Map();
// 草皮屋周围虽然没有房子，草地也是修剪过的。
const mown = [[...project(65.61147, -19.5047), 85]];
/** 建成区（64 米一格）：周围 75 米内有三栋以上房子。草在这里剪短，不长鲁冰花。 */
export function builtUp(x, y) {
  if (!network) return false;
  if (partial) refresh();
  if (mown.some(([a, b, r]) => Math.hypot(x - a, y - b) < r)) return true;
  const i = Math.floor(x / 64), j = Math.floor(y / 64), k = i + j * 16384;
  let built = town.get(k);
  if (built === undefined) {
    let n = 0;
    for (const row of houses(i * 64 + 32, j * 64 + 32, 75)) if (++n > 2) break;
    if (town.size > 4096) town.clear();
    town.set(k, built = n > 2);
  }
  return built;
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
function reset(ground) {
  network = ground.roads;
  terrain = ground.geo;
  partial = !!(terrain.distant || terrain.pending?.has('distant'));
  mapped.clear();
  cells.clear();
  town.clear();
}

// 只有少数建筑曾为道路退让而收窄。其外观仍用退让前的面积、配色种子和独立颜色。
export function settlementRow([x, y, w, d, angle, use, area, seed, paint]) {
  const row = [x, y, w, d, angle, area ?? w * d, seed ?? x + y, use, 0, 0];
  if (paint) row[15] = paint;
  return row;
}
export function* prepareSettlements(ground) {
  reset(ground);
  for (let i = 0; i < additions.length; i++) {
    record(settlementRow(additions[i]));
    if (i % 48 === 47) yield;
  }
}

// 由 tools/drive/settlement-bake.mjs 在全岛地类、高程及海岸线读齐后运行。
// 开机只读取附近地形时，远区的零值不能当成水面再过滤一次房屋。
export function* surveySettlements(ground) {
  reset(ground);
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
    // 弧顶铁皮谷仓。
    if (n % 3 === 0) put(15, 8.6, 6, 4.1);
  }
  for (const [x, y, w, d, angle, paint] of walkHouses.slice(0, 2)) add(x, y, w, d, angle, 1, paint);
  // 塞济斯菲厄泽的木屋资料缺得多，沿街按两排补齐。
  const [sx, sy] = project(65.2616, -14.0085);
  for (const s of [...ground.roads.segments(sx, sy, 400)]) {
    yield;
    const a = Math.atan2(s.dy, s.dx);
    for (let along = (24 - (s.along % 24)) % 24; along < s.len; along += 24) {
      const t = along / s.len, k = Math.round((s.along + along) / 24) + s.edge.id;
      for (const side of [-1, 1])
        for (const row_ of [13, 34]) {
          // 间距、退线和朝向都打散。
          const h = Math.imul((k * 31 + side * 7 + row_) ^ (s.edge.id * 131), 0x9e3779b1) >>> 3;
          if (h % 100 < 38) continue;
          const off = row_ + (h % 11) - 5 + s.half, run = ((h >>> 5) % 13) - 6;
          const px = s.x + s.dx * t + Math.cos(a) * run - Math.sin(a) * side * off;
          const py = s.y + s.dy * t + Math.sin(a) * run + Math.cos(a) * side * off;
          if (onWalk(px, py)) continue;
          let free = true;
          for (const row of houses(px, py, 40))
            if (Math.hypot(px - row[0], py - row[1]) < 7 + Math.max(row[2], row[3]) * 0.6) free = false;
          if (free) place(px, py, 7.6 + ((h >>> 9) % 5), 6 + ((h >>> 12) % 3), a + (((h >>> 15) % 9) - 4) * 0.09 + (h % 5 ? 0 : Math.PI / 2));
        }
    }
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
  return Array.from(cells.values()).flat();
}
