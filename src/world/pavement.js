import { tunnelSpan } from './road-tunnel.js';
import { detailInner } from './grid.js';
import { roadSample } from './ground.js';
import { advice } from './advice.js';
import { driverGuide, weatherScale } from '../drive/guide.js';
import * as T from 'three';
import { pavementGLSL } from './pavement-material.js';
import { roadDirection, roundabouts } from './directions.js';
import { foot } from './roads.js';
import { roadArcs, arcFrame, addArcRows } from './road-arc.js';
import { localFords } from './objects.js';
import { junctionEnd, junctionGuide, drawJunction, trimJunctions } from './road-junction.js';
import { profiledRoad, roadJoinNormal, roadSurfaceHeight, vergeHeight } from './road-section.js';

// 一号路有不少路段不画边线；弯道和坡顶的中心虚线加密。返回值直接当材料号的小数部分。
function paintCode(s) {
  const edge = s.edge, segs = edge.segs;
  const a = segs[Math.max(0, s.i - 3)], b = segs[Math.min(segs.length - 1, s.i + 3)];
  const turn = Math.abs(Math.atan2(a.dx * b.dy - a.dy * b.dx, a.dx * b.dx + a.dy * b.dy));
  const curve = turn / Math.max(60, b.along + b.len - a.along) > 1 / 420;
  // 分幅干线的每段都保留白边。OSM 在每个匝道处分割，不能在那里重新抽签。
  const divided = edge.attr[3] >= 2 && (edge.attr[6] === 'trunk' || edge.attr[6] === 'primary') &&
    roadDirection(edge.id) !== 0 && !roundabouts.has(edge.id);
  const bare = !divided && (Math.imul(edge.id, 2654435761) >>> 0) / 4294967296 < (edge.attr[0] === '1' ? .45 : .72);
  return (bare ? .04 : 0) + (curve ? .08 : 0);
}

// 两套缓冲轮换，取消一轮生成时仍可继续绘制已发布的道路。
// 地图原点每次移动 256 米。只平移上一份 Float32 会把旧原点的舍入误差带进近景。
// 每个顶点额外保留 x、z 两个小整数，补足局部坐标舍去的小数。最大复用距离不足 4 km。
const unit = 2 ** 27;
const uncertainty = 2 / unit;
function stream(Type, width, precise = false) {
  const page = 8192;
  let data = new Type(page), low = precise ? new Int16Array(Math.ceil(page / 3) * 2) : null;
  function resized(source, capacity, used) {
    const ArrayType = source.constructor;
    if (source.buffer.transferToFixedLength)
      return new ArrayType(source.buffer.transferToFixedLength(capacity * ArrayType.BYTES_PER_ELEMENT));
    const next = new ArrayType(capacity);
    next.set(source.subarray(0, used));
    return next;
  }
  function resize(capacity, used) {
    data = resized(data, capacity, used);
    if (low) low = resized(low, Math.ceil(capacity / 3) * 2, used / 3 * 2);
  }
  function reserve(start, count) {
    if (start + count > data.length)
      resize(Math.max(Math.ceil((start + count) / page)*page, data.length + Math.ceil(data.length / (4*page))*page), start);
  }
  return {
    length: 0,
    prepare(previous) {
      if (previous <= data.length) return false;
      resize(Math.ceil(previous * 1.06 / page) * page, 0);
      return true;
    },
    get data() { return data; },
    get low() { return low; },
    push: width === 3 ? function (a, b, c) {
      const k = this.length;
      if (k + 3 > data.length) reserve(k, 3);
      data[k] = a; data[k+1] = b; data[k+2] = c;
      if (low) {
        low[k/3*2] = (a - data[k]) * unit;
        low[k/3*2+1] = (c - data[k+2]) * unit;
      }
      this.length = k + 3;
    } : function (a, b, c, d, e, f) {
      const k = this.length, n = arguments.length;
      if (k + n > data.length) reserve(k, n);
      if (n === 6) {
        data[k]=a; data[k+1]=b; data[k+2]=c;
        data[k+3]=d; data[k+4]=e; data[k+5]=f;
      } else for (let i=0; i<n; i++) data[k+i] = arguments[i];
      this.length = k + n;
    },
    append(previous, from, count, delta) {
      reserve(this.length, count);
      const a = previous.data, start = this.length;
      if (delta) for (let i = 0; i < count; i++) data[start + i] = a[from + i] + delta;
      else if (count < 192) for (let i = 0; i < count; i++) data[start + i] = a[from + i];
      else data.set(a.subarray(from, from + count), start);
      this.length += count;
    },
    move(previous, from, count, dx, dz) {
      if (this.length + count > data.length) reserve(this.length, count);
      const a = previous.data, r = previous.low;
      for (let i = from, j = this.length, u = from / 3 * 2, v = this.length / 3 * 2; i < from + count; i += 3, j += 3, u += 2, v += 2) {
        const x = dx ? a[i] + dx + r[u] / unit : a[i];
        const z = dz ? a[i+2] + dz + r[u+1] / unit : a[i+2];
        // 跨过单精度舍入中线就重新生成本段。失败只写入备用空间，游标不前进。
        if ((dx && Math.fround(x - uncertainty) !== Math.fround(x + uncertainty)) ||
            (dz && Math.fround(z - uncertainty) !== Math.fround(z + uncertainty))) return false;
        data[j] = x; data[j+1] = a[i+1]; data[j+2] = z;
        low[v] = dx ? (x - data[j]) * unit : r[u];
        low[v+1] = dz ? (z - data[j+2]) * unit : r[u+1];
      }
      this.length += count;
      return true;
    },
    trim() {
      // 离开密集街区后，只收缩即将发布的后台缓冲，避免来回穿过边界时反复分配。
      const capacity = Math.max(page, Math.ceil(this.length * 1.04 / page) * page);
      if (data.length <= capacity * 1.15 + page) return false;
      resize(capacity, this.length);
      return true;
    },
    attribute() {
      return new T.BufferAttribute(data.subarray(0, this.length), width);
    },
  };
}

