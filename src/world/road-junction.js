import { ShapeUtils, Vector2 } from 'three';
import { roundabouts } from './directions.js';

const cache = new WeakMap();
const maxCut = 40;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export { at as junctionStation };
function at(arm, distance) {
  const { edge, dir } = arm;
  const station = dir > 0 ? distance : edge.length - distance;
  let s = edge.segs[dir > 0 ? 0 : edge.segs.length - 1];
  while (dir > 0 ? station > s.along + s.len : station < s.along) {
    const next = edge.segs[s.i + dir];
    if (!next) break;
    s = next;
  }
  const t = clamp((station - s.along) / s.len, 0, 1);
  return { s, t, x: s.x + t * s.dx, y: s.y + t * s.dy };
}
function side(arm, shift) {
  return [arm.mx - arm.uy * shift, arm.my + arm.ux * shift];
}
function mainPair(arms) {
  let score = -Infinity,
    pair;
  for (let i = 0; i < arms.length; i++)
    for (let j = i + 1; j < arms.length; j++) {
      const a = arms[i],
        b = arms[j],
        ea = a.edge,
        eb = b.edge,
        dot = a.ux * b.ux + a.uy * b.uy;
      if (dot > -0.53) continue;
      const rank =
        -dot +
        (ea.attr[0] && ea.attr[0] === eb.attr[0] ? 2.4 : 0) +
        (ea.attr[1] && ea.attr[1] === eb.attr[1] ? 1.5 : 0) +
        (!ea.attr[2] && !eb.attr[2] ? 2 : 0) +
        (roundabouts.has(ea.id) && roundabouts.has(eb.id) ? 5 : 0);
      if (rank > score) {
        score = rank;
        pair = [a, b];
      }
    }
  return pair;
}
function compact(plan) {
  // 远景绘制只需要每段圆弧的中点和两端。完整边界供近处的三角化和接触测试共用。
  for (const corner of plan.corners) {
    const points = corner.points, last = points.length-1;
    if (last>1) corner.points = plan.tight ? [points[0],points[last]] : [points[0],points[last>>1],points[last]];
  }
  plan.ring = [];
  plan.fine = false;
  plan.geometry = null;
}
export function trimJunctions(roads,x,y,reach,detailReach) {
  const store=cache.get(roads);
  if (!store) return;
  // 随道路流送范围回收。雷市一个可见窗口容纳三千多个节点，固定长度的队列会在每次构网时清空自己。
  for (const [node,plan] of store) {
    const d=(plan.x-x)**2+(plan.y-y)**2;
    if (d>(reach+192)**2) store.delete(node);
    else if (plan.fine && d>(detailReach+96)**2) compact(plan);
  }
}
function outline(roads, node, fine=false) {
  const links = roads.links[node];
  if (links.length < 2) return null;
  let store = cache.get(roads);
  if (!store) {
    store = new Map();
    cache.set(roads, store);
  }
  const cached=store.get(node);
  if (cached) {
    if (fine && !cached.fine && cached.corners.length) traceBoundary(cached,true);
    return cached;
  }
  const arms = links
    .map(([edge, dir]) => {
      const s = dir > 0 ? edge.segs[0] : edge.segs[edge.segs.length - 1];
      const ux = (dir * s.dx) / s.len,
        uy = (dir * s.dy) / s.len;
      return { edge, dir, ux, uy, half: edge.half, cut: 0, through: false, angle: Math.atan2(uy, ux) };
    })
    .sort((a, b) => a.angle - b.angle);
  const center = at(arms[0], 0);
  const plan = { arms, x: center.x, y: center.y, corners: [], ring: [], extent: 0 };
  store.set(node, plan);
  if (arms.length === 2) {
    const [a, b] = arms,
      dot = a.ux * b.ux + a.uy * b.uy;
    if (
      dot < -0.38 &&
      a.half === b.half &&
      a.edge.street === b.edge.street &&
      a.edge.access === b.edge.access &&
      a.edge.village === b.edge.village &&
      a.edge.attr[2] === b.edge.attr[2]
    ) {
      // 两段共享同一斜截面；段数据顺向、逆向都可在此相接。
      const nx = (b.uy - a.uy) / (1 - dot),
        ny = (a.ux - b.ux) / (1 - dot);
      a.through = b.through = true;
      a.normal = [nx * a.dir, ny * a.dir];
      b.normal = [-nx * b.dir, -ny * b.dir];
      return plan;
    }
  }
  // 极短的 OSM 端段常是转弯采样点，取路口外数米的实际走向估计转角。
  for (const a of arms) {
    const p = at(a, Math.min(a.edge.length * 0.38, Math.max(4, a.half * 1.8)));
    const dx = p.x - center.x,
      dy = p.y - center.y,
      d = Math.hypot(dx, dy);
    if (d > 0.01) {
      a.ux = dx / d;
      a.uy = dy / d;
      a.angle = Math.atan2(dy, dx);
    }
  }
  arms.sort((a, b) => a.angle - b.angle);
  plan.main = mainPair(arms);
  plan.basis = plan.main?.[0] || arms.find((a) => !a.edge.attr[2]) || arms[0];
  plan.gravel = arms.every((a) => a.edge.attr[2]);
  plan.tunnel = arms.every((a) => a.edge.attr[5]);
  for (let i = 0; i < arms.length; i++) {
    const a = arms[i],
      b = arms[(i + 1) % arms.length];
    const gap = (b.angle - a.angle + Math.PI * 2) % (Math.PI * 2),
      sin = Math.sin(gap),
      cos = Math.cos(gap);
    const street = a.edge.street && b.edge.street;
    const radius = street
      ? 2.65
      : a.edge.access || b.edge.access
        ? 1.6
        : roundabouts.has(a.edge.id) || roundabouts.has(b.edge.id)
          ? 2.4
          : clamp((a.half + b.half) * 0.69, 2.35, 5.5);
    const acute = gap < Math.PI - 0.11 && gap > 0.025;
    const tangent = acute ? radius / Math.tan(gap * 0.5) : 0;
    const da = acute ? (b.half + a.half * cos) / sin : 0,
      db = acute ? (a.half + b.half * cos) / sin : 0;
    const corner = { a, b, tangent, gap, points: [] };
    a.cut = Math.max(a.cut, da + tangent, a.half * 0.92);
    b.cut = Math.max(b.cut, db + tangent, b.half * 0.92);
    plan.corners.push(corner);
  }
  for (const a of arms) {
    a.cut = Math.min(maxCut, a.cut, a.edge.length * 0.46);
    const mouth = at(a, a.cut);
    a.s = mouth.s;
    a.t = mouth.t;
    a.mx = mouth.x - center.x;
    a.my = mouth.y - center.y;
    a.ux = (a.dir * a.s.dx) / a.s.len;
    a.uy = (a.dir * a.s.dy) / a.s.len;
    a.right = side(a, -a.half);
    a.left = side(a, a.half);
  }
  return traceBoundary(plan,fine);
}
function traceBoundary(plan,fine) {
  plan.ring=[];
  plan.fine=true;
  // 每一段边界从一个实际截面的左边回到下一个截面的右边。
  for (const c of plan.corners) {
    const { a, b } = c,
      [ax, ay] = a.left,
      [bx, by] = b.right;
    const cross = a.ux * b.uy - a.uy * b.ux;
    let fa = 0,
      fb = 0;
    if (Math.abs(cross) > 0.025) {
      fa = ((ax - bx) * b.uy - (ay - by) * b.ux) / cross;
      fb = ((ax - bx) * a.uy - (ay - by) * a.ux) / cross;
    }
    const point = (x, y, t) => ({ x, y, t });
    const pts = c.points = [];
    pts.push(point(ax, ay, 0));
    if (c.gap < Math.PI - 0.11 && c.tangent > 0 && cross > 0.025 && fa > 0.03 && fb > 0.03) {
      const bend = Math.min(c.tangent, fa, fb),
        qx = ax - a.ux * fa,
        qy = ay - a.uy * fa;
      const x0 = qx + bend * a.ux,
        y0 = qy + bend * a.uy,
        x1 = qx + bend * b.ux,
        y1 = qy + bend * b.uy;
      if (fa - bend > 0.05) pts.push(point(x0, y0, 0));
      const angle = Math.atan2(cross, a.ux * b.ux + a.uy * b.uy);
      const radius = bend * Math.tan(angle * 0.5),
        turn = angle - Math.PI;
      const cx = x0 - a.uy * radius,
        cy = y0 + a.ux * radius;
      const rows = Math.max(2, Math.ceil(-turn / 0.19));
      for (let j = 1; j < rows; j++) {
        const t = j / rows,
          sn = Math.sin(turn * t),
          cs = Math.cos(turn * t);
        pts.push(point(cx + radius * (a.uy * cs + a.ux * sn), cy + radius * (a.uy * sn - a.ux * cs), t));
      }
      if (fb - bend > 0.05) pts.push(point(x1, y1, 1));
    } else if (c.gap > Math.PI + 0.12) {
      const nx = b.uy - a.uy,
        ny = a.ux - b.ux,
        den = Math.hypot(nx, ny);
      if (den > 0.12)
        pts.push(point((nx / den) * (a.half + b.half) * 0.5, (ny / den) * (a.half + b.half) * 0.5, 0.5));
    }
    pts.push(point(bx, by, 1));
    plan.ring.push(...pts);
  }
  // 相邻结点距离比交汇的两条车道还短时，两道截面相互覆盖。仍需铺满交叠区，但不在里面立路缘。
  const ring = plan.ring;
  const angle = (p) => Math.atan2(p.y, p.x);
  let winding = 0;
  for (let i = 0; i < ring.length; i++)
    winding += (angle(ring[(i + 1) % ring.length]) - angle(ring[i]) + Math.PI * 2) % (Math.PI * 2);
  plan.tight = winding > Math.PI * 2 + 0.01;
  if (plan.tight) {
    ring.sort((a, b) => angle(a) - angle(b));
    for (const arm of plan.arms) arm.overlap = true;
    // 裁满 40 米后，单车道匝道的中线仍可能落在双车道干线内。直到两侧路肩分开，
    // 纵坡和内侧横断面共用。接回原坡需留 32 米，不能延伸到下一路口。
    if (plan.main && plan.arms.length === 3) {
      const ramp = plan.arms.find(a => !plan.main.includes(a));
      const trunk = plan.main.find(a => a.cut === maxCut && ramp.cut === maxCut &&
        Math.hypot(a.mx - ramp.mx, a.my - ramp.my) < a.half && a.edge.attr[3] === 2 && ramp.edge.attr[3] === 1);
      if (trunk && [ramp, trunk].every(({ edge: e }) =>
          !e.street && !e.village && !e.access && !e.attr[2] && !e.attr[4] && !e.attr[5])) {
        const end = Math.min(trunk.edge.length, ramp.edge.length) - maxCut;
        const width = trunk.half + ramp.half + shoulderWidth(trunk) + shoulderWidth(ramp);
        let split = maxCut;
        while (split < end) {
          const a = at(trunk, split), b = at(ramp, split);
          if (Math.hypot(a.x - b.x, a.y - b.y) > width) break;
          split += 4;
        }
        if (end - split >= 32) {
          const inner = Math.sign(trunk.ux * (ramp.my - trunk.my) - trunk.uy * (ramp.mx - trunk.mx));
          ramp.fork = { other: trunk, end: split + 32, split, sign: -inner * ramp.dir };
          trunk.fork = { other: ramp, split, sign: inner * trunk.dir };
        }
      }
    }
    // 近端点有时插到另一条入路的口沿中间，切出缺少路面的楔形。
    // 沿该点的极角找到最外截面。缺口下的轮胎本已读取该支路，保持接触判定不变。
    for (const p of ring) for (const a of plan.arms) {
      const r = p.x * a.ux + p.y * a.uy;
      if (r <= .001) continue;
      const scale = (a.mx * a.ux + a.my * a.uy) / r;
      if (scale <= (p.cap?.scale || 1) + .0001) continue;
      const x = p.x * scale, y = p.y * scale;
      if ((x - a.mx) ** 2 + (y - a.my) ** 2 <= a.half ** 2 + .0001) p.cap = { x, y, a, scale };
    }
  }
  for (const p of ring) plan.extent = Math.max(plan.extent, Math.hypot(p.x, p.y) + 2.2);
  if (!fine) compact(plan);
  return plan;
}
export function junctionEnd(roads, edge, dir) {
  const plan = outline(roads, dir > 0 ? edge.a : edge.b);
  return plan?.arms.find((a) => a.edge === edge && a.dir === dir) || null;
}
export function junctionClearance(roads, segment, x, y) {
  if (!segment) return Infinity;
  const e = segment.edge;
  let nearest = Infinity;
  for (const dir of [1, -1]) {
    const s = dir > 0 ? e.segs[0] : e.segs[e.segs.length - 1];
    const dx = x - s.x - (dir < 0 ? s.dx : 0),
      dy = y - s.y - (dir < 0 ? s.dy : 0);
    if (Math.max(Math.abs(dx), Math.abs(dy)) > maxCut + 16) continue;
    const plan = outline(roads, dir > 0 ? e.a : e.b,true);
    if (!plan?.ring.length || Math.hypot(dx, dy) > plan.extent + 5) continue;
    let inside = false,
      distance = Infinity;
    const ring = plan.ring;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j],
        b = ring[i],
        u = b.x - a.x,
        v = b.y - a.y;
      if (a.y > dy !== b.y > dy && dx < a.x + ((dy - a.y) * u) / v) inside = !inside;
      const t = clamp(((dx - a.x) * u + (dy - a.y) * v) / Math.max(0.0001, u * u + v * v), 0, 1);
      distance = Math.min(distance, Math.hypot(dx - a.x - t * u, dy - a.y - t * v));
    }
    // 路缘或路肩只沿转角延续。路口外的大部分点由普通路段本身负责。
    const lip = plan.arms.some((a) => a.edge.street) ? 1.48 : 0.85;
    nearest = Math.min(nearest, (inside ? -distance : distance) - lip);
  }
  return nearest;
}

