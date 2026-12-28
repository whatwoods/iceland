// 路旁车位和雷尼斯观景停车场共用环境车尺寸。路边按右行方向停。
import fleet from '../generated/traffic.js';
import { houses } from './settlement-data.js';
import { siteRows } from './site-solids.js';
import { junctionClearance } from './road-junction.js';
import { inParking, reynisLot } from './reynis-parking.js';
import { lowArch } from './road-grade.js';
import { raced } from './rocks.js';

export const parkedCars = ['yaris', 'camry', 'ev', 'cruiser', 'D', 'camper'];
const models = parkedCars.map((id) => fleet.find((v) => v.id === id));
const tones = [0xf1f2ef, 0xa9adb0, 0x54595e, 0x1b1d20, 0x7c1a1c, 0x23405f, 0xf1f2ef];
const spin = (x, y) => Math.abs(Math.round(x * 7 + y * 13));

function reserved(x, y, radius, prior) {
  for (const v of prior)
    if ((x - v.x) ** 2 + (y - v.y) ** 2 < (radius + v.radius) ** 2) return true;
  return false;
}
function occupied(x, y, radius, prior) {
  if (reserved(x, y, radius, prior)) return true;
  const overlaps = ([cx, cy, w, d, a]) => {
    const dx = x - cx, dy = y - cy;
    if (Math.abs(dx) > w + d + radius || Math.abs(dy) > w + d + radius) return false;
    const c = Math.cos(a), s = Math.sin(a);
    return Math.abs(dx * c + dy * s) < w * .46 + radius && Math.abs(dx * s - dy * c) < d * .46 + radius;
  };
  if (siteRows.some(overlaps)) return true;
  for (const b of houses(x, y, 135)) if (overlaps(b)) return true;
  return false;
}

// 车位在远景时，8 米格无法分辨人行道和车道旁的坡脚。用同一份铺路逻辑
// 还原支撑四轮的 5×5 个近景格点，避免驶近后才发现高度、坡度不合而收车。
function wheelGround(ground, x, y) {
  const inner = ground.beds[0], { step, stride } = inner;
  const bx = (Math.round(x / step) - 2) * step, by = (Math.round(y / step) - 2) * step;
  const edge = (inner.size - 5) * step;
  if (inner.version === ground.geo.version && bx >= inner.x && by >= inner.y &&
      bx <= inner.x + edge && by <= inner.y + edge) return ground;
  const data = new Float32Array(25);
  const bed = { x: bx, y: by, size: 5, step, stride, data, spare: data, spareWeights: new Uint8Array(25) };
  const group = [];
  for (const s of ground.roads.segments(x, y, 30)) {
    const r = s.half + 18;
    if (x < s.x + Math.min(0, s.dx) - r || x > s.x + Math.max(0, s.dx) + r ||
        y < s.y + Math.min(0, s.dy) - r || y > s.y + Math.max(0, s.dy) + r) continue;
    if (!s.edge.attr[4] || lowArch(ground.roads, s.edge)) group.push(s);
  }
  for (const _ of ground.gradeSegments(bed, group, bx, by, null, null, {}, () => false));
  const local = Object.create(ground);
  local.beds = [bed];
  return local;
}

// 先看四角有没有压到人行道、水面和越野赛道，再按四个轮位拟合车身纵倾和侧倾。
function fit(ground, x, y, ux, uy, model, prior, lot = false) {
  const { id, length, width } = model, radius = Math.hypot(length, width) / 2 + .35;
  const { roads, geo } = ground;
  if (raced(x, y, radius)) return;
  const near = roads.nearest(x, y, 14);
  if (near && (near.d < near.s.half + width * .5 + .8 || junctionClearance(roads, near.s, x, y) < radius)) return;
  if (occupied(x, y, radius, prior)) return;
  const p = length * .33, q = width * .40, heights = [];
  for (const along of [-1, 1]) for (const across of [-1, 1]) {
    const dx = along * (length * .5 + .35), dy = across * (width * .5 + .25);
    const a = x + dx * ux - dy * uy, b = y + dx * uy + dy * ux;
    if (lot && !inParking(a, b)) return;
    if (geo.type(a, b) < 2 || geo.waterDepth(a, b) > .03) return;
    const hit = roads.nearest(a, b, 14);
    if (hit && hit.d < hit.s.half + (lot ? 1.8 : hit.s.edge.village ? .83 : 1.48)) return;
  }
  ground = wheelGround(ground, x, y);
  for (const along of [-1, 1]) for (const across of [-1, 1]) {
    // 路缘外画面是地形网格，轮胎取网格高度。碰撞在路缘与地形之间有一小段缓坡，落差大的地方不停车。
    const wx = x + along * ux * p - across * uy * q, wy = y + along * uy * p + across * ux * q;
    const h = ground.height(wx, wy);
    if (Math.abs(h - ground.contact(wx, wy).h) > .21) return;
    heights.push(h);
  }
  const [a, b, c, d] = heights, z = (a + b + c + d) / 4;
  const pitch = Math.atan((a + b - c - d) / (4 * p)), roll = Math.atan((b + d - a - c) / (4 * q));
  if (Math.abs(pitch) > .135 || Math.abs(roll) > .09 || Math.abs(a + d - b - c) > .17) return;
  if (Math.abs(z - ground.height(x, y)) > .095 || Math.abs(z - ground.contact(x, y).h) > .20) return;
  const tint = id === 'camper' ? 0xf2f2ee : tones[spin(x, y) % tones.length];
  return { x, y, z, ux, uy, length, width, radius, id, tint, pitch, roll, yaw: Math.PI - Math.atan2(ux, uy) };
}

export function curbSpace(ground, s, t, side, prior, previous, next) {
  if (s.edge.attr[4] || s.edge.attr[5]) return;
  // 只复用上一地块同一里程的静态净空和四轮高度。邻车次序、车漆覆盖率仍按本批算。
  const key = next && (s.edge.id + ',' + Math.round(s.along + t * s.len));
  let space = previous?.get(key);
  if (space === undefined) {
    const ux = s.dx / s.len, uy = s.dy / s.len, x = s.x + s.dx * t, y = s.y + s.dy * t;
    const model = models[spin(x, y) % models.length];
    // 给内侧车轮留出人行道外的接坡，避免落在路沿和草地的高度差上。
    const walk = s.edge.village ? .83 : 1.48, off = side * (s.half + walk + model.width * .5 + 1.5);
    space = fit(ground, x - uy * off, y + ux * off, -side * ux, -side * uy, model, []) || null;
  }
  next?.set(key, space);
  if (space && !reserved(space.x, space.y, space.radius, prior)) return { ...space };
}

export function* viewpointSpaces(ground, x, y, prior) {
  const { x:cx, y:cy, c, s, pitch, offset } = reynisLot;
  if (Math.abs(x - cx) > 500 || Math.abs(y - cy) > 500) return;
  // 雷尼斯黑沙滩的两排车，沿实测停车区长边留一条贯通的通道。
  for (const side of [-1, 1]) for (let i = -5; i <= 5; i++) {
    const px = cx + c * i * pitch - s * side * offset, py = cy + s * i * pitch + c * side * offset;
    const seed = spin(px, py);
    if (seed % 5 === 0) continue;
    const dir = seed % 3 ? side : -side, model = models[seed % models.length];
    const v = fit(ground, px, py, -s * dir, c * dir, model, prior, true);
    if (v) yield v;
  }
}
