import * as T from 'three';
import { SiteMesh } from '../world/site-mesh.js';
import { coursePoint } from './course.js';

// 只把棋盘格留给冲线。其余门为蓝底内收箭头，暗处靠反光面和车灯辨认。
const ink = 0x020710, white = 0xf9f9e8, gold = 0xff8e08, blue = 0x0155ae;
function crossbar(finish) {
  const shape = new SiteMesh();
  shape.box(0, 0, 0, 12.8, 1.55, .34, ink);
  shape.box(0, 1.49, 0, 12.9, .21, .40, finish ? gold : 0x16dfff);
  shape.box(0, -.15, 0, 12.9, .21, .40, finish ? gold : 0x16dfff);
  for (const side of [-1, 1]) {
    shape.box(side * 6.15, .06, 0, .52, 1.43, .38, finish ? gold : blue);
    if (!finish) {
      shape.box(side * 3, .11, 0, 5.65, 1.33, .36, blue);
      for (let i = 0; i < 3; i++) for (const face of [-1, 1]) for (const sign of [-1, 1]) {
        shape.grid(1, 1, (u, v) => [side * (1.08 + i * 1.48 + .67 * u - .65 * v),
          .775 + sign * .66 * u, face * .192], white);
      }
    }
  }
  if (finish) for (let i = 0; i < 16; i++)
    shape.box((i - 7.5) * .73, .075 + (i % 2) * .70, 0, .73, .70, .38, white);
  return shape.geometry();
}
function column() {
  const shape = new SiteMesh();
  shape.box(0, 0, 0, .33, 6.7, .37, ink);
  shape.box(0, 0, 0, .50, 1.16, .55, ink);
  shape.box(0, 1.11, 0, .48, .98, .51, gold);
  for (const y of [1.26, 1.75, 4.38]) shape.box(0, y, 0, .49, .14, .53, white);
  shape.box(0, 2.20, 0, .36, 2.03, .4, 0x899897);
  shape.box(0, 4.63, 0, .4, 1.94, .43, gold);
  return shape.geometry();
}

// 桥上立在桥缘，街道上避开房屋。野地两柱分别量高，不能以路中标高代替两侧地面。
export function gatePlacement(ground, course, at, out = {}) {
  const q = coursePoint(course, at, out);
  const s = course.parts[q.index].s, e = s.edge, span = e.attr[4];
  const field = e.id === -1;
  const w = field ? 6.4 : q.half + (span || e.street ? .5 : Math.max(.5, Math.min(1.35, 6.4 - q.half)));
  const h = ground.contact(q.x, q.y).h;
  q.halfWidth = w;
  q.left = q.right = h - .33;
  q.top = h + 5.05;
  if (!span) for (const side of [-1, 1]) {
    const x = q.x + side * q.uy * w, y = q.y - side * q.ux * w;
    const road = ground.contact(x, y).h, land = ground.height(x, y);
    const base = Math.min(land, road) - .25;
    if (side < 0) q.left = base;
    else q.right = base;
    q.top = Math.max(q.top, Math.max(road, land) + (field ? 1.5 : 3.6));
  }
  return q;
}

// 非终点门会在进入判定半径时提前计入成绩。车和镜头还没穿过去时，继续保留刚过的门。
export function gateTargets(race, car, show) {
  const { course, next, checks } = race;
  if (next > 0) {
    const at = checks[next - 1], finish = next === checks.length;
    if (course.progress - at < (finish ? 110 : 40)) {
      const q = coursePoint(course, at);
      const r = finish ? 110 : Math.max(40, race.radius + 8);
      if ((car.x - q.x) ** 2 + (car.y - q.y) ** 2 < r * r) show(at, finish);
    }
  }
  if (next < checks.length && checks[next] - course.progress < 1500)
    show(checks[next], next === checks.length - 1);
}

export function raceGates(ground, batch, stamp, material) {
  const posts = batch(column(), 4, material);
  const checks = batch(crossbar(false), 2, material);
  const finish = batch(crossbar(true), 1, material);
  const root = new T.Object3D(), sites = new WeakMap();
  return (race, car, ox, oy, fixtures) => {
    // 地形块到达时重新贴地。相同门架不必每帧查询三次接触面。
    let cache = sites.get(race.course);
    if (!cache || cache.version !== ground.geo?.version) {
      cache = { version: ground.geo?.version, gates: new Map() };
      sites.set(race.course, cache);
    }
    gateTargets(race, car, (at, last) => {
      let q = cache.gates.get(at);
      if (!q) {
        q = gatePlacement(ground, race.course, at);
        const dx = q.halfWidth * q.uy, dy = -q.halfWidth * q.ux, top = q.top + 1.7;
        q.solids = [
          { x: q.x - dx, y: q.y - dy, bottom: q.left, top, r: .26, material: 'rail' },
          { x: q.x + dx, y: q.y + dy, bottom: q.right, top, r: .26, material: 'rail' },
          { x: q.x - dx, y: q.y - dy, bx: q.x + dx, by: q.y + dy, bottom: q.top - .15, top, r: .2, material: 'rail' },
        ];
        cache.gates.set(at, q);
      }
      for (const part of q.solids) fixtures.add(part);
      root.rotation.set(0, Math.PI - Math.atan2(q.ux, q.uy), 0);
      root.position.set(q.x - ox, q.top, oy - q.y);
      root.scale.set(q.halfWidth / 6.4, 1, 1);
      root.updateMatrix();
      stamp(last ? finish : checks, root.matrix);
      for (const side of [-1, 1]) {
        const foot = side < 0 ? q.left : q.right, d = side * q.halfWidth;
        root.position.set(q.x - ox + d * q.uy, foot, oy - q.y + d * q.ux);
        root.scale.set(1, (q.top + 1.68 - foot) / 6.7, 1);
        root.updateMatrix();
        stamp(posts, root.matrix);
      }
    });
  };
}