function barycentric(a, b, c, x, y) {
  const u = b.x - a.x,
    v = b.y - a.y,
    s = c.x - a.x,
    t = c.y - a.y,
    d = u * t - v * s;
  if (Math.abs(d) < 0.00001) return null;
  const m = ((x - a.x) * t - (y - a.y) * s) / d,
    n = (u * (y - a.y) - v * (x - a.x)) / d;
  return Math.min(m, n, 1 - m - n) < -0.00001 ? null : [1 - m - n, m, n];
}

function surfaceCoordinates(plan) {
  const basis = plan.basis,
    main = plan.main;
  const defaultPaint =
    main &&
    plan.arms.length <= 3 &&
    !plan.gravel &&
    main.every((a) => !a.edge.street && !a.edge.attr[2] && a.edge.attr[3] > 1 && !roundabouts.has(a.edge.id));
  const station = basis.dir > 0 ? 0 : basis.edge.length;
  // 道路数据的里程从各条边起点计算。两端的虚线相位相差不足半个周期时，在路口内摊平。
  let correction = 0;
  if (main) {
    const b = main[1],
      target = (b.dir > 0 ? b.cut : b.edge.length - b.cut) * (-basis.dir * b.dir);
    const difference = target - (station - b.cut * basis.dir);
    correction = difference - 9 * Math.round(difference / 9);
  }
  return function vertex(x, y, z) {
    const second = main?.[1];
    const moveToB = second && x * second.ux + y * second.uy > x * basis.ux + y * basis.uy;
    const axis = moveToB ? second : basis;
    const sign = moveToB ? -1 : 1,
      run = x * axis.ux + y * axis.uy;
    const lateral = (sign * (-axis.uy * x + axis.ux * y)) / axis.half;
    const along = station + sign * run * basis.dir + (moveToB ? correction * clamp(run / axis.cut, 0, 1) : 0);
    let loose = plan.gravel ? 1 : 0;
    if (!loose)
      for (const a of plan.arms) {
        if (!a.edge.attr[2]) continue;
        const v = x * a.ux + y * a.uy,
          w = Math.abs(-x * a.uy + y * a.ux);
        const start = main
          ? Math.min(a.cut * 0.76, Math.max(main[0].half, main[1].half) * 0.87)
          : a.cut * 0.48;
        const f = clamp((v - start) / Math.max(0.18, a.cut - start), 0, 1);
        loose = Math.max(loose, f * f * (3 - 2 * f) * clamp((a.half + 1 - w) * 1.4, 0, 1));
      }
    const type = plan.gravel ? 1 : plan.tunnel ? 0.44 : (defaultPaint ? -0.39 : -0.18) + loose * 0.08;
    return { x, y, z, lat: lateral, along, type };
  };
}

