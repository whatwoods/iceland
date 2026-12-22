import { fadeScenery } from './camera-fade.js';
import { sunlitMaterial } from './sunlit-material.js';
import * as T from 'three';
import { SiteMesh, noise } from './site-mesh.js';
import { nearbyFarms } from './settlement-data.js';
import { roundaboutTraffic } from './roundabout.js';
import { junctionClearance } from './road-junction.js';
import { roadDirection, roundabouts, singleLane } from './directions.js';
import { project } from './projection.js';

const lengths = [4.1, 5.9, 8.4, 10.4, 4.5],
  widths = [1.72, 2.02, 2.4, 2.42, 1.89];
const capital = project(64.13, -21.87);
export function vehicleShape(type, parked = false) {
  const m = new SiteMesh(),
    w = widths[type],
    l = lengths[type],
    heavy = type === 2 || type === 3;
  const tire = heavy ? 0.5 : type === 4 ? 0.43 : 0.32;
  m.box(0, tire * 0.65, 0, w, 0.51, l, 0xb7b9b2);
  const roof = type === 0 ? 1.48 : type === 4 ? 1.9 : type === 1 ? 2.61 : 3.1;
  const cabL = type === 2 ? 2.4 : type === 3 ? l * 0.97 : l * 0.62;
  const cabZ = type === 2 ? l * 0.5 - cabL / 2 : type === 3 ? 0 : -l * 0.07;
  m.box(0, 0.59, cabZ, w * 0.94, roof - 0.59, cabL, 0xc8c8bf);
  m.box(0, 1.01, cabZ + cabL * 0.5, w * 0.83, Math.min(0.85, roof - 1.13), 0.07, 0x374c52);
  for (const side of [-1, 1]) {
    const windows = type === 3 ? 8 : type === 1 ? 3 : 2;
    for (let i = 0; i < windows; i++)
      m.box(
        side * w * 0.477,
        1.0,
        cabZ + ((i + 0.5) / windows - 0.5) * cabL,
        0.055,
        Math.min(0.84, roof - 1.16),
        (cabL * 0.85) / windows,
        0x354750,
      );
    for (const z of [-0.32, 0.3]) {
      if (parked) {
        // 停放车轮的外侧用八边形轮廓，轮毂和轮胎共用一个截面。
        m.grid(8, 2, (u, v) => {
          const r = v === 1 ? .001 : tire;
          return [side * (w * .48 + (v > 0 ? .09 : -.09)), tire + r * Math.cos(u * Math.PI * 2), z * l + r * Math.sin(u * Math.PI * 2)];
        }, 0x343536);
        continue;
      }
      m.ellipsoid(side * w * 0.47, tire, z * l, 0.17, tire, tire, 0x242423, 0, 10);
      m.ellipsoid(side * (w * 0.47 + 0.135), tire, z * l, 0.055, tire * 0.52, tire * 0.52, 0x888c89, 0, 8);
    }
    m.box(side * w * 0.35, 0.48, l * 0.506, w * 0.22, 0.17, 0.09, 0xffe8bc);
    m.box(side * w * 0.39, 0.56, -l * 0.505, w * 0.13, 0.17, 0.09, 0xa43427);
  }
  if (type === 2) m.box(0, 0.84, -1.09, w * 1.02, 2.55, l - 2.43, 0x9ca698);
  if (type === 1) m.box(0, roof - 0.16, 0.12, w, 0.39, l * 0.8, 0xe5e3d8);
  if (type === 4) m.box(0, roof + 0.04, -0.3, w * 0.75, 0.16, l * 0.48, 0x424643);
  return m.geometry();
}
export function animalShape(horse, head) {
  const m = new SiteMesh(),
    h = horse ? 1.34 : 0.66,
    w = horse ? 0.44 : 0.31,
    l = horse ? 0.94 : 0.56;
  const wool = horse ? 0x9f653c : 0xece6d4,
    dark = horse ? 0x4a3021 : 0x51483a;
  if (!head) {
    for (const x of [-0.68, 0.68])
      for (const z of [-0.63, 0.63]) {
        m.box(x * w, 0, z * l, horse ? 0.105 : 0.075, h * 0.77, horse ? 0.14 : 0.08, dark);
      }
    m.ellipsoid(0, h * 0.78, 0, w, h * 0.37, l, wool);
    if (horse) m.ellipsoid(0, h * 0.64, -l * 0.9, 0.12, h * 0.42, 0.17, dark);
    return m.geometry();
  }
  m.ellipsoid(0, h * (horse ? 1.07 : 0.72), l * 0.77, w * 0.64, h * 0.38, l * 0.36, wool);
  m.ellipsoid(0, h * (horse ? 1.3 : 0.52), l * 1.02, w * 0.58, h * 0.2, l * 0.36, dark);
  for (const side of [-1, 1])
    m.ellipsoid(side * w * 0.42, h * (horse ? 1.53 : 0.7), l * 0.98, w * 0.16, h * 0.12, l * 0.12, dark);
  if (horse) {
    m.ellipsoid(0, h * 1.2, l * 0.68, 0.13, h * 0.31, 0.2, dark);
  }
  const g = m.geometry();
  g.translate(0, -h * 0.8, -l * 0.55);
  return g;
}
function instance(root, geo, material, n) {
  const mesh = new T.InstancedMesh(geo, material, n);
  mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(n * 3), 3);
  mesh.count = 0;
  mesh.frustumCulled = false;
  root.add(mesh);
  return mesh;
}
function allowed(s, dir) {
  const designated = roadDirection(s.edge.id);
  return (s.half >= 2.5 || s.edge.highland) && (!designated || dir === designated);
}
function pose(v, ground) {
  const s = v.s;
  v.ux = (s.dx / s.len) * v.dir;
  v.uy = (s.dy / s.len) * v.dir;
  const off =
    (singleLane(s.edge)
      ? 0
      : Math.max(0.42, Math.min(s.half - widths[v.type] * 0.51, s.half * 0.56))) + (v.yieldOffset || 0);
  v.x = s.x + s.dx * v.t + v.uy * off;
  v.y = s.y + s.dy * v.t - v.ux * off;
  v.h = ground.roadSurface(s, v.t, -v.dir * off);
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
  const length = (lengths[car.type] ?? 4) + 2 * clearance,
    width = widths[car.type] ?? 1.74;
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
export function roadLife(scene, ground, climate) {
  const root = new T.Group();
  scene.add(root);
  const mat = sunlitMaterial(fadeScenery(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })), climate);
  const vehicles = lengths.map((_, i) => instance(root, vehicleShape(i), mat, 22));
  const animals = [false, true].map((h) => instance(root, animalShape(h), mat, 48));
  const heads = [false, true].map((h) => instance(root, animalShape(h, true), mat, 48));
  const fenceGeo = new SiteMesh();
  fenceGeo.box(0, 0, 0, 1, 1, 1, 0x937458);
  const fence = instance(root, fenceGeo.geometry(), mat, 240);
  let traffic = [],
    herd = [],
    farms = [],
    tier = 2,
    stamp = '',
    animalKey = '',
    timer = 0,
    sequence = 0;
  const metrics = { collisions: 0, penetrations: 0, npcYields: 0, spawned: 0, peak: 0 };
  const roads = ground.roads,
    tmp = new T.Object3D(),
    color = new T.Color();
  const junctions = roundaboutTraffic(roads);
  const tones = [0xfffaf0, 0x808c97, 0xa98872, 0x6e8896, 0xc8bfae];
  function refresh(car, quality) {
    const cx = Math.floor(car.x / 300),
      cy = Math.floor(car.y / 300);
    const key = cx + ',' + cy + ',' + quality;
    if (key === stamp) return;
    stamp = key;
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
    traffic.length = Math.min(traffic.length, cap);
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
      if (!allowed(hit.s, direction) || roundabouts.has(hit.s.edge.id)) continue;
      const type = hit.s.edge.highland ? 4 : Math.floor(noise(seed, 7) * 5);
      const v = {
        ...hit,
        id: sequence,
        type,
        length: lengths[type],
        dir: direction,
        speed: 9,
        shade: tones[Math.floor(noise(seed, 4) * tones.length)],
        touch: false,
        yieldOffset: 0,
        pullOver: 0,
      };
      pose(v, ground);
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
        break;
      }
      [v.s, v.dir] = next;
      v.t = v.dir > 0 ? 0 : 1;
    }
    pose(v, ground);
  }
  function think(car) {
    junctions.update(car, traffic);
    for (const v of traffic) {
      const [, , ux, uy] = roads.ahead(v, v.dir, Math.max(13, v.speed * 1.9), allowed);
      const turn = Math.acos(Math.max(-1, Math.min(1, ux * v.ux + uy * v.uy)));
      v.target = Math.min(
        v.s.edge.highland ? 10 : v.s.edge.attr[0] ? 23 : 12,
        Math.sqrt(36 / Math.max(0.07, turn)),
      );
      v.pullOver = 0;
      const ring = roundabouts.has(v.s.edge.id);
      v.target = Math.min(v.target, v.stopSpeed);
      const playerAhead = (car.x - v.x) * v.ux + (car.y - v.y) * v.uy;
      const playerSide = (car.x - v.x) * v.uy - (car.y - v.y) * v.ux;
      const opposing = v.ux * Math.sin(car.heading) + v.uy * Math.cos(car.heading) < -0.45;
      if (opposing && Math.abs(playerAhead) < 75 && Math.abs(playerSide) < 5 && !v.s.edge.attr[4]) {
        v.pullOver = Math.min(1.55, Math.max(0, 2.9 - Math.abs(playerSide - v.yieldOffset)));
      }
      for (const other of [...traffic, car]) {
        if (ring) {
          const edge = other === car ? car.hit?.s.edge : other.s.edge;
          if (edge && !roundabouts.has(edge.id)) continue;
        }
        if (other === v || Math.abs(v.h - other.h) > 2.4) continue;
        const dx = other.x - v.x,
          dy = other.y - v.y,
          along = dx * v.ux + dy * v.uy;
        if (along <= 0 || along > 48 || Math.abs(dx * v.uy - dy * v.ux) > widths[v.type] * 0.54 + 1) continue;
        const align =
          other === car
            ? v.ux * Math.sin(car.heading) + v.uy * Math.cos(car.heading)
            : v.ux * other.ux + v.uy * other.uy;
        if (other !== car && Math.abs(align) < 0.47 && v.id < other.id) continue;
        if (align < -0.48) {
          const lateral = Math.abs(dx * v.uy - dy * v.ux);
          const required = (widths[v.type] + (widths[other.type] || 1.74)) * 0.5 + 0.23;
          v.pullOver = Math.max(v.pullOver, Math.min(1.5, Math.max(0, required - lateral + v.yieldOffset)));
          if (lateral >= required - 0.12) continue;
        }
        const gap = along - (lengths[v.type] + (lengths[other.type] || 4)) * 0.5;
        v.target = Math.min(v.target, Math.max(0, (gap - 2) * 0.63));
      }
    }
  }
  function assist(car, command) {
    command.waitingForTraffic = false;
    const limit = junctions.limit();
    if (limit < 2) command.waitingForTraffic = true;
    if (car.speed > limit) {
      command.gas = 0;
      command.brake = Math.max(command.brake, Math.min(1, (car.speed - limit) * 0.6));
    }
    const ux = Math.sin(car.heading),
      uy = Math.cos(car.heading);
    for (const v of traffic) {
      if (Math.abs(car.h - v.h) > 2.3) continue;
      const dx = v.x - car.x,
        dy = v.y - car.y,
        ahead = dx * ux + dy * uy;
      // 车速越快横向余量越大：高速追上靠边慢车时，车身摆动会蹭到原本算在车道外的车
      const margin = widths[v.type] * 0.5 + 0.94 + Math.min(0.6, Math.max(0, car.speed) * 0.03);
      if (ahead < 0 || ahead > 75 || Math.abs(dx * uy - dy * ux) > margin) continue;
      if (car.hit && roundabouts.has(car.hit.s.edge.id) && !roundabouts.has(v.s.edge.id) && v.stopSpeed < 1)
        continue;
      const align = ux * v.ux + uy * v.uy;
      const closingSide = Math.abs(dx * uy - dy * ux);
      if (align < -0.5 && closingSide + v.pullOver > widths[v.type] * 0.5 + 1.12) continue;
      const lead = Math.max(0, v.speed * align);
      const gap = ahead - lengths[v.type] * 0.5 - 2;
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
  function step(car, dt, quality) {
    refresh(car, quality);
    timer -= dt;
    if (timer <= 0) {
      timer = 0.17;
      think(car);
    }
    for (let i = traffic.length - 1; i >= 0; i--) {
      const v = traffic[i];
      if (v.finished || Math.abs(v.x - car.x) > 3000 || Math.hypot(v.x - car.x, v.y - car.y) > 3000) {
        traffic.splice(i, 1);
        continue;
      }
      const target = v.target ?? 9;
      v.speed += Math.max(-7 * dt, Math.min(2 * dt, target - v.speed));
      const oldS = v.s,
        oldT = v.t,
        oldDir = v.dir,
        oldOffset = v.yieldOffset;
      v.yieldOffset += Math.max(-dt, Math.min(dt * 2.2, v.pullOver - v.yieldOffset));
      march(v, dt);
      for (const other of traffic) {
        if (v === other) continue;
        if (!contact(v, other, true)) continue;
        // 只让后车让前车：碰到的是身后的车时照常前进，两车叠在一起时前车能开走，不会互相卡死
        if ((other.x - v.x) * v.ux + (other.y - v.y) * v.uy < 0) continue;
        // 对向车擦身而过不刹停：两车都把对方算作前车，一停就会互相卡死，后面跟车的也会追尾
        if (v.ux * other.ux + v.uy * other.uy < -0.3) continue;
        v.s = oldS;
        v.t = oldT;
        v.dir = oldDir;
        v.yieldOffset = oldOffset;
        pose(v, ground);
        v.speed = 0;
        v.target = 0;
        metrics.npcYields++;
        break;
      }
      const hit = contact(car, v);
      if (hit) {
        if (!v.touch) {
          metrics.collisions++;
          car.impact = 1;
        }
        car.x += hit.nx * (hit.depth + 0.015);
        car.y += hit.ny * (hit.depth + 0.015);
        const into = car.vx * hit.nx + car.vy * hit.ny;
        if (into < 0) {
          car.vx -= 1.15 * into * hit.nx;
          car.vy -= 1.15 * into * hit.ny;
        }
        v.speed = 0;
        v.target = 0;
      }
      if (hit) v.touch = true;
      else if (Math.hypot(car.x - v.x, car.y - v.y) > lengths[v.type] * 0.61 + 3) v.touch = false;
    }
    for (const v of traffic) if ((contact(car, v)?.depth ?? 0) > 0.12) metrics.penetrations++;
  }
  const grazingHit = {}, hoofContact = { nearest: {} };
  const fieldOffsets = [[0, 0], [9, 5], [9, -5], [17, 11], [17, -11]];
  const penOffsets = [[0, 0], [0, 4], [0, -4], [-4, 0]];
  function pastureGap(x, y) {
    const hit = roads.nearest(x, y, 22, grazingHit);
    if (!hit) return Infinity;
    return Math.min(hit.d - hit.s.half - 2, junctionClearance(roads, hit.s, x, y));
  }
  function graze(x, y, nx, ny, angle, horse) {
    // 草场靠近交叉路时，沿田内和田侧再找位置，让整群留在同一片空地。
    for (const [away, along] of horse ? penOffsets : fieldOffsets) {
      const px = x + nx * away - ny * along, py = y + ny * away + nx * along;
      const type = ground.geo.type(px, py);
      if ((horse ? type < 2 : type < 5 || type > 7) || pastureGap(px, py) < 1.8) continue;
      herd.push({ x: px, y: py, angle, horse, road: false });
      return;
    }
  }
  function fields(car, season) {
    const gx = Math.floor(car.x / 300),
      gy = Math.floor(car.y / 300),
      key = [gx, gy, season, tier].join(',');
    if (key === animalKey) return;
    animalKey = key;
    herd = [];
    farms = [];
    const count = tier === 0 ? 1 : 3;
    for (const [x, y] of nearbyFarms(car.x, car.y, 650)) {
      const q = roads.nearest(x, y, 75);
      const dx = q ? x - q.x : 1,
        dy = q ? y - q.y : 0,
        d = Math.hypot(dx, dy) || 1;
      const fx = x + (dx / d) * 49,
        fy = y + (dy / d) * 49;
      if (ground.geo.type(fx, fy) < 2 || roads.nearest(fx, fy, 18)) continue;
      farms.push([fx, fy]);
      for (let i = 0; i < count; i++) {
        const px = fx + noise(i, x) * 18 - 9, py = fy + noise(i, y) * 14 - 7;
        graze(px, py, dx / d, dy / d, i * 2.3, true);
      }
      if (farms.length >= count) break;
    }
    if (season !== 'summer' && season !== 'autumn') return;
    for (let j = gy - 1; j <= gy + 1; j++)
      for (let i = gx - 1; i <= gx + 1; i++) {
        const seed = i * 71 + j * 349,
          px = (i + 0.5) * 300,
          py = (j + 0.5) * 300,
          q = roads.nearest(px, py, 145);
        if (!q || q.s.edge.attr[4] || q.s.edge.attr[5] || q.s.edge.highland) continue;
        const side = noise(seed) > 0.5 ? 1 : -1,
          off = q.s.half + 7 + noise(seed, 1) * 31;
        const ex = q.s.dy / q.s.len,
          ey = -q.s.dx / q.s.len;
        const x = q.x + side * ex * off,
          y = q.y + side * ey * off;
        if (![5, 6, 7].includes(ground.geo.type(x, y))) continue;
        for (let a = 0; a < 2 + count; a++) {
          const angle = noise(seed, a) * 6;
          if (a === 0 && noise(seed, 9) > 0.92 && junctionClearance(roads, q.s, q.x, q.y) > 5) {
            herd.push({ x: q.x, y: q.y, angle, horse: false, road: true });
          } else {
            graze(x + noise(seed, a + 2) * 7, y + noise(seed, a + 5) * 7, side * ex, side * ey, angle, false);
          }
        }
      }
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
  function render(car, ox, oy, dt, quality, active, season) {
    root.visible = active;
    for (const mesh of root.children) mesh.count = 0;
    if (!active) return;
    tier = quality;
    fields(car, season);
    for (const v of traffic)
      draw(vehicles[v.type], v.x - ox, oy - v.y, v.h, Math.atan2(v.ux, -v.uy), v.shade);
    for (const a of herd) {
      const dist = Math.hypot(a.x - car.x, a.y - car.y);
      if (dist > 720) continue;
      let run = 0;
      if (!a.horse && dist < 24) {
        a.angle = Math.atan2(a.x - car.x, car.y - a.y);
        run = 4.1 * (1 - dist / 27);
        if (dt > 0) {
          const step = run * dt;
          let px = a.x + Math.sin(a.angle) * step, py = a.y - Math.cos(a.angle) * step;
          const gap = pastureGap(px, py);
          if (a.road && gap >= 1.8) a.road = false;
          const approach = a.road && gap < 1.8 && junctionClearance(roads, grazingHit.s, px, py) <= 2;
          if ((!a.road && gap < 1.8) || approach) {
            const dx = a.x - grazingHit.x, dy = a.y - grazingHit.y, distance = Math.hypot(dx, dy);
            if (distance > 0.05) {
              a.angle = Math.atan2(dx, -dy);
              px = a.x + dx / distance * step;
              py = a.y + dy / distance * step;
            }
            if (distance <= 0.05 || pastureGap(px, py) < 1.8) {
              px = a.x;
              py = a.y;
              run = 0;
            }
          }
          a.x = px;
          a.y = py;
        }
      }
      const bob = Math.sin(climate.u.seconds.value * (run > 0 ? 10 : 1.5) + a.x) * (0.012 + run * 0.019);
      const surface = a.road ? ground.contact(a.x, a.y, Infinity, hoofContact).h : ground.height(a.x, a.y);
      const base = surface + bob,
        axle = a.horse ? 0.94 : 0.56,
        h = a.horse ? 1.34 : 0.66;
      draw(animals[+a.horse], a.x - ox, oy - a.y, base, a.angle, 0xfff9ec);
      const graze = run > 0.2 ? -0.38 : 0.33 + 0.27 * Math.sin(climate.u.seconds.value * 1.2 + a.y * 0.13);
      draw(
        heads[+a.horse],
        a.x - ox + Math.sin(a.angle) * axle * 0.55,
        oy - a.y + Math.cos(a.angle) * axle * 0.55,
        base + h * 0.8,
        a.angle,
        0xfff9ec,
        1,
        1,
        1,
        graze,
      );
    }
    for (const [x, y] of farms) {
      for (const side of [-1, 1])
        for (let i = -3; i <= 3; i++) {
          for (const vertical of [false, true]) {
            const dx = vertical ? side * 18 : i * 6,
              dy = vertical ? i * 6 : side * 18;
            const px = x + dx,
              py = y + dy,
              h = ground.height(px, py);
            draw(fence, px - ox, oy - py, h, 0, 0x93816c, 0.13, 1.22, 0.13);
            if (i < 3)
              for (const ht of [0.49, 0.93])
                draw(
                  fence,
                  px - ox + (vertical ? 0 : 3),
                  oy - py - (vertical ? 3 : 0),
                  h + ht,
                  0,
                  0xc5b89d,
                  vertical ? 0.07 : 6,
                  0.085,
                  vertical ? 6 : 0.07,
                );
          }
        }
    }
    for (const mesh of root.children)
      if (mesh.count) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
      }
  }
  function nearby(car) {
    return traffic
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
    list: () => traffic,
    closePass(c) {
      for (const v of traffic) {
        const dx = v.x - c.x,
          dy = v.y - c.y;
        if (
          Math.abs(dx) > 8 ||
          Math.abs(dy) > 8 ||
          Math.hypot(c.vx - v.ux * v.speed, c.vy - v.uy * v.speed) < 16
        )
          continue;
        const forward = Math.abs(dx * v.ux + dy * v.uy),
          side = Math.abs(dx * v.uy - dy * v.ux) - (widths[v.type] + 1.75) / 2;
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
      timer = 0;
      junctions.clear();
      traffic = [];
      stamp = '';
    },
  };
}
