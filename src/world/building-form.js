import { district, finish, roofs } from './building-style.js';
import { houses, nearbyBuildingCount } from './settlement-data.js';
import { shopFront, shopDetail, yardAccess } from './streets.js';
import { junctionClearance } from './road-junction.js';
import { plantingHeight } from './near-ground.js';
import { raced } from './rocks.js';

const pipeColors = [0x707b77, 0x87908d, 0x626c6b];
const floorHeights = { 3: 3.5, 4: 3.7, 7: 2.56, 8: 4.1, 9: 2.8, 11: 2.81 };
const roofPitches = { 5: 0.15, 6: 0.29, 7: 0.24, 8: 0.62, 11: 0.37 };
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function classify(use, area, length, span, capital, seed, where) {
  if (use) return use;
  // 乡下没有注明用途的大房子是牲口棚。
  if (where === 'farm' && (area > 330 || (area > 175 && seed % 3))) return 6;
  if (area < 43 && length < 10 && seed % 3 !== 1) return 7;
  if (area > 650 && length > span * 1.5 && !capital) return 5;
  if (area > 390) return capital || (area < 1050 && (where === 'old' || seed % 2)) ? 2 : 5;
  if (length > 21 && span < 11 && capital) return 11;
  return 1;
}
function stories(kind, supplied, area, seed) {
  if (supplied > 0) return clamp(Math.round(supplied), 1, 30);
  if (kind === 2) return clamp(Math.round(Math.sqrt(area) * 0.096), 2, 7);
  if (kind === 12) return area > 260 ? clamp(Math.round(Math.sqrt(area) * 0.092), 2, 7) : area > 91 ? 2 : 1;
  if (kind === 3) return area > 340 ? 2 + Number(area > 1000) : 1;
  if (kind === 4) return area > 580 ? 2 : 1;
  if (kind === 11) return 2;
  if (kind === 1) return area > 80 && seed % 5 < 3 ? 2 : 1;
  return 1;
}
function chooseRoof(kind, source, area, span, seed, where) {
  if (kind === 10) return 'tank';
  if (kind === 9) return 'glass';
  if (source === 1) return 'flat';
  if (source === 3) return 'hip';
  if (source === 4) return 'mono';
  if (source === 2) return [5, 6, 7].includes(kind) ? 'utility' : 'roof';
  if (kind === 5) return area > 1000 && seed % 3 !== 1 ? 'flat' : 'utility';
  if (kind === 6) return span > 6 && seed % 5 < 3 ? 'barrel' : 'utility';
  if (kind === 7) return seed % 3 ? 'mono' : 'utility';
  if (where === 'old' && [2, 3, 12].includes(kind) && span < 14 && seed % 4) return 'roof';
  // 小镇的铺子和公房多是坡顶。
  if (where === 'town' && [2, 3, 4, 12].includes(kind) && span < 16) return seed % 5 ? 'roof' : 'hip';
  if ([2, 3, 4, 12].includes(kind) && area > 205) return 'flat';
  return kind === 1 && span > 6 && where !== 'old' && seed % 7 === 2 ? 'hip' : 'roof';
}

// 裹膜草捆立着排成行，占地与碰撞用的矩形相同。
function hayBales(px, py, w, d, a, ctx) {
  const c = Math.cos(a), s = Math.sin(a), size = 1.24;
  if (Math.hypot(px - ctx.x, py - ctx.y) > (ctx.tier ? 700 : 260)) return 14;
  const nx = Math.max(1, Math.floor((w * 0.92) / size)), ny = Math.max(1, Math.floor((d * 0.92) / size));
  const color = Math.floor(px + py) % 3 ? 0xd9dcd4 : 0x8fa890;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const u = (i - (nx - 1) / 2) * size, v = (j - (ny - 1) / 2) * size, x = px + u * c + v * s, y = py + u * s - v * c;
      const turn = i * 2.4 + j * 1.7;
      ctx.add('tank', x, y, ctx.ground.height(x, y) - 0.06, 1.22, 1.22, 1.22, turn, color, 0, 15);
    }
  return 14;
}

function plotLevel(ctx, x, y, w, d, cos, sin, orient) {
  const key = x + y * 1048576;
  let plot = ctx.plots.get(key);
  if (plot) return plot;
  const street = orient ? ctx.ground.roads.nearest(x, y, Math.max(36, Math.min(85, Math.max(w, d) * 0.72 + 12))) : null;
  const center = ctx.ground.height(x, y);
  let z = center;
  if (street) {
    const dx = street.x - x,
      dy = street.y - y,
      u = dx * cos + dy * sin,
      v = dx * sin - dy * cos;
    const end = Math.abs(u / w) > Math.abs(v / d);
    const face = end ? u : v,
      extent = (end ? w : d) * 0.46;
    if (Math.abs(face) > extent + street.s.half + 0.35) {
      const out = Math.sign(face) * (extent + 0.82);
      const doorstep = ctx.ground.height(x + (end ? cos : sin) * out, y + (end ? sin : -cos) * out);
      z = clamp(doorstep + 0.035, center - 3.2, center + 3.2);
    }
  }
  plot = { street, z };
  ctx.plots.set(key, plot);
  return plot;
}