function walkWidth(arm) {
  return arm.edge.street ? (arm.edge.village ? 0.83 : 1.48) : 0;
}
function shoulderWidth(arm) {
  return arm.edge.street || arm.edge.access ? 0 : 0.85;
}
function refreshHeights(plan, ground) {
  const center = at(plan.arms[0], 0);
  const height = ground.roadHeight(center.s, center.t) + 0.04;
  for (const arm of plan.arms) arm.rise = ground.roadHeight(arm.s, arm.t) + 0.04 - height;
  return height;
}
function cornerHeight(corner, index, center) {
  const { a, b, points } = corner,
    point = points[index];
  if (index === 0) return center + a.rise;
  if (index === points.length - 1) return center + b.rise;
  const za = center + a.rise * clamp((point.x * a.ux + point.y * a.uy) / a.cut, 0, 1);
  const zb = center + b.rise * clamp((point.x * b.ux + point.y * b.uy) / b.cut, 0, 1);
  return za + (zb - za) * point.t;
}
function layout(plan, ground) {
  if (plan.geometry?.version === ground.geo.version) return plan.geometry;
  const height = refreshHeights(plan, ground);
  const roadVertex = surfaceCoordinates(plan);
  const verts = [],
    faces = [],
    strips = [],
    rough = plan.tight;
  function add(x, y, z) {
    const k = verts.length;
    verts.push(roadVertex(x, y, z));
    return k;
  }
  const pointIndex = new Map();
  const ringOrder = rough ? new Map(plan.ring.map((point, index) => [point, index])) : null;
  for (const c of plan.corners) {
    const { a, b, points } = c;
    const pairs = [];
    for (let j = 0; j < points.length; j++) {
      const p = points[j],
        t = p.t;
      const z = cornerHeight(c, j, height);
      let nx, ny;
      if (j === 0) {
        nx = -a.uy;
        ny = a.ux;
      } else if (j === points.length - 1) {
        nx = b.uy;
        ny = -b.ux;
      } else {
        const last = points[j - 1],
          next = points[j + 1];
        const dl = Math.hypot(p.x - last.x, p.y - last.y) || 1,
          dr = Math.hypot(next.x - p.x, next.y - p.y) || 1;
        nx = (p.y - last.y) / dl + (next.y - p.y) / dr;
        ny = (last.x - p.x) / dl + (p.x - next.x) / dr;
        const d = Math.hypot(nx, ny) || 1;
        nx /= d;
        ny /= d;
      }
      const half = a.half + (b.half - a.half) * t,
        walk = walkWidth(a) + (walkWidth(b) - walkWidth(a)) * t;
      const verge = shoulderWidth(a) + (shoulderWidth(b) - shoulderWidth(a)) * t;
      const band = rough ? 0 : half * 0.16;
      const inner = add(p.x - nx * band, p.y - ny * band, z),
        edge = add(p.x, p.y, z);
      pointIndex.set(p, inner);
      const outer = add(p.x + nx * verge, p.y + ny * verge, z);
      if (verge > 0) verts[outer].type = 1;
      const rise = Math.min(1, walk * 4),
        outside = verts[outer];
      const curbTop = walk ? add(outside.x, outside.y, z + 0.14 * rise) : outer;
      const walkTop = walk ? add(outside.x + nx * walk, outside.y + ny * walk, z + 0.15 * rise) : outer;
      const joinsPrevious = !rough || (j > 0 && (ringOrder.get(points[j - 1]) + 1) % plan.ring.length === ringOrder.get(p));
      pairs.push({ inner, edge, outer, curbTop, walkTop, half, band, verge, walk, joinsPrevious });
    }
    strips.push({ pairs, a, b });
  }
  const mixed = !plan.gravel && plan.arms.some((arm) => arm.edge.attr[2]);
  const anchors = new Map();
  if (mixed && !rough) {
    for (const corner of plan.corners) {
      const arm = corner.b;
      anchors.set(corner.points[corner.points.length - 1], add(arm.mx, arm.my, height + arm.rise));
    }
  }
  const body = [];
  for (const point of plan.ring) {
    body.push(pointIndex.get(point));
    if (anchors.has(point)) body.push(anchors.get(point));
  }
  const visibleFromCenter = mixed && body.every((index, i) => {
    const a = verts[index], b = verts[body[(i + 1) % body.length]];
    return a.x * b.y - a.y * b.x >= -0.00001;
  });
  // 混合路口沿各入口中心线分面，控制散料只从相应支路带入。凹形边界则先作轮廓三角化。
  if (visibleFromCenter) {
    const origin = add(0, 0, height);
    for (let i = 0; i < body.length; i++) faces.push([origin, body[i], body[(i + 1) % body.length]]);
  } else {
    const tris = ShapeUtils.triangulateShape(body.map((index) => new Vector2(verts[index].x, verts[index].y)), []);
    for (const tri of tris) faces.push(tri.map((index) => body[index]));
  }
  function insertSurfacePoint(x, y, z) {
    const count = faces.length;
    let index;
    for (let i = 0; i < count; i++) {
      const [a, b, c] = faces[i];
      const weights = barycentric(verts[a], verts[b], verts[c], x, y);
      if (!weights) continue;
      if (index === undefined) index = add(x, y, z);
      const split = [];
      if (weights[0] > 0.00001) split.push([b, c, index]);
      if (weights[1] > 0.00001) split.push([c, a, index]);
      if (weights[2] > 0.00001) split.push([a, b, index]);
      faces[i] = split[0];
      for (let j = 1; j < split.length; j++) faces.push(split[j]);
    }
  }
  if (!visibleFromCenter) insertSurfacePoint(0, 0, height);
  if (mixed) {
    // 用各条入路的中心线约束材质插值，三角剖分的对角线不会把支路碎石拖过主路。
    for (const arm of plan.arms) for (const fraction of [0.33, 0.68]) {
      insertSurfacePoint(arm.mx * fraction, arm.my * fraction, height + arm.rise * fraction);
    }
  }
  const bodyFaces = faces.length;
  for (const strip of strips) {
    const { pairs } = strip;
    if (!rough)
      for (let i = 1; i < pairs.length; i++) {
        const a = pairs[i - 1],
          b = pairs[i];
        faces.push([a.inner, a.edge, b.edge], [a.inner, b.edge, b.inner]);
      }
    for (let i = 1; i < pairs.length; i++) {
      const a = pairs[i - 1],
        b = pairs[i];
      if (b.joinsPrevious && (a.verge || b.verge)) faces.push([a.edge, a.outer, b.outer], [a.edge, b.outer, b.edge]);
    }
  }
  const walkFaces = faces.length;
  for (const { pairs } of strips)
    for (let i = 1; i < pairs.length; i++) {
      const a = pairs[i - 1],
        b = pairs[i];
      if (b.joinsPrevious && (a.walk || b.walk)) faces.push([a.curbTop, a.walkTop, b.curbTop], [b.curbTop, a.walkTop, b.walkTop]);
    }
  // 缺口仅补画，不覆盖原三角形，也不在重叠路口中间另立路缘。
  const caps = [];
  if (rough && plan.ring.some(p => p.cap)) {
    const rim = plan.ring.map(({ cap }, i) => cap ? add(cap.x, cap.y, height + cap.a.rise) : body[i]);
    for (let i = 0; i < body.length; i++) {
      const j = (i + 1) % body.length;
      if (rim[i] !== body[i]) caps.push([body[i], rim[i], body[j]]);
      if (rim[j] !== body[j]) caps.push([body[j], rim[i], rim[j]]);
    }
  }
  return (plan.geometry = { version: ground.geo.version, verts, faces, strips, bodyFaces, walkFaces, caps });
}
function gravelFraction(type) {
  if (type === 1) return 1;
  if (type > -0.09) return 0;
  const base = type < -0.25 ? -0.39 : -0.18;
  return clamp((type - base) / 0.08, 0, 1);
}
// 两端路口或人行道在短街上偶有重叠。导向带贴最高的可见路面，轮胎仍按实际所在车道取样。
export function junctionGuide(ground, s, t, x, y) {
  const grade = ground.roadHeight(s, t) + .04;
  let top = -Infinity;
  for (const node of [s.edge.a, s.edge.b]) {
    const plan = outline(ground.roads, node, true);
    if (!plan?.ring.length || Math.hypot(x - plan.x, y - plan.y) > plan.extent) continue;
    const { verts, faces, caps } = layout(plan, ground);
    for (const triangles of [faces, caps]) for (const [ia, ib, ic] of triangles) {
      const a = verts[ia], b = verts[ib], c = verts[ic];
      const w = barycentric(a, b, c, x - plan.x, y - plan.y);
      if (w) top = Math.max(top, w[0] * a.z + w[1] * b.z + w[2] * c.z);
    }
  }
  return Number.isFinite(top) ? clamp(grade + .026, top + .096, top + .142) : grade + .086;
}

