import { westLava } from './projection.js';
import { springs } from '../game/discovery-models.js';
import { texture } from './data.js';
import { foot } from './roads.js';
import { roadElevation } from './road-grade.js';
import { junctionEnd, junctionSurface } from './road-junction.js';
import { profiledRoad, roadSurfaceHeight, setRoadSection, smoothFraction, vergeHeight } from './road-section.js';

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
    x: -1e6,
    y: -1e6,
    generation: 0,
  };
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
      ? 0.24 * (0.5 + 0.5 * Math.sin(x * 0.74 + Math.sin(y * 0.49)) * Math.cos(y * 0.87 + x * 0.13)) ** 3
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
  natural(x, y, type=this.geo.type(x, y)) {
    const h = this.geo.base(x, y) + relief(x, y, type);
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
    return roadElevation(this, s, t);
  }
  sectionJoins(edge) {
    let ends = this.sectionEnds.get(edge);
    if (ends) return ends;
    ends = [1, -1].map((dir) => {
      const arm = junctionEnd(this.roads, edge, dir);
      if (!arm) return { cut: -Infinity, normal: null };
      const node = dir > 0 ? edge.a : edge.b;
      const through = arm.through && this.roads.links[node].every(([other]) => !(other.attr[4] || other.attr[5]));
      return { cut: through ? -Infinity : arm.cut, normal: through ? arm.normal : null };
    });
    this.sectionEnds.set(edge, ends);
    return ends;
  }
  roadSection(s, t, sign, out) {
    const center = this.roadHeight(s, t) + 0.04;
    if (!profiledRoad(s)) return setRoadSection(out, s, center, 0, 0, 0);
    const edge = s.edge,
      station = s.along + s.len * t,
      ends = this.sectionJoins(edge);
    const toJunction = Math.min(station - ends[0].cut, edge.length - station - ends[1].cut);
    const fade = smoothFraction((toJunction - 0.08) / 12);
    if (!fade) return setRoadSection(out, s, center, 0, 0, 0);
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
    return setRoadSection(out, s, center, sign > 0 ? left : right, bank, fade);
  }
  roadSurface(s, t, offset) {
    const section = this.roadSection(s, t, offset < 0 ? -1 : 1, this.contactSection);
    if (!section.shaped) {
      const x = s.x + s.dx * t - (s.dy * offset) / s.len,
        y = s.y + s.dy * t + (s.dx * offset) / s.len;
      const junction = junctionSurface(this.roads, s, x, y, this);
      if (junction !== null) return junction;
    }
    return roadSurfaceHeight(section, offset);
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
        return Object.assign(result, same);
    }
    return hit;
  }
  contact(x, y, bodyHeight = Infinity, result = { nearest: {} }) {
    result.gravelFraction = 0;
    result.junctionWalk = false;
    const hit = this.roadHit(x, y, 14, result.nearest);
    if (hit) {
      const s = hit.s,
        sign = (y - hit.y) * s.dx - (x - hit.x) * s.dy < 0 ? -1 : 1;
      const section = this.roadSection(s, hit.t, sign, this.contactSection);
      const edge = section.half + section.shoulder;
      if (!section.shaped) {
        const junction = junctionSurface(this.roads, s, x, y, this, result);
        if (junction !== null && (!s.edge.attr[4] || junction < bodyHeight + 1.4)) {
          result.h = junction;
          result.hit = result.junctionWalk ? null : hit;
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
      } else if (!s.edge.attr[4] && !s.edge.attr[5]) {
        const outside = hit.d - edge,
          walk = s.edge.street ? (s.edge.village ? 0.83 : 1.48) : 0;
        if (outside < walk) {
          result.h = section.center + 0.14 * smoothFraction(outside / 0.18) + (0.01 * outside) / walk;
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
      if (bed.tag === tag) continue;
      bed.tag = tag;
      this.jobs.add(this.grade(bed, bx, by, ++bed.generation), bed.step === bedStep ? 1 : -1, 'roadbed', bed);
    }
  }
  *grade(bed, bx, by, generation) {
    if (generation !== bed.generation) return;
    const { size, step, spare: data, weights } = bed,
      span = size * step;
    for (let i = 0; i < data.length; i += 16384) {
      if (generation !== bed.generation) return;
      data.fill(0, i, i + 16384);
      weights.fill(0, i, i + 16384);
      yield;
    }
    const section = {};
    for (const s of this.roads.segments(bx + span / 2, by + span / 2, span / 2 + 24)) {
      yield;
      if (generation !== bed.generation) return;
      if (s.edge.attr[4]) continue;
      const { x: sx, y: sy, dx, dy, len } = s;
      const profiled = profiledRoad(s);
      const radius = s.half + (s.edge.attr[5] ? 13 : profiled ? 12 : 6);
      const radius2 = radius * radius,
        len2 = len * len,
        shoulder = s.edge.attr[5] ? 11 : 5;
      const x0 = Math.max(0, Math.floor((Math.min(sx, sx + dx) - bx - radius) / step));
      const x1 = Math.min(size - 1, Math.ceil((Math.max(sx, sx + dx) - bx + radius) / step));
      const y0 = Math.max(0, Math.floor((Math.min(sy, sy + dy) - by - radius) / step));
      const y1 = Math.min(size - 1, Math.ceil((Math.max(sy, sy + dy) - by + radius) / step));
      for (let j = y0; j <= y1; j++) {
        const y = by + j * step,
          v = y - sy;
        for (let left = x0; left <= x1; left += 8) {
          if (generation !== bed.generation) return;
          const end = Math.min(left + 8, x1 + 1);
          for (let i = left; i < end; i++) {
            const x = bx + i * step,
              u = x - sx;
            const t = Math.min(1, Math.max(0, (u * dx + v * dy) / len2));
            const squared = (u - t * dx) ** 2 + (v - t * dy) ** 2;
            if (squared > radius2) continue;
            const d = Math.sqrt(squared),
              k = j * size + i;
            // 离中心线近的路段决定路床，防止岔口另一支的路旁水沟压低通车面。
            const priority = Math.max(1, Math.round(255 - 220 * Math.min(1, d / radius)));
            if (priority < weights[k]) continue;
            const sign = v * dx - u * dy < 0 ? -1 : 1;
            if (profiled) this.roadSection(s, t, sign, section);
            const fade = profiled ? section.shapeWeight : 0;
            const legacyEnd = s.half + (s.edge.attr[5] ? 13 : 6);
            const shapedEnd = profiled ? section.half + section.shoulder + section.fillWidth : 0;
            if (d >= Math.max(fade < 1 ? legacyEnd : 0, shapedEnd)) continue;
            const type = this.geo.type(x, y);
            const natural = this.natural(x, y, type),
              clearance = type === 6 || type === 7 ? 0.36 : 0.21;
            let delta = 0;
            if (fade < 1 && d < legacyEnd) {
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
            data[k] = delta;
            weights[k] = priority;
          }
          yield;
        }
      }
    }
    if (generation !== bed.generation) return;
    bed.x = bx;
    bed.y = by;
    bed.data.set(data);
    this.bedTexture.needsUpdate = true;
  }
}