// 尼龙帐篷：一块地上散着几顶人字帐。
function tents(x, y, seed, count, spread, ctx) {
  const tone = [[0xc0562d, 0], [0x4d7a3a, 4], [0x2f66a8, 5], [0xd9d5c8, 8], [0xd79a2b, 1], [0x2b3034, 2]];
  for (let i = 0; i < count; i++) {
    const n = Math.imul(seed * 31 + i + 1, 0x9e3779b1) >>> 0, r = spread * Math.sqrt((i + .5) / count), t = i * 2.4 + seed;
    const px = x + r * Math.cos(t) + (n % 17) / 8 - 1, py = y + r * Math.sin(t) + ((n >>> 5) % 17) / 8 - 1;
    if (ctx.ground.roads.nearest(px, py, 6)) continue;
    const [color, coat] = tone[(n >>> 11) % tone.length], size = 2.2 + ((n >>> 17) % 9) / 8;
    ctx.add('roof', px, py, ctx.ground.height(px, py) + .06, size, 1.0 + ((n >>> 23) % 5) / 10, size * .78,
      ((n >>> 8) % 63) / 10, color, 0, coat);
  }
  return 0;
}

export function drawBuilding(row, ctx, kindOnly = false) {
  const [
    px,
    py,
    w,
    d,
    a,
    area = w * d,
    identity = px + py,
    use = 0,
    storedLevels = 0,
    sourceRoof = 0,
    parentX = px,
    parentY = py,
    parentW = w,
    parentD = d,
    primary = true,
    paint,
  ] = row;
  const { ground, capital, tier, add, wall } = ctx;
  const decorate = ctx.detail !== false;
  const parentLength = Math.max(parentW, parentD) * 0.92,
    parentSpan = Math.min(parentW, parentD) * 0.92;
  const splitWing = row[10] !== undefined;
  const seed = Math.floor(identity),
    width = w * 0.92,
    depth = d * 0.92,
    length = Math.max(width, depth),
    span = Math.min(width, depth);
  if (use === 14) return kindOnly ? use : hayBales(px, py, w, d, a, ctx);
  const where = use === 15 ? 'farm' : district(parentX, parentY, nearbyBuildingCount);
  let kind = classify(use, area, parentLength, parentSpan, capital, seed, where),
    levels = stories(kind, storedLevels, area, seed);
  // 首都以外的镇子没有成排的楼：大长条是仓库、谷仓或学校那样的一层坡顶房。
  const rural = !capital && where !== 'suburb' && !paint;
  let shed = false;
  if (rural && [1, 2, 3, 4, 11, 12].includes(kind) && levels >= 2) {
    if (parentLength > 18 || area > 380) {
      if (area > 300) kind = where === 'farm' ? 6 : seed % 2 ? 5 : 4;
      levels = 1;
      shed = true;
    } else levels = 2;
  }
  // Landmannalaugar 只有营地：深色木屋、小棚换成帐篷。
  const camp = Math.hypot(px - 497000, py - 387500) < 700;
  if (kindOnly) return camp && area < 50 ? 0 : kind;
  const look = finish(kind, area, where, seed, kind === 5 && ctx.coastal(parentX, parentY));
  if (camp) {
    if (area < 50) return tents(px, py, seed, 3, 7, ctx);
    levels = 1;
    if (area > 140) tents(px + 45, py + 25, seed, 26, 34, ctx);
  }
  if (camp) Object.assign(look, { wall: 0x43342a, clad: 2, roof: roofs.black, trim: 1, code: 1 + 32 + 128 * look.win });
  if (kind === 15) Object.assign(look, { wall: 0x4a3d31, clad: 2, win: 0, roof: roofs.turf, trim: 1, code: 1 + 32 });
  if (paint) Object.assign(look, paint, { trim: 1, code: kind + 16 * paint.clad });
  const shop = capital && !paint ? shopFront(px, py, Math.floor(identity), ground.roads) : null;
  if (shop?.paint) Object.assign(look, shop.paint, { trim: 1, code: kind + 16 * shop.paint.clad + 128 * look.win });
  const roof = kind === 15 || paint || (shed && kind !== 6) ? 'roof' : chooseRoof(kind, sourceRoof, area, parentSpan, seed, where);
  const farm = kind === 6,
    utility = farm || kind === 5,
    home = kind === 1 || kind === 11 || (kind === 12 && area < 240);
  const distance = Math.hypot(px - ctx.x, py - ctx.y);
  // 视点可在整个 192 米格内移动。近楼的门廊、排水管和庭院不能随格心跳变。
  const near = Math.max(Math.abs(px - ctx.x), Math.abs(py - ctx.y)) < 160;
  const cos = Math.cos(a),
    sin = Math.sin(a);
  const roofAngle = width >= depth ? a : a + Math.PI * 0.5;
  const rc = Math.cos(roofAngle),
    rs = Math.sin(roofAngle);
  const tint = look.wall, coat = look.roof + 16 * look.clad + 128 * look.trim + 256 * Number(home && seed % 5 < 2 && kind !== 15);

  // 门窗朝向沿用临街查询范围，不能在门廊移出近景时翻面。
  const orient = distance < (tier ? 390 : 238);
  const plot = plotLevel(ctx, parentX, parentY, parentW, parentD, cos, sin, orient);
  const street = primary ? plot.street : null;
  let front = width >= depth ? (seed % 2 ? 0 : 2) : seed % 2 ? 1 : 3;
  let normalDistance = 0, garden = false, path = 0;
  if (street) {
    const dx = street.x - px,
      dy = street.y - py,
      u = dx * cos + dy * sin,
      v = dx * sin - dy * cos;
    front = Math.abs(u / width) > Math.abs(v / depth) ? (u > 0 ? 1 : 3) : v > 0 ? 0 : 2;
    normalDistance = Math.abs(front % 2 ? u : v);
  } else if (orient && !splitWing && kind === 1 && (where === 'town' || where === 'suburb')) {
    // 路网之外的独栋沿长墙找门位。优先朝向已有铺地，坡上被埋住的门换到另一边。
    const lateral = depth > width;
    for (const side of [front, (front + 2) % 4]) {
      const sign = side < 2 ? 1 : -1;
      const nx = sign * (lateral ? cos : sin), ny = sign * (lateral ? sin : -cos);
      const x = px + nx * span / 2, y = py + ny * span / 2;
      const rise = plot.z + .22 - ground.height(x + nx, y + ny);
      if (rise < .11 || rise > .84) continue;
      const access = yardAccess(ground.geo.townLand, x, y, nx, ny);
      if (garden && (!access || (path && path <= access))) continue;
      garden = true;
      path = access;
      front = side;
    }
  }
  // 老木屋坐在半层高的石基上，门前有踏步；临街贴路的放不下踏步，不抬。
  const raised = where === 'old' && home && !splitWing &&
    (!street || normalDistance - (front % 2 ? width : depth) / 2 - street.s.half > 2.9);
  const z = plot.z + (raised ? 0.5 + 0.11 * (seed % 4) : 0);
  const grades = near ? [] : null;
  let bottom = Math.min(z, ground.height(px, py)) - 0.48;
  // 远房只按中心定墙底会露出下坡侧。裙基延伸至当前地形三角面，楼面和屋顶不动。
  if (distance >= (tier ? 1050 : 320)) {
    for (const u of [-width / 2, width / 2]) for (const v of [-depth / 2, depth / 2]) {
      const h = plantingHeight(ground, px + u * cos + v * sin, py + u * sin - v * cos, ctx.x, ctx.y, tier ? 32 : 12);
      bottom = Math.min(bottom, h - .48);
    }
  } else {
    const step = distance < 220 ? 1 : 2;
    for (let i = -1; i <= 1; i += step)
      for (let j = -1; j <= 1; j += step) {
        const u = (i * width) / 2,
          v = (j * depth) / 2;
        const grade = ground.height(px + u * cos + v * sin, py + u * sin - v * cos);
        if (grades && i && j) grades.push(grade);
        bottom = Math.min(bottom, grade - 0.36);
      }
  }
  // 岸线资料比码头粗：仍落在海面上的房子垫一块水泥码头。
  if (row.quay)
    add('box', px, py, (z + 0.12 - 1.6) / 2, width + 1, z + 0.12 + 1.6, depth + 1, a, 0x8a877e);
  function part(type, along, across, h, xsize, ysize, zsize, color, angle = roofAngle) {
    add(
      type,
      px + along * rc + across * rs,
      py + along * rs - across * rc,
      h,
      xsize,
      ysize,
      zsize,
      angle,
      color,
      0,
      coat,
    );
  }
  // KEF 取车道旁的窄长廊。沿地图轮廓布置四组玻璃入口，柱脚与墙同宽。
  if (w === 96 && d === 4 && Math.abs(px - 322719) < 1 && Math.abs(py - 393306) < 1) {
    const front = -depth * .5, cap = z + 3.48;
    wall(px, py, bottom, cap, width, depth, a, 0x53616a, z + .10 - bottom, 2, 3 + 16 * 4 + 128 * 2 + 1024, 4, 1);
    part('box', 0, -.44, cap + .10, width + .48, .24, depth + 1.46, 0x9a9e9c);
    part('box', 0, front - 1.12, cap + .03, width + .45, .25, .17, 0x1d3846);
    if (decorate && distance < (tier ? 235 : 211)) {
      part('box', 0, front - 1.21, cap + .04, width + .25, .074, .07, 0xf0bf52);
      for (let i = -8; i <= 8; i++) {
        const along = (width - .28) * i / 16;
        part('box', along, front + .064, z + 1.77, .22, 3.42, .17, 0xbcc2bb);
        part('box', along, front - .42, cap - .17, .21, .31, 1.4, 0x364854);
      }
      for (const i of [-3, -1, 1, 3]) {
        const entry = i * (width - .28) / 8;
        part('box', entry, front - .56, cap - .61, 4.7, .31, 1.34, 0x15354a);
        part('box', entry, front - 1.24, cap - .61, 3.9, .086, .035, 0xffc25c);
      }
    }
    return 3;
  }
  if (kind === 10) {
    // 圆罐立在矩形基础上，基础与导入的碰撞轮廓相接。
    add('box', px, py, (z + 0.36 + bottom) * 0.5, width, z + 0.36 - bottom, depth, a, 0x9d9b90);
    const diameter = span * 0.88,
      count = clamp(Math.floor(length / diameter), 1, 6);
    const h = storedLevels ? 0.33 + 3.05 * levels : clamp(diameter * 1.04, 4.5, 17);
    const access = plot.street || (distance < 185 && ground.roads.nearest(px, py, 90));
    for (let i = 0; i < count; i++) {
      const along = ((i + 0.5) * length) / count - length / 2;
      part('tank', along, 0, z + 0.33, diameter, h, diameter, 0x9ba7a3);
      if (!decorate || (!near && (!tier || distance > 180))) continue;
      const cx = px + along * rc,
        cy = py + along * rs;
      const face = access ? Math.atan2(access.y - cy, access.x - cx) : a;
      const nx = Math.cos(face),
        ny = Math.sin(face),
        tx = -ny,
        ty = nx;
      const radial = diameter * 0.5,
        base = z + 0.33,
        walk = base + 0.91 * h;
      function steel(t, out, level, w, height, d, color) {
        add(
          'box',
          cx + nx * (radial + out) + tx * t,
          cy + ny * (radial + out) + ty * t,
          level,
          w,
          height,
          d,
          face + Math.PI / 2,
          color,
        );
      }
      for (const side of [-1, 1])
        steel(side * 0.24, 0.18, (base + walk + 0.73) / 2, 0.055, walk - base + 0.73, 0.061, 0x778680);
      const rungs = Math.ceil((walk - base) / 0.37);
      for (let j = 1; j < rungs; j++)
        steel(0, 0.18, base + (j * (walk - base)) / rungs, 0.51, 0.044, 0.049, 0xa2ada7);
      for (const y of [base + 0.95, walk - 0.4]) steel(0, 0.06, y, 0.55, 0.1, 0.2, 0x7c8681);
      steel(0, 0.18, walk + 0.7, 0.51, 0.05, 0.05, 0xb7bfba);
      steel(-0.86, -0.06, base + 0.7, 0.53, 0.73, 0.13, 0x6c7871);
    }
    return kind;
  }

  const lateral = front % 2 === 1,
    sign = front < 2 ? 1 : -1;
  const frontSpan = lateral ? depth : width,
    halfLength = (lateral ? width : depth) / 2;
  if (shop && street && primary && distance < 238) {
    // 朝街立面的外法线：局部 x 为 (cos, sin)，z 为 (sin, -cos)。
    const nx = lateral ? cos * sign : sin * sign, ny = lateral ? sin * sign : -cos * sign;
    shopDetail(shop, { x: px + nx * halfLength, y: py + ny * halfLength, nx, ny, wide: frontSpan, z }, seed, add);
  }
  const units =
    kind === 11
      ? clamp(Math.round(frontSpan / 6.8), 1, 8)
      : kind === 5 || kind === 6 || kind === 7
        ? clamp(Math.floor(frontSpan / (kind === 7 ? 3.9 : 7.8)), 1, 6)
        : 1;
  let storyHeight = 2.78 + 0.067 * (seed % 4);
  if (kind === 15) storyHeight = 1.75;
  else if (kind === 5) storyHeight = clamp(parentSpan * 0.2 + 2.65, 4.6, 7.1);
  else if (farm) storyHeight = clamp(parentSpan * 0.25 + 1.45, 3.3, 5.4);
  else if (floorHeights[kind]) storyHeight = floorHeights[kind];
  // 弧顶铁皮谷仓：矮墙，拱顶很高。
  if (farm && roof === 'barrel') storyHeight = 1.9;
  const height = levels * storyHeight + 0.22,
    top = z + height;
  const pitch = kind === 15 ? 0.6 : where === 'old' && home ? 0.42 + 0.03 * (seed % 4) : (roofPitches[kind] ?? 0.28 + 0.032 * (seed % 5));
  const rise =
    roof === 'flat'
      ? 0.38
      : roof === 'mono'
        ? clamp(span * 0.135, 0.38, 2.2)
        : roof === 'barrel' && farm
          ? Math.min(5.6, span * 0.5)
          : Math.min(kind === 8 ? 7.2 : utility ? 5.5 : 4.9, span * pitch);
  // 较大的公寓留天台和退台，底层仍完整覆盖原占地。
  const setback =
    roof === 'flat' &&
    kind === 2 &&
    levels > 2 &&
    !splitWing &&
    span > 9 &&
    area > 320 &&
    seed % 3 !== 1 &&
    ctx.spareWall !== false;
  const shoulder = setback ? top - storyHeight : top;
  wall(
    px,
    py,
    bottom,
    shoulder,
    width,
    depth,
    a,
    tint,
    z + 0.19 - bottom,
    primary ? front : -1,
    look.code,
    units,
    setback ? levels - 1 : levels, grades,
  );
  const overhang = kind === 3 || kind === 4 ? 0.28 : kind === 7 ? 0.25 : utility ? 0.45 : 0.52;

  if (kind === 9) {
    const bays = clamp(Math.round(span / 6), 1, 8),
      coverWidth = span / bays;
    for (let j = 0; j < bays; j++)
      part(
        'glass',
        0,
        (j + 0.5) * coverWidth - span / 2,
        top,
        length + 0.15,
        coverWidth * 0.28,
        coverWidth + 0.03,
        0xb5c3bd,
      );
  } else if (kind === 5 && roof === 'utility' && span > 17 && !sourceRoof) {
    const bays = clamp(Math.round(span / 12), 2, 4),
      coverWidth = span / bays;
    for (let j = 0; j < bays; j++)
      part(
        'utility',
        0,
        (j + 0.5) * coverWidth - span / 2,
        top,
        length + 0.4,
        coverWidth * 0.22,
        coverWidth + 0.06,
        tint,
      );
  } else {
    part(roof, 0, 0, shoulder, length + overhang, rise, span + overhang, tint);
  }
  if (setback) {
    const sw = width * (width > depth ? 0.84 : 0.76),
      sd = depth * (depth > width ? 0.84 : 0.76);
    wall(px, py, shoulder + 0.12, top, sw, sd, a, tint, 0, -1, look.code, 1, 1);
    part('flat', 0, 0, top, Math.max(sw, sd) + 0.24, 0.24, Math.min(sw, sd) + 0.24, tint);
  }
  // 平屋顶女儿墙的金属压顶和排水立管放在装饰队列，给有碰撞的物件留出名额。
  if (near && primary && !splitWing && roof === 'flat' && length>8 && span>5) {
    const parts = [], metal = 0x525853;
    for (const side of [-1,1]) {
      const along=side*(length/2-.17), across=span/2+.087;
      for (const face of [-1,1]) {
        const x=px+along*rc+face*across*rs, y=py+along*rs-face*across*rc;
        const base=ground.height(x,y)+.09, high=shoulder-.04;
        if (base>=high) continue;
        parts.push(['box',x,y,(base+high)/2,.115,high-base,.117,roofAngle,metal]);
        for (let h=base+.56; h<high; h+=2.7)
          parts.push(['box',x,y,h,.148,.058,.18,roofAngle,0x343839]);
        parts.push(['box',x,y,high-.09,.20,.20,.24,roofAngle,metal]);
      }
      parts.push(['box',px+side*rs*across,py-side*rc*across,shoulder-.056,length+.29,.13,.17,roofAngle,metal]);
      parts.push(['box',px+side*rc*(length/2+.086),py+side*rs*(length/2+.086),shoulder-.056,.17,.13,span+.14,roofAngle,metal]);
    }
    ctx.trim.push(parts);
  }
  if (
    decorate &&
    primary &&
    !splitWing &&
    (home || kind === 2 || kind === 3 || kind === 4 || kind === 12) &&
    (roof === 'roof' || roof === 'hip') &&
    near
  ) {
    const gutterY = top - rise * 0.035,
      edge = (span + overhang) / 2 + 0.045;
    const metal = pipeColors[seed % 3];
    const roadSide = plot.street
      ? Math.sign((plot.street.x - px) * rs - (plot.street.y - py) * rc)
      : seed % 2
        ? 1
        : -1;
    for (const side of [-1, 1]) {
      if (side !== roadSide && !tier) continue;
      part('box', 0, side * edge, gutterY, length + overhang, 0.12, 0.135, metal);
      if (side !== roadSide && distance > 35) continue;
      const end = (seed + Number(side > 0)) % 2 ? 1 : -1;
      const along = end * (length / 2 - 0.31 - (seed % 4) * 0.065);
      const pipe = side * (span / 2 + 0.075),
        pxPipe = px + along * rc + pipe * rs,
        pyPipe = py + along * rs - pipe * rc;
      const foot = ground.height(pxPipe, pyPipe) + 0.16;
      const bend = gutterY - 0.24;
      if (foot >= bend) continue;
      if (!tier) {
        part('box', along, pipe, (gutterY + foot) / 2, .1, gutterY - foot, .1, metal);
        continue;
      }
      part('box', along, side * edge, gutterY - 0.12, 0.104, 0.24, 0.104, metal);
      part('box', along, (side * edge + pipe) / 2, bend, 0.103, 0.11, edge - Math.abs(pipe) + 0.1, metal);
      part('box', along, pipe, (bend + foot) / 2, 0.1, bend - foot, 0.1, metal);
      if (distance < 40) {
        part('box', along, pipe, foot + Math.min(1.25, (bend - foot) * 0.4), 0.125, 0.055, 0.13, 0x515b57);
        part('box', along, pipe + side * 0.075, foot, 0.106, 0.095, 0.25, metal);
      }
    }
  }
  if (kind === 8 && primary && span > 4.5) {
    const tw = clamp(span * 0.38, 1.8, 4.8),
      along = length * 0.5 - tw * 0.57;
    const belfry = top + rise * 0.74,
      crown = top + rise + tw * 0.48;
    part('box', along, 0, (belfry + crown) * 0.5, tw, crown - belfry, tw, 0xe1dfce);
    part('spire', along, 0, crown, tw * 1.14, tw * 2.1, tw * 1.14, tint);
  }
  if (
    tier && home && roof === 'roof' && !splitWing && where === 'old' && rise > 2.5 && length > 6.4 &&
    distance < (tier > 1 ? 330 : 210) && seed % 4 !== 3
  ) dormers();
  // 老虎窗决定屋顶轮廓，使用墙和屋顶批次，不该受五金小件剩余名额的影响。
  if (!decorate) return kind;
  if (kind === 1 || kind === 6) flagpole();
  if ((kind === 2 || kind === 12) && levels > 2 && where !== 'old' && !setback && tier && distance < (tier > 1 ? 330 : 190)) balconies();
  if (primary && distance < (capital ? (tier ? 275 : 211) : tier ? 660 : 280)) {
    if (home && roof === 'roof' && !splitWing && where !== 'old' && span > 6.6 && length > 9.2 && kind === 1 && seed % 5 === 1) {
      const side = seed % 2 ? 1 : -1,
        wing = clamp(length * 0.34, 2.7, 5.8);
      // 横向山墙与主坡相交，谷线由实体交线形成。横翼收在同一底层占地内。
      part(
        'roof',
        -0.14 * length,
        side * span * 0.255,
        top + 0.016,
        span * 0.53 + 0.27,
        rise * 0.76,
        wing,
        tint,
        roofAngle + Math.PI / 2,
      );
    }
    if (home && roof !== 'flat' && roof !== 'mono') {
      const along = length * 0.19,
        across = span * 0.092,
        base = top + rise * (1 - (2 * across) / (span + overhang));
      part('box', along, across, base + 0.38, 0.47, 1.13, 0.59, look.trim ? 0x8e8a80 : tint);
      if (near) part('box', along, across, base + 0.94, 0.59, 0.12, 0.71, 0x515552);
    } else if ([2, 3, 4, 5].includes(kind) && roof === 'flat' && !splitWing && length > 11) {
      const vents = kind === 5 && length > 35 ? 2 : 1;
      for (let i = 0; i < vents; i++) {
        const along = length * (i === 0 ? 0.17 : -0.24),
          unit = clamp(length * 0.13, 1.25, 3.4);
        part('box', along, span * 0.17, top + 0.75, unit, 1.1, 1.53, 0xa8aca1);
        part('box', along, span * 0.17, top + 1.31, unit + 0.12, 0.1, 1.66, 0x767d77);
      }
    }
  }
  // 老虎窗是真的小盒子：正面一扇窗，后身埋进坡里。
  function dormers() {
    const eave = (span + overhang) / 2,
      roofAt = (across) => top + rise * (1 - Math.abs(across) / eave);
    const count = length > 13 ? 3 : length > 9 ? 2 : 1,
      out = span * 0.36,
      base = roofAt(out),
      head = Math.min(base + 1.52, top + rise - 0.42);
    if (head - base < 1.1) return;
    const back = Math.max(0.05, eave * (1 - (head + 0.3 - top) / rise));
    const sides = plot.street
      ? [Math.sign((plot.street.x - px) * rs - (plot.street.y - py) * rc) || 1]
      : [-1, 1];
    for (const side of sides)
      for (let i = 0; i < count; i++) {
        const along = length * ((i + 0.5) / count - 0.5) + (count === 1 ? -length * 0.09 : 0),
          middle = (side * (out + back)) / 2;
        wall(
          px + along * rc + middle * rs,
          py + along * rs - middle * rc,
          base - 0.12,
          head,
          1.62,
          out - back,
          roofAngle,
          tint,
          0.12,
          -1,
          13 + 16 * look.clad + 1024 * (look.code >> 10),
          1,
          1,
        );
        part('roof', along, middle + side * 0.12, head, out - back + 0.3, 0.62, 1.92, tint, roofAngle + Math.PI / 2);
      }
  }
  // 阳台只挂在不临街的长边。
  function balconies() {
    const long = width >= depth ? width : depth,
      bays = Math.max(1, Math.floor(long / 7.4)),
      side = plot.street
        ? -(Math.sign((plot.street.x - px) * rs - (plot.street.y - py) * rc) || 1)
        : seed % 2 ? 1 : -1;
    if (long < 10) return;
    for (let j = 0; j < bays; j++)
      for (let k = 1; k < levels; k++)
        part('box', long * ((j + 0.5) / bays - 0.5) + 1.2, side * (span / 2 + 0.56), z + k * storyHeight + 0.42,
          3.1, 1.16, 1.12, seed % 3 ? 0xcfccc2 : tint);
  }
  function flagpole() {
    if (where !== 'farm' || !primary || seed % 3 || distance > 300) return;
    const u = width / 2 + 3.6, x = px + u * cos, y = py + u * sin;
    if (ground.roads.nearest(x, y, 6) || raced(x, y, .05) ||
        ctx.parking?.some(v => (v.x - x) ** 2 + (v.y - y) ** 2 < v.radius ** 2)) return;
    const h = ground.height(x, y);
    if (add('box', x, y, h + 3.6, 0.09, 7.4, 0.09, a, 0xd9dad4))
      ctx.street?.push({ x, y, r: .045, bottom: h - .1, top: h + 7.3, material: 'rail' });
    add('box', x, y, h + 7.36, 0.17, 0.13, 0.17, a, 0xb79a4a);
  }
  if (!street && (!near || !garden)) return kind;
  if ((!near && (!tier || distance > 220)) || ![1, 2, 3, 4, 5, 6, 11, 12].includes(kind)) return kind;
  const clearance = street ? normalDistance - halfLength - street.s.half : path;
  if (street && clearance < 1.65) return kind;
  const nx = sign * (lateral ? cos : sin),
    ny = sign * (lateral ? sin : -cos);
  const tx = lateral ? sin : cos,
    ty = lateral ? -cos : sin;
  let put = add;
  function beginYard() {
    const parts = [];
    ctx.yard.push(parts);
    put = (...args) => parts.push(args);
  }
  function frontage(offset, out, h, w, hgt, d, tint) {
    return put(
      'box',
      px + nx * (halfLength + out) + tx * offset,
      py + ny * (halfLength + out) + ty * offset,
      h,
      lateral ? d : w,
      hgt,
      lateral ? w : d,
      a,
      tint,
    );
  }
  // 门前踏步、雨棚支柱和平台要穿入整平后的路床，门槛才和街道真正相接。
  function floorAt(offset, out) {
    return ground.height(
      px + nx * (halfLength + out) + tx * offset,
      py + ny * (halfLength + out) + ty * offset,
    );
  }
  function offRoad(offset, out, width) {
    // 预留车位从场景构建开始就生效，不等车模下载后再挪院栏。
    if (ctx.parking?.some(v => {
      const x = v.x - px, y = v.y - py;
      const along = Math.max(0, Math.abs(x * tx + y * ty - offset) - width / 2);
      return along ** 2 + (x * nx + y * ny - halfLength - out) ** 2 < v.radius ** 2;
    })) return false;
    for (const u of [offset - width * 0.5, offset, offset + width * 0.5]) {
      const x = px + nx * (halfLength + out) + tx * u, y = py + ny * (halfLength + out) + ty * u;
      if (raced(x, y, .1)) return false;
      const hit = ground.roadHit(x, y, 12, {});
      if (hit && !hit.s.edge.attr[4] &&
          (hit.d < hit.s.half + .28 || junctionClearance(ground.roads, hit.s, x, y) < .1)) return false;
    }
    return true;
  }
  function grounded(offset, out, top, w, d, tint, material) {
    const lowest = Math.min(
      floorAt(offset - w * 0.5, out - d * 0.5),
      floorAt(offset + w * 0.5, out - d * 0.5),
      floorAt(offset - w * 0.5, out + d * 0.5),
      floorAt(offset + w * 0.5, out + d * 0.5),
    );
    if (top <= lowest + 0.015) return;
    const groundY = lowest - 0.13;
    if (!frontage(offset, out, (groundY + top) * .5, w, top - groundY, d, tint) || !material || top - lowest < .35) return;
    const x = px + nx * (halfLength + out) + tx * offset, y = py + ny * (halfLength + out) + ty * offset;
    if (material === 'concrete') ctx.street?.push({ x, y, w: lateral ? d : w, d: lateral ? w : d, a, bottom: groundY, top });
    else ctx.street?.push({ x, y, r: w / 2, bottom: groundY, top, material });
  }
  function clearYard(end, width) {
    if (!offRoad(0, end, width)) return false;
    const x = px + nx * halfLength, y = py + ny * halfLength;
    for (const b of houses(x + nx * end * .5, y + ny * end * .5, 20)) {
      if (b === row) continue;
      const u = b[0] - x, v = b[1] - y;
      const along = u * nx + v * ny, across = Math.abs(u * tx + v * ty);
      const r = Math.hypot(b[2], b[3]) * .46;
      if (along > 0 && along - r < end && across < r + width * .5) return false;
    }
    return true;
  }
  // 沿门廊法线接到人行道或院口硬地。隔了另一户、陡坡或路口就不铺。
  function frontWalk(start) {
    if (!near || !tier || kind !== 1 || splitWing) return 0;
    let end = path;
    if (street) {
      if (!street.s.edge.street || clearance < 6 || clearance > 17) return 0;
      const cosine = normalDistance / street.d;
      if (cosine < .93) return 0;
      end = (street.d - street.s.half - 1.42) / cosine - halfLength;
    }
    const width = 1.38;
    if (end - start < 1.5 || !clearYard(end, width)) return 0;
    const x = px + nx * halfLength, y = py + ny * halfLength;
    const target = ground.contact(x + nx * end, y + ny * end);
    if (street && (!target.sidewalk || target.nearest.s.edge !== street.s.edge)) return 0;
    const curb = street ? target.h - floorAt(0, end) : 0;
    if (curb < -.09 || curb > .60) return 0;
    const steps = clamp(Math.round(curb / .16), 0, 3);
    const run = end - .32 * steps - start;
    if (run < 1.2) return 0;
    const count = Math.ceil(run / 1.52), stride = run / count;
    const levels = [floorAt(0, start) + .035];
    for (let i = 1; i <= count; i++) {
      const x = start + stride * i;
      const h = i === count && street ? target.h - steps * .16 : floorAt(0, x) + .035;
      if (Math.abs(h - levels[i - 1]) > .20 * stride) return 0;
      for (const side of [-.5, .5]) {
        const gap = h - floorAt(width * side, x);
        if (gap < -.065 || gap > .16) return 0;
      }
      levels.push(h);
    }
    if (street && where !== 'old') beginYard();
    for (let i = 0; i < count;) {
      // 平顺地段连铺，几何分段只留在实际变坡处。
      let j = i + 1;
      if (where !== 'old' && j < count && Math.abs(levels[j] - (levels[i] + levels[j + 1]) * .5) < .023) j++;
      const span = (j - i) * stride;
      const rise = levels[j] - levels[i], angle = Math.atan2(rise, span);
      const center = start + (i + j) * .5 * stride + .12 * Math.sin(angle);
      put('box', x + nx * center, y + ny * center, (levels[i] + levels[j]) / 2 - .12 * Math.cos(angle),
        width, .24, Math.hypot(span, rise) - .018, -Math.atan2(nx, ny),
        (seed + i) % 3 ? 0x99998f : 0xa6a59b, angle);
      i = j;
    }
    for (let i = 0; i < steps; i++)
      grounded(0, end - .16 - i * .32, target.h - i * .16, width + .04, .33, 0x979789);
    put = add;
    return where === 'old' ? end : 0;
  }
  // 轻件随门廊成组入队，不挤占有碰撞的栏柱，也不挡入户路和预留车位。
  if (near && tier && kind === 1 && !splitWing && frontSpan > 5.4) {
    const parts = [];
    put = (...args) => parts.push(args);
    const side = seed % 2 ? 1 : -1;
    if (seed % 5 !== 2 && offRoad(side*1.31, .28, .41)) {
      const u = side*1.31, h = z + 1.34;
      frontage(u, .096, h, .357, .428, .185, seed % 3 ? 0x39484a : 0x80423a);
      frontage(u, .106, h+.21, .39, .043, .228, 0x272e2f);
      frontage(u, .192, h+.087, .274, .045, .025, 0x191d1b);
      frontage(u, .192, h-.047, .165, .049, .018, 0xd5cdb8);
    }
    if (seed % 4 === 1 && frontSpan > 8 && clearance > 6 && clearYard(3.4, frontSpan)) {
      const u = 1.62-frontSpan*.5, out = 2.86;
      const left = floorAt(u-.94,out), right = floorAt(u+.94,out);
      const h = (left+right)*.5+1.53;
      if (Math.abs(left-right)<.25 && offRoad(u,out,2.06)) {
        for (const end of [-1,1]) {
          const base = end<0 ? left : right;
          frontage(u+end*.94,out,(base+h)/2-.05,.048,h-base+.10,.048,0x747975);
          frontage(u+end*.94,out,h,.054,.05,.75,0x747975);
        }
        for (const line of [-.29,0,.29]) frontage(u,out+line,h,1.9,.015,.016,0x686f6b);
        frontage(u-.42,out+.29,h-.32,.59,.658,.045,0xb8b6ad);
        frontage(u+.29,out,h-.24,.48,.495,.041,0x627783);
      }
    }
    if (parts.length) ctx.trim.push(parts);
    put = add;
  }
  if (garden) {
    const rise = z + .22 - floorAt(0, 1.35);
    const steps = clamp(Math.round(rise / .17), 1, 5);
    const end = .88 + .32 * (steps - 1);
    if (!clearYard(end, 2.18)) return kind;
    beginYard();
    grounded(0, .41, z + .22, 2.06, .96, 0x97958c);
    for (let i = 1; i < steps; i++)
      grounded(0, .73 + i * .32, z + .22 - rise * i / steps, 2.10, .34, 0xa6a398);
    frontage(0, .52, z + 2.57, 2.18, .22, 1.16, seed % 3 ? 0x435655 : 0x703c33);
    if (path) frontWalk(end);
    return kind;
  }
  let walkway = 0;
  if (home || kind === 2) {
    const entrances = kind === 11 ? units : 1;
    for (let j = 0; j < entrances; j++) {
      const offset = frontSpan * ((j + 0.5) / entrances - 0.5);
      if (!offRoad(offset, 1.55, 1.76)) continue;
      grounded(offset, 0.39, z + 0.22, 1.58, 0.89, 0xaca99e);
      const steps = clamp(
        Math.ceil((z + 0.22 - floorAt(offset, 1.1)) / 0.175),
        1,
        Math.min(6, Math.max(1, Math.floor((clearance - 1.1) / 0.32))),
      );
      for (let k = 1; k <= steps && (k < 3 || offRoad(offset, 0.9 + k * 0.32, 1.72)); k++)
        grounded(offset, 0.72 + 0.32 * k, z + 0.22 - k * 0.16, 1.72, 0.34, 0x95968c);
      if (entrances === 1) walkway = frontWalk(.85 + .32 * steps);
      if (clearance > 2.45 && (kind !== 1 || seed % 4 !== 1)) {
        const porchWidth = kind === 2 ? 2.8 : 1.94,
          porchZ = z + 2.42;
        frontage(offset, 0.57, porchZ, porchWidth, 0.19, 1.22, 0x747973);
        if (tier)
          for (const s of [-1, 1])
            grounded(offset + s * (porchWidth * 0.5 - 0.13), 0.99, porchZ - 0.08, 0.094, 0.1, 0xc0c2b4, 'post');
      }
    }
  } else if (kind === 3 || kind === 4 || kind === 12) {
    const canopy = clamp(frontSpan * 0.45, 3.5, 8.2),
      protrude = Math.min(2.1, clearance - 1);
    if (!offRoad(0, Math.max(protrude, 1.46), canopy)) return kind;
    frontage(0, protrude * 0.5, z + 3.02, canopy, 0.21, protrude, 0x78898a);
    grounded(0, 0.56, z + 0.22, canopy * 0.79, 1.14, 0xb2b1a7);
    grounded(0, 1.28, z + 0.08, canopy * 0.74, 0.34, 0x9b9f95);
    if (protrude > 1.2)
      for (const s of [-1, 1])
        grounded(s * (canopy * 0.5 - 0.2), protrude - 0.17, z + 2.98, 0.14, 0.14, 0x808a88, 'rail');
  } else if (kind === 5 && clearance > 4.2 && frontSpan > 11 && tier) {
    const breadth = frontSpan / units,
      dock = clamp(breadth * 0.65, 2.8, 4.7);
    for (let j = 0; j < units; j++) {
      const u = frontSpan * ((j + 0.5) / units - 0.5);
      if (!offRoad(u, 1.61, dock)) continue;
      grounded(u, 0.74, z + 0.77, dock, 1.54, 0x858982, 'concrete');
      for (const s of [-1, 1])
        frontage(u + s * (dock * 0.5 - 0.24), 1.53, z + 0.63, 0.29, 0.27, 0.1, 0x3f4543);
    }
    const man = frontSpan * 0.5 - 1.05;
    frontage(man, 0.026, z + 1.22, 1.12, 2.11, 0.072, 0x626d6a);
    frontage(man, 0.074, z + 1.21, 0.93, 1.96, 0.035, 0x8a9792);
    frontage(man - 0.32, 0.104, z + 1.12, 0.13, 0.045, 0.054, 0x474e4a);
    grounded(man, 0.34, z + 0.22, 1.24, 0.7, 0x989c91);
    for (let k = 0; k < 4; k++)
      frontage(-frontSpan * 0.5 + 1.2, 0.065, z + height * 0.72 + k * 0.13, 1.52, 0.075, 0.12, 0x656e6b);
  }
  if (
    home &&
    tier &&
    clearance > 4.1 &&
    frontSpan > 6 &&
    seed % 3 !== 0 &&
    near
  ) {
    const out = walkway ? Math.min(walkway - .9, 11) : Math.min(4, clearance - 1.5);
    for (let j = 0; j < units; j++)
      for (const s of [-1, 1]) {
        const middle = frontSpan * ((j + 0.5) / units - 0.5);
        const gate = middle + s * 1.03,
          far = middle + s * ((frontSpan / units) * 0.45),
          rail = Math.abs(far - gate), center = (gate + far) * .5;
        if (rail < .5 || !offRoad(center, out, rail)) continue;
        const low = floorAt(gate, out), high = floorAt(far, out);
        if (Math.abs(high - low) > rail * .21) continue;
        const posts = Math.ceil(rail / 1.82);
        for (let k = 0; k <= posts; k++) {
          const u = gate + ((far - gate) * k) / posts;
          const top = low + .86 + (high - low) * k / posts, base = floorAt(u, out) - .1;
          if (top > base) frontage(u, out, (top + base) / 2, .094, top - base, .094, 0xa4a698);
        }
        const x = px + nx * (halfLength + out), y = py + ny * (halfLength + out);
        for (const h of [.31, .61]) {
          if (!add('box', x + tx * center, y + ty * center,
            (low + high) / 2 + h, .061, .106, Math.hypot(rail, high - low),
            -Math.atan2(tx * s, ty * s), 0xa9ad9f, Math.atan2(high - low, rail))) break;
          if (h === .31) ctx.street?.push({
            x: x + tx * gate, y: y + ty * gate, bx: x + tx * far, by: y + ty * far,
            bottom: Math.min(low, high) - .1, top: Math.max(low, high) + .86,
          });
        }
        if (walkway && s > 0) {
          const enamel = seed % 2 ? 0x884637 : 0x354e57;
          frontage(gate, out + .12, low + .8, .44, .29, .17, enamel);
          frontage(gate, out + .13, low + .96, .47, .043, .22, 0x53595a);
          frontage(gate, out + .21, low + .865, .32, .035, .018, 0x282f31);
        }
      }
  }
  return kind;
}
