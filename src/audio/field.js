// 只在环境采样时查地形。地标、护栏和车流用画面已有的数据。
import { sites } from '../world/landmarks.js';
import { geysers } from '../world/geyser.js';
import { lagoon } from '../world/ice.js';
import { noise } from '../world/site-mesh.js';
import { rail } from '../world/objects.js';

const sat = x => Math.max(0, Math.min(1, x));
const points = sites.filter(s => ['waterfall', 'hotspring', 'beach', 'arch', 'columns', 'sea_stack', 'geothermal', 'rift', 'canyon'].includes(s.type));

// road-life 不公开羊的位置。用同一格网和种子估计路旁羊群的中心，不追踪跑动的个体。
function pasture(ground, x, y) {
  const i = Math.floor(x / 300), j = Math.floor(y / 300);
  let level = 0;
  for (let gx = i - 1; gx <= i + 1; gx++) for (let gy = j - 1; gy <= j + 1; gy++) {
    const px = (gx + .5) * 300, py = (gy + .5) * 300;
    if (Math.abs(px - x) > 280 || Math.abs(py - y) > 280) continue;
    const q = ground.roads.nearest(px, py, 145);
    if (!q || q.s.edge.attr[4] || q.s.edge.attr[5] || q.s.edge.highland) continue;
    const seed = gx * 71 + gy * 349;
    const k = (noise(seed) > .5 ? 1 : -1) * (q.s.half + 7 + noise(seed, 1) * 31) / q.s.len;
    const ax = q.x + q.s.dy * k, ay = q.y - q.s.dx * k;
    if ([5, 6, 7].includes(ground.geo.type(ax, ay))) level = Math.max(level, sat(1 - Math.hypot(ax - x, ay - y) / 90));
  }
  return level;
}

export function surroundings(f, car, ground, season) {
  const { x, y, hit, heading } = car, geo = ground.geo, type = geo.type(x, y);
  const near = (px, py, r) => sat(1 - Math.hypot(px - x, py - y) / r);
  f.fall = f.jet = f.steam = f.pot = f.black = f.cliff = f.canyon = 0;
  for (const p of points) {
    if (Math.abs(p.x - x) > 900 || Math.abs(p.y - y) > 900) continue;
    const at = r => near(p.x, p.y, r);
    if (p.type === 'waterfall') f.fall = Math.max(f.fall, at(420) ** 2);
    else if (p.type === 'hotspring' || p.type === 'geothermal') {
      const mud = ['hverir', 'gunnuhver', 'seltun', 'hveradalir-spring'].includes(p.id);
      f.steam = Math.max(f.steam, at(mud ? 320 : 100) * (mud ? 1 : .34));
      if (mud) f.pot = Math.max(f.pot, at(230));
    } else if (p.type === 'beach') f.black = Math.max(f.black, at(900));
    else if (p.type === 'rift' || p.type === 'canyon') f.canyon = Math.max(f.canyon, at(430));
    else f.cliff = Math.max(f.cliff, at(570));
  }
  for (const [px, py, , , active] of geysers) {
    if (active) f.jet = Math.max(f.jet, near(px, py, 280));
    f.steam = Math.max(f.steam, near(px, py, 110) * .6);
  }
  const ice = Math.max(near(...lagoon, 4100), near(627500, 393200, 1600));
  let lake = type === 1, shelter = 0, left = 0, right = 0;
  const z = ground.height(x, y), cs = Math.cos(heading), sn = Math.sin(heading);
  // 四面远坡挡风，左右近坡给早反射。两侧都有高壁才加峡谷尾音。
  for (const side of [-1, 1]) {
    const dx = cs * side, dy = -sn * side;
    const wall = sat((ground.height(x + dx * 19, y + dy * 19) - z - 3) / 12);
    if (side < 0) left = wall; else right = wall;
    for (const [a, b] of [[dx, dy], [-dy, dx]]) {
      const px = x + a * 85, py = y + b * 85;
      shelter += sat((ground.height(px, py) - z) / 38);
      if (ice && geo.type(px, py) === 1) lake = true;
    }
  }
  f.open = 1 - .21 * shelter;
  f.ice = ice * (lake ? 1 : .16);
  f.canyon = Math.max(f.canyon, Math.min(left, right));
  f.wall = Math.max(left, right);
  f.side = right - left;
  f.rail = 0;
  if (hit) {
    const { s, t } = hit;
    const sign = s.dy * cs + s.dx * sn > 0 ? 1 : -1;
    const l = +rail(ground, s, t, sign), r = +rail(ground, s, t, -sign);
    f.rail = Math.max(l, r) * sat(1 - (s.half - hit.d) / 9);
    if (f.rail && !f.wall) f.side = r - l;
  }
  f.black = type === 4 ? 1 : f.black;
  f.cliff = Math.max(f.cliff, sat((z - 7) / 30) * f.surf);
  f.puffin = season === 'summer' ? f.cliff : 0;
  f.meadow = season === 'summer' && [5, 6, 7].includes(type) ? 1 : 0;
  f.sheep = season === 'summer' || season === 'autumn' ? pasture(ground, x, y) : 0;
}

// 路肩只比胎宽大一点，随车更新，不能等下一轮地形采样。
export function roadContact(f, car) {
  f.cover = car.hit?.s.edge.attr[5] ? 1 : 0;
  let left = 0, right = 0, deck = 0, narrow = 0;
  for (let i = 0; i < 4; i++) {
    const w = car.core.wheels[i], c = car.terrain.wheelContact(i);
    const s = c?.deck || c?.hit?.s;
    if (!s) continue;
    if (s.edge.attr[4]) {
      deck |= w.front ? 1 : 2;
      if (s.half < 2.1 && w.contact && w.load > 0) narrow += .25;
    } else if (w.contact && w.load > 0 && !c.deck && !s.edge.attr[5] && !s.edge.street && !s.edge.access) {
      // 轮下的命中已处理曲线、坡道和桥下分层，车身中心可能仍在柏油上。
      const frozen = w.surface >= 5 ? 1 - w.mix : w.other >= 5 ? w.mix : 0;
      const strength = (1 - frozen) * sat(1 - Math.abs(c.hit.d - s.half - .30) / .50);
      if (w.left) left += strength;
      else right += strength;
    }
  }
  f.deck = deck;
  f.bridge = narrow;
  f.shoulder = Math.min(1, .5 * (left + right));
  f.shoulderPan = (right - left) / Math.max(1, right + left);
}
