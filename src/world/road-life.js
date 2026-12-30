import { fadeScenery } from './camera-fade.js';
import { sunlitMaterial } from './sunlit-material.js';
import * as T from 'three';
import { feedback, vehicleHit } from '../game/rival-motion.js';
import garage from '../generated/garage.js';
import fleet from '../generated/traffic.js';
import { farGeometry, loadCar } from '../fleet.js';
import { finishBatch, dropBatch } from '../render/instance-batch.js';
import { rivalMaterial, signalGeometry, signals } from '../game/rival-material.js';
import { SiteMesh, noise } from './site-mesh.js';
import { waterAnimals } from './water-animals.js';
import { birds } from './birds.js';
import { pasture } from './pasture.js';
import { animalDraw } from './animal-draw.js';
import { bridgeTraffic } from './single-bridge.js';
import { roundaboutTraffic } from './roundabout.js';
import { arcFrame, roadArcs } from './road-arc.js';
import { smoothFraction } from './road-section.js';
import { laneCount } from './road-markings.js';
import { canMerge, canPass, crossing, deadEnd, shoulder, sight } from './traffic-driver.js';
import { roadDirection, roundabouts, singleLane } from './directions.js';
import { project } from './projection.js';

const lengths = fleet.map((c) => c.length),
  widths = fleet.map((c) => c.width);
