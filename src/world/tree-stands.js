import { junctionClearance } from './road-junction.js';
import { windowReach } from './planting-window.js';
import { houses } from './settlement-data.js';
import { birchScrub, habitatCorners, mappedTrees, woodsNearby } from './woodland.js';
import { project as isn } from './projection.js';
const skaftafell = isn(64.017, -16.97);
import { meadowPatch } from './meadow-ground.js';
import { heroFootprint } from './landmarks.js';

function random(x, y, salt) {
  let h = Math.imul(x ^ salt, 1597334677) ^ Math.imul(y, 3812015801);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
const key = (i, j) => i + j * 16384;
const pigments = [0xd6ddbc, 0xf2edcf, 0xdce4bd, 0xf7ecc9, 0xe3e4c8];

export function treeStands(ground, x, y, tier, add) {
  const radius = tier === 0 ? 410 : tier === 1 ? 560 : 700;
  // 车辆以 192 米地块登记树木。覆盖整个地块并多留 24 米给下一格的分帧生成，
  // 交界两侧对同一棵树取同一视距，远近浓淡交给实际车位控制。
  const margin = 96 + 24, scan = radius + 174;
  const distance = (px, py) => Math.hypot(Math.max(0, Math.abs(px - x) - margin), Math.max(0, Math.abs(py - y) - margin));
  const surveyed = Array.from(mappedTrees(x, y, scan + 28));
  const locations = new Map(),
    walls = new Map();
  for (const [tx, ty] of surveyed) {
    const k = key(Math.floor(tx / 32), Math.floor(ty / 32));
    if (!locations.has(k)) locations.set(k, []);
    locations.get(k).push([tx, ty]);
  }
  function surveyNear(px, py, r) {
    const ix = Math.floor(px / 32),
      iy = Math.floor(py / 32);
    for (let j = iy - 1; j <= iy + 1; j++)
      for (let i = ix - 1; i <= ix + 1; i++) {
        const sites = locations.get(key(i, j));
        if (sites) for (const [tx, ty] of sites) if ((px - tx) ** 2 + (py - ty) ** 2 < r * r) return true;
      }
    return false;
  }
  function insideWall(px, py) {
    const i = Math.floor(px / 80),
      j = Math.floor(py / 80),
      k = key(i, j);
    let rows = walls.get(k);
    if (!rows) {
      rows = Array.from(houses((i + 0.5) * 80, (j + 0.5) * 80, 180));
      walls.set(k, rows);
    }
    for (const [tx, ty, w, d, a] of rows) {
      const dx = px - tx,
        dy = py - ty;
      if (Math.abs(dx) + Math.abs(dy) > w + d + 2) continue;
      const c = Math.cos(a),
        s = Math.sin(a);
      if (Math.abs(dx * c + dy * s) < w * 0.46 + 0.8 && Math.abs(dy * c - dx * s) < d * 0.46 + 0.8)
        return true;
    }
    return false;
  }
  // 水里不长树：地表分类是百米格，岸线要按渲染用的海岸距离场判。
  const relief = ground.geo.relief;
  const inWater = (px, py) => {
    const t = ground.geo.type(px, py);
    return t < 2 || (relief.coastal.value && relief.sample(px, py, 260, 1) < 16);
  };
  function tree(kind, px, py, base, height, width, rotation, seed, reach = 0, low = Math.min(reach, 410)) {
    if (inWater(px, py)) return;
    add(
      kind,
      px,
      py,
      base + height * 0.5 - 0.07,
      width,
      height,
      width * (0.89 + 0.18 * seed),
      rotation,
      pigments[Math.floor(seed * pigments.length)],
      0,
      reach,
      low,
    );
  }
  function garden(px, py, base, height, width, angle, street = false, hx = px, hy = py, vik = false, extra = false) {
    const ix = Math.floor(px),
      iy = Math.floor(py);
    const seed = random(ix, iy, 707),
      rare = random(ix >> 5, iy >> 5, 567);
    if (surveyNear(px, py, street ? 28 : 16) || insideWall(px, py) || heroFootprint(px, py)) return;
    const form = street ? 'foliage' : rare < 0.18 ? 'spruce' : seed < 0.46 ? 'birch' : 'foliage';
    const scale = 0.86 + 0.26 * seed;
    const crown = form === 'spruce' ? height * 0.53 : form === 'birch' ? width * 1.19 : width;
    // 低档市中心的建筑批次可能满载，只依赖 nearFirst 先登记的 256 米范围。
    const reach = vik ? radius : windowReach(px, py, tier, hx, hy, street ? 0 : tier ? 380 : 256);
    const low = extra ? -1 : vik ? 410 : !tier ? reach : windowReach(px, py, 0, hx, hy, street ? 0 : 256);
    tree(form, px, py, base, height * scale, crown, angle + seed * 2.3, seed, reach, low);
  }
  const hit = {};
  function occupiesRoad(px, py, clearance) {
    const road = ground.roads.nearest(px, py, 17, hit);
    return road && !road.s.edge.attr[5] && (road.d < road.s.half + clearance ||
      junctionClearance(ground.roads, road.s, px, py) < clearance);
  }
  function* populate() {
    let tested = 0;
    for (const [px, py, kind] of surveyed) {
      if (++tested % 18 === 0) yield;
      if (distance(px, py) > radius) continue;
      const t = ground.geo.type(px, py);
      if (
        t < 3 ||
        t === 4 ||
        t === 9 ||
        occupiesRoad(px, py, 0.85) ||
        insideWall(px, py) ||
        heroFootprint(px, py)
      )
        continue;
      const seed = random(Math.round(px), Math.round(py), 597),
        group = random(px >> 6, py >> 6, 327);
      const form =
        kind === 2 ? 'spruce' : kind === 1 ? 'birch' : group > 0.84 && t !== 8 ? 'spruce' : 'foliage';
      const h = (form === 'spruce' ? 6.6 : form === 'birch' ? 3.7 : 4.9) + group * 2.8 + seed * 2.4;
      tree(
        form,
        px,
        py,
        ground.height(px, py),
        h,
        h * (form === 'spruce' ? 0.51 : form === 'birch' ? 1.02 : 0.78),
        seed * 6.28,
        seed,
        radius,
      );
    }
    if (!woodsNearby(x, y, scan + 96) && !birchScrub(x, y)) return;
    // 固定地理坐标出苗。向远处分层抽稀，同片林地反复进入时保留相同的树种、树龄与林间空地。
    const step = 12,
      count = Math.ceil(scan / step),
      cx = Math.floor(x / step),
      cy = Math.floor(y / step);
    const habitat = new Float32Array(5);
    for (let ring = 0; ring <= count; ring++) {
      for (let j = -ring; j <= ring; j++)
        for (let i = -ring; i <= ring; i += Math.abs(j) === ring ? 1 : 2 * ring) {
          if (++tested % 40 === 0) yield;
          const col = cx + i,
            row = cy + j;
          const px = (col + 0.09 + 0.82 * random(col, row, 17)) * step,
            py = (row + 0.09 + 0.82 * random(col, row, 59)) * step;
          const d = distance(px, py);
          if (d > radius) continue;
          const thinning = random(col, row, 139);
          // 原来的平方反比抽稀改写成每株自己的最远可见距离。
          const factor = 1 / Math.sqrt(Math.max(.0001, thinning));
          const low = Math.min(410, 90 + 111*factor);
          const range = tier === 0 ? low : Math.min(radius, 90 + 147*factor);
          if (d > range) continue;
          habitatCorners(px, py, habitat);
          const lava = birchScrub(px, py),
            woods = Math.max(habitat[1] + habitat[2] + habitat[3], 0.62 * lava);
          if (woods < 0.04) continue;
          const colony = meadowPatch(px, py);
          const shelter =
            0.5 +
            0.26 * Math.sin(px * 0.017 + Math.sin(py * 0.008)) +
            0.24 * Math.sin(py * 0.014 - px * 0.011);
          const stand = 0.68 * colony + 0.32 * shelter;
          const seed = random(col, row, 431);
          // 斯卡夫塔山的桦林是密的矮林：少留空当，一丛带两株幼树。
          const thicket = (px - skaftafell[0]) ** 2 + (py - skaftafell[1]) ** 2 < 4500 ** 2;
          if (seed > woods * (thicket ? 0.98 : Math.min(0.98, 0.08 + 1.75 * Math.max(0, stand - 0.21)))) continue;
          const type = ground.geo.type(px, py);
          if (
            type < 3 ||
            type === 4 ||
            type === 9 ||
            occupiesRoad(px, py, 2.35) ||
            insideWall(px, py) ||
            heroFootprint(px, py)
          )
            continue;
          const base = ground.height(px, py);
          if (base < 0.9 || base > 650 || surveyNear(px, py, 5.5)) continue;
          const needleMix = habitat[2] + habitat[3] * (0.035 + 0.43 * shelter ** 3);
          const needle = random(col, row, 187) * woods < needleMix;
          const age = random(col, row, 283),
            heightLoss = Math.max(0.38, 1 - Math.max(0, base - 230) * 0.0019);
          // 熔岩原的矮桦有顺风伏地的，也有从背风裂隙向上抽枝的。
          // 轮廓不再跟着成林概率走，同一丛的幼株也有独立的株形和叶色。
          const scrub = needle ? 0 : lava;
          const spread = scrub * (random(col, row, 823) - .34);
          const height =
            (1 - 0.42 * lava) *
            (needle ? 6.1 + 8.6 * age + 2.2 * stand : 2.4 + 4.9 * age + 2.3 * stand) *
            heightLoss *
            (0.75 + 0.25 * woods);
          const h = height * (1 - .47 * spread);
          const width = height * (needle ? 0.43 + 0.19 * seed : 0.91 + 0.44 * seed) * (1 + .12 * spread);
          tree(
            needle ? 'spruce' : 'birch',
            px,
            py,
            base,
            h,
            width,
            random(col, row, 337) * 6.283,
            random(col, row, 311),
            range,
            low,
          );
          // 林缘和林隙周围的幼株通常成团，旁株的根须单独贴坡并避开路肩。
          const sapling = colony > 0.54 && age > 0.45 && random(col, row, 983) < 0.67;
          const clumps = needle || d >= 310 ? 0 : thicket ? 2 : sapling ? 1 : 0;
          for (let n = 0; n < clumps; n++) {
            // 稠密矮林里的两级幼树在母树之前退入林冠，随树龄错开距离。
            const fresh = random(col, row, 961 + n);
            const childReach = thicket
              ? n ? 76 + 17*age + 45*fresh : 123 + 32*age + 56*fresh
              : (n ? 131 : 249) + (n ? 48 : 54) * fresh;
            // 密林近处两层幼桦都保留。低档只缩短额外幼株的视距，换档前后沿用同一渐隐范围。
            const lowLimit = Math.min(low - 5, thicket && (n || !sapling) ? 68 + 13*age + 14*fresh : childReach);
            const limit = tier ? Math.min(range - 5, childReach) : lowLimit;
            if (d > limit + 5) continue;
            if (++tested % 40 === 0) yield;
            const angle = random(col, row, 389) * 6.283 + n * 2.4,
              reach = 2.3 + 2.5 * age;
            const tx = px + Math.cos(angle) * reach,
              ty = py + Math.sin(angle) * reach;
            if (!occupiesRoad(tx, ty, 2.4) && !insideWall(tx, ty) && !heroFootprint(tx, ty)) {
              const tint = seed + scrub * (random(col, row, 873 + n) - seed);
              const young = h * (0.3 + 0.3 * tint + (thicket ? 0.2 : 0));
              tree('birch', tx, ty, ground.height(tx, ty), young, young * (1.26 - scrub * (tint - .5) * .63), angle + n, tint,
                limit, lowLimit);
            }
          }
        }
    }
  }
  return { garden, populate };
}
