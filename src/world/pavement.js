import { tunnelArch as arch, portalProfile, tunnelSpan, tunnelSides } from './road-tunnel.js';
import { detailInner } from './grid.js';
import { roadSample } from './ground.js';
import { advice } from './advice.js';
import { driverGuide, weatherScale } from '../drive/guide.js';
import * as T from 'three';
import { roadChips } from './road-chips.js';
import { roadSnow } from './road-snow.js';
import { pavementGLSL } from './pavement-material.js';
import { roadLayout, runStation, edgeLine } from './road-markings.js';
import { foot } from './roads.js';
import { roadArcs, arcFrame, addArcRows, innerLimit } from './road-arc.js';
import { localFords } from './objects.js';
import { roadJoinNormal, junctionEnd, junctionStation, junctionGuide, drawJunction, trimJunctions, vergeSpace } from './road-junction.js';
import { profiledRoad, roadSurfaceHeight, vergeHeight } from './road-section.js';
import { westLava } from './projection.js';

// 有标线的急弯，内侧两条边线的交点可能落在相邻短段上。
// 沿切线的角平分线裁剪两边，让标线接上，同时避免内侧路肩压住另一幅车道。
function markedBends(roads, s, arcs) {
  const e = s.edge;
  if (!edgeLine(e)) return;
  let bends;
  for (const dir of [-1, 1]) {
    let reach = 0;
    for (let i = s.i; i >= 0 && i < e.segs.length; i += dir) {
      const q = e.segs[i];
      if (q !== s) reach += q.len;
      if (reach >= 2.5 * (s.half + .85)) break;
      const pair = q === s ? arcs : roadArcs(roads, q);
      const a = dir < 0 ? pair?.start : pair?.end;
      // 折返弯两支接近平行，内侧没有足够长的直道可供延伸。
      if (!a?.tight || a.turn >= 1.85 || a.other.edge !== e) continue;
      const tangent = a.turn / Math.sqrt(4 - a.turn * a.turn);
      if ((s.half + .85) * tangent <= Math.max(a.span, reach)) continue;
      const x = q.x + (dir > 0 ? q.dx : 0), y = q.y + (dir > 0 ? q.dy : 0);
      const vx = dir * 2 * q.dx / q.len + a.dx, vy = dir * 2 * q.dy / q.len + a.dy;
      // 内侧白线在平分线处相接。用相切的圆弧收口，给外侧砾肩保留至少一截宽度。
      const inset = Math.min(.25, s.half * .11), sin = a.turn / 2;
      const radius = Math.min(2.4, .36 / (1 - Math.sqrt(1 - sin * sin)));
      const begin = (s.half - inset + radius) * tangent, length = radius * sin;
      (bends ??= []).push({ x, y, vx, vy, sign: Math.sign(a.inside), dir, reach, tangent, begin, length, radius, inset });
    }
  }
  return bends;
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
    fill(end, value) {
      if (end === this.length) return;
      reserve(this.length, end - this.length);
      data.fill(value, this.length, end);
      this.length = end;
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

// 原索引已按地图格排列。连续 128 个三角形为一块，不改接缝、路口和引导带的覆盖次序。
const block = 128 * 3, cluster = 16;
function* roadBounds(geometry, boxes, groups) {
  const index = geometry.index.array, p = geometry.attributes.position.array;
  const bounds = new T.Box3();
  let n = 0;
  for (let offset = 0; offset < index.length; offset += block) {
    const end = Math.min(offset + block, index.length);
    let lo = index[offset], hi = lo;
    for (let i = offset + 1; i < end; i++) {
      if (index[i] < lo) lo = index[i];
      if (index[i] > hi) hi = index[i];
    }
    // 断面、护坡和隧道内衬复用相邻顶点。扫连续顶点区间，额外包含的点只会扩大包围盒。
    const box = boxes[n] ??= new T.Box3();
    let x = Infinity, y = Infinity, z = Infinity, X = -Infinity, Y = -Infinity, Z = -Infinity;
    for (let j = lo * 3; j <= hi * 3; j += 3) {
      const a = p[j], b = p[j+1], c = p[j+2];
      if (a < x) x = a; if (a > X) X = a;
      if (b < y) y = b; if (b > Y) Y = b;
      if (c < z) z = c; if (c > Z) Z = c;
    }
    box.min.set(x, y, z);
    box.max.set(X, Y, Z);
    const group = groups[Math.floor(n / cluster)] ??= new T.Box3();
    if (n % cluster === 0) group.makeEmpty();
    group.union(box.expandByScalar(.1));
    if (++n % cluster === 0) yield;
  }
  boxes.length = n;
  groups.length = Math.ceil(n / cluster);
  for (const group of groups) bounds.union(group);
  geometry.userData.highest = bounds.max.y;
  geometry.userData.boxes = boxes;
  geometry.userData.groups = groups;
  geometry.boundingSphere = bounds.getBoundingSphere(new T.Sphere());
}

// 取沿法线最远的角。交换两端则检测最近的角，用来排除整组都在内侧的裁面。
function outside(plane, lo, hi) {
  const v = plane.normal;
  return v.x * (v.x > 0 ? hi.x : lo.x) + v.y * (v.y > 0 ? hi.y : lo.y) + v.z * (v.z > 0 ? hi.z : lo.z) + plane.constant < 0;
}

// 主镜头、后视镜、镜面和车漆探针各自裁剪。Three r187 的 BatchedMesh 在
// WebGL 多段绘制中以字节为起点、以索引数为长度。无扩展的设备由渲染器逐段提交。
function roadMesh(material) {
  const mesh = new T.BatchedMesh(64, 0, 0, material);
  const matrix = new T.Matrix4(), frustum = new T.Frustum();
  mesh.frustumCulled = false;
  mesh.onBeforeRender = (renderer, scene, camera, geometry) => {
    mesh._multiDrawCount = 0;
    if (!geometry.index) return;
    const index = geometry.index, boxes = geometry.userData.boxes;
    const starts = mesh._multiDrawStarts, counts = mesh._multiDrawCounts;
    const gap = renderer.extensions.has('WEBGL_multi_draw') ? 2 * block : Math.max(3 * block, index.count / 64);
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
    const planes = frustum.planes, groups = geometry.userData.groups;
    let n = 0, start = 0, end = 0, mask = 0;
    blockLoop: for (let i = 0; i < boxes.length; i++) {
      if (i % cluster === 0) {
        const group = groups[i / cluster];
        mask = 0;
        for (let j = 0; j < 6; j++) {
          if (outside(planes[j], group.min, group.max)) {
            i += cluster - 1;
            continue blockLoop;
          }
          if (outside(planes[j], group.max, group.min)) mask |= 1 << j;
        }
      }
      for (let bits = mask; bits; bits &= bits - 1) {
        const j = 31 - Math.clz32(bits & -bits);
        if (outside(planes[j], boxes[i].min, boxes[i].max)) continue blockLoop;
      }
      const offset = i * block;
      // 画掉小空隙比增加调用更便宜。超出容量时把余下可见块并入最后一段。
      if (!n || (offset - end > gap && n < starts.length)) {
        start = offset;
        starts[n++] = start * index.array.BYTES_PER_ELEMENT;
      }
      end = Math.min(offset + block, index.count);
      counts[n - 1] = end - start;
    }
    mesh._multiDrawCount = n;
  };
  return mesh;
}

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
    vertexShader: `attribute vec3 section;attribute float crossSection;
      varying vec4 roadData;varying vec3 local;flat out vec4 laneData;
      void main(){
        float flags=mod(crossSection,256.);
        // 带横坡的道路和边沟没有桥面。复用桥位传裸地比例，沿路插值，车道标志仍然恒定。
        float bare=(section.z< -1.5 || (section.z>4.5 && section.z<5.))?mod(floor(flags/64.),2.):0.;
        roadData=vec4(section,bare);
        laneData=vec4(floor(crossSection/256.)*.05,mod(flags,8.),mod(floor(flags/8.),4.),floor(flags/32.)-2.*bare);
        local=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(local,1.);
      }`,
    fragmentShader: pavementGLSL,
  });
  // ford.update 晚于道路更新。绘制前按同一帧的河心选择程序，普通路段不编入河床和水面。
  material.onBeforeRender = (renderer, scene, camera, geometry) => {
    const noFord = uniforms.fordCenter.value.x === 1e6;
    const wx = uniforms.roadWx.value;
    // 最高桥面也高于冰点且没有积雪、吹雪或湿膜时，整张网格都不需要冰雪与倒影。
    const dry = noFord && uniforms.wetness.value === 0 && wx.y === 0 && wx.w < .03 &&
      wx.x - .0065 * geometry.userData.highest > 3.5;
    const winter = uniforms.winter.value > .5;
    if (material.defines.NO_FORD !== noFord || material.defines.DRY_ROAD !== dry || material.defines.WINTER_ROAD !== winter) {
      material.defines.WINTER_ROAD = winter;
      material.defines.NO_FORD = noFord;
      material.defines.DRY_ROAD = dry;
      material.needsUpdate = true;
    }
  };
  const mesh = roadMesh(material);
  const scatter = roadChips(mesh, uniforms, block);
  const snow = roadSnow(mesh, uniforms, block);
  const boxes = [[], []], groups = [[], []];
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
    stream(Uint16Array, 1),
  ]);
  const ground = roadSample(world, world.geo.focusX, world.geo.focusY);
  let staging = 0, last, requestedSpring, routeVersion = 0;
  let active = null, pending = null;
  // 路肩和人行道的水平净空只由路网决定，与季节、地形细节和移动原点无关。
  // 限定缓存容量，长途行驶时只留下近期用过的候选路段。
  const vergeCache = new Array(2048);
  function clearance(s, side, walk) {
    const key = (s.edge.id * 1543 + s.i) & 2047;
    const entry = vergeCache[key];
    if (entry?.s === s) return entry.space;
    const radius = walk ? .5 * s.len + side + walk + .3 : .5 * s.len + side + 12;
    const space = vergeSpace(ground.roads, s.x + .5 * s.dx, s.y + .5 * s.dy, radius, walk ? null : s);
    vergeCache[key] = { s, space };
    return space;
  }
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
    const [positions, section, indices, ranges, lanes] = buffers[staging];
    positions.length = section.length = indices.length = ranges.length = lanes.length = 0;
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
      lanes.append(previous[4], p / 3, n / 3);
      indices.append(previous[2], i, count, (base - p) / 3);
      return true;
    }
    const profile = {}, adjacent = {}, previousBank = [{}, {}];
    const offsets = new Float64Array(10);
    const rows = [], heights = [], tilts = [], guideRows = [], frame = {};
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
    function addNode(node, local) {
      if (table.has(node)) return;
      // 长路段可能仅一端在近景。用节点自身的位置判定路口精度，分别复用近、远两档。
      const [edge, dir] = ground.roads.links[node][0];
      const s = dir > 0 ? edge.segs[0] : edge.segs[edge.segs.length - 1];
      const d = Math.hypot(s.x + (dir > 0 ? 0 : s.dx) - x, s.y + (dir > 0 ? 0 : s.dy) - y);
      const kind = d > detailReach + 1 ? 1 : d < detailReach - 1 ? 2 : 0;
      const stable = local && kind && !spansAt.has(node);
      const item = stable && old?.table.get(node);
      const p = positions.length, i = indices.length;
      if (!item || records[item - 1] !== kind || !reuse(item)) {
        const layout = drawJunction(ground, node, x, y, detailReach, positions, section, indices);
        lanes.fill(positions.length / 3, layout);
      }
      if (stable) remember(node, p, i, kind);
      else table.set(node, 0);
    }
    function drawWalk(s, arcs, start, end, left, side, walk) {
      const e = s.edge, lowT = rows[0], highT = rows[rows.length - 1];
      const space = clearance(s, side, walk);
      // 有些停车场的出入口没有共用路口节点。检查两端都畅通的长段，中间仍可能穿过支路。
      function crossesRoad(a, b, sign, wa, wb) {
        const count = Math.ceil((b - a) * s.len / 1.5);
        for (let i = 1; i < count; i++) {
          const f = arcFrame(s, a + (b - a) * i / count, arcs, frame);
          const nx = f.nx * sign, ny = f.ny * sign;
          const width = wa + (wb - wa) * i / count;
          if (space(f.x + nx * side, f.y + ny * side, nx, ny, width) < width - .08) return true;
        }
        return false;
      }
      for (const sign of [-1, 1]) {
        let last = 0, lastT = lowT, lastOpen = false;
        for (let j = 0; j < rows.length; j++) {
          let t = rows[j];
          for (;;) {
            const norm = t === lowT ? start : t === highT ? end : left;
            const f = arcFrame(s, t, arcs, frame, norm), nx = sign * f.nx, ny = sign * f.ny;
            const limit = innerLimit(arcs, s, t, sign);
            const px = f.x + nx * Math.min(side, limit), py = f.y + ny * Math.min(side, limit);
            const width = limit <= side ? 0 : space(px, py, nx, ny, Math.min(walk, limit - side));
            // 只在两幅车道交叠的位置补点，避免从十几米外拉一条三角形穿过另一车道。
            const gap = (t - lastT) * s.len;
            if (j && gap > .45 && ((width > 0) !== (last > 0) ||
                Math.abs(width - last) > .36 || (width > 0 && gap > 1.5 && crossesRoad(lastT, t, sign, last, width)))) {
              t = (lastT + t) * .5;
              continue;
            }
            const y0 = (t === rows[j] ? heights[j] + sign * tilts[j] * s.half :
              ground.roadHeight(s, t) + .04 + ground.crossSlope(s, t, nx, ny) * s.half);
            const rise = Math.min(1, width * 4), k = positions.length / 3;
            const at = runStation(e, s.along + s.len * t);
            positions.push(px - x, y0, y - py);
            positions.push(px - x, y0 + .14 * rise, y - py);
            positions.push(px - x + nx * width, y0 + .15 * rise, y - py - ny * width);
            section.push(sign, at, -1);
            section.push(sign, at, -1);
            section.push(sign * (1 + width / side), at, -1);
            // 路缘在紧弯内侧随路幅收口，不能把末端拉进另一侧的车道。
            const open = width > 0 || (limit >= side && space(px, py, 0, 0, 1) > 0);
            if (lastOpen && open && (width || last)) {
              indices.push(k - 3, k - 2, k, k, k - 2, k + 1);
              indices.push(k - 2, k - 1, k + 1, k + 1, k - 1, k + 2);
            }
            lastOpen = open;
            last = width;
            lastT = t;
            if (t === rows[j]) break;
            t = rows[j];
          }
        }
      }
    }
    trimJunctions(ground, x, y, reach, detailReach);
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
      const raisedWalk = e.street && distance < detailReach;
      const local = distance + s.len < safe;
      // 靠近路肩的混合带随观察位置变化。两端都落在最高精度内时，中间各截面才可复用。
      const blend = shaped && nearBank && (Math.hypot(s.x-x,s.y-y) > nearRange-72 ||
        Math.hypot(s.x+s.dx-x,s.y+s.dy-y) > nearRange-72);
      const cacheable = local && !blend && !s.retaining && !attr[4] && !attr[5] && !spansAt.has(e.a) && !spansAt.has(e.b);
      // 低八位记录坡度误差档、步长、沟坡列数、人行道和导航。高两位标记两端路口。
      const kind = (distance < 350 ? 0 : distance < 800 ? 1 : 2)
        + (capital && distance > 420 && s.len > 16 ? 4 : 0) + (drawBank && shaped ? 8 : 0) + (raisedWalk ? 16 : 0)
        + (nearBank && shaped ? 32 : 0) + (distance < 220 && shaped ? 64 : 0) + (path ? 128 : 0);
      const prior = cacheable && old && (!path || old.routeVersion === routeVersion) && old.table.get(s);
      if (prior && (records[prior-1] & 255) === kind) {
        const code = records[prior - 1];
        if (code & 256) addNode(e.a, local);
        if (code & 512) addNode(e.b, local);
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
      const approachA = s.along < 50 ? junctionEnd(ground.roads, e, 1) : null;
      const approachB = e.length - s.along - s.len < 50 ? junctionEnd(ground.roads, e, -1) : null;
      const nodeA = s.along < 41 && approachA?.cut, nodeB = e.length - s.along - s.len < 41 && approachB?.cut;
      if (nodeA) addNode(e.a, local);
      if (nodeB) addNode(e.b, local);
      const p0 = positions.length, i0 = indices.length;
      const lowT=Math.max(0,((approachA?.cut||0)-s.along)/s.len);
      // 段长为单精度。末端不足一毫米的舍入差不能算作路口裁剪，否则弯道会丢掉斜截面。
      const highT = !approachB?.cut ? 1 : Math.min(1,(e.length-approachB.cut-s.along)/s.len);
      const n = Math.ceil(s.len / (capital && distance > 420 ? 32 : 16)) * (shaped && distance < 220 ? 2 : 1);
      const arcs = roadArcs(ground.roads, s);
      const bends = shaped && highT > lowT && markedBends(ground.roads, s, arcs);
      // 无后续道路的院内支路，最后六米由柏油过渡到碎石。长直段需要在过渡起点插一行。
      const yard = attr[6] === 'service' && !attr[2] && !attr[4] && !attr[5] && !e.street &&
        e.length > 15 + (approachA?.cut || 0) + (approachB?.cut || 0);
      const apronA = yard && s.along < 6 && ground.roads.links[e.a].length === 1;
      const apronB = yard && e.length - s.along - s.len < 6 && ground.roads.links[e.b].length === 1;
      rows.length = heights.length = tilts.length = 0;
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
        if (bends) for (const bend of bends) {
          const { begin, length, tangent } = bend;
          for (const d of [s.half * tangent, (s.half + .55) * tangent, (s.half + .85) * tangent,
            begin, begin - length / 3, begin - 2 * length / 3, begin - length]) {
            const u = (d - bend.reach) / s.len;
            const t = bend.dir > 0 ? 1 - u : u;
            if (t > lowT && t < highT && !rows.some(q => Math.abs(t - q) * s.len < .05))
              rows.splice(rows.findIndex(q => q > t), 0, t);
          }
        }
        addArcRows(rows, s, arcs, distance < 350 ? .018 : distance < 800 ? .12 : .45);
        if (apronA || apronB) {
          const add = at => {
            const t = (at - s.along) / s.len;
            if (t > lowT && t < highT && !rows.some(q => Math.abs(q - t) * s.len < .06))
              rows.splice(rows.findIndex(q => q > t), 0, t);
          };
          if (apronA) add(6);
          if (apronB) add(e.length - 6);
        }
      }
      const start=lowT>0?left:roadJoinNormal(ground.roads,s,false,left);
      const end=highT<1?left:roadJoinNormal(ground.roads,s,true,left);
      const side = s.half + (s.edge.street || s.edge.access ? 0 : .85);
      // 相邻路段都在隧道内时，路网结点不形成采光口。
      const span = attr[5] && tunnelSpan(ground.roads, e);
      const portalA = span && span.portalA, portalB = span && span.portalB;
      // 把距交叉口的衰减量存进柏油材料号的小数。窄环岛上的短段不会留下孤立的黑条。
      const from = approachA?.fade ? approachA.cut : -Infinity;
      const to = approachB?.fade ? e.length - approachB.cut : Infinity;
      function fadeAt(station) {
        if (attr[2] || attr[5] || attr[4]) return 0;
        if ((apronA && station <= 6.001) || (apronB && e.length - station <= 6.001)) {
          const distance = Math.min(apronA ? station : 6, apronB ? e.length - station : 6);
          return .06 + .10 * Math.max(0, 1 - distance / 6);
        }
        return .03 * Math.max(0, 1 - Math.min(station - from, to - station) / 9);
      }
      function ribbon(low, high, y0, y1, materialId) {
        let a = positions.length / 3;
        const lining=materialId===3, tunnelFace=lining || materialId===.44 || materialId===1.44;
        for (let j = 0; j < rows.length; j++) {
          const t = rows[j], norm = j === 0 ? start : j === rows.length - 1 ? end : left;
          const { x: px, y: py, nx, ny } = arcFrame(s, t, arcs, frame, norm);
          // 同一截面的隧道衬砌、路面和边沟共用高程。
          const z = heights[j] ??= ground.roadHeight(s, t) + 0.04;
          const lo = Math.sign(low) * Math.min(Math.abs(low), innerLimit(arcs, s, t, Math.sign(low)));
          const hi = Math.sign(high) * Math.min(Math.abs(high), innerLimit(arcs, s, t, Math.sign(high)));
          const slope = tilts[j] ??= ground.crossSlope(s, t, nx, ny);
          positions.push(px - x + nx * lo, z + y0 + slope * Math.max(-side, Math.min(side, lo)), y - py - ny * lo);
          positions.push(px - x + nx * hi, z + y1 + slope * Math.max(-side, Math.min(side, hi)), y - py - ny * hi);
          const station=s.along+s.len*t;
          const depth=tunnelFace?Math.min(38,portalA?station:38,portalB?e.length-station:38):0;
          const surface = tunnelFace ? materialId + .01 * (1 - depth / 38)
            : materialId < 1 ? materialId + fadeAt(station) : materialId;
          const along = tunnelFace ? station + span.phase : runStation(e, station);
          section.push(lining?y0:lo/s.half,along,surface);
          section.push(lining?y1:hi/s.half,along,surface);
          if (j) {
            indices.push(a - 2, a - 1, a, a, a - 1, a + 1);
          }
          a += 2;
        }
      }
      const materialId = attr[5] ? (attr[2] ? 1.44 : .44) : attr[2] ? (e.highland ? 1.25 : 1) : e.street ? -.25 : 0;
      const walk = s.edge.village ? .83 : 1.48;
      const edge = side + (s.edge.street && !raisedWalk ? walk : 0);
      const layout = roadLayout(e, s);
      if (shaped && highT>lowT) {
        const ends = ground.sectionJoins(e);
        const fork = ends[0].fork || ends[1].fork;
        const columns = nearBank ? 10 : drawBank ? 7 : 3;
        const space = drawBank && clearance(s, side);
        for (let j = 0; j < rows.length; j++) {
          const t = rows[j];
          const norm = j === 0 ? start : j === rows.length - 1 ? end : left;
          const { x: px, y: py, nx, ny } = arcFrame(s, t, arcs, frame, norm);
          const center = ground.roadHeight(s, t) + .04;
          const station = s.along + s.len * t, run = runStation(e, station), kind = -2 - materialId - fadeAt(station);
          const blend = nearBank ? Math.max(0, Math.min(1, (nearRange-Math.hypot(px-x,py-y))/72)) : 0;
          for (const sign of [-1, 1]) {
            ground.roadSection(s, t, sign, profile, center);
            const rim = s.half + profile.shoulder, reach = profile.fillWidth;
            // 重叠处的内侧路肩仍是通车面，沿用路口柏油的横向范围。分开后再显出边线和砾肩。
            let paintHalf = fork?.sign === sign ? s.half + (rim / .88 - s.half) * (1 - profile.shapeWeight) : s.half;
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
            // 回头弯内侧和相邻道路之间，沟坡不能从一侧伸进另一侧车道。
            let cut = Infinity;
            if (bends) for (const b of bends) if (b.sign === sign) {
              const cross = sign * (nx * b.vx + ny * b.vy);
              const dist = (b.x - px) * b.vx + (b.y - py) * b.vy;
              if (cross <= .001 || dist <= 0) continue;
              const width = dist / cross;
              cut = Math.min(cut, width);
              // 相邻短段也可能在转弯。用这一行实际到平分线的距离，两支圆弧才在同一点相接。
              const along = width * b.tangent;
              if (along >= b.begin) continue;
              const u = Math.min(b.length, b.begin - along);
              const offset = b.radius - Math.sqrt(b.radius * b.radius - u * u);
              paintHalf = Math.max(paintHalf, s.half + offset * s.half / (s.half - b.inset));
            }
            // 两侧重叠几厘米，吸收角平分线两侧的离散采样误差。
            const limit = cut < Infinity ? cut + .025 : innerLimit(arcs, s, t, sign);
            const sx = nx * sign, sy = ny * sign, rx = px + sx * rim, ry = py + sy * rim;
            const land = ground.geo.type(rx, ry);
            const grass = land === 6 || land === 7 || land === 5 || (land === 3 && westLava(rx, ry));
            let edgeLimit = limit, drawSoil = false;
            if (drawBank) {
              const room = limit > rim && reach ? space(rx, ry, sx, sy, Math.min(reach, limit - rim)) : 0;
              edgeLimit = Math.min(limit, rim + room);
              const prev = previousBank[sign > 0 ? 1 : 0];
              drawSoil = j > 0 && room > 0 && prev.room > 0;
              // 即使两端都能容纳沟坡，长三角形中间仍可能斜穿另一幅车道。
              if (drawSoil && (t - rows[j - 1]) * s.len > 1.5) {
                for (let k = 1; k <= 2; k++) {
                  const u = k / 3, w = room + u * (prev.room - room);
                  if (space(rx + u * (prev.x - rx), ry + u * (prev.y - ry), sx, sy, w) < w - .12) drawSoil = false;
                }
              }
              prev.x = rx;
              prev.y = ry;
              prev.room = room;
            }
            let bankZ = 0, toeZ = 0;
            for (let col = 0; col < columns; col++) {
              const d = Math.min(offsets[col], edgeLimit), side = sign * d;
              const wx = px + nx * side, wy = py + ny * side;
              const soil = col >= 3, u = reach > 0 ? Math.max(0, (d - rim) / reach) : 0;
              let h;
              if (col <= 3 || d <= rim) h = roadSurfaceHeight(profile, d);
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
              section.push(soil ? u : side / paintHalf, run, soil ? 4.55 + .38 * drainage : kind);
              if (j && col !== 0 && col !== 3 && (!soil || drawSoil)) {
                const b = positions.length / 3 - 1, a = b - 2 * columns;
                indices.push(a - 1, a, b - 1, a, b, b - 1);
              }
            }
            lanes.fill(positions.length / 3, grass ? layout : layout | 64);
          }
          if ((j & 15) === 15) {
            yield;
            // 传送可在两帧之间取消导航。读取当前路段的引导带之前终止旧任务。
            if (id !== sequence) return;
          }
        }
        if (s.retaining) {
          // 挡墙顶沿直接取路肩末列，随引道横坡和路肩宽度一起过渡。
          const first = p0 + 3 * ((s.retaining > 0 ? columns : 0) + 2);
          for (let j = 0; j < rows.length; j++) {
            const k = first + j * 6 * columns, v = positions.length / 3;
            const px = positions.data[k], h = positions.data[k + 1], pz = positions.data[k + 2];
            const run = section.data[k + 1];
            positions.push(px, h, pz);
            positions.push(px, h - 8, pz);
            section.push(0, run, 2);
            section.push(-8, run, 2);
            if (j) indices.push(v - 2, v - 1, v, v, v - 1, v + 1);
          }
        }
      } else if(highT>lowT) ribbon(-edge, edge, 0, 0, materialId);
      if (highT > lowT && raisedWalk) drawWalk(s, arcs, start, end, left, side, walk);
      if (approachA?.giveWay && approachA.s === s) giveWay(approachA, approachB);
      if (approachB?.giveWay && approachB.s === s) giveWay(approachB, approachA);
      // 让行三角尖端指向驶近环岛的车辆。双向路只占进入的半幅，出口不画。
      function giveWay(arm, other) {
        if (e.length - arm.cut - (other?.cut || 0) < 1.3) return;
        const width = 2 * s.half * arm.giveWay - .7;
        const count = Math.max(2, Math.floor(width / .74));
        const out = junctionStation(arm, arm.cut + .37), tip = junctionStation(arm, arm.cut + 1.04);
        for (const p of [out, tip]) {
          arcFrame(p.s, p.t, roadArcs(ground.roads, p.s), p);
          p.z = ground.roadHeight(p.s, p.t) + .052;
          p.slope = ground.crossSlope(p.s, p.t, p.nx, p.ny);
          p.at = runStation(e, p.s.along + p.t * p.s.len);
        }
        const k = positions.length / 3;
        function vertex(p, d) {
          const lateral = d * arm.dir;
          positions.push(p.x + p.nx * lateral - x, p.z + p.slope * lateral, y - p.y - p.ny * lateral);
          section.push(lateral / s.half, p.at, 1.85);
        }
        for (let i = 0; i < count; i++) {
          const d = s.half - .35 - (i + .5) * width / count;
          vertex(out, d + .245);
          vertex(out, d - .245);
          vertex(tip, d);
          const j = k + 3 * i;
          indices.push(j, j + 1, j + 2);
        }
      }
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
          const close = e.length < 48 && (nodeA || nodeB);
          const count = Math.ceil(((b - a) * s.len) / (band === 1 && !close ? 8 : 1.25));
          for (let i = 1; i <= count; i++) guideRows.push(i === count ? b : a + ((b - a) * i) / count);
        }
        addArcRows(guideRows, s, arcs);
        for (let j = 0; j < guideRows.length; j++) {
          const t = guideRows[j], normal = t === 0 ? start : t === 1 ? end : left;
          const { x: px, y: py, nx, ny } = arcFrame(s, t, arcs, frame, normal);
          const station = visit.start + Math.abs(t - visit.a) * s.len, pace = advice(navigation, station, guide) / 100;
          const junction = (lowT > 0 && t <= lowT) || (highT < 1 && t >= highT) ||
            (e.length < 48 && (nodeA || nodeB));
          // 砂石路拱高出两侧 5 cm。以路冠定中线高度，两侧只保留横坡差。
          const h = junction ? junctionGuide(ground, s, t, px, py) : ground.roadHeight(s, t) + .096;
          const tilt = shaped && !junction ? .5 * (ground.roadSurface(s, t, 1.45) - ground.roadSurface(s, t, -1.45))
            : 1.45 * ground.crossSlope(s, t, nx, ny);
          for (const sign of [-1, 1]) {
            const off = Math.min(1.45, innerLimit(arcs, s, t, sign)) * sign;
            positions.push(px - x + nx * off, h + sign * tilt, y - py - ny * off);
            section.push(off, station, 6 + pace);
          }
          const k = begin + j * 2;
          if (j) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
        }
      }
      lanes.fill(positions.length / 3, layout);
      if (cacheable) remember(s, p0, i0, kind + (nodeA ? 256 : 0) + (nodeB ? 512 : 0));
      if (highT<=lowT){yield;continue;}
      if (attr[4]) {
        for (const sign of [-1, 1]) ribbon(sign * side, sign * side, 0, -.6, 2);
        if (e.lift || s.otherLevel) ribbon(-side, side, -.6, -.6, 2);
      }
      if (attr[5]) {
        // 交叉口只裁剪铺装。若连拱顶一起裁，入口和衬砌之间会留下几米长的亮缝。
        const startGap = s.i === 0 && portalA && lowT > 0;
        const endGap = s.i === e.segs.length - 1 && portalB && highT < 1;
        if (startGap) { rows.unshift(0); heights.unshift(null); tilts.unshift(null); }
        if (endGap) rows.push(1);
        for (let i = 1; i < arch.length; i++)
          ribbon(arch[i - 1][0] * side, arch[i][0] * side, arch[i - 1][1], arch[i][1], 3);
        if (startGap) { rows.shift(); heights.shift(); tilts.shift(); }
        if (endGap) { rows.pop(); heights.pop(); tilts.pop(); }
        // 两侧的混凝土路缘台，盖住墙脚露出来的地表。
        const curb = s.half < 2.5 ? .25 : .75;
        for (const sign of [-1, 1]) {
          ribbon(sign * (side - curb), sign * (side - curb), 0, .3, 3);
          ribbon(sign * (side - curb), sign * side, .3, .36, 3);
        }
        ribbon(-side * 0.96, side * 0.96, 5.43, 5.43, 4);
        const paired = tunnelSides(ground.roads, e);
        for (const sign of [-1, 1]) {
          const bank = paired.has(sign) ? .1 : 9;
          ribbon(sign * side * .96, sign * (side + bank), 5.43, -1.2, 4);
        }
        for (const exit of [0, 1])
          if (exit ? portalB && s.i === e.segs.length - 1 : portalA && s.i === 0) {
            const { x:cx, y:cy, z, slope, out, normal, negative, positive } = portalProfile(ground, s, exit);
            const px = cx - x, py = y - cy;
            let k = positions.length / 3;
            const emit = (off, h, depth = 0, finish = 2) => {
              const { tx, ty } = off < 0 ? negative : positive;
              positions.push(px + normal[0] * off + tx * depth, z + h + slope * Math.max(-side, Math.min(side, off)), py - normal[1] * off - ty * depth);
              if (finish === 2) section.push(0, 0, finish);
              else section.push(h, off + side + 1, finish);
            };
            // 面墙略伸出覆土坡脚，沿拱肩连续收口。路口法线与隧道轴线不一致时，
            // 顶上的草坡也不能从墙面切出一条缝。
            for (let i = 0; i < arch.length; i++) {
              const [o, h] = arch[i];
              const rim = Math.max(-1, Math.min(1, o / .75)) * (side + ((o < 0 ? negative : positive).tight ? .32 : .92));
              const crown = Math.min(5.55, h * 1.31);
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
              const oo = o * (side + ((o < 0 ? negative : positive).tight ? .22 : .5)), oh = h > 1 ? h + .5 : h;
              // 内缘与衬砌共用拼接法向和四厘米铺装高，不能沿直线外推留下亮缝。
              positions.push(px + normal[0] * (o * side), z + .04 + h + slope * (o * side), py - normal[1] * (o * side));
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
            for (const { dx, dy, points, tight } of [negative, positive]) {
              let previous;
              const dz = -dy;
              for (const { x:cx, y:cy, top, foot, reach, distance } of points) {
                const wx = cx - x, wz = y - cy;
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
                place(tight ? .08 : .48, top + .055, 2.48);
                place(tight ? .08 : .48, top + .055, 4);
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
      lanes.fill(positions.length / 3, 0);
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
    lanes.fill(positions.length / 3, 0);
    // 大城离场时分次归还后台数组，避免把多次大块拷贝挤在提交之前。
    for (const buffer of buffers[staging]) if (buffer.trim()) yield;
    const g = new T.BufferGeometry();
    g.setAttribute('position', positions.attribute());
    g.setAttribute('section', section.attribute());
    g.setAttribute('crossSection', lanes.attribute());
    g.setIndex(indices.attribute());
    yield* roadBounds(g, boxes[staging], groups[staging]);
    if (id !== sequence) return;
    if (world.geo.version !== version || world.spring !== spring || climate.u.detailLevel.value !== tier) {
      tag = '';
      return;
    }
    staging = 1 - staging;
    mesh.geometry.dispose();
    mesh.geometry = g;
    mesh.boundingSphere = g.boundingSphere;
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
      scatter(x-anchor[0], anchor[1]-y);
      snow(x-anchor[0], anchor[1]-y);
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
