import { createObstacles } from '../core/collide.js';
import { addArcRows, arcFrame, roadArcs } from '../world/road-arc.js';
import { roadJoinNormal } from '../world/road-junction.js';
import { portalWalls } from '../world/road-tunnel.js';
import { streetSolids } from '../world/street-solids.js';
import { OX, OY } from './terrain.js';

// 一步跨过半个车宽时，细柱可能已深入车身，最近分离面从车头变成车侧。
// 仅在高速且附近有立柱时细分水平碰撞检测，轮胎与悬挂仍按内核的步长积分。
export function collideSolids(set, car, dt) {
  const b = car.body;
  if ((set.posts.length || set.props.length) &&
      (b.vx * b.vx + b.vz * b.vz) * dt * dt > (car.spec.size[0] * .36) ** 2) {
    dt *= .5;
    const x = b.x, z = b.z, vx = b.vx, vz = b.vz;
    const mx = x - vx * dt, mz = z - vz * dt;
    b.x = mx; b.z = mz;
    set.collide(car, dt);
    // 只叠加碰撞引起的修正，空驶时保留原始积分结果。
    b.x = x + (b.x - mx) + (b.vx - vx) * dt;
    b.z = z + (b.z - mz) + (b.vz - vz) * dt;
    if (b.x !== x || b.z !== z) car.sync();
  }
  set.collide(car, dt);
}

// 车走出 32 m 或数据换了就重建一小份。cx,cy：建的时候的车位。
export function buildSolids(ground, objects, x, y, R = 90) {
  const o = createObstacles({ friction: .2, restitution: .3, maxBounce: 8 });
  o.decks = []; o.over = []; const tubes = [];
  const wall = (ax, ay, bx, by, y0, y1, material, radius = .1) =>
    o.wall(ax - OX, OY - ay, bx - OX, OY - by, { material, y0, y1, radius });
  const post = (px, py, radius, y0, y1, material = 'post') =>
    o.post(px - OX, OY - py, radius, { material, y0, y1 });
  function box(cx, cy, p, q, c, s, y0, y1, material, radius) {
    const at = (u, v) => [cx + u * c - v * s, cy + u * s + v * c];
    const k = [at(-p, -q), at(p, -q), at(p, q), at(-p, q)];
    for (let i = 0; i < 4; i++) wall(...k[i], ...k[(i + 1) & 3], y0, y1, material, radius);
  }
  for (const [cx, cy, w, d, angle, , fixture] of objects.nearBuildings(x, y)) {
    // 路灯和长凳的占地仍供镜头避让，驾驶用随地标模型提交的真实高度。
    if (fixture === true) continue;
    if (Math.abs(cx - x) > R + w || Math.abs(cy - y) > R + d) continue;
    const z = ground.geo.base(cx, cy);
    box(cx, cy, w * .46, d * .46, Math.cos(angle), Math.sin(angle), z - 6, z + 14, 'concrete');
  }
  // 模型没到或没画出来的车不在这里。跳过车顶不会碰到一堵看不见的高墙。
  o.parked = ground.parked;
  if (o.parked) for (const v of o.parked) {
    if (Math.abs(v.x - x) > R + v.radius || Math.abs(v.y - y) > R + v.radius) continue;
    box(v.x, v.y, v.length * .49, v.width * .46, v.ux, v.uy, v.z - .25, v.z + v.height, 'car');
  }
  // 露出不到三十五厘米的石头轮子碾得过去，不挡车。
  for (const [rx, ry, r, high] of objects.rocks?.(x, y, 48) || []) {
    if (high < .35) continue;
    const z = ground.geo.base(rx, ry);
    post(rx, ry, r * .82, z - 1, z + high, 'concrete');
  }
  // 场景分批提交，驾驶只读取已显示的那一批。
  o.treeSolids = ground.treeSolids;
  o.fixtures = ground.fixtures;
  o.street = ground.street;
  o.pens = ground.pens;
  o.raceProps = ground.raceProps;
  o.roamProps = ground.roamProps;
  o.siteFixtures = ground.geo.siteFixtures;
  o.treeSolids?.(x, y, R, post);
  o.fixtures?.add(o, x, y, R);
  streetSolids(ground, x, y, R, wall, post, box, p => {
    if (!p.body?.released) p.body = o.breakaway(p.x - OX, OY - p.y, p.r, p.mass,
      { propMaterial: p.material, y0: p.bottom, y1: p.top });
  });
  const segs = [...ground.roads.segments(x, y, R)];
  for (const s of segs) {
    if (s.edge.attr[4]) o.decks.push(s); else if (!s.edge.attr[5]) o.over.push(s);
    const tunnel = s.edge.attr[5], count = Math.ceil(s.len / 12);
    if (!tunnel && o.fixtures) continue;
    if (tunnel) {
      portalWalls(ground, s, x, y, R, wall);
      const arcs = roadArcs(ground.roads, s), rows = [];
      for (let i = 0; i <= count; i++) rows.push(i / count);
      addArcRows(rows, s, arcs);
      const left = [-s.dy / s.len, s.dx / s.len];
      let prev;
      for (const t of rows) {
        const normal = t === 0 || t === 1 ? roadJoinNormal(ground.roads, s, t === 1, left) : left;
        const p = arcFrame(s, t, arcs, { t }, normal);
        if (prev && Math.abs((p.x + prev.x) * .5 - x) <= R && Math.abs((p.y + prev.y) * .5 - y) <= R)
          tubes.push([s, prev, p]);
        prev = p;
      }
      continue;
    }
    for (const sign of [-1, 1]) {
      for (let i = 0; i < count; i++) {
        const t = (i + .5) / count, mx = s.x + s.dx * t, my = s.y + s.dy * t;
        if (Math.abs(mx - x) > R || Math.abs(my - y) > R) continue;
        const span = objects.railSpan(ground, s, t, sign);
        if (span) for (const beam of span.parts || [span])
          wall(beam.ax, beam.ay, beam.bx, beam.by, beam.bottom ?? span.bottom, beam.top ?? span.top, 'rail', .08);
      }
    }
  }
  // 隧道壁：上面有路横过时墙顶压到那条路面以下，否则会拦住上面的车
  for (const [s, a, b] of tubes) {
    const h = ground.roadHeight(s, (a.t + b.t) / 2), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    let roof = h + 4.6;
    for (const q of [...o.decks, ...o.over]) {
      const u = Math.max(0, Math.min(1, ((mx - q.x) * q.dx + (my - q.y) * q.dy) / (q.len * q.len)));
      if (Math.hypot(q.x + q.dx * u - mx, q.y + q.dy * u - my) < 16) { const z = ground.roadHeight(q, u); roof = z > h + 1 ? Math.min(roof, z - .5) : -1e9; if (roof < h) break; }
    }
    if (roof < h) continue;
    for (const sign of [-1, 1]) {
      const off = (s.half + .6) * sign;
      wall(a.x + a.nx * off, a.y + a.ny * off, b.x + b.nx * off, b.y + b.ny * off, h - 1, roof, 'concrete');
    }
  }
  o.count = o.walls.length + o.posts.length + o.props.length; o.cx = x; o.cy = y; o.version = ground.geo.version;
  return o;
}