export function junctionSurface(roads, segment, x, y, ground, result) {
  if (!segment) return null;
  const edge = segment.edge, last = edge.segs[edge.segs.length - 1];
  const ax = x - edge.originX, ay = y - edge.originY;
  const bx = x - last.x - last.dx, by = y - last.y - last.dy;
  const nearStart = ax * ax + ay * ay <= bx * bx + by * by;
  for (let i = 0; i < 2; i++) {
    const start = i === 0 ? nearStart : !nearStart;
    const dx = start ? ax : bx, dy = start ? ay : by;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > maxCut + 12) continue;
    const plan = outline(roads, start ? edge.a : edge.b,true);
    if (!plan?.ring.length || Math.hypot(dx, dy) > plan.extent) continue;
    const { verts, faces, walkFaces } = layout(plan, ground);
    for (let i = faces.length - 1; i >= 0; i--) {
      const [ia, ib, ic] = faces[i];
      const a = verts[ia],
        b = verts[ib],
        c = verts[ic],
        w = barycentric(a, b, c, dx, dy);
      if (w) {
        if (result) {
          result.sidewalk = i >= walkFaces;
          result.gravelFraction = result.sidewalk
            ? 0
            : clamp(w[0] * gravelFraction(a.type) + w[1] * gravelFraction(b.type) + w[2] * gravelFraction(c.type), 0, 1);
        }
        return w[0] * a.z + w[1] * b.z + w[2] * c.z;
      }
    }
  }
  return null;
}
// 远处的路缘低于一个像素。沿同一截面和圆弧中点封口，保留材料分界与岔路走向。
function distantJunction(plan, ground, bx, by, positions, section, indices) {
  const z = refreshHeights(plan, ground);
  const vertex = surfaceCoordinates(plan);
  function push(x, y, h, lat, u, kind) {
    const k = positions.length / 3;
    positions.push(plan.x + x - bx, h, by - plan.y - y);
    section.push(lat, u, kind);
    return k;
  }
  const vc = vertex(0, 0, z),
    origin = push(0, 0, z, vc.lat, vc.along, vc.type),
    ring = [];
  for (const corner of plan.corners) {
    const { a, b, points } = corner;
    const last = points.length - 1;
    const selected = !plan.tight && last > 1 ? [0, last >> 1, last] : [0, last];
    let previous;
    for (const j of selected) {
      const p = points[j],
        t = p.t;
      const q = p.cap || p, h = p.cap ? z + p.cap.a.rise : cornerHeight(corner, j, z);
      const v = vertex(q.x, q.y, h),
        inner = push(q.x, q.y, h, plan.gravel ? clamp(v.lat, -0.84, 0.84) : v.lat, v.along, v.type);
      ring.push({ index: inner, angle: Math.atan2(p.y, p.x) });
      const s1 = walkWidth(a) + shoulderWidth(a);
      const s2 = walkWidth(b) + shoulderWidth(b);
      let nx = -a.uy * (1 - t) + b.uy * t,
        ny = a.ux * (1 - t) - b.ux * t;
      const d = Math.hypot(nx, ny) || 1;
      const lip = s1 + (s2 - s1) * t,
        kind = a.edge.street && b.edge.street ? -1 : 1;
      const left = push(p.x, p.y, h, 1, v.along, kind);
      const right = push(p.x + (nx / d) * lip, p.y + (ny / d) * lip, h, 1.08, v.along, kind);
      if (previous && !plan.tight) indices.push(previous[0], previous[1], left, left, previous[1], right);
      previous = [left, right];
    }
  }
  if (plan.tight) ring.sort((a, b) => a.angle - b.angle);
  for (let i = 0; i < ring.length; i++)
    indices.push(origin, ring[i].index, ring[(i + 1) % ring.length].index);
}
export function drawJunction(ground, node, x, y, detailReach, positions, section, indices) {
  const plan = outline(ground.roads, node);
  if (!plan?.corners.length) return;
  if (Math.hypot(plan.x - x, plan.y - y) > detailReach) {
    distantJunction(plan, ground, x, y, positions, section, indices);
    return;
  }
  if (!plan.fine) traceBoundary(plan,true);
  const { verts, faces, strips, bodyFaces, caps } = layout(plan, ground);
  const indexMap = new Map();
  for (let i = 0; i < bodyFaces + caps.length; i++)
    for (const index of i < bodyFaces ? faces[i] : caps[i - bodyFaces]) {
      if (!indexMap.has(index)) {
        const v = verts[index];
        indexMap.set(index, positions.length / 3);
        positions.push(plan.x + v.x - x, v.z, y - plan.y - v.y);
        section.push(plan.gravel ? clamp(v.lat, -0.84, 0.84) : v.lat, v.along, v.type);
      }
      indices.push(indexMap.get(index));
    }
  // 转角处的外缘和来路的白边、砾肩、或人行道在同一截面续接。
  for (const { a, b, pairs } of strips) {
    let previous;
    for (const row of pairs) {
      const { edge, outer, inner, half, verge, walk, band, curbTop, walkTop } = row;
      const vi = verts[inner],
        ve = verts[edge],
        vo = verts[outer];
      const k = positions.length / 3;
      const pavedA = !a.edge.street && !a.edge.attr[2],
        pavedB = !b.edge.street && !b.edge.attr[2];
      const paint = pavedA && pavedB ? 0.3 : 0.5;
      const kind = plan.gravel ? 1 : paint;
      const mixed = !plan.gravel && (a.edge.attr[2] || b.edge.attr[2]);
      // 含砂砾的路肩与喉口继承同一材料权重，最外沿才成为全砾面。
      const unmarked = (type) => (type < -0.25 ? type + 0.21 : type);
      const along = ve.along;
      for (const [v, lat, type] of [
        [vi, 1 - band / half, mixed ? unmarked(vi.type) : kind],
        [ve, 1, mixed ? unmarked(ve.type) : kind],
        [vo, 1 + verge / half, mixed ? -0.10 : kind],
        [vo, 1, -1],
        [verts[curbTop], 1, -1],
        [verts[walkTop], 1 + walk / half, -1],
      ]) {
        positions.push(plan.x + v.x - x, v.z, y - plan.y - v.y);
        section.push(lat, along, type);
      }
      if (previous !== undefined && row.joinsPrevious) {
        for (const col of [0, 1, 3, 4]) {
          if (
            (col === 0 && !band) ||
            (col === 1 && !verge && !previous.verge) ||
            (col >= 3 && !walk && !previous.walk)
          )
            continue;
          const l = previous.k + col,
            r = k + col;
          indices.push(l, l + 1, r, r, l + 1, r + 1);
        }
      }
      previous = { k, walk, verge };
    }
  }
}