// 车流用环境车规格。玩家按车库车身算，和比赛一样扣掉后视镜外伸部分。
const bodyLength = v => lengths[v.type] ?? garage[v.id]?.length ?? 4;
const bodyWidth = v => widths[v.type] ?? (garage[v.id] ? garage[v.id].width * .92 : 1.74);
// 解码结束时玩家可能已经开到车位。车身重叠或即将在一秒内交会时，等双方错开再显形。
function roomToAppear(car, v) {
  if (Math.abs(car.h - v.h) > 2.4) return true;
  const dx = v.x - car.x, dy = v.y - car.y;
  const ax = car.ux ?? Math.sin(car.heading), ay = car.uy ?? Math.cos(car.heading);
  const vx = v.ux * v.speed - (car.vx ?? ax * car.speed), vy = v.uy * v.speed - (car.vy ?? ay * car.speed);
  // 两车在各自车道安全交会时可以呈现，即使车身长度超过两车间距。
  const side = dx * v.uy - dy * v.ux, end = side + vx * v.uy - vy * v.ux;
  const width = v.width + bodyWidth(car) * Math.abs(v.ux * ax + v.uy * ay) + bodyLength(car) * Math.abs(v.uy * ax - v.ux * ay);
  if (side * end > 0 && Math.min(Math.abs(side), Math.abs(end)) > width * .5 + .4) return true;
  const t = Math.max(0, Math.min(1, -(dx * vx + dy * vy) / Math.max(.01, vx * vx + vy * vy)));
  return Math.hypot(dx + vx * t, dy + vy * t) > (bodyLength(car) + v.length) * .5 + 1;
}
const everyday = [0xf1f2ef, 0xf1f2ef, 0xa9adb0, 0x54595e, 0x1b1d20, 0x1b1d20, 0x7c1a1c, 0x23405f, 0x8f8a78, 0x3d4a42];
/** 按常见程度挑一辆；高地公路只有越野车。 */
function pick(seed, highland) {
  const share = (c) => (highland && c.kind !== 'suv' ? 0 : c.share);
  let at = noise(seed, 7) * fleet.reduce((sum, c) => sum + share(c), 0);
  return Math.max(0, fleet.findIndex((c) => (at -= share(c)) < 0));
}
const shade = (type, seed) => ({ bus: 0xf0b310, truck: 0xf2f2ee, camper: 0xf2f2ee, tractor: noise(seed, 4) > .5 ? 0xb3271e : 0xeef0ef })[fleet[type].id] ?? everyday[Math.floor(noise(seed, 4) * everyday.length)];
const capital = project(64.13, -21.87);
function instance(root, geo, material, n) {
  const mesh = new T.InstancedMesh(geo, material, n);
  mesh.matrixAutoUpdate = false;
  mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(n * 3), 3);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.layers.enable(6); // 后视镜
  root.add(mesh);
  return mesh;
}
// 41 号路等公路从双向转为左右分幅时，两条单行道的中线在同一节点会合。
// 分流点两侧保持会车间距，再用一小段道路逐渐回到各自的车道中央。
function laneOffset(s, t, width, roads) {
  const edge = s.edge, single = singleLane(edge);
  const lanes = edge.attr[3] > 2 ? laneCount(edge) : 2;
  const right = lanes > 2 ? s.half * (1 - 1 / lanes) : s.half * .56;
  const base = single ? 0 : Math.max(.42, Math.min(s.half - width * .51, right));
  if (roundabouts.has(edge.id)) return base;
  const m = s.along + s.len * t, d = Math.min(m, edge.length - m);
  if (d >= 18) return base;
  const links = roads.links[m < edge.length * .5 ? edge.a : edge.b];
  if (!links) return base;
  // 环岛按中心线行驶。在让行线与出口之间渐变车道，短连接道的另一端保留本车道位置。
  if (!single && links.some(([arm]) => roundabouts.has(arm.id)))
    return base * smoothFraction(d / Math.min(9, edge.length * .5));
  if (!edge.attr[0]) return base;
  for (const [arm] of links) {
    if (arm === edge || arm.attr[0] !== edge.attr[0] || singleLane(arm) === single || roundabouts.has(arm.id)) continue;
    const k = 1 - d / 18;
    return base + (Math.min(1.55, width * .5 + .35) - base) * k * k * (3 - 2 * k);
  }
  return base;
}
const laneFrame = {};
function pose(v, ground, bridges, dt) {
  const s = v.s;
  const p = arcFrame(s, v.t, roadArcs(ground.roads, s), laneFrame);
  v.ux = p.ny * v.dir;
  v.uy = -p.nx * v.dir;
  const off = bridges.lane(s, v.t) * (laneOffset(s, v.t, widths[v.type], ground.roads) + (v.yieldOffset || 0));
  let x = p.x + v.uy * off, y = p.y - v.ux * off;
  // 多岔路和车道数变化处没有唯一的接续车道。沿新路前进，同时按实际行程并入，
  // 让碰撞、声源和车身共用同一位置，停下时不继续平移。
  if (dt && v.lateral !== undefined) {
    const step = v.speed * dt, limit = Math.min(step * .44, 3 * dt);
    const dx = x - v.x - v.ux * step, dy = y - v.y - v.uy * step;
    const d2 = dx * dx + dy * dy;
    if (d2 > limit * limit) {
      const k = 1 - limit / Math.sqrt(d2);
      x -= k * dx;
      y -= k * dy;
    }
  }
  v.x = x;
  v.y = y;
  v.lateral = -((x - p.x) * p.nx + (y - p.y) * p.ny);
  v.h = ground.roadSurface(s, v.t, -v.lateral, p);
}
// 车身的四条轴都要重叠才有接触，桥上桥下先按高度剔除。
function contact(car, v, following = false) {
  const dx = car.x - v.x;
  if (Math.abs(dx) > 12) return null;
  const dy = car.y - v.y;
  if (Math.abs(dy) > 12 || Math.abs(car.h - v.h) > 2.4) return null;
  const sx = car.ux ?? Math.sin(car.heading),
    sy = car.uy ?? Math.cos(car.heading);
  // 同向跟车过弯时车尾会外扫，只对可能接触的前车计算余量。
  const clearance = following && dx * sx + dy * sy < 0 && sx * v.ux + sy * v.uy > 0.65 ? 1.35 : 0;
  const length = bodyLength(car) + 2 * clearance,
    width = bodyWidth(car);
  let depth = Infinity,
    nx = 0,
    ny = 0;
  for (let axis = 0; axis < 4; axis++) {
    const ux = axis < 2 ? sx : v.ux, uy = axis < 2 ? sy : v.uy;
    const lateral = (axis & 1) === 1;
    const ax = lateral ? uy : ux, ay = lateral ? -ux : uy;
    const dist = dx * ax + dy * ay;
    const r =
      length * 0.5 * Math.abs(sx * ax + sy * ay) +
      width * 0.5 * Math.abs(sy * ax - sx * ay) +
      lengths[v.type] * 0.5 * Math.abs(v.ux * ax + v.uy * ay) +
      widths[v.type] * 0.5 * Math.abs(v.uy * ax - v.ux * ay);
    const overlap = r - Math.abs(dist);
    if (overlap <= 0) return null;
    if (overlap < depth) {
      depth = overlap;
      nx = ax * (dist >= 0 ? 1 : -1);
      ny = ay * (dist >= 0 ? 1 : -1);
    }
  }
  return { depth, nx, ny };
}
export function roadLife(scene, ground, climate, jobs) {
  const root = new T.Group();
  root.matrixAutoUpdate = false;
  scene.add(root);
  const mat = sunlitMaterial(fadeScenery(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })), climate);
  // 五十米内用中模，远处用小模；车型第一次出现时才下载
  const carPaint = sunlitMaterial(rivalMaterial(climate), climate), vehicles = new Map();
  function carMesh(type, near) {
    const key = type + (near ? '-far' : '-dot');
    let mesh = vehicles.get(key);
    if (!mesh) {
      mesh = instance(root, new T.BufferGeometry(), carPaint, 22);
      mesh.ready = false;
      vehicles.set(key, mesh);
      loadCar(fleet[type].id, near ? '-far' : '-dot').then((file) => jobs.add(farGeometry(file), 1, 'traffic').then(({ geometry }) => {
        mesh.geometry.dispose();
        mesh.geometry = signalGeometry(geometry, file, mesh.instanceMatrix.count);
        mesh.ready = true;
      })).catch((error) => { vehicles.delete(key); dropBatch(mesh); console.error(error); });
    }
    return mesh;
  }
  const animals = animalDraw(scene, ground, climate, jobs);
  const fields = pasture(ground), sky = birds(ground, climate), water = waterAnimals(ground);
  const fenceGeo = new SiteMesh();
  fenceGeo.box(0, 0, 0, 1, 1, 1, 0x937458);
  const fence = instance(root, fenceGeo.geometry(), mat, 240);
  fence.name = 'pastureFence';
  let traffic = [],
    tier = 2,
    stampX, stampY,
    timer = 0,
    sequence = 0;
  const metrics = { collisions: 0, penetrations: 0, npcYields: 0, spawned: 0, peak: 0 };
  const roads = ground.roads,
    tmp = new T.Object3D(),
    color = new T.Color();
  const junctions = roundaboutTraffic(roads), bridges = bridgeTraffic(roads);
  function allowed(s, dir) {
    const designated = roadDirection(s.edge.id);
    // 分隔道路和环岛的单向车道通常只有 3.8 米宽，不能当成窄双向路拒绝通行。
    if (designated && !s.edge.attr[2] && s.half >= 1.9 && s.edge.attr[6] !== 'construction') return dir === designated;
    return (s.half >= 2.5 || s.edge.highland || bridges.allows(s.edge)) && (!designated || dir === designated);
  }
  // 同时交给轮胎碰撞、环岛、反射、音频和擦身计分，避免对未画出的车作出反应。
  const visible = [];
  function visibleTraffic() {
    if (!traffic.some(v => v.cover === 0)) return traffic;
    visible.length = 0;
    for (const v of traffic) if (v.cover !== 0) visible.push(v);
    return visible;
  }
  function refresh(car, quality, lesson) {
    const cx = Math.floor(car.x / 300),
      cy = Math.floor(car.y / 300);
    if (stampX === cx && stampY === cy && quality === tier) return;
    stampX = cx;
    stampY = cy;
    tier = quality;
    traffic = traffic.filter((v) => Math.hypot(v.x - car.x, v.y - car.y) < 2900);
    const near = roads.nearest(car.x, car.y, 100);
    if (!near) return;
    const urban = Math.hypot(car.x - capital[0], car.y - capital[1]) < 13000;
    const cap = Math.max(
      1,
      Math.round(
        (urban ? 18 : near.s.edge.highland ? 2 : near.s.edge.attr[0] === '1' ? 8 : 5) *
          (quality === 0 ? 0.43 : 1),
      ),
    );
    // 过城区边界、换画质档时先退远车。已上屏的车继续行驶、渐隐，不能一帧清掉整条街。
    // 保留渐隐期间的接近距离，画质回升或折返时让原车平滑恢复。
    for (const v of traffic) v.retiring = false;
    for (let n = traffic.length; n > cap; n--) {
      let far = -1, distance = 290;
      for (let i = 0; i < traffic.length; i++) {
        const v = traffic[i];
        if (v.retiring) continue;
        const d = Math.hypot(v.x - car.x, v.y - car.y);
        if (d < 290 + (Math.abs(car.speed) + v.speed) * .7) continue;
        if (d > distance) { far = i; distance = d; }
      }
      if (far < 0) break;
      const v = traffic[far];
      if (v.cover > 0) v.retiring = true;
      else traffic.splice(far, 1);
    }
    for (let i = 0; i < cap * 4 && traffic.length < cap; i++) {
      const seed = ++sequence + cx * 31 + cy * 67;
      const dir = noise(seed, 3) > 0.5 ? 1 : -1,
        range = 125 + noise(seed, 2) ** 1.4 * 2450;
      const az = noise(seed, 21) * Math.PI * 2;
      const [x, y] =
        urban && i % 3 !== 0
          ? [car.x + range * Math.cos(az), car.y + range * Math.sin(az)]
          : roads.ahead(near, dir, range);
      const hit = roads.nearest(x, y, urban ? 80 : 12);
      if (
        !hit ||
        Math.hypot(hit.x - car.x, hit.y - car.y) < 80 ||
        // 车放在路上最近点 hit，不是取样点 (x, y)，间距要按 hit 算，否则会生成两辆叠在一起的车
        traffic.some((v) => Math.hypot(hit.x - v.x, hit.y - v.y) < 48)
      )
        continue;
      const direction = roadDirection(hit.s.edge.id) || (noise(seed, 8) > 0.5 ? 1 : -1);
      if (!allowed(hit.s, direction) || roundabouts.has(hit.s.edge.id) || bridges.lane(hit.s, hit.t) < 1) continue;
      // 第一段借车从 97 km/h 起步。给新手留出练习直道，只限制同车道前车的出生。
      const part = lesson?.segments.get(hit.s);
      if (part?.dir === direction) {
        const ahead = part.start + (hit.t - part.a) * direction * hit.s.len - lesson.progress;
        if (ahead > 0 && ahead < 700) continue;
      }
      const type = pick(seed, hit.s.edge.highland);
      // 刹车、并线和换模发生的先后各不相同，预留字段让整条车流共用一种对象布局。
      const v = {
        s: hit.s, t: hit.t, x: hit.x, y: hit.y, d: hit.d,
        id: sequence,
        type,
        length: lengths[type],
        width: widths[type],
        heavy: fleet[type].kind === 'heavy',
        electric: fleet[type].id === 'ev',
        dir: direction,
        speed: 9,
        fade: 0,
        shade: shade(type, seed),
        touch: false,
        yieldOffset: 0,
        pullOver: 0,
        ux: 0, uy: 0, h: 0, lateral: 0,
        target: undefined, decel: undefined, stopSpeed: undefined,
        brake: undefined, brakeHold: undefined, pitch: undefined, viewYaw: undefined,
        cover: undefined, near: undefined, arrival: undefined, detail: undefined,
        delayed: undefined, retiring: undefined, finished: undefined, ending: undefined,
        passing: undefined, passingTime: undefined, exits: undefined, exitAfter: undefined,
      };
      pose(v, ground, bridges);
      traffic.push(v);
      metrics.spawned++;
    }
    metrics.peak = Math.max(metrics.peak, traffic.length);
  }
  function march(v, dt) {
    let meters = v.speed * dt;
    while (meters > 0) {
      const left = (v.dir > 0 ? 1 - v.t : v.t) * v.s.len;
      if (meters <= left) {
        v.t += (v.dir * meters) / v.s.len;
        break;
      }
      meters -= left;
      let next;
      if (roundabouts.has(v.s.edge.id) && !v.s.edge.segs[v.s.i + v.dir]) {
        const exit = roads.next(v.s, v.dir, (s, dir) => allowed(s, dir) && !roundabouts.has(s.edge.id));
        if (exit && ++v.exits >= v.exitAfter) next = exit;
      }
      next ??= roads.next(v.s, v.dir, allowed);
      if (next && !roundabouts.has(v.s.edge.id) && roundabouts.has(next[0].edge.id)) {
        v.exits = 0;
        v.exitAfter = 1 + (v.id % 3);
      }
      if (!next) {
        v.finished = true;
        v.t = v.dir > 0 ? 1 : 0;
        v.speed = v.target = 0;
        break;
      }
      [v.s, v.dir] = next;
      v.t = v.dir > 0 ? 0 : 1;
    }
    pose(v, ground, bridges, dt);
  }
  const seen = {};
  let still = 0;
  function think(car) {
    const active = visibleTraffic();
    junctions.update(car, active);
    bridges.update(car, active);
    const nearby = [...active, car];
    for (const v of traffic) {
      if (v.finished) continue;
      const [, , ux, uy] = roads.ahead(v, v.dir, Math.max(13, v.speed * 1.9), allowed);
      const turn = Math.acos(Math.max(-1, Math.min(1, ux * v.ux + uy * v.uy)));
      const model = fleet[v.type], cruise = model.id === 'tractor' ? 9 : v.heavy ? 18 : model.id === 'camper' ? 18.5 : 21.5 + v.id % 7 * .2;
      const end = deadEnd(v, roads, allowed);
      v.ending = end < .1;
      v.target = Math.min(cruise, v.s.edge.highland ? 10 : v.s.edge.attr[0] ? 23 : 12,
        Math.sqrt(36 / Math.max(.07, turn)), v.cover === 0 ? Infinity : v.stopSpeed, Math.sqrt(Math.max(0, 6.4 * end)));
      v.pullOver = 0;
      v.decel = Math.max(4.5, bridges.brake(v));
      const ring = roundabouts.has(v.s.edge.id);
      if (v.passing) {
        const lead = v.passing, reach = (v.length + bodyLength(lead)) * .5;
        if (!nearby.includes(lead) || canMerge(v, lead, nearby, reach)) v.passing = null;
      }
      for (const other of nearby) {
        if (other === v) continue;
        const at = other === car ? car.hit : other;
        if (ring && at && !roundabouts.has(at.s.edge.id)) continue;
        if (!sight(v, v, other, at, roads, allowed, seen) || bridges.separated(v, other)) continue;
        const { along, side, align, lead } = seen, lateral = Math.abs(side);
        if (seen.junction && !ring) {
          crossing(v, other, seen, bodyWidth(other), bodyLength(other), other !== car && v.id < other.id);
          continue;
        }
        const required = (v.width + bodyWidth(other)) * .5 + .28;
        if (lateral > required + 3.2) continue;
        if (other !== car && Math.abs(align) < .47 && v.id < other.id) continue;
        const reach = (v.length + bodyLength(other)) * .5;
        if (align < -.48) {
          if (along < -reach - 1) continue;
          // 对向车各让一半。玩家不受车流脚本控制，按当下车位整车让开。
          const share = other !== car && !other.finished;
          const neutral = Math.abs(side + v.yieldOffset - (share ? align * other.yieldOffset : 0));
          const room = other === car && !v.s.edge.attr[4] ? Math.max(required, 2.9) : required;
          v.pullOver = Math.max(v.pullOver, Math.min(1.55, (room - neutral) * (share ? .5 : 1)));
          if (lateral >= required - .12) continue;
        } else if (lateral > required) continue;
        if (along <= 0) continue;
        const gap = along - reach;
        if (!v.passing && !ring && align > .9 && canPass(v, other, car, still, nearby, ground, gap, along)) {
          v.passing = other;
          v.passingTime = 0;
        }
        // 起步绕车留出足够转向空间。完全错开车身后才加速通过。
        const parked = other === car && align > .9 && Math.abs(car.speed) < .6;
        const room = Math.max(0, gap - (parked && !v.passing ? 8 : 2.6));
        const desired = lead + (room - lead * 1.15) * .63;
        const safe = Math.min(desired, Math.sqrt(lead * lead + 8 * room));
        v.target = Math.min(v.target, Math.max(0, safe));
        const need = (v.speed * v.speed - lead * lead) / (2 * Math.max(.1, room));
        v.decel = Math.max(v.decel, Math.min(v.heavy ? 8 : 10.5, need));
      }
      v.pullOver = Math.max(v.pullOver, bridges.margin(v));
      if (v.passing) v.pullOver = -2 * Math.min(v.s.half - v.width * .51, v.s.half * .56);
      else if (v.pullOver > 0) v.pullOver = shoulder(v, ground.parked);
      if (v.target < .35) v.target = 0;
    }
  }
  function assist(car, command) {
    command.waitingForTraffic = false;
    const limit = Math.min(junctions.limit(), bridges.limit());
    if (limit < 2) command.waitingForTraffic = true;
    if (bridges.limit() < .5) {
      command.gas = 0;
      command.brake = 1;
    }
    if (car.speed > limit) {
      command.gas = 0;
      command.brake = Math.max(command.brake, Math.min(1, (car.speed - limit) * 0.6));
    }
    const width = bodyWidth(car) * .5, length = bodyLength(car) * .5;
    for (const v of traffic) {
      if (v.cover === 0 || !sight(car, car.hit, v, v, roads, allowed, seen) || bridges.separated(car, v)) continue;
      const { along: ahead, align, lead } = seen, side = Math.abs(seen.side);
      // 车速越快横向余量越大：高速追上靠边慢车时，车身摆动会蹭到原本算在车道外的车
      const margin = widths[v.type] * .5 + width + .07 + Math.min(.6, Math.max(0, car.speed) * .03);
      if (ahead < 0 || ahead > 75 || side > margin) continue;
      if (car.hit && roundabouts.has(car.hit.s.edge.id) && !roundabouts.has(v.s.edge.id) && v.stopSpeed < 1)
        continue;
      if (align < -.5 && side + Math.max(0, v.pullOver - v.yieldOffset) > widths[v.type] * .5 + width + .25) continue;
      const gap = ahead - lengths[v.type] * .5 - length;
      const safe = Math.min(
        lead + Math.max(0, gap - 3) * 0.36,
        Math.sqrt(lead * lead + 8 * Math.max(0, gap - 3)),
      );
      if (safe < 2) command.waitingForTraffic = true;
      if (car.speed > safe) {
        command.gas = 0;
        command.brake = Math.max(command.brake, Math.min(1, (car.speed - safe) * 0.47));
      }
      // 贴到前车 3 米以内直接踩死，低速时按速度差给的那点刹车压不住溜车
      if (gap < 3 && align > 0) {
        command.gas = 0;
        command.brake = 1;
      }
    }
    return command;
  }
  function separate(car, v) {
    if (v.cover === 0) { v.touch = false; return; }
    const hit = contact(car, v);
    if (!hit) {
      if (v.touch && Math.hypot(car.x - v.x, car.y - v.y) > (lengths[v.type] + bodyLength(car)) * .5 + 1.5) v.touch = false;
      return;
    }
    if (!v.touch) metrics.collisions++;
    const { nx, ny, depth } = hit;
    car.x += nx * (depth + .015);
    car.y += ny * (depth + .015);
    // 同向轻擦只消去相对法向速度，不把正在行驶的前车当成静止的墙。迎面撞上也不借对向车加速。
    const into = car.vx * nx + car.vy * ny, toward = v.ux * nx + v.uy * ny;
    const relative = into - v.speed * toward;
    if (!v.touch) vehicleHit(car, v, -relative);
    v.touch = true;
    const rebound = Math.min(0, Math.max(into, relative)) * 1.15;
    car.vx -= rebound * nx;
    car.vy -= rebound * ny;
    car.impact = Math.max(car.impact || 0, Math.min(1, Math.max(.2, -relative / 9)));
    if (toward > .1 && relative < 0) {
      v.speed = Math.max(0, into / toward);
      v.target = Math.min(v.target, v.speed);
    }
  }
  function step(car, dt, quality, lesson) {
    refresh(car, quality, lesson);
    still = Math.abs(car.speed) < .6 ? still + dt : 0;
    timer -= dt;
    if (timer <= 0) {
      timer = 0.17;
      think(car);
    }
    for (let i = traffic.length - 1; i >= 0; i--) {
      const v = traffic[i];
      const distance = Math.hypot(v.x - car.x, v.y - car.y);
      const leaving = v.retiring || (v.finished && distance > 55);
      v.fade = leaving ? Math.max(0, v.fade - dt * 1.6) : Math.min(1, (v.fade ?? 0) + dt * 2.8);
      if (distance > 3000 || (!v.fade && leaving)) {
        traffic.splice(i, 1);
        continue;
      }
      if (v.finished) {
        // 断头路上的车先停下，等玩家开远再退场。离得近时保留车身和刹车灯。
        v.speed = v.target = 0;
        v.brake = 1;
        separate(car, v);
        continue;
      }
      const target = v.target ?? 9, oldX = v.x, oldY = v.y, oldH = v.h, speedBefore = v.speed;
      if (v.passing) v.passingTime += dt;
      const decel = target > 2 && v.speed - target < .5 ? 1 : v.decel || 7;
      v.speed += Math.max(-decel * dt, Math.min(2 * dt, target - v.speed));
      const oldS = v.s,
        oldT = v.t,
        oldDir = v.dir,
        oldOffset = v.yieldOffset,
        oldUx = v.ux, oldUy = v.uy, oldLane = v.lateral;
      // 横向速度随车速收敛，停车时不能在路面上横滑。
      const sweep = dt * Math.min(v.speed * .44, v.passing ? 1.8 : v.pullOver > 0 ? 2.2 : 1.55);
      v.yieldOffset += Math.max(-sweep, Math.min(sweep, v.pullOver - v.yieldOffset));
      march(v, dt);
      for (const other of traffic) {
        if (v === other || other.cover === 0) continue;
        if (!contact(v, other, true)) continue;
        // 只让后车让前车：碰到的是身后的车时照常前进，两车叠在一起时前车能开走，不会互相卡死
        if ((other.x - v.x) * v.ux + (other.y - v.y) * v.uy < 0) continue;
        // 对向车擦身而过不刹停：两车都把对方算作前车，一停就会互相卡死，后面跟车的也会追尾
        if (v.ux * other.ux + v.uy * other.uy < -0.3) continue;
        v.s = oldS;
        v.t = oldT;
        v.dir = oldDir;
        v.yieldOffset = oldOffset;
        v.x = oldX; v.y = oldY; v.h = oldH;
        v.ux = oldUx; v.uy = oldUy; v.lateral = oldLane;
        const lead = Math.max(0, other.speed * (v.ux * other.ux + v.uy * other.uy) - .3);
        v.speed = Math.min(v.speed, lead);
        v.target = Math.min(target, lead);
        metrics.npcYields++;
        break;
      }
      if (v.ending && !v.speed && !target) v.finished = true;
      separate(car, v);
      feedback(v, speedBefore, oldX, oldY, dt);
      const run = Math.hypot(v.x - oldX, v.y - oldY);
      if (run > .005) {
        const slope = -Math.atan2(v.h - oldH, run), before = v.pitch || 0;
        v.pitch = before + (Math.max(-.34, Math.min(.34, slope)) - before) * (1 - Math.exp(-dt * 11));
      }
    }
    for (const v of traffic) if (v.cover !== 0 && (contact(car, v)?.depth ?? 0) > 0.12) metrics.penetrations++;
  }
  function draw(mesh, x, y, h, angle, tint, w = 1, ht = 1, d = 1, pitch = 0) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    tmp.position.set(x, h, y);
    tmp.rotation.set(0, angle, 0);
    if (pitch) tmp.rotateX(pitch);
    tmp.scale.set(w, ht, d);
    tmp.updateMatrix();
    mesh.setMatrixAt(mesh.count, tmp.matrix);
    mesh.setColorAt(mesh.count++, color.setHex(tint));
  }
  function drawVehicle(mesh, v, ox, oy, cover) {
    if (!mesh?.ready || !cover || mesh.count >= mesh.instanceMatrix.count) return;
    signals(mesh, v.brake, cover);
    draw(mesh, v.x - ox, oy - v.y, v.h, Math.PI - (v.viewYaw ?? Math.atan2(v.ux, v.uy)), v.shade, 1, 1, 1, v.pitch);
  }
  function render(car, ox, oy, dt, quality, active, season, simulatedTime = dt) {
    animals.start(car, ox, oy, quality, dt);
    root.visible = active;
    for (const mesh of root.children) mesh.count = 0;
    if (!active) {
      ground.pens = null;
      fields.clear();
      return;
    }
    const pens = fields.update(car, season, simulatedTime);
    for (const v of traffic) {
      const d = Math.hypot(v.x - car.x, v.y - car.y);
      if (d >= 1800) { v.cover = 0; continue; }
      v.near = d < (v.near ? 58 : 50);
      // 96 米只控制中模的首次请求。小模迟到时，已画出的中模必须一直跟车到交接结束。
      const far = carMesh(v.type, false), near = d < 96 ? carMesh(v.type, true)
        : v.detail > 0 ? vehicles.get(v.type + '-far') : null;
      if (!far.ready && !near?.ready) {
        v.delayed = true;
        v.cover = 0;
        continue;
      }
      if (!v.arrival && (bridges.lane(v.s, v.t) < 1 || (v.delayed && d < 32) ||
          (d < 96 && !roomToAppear(car, v)) || traffic.some(w => w !== v && w.cover && !roomToAppear(w, v)))) {
        v.cover = 0;
        continue;
      }
      const detail = !!(near?.ready && (v.near || !far.ready));
      // 排队解码期间车可能已擦肩而过。留出再出现的距离，跨过 32 米时不中断渐入。
      v.arrival = !dt ? 1 : Math.min(1, (v.arrival || 0) + dt * 4);
      v.cover = Math.min(v.fade ?? 1, v.arrival, (1800 - d) / 350);
      // 两档从同一抖动阈值的两端分配像素。车身尚在渐入或退出时也要保持各档连续。
      const v0 = v.detail ?? +detail;
      v.detail = !near?.ready ? 0 : !far.ready ? 1 : Math.max(0, Math.min(1, v0 + (detail ? 1 : -1) * dt * 3.5));
      if (v.detail < 1) drawVehicle(far, v, ox, oy, (1 - v.detail) * v.cover);
      const share = v.detail * v.cover;
      if (share > 0) drawVehicle(near, v, ox, oy, share === 1 ? 1 : share - 1);
    }
    for (const a of fields.herd) animals.draw(a);
    sky.update(car, season, simulatedTime);
    for (const a of sky.list) animals.draw(a);
    water.update(car,season,simulatedTime);
    for (const a of water.list) if (a.dive<.94 || a.kind==='swan') animals.draw(a);
    for (const row of pens) {
      const vertical = row[0].x === row[1].x;
      for (let i = 0; i < row.length; i++) {
        const b = row[i];
        b.h = ground.height(b.x, b.y);
        if (!vertical || i > 0 && i < row.length - 1)
          draw(fence, b.x - ox, oy - b.y, b.h, 0, 0x93816c, .13, 1.22, .13);
        if (!i) continue;
        const a = row[i - 1], rise = b.h - a.h;
        for (const ht of [.49, .93])
          draw(fence, (a.x + b.x) / 2 - ox, oy - (a.y + b.y) / 2, (a.h + b.h) / 2 + ht,
            vertical ? 0 : -Math.PI / 2, 0xc5b89d, .07, .085, Math.hypot(6, rise), Math.atan2(rise, 6));
      }
    }
    ground.pens = pens.length ? pens : null;
    for (const mesh of root.children) finishBatch(mesh, mesh.material === carPaint);
  }
  function nearby(car) {
    return visibleTraffic()
      .filter((v) => Math.hypot(car.x - v.x, car.y - v.y) < 65)
      .map((v) => ({
        id: v.id,
        limit: v.stopSpeed,
        exiting: v.exitAfter,
        offset: [v.x - car.x, v.y - car.y],
        speed: v.speed,
        target: v.target,
        type: v.type,
        bearing: Math.atan2(v.ux, v.uy),
        edge: v.s.edge.id,
        width: v.s.half * 2,
        dir: v.dir,
        shift: v.yieldOffset,
        pull: v.pullOver,
      }));
  }
  return {
    step,
    assist,
    render,
    metrics,
    nearby,
    list: visibleTraffic,
    animals,
    wildlifeStep(car,season,dt) {
      fields.update(car,season,dt,car.last,traffic);
      sky.update(car,season,dt);
      water.update(car,season,dt);
    },
    herd: fields.herd,
    birds: sky.list,
    closePass(c) {
      for (const v of traffic) {
        if (v.cover === 0 || Math.abs(c.h - v.h) > 2.4) continue;
        const dx = v.x - c.x,
          dy = v.y - c.y;
        if (
          Math.abs(dx) > 8 ||
          Math.abs(dy) > 8 ||
          Math.hypot(c.vx - v.ux * v.speed, c.vy - v.uy * v.speed) < 16
        )
          continue;
        const forward = Math.abs(dx * v.ux + dy * v.uy),
          side = Math.abs(dx * v.uy - dy * v.ux) - (widths[v.type] + bodyWidth(c)) / 2;
        if (forward < 2.3 && side >= 0 && side < 1.5) return v;
      }
      return null;
    },
    reset() {
      metrics.collisions = metrics.penetrations = metrics.npcYields = metrics.spawned = 0;
      metrics.peak = traffic.length;
    },
    clear() {
      sequence = 0;
      timer = still = 0;
      junctions.clear();
      bridges.clear();
      traffic = [];
      visible.length = 0;
      stampX = stampY = undefined;
    },
  };
}
