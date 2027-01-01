import { apronEdge } from './airport-apron.js';
import { westLava } from './projection.js';
import { springs } from '../game/discovery-models.js';
import { texture } from './data.js';
import { foot } from './roads.js';
import { arcFrame, arcHit, roadArcs, trimArcBank } from './road-arc.js';
import { lowArch, roadElevation, roadOffset } from './road-grade.js';
import { tunnelCover } from './tunnel-cover.js';
import { junctionEnd, junctionGrade, junctionStation, junctionSurface } from './road-junction.js';
import { profiledRoad, roadSurfaceHeight, setRoadSection, smoothFraction, vergeHeight } from './road-section.js';

import { basinWater, waterline } from './harbours.js';

export const bedSize = 192,
  bedStep = 2,
  outerSize = 544,
  outerStep = 8,
  bedTextureWidth = 1024;
function roadbed(size, step, stride, data) {
  return {
    size,
    step,
    stride,
    data,
    spare: new Float32Array(data.length),
    weights: new Uint8Array(data.length),
    spareWeights: new Uint8Array(data.length),
    x: -1e6,
    y: -1e6,
    generation: 0,
  };
}
// 顺序也要相同。窗口跨过路网索引格时两段路的遍历顺序可能改变，
// 在路口等距的采样点上，后写入的路段获胜。
function sameSegments(a, b) {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function copyBlock(bed, width, to, from) {
  const { size, data, weights, spare, spareWeights } = bed;
  for (let row = 0; row < width; row++, to += size, from += size) {
    for (let i = 0; i < width; i++) {
      spare[to + i] = data[from + i];
      spareWeights[to + i] = weights[from + i];
    }
  }
}
function gradeRadius(s, profiled = profiledRoad(s)) {
  return s.half + (s.edge.attr[5] ? 13 : (profiled || s.edge.attr[4] || s.edge.lift || s.edge.cut) ? 12 : 6);
}
// 长隧道远端的高程可能在随车移动的 3–3.75 km 混合带内。
// 同一窗口的路面与覆土使用同一取样中心和断面缓存，不随任务执行次序改变。
export function roadSample(ground, focusX, focusY) {
  const sample = Object.create(ground);
  sample.geo = Object.create(ground.geo);
  sample.geo.focusX = focusX;
  sample.geo.focusY = focusY;
  if (ground.geo.fine) {
    sample.geo.fine = Object.create(ground.geo.fine);
    sample.geo.fine.geo = sample.geo;
  }
  sample.profiles = Array.from({ length: 1024 }, () => ({ key: null }));
  sample.crossProfiles = Array.from({ length: 1024 }, () => ({ key: null }));
  return sample;
}
export function relief(x, y, type) {
  if (type < 2) return 0;
  const amp = type === 3 ? 0.23 : type === 5 ? 0.14 : 0.065;
  const moss = type === 5 || (type === 3 && westLava(x, y));
  const lava = moss
    ? 0.43 *
        Math.sin(x * 0.25 + y * 0.17 + 0.84 * Math.sin(y * 0.41)) *
        Math.sin(-x * 0.21 + y * 0.39 + 0.76 * Math.sin(x * 0.18)) +
      0.15 * Math.sin(x * 0.71 - y * 0.49)
    : 0;
  // 米湖南岸是平整的草岸和湖水，不起草丘（否则水边冒出一片点阵）。
  const hummock =
    (type === 6 || type === 7) && Math.abs(x - 590974) + Math.abs(y - 565134) > 1400
      ? 0.24 * smoothFraction(apronEdge(x, y) / 4) * (0.5 + 0.5 * Math.sin(x * 0.74 + Math.sin(y * 0.49)) * Math.cos(y * 0.87 + x * 0.13)) ** 3
      : 0;
  return hummock + lava + amp * (Math.sin(x * 0.31 + y * 0.19) * 0.4 + Math.sin(x * 0.081 - y * 0.117) * 0.6);
}
export class Ground {
  constructor(geo, roads, jobs) {
    this.geo = geo;
    this.roads = roads;
    this.jobs = jobs;
    // 行驶时重复覆盖短路段的纵断面缓存，避免清空大表后重新分配。
    this.profiles = Array.from({ length: 1024 }, () => ({ key: null, k: -1, version: -1, h0: 0, h1: 0 }));
    this.crossProfiles = Array.from({ length: 1024 }, () => ({ key: null }));
    this.sectionEnds = new WeakMap();
    this.contactSection = {};
    this.gradeFrame = {};
    // 两档路床按行连续存入同一浮点纹理，物理与地形读取同一批已完成的高程。
    const outerLength = outerSize * outerSize;
    const bedRows = Math.ceil((outerLength + bedSize * bedSize) / bedTextureWidth);
    const heights = new Float32Array(bedTextureWidth * bedRows);
    this.bedTexture = texture(heights, bedTextureWidth, bedRows);
    this.beds = [
      roadbed(bedSize, bedStep, 64, heights.subarray(outerLength, outerLength + bedSize * bedSize)),
      roadbed(outerSize, outerStep, 256, heights.subarray(0, outerLength)),
    ];
  }
  natural(x, y, type = this.geo.type(x, y), noise = relief(x, y, type)) {
    const base = this.geo.base(x, y);
    let h = this.geo.localPlace?.height?.(x,y,base,noise) ?? base + noise;
    if (h < 8) h += (waterline - h) * basinWater(x, y);
    const s = this.spring;
    if (!s || Math.abs(x-s.x)+Math.abs(y-s.y)>s.r*3) return h;
    const dx=x-s.x, dy=y-s.y;
    const d=Math.hypot(dx*s.cs+dy*s.sn,(dx*s.sn-dy*s.cs)/.76)/s.r;
    const a=Math.max(0,Math.min(1,(1.59-d)/.40));
    return h + Math.min(0,this.springBase-1.05-h)*a*a*(3-2*a);
  }
  height(x, y) {
    const h = this.natural(x, y);
    for (const bed of this.beds) {
      const u = (x - bed.x) / bed.step,
        v = (y - bed.y) / bed.step;
      if (u >= 0 && v >= 0 && u < bed.size - 1 && v < bed.size - 1) {
        const i = Math.floor(u),
          j = Math.floor(v),
          k = j * bed.size + i,
          d = bed.data;
        const a = u - i,
          b = v - j;
        return (
          h +
          (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) +
          (d[k + bed.size] * (1 - a) + d[k + bed.size + 1] * a) * b
        );
      }
    }
    return h;
  }
  roadHeight(s, t) {
    const base = this.baseGrade(s, t);
    const e = s.edge, at = s.along + s.len * t;
    if (Math.min(at, e.length - at) > 72 || !this.roads.links) return base;
    const [a, b] = this.sectionJoins(e);
    const start = a.grade ? a.cut : 0, end = e.length - (b.grade ? b.cut : 0);
    if ((!a.grade || at - start >= 32) && (!b.grade || end - at >= 32)) return base;
    const x = s.x + s.dx * t, y = s.y + s.dy * t;
    const blend = Math.min(e.attr[4] ? 12 : 32, end - start);
    let h = base;
    if (a.grade && at - start < blend)
      h += (junctionGrade(this, a.grade, x, y) - base) * smoothFraction((start + blend - at) / blend);
    if (b.grade && end - at < blend)
      h += (junctionGrade(this, b.grade, x, y) - base) * smoothFraction((at + blend - end) / blend);
    return h;
  }
  baseGrade(s, t) {
    const edge = s.edge, station = s.along + s.len * t;
    const offset = edge.cut || edge.lift ? roadOffset(edge, station) : 0;
    const base = roadElevation(this, s, t) + offset;
    if (edge.attr[3] !== 1 || !profiledRoad(s)) return base;
    const ends = this.sectionJoins(edge);
    const fork = ends[0].fork || ends[1].fork;
    if (!fork) return base;
    const d = ends[0].fork ? station : edge.length - station;
    if (d >= fork.end) return base;
    const q = junctionStation(fork.other, d);
    return base + (roadElevation(this, q.s, q.t) + offset - base) * smoothFraction((fork.end - d) / (fork.end - fork.split));
  }
  sectionJoins(edge) {
    let ends = this.sectionEnds.get(edge);
    if (ends) return ends;
    ends = [1, -1].map((dir) => {
      const arm = junctionEnd(this.roads, edge, dir);
      if (!arm) return { cut: -Infinity, normal: null };
      const node = dir > 0 ? edge.a : edge.b;
      const through = arm.through && this.roads.links[node].every(([other]) => !(other.attr[4] || other.attr[5]));
      return { cut: through ? -Infinity : arm.cut, normal: through ? arm.normal : null, fork: arm.fork,
        grade: arm.grade };
    });
    this.sectionEnds.set(edge, ends);
    return ends;
  }
  // 进口处延续路口平面的横坡，然后逐渐转到本路的排水路拱。
  crossSlope(s, t, nx, ny) {
    const e = s.edge, at = s.along + s.len * t;
    if (Math.min(at, e.length - at) > 52 || !this.roads.links) return 0;
    const [a, b] = this.sectionJoins(e);
    const start = a.grade ? a.cut : 0, end = e.length - (b.grade ? b.cut : 0);
    const blend = Math.min(12, end - start);
    if (blend <= 0 || ((!a.grade || at - start >= blend) && (!b.grade || end - at >= blend))) return 0;
    if (nx === undefined) ({ nx, ny } = arcFrame(s, t, roadArcs(this.roads, s), this.gradeFrame));
    let slope = 0;
    if (a.grade && at - start < blend) {
      junctionGrade(this, a.grade, a.grade.x, a.grade.y);
      slope += (a.grade.gx * nx + a.grade.gy * ny) * smoothFraction((start + blend - at) / blend);
    }
    if (b.grade && end - at < blend) {
      junctionGrade(this, b.grade, b.grade.x, b.grade.y);
      slope += (b.grade.gx * nx + b.grade.gy * ny) * smoothFraction((at + blend - end) / blend);
    }
    return slope;
  }
  roadSection(s, t, sign, out, center = this.roadHeight(s, t) + 0.04) {
    const tilt = sign * this.crossSlope(s, t);
    if (!profiledRoad(s)) return setRoadSection(out, s, center, 0, 0, 0, tilt);
    const edge = s.edge,
      station = s.along + s.len * t,
      ends = this.sectionJoins(edge);
    const a = ends[0], b = ends[1];
    const toJunction = Math.min(station - (a.fork?.sign === sign ? a.fork.split : a.cut),
      edge.length - station - (b.fork?.sign === sign ? b.fork.split : b.cut));
    const fade = smoothFraction((toJunction - 0.08) / 12);
    const offset = edge.cut || edge.lift ? roadOffset(edge, station) : 0;
    // 低处留出驶离公路的缓坡，升高后让挡墙接替路堤。护栏和挡墙共用路肩外缘。
    const retain = s.retaining === sign ? smoothFraction((offset - .45) / 1.1) : 0;
    if (!fade || retain === 1) return setRoadSection(out, s, center, 0, 0, 0, tilt);
    // 每隔约32米从中心向两侧取原始高程。弯道接点沿共同的法向采样，两段共用同一截面。
    const steps = Math.ceil(s.len / 32),
      interval = Math.min(steps - 1, Math.floor(t * steps));
    const pair = this.crossProfiles[(edge.id * 53 + s.i * 29 + interval) & 1023],
      geo = this.geo;
    const sampleOffset = s.half + 12;
    if (pair.key !== s || pair.interval !== interval || pair.version !== geo.version) {
      pair.key = s;
      pair.interval = interval;
      pair.version = geo.version;
      for (let j = 0; j < 2; j++) {
        const u = (interval + j) / steps,
          x = s.x + s.dx * u,
          y = s.y + s.dy * u,
          base = geo.base(x, y);
        let nx = -s.dy / s.len,
          ny = s.dx / s.len;
        if (u === 0 || u === 1) {
          const other = edge.segs[s.i + (u === 0 ? -1 : 1)];
          if (other) {
            nx -= other.dy / other.len;
            ny += other.dx / other.len;
          } else if (ends[u].normal) [nx, ny] = ends[u].normal;
          const len = Math.hypot(nx, ny);
          if (len > 0.01) {
            nx /= len;
            ny /= len;
          }
        }
        const left = (geo.base(x + nx * sampleOffset, y + ny * sampleOffset) - base) / sampleOffset;
        const right = (geo.base(x - nx * sampleOffset, y - ny * sampleOffset) - base) / sampleOffset;
        if (j) {
          pair.left1 = left;
          pair.right1 = right;
        } else {
          pair.left0 = left;
          pair.right0 = right;
        }
      }
    }
    const f = t * steps - interval;
    const left = pair.left0 + (pair.left1 - pair.left0) * f;
    const right = pair.right0 + (pair.right1 - pair.right0) * f;
    const bank = sign * Math.max(-0.014, Math.min(0.014, (left - right) * 0.065));
    const weight = fade * (1 - retain);
    setRoadSection(out, s, center, (sign > 0 ? left : right) - offset / sampleOffset, bank, weight, tilt);
    if (offset) out.fillWidth = Math.max(out.fillWidth, Math.min(11, 4 + Math.abs(offset) * 1.25) * weight);
    trimArcBank(this.roads, s, t, sign, out);
    return out;
  }
  roadSurface(s, t, offset, frame) {
    const section = this.contactSection, sign = offset < 0 ? -1 : 1;
    const profiled = profiledRoad(s);
    if (profiled) this.roadSection(s, t, sign, section);
    if (!profiled || !section.shaped) {
      const { x, y, nx, ny } = frame || arcFrame(s, t, roadArcs(this.roads, s), this.gradeFrame);
      const junction = junctionSurface(this.roads, s, t, x + nx * offset, y + ny * offset, this);
      if (junction !== null) return junction;
      // 街道、桥隧没有路拱，离开路口后只有在衔接横坡时才需要展开断面。
      if (!profiled) {
        const center = this.roadHeight(s, t) + .04;
        const tilt = sign * this.crossSlope(s, t, nx, ny);
        if (tilt === 0) return center;
        setRoadSection(section, s, center, 0, 0, 0, tilt);
      }
    }
    return roadSurfaceHeight(section, offset);
  }
  // 传送或重置时没有上一帧车高。用车头方向选择桥上或桥下，四轮按同一层落地。
  spawnHeight(x, y, heading) {
    const hit = this.roads.nearest(x, y, 12);
    if (!hit?.s.otherLevel || hit.d > hit.s.half + .85) return Infinity;
    const fx = Math.sin(heading), fy = Math.cos(heading);
    const alignment = s => Math.abs(fx * s.dx + fy * s.dy) / s.len;
    let best = hit, score = alignment(hit.s);
    for (const s of hit.s.otherLevel) {
      const q = foot(s, x, y), a = alignment(s);
      if (q.d < s.half + .85 && a > score) {
        best = q;
        score = a;
      }
    }
    return this.roadHeight(best.s, best.t);
  }
  roadHit(x, y, radius, result) {
    const previous = result.s;
    const hit = this.roads.nearest(x, y, radius, result);
    if (!hit) {
      result.s = null;
      return null;
    }
    // 在立交重叠处沿已进入的路面行驶，横向距离不能决定上下层。
    if (previous && previous.edge !== hit.s.edge && (previous.edge.attr[4] || hit.s.edge.attr[4])) {
      const same = foot(previous, x, y);
      if (same.t > 0 && same.t < 1 && same.d < previous.half + 0.65)
        Object.assign(result, same);
    }
    arcHit(this.roads, hit, x, y);
    // 分岔的桥面仅相隔一条车道。弯道圆顺后，原始折线最近的桥面未必仍是最近的。
    if (hit.s.edge.lift && hit.s.edge.attr[4] && hit.d > .5) {
      for (const s of this.roads.segments(x, y, 6)) {
        if (!s.edge.attr[4] || s.edge === hit.s.edge) continue;
        const q = foot(s, x, y);
        if (q.d < hit.d + .8 && arcHit(this.roads, q, x, y).d < hit.d) Object.assign(hit, q);
      }
    }
    return hit;
  }
  contact(x, y, bodyHeight = Infinity, result = { nearest: {} }) {
    // 只在离开车道后用已显示的铺地抬高接触面，水深和桥面仍由原逻辑决定。
    const q = this.surfaceContact(x, y, bodyHeight, result);
    if (!q.hit && this.geo.cityPaving) q.h = this.geo.cityPaving(x, y, q.h);
    return q;
  }
  surfaceContact(x, y, bodyHeight, result) {
    result.gravelFraction = 0;
    result.sidewalk = false;
    const hit = this.roadHit(x, y, 14, result.nearest);
    if (hit) {
      // 下穿和地面道路在平面上相交。车身所在层优先，四轮不能各按最近的中线选层。
      if (hit.s.otherLevel && Number.isFinite(bodyHeight) && Math.abs(this.roadHeight(hit.s, hit.t) - bodyHeight) > 2) {
        const q = this.roads.nearest(x, y, 12, result.level ??= {}, hit.s.otherLevel);
        // 下层路边还有步道和边坡。离开车道时继续按下层断面取高，直到自然接回地形。
        if (q && Math.abs(this.roadHeight(q.s, q.t) - bodyHeight) <= 2) {
          const bounded = q.s.edge.attr[4] || q.s.edge.attr[5];
          if (!bounded || q.d < q.s.half + .85) Object.assign(hit, arcHit(this.roads, q, x, y));
        }
      }
      const s = hit.s,
        sign = (y - hit.y) * s.dx - (x - hit.x) * s.dy < 0 ? -1 : 1;
      const section = this.roadSection(s, hit.t, sign, this.contactSection);
      const edge = section.half + section.shoulder;
      if (!section.shaped) {
        const junction = junctionSurface(this.roads, s, hit.t, x, y, this, result);
        if (junction !== null && (!s.edge.attr[4] || junction < bodyHeight + 1.4)) {
          result.h = junction;
          result.hit = result.sidewalk ? null : hit;
          return result;
        }
      }
      if (hit.d <= edge) {
        const h = roadSurfaceHeight(section, hit.d);
        if (!s.edge.attr[4] || h < bodyHeight + 1.4) {
          result.h = h;
          result.hit = hit;
          result.gravelFraction = s.edge.attr[2] ? 1 : 0;
          return result;
        }
      } else if (!s.edge.attr[4] && !s.edge.attr[5] && (section.shaped || s.retaining !== sign)) {
        const outside = hit.d - edge,
          walk = s.edge.street ? (s.edge.village ? 0.83 : 1.48) : 0;
        if (outside < walk) {
          result.sidewalk = true;
          result.h = roadSurfaceHeight(section, edge) + 0.14 * smoothFraction(outside / 0.18) + (0.01 * outside) / walk;
          result.hit = null;
          return result;
        }
        const span = Math.min(14 - edge - walk, section.shaped ? section.fillWidth + 1.5 : 3.5);
        const u = outside - walk;
        if (u < span) {
          const shoulderZ = roadSurfaceHeight(section, edge) + (walk ? 0.15 : 0);
          const target = section.shaped ? vergeHeight(section, hit.d, this.natural(x, y)) : shoulderZ;
          const blend = section.shaped
            ? smoothFraction(1 - (span - u) / Math.min(1.5, span))
            : smoothFraction(u / span);
          result.h = blend ? target + (this.height(x, y) - target) * blend : target;
          result.hit = null;
          return result;
        }
      }
    }
    result.h = this.height(x, y);
    result.hit = null;
    return result;
  }
  update(x, y) {
    const cell = Math.floor(x/128)+Math.floor(y/128)*8192;
    if(cell !== this.springCell || this.springVersion !== this.geo.version) {
      this.springCell=cell;
      this.springVersion=this.geo.version;
      this.spring=springs.find(s=>Math.abs(s.x-x)<260 && Math.abs(s.y-y)<260);
      if(this.spring) this.springBase=this.geo.base(this.spring.x,this.spring.y);
    }
    for (const bed of this.beds) {
      const origin = (v) => Math.round(v / bed.stride) * bed.stride - (bed.size * bed.step) / 2;
      const bx = origin(x),
        by = origin(y),
        tag = bx + ',' + by + ',' + this.geo.version;
      if (bed.tag === tag && bed.requestSpring === this.spring) continue;
      bed.tag = tag;
      bed.requestSpring = this.spring;
      const near = bed.step === bedStep;
      const current = bed.current;
      const request = { bx, by, version: this.geo.version, spring: this.spring, focusX: this.geo.focusX, focusY: this.geo.focusY };
      // 斜过格角时，几帧内可能连续切两次。当前窗口仍覆盖车位就先完成，再追最新位置。
      // 近层半宽 192 米。两步内旧中心到车位每轴最多 160 米，仍有 32 米余地。
      // 传送到更远位置或地形换版时立即放弃后台作业。
      if (near && current && request.version === current.version && request.spring === current.spring &&
          Math.max(Math.abs(bx - current.bx), Math.abs(by - current.by)) <= 2 * bed.stride) {
        bed.pending = bx === current.bx && by === current.by ? null : request;
        continue;
      }
      bed.current = bed.pending = null;
      this.jobs.add(this.follow(bed, ++bed.generation, request), near ? 1 : -1, 'roadbed', bed);
    }
  }
  *follow(bed, generation, request) {
    while (request && generation === bed.generation) {
      // 等到第一次执行前，另一张地形瓦片也可能已经到达。
      if (request.version !== this.geo.version || request.spring !== this.spring) return;
      bed.current = request;
      const { bx, by, focusX, focusY } = request;
      yield* this.grade(bed, bx, by, generation, focusX, focusY);
      if (generation !== bed.generation) return;
      request = bed.pending;
      bed.current = bed.pending = null;
    }
  }
  *grade(bed, bx, by, generation, focusX, focusY) {
    if (generation !== bed.generation) return;
    const { size, step, stride, spare: data, spareWeights: weights } = bed;
    const span = size * step, width = stride / step, columns = size / width;
    const version = this.geo.version, spring = this.spring;
    const stale = () => generation !== bed.generation || version !== this.geo.version || spring !== this.spring;
    // 两档都按各自平移的最小步长分块，每块 32×32 个点。新旧坐标完全对齐。
    // 路段名单仍取完整窗口，避免断面、交叉点和洞口被裁进另一块。
    const blocks = new Array(columns * columns), ordered = [], elevated = [];
    const tunnels = step === outerStep ? [] : null;
    let count = 0, longSpan = false;
    for (const s of this.roads.segments(bx + span / 2, by + span / 2, span / 2 + 24)) {
      if ((++count & 31) === 0) {
        yield;
        if (stale()) return;
      }
      // 长隧道或长桥的另一端可进入随车移动的 3–3.75 km 高程过渡带。
      // 即使地形版本没变，端点采样也可能改变整段纵坡及相邻引道。
      if ((s.edge.attr[4] || s.edge.attr[5]) && s.edge.length > 512) longSpan = true;
      if (s.edge.attr[4] && !s.edge.lift && !lowArch(s.edge)) continue;
      if (tunnels && s.edge.attr[5]) tunnels.push(s);
      if (s.edge.attr[4] && s.edge.lift) elevated.push(s);
      else ordered.push(s);
      if (longSpan) continue;
      const radius = gradeRadius(s), { x, y, dx, dy } = s;
      const left = Math.max(0, Math.floor((Math.min(x, x + dx) - bx - radius) / stride));
      const right = Math.min(columns - 1, Math.floor((Math.max(x, x + dx) - bx + radius) / stride));
      const bottom = Math.max(0, Math.floor((Math.min(y, y + dy) - by - radius) / stride));
      const top = Math.min(columns - 1, Math.floor((Math.max(y, y + dy) - by + radius) / stride));
      for (let j = bottom; j <= top; j++) for (let i = left; i <= right; i++)
        (blocks[j * columns + i] ??= []).push(s);
    }
    const old = version === bed.version && spring === bed.spring && bed.blocks;
    const shiftX = (bx - bed.x) / stride, shiftY = (by - bed.y) / stride;
    const section = {};
    for (let i = 0; i < data.length; i += 16384) {
      data.fill(0, i, i + 16384);
      weights.fill(0, i, i + 16384);
      yield;
      if (stale()) return;
    }
    const source = longSpan ? roadSample(this, focusX, focusY) : this;
    const changed = !longSpan && old?.length ? new Set() : null;
    const copied = changed && new Uint8Array(blocks.length);
    if (changed) for (let block = 0; block < blocks.length; block++) {
      if ((block & 7) === 0) {
        yield;
        if (stale()) return;
      }
      const group = blocks[block];
      if (!group) continue;
      const col = block % columns, row = Math.floor(block / columns);
      const u = col + shiftX, v = row + shiftY;
      if (u >= 0 && v >= 0 && u < columns && v < columns && sameSegments(old[v * columns + u], group)) {
        // 只读已发布的完整块。若中途传送，新的计算可以安全覆盖备用缓冲。
        copyBlock(bed, width, (row * size + col) * width, (v * size + u) * width);
        copied[block] = 1;
      } else for (const s of group) changed.add(s);
    }
    // 仍按原路网顺序遍历。按块逐个算会改变沿程取样的先后，尤其在路段边界。
    // 高架最后限制桥下填土的高度，避免后绘制的引道覆盖限高。
    for (const s of elevated) ordered.push(s);
    yield* source.gradeSegments(bed, ordered, bx, by, changed, copied, section, stale);
    if (stale()) return;
    const cover = tunnels?.length ? yield* tunnelCover(source, tunnels, bx, by, span) : undefined;
    if (stale()) return;
    if (tunnels) bed.cover = cover;
    bed.x = bx;
    bed.y = by;
    bed.version = version;
    bed.spring = spring;
    bed.blocks = longSpan ? null : blocks;
    bed.spareWeights = bed.weights;
    bed.weights = weights;
    bed.data.set(data);
    this.bedTexture.needsUpdate = true;
  }
  *gradeSegments(bed, group, bx, by, changed, copied, section, stale) {
    const { size, step, stride, spare: data, spareWeights: weights } = bed;
    const width = stride / step, columns = size / width;
    let samples = 0, widths = 0, scanned = 0, count = 0;
    for (const s of group) {
      if ((++count & 127) === 0) {
        yield;
        if (stale()) return;
      }
      if (changed && !changed.has(s)) continue;
      const bridge = s.edge.attr[4];
      const { x: sx, y: sy, dx, dy, len } = s;
      const profiled = profiledRoad(s);
      const radius = gradeRadius(s, profiled), radius2 = radius * radius;
      const len2 = len * len, shoulder = s.edge.attr[5] ? 11 : s.edge.lift || s.edge.cut ? 10 : 5;
      const legacyEnd = s.half + shoulder + (s.edge.attr[5] ? 2 : 1);
      const x0 = Math.max(0, Math.floor((Math.min(sx, sx + dx) - bx - radius) / step));
      const x1 = Math.min(size - 1, Math.ceil((Math.max(sx, sx + dx) - bx + radius) / step));
      const y0 = Math.max(0, Math.floor((Math.min(sy, sy + dy) - by - radius) / step));
      const y1 = Math.min(size - 1, Math.ceil((Math.max(sy, sy + dy) - by + radius) / step));
      // 每批最多算八个完整断面或十六次宽度。窄路换行时无需反复让出线程。
      // 长斜线的包围框可能大半是空的，仍按扫描格数限制单批工作量。
      for (let j = y0; j <= y1; j++) {
        const y = by + j * step,
          v = y - sy;
        const row = Math.floor(j / width) * columns;
        for (let i = x0; i <= x1; i++) {
          if (copied && copied[row + Math.floor(i / width)]) {
            i = (Math.floor(i / width) + 1) * width - 1;
            continue;
          }
          if (samples === 8 || widths === 16 || scanned === 128) {
            yield;
            if (stale()) return;
            samples = widths = scanned = 0;
          }
          scanned++;
          const x = bx + i * step,
            u = x - sx;
          const t = Math.min(1, Math.max(0, (u * dx + v * dy) / len2));
          const squared = (u - t * dx) ** 2 + (v - t * dy) ** 2;
          if (squared > radius2) continue;
          const d = Math.sqrt(squared),
            k = j * size + i;
          // 高架桥只削掉从桥头伸来的填土，不能压住下层的路床或抬高原有地形。
          if (bridge && s.edge.lift) {
            if (d < s.half + 1.8 && data[k] > 0)
              data[k] = Math.min(data[k], this.roadHeight(s, t) - .65 - this.natural(x, y));
            continue;
          }
          // 交叉处单值地形只托住下层。上层由自己的路面网格承载。
          const stacked = (s.otherLevel || s.edge.cut || s.edge.lift) && d < s.half + 2.5;
          const priority = stacked ? 255 : Math.min(254, Math.round(255 - 220 * Math.min(1, d / radius)));
          if (priority < weights[k]) continue;
          // 路肩外的搜索半径按最宽断面留足。先取宽度，超出真实坡脚就不再采样路面和地形高度。
          const sign = v * dx - u * dy < 0 ? -1 : 1;
          if (profiled) {
            widths++;
            this.roadSection(s, t, sign, section, 0);
          }
          const fade = profiled ? section.shapeWeight : 0;
          const shapedEnd = profiled ? section.half + section.shoulder + section.fillWidth : 0;
          if (d >= Math.max(fade < 1 ? legacyEnd : 0, shapedEnd)) continue;
          samples++;
          if (profiled) section.center = this.roadHeight(s, t) + .04;
          const type = this.geo.type(x, y);
          const noise = relief(x, y, type), natural = this.natural(x, y, type, noise);
          // 熔岩与草地交界的微起伏不连续。负向起伏不能被反向垫进路基，在另一侧顶穿铺装。
          const lava = type === 5 || (type === 3 && westLava(x, y));
          const clearance = bridge ? .5 : lava ? .32 + Math.max(0, -noise) :
            type === 6 || type === 7 ? .36 : .21;
          let delta = 0;
          if (fade < 1 && d < legacyEnd && s.retaining !== sign) {
            const w = Math.min(1, (legacyEnd - d) / shoulder);
            const road = profiled ? section.center - 0.04 : this.roadHeight(s, t);
            delta = (1 - fade) * w * (road - clearance - natural);
          }
          if (fade && d < shapedEnd) {
            const outside = d - section.half - section.shoulder;
            // 近处的沟坡与地形采用不同三角网，土层下留出余量，坡脚再接回原地面。
            const soilClearance = step === bedStep ? .18 * smoothFraction((shapedEnd - d) / 1.8) : 0;
            const allowance = Math.max(soilClearance, (1 - smoothFraction(Math.max(0, outside) / 2.8)) * clearance);
            let bedHeight = vergeHeight(section, d, natural);
            if (step === bedStep && section.ditchDepth && outside > -step && outside < section.ditchWidth + step) {
              // 沟底可能落在四个格点之间，格点要容纳其半格对角范围内的最低沟面。
              const reach = step * Math.SQRT1_2;
              const shift = Math.max(-reach, Math.min(reach, .48 * section.ditchWidth - outside));
              bedHeight = Math.min(bedHeight, vergeHeight(section, d + shift, natural));
            }
            delta += fade * (bedHeight - allowance - natural);
          }
          if (stacked) {
            const road = profiled ? section.center : this.roadHeight(s, t) + .04;
            const junction = fade ? null : junctionSurface(this.roads, s, t, x, y, this);
            delta = Math.min(delta, Math.min(road, junction ?? road) - .35 - natural);
            if (weights[k] === 255) delta = Math.min(delta, data[k]);
          }
          // 短桥只削去冒出桥面的土，保留桥下的河床，不把低洼处填成路堤。
          data[k] = bridge ? Math.min(0, delta) : delta;
          weights[k] = priority;
        }
      }
    }
  }
}