// 同一小段路可能在起点分成两半，也可能折返。保留每个方向和起止里程，
// 多圈赛只画一圈，后续圈沿同一条带按里程取模。
function guidePaths(route) {
  if (!route || route.parts.length === route.segments.size) return route?.segments;
  const paths = new Map();
  for (const p of route.parts) {
    if (route.lapLength && p.start >= route.lapLength - .0001) break;
    const other = paths.get(p.s);
    if (!other) paths.set(p.s, p);
    else if (Array.isArray(other)) other.push(p);
    else paths.set(p.s, [other, p]);
  }
  return paths;
}

// 隧道内壁的拱形断面：横向按半宽，纵向是米。
const arch = [[-1, 0], [-1, 2.3], [-.93, 3.35], [-.75, 4.15], [-.45, 4.72], [0, 4.92], [.45, 4.72], [.75, 4.15], [.93, 3.35], [1, 2.3], [1, 0]];

// 横断面的外两条带是路肩，纵坐标以米累计，虚线不会跟随浮动原点移动。
export function pavement(scene, world, jobs, climate) {
  // 引道末段的纵坡还会采样桥隧另一头的高程。长直引道够远时，短桥也可能越过地形混合线。
  const spansAt = new Set();
  for (const e of world.roads.edges || []) {
    if (!(e.attr[4] || e.attr[5])) continue;
    spansAt.add(e.a); spansAt.add(e.b);
  }
  const uniforms = {
    ...climate.u,

    car: { value: new T.Vector3() },
    routeAt: { value: 0 },
    routeLength: { value: 0 },
    routeSpeed: { value: 0 },
    routeScale: { value: 1 },
    lapLength: { value: 0 },
    origin: { value: new T.Vector2() },
  };
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3,
    vertexShader: `attribute vec3 section;varying vec3 roadData;varying vec3 local;
      void main(){roadData=section;local=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(local,1.);}`,
    fragmentShader: pavementGLSL,
  });
  const mesh = new T.Mesh(new T.BufferGeometry(), material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  let navigation = null, guide = null, paths;
  let tag = '',
    sequence = 0,
    anchor = [0, 0];
  const buffers = Array.from({ length: 2 }, () => [
    stream(Float32Array, 3, true),
    stream(Float32Array, 3),
    stream(Uint32Array, 1),
    stream(Uint32Array, 1),
  ]);
  const ground = roadSample(world, world.geo.focusX, world.geo.focusY);
  let staging = 0, last, requestedSpring, routeVersion = 0;
  let active = null, pending = null;
  function* follow(request, id) {
    while (request && id === sequence) {
      if (request.version !== world.geo.version || request.spring !== world.spring) return;
      active = request;
      yield* build(request.cx, request.cy, id, request.focusX, request.focusY);
      if (id !== sequence) return;
      request = pending;
      active = pending = null;
      if (request && request.tier !== climate.u.detailLevel.value) return;
    }
  }
  function* build(x, y, id, focusX, focusY) {
    if (id !== sequence) return;
    const [positions, section, indices, ranges] = buffers[staging];
    positions.length = section.length = indices.length = ranges.length = 0;
    const table = new Map();
    const version = world.geo.version, spring = world.spring, tier = climate.u.detailLevel.value;
    const old = last && last.version === version && last.spring === spring ? last : null;
    const previous = buffers[1-staging];
    const dx = anchor[0] - x, dz = y - anchor[1];
    let copied = 0;
    if (old && Math.max(Math.abs(dx), Math.abs(dz)) <= 512) {
      for (let i = 0; i < previous.length; i++) if (buffers[staging][i].prepare(previous[i].length)) yield;
    }
    const records = previous[3].data;
    // 每段只记录两个起点、两个长度和断面种类，顶点和三角形直接读前一批已发布的缓冲。
    function remember(key, p, i, kind) {
      table.set(key, ranges.length+1);
      ranges.push(kind, p, i, positions.length - p, indices.length - i);
    }
    function reuse(at) {
      const p = records[at], i = records[at+1], n = records[at+2], count = records[at+3];
      const base = positions.length;
      if (!positions.move(previous[0], p, n, dx, dz)) return false;
      section.append(previous[1], p, n);
      indices.append(previous[2], i, count, (base - p) / 3);
      return true;
    }
    const profile = {}, adjacent = {};
    const offsets = new Float64Array(10);
    const rows = [], heights = [], guideRows = [], frame = {};
    const capital = Math.hypot(x - 358000, y - 407500) < 5900;
    const reach = capital && tier < .5 ? 1250 : 2320;
    // 256 米格对角半径为 181 米。再留出至少 67 米，避免在车边切走路口和人行道。
    const detailReach = capital ? (tier < .5 ? 248 : 260) : (tier < .5 ? 280 : 520);
    // 长直段虽然在窗口内，远端可能已经进入 3 km 外的地形混合带。
    // 整次构建使用同一采样中心，避免读到上一格的纵断面。
    ground.geo.focusX = focusX;
    ground.geo.focusY = focusY;
    for (const p of ground.profiles) p.version = -1;
    for (const p of ground.crossProfiles) p.version = -1;
    // 额外留给两端路口、沟坡和纵断面插值。
    const safe = detailInner - Math.max(Math.abs(x - focusX), Math.abs(y - focusY)) - 160;
    function addNode(node, distance, local) {
      if (table.has(node)) return;
      // 段端距路口不足 41 米。多留 48 米，精细路口和人行道始终按新窗口计算。
      const far = local && distance > detailReach + 48 && !spansAt.has(node);
      const item = far && old?.table.get(node);
      const p = positions.length, i = indices.length;
      if (!item || !reuse(item)) drawJunction(ground,node,x,y,detailReach,positions,section,indices);
      if (far) remember(node, p, i, 0);
      else table.set(node, 0);
    }
    trimJunctions(ground.roads,x,y,reach,detailReach);
    for (const s of ground.roads.segments(x, y, reach)) {
      if (id !== sequence) return;
      const distance = foot(s, x, y).d;
      if (distance > reach) continue;
      const e = s.edge, attr = e.attr;
      const shaped = profiledRoad(s);
      const path = distance < 486 ? paths?.get(s) : null;
      const nearRange = tier < .5 ? 245 : tier < 1.5 ? 270 : 325;
      const nearBank = distance < nearRange;
      const drawBank = distance < 185 + (tier < .5 ? 460 : tier < 1.5 ? 620 : 800);
      const raisedWalk = s.edge.street && (!capital || distance < detailReach);
      const local = distance + s.len < safe;
      // 靠近路肩的混合带随观察位置变化。两端都落在最高精度内时，中间各截面才可复用。
      const blend = shaped && nearBank && (Math.hypot(s.x-x,s.y-y) > nearRange-72 ||
        Math.hypot(s.x+s.dx-x,s.y+s.dy-y) > nearRange-72);
      const cacheable = local && !blend && !attr[4] && !attr[5] && !spansAt.has(e.a) && !spansAt.has(e.b);
      // 低八位记录坡度误差档、步长、沟坡列数、人行道和导航。高两位标记两端路口。
      const kind = (distance < 350 ? 0 : distance < 800 ? 1 : 2)
        + (capital && distance > 420 ? 4 : 0) + (drawBank && shaped ? 8 : 0) + (raisedWalk ? 16 : 0)
        + (nearBank && shaped ? 32 : 0) + (distance < 220 && shaped ? 64 : 0) + (path ? 128 : 0);
      const prior = cacheable && old && (!path || old.routeVersion === routeVersion) && old.table.get(s);
      if (prior && (records[prior-1] & 255) === kind) {
        const code = records[prior - 1];
        if (code & 256) addNode(e.a, distance, local);
        if (code & 512) addNode(e.b, distance, local);
        const p = positions.length, i = indices.length;
        if (reuse(prior)) {
          remember(s, p, i, code);
          // 一条长上坡可能包含几百个顶点。长段后尽早让出，短段仍按批复制。
          if ((++copied & 7) === 0 || positions.length - p > 1500) yield;
          continue;
        }
      }
      const ux = s.dx / s.len, uy = s.dy / s.len;
      const left = [-uy, ux];
      const approachA=s.along<41 ? junctionEnd(ground.roads,e,1) : null;
      const approachB=e.length-s.along-s.len<41 ? junctionEnd(ground.roads,e,-1) : null;
      if (approachA?.cut) addNode(e.a, distance, local);
      if (approachB?.cut) addNode(e.b, distance, local);
      const p0 = positions.length, i0 = indices.length;
      const lowT=Math.max(0,((approachA?.cut||0)-s.along)/s.len);
      // 段长为单精度。末端不足一毫米的舍入差不能算作路口裁剪，否则弯道会丢掉斜截面。
      const highT = !approachB?.cut ? 1 : Math.min(1,(e.length-approachB.cut-s.along)/s.len);
      const n = Math.ceil(s.len / (capital && distance > 420 ? 32 : 16)) * (shaped && distance < 220 ? 2 : 1);
      const arcs = roadArcs(ground.roads, s);
      rows.length = heights.length = 0;
      if (highT > lowT) {
        rows.push(lowT);
        let t0 = lowT, h0 = ground.roadHeight(s, t0);
        const error = distance < 350 ? .018 : distance < 800 ? .055 : .13;
        for (let j = Math.floor(lowT * n) + 1; j <= Math.ceil(highT * n); j++) {
          const t1 = Math.min(highT, j / n), h1 = ground.roadHeight(s, t1);
          // 坡顶和坡底按弦高补截面，路面、路肩及路缘共用这些里程。
          if ((t1 - t0) * s.len > 4) {
            const mid = (t0 + t1) / 2, hm = ground.roadHeight(s, mid);
            const sag = Math.abs(hm - (h0 + h1) / 2);
            if (sag > error) {
              if (sag > 4 * error) rows.push((t0 + mid) / 2, mid, (mid + t1) / 2);
              else rows.push(mid);
            }
          }
          rows.push(t1);
          t0 = t1;
          h0 = h1;
        }
        addArcRows(rows, s, arcs, distance < 350 ? .018 : distance < 800 ? .12 : .45);
      }
      const start=lowT>0?left:roadJoinNormal(ground.roads,s,false,left);
      const end=highT<1?left:roadJoinNormal(ground.roads,s,true,left);
      const side = s.half + (s.edge.street || s.edge.access ? 0 : .85);
      // 相邻路段都在隧道内时，路网结点不形成采光口。
      const span = attr[5] && tunnelSpan(ground.roads, e);
      const portalA = span && span.portalA, portalB = span && span.portalB;
      function ribbon(low, high, y0, y1, materialId) {
        let a = positions.length / 3;
        const lining=materialId===3, tunnelFace=lining || materialId===.44;
        for (let j = 0; j < rows.length; j++) {
          const t = rows[j], norm = j === 0 ? start : j === rows.length - 1 ? end : left;
          const { x: px, y: py, nx, ny } = arcFrame(s, t, arcs, frame, norm);
          // 同一截面的隧道衬砌、路面和边沟共用高程。
          const z = heights[j] ??= ground.roadHeight(s, t) + 0.04;
          positions.push(px - x + nx * low, z + y0, y - py - ny * low);
          positions.push(px - x + nx * high, z + y1, y - py - ny * high);
          const station=s.along+s.len*t;
          const depth=tunnelFace?Math.min(38,portalA?station:38,portalB?e.length-station:38):0;
          const surface=tunnelFace?materialId+.01*(1-depth/38):materialId;
          const along = tunnelFace ? station + span.phase : station;
          section.push(lining?y0:low/s.half,along,surface);
          section.push(lining?y1:high/s.half,along,surface);
          if (j) {
            indices.push(a - 2, a - 1, a, a, a - 1, a + 1);
          }
          a += 2;
        }
      }
      const materialId = s.edge.street ? -.25 : attr[5] ? 0.44 : attr[2] ? (s.edge.highland ? 1.25 : 1) : attr[3] === 1 ? 0.3 : paintCode(s);
      const walk = s.edge.village ? .83 : 1.48;
      const edge = side + (s.edge.street && !raisedWalk ? walk : 0);
      if (shaped && highT>lowT) {
        const ends = ground.sectionJoins(e);
        const fork = ends[0].fork || ends[1].fork;
        const columns = nearBank ? 10 : drawBank ? 7 : 3;
        for (let j = 0; j < rows.length; j++) {
          const t = rows[j];
          const norm = j === 0 ? start : j === rows.length - 1 ? end : left;
          const { x: px, y: py, nx, ny } = arcFrame(s, t, arcs, frame, norm);
          const center = ground.roadHeight(s, t) + .04;
          const blend = nearBank ? Math.max(0, Math.min(1, (nearRange-Math.hypot(px-x,py-y))/72)) : 0;
          for (const sign of [-1, 1]) {
            ground.roadSection(s, t, sign, profile, center);
            const rim = s.half + profile.shoulder, reach = profile.fillWidth;
            // 重叠处的内侧路肩仍是通车面，沿用路口柏油的横向范围。分开后再显出边线和砾肩。
            const paintHalf = fork?.sign === sign ? s.half + (rim / .88 - s.half) * (1 - profile.shapeWeight) : s.half;
            offsets[0] = 0;
            offsets[1] = s.half;
            offsets[2] = offsets[3] = rim;
            const bank = profile.ditchWidth || .21 * reach;
            if (drawBank) {
              offsets[4] = rim + .48 * bank;
              offsets[5] = rim + bank;
              if (nearBank) {
                offsets[6] = rim + bank + .19 * (reach - bank);
                offsets[7] = rim + bank + .39 * (reach - bank);
                offsets[8] = rim + bank + .85 * (reach - bank);
              }
              offsets[columns - 1] = rim + reach;
              // 分流后沟坡逐渐展开，但不能越过两条中线的中点盖住相邻车道。
              if (fork?.sign === sign && reach) {
                const q = ground.roads.nearest(px, py, 2 * (rim + reach), adjacent, fork.other.edge.segs);
                if (q) {
                  const limit = Math.max(rim, q.d * .5);
                  for (let i = 4; i < columns; i++) offsets[i] = Math.min(offsets[i], limit);
                }
              }
            }
            let bankZ = 0, toeZ = 0;
            for (let col = 0; col < columns; col++) {
              const d = offsets[col], side = sign * d;
              const wx = px + nx * side, wy = py + ny * side;
              const soil = col >= 3, u = reach > 0 ? (d - rim) / reach : 0;
              let h;
              if (col <= 3) h = roadSurfaceHeight(profile, d);
              else {
                const insideDitch = profile.ditchWidth > 0 && col <= 5;
                h = vergeHeight(profile, d, insideDitch ? profile.center : ground.natural(wx, wy)) + .025*(1-u);
                if (nearBank && blend < 1 && reach > bank) {
                  if (col === 5) {
                    bankZ = h;
                    toeZ = ground.natural(px+nx*sign*(rim+reach),py+ny*sign*(rim+reach));
                  } else if (col > 5 && col < columns-1) {
                    const line = bankZ + (toeZ-bankZ)*(d-rim-bank)/(reach-bank);
                    h = line + blend*(h-line);
                  }
                }
              }
              positions.push(wx - x, h, y - wy);
              const drainage = col === 4 ? Math.min(1, profile.ditchDepth * 2.8) : 0;
              section.push(soil ? u : side / paintHalf, s.along + s.len * t, soil ? 4.55 + .38 * drainage : -2 - materialId);
              if (j && col !== 0 && col !== 3) {
                const b = positions.length / 3 - 1, a = b - 2 * columns;
                indices.push(a - 1, a, b - 1, a, b, b - 1);
              }
            }
          }
          if ((j & 15) === 15) yield;
        }
      } else if(highT>lowT) ribbon(-edge, edge, 0, 0, materialId);
      if (highT>lowT && raisedWalk) for (const sign of [-1,1]) {
        ribbon(sign*side,sign*side,0,.14,-1);
        ribbon(sign*side,sign*(side+walk),.14,.15,-1);
      }
      // 急弯接路口时，原中心线可能绕出路口轮廓。仅在偏离超过半幅一半的
      // 裁切段下方补一层无标线路面，高度略低于原接触面，避免车轮贴地却驶在草上。
      function underlay(arm, from, to) {
        if (!arm?.overlap || from >= to) return;
        const t = (from + to) * .5, at = s.along + s.len * t;
        const k = 1 - (arm.dir > 0 ? at : e.length - at) / arm.cut;
        const dx = s.x + s.dx * t - arm.s.x - arm.s.dx * arm.t + k * arm.mx;
        const dy = s.y + s.dy * t - arm.s.y - arm.s.dy * arm.t + k * arm.my;
        if (dx * dx + dy * dy < s.half * s.half * .25) return;
        const base = positions.length / 3;
        for (const u of [from, to]) {
          const px = s.x + s.dx * u, py = s.y + s.dy * u;
          const normal = u === 0 ? start : u === 1 ? end : left;
          const z = ground.roadHeight(s, u) + .012;
          for (const side of [-1, 1]) {
            const d = side * s.half;
            positions.push(px - x + normal[0] * d, z, y - py - normal[1] * d);
            section.push(side, s.along + s.len * u, attr[2] ? 1 : .3);
          }
        }
        indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      }
      if (lowT > 0) underlay(approachA, 0, Math.min(1, lowT));
      if (highT < 1) underlay(approachB, Math.max(0, highT), 1);
      if (path) for (const visit of Array.isArray(path) ? path : [path]) {
        const begin = positions.length / 3;
        const from = Math.min(visit.a, visit.b), to = Math.max(visit.a, visit.b);
        // 只在拼接路口内加密，长直道仍然每八米一段。
        const leave = Math.min(to, Math.max(from, lowT));
        const enter = Math.max(leave, Math.min(to, highT));
        guideRows.length = 0;
        guideRows.push(from);
        for (let band = 0; band < 3; band++) {
          const a = guideRows[guideRows.length - 1], b = band === 0 ? leave : band === 1 ? enter : to;
          const count = Math.ceil(((b - a) * s.len) / (band === 1 ? 8 : 1.25));
          for (let i = 1; i <= count; i++) guideRows.push(i === count ? b : a + ((b - a) * i) / count);
        }
        addArcRows(guideRows, s, arcs);
        for (let j = 0; j < guideRows.length; j++) {
          const t = guideRows[j], normal = t === 0 ? start : t === 1 ? end : left;
          const { x: px, y: py, nx, ny } = arcFrame(s, t, arcs, frame, normal);
          const station = visit.start + Math.abs(t - visit.a) * s.len, pace = advice(navigation, station, guide) / 100;
          const junction = (lowT > 0 && t <= lowT) || (highT < 1 && t >= highT);
          // 砂石路拱高出两侧 5 cm。以路冠定中线高度，两侧只保留横坡差。
          const h = junction ? junctionGuide(ground, s, t, px, py) : ground.roadHeight(s, t) + .096;
          const tilt = shaped && !junction ? .5 * (ground.roadSurface(s, t, 1.45) - ground.roadSurface(s, t, -1.45)) : 0;
          for (const sign of [-1, 1]) {
            const off = 1.45 * sign;
            positions.push(px - x + nx * off, h + sign * tilt, y - py - ny * off);
            section.push(off, station, 6 + pace);
          }
          const k = begin + j * 2;
          if (j) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
        }
      }
      if (cacheable) remember(s, p0, i0, kind + (approachA?.cut ? 256 : 0) + (approachB?.cut ? 512 : 0));
      if (highT<=lowT){yield;continue;}
      if (attr[4]) for (const sign of [-1, 1]) ribbon(sign * side, sign * side, 0, -0.6, 2);
      if (attr[5]) {
        // 交叉口只裁剪铺装。若连拱顶一起裁，入口和衬砌之间会留下几米长的亮缝。
        const startGap = s.i === 0 && portalA && lowT > 0;
        const endGap = s.i === e.segs.length - 1 && portalB && highT < 1;
        if (startGap) { rows.unshift(0); heights.unshift(null); }
        if (endGap) rows.push(1);
        for (let i = 1; i < arch.length; i++)
          ribbon(arch[i - 1][0] * side, arch[i][0] * side, arch[i - 1][1], arch[i][1], 3);
        if (startGap) { rows.shift(); heights.shift(); }
        if (endGap) { rows.pop(); heights.pop(); }
        // 两侧的混凝土路缘台，盖住墙脚露出来的地表。
        for (const sign of [-1, 1]) {
          ribbon(sign * (side - .75), sign * (side - .75), 0, .3, 3);
          ribbon(sign * (side - .75), sign * side, .3, .36, 3);
        }
        ribbon(-side * 0.96, side * 0.96, 5.43, 5.43, 4);
        for (const sign of [-1, 1]) ribbon(sign * side * 0.96, sign * (side + 9), 5.43, -1.2, 4);
        for (const exit of [0, 1])
          if (exit ? portalB && s.i === e.segs.length - 1 : portalA && s.i === 0) {
            const z = ground.roadHeight(s, exit),
              px = s.x + s.dx * exit - x,
              py = y - (s.y + s.dy * exit);
            let k = positions.length / 3;
            const out = exit ? 1 : -1, normal = exit ? end : start;
            // 洞外的弯道和匝道需要净空。各侧顺着本侧最外一条来路展开，和洞内共用斜截面。
            const arms = ground.roads.links[exit ? e.b : e.a];
            const approach = sign => {
              let tx = ux, ty = uy, bend = -Infinity;
              for (const [road, dir] of arms) if (road !== e) {
                const adj = dir > 0 ? road.segs[0] : road.segs.at(-1);
                const dx = adj.dx * dir / adj.len, dy = adj.dy * dir / adj.len;
                const turn = sign * (left[0] * dx + left[1] * dy);
                if (turn > bend && out * (ux * dx + uy * dy) > .35) {
                  tx = out * dx;
                  ty = out * dy;
                  bend = turn;
                }
              }
              return [tx, ty];
            };
            const negative = approach(-1), positive = approach(1);
            const emit = (off, h, depth = 0, finish = 2) => {
              const [tx, ty] = off < 0 ? negative : positive;
              positions.push(px + normal[0] * off + tx * depth, z + h, py - normal[1] * off - ty * depth);
              if (finish === 2) section.push(0, 0, finish);
              else section.push(h, off + side + 1, finish);
            };
            // 面墙略伸出覆土坡脚，沿拱肩连续收口。路口法线与隧道轴线不一致时，
            // 顶上的草坡也不能从墙面切出一条缝。
            for (let i = 0; i < arch.length; i++) {
              const [o, h] = arch[i];
              const rim = Math.max(-1, Math.min(1, o / .75)) * (side + .92);
              const crown = h < 2 ? h : h < 3 ? 2.8 : h < 4 ? 4.3 : 5.55;
              emit(o * side, h, out * .48, 2.42);
              emit(rim, crown, out * .48, 2.42);
              emit(rim, crown, -out * .12, 2.42);
              if (i) for (const col of [0, 1]) {
                const d = k + i * 3 + col, c = d - 3;
                indices.push(c, c + 1, d, c + 1, d + 1, d);
              }
            }
            // 洞口向外挑出一圈斜切的混凝土拱。
            k = positions.length / 3;
            for (let i = 0; i < arch.length; i++) {
              const [o, h] = arch[i], reach = out * (2.8 - .34 * h);
              const oo = o * (side + .5), oh = h > 1 ? h + .5 : h;
              // 内缘与衬砌共用拼接法向和四厘米铺装高，不能沿直线外推留下亮缝。
              positions.push(px + normal[0] * (o * side), z + .04 + h, py - normal[1] * (o * side));
              section.push(0, 0, 2);
              emit(o * side, h, reach);
              emit(oo, oh, reach);
              emit(oo, oh);
              if (i) for (let col = 0; col < 3; col++) {
                const d = k + i * 4 + col, c = d - 4;
                indices.push(c, c + 1, d, c + 1, d + 1, d);
              }
            }
            // 翼墙沿来路渐次降低，前缘挑出一圈倒角压顶。墙面以本段米数展开，
            // 防止与贴图投影平行的洞口把纹理拉成水平黑条。
            for (const sign of [-1, 1]) {
              let previous;
              const dx = normal[0] * sign, dz = -normal[1] * sign;
              const [tx, ty] = sign < 0 ? negative : positive;
              for (const [distance, flare, cap, rise] of [
                [0, .7, 5.55, 1],
                [2.7, 1.15, 3.72, .65],
                [5.7, 1.96, 1.80, .33],
                [9, 3.0, .12, 0],
              ]) {
                const w = side + flare;
                const wx = px + tx * out * distance + dx * w;
                const wz = py - ty * out * distance + dz * w;
                const grade = ground.natural(wx + x, y - wz);
                const top = (z - grade) * rise + grade + cap;
                const foot = Math.min(z, grade) - 1.24;
                const reach = 2.5 + 5.8 * rise;
                const toe = ground.natural(wx + x + dx * reach, y - wz - dz * reach) - .45;
                const first = positions.length / 3;
                const place = (across, up, material) => {
                  positions.push(wx + dx * across, up, wz + dz * across);
                  section.push(up - z, distance, material);
                };
                place(0, foot, 2.42);
                place(0, top - .16, 2.42);
                place(0, top - .16, 2.48);
                place(-.095, top - .15, 2.48);
                place(-.095, top - .018, 2.48);
                place(-.041, top + .035, 2.48);
                place(.48, top + .055, 2.48);
                place(.48, top + .055, 4);
                place(reach, toe, 4);
                if (previous !== undefined) for (const col of [0, 2, 3, 4, 5, 7]) {
                  const a = previous + col, b = first + col;
                  indices.push(a, a + 1, b, a + 1, b + 1, b);
                }
                previous = first;
              }
            }
          }
      }
      yield;
    }
    for (const ford of localFords(x, y, 320)) {
      const q = ground.roads.nearest(ford[0], ford[1], 10);
      if (!q || q.s.edge.attr[4]) continue;
      const { s } = q, ux = s.dx / s.len, uy = s.dy / s.len, level = ground.roadHeight(s, q.t) + .03;
      const cols = 60, rows = 16, base = positions.length / 3;
      for (let j = 0; j <= rows; j++) {
        const along = (j / rows - .5) * 24;
        for (let i = 0; i <= cols; i++) {
          const side = (i / cols - .5) * 90;
          const px = q.x + ux * along - uy * side, py = q.y + uy * along + ux * side;
          const height = ground.height(px, py);
          // 贴岸的砾石只略高于河滩。旧的二十厘米台阶在两肩形成了一整条切口。
          const lift = .096 - .076 * T.MathUtils.smoothstep(height - level, .06, .47);
          const h = Math.abs(side) < s.half + 1 ? Math.min(height, level) - .09 : height + lift;
          positions.push(px - x, h, y - py);
          section.push(height - level, along, 1.7);
          if (i && j) {
            const b = base + j * (cols + 1) + i, a = b - cols - 1;
            indices.push(a - 1, a, b - 1, a, b, b - 1);
          }
        }
        yield;
      }
    }
    // 大城离场时分次归还四套后台数组，避免把多次大块拷贝挤在提交之前。
    for (const buffer of buffers[staging]) if (buffer.trim()) yield;
    if (id !== sequence) return;
    if (world.geo.version !== version || world.spring !== spring || climate.u.detailLevel.value !== tier) {
      tag = '';
      return;
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', positions.attribute());
    g.setAttribute('section', section.attribute());
    g.setIndex(indices.attribute());
    staging = 1 - staging;
    mesh.geometry.dispose();
    mesh.geometry = g;
    anchor = [x, y];
    last = { version, spring, table, routeVersion };
  }
  return {
    mesh,
    uniforms,
    navigate(route) {
      active = pending = null;
      sequence++;
      routeVersion++;
      navigation = route;
      paths = guidePaths(route);
      tag = '';
    },
    update(x, y, ox, oy, carHeight, heading, wheel, showCar = true, speed = 0, car) {
      // 换车、装件或换辅助才更新引导带的限速表。雨雪只更新着色器参数。
      const current = navigation ? driverGuide(car) : null;
      if (guide !== current) { routeVersion++; guide = current; tag = ''; }
      const cx = Math.round(x / 256) * 256,
        cy = Math.round(y / 256) * 256,
        key = cx + ',' + cy + ',' + world.geo.version + ',' + climate.u.detailLevel.value;
      if (tag !== key || requestedSpring !== world.spring) {
        tag = key;
        requestedSpring = world.spring;
        const request = { cx, cy, tier: climate.u.detailLevel.value, routeVersion,
          version: world.geo.version, spring: world.spring, focusX: world.geo.focusX, focusY: world.geo.focusY };
        // 在邻格完成尚有用的道路。导航、地形、画质或车况换版仍需立刻取消。
        if (active && active.routeVersion === routeVersion && active.tier === request.tier &&
            active.version === request.version && active.spring === request.spring &&
            Math.max(Math.abs(cx - active.cx), Math.abs(cy - active.cy)) <= 256) {
          pending = cx === active.cx && cy === active.cy ? null : request;
        } else {
          active = pending = null;
          jobs.add(follow(request, ++sequence), 0, 'generate', build);
        }
      }
      mesh.position.set(anchor[0] - ox, 0, oy - anchor[1]);
      uniforms.car.value.set(x - ox, carHeight, oy - y);
      uniforms.routeAt.value=navigation?.progress || 0;
      uniforms.routeLength.value=navigation?.length || 0;
      uniforms.routeSpeed.value = Math.abs(speed);
      uniforms.routeScale.value = weatherScale(car, guide);
      uniforms.lapLength.value=navigation?.lapLength || 0;
      uniforms.origin.value.set(ox, oy);
    },
  };
}
