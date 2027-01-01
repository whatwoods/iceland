// node tools/water-check.mjs
// node tools/water-check.mjs --gpu 在 WebGL2 链接高低两档地形程序，复查采样器、车前地表、水道和热泉融雪。
// 加 --rift 复查裂谷石柱、步道和季节性植被的绘制量及高程查询次数。
// 加 --craters 载入米湖南岸，在观景点核对视线、坡脚和火山渣是否贴地。
// 加 --lagoon 载入斯瓦特森吉地热湖，检查岸线、碰撞、分帧构建与重建成本。
// 加 --dettifoss 检查黛提瀑布两档崖面和落石，原观景点应能看见瀑布。
// 加 --landforms 通过实际生成队列模拟传送、中断和重返各景区，复查反射、后视镜与正面的浮冰。
// 水色、相机和实际绘制预算另用 tools/look.mjs 复查。
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import * as T from 'three';
import garage from '../src/generated/garage.js';
import { wake } from '../src/world/wake.js';
import { wakeContact } from '../src/world/wake-contact.js';
import { iceDetail, iceShape } from '../src/world/ice-shapes.js';
import { waveOrigins } from '../src/world/water-surface.js';
import { braidDepth, braidGLSL, braidCoverGLSL, braidRows, packBraidEdge } from '../src/world/braids.js';
import { LandmarkMesh } from '../src/world/site-mesh.js';
import { dettifoss, gullfoss, svartifoss } from '../src/world/falls.js';

if (process.argv.includes('--views')) {
  console.log([
    'lagoon|64.0492,-16.1809,327|14|clear|summer|photo,1.6,327,0,1|D',
    'silica|63.8792,-22.4488,38|19.5|clear|summer|photo,1.6,38,0,0|D',
    'diamond|64.04302,-16.17826,197|7.5|clear|summer|photo,1.6,197,0,-7|D',
    'sea|63.4023,-19.04,128|18|wind|summer|photo,2.5,128,0,-6|D',
    'myvatn|65.64,-16.91,227|14|rain|summer|photo,12,227,0,-8|D',
    'gullfoss|64.3273,-20.1234,129|18.5|clear|summer|photo,1.6,129,0,-12|D',
    'dettifoss|65.8156,-16.3876,133|17.5|clear|summer|photo,1.6,133,0,0|D',
    'skogafoss|63.5314334,-19.5112876,359.5|13|clear|winter|photo,1.6,359.5,0,7|D',
    'svartifoss|64.0274,-16.9751,344|12.5|cloudy|winter|photo,1.6,344,0,7|D',
    'vestrahorn|64.2549,-14.9872,37|10.5|clear|summer|photo,1.6,37,0,5|D',
    'skaftafell|64.0305,-16.9367,42|10.5|clear|summer|photo,1.6,42,0,1|D',
    'dyrholaey|63.4019,-19.1297,156|13|clear|winter|photo,1.6,156,0,0|D',
    'rift|64.2569,-21.127,32|13|clear|winter|photo,1.6,32,0,0|D',
    'crater|65.5714,-17.0333,87|20.5|rain|summer|photo,1.6,87,0,0|D',
    'crater-winter|65.5714,-17.0333,87|13|clear|winter|photo,1.6,87,0,0|D',
    'tunnel|65.012011,-14.198798,160.089001|13|clear|winter|cockpit|D',
  ].join(';'));
  process.exit(0);
}

const wheels = ({ hubs }) => hubs.map(([x, y, z]) => ({ x, y, z }));
const nearly = (a, b, eps = 1e-5) => assert(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const car = { x: 519298, y: 397815, h: 4, heading: .74, water: .14, speed: 13, air: false, splashes: 0 };
const contact = {};
for (const spec of Object.values(garage)) {
  car.wheels = wheels(spec);
  for (const sign of [1, -1]) {
    car.speed = sign * 13;
    const strength = wakeContact(car, contact);
    assert(strength > .8 && strength <= 1);
    nearly(contact.ux, sign * Math.sin(car.heading));
    nearly(contact.uy, sign * Math.cos(car.heading));
    const hub = car.wheels[sign > 0 ? 0 : 2];
    nearly(contact.lead, hub.z * sign);
    nearly(contact.half, Math.abs(hub.x));
  }
}
console.log('迎水轮已核对全部车型，正倒车各', Object.keys(garage).length, '台');

car.wheels = wheels(garage.D);
for (const key of ['speed', 'water', 'air']) {
  const values = { speed: [0, 1, 3, 7, 10, 13, 40], water: [0, .02, .04, .08, .14, .17, 1], air: [true, false] };
  let last = 0;
  for (const value of values[key]) {
    const pressure = wakeContact({ ...car, [key]: value }, contact);
    assert(pressure >= last && pressure <= 1);
    if (value === values[key][0]) assert.equal(pressure, 0);
    last = pressure;
  }
}

function testSpray(speed, tier, fps) {
  const scene = new T.Scene();
  const update = wake(scene, { u: { wetness: { value: 1 }, winter: { value: 0 }, wind: { value: .1 } } });
  const [{ geometry, material }] = scene.children;
  const { born, speed: v, shape } = geometry.attributes;
  assert.equal(born.count, 640);
  const { shift } = material.uniforms;
  const c = { ...car, speed };
  const ox = c.x - 17, oy = c.y + 21;
  const state = () => update(c, [], ox, oy, 1 / fps, true, tier, false);
  update(c, [], ox, oy, 0, true, tier, true);
  c.splashes++;
  state();
  wakeContact(c, contact);
  let total = 0, left = 0;
  for (let j = 0; j < born.count; j++) {
    if (born.getW(j) < 0) continue;
    const dx = born.getX(j), dy = -born.getZ(j);
    if (dx * contact.uy < dy * contact.ux) left++;
    assert(contact.ux * v.getX(j) - contact.uy * v.getZ(j) > 0);
    assert(born.getY(j) > car.h && born.getY(j) < car.h + car.water);
    assert(shape.getZ(j) > 0 && shape.getZ(j) <= 1);
    total++;
  }
  assert(total > 0 && total <= 66);
  assert.equal(total, left * 2);
  // 世界原点移动了整格，已抛出的水珠应留在原世界位置。
  const { x, y } = shift.value;
  update(c, [], ox + 192, oy - 192, 0, true, tier, false);
  nearly(shift.value.x, x - 192);
  nearly(shift.value.y, y - 192);
  for (let frame = 1; frame < fps; frame++) state();
  const particles = Array.from({ length: born.count }, (_, j) => born.getW(j)).filter((t) => t >= 0).length;
  assert(particles <= 248);
  update(c, [], ox, oy, 0, true, tier, true);
  for (let j = 0; j < born.count; j++) assert(born.getW(j) < 0);
  geometry.dispose();
  material.dispose();
  return particles;
}
let peak = 0;
for (const tier of [0, 1, 2]) for (const speed of [-10, 3, 13]) for (const fps of [24, 60, 120]) {
  peak = Math.max(peak, testSpray(speed, tier, fps));
}
console.log('正倒车、三档画质、24/60/120 Hz，入水首秒最多', peak, '个粒子');

// 验证每个细分三角在换档瞬间都贴在父面，不能靠位置相近的两个轮廓交叉淡入。
const pa = new T.Vector3(), pb = new T.Vector3(), pc = new T.Vector3();
function area(positions, indices, offset) {
  pa.fromBufferAttribute(positions, indices[offset]);
  pb.fromBufferAttribute(positions, indices[offset + 1]).sub(pa);
  pc.fromBufferAttribute(positions, indices[offset + 2]).sub(pa);
  return pb.cross(pc).length() * .5;
}
function checkFold(parent, child) {
  let worst = 0, areaSum = 0, sourceSum = 0;
  const low = child.attributes.lowP;
  for (const { start, ball } of child.userData.parts) {
    for (let j = 0; j < ball.index.length; j += 3) {
      const a = start + ball.index[j], b = start + ball.index[j + 1], c = start + ball.index[j + 2];
      areaSum += area(low, [a, b, c], 0);
      // 检查该片上所有顶点的父面索引并集，任意边上的零权重点不应被纳入。
      if (ball.source.length) {
        const points = new Set();
        for (const i of [a, b, c]) {
          const [p, q, r, u, v] = ball.source[i - start];
          if (1 - u - v > 1e-8) points.add(p);
          if (u > 1e-8) points.add(q);
          if (v > 1e-8) points.add(r);
        }
        worst = Math.max(worst, points.size);
      }
    }
  }
  for (let i = 0; i < parent.index.count; i += 3) sourceSum += area(parent.attributes.position, parent.index.array, i);
  assert(worst === 3 && Math.abs(areaSum - sourceSum) < 1e-5, '子面跨越父面棱线或收拢后轮廓不符');
}

let triangles = 0;
for (let kind = 0; kind < 7; kind++) {
  let parent = null;
  for (let lod = kind < 5 ? 3 : 4; lod >= 0; lod--) {
    const g = iceShape(kind, lod, parent);
    const { position, cavity, normal } = g.attributes;
    for (const a of [position, cavity, normal]) assert(a.array.every(Number.isFinite));
    for (let i = 0; i < position.count; i++)
      assert(pa.fromBufferAttribute(position, i).length() < 1.6, '冰体越过实例裁剪球');
    assert(cavity.array.every((v) => Math.abs(v) <= 1));
    assert(g.index.array.every((v) => v < position.count));
    for (const name of ['lowP', 'lowC', 'lowN']) {
      const a = g.attributes[name];
      assert(a.count === position.count && a.array.every(Number.isFinite));
    }
    if (lod === 0) triangles += g.index.count / 3;
    if (parent) checkFold(parent, g);
    parent?.dispose();
    parent = g;
  }
  parent.dispose();
}
assert.equal(triangles, 67840 + 2 * 6400);
const detailMap = iceDetail();
assert.equal(detailMap.image.data.length, 256 * 256 * 4);
assert(detailMap.generateMipmaps && detailMap.wrapS === T.RepeatWrapping && detailMap.wrapT === T.RepeatWrapping);
detailMap.dispose();
console.log('5 种冰山 × 4 档、2 种碎冰 × 5 档几何通过，近景各取一块共', triangles, '三角');

// 以同一个世界点为参照，跨越原点格和原来 8,704 米的河流取模边界。
const phase = waveOrigins();
let maxError = 0;
for (const [x, y] of [[591615, 577781], [500000 + 8704, 400001], [240003, 562111]]) {
  const turns = [
    [-.19, -.982, 211],
    [-.19 * .629 - .982 * .777, .19 * .777 - .982 * .629, 43],
    [-.19, -.982, 7.3], [-.866, -.5, 4.7], [.814, -.581, 1 / .0037], [.392, .920, 1 / .00061],
  ];
  for (const n of [-1, 0, 1]) {
    const ox = (Math.round(x / 192) + n) * 192, oy = (Math.round(y / 192) - n) * 192;
    const data = phase.value;
    phase.update(ox, oy);
    for (const [i, [c, s, size]] of turns.entries()) {
      const diff = [
        data[i * 2] - ((ox - 500000) * c - (oy - 400000) * s) / size,
        data[i * 2 + 1] - ((ox - 500000) * s + (oy - 400000) * c) / size,
      ];
      for (const d of diff) maxError = Math.max(maxError, Math.abs(d - Math.round(d)));
    }
    const skew = (data[14] + data[15]) * .21132487;
    nearly(data[12] + (data[14] - skew) * 34, ox - 500000);
    nearly(data[13] + (data[15] - skew) * 34, oy - 400000);
  }
}
assert(maxError < 1e-6);
console.log('原点平移，六层波纹最大相位误差', maxError.toExponential(2), '周期');

// 按 LandmarkMesh.gridRows 的次序检查古佛斯急流。横向和纵向均单调，三角形才不会在水平面内翻折。
for (const fine of [false, true]) {
  const mesh = new LandmarkMesh();
  gullfoss(mesh, { size: { height_m: 32 } }, fine, () => 0);
  let reaches = 0, triangles = 0, inlet = 0;
  for (const [nx, nz, point, tint, kind] of mesh.grids) {
    if (kind !== 96) continue;
    reaches++;
    triangles += nx * nz * 2;
    const last = new Float64Array(nx + 1).fill(-Infinity);
    const across = new Float64Array(nx + 1);
    for (let j = 0; j <= nz; j++) {
      let previousX = -Infinity, wet = false;
      for (let i = 0; i <= nx; i++) {
        const u = i / nx, v = j / nz;
        const [x, y, z] = point(u, v), [bank, foam, calm] = tint(u, v);
        assert(Number.isFinite(x + y + z + bank + foam + calm));
        assert(foam >= 0 && foam <= 1 && calm >= 0 && calm <= 1);
        assert(x > previousX && z > last[i]);
        if (j) assert.equal(x, across[i]);
        else across[i] = x;
        if (j === 0 && calm === 1) inlet += (z + 190 - .1 * x) ** 2 / (nx + 1);
        previousX = x;
        last[i] = z;
        wet ||= bank > 0;
      }
      assert(wet);
    }
  }
  assert.equal(reaches, 4);
  assert.equal(triangles, fine ? 39936 : 3840);
  assert(Math.sqrt(inlet) > 2);
  console.log('古佛斯', triangles, '个急流三角，沿流纵列无翻折，入口相对直线的均方根偏移', Math.sqrt(inlet).toFixed(2), '米');
}

for (const fine of [false, true]) {
  const cliffs = new LandmarkMesh();
  svartifoss(cliffs, { size: { height_m: 20 } }, fine, () => 0);
  const vegetation = new Set();
  let triangles = 0;
  for (const [cols, rows, point, , kind] of cliffs.grids) {
    triangles += cols * rows * 2;
    if (kind < 75 || kind > 77) continue;
    vegetation.add(kind);
    for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) {
      assert(point(x / cols, y / rows).every(Number.isFinite));
    }
  }
  assert.deepEqual(vegetation, new Set([75, 76, 77]));
  assert(triangles < 264494);
  console.log('黑瀑布', fine ? '近' : '远', triangles, '三角，落叶、苔和冬枝分层');
}

if (process.argv.includes('--rift')) {
  await import('./drive/hooks.mjs');
  const { rift } = await import('../src/world/rift.js');
  const { project } = await import('../src/world/projection.js');
  const [x, y] = project(64.2569, -21.127);
  const ox = Math.round(x / 192) * 192, oy = Math.round(y / 192) * 192;
  const scene = new T.Group(), winter = { value: 1 };
  let queries = 0;
  const ground = {
    geo: { version: 0, relief: { active: { name: 'almannagja' } } },
    height(e, n) { queries++; return 116 + .08 * Math.sin(e) + .84 * Math.cos(n / 15); },
  };
  // 本项仅统计几何，省去浏览器对岩石纹理的异步加载。
  const original = globalThis.Image;
  globalThis.Image = class {};
  try {
    const update = rift(scene, ground, { u: { winter } });
    // 进入可见范围前先拼好整段岩壁，模拟慢速设备交错到达的高程包。
    const root = scene.children[0];
    for (let i = 0; i < 512 && !root.children.length; i++) update(x + 2450, y, ox, oy, true);
    assert(!root.visible && root.children.length, '预取时不应显示岩壁');
    const built = queries;
    assert(built > 5000 && built < 9000, '裂谷高程重复查询');
    ground.geo.version++;
    for (const season of [1, 0, 1]) {
      winter.value = season;
      update(x, y, ox + 192, oy - 192, true);
      assert.equal(queries, built, '邻区地形变化时重建了石墙');
      let draws = 0, triangles = 0, leaves = 0;
      scene.traverseVisible(m => {
        if (!m.isMesh) return;
        const g = m.geometry;
        assert(Number.isFinite(g.boundingSphere.radius));
        triangles += (g.index?.count ?? g.attributes.position.count) / 3;
        if (m.material.uniforms.kind.value === 3) leaves++;
        draws++;
      });
      assert.equal(leaves > 0, !season, '冬季应隐藏落叶和相应投影');
      assert(draws <= 26 && triangles > 300000 && triangles <= 420000);
      console.log('裂谷', season ? '冬' : '夏', draws, '次绘制', triangles, '三角', built, '次高程查询');
    }
    const old = new Set(root.children), origin = root.position.y;
    let freed = 0, frames = 0;
    for (const mesh of old) mesh.geometry.addEventListener('dispose', () => freed++);
    const prior = ground.height;
    for (const lift of [3, 8]) {
      ground.height = (e, n) => prior(e, n) + lift;
      ground.geo.relief.active = { name: 'almannagja' };
      for (let i = 0; i < (lift === 3 ? 2 : 512); i++) {
        winter.value = i === 0 ? 1 : 0;
        update(x, y, ox + 192, oy - 192, true);
        assert.equal(root.children.length, old.size, '高程换代期间岩壁出现空帧或重影');
        if (!old.has(root.children[0])) break;
        assert(root.children.every(m => old.has(m)) && !freed, '出现未完工的岩壁');
        assert.equal(root.position.y, origin, '旧墙跳到了新高程');
        frames++;
      }
    }
    assert(frames && freed === old.size && root.children.every(m => !old.has(m) && m.visible));
    assert(Math.abs(root.position.y - origin - 8) < .001);
    console.log('连续高程到达', frames, '帧保留完整旧墙，替换并释放', freed, '个网格');
  } finally {
    if (original === undefined) delete globalThis.Image;
    else globalThis.Image = original;
  }
}

const island = ['--craters', '--lagoon', '--dettifoss', '--landforms'].some(arg => process.argv.includes(arg))
  ? await (await import('./drive/island.mjs')).world() : undefined;

async function readRelief(name) {
  const { LocalRelief } = await import('../src/world/local-relief.js');
  const { default: patches } = await import('../src/generated/relief.json', { with: { type: 'json' } });
  const patch = patches.find(p => p.name === name), relief = new LocalRelief(island.geo);
  relief.wanted = patch;
  const size = patch.size;
  const file = { name: 'relief-' + patch.name + '.png', w: size, h: size, sx: 0, sy: 0 };
  await island.geo.pixels(file, (data) => {
    for (const _ of relief.install(patch, file, null, { format: 'RGBA', data })) {}
  });
  assert.equal(relief.active, patch);
  return relief;
}

// 同时载入岛和裂谷时，再拿入口处 350 个实测位置核对地面三角形与双线性高程。
if (island && process.argv.includes('--rift')) {
  const { reliefSegments } = await import('../src/world/local-relief.js');
  const { project, convergence } = await import('../src/world/projection.js');
  const relief = await readRelief('almannagja'), patch = relief.active, size = patch.size;
  const h = (x, y) => relief.sample(x, y, 0);
  const [cx, cy] = project(64.2585, -21.1247);
  const angle = Math.PI - (34 - convergence(-21.1247)) * Math.PI / 180;
  const cs = Math.cos(angle), sn = Math.sin(angle);
  function error(segments) {
    const step = (size - 1) * (patch.step ?? 10) / segments;
    let mean = 0, worst = 0;
    for (let u = -9; u <= 4; u++) for (let v = -214; v <= -190; v++) {
      const x = cx + u * cs + v * sn, y = cy + u * sn - v * cs;
      const a = (x - patch.x) / step, b = (y - patch.y) / step;
      const i = patch.x + step * Math.floor(a), j = patch.y + step * Math.floor(b);
      const dx = a % 1, dy = b % 1;
      const east = h(i + step, j), north = h(i, j + step);
      const z = dx + dy < 1 ? h(i, j) * (1 - dx - dy) + east * dx + north * dy :
        h(i + step, j + step) * (dx + dy - 1) + east * (1 - dy) + north * (1 - dx);
      const delta = Math.abs(z - h(x, y));
      mean += delta / 350;
      worst = Math.max(worst, delta);
    }
    return { mean, worst };
  }
  const before = error(144), now = error(reliefSegments(size, patch.name));
  assert(before.worst > 2 && now.worst < .5 && now.mean < .12);
  console.log('裂谷入口贴地误差（米）', { before, now });
  const { riftSolids } = await import('../src/world/rift.js');
  const walls = riftSolids(cx, cy, 260);
  const clearance = (x, y) => Math.min(...walls.map(([e, n, r]) => Math.hypot(x - e, y - n) - r));
  const entrance = clearance(...project(64.2569, -21.127));
  let path = Infinity;
  for (let v = -226; v <= 205; v++) {
    const u = -15.5 + .9 * (3 * Math.sin(v * .035) + 1.4 * Math.sin(v * .093)) + .5 * Math.sin(v * .21);
    path = Math.min(path, clearance(cx + u * cs + v * sn, cy + u * sn - v * cs));
  }
  for (const [x, y, radius] of walls) {
    const q = island.roads.nearest(x, y, 25, {});
    assert(!q || q.d > q.s.half + radius, '裂谷石柱进入可行驶道路');
  }
  assert(walls.length > 300 && entrance > 3 && path > 5);
  console.log('裂谷碰撞净距（米）', { pillars: walls.length, entrance, path });
}

if (process.argv.includes('--dettifoss')) {
  const { project, convergence } = await import('../src/world/projection.js');
  const { default: places } = await import('../docs/data/landmarks.json', { with: { type: 'json' } });
  const site = places.find(s => s.id === 'dettifoss'), { camera } = site;
  const { focus, geo, ground } = island;
  const [x, y] = project(camera.lat, camera.lon), [cx, cy] = project(site.lat, site.lon);
  await focus(x, y);
  const prior = geo.relief;
  geo.relief = await readRelief(site.id);
  geo.version++;
  const rad = Math.PI / 180, a = Math.PI - (site.facing_deg - convergence(site.lon)) * rad;
  const cs = Math.cos(a), sn = Math.sin(a);
  const h = (u, v) => geo.base(cx + cs * u + sn * v, cy + sn * u - cs * v);
  const eye = new T.Vector3(cs * (x - cx) + sn * (y - cy), ground.height(x, y) + camera.height_m,
    sn * (x - cx) - cs * (y - cy));
  for (const fine of [false, true]) {
    const m = new LandmarkMesh();
    dettifoss(m, site, fine, h);
    const [width, , sheet] = m.grids.find(g => g[4] === 90);
    const [cols, , channel] = m.grids.find(g => g[4] === 47);
    assert.equal(width, cols);
    for (let i = 0; i <= width; i++) {
      assert.deepEqual(sheet(i / width, 0), channel(i / width, 0), '上游河面和瀑唇分离');
    }
    // 侧缘允许隐入岩壁，中央水帘应越过河床，三层都要沉入下游河面。
    let submerged = 0;
    for (const [nx, ny, point, , kind] of m.grids) if (kind >= 90 && kind <= 92) {
      for (let i = Math.ceil(.11 * nx); i <= Math.floor(.89 * nx); i++) {
        for (let j = 1; j <= ny; j++) {
          const [u, y, v] = point(i / nx, j / ny), bed = h(u, v);
          if (j / ny <= .94) assert(y >= bed, '河床截断水帘');
          if (j !== ny) continue;
          const surface = h(0, 0) + (fine ? .35 : 2.2) + .25 * Math.sin(u * .3 + v * .19);
          assert(y <= surface && bed <= surface, '水帘没有落入下游河面');
          submerged++;
        }
      }
    }
    assert.equal(submerged, fine ? 174 : 60);
    let anchored = 0;
    for (const [, , point, , kind] of m.grids) if (kind === 34) {
      const [u, floor, v] = point(0, 0);
      assert(floor < h(u, v), '黛提瀑布谷底落石悬空');
      anchored++;
    }
    assert.equal(anchored, fine ? 900 : 160);
    const build = m.build();
    let q = build.next();
    while (!q.done) q = build.next();
    const geometry = q.value, mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ side: T.DoubleSide }));
    const rot = new T.Matrix4().makeRotationY(-a);
    let clear = 0;
    for (const pitch of [0, 6]) for (let offset = -12; offset <= 12; offset += 4) {
      const bearing = (camera.heading_deg + offset - convergence(camera.lon)) * rad;
      const dir = new T.Vector3(Math.sin(bearing), Math.tan(pitch * rad), -Math.cos(bearing)).normalize().applyMatrix4(rot);
      const hit = new T.Raycaster(eye, dir, .2, 255).intersectObject(mesh)[0];
      if (hit && geometry.attributes.surface.getZ(hit.face.a) === 92 && hit.distance > 150) clear++;
    }
    assert.equal(clear, 14, '观景点看不见整幅瀑布');
    console.log('黛提瀑布', fine ? '近' : '远', { anchored, clear, submerged, triangles: geometry.index.count / 3 });
  }
  geo.relief = prior;
  geo.version++;
}

const lagoonTriangles = 284528, poolTriangles = 7850, bankTriangles = 11538;
if (process.argv.includes('--lagoon')) {
  const { project } = await import('../src/world/projection.js');
  const { lagoonScene, lagoonSolids } = await import('../src/world/lagoon.js');
  const { ground, geo, focus, roads } = island;
  const [x, y] = project(63.8792, -22.4488);
  await focus(x, y);
  const ox = Math.round(x / 192) * 192, oy = Math.round(y / 192) * 192;
  const scene = new T.Scene();
  let queries = 0;
  const source = { roads, geo, height(a, b) { queries++; return ground.height(a, b); } };
  const update = lagoonScene(scene, source, { u: { winter: { value: 0 } } });
  let peak = 0, draws = 0, triangles = 0, hills = 0, shore = 0;
  const { lagoonGeometry, bankPoint } = await import('../src/world/lagoon-bank.js');
  const { edges } = lagoonGeometry();
  for (let east = 330500; east <= 331300; east += 100)
    for (let north = 379500; north <= 380100; north += 100)
      assert.notEqual(geo.type(east, north), 1, '蓝湖下残留百米水格');
  for (let i = 0; i < edges.length; i++) {
    const t = (i + .5) / edges.length;
    assert(geo.waterDepth(...bankPoint(t, -.1)) > 0);
    assert.equal(geo.waterDepth(...bankPoint(t, .1)), 0);
  }
  let pool, beach, area = 0, houses = 0;
  for (let i = 0; i < 360; i++) {
    const start = queries;
    update(x, y, ox, oy, true);
    peak = Math.max(peak, queries - start);
  }
  const solids = lagoonSolids(source, x, y, 500);
  for (const [a, b] of [[x, y], [330720, 379744]]) {
    assert.equal(geo.waterDepth(a, b), 0);
    assert.equal(lagoonSolids(source, a, b, 2).length, 0);
  }
  const built = queries;
  scene.updateMatrixWorld();
  scene.traverseVisible((mesh) => {
    if (!mesh.isMesh) return;
    const g = mesh.geometry, p = g.attributes.position;
    triangles += (g.index?.count ?? p.count) / 3 * (mesh.count ?? 1);
    draws++;
    if (mesh.material.uniforms.kind?.value === 5) hills += mesh.count;
    if (mesh.material.uniforms.kind?.value === 2) {
      const matrix = new T.Matrix4(), point = new T.Vector3();
      for (let i = 0; i < mesh.count; i++) {
        houses++;
        mesh.getMatrixAt(i, matrix);
        matrix.premultiply(mesh.matrixWorld);
        for (let u = -10; u <= 10; u++) for (let v = -5; v <= 5; v++) {
          point.set(u / 20, 0, v / 10).applyMatrix4(matrix);
          assert.equal(geo.waterDepth(ox + point.x, oy - point.z), 0, '木屋地基入水');
        }
      }
    }
    if (g.attributes.rim) {
      pool = g;
      for (let i = 0; i < g.index.count; i += 3) {
        const [a, b, c] = g.index.array.subarray(i, i + 3);
        const cross = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
        assert(cross > 0, '水面三角形翻转');
        area += cross / 2;
      }
    }
    if (g.attributes.bank) {
      beach = g;
      const world = new T.Vector3();
      for (const i of new Set(g.index.array)) {
        if (g.attributes.bank.getX(i) < 4) continue;
        world.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
        assert(world.y < ground.height(world.x + ox, oy - world.z), '硅砂层边缘悬空');
        shore++;
      }
    }
    if (mesh.isInstancedMesh) assert(mesh.instanceMatrix.array.every(Number.isFinite));
  });
  assert.equal(houses, 4);
  assert.equal(triangles, lagoonTriangles);
  assert.equal(pool.index.count / 3, poolTriangles);
  assert.equal(beach.index.count / 3, bankTriangles);
  assert(Math.abs(area - 67466) < 30);
  const wet = new Set(pool.index.array), dry = new Set(beach.index.array);
  assert.equal(edges.length, 2494);
  for (let i = 0; i < edges.length; i++) {
    assert(wet.has(i) && dry.has(i));
    const p = new T.Vector3().fromBufferAttribute(pool.attributes.position, i);
    assert(p.equals(new T.Vector3().fromBufferAttribute(beach.attributes.position, i)));
    assert(Math.abs(p.x - edges[i].x) < .001 && Math.abs(p.z + edges[i].y) < .001);
  }
  assert(draws <= 16 && triangles < 300000 && hills > 3500 && shore > 1000);
  for (const [east, north] of solids) assert.equal(geo.waterDepth(east, north), 0);
  assert(solids.length > 3500 && solids.length <= hills + 24);
  assert(built > 15000 && built < 20000 && peak <= 540, '地热湖构建未分摊到多帧');
  geo.version++;
  for (let i = 0; i < 360; i++) update(x, y, ox + 192, oy - 192, true);
  assert(queries - built <= 9, '邻区地形到达时重建湖区');
  assert.deepEqual(lagoonSolids(source, x, y, 500), solids);
  console.log('斯瓦特森吉地热湖', { draws, triangles, hills, shore, area, solids: solids.length, built, peak });
}

if (process.argv.includes('--craters')) {
  const { project } = await import('../src/world/projection.js');
  const { convergence } = await import('../src/world/projection.js');
  const { craters } = await import('../src/world/craters.js');
  const { ground, focus, roads } = island;
  const [x, y] = project(65.5714, -17.0333);
  await focus(x, y);
  const ox = Math.round(x / 192) * 192, oy = Math.round(y / 192) * 192;
  const scene = new T.Scene();
  let queries = 0;
  const update = craters(scene, {
    geo: ground.geo,
    height(a, b) { queries++; return ground.height(a, b); },
  }, { u: {} });
  // 模拟低帧率，每次更新只够推进一次生成器，主湖口两侧的轮廓应先于密集碎渣入镜。
  const clock = Object.getOwnPropertyDescriptor(performance, 'now');
  let ms = 0;
  try {
    Object.defineProperty(performance, 'now', { configurable: true, value: () => (ms += 10) });
    for (let i = 0; i < 3; i++) update(x, y, ox, oy, true);
  } finally {
    if (clock) Object.defineProperty(performance, 'now', clock);
    else delete performance.now;
  }
  const signs = new Set();
  scene.traverseVisible(m => {
    if (m.isMesh && m.position.x + ox > x) signs.add(Math.sign(m.position.z + y - oy));
  });
  console.log('米湖前三帧', { queries, sides: signs.size });
  assert(signs.size === 2 && queries < 430, '低帧率下米湖两侧火山口未入镜');
  for (let i = 0; i < 520; i++) update(x, y, ox, oy, true);
  const built = queries;
  scene.updateMatrixWorld();
  let triangles = 0, draws = 0, rings = 0, supported = 0;
  const banks = [], scratch = new T.Matrix4();
  scene.traverseVisible(m => {
    if (!m.isMesh) return;
    const g = m.geometry;
    triangles += (g.index?.count ?? g.attributes.position.count) / 3 * (m.count ?? 1);
    draws++;
    if (m.isInstancedMesh) {
      for (let i = 0; i < m.count; i += 100) {
        m.getMatrixAt(i, scratch);
        const p = new T.Vector3().setFromMatrixPosition(scratch).applyMatrix4(m.matrixWorld);
        const ray = new T.Raycaster(p.clone().add(new T.Vector3(0, 1, 0)), new T.Vector3(0, -1, 0));
        const hit = ray.intersectObject(m.parent, false)[0];
        assert(hit && Math.abs(hit.point.y - p.y) < .05, '火山渣未落在口沿');
        supported++;
      }
      return;
    }
    const pos = g.attributes.position, profile = g.attributes.profile;
    const px = m.position.x + ox, py = oy - m.position.z;
    const road = roads.nearest(px, py, 650);
    assert(!road || road.d - road.s.half > g.boundingSphere.radius, '伪火山口侵入公路');
    assert(ground.geo.type(px, py) >= 2);
    let centres = 0;
    for (let i = 0; i < pos.count; i++) {
      if (profile.getX(i) === 0) centres++;
      if (profile.getX(i) < 1.69) continue;
      const height = ground.height(px + pos.getX(i), py - pos.getZ(i));
      assert(pos.getY(i) + m.position.y < height, '伪火山口坡脚悬空');
    }
    assert.equal(centres, 1, '伪火山口中心存在不同高程的重合点');
    banks.push(m);
    rings++;
  });
  assert(triangles < 100000 && draws < 20 && rings >= 10 && supported >= 10 && built < 40000);
  console.log('米湖伪火山口', { rings, draws, triangles, supported, built });
  // 西岸观景点应能越过两组环形丘看见水面。另核对明信片机位略向下俯看的情况。
  const eye = new T.Vector3(x - ox, ground.height(x, y) + 1.6, oy - y), rad = Math.PI / 180;
  for (const pitch of [0, -2.6]) {
    let clear = 0, nearest = Infinity;
    let centreClear = false;
    for (let delta = -10; delta <= 10; delta++) {
      const a = (87 + delta - convergence(-17.0333)) * rad;
      const d = new T.Vector3(Math.sin(a), Math.tan(pitch * rad), -Math.cos(a)).normalize();
      const ray = new T.Raycaster(eye, d, .1, 188);
      const hit = ray.intersectObjects(banks, false)[0];
      if (!hit) clear++;
      else nearest = Math.min(nearest, hit.distance);
      if (!delta) centreClear = !hit;
    }
    console.log('米湖西岸', pitch, '度，21 条视线中未受丘体遮挡的有', clear, '条，最近的坡面', nearest.toFixed(1), '米');
    assert(centreClear && clear >= 10 && nearest > 70, '伪火山口挡住观景点');
  }
  const old = banks.map(m => m.geometry);
  ground.geo.version++;
  for (let i = 0; i < 160; i++) update(x, y, ox + 192, oy + 192, true);
  assert(queries - built <= 3 * rings && old.every((g, i) => g === banks[i].geometry), '邻区更新时重建了火山口');
}

if (process.argv.includes('--landforms')) {
  const { geothermal } = await import('../src/world/geothermal.js');
  const { project } = await import('../src/world/projection.js');
  const { ground, geo, focus } = island;
  const scene = new T.Scene(), jobs = ground.jobs;
  const update = geothermal(scene, ground, { u: { winter: { value: 1 }, seconds: { value: 0 } } });
  for (const [label, lat, lon, minimum] of [
    ['lagoon', 63.8792, -22.4488, lagoonTriangles],
    ['craters', 65.5714, -17.0333, 89000],
    ['rift', 64.2569, -21.127, 365000],
  ]) {
    const [x, y] = project(lat, lon), ox = 192 * Math.round(x / 192), oy = 192 * Math.round(y / 192);
    if (label === 'rift') geo.relief = await readRelief('almannagja');
    await focus(x, y);
    const image = globalThis.Image;
    try {
      globalThis.Image = class {};
      const tick = on => update(x, y, ox, oy, on);
      const pending = () => jobs.queue.filter(j => j.label === label).length;
      tick(true);
      assert.equal(pending(), 1, label + ' 未加入传送所等的队列');
      tick(true);
      assert.equal(pending(), 1, label + ' 重复排队');
      jobs.run(.10);
      tick(false);
      jobs.run(1e6);
      assert.equal(pending(), 0, label + ' 离开后仍占用队列');
      tick(true);
      jobs.run(1e6);
      tick(true);
      assert.equal(pending(), 0, label + ' 传送结束仍有任务');
      let triangles = 0, rim = 0, bank = 0;
      scene.traverseVisible(m => {
        if (m.geometry?.attributes.rim) rim += m.geometry.index.count / 3;
        if (m.geometry?.attributes.bank) bank += m.geometry.index.count / 3;
        if (m.isMesh) triangles += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 * (m.count ?? 1);
      });
      if (label === 'lagoon') assert(rim === poolTriangles && bank === bankTriangles, '传送后缺失水面或硅砂台地');
      console.log('传送完成', { label, triangles });
      assert(label === 'lagoon' ? triangles === minimum : triangles > minimum, label + ' 实际入镜几何缺失');
    } finally {
      if (image === undefined) delete globalThis.Image;
      else globalThis.Image = image;
    }
  }
  const { icebergs } = await import('../src/world/ice.js');
  const bay = new T.Scene(), detailLevel = { value: 2 };
  const ice = icebergs(bay, ground, { u: { detailLevel } });
  // 两个机位均在同一张局部高程的加载范围内，冰湖机位看到远处的沙滩冰。
  geo.relief = await readRelief('diamond-beach');
  for (const [label, lat, lon] of [
    ['ice-lagoon', 64.0492, -16.1809], ['ice-beach', 64.04302, -16.17826],
  ]) {
    const [x, y] = project(lat, lon), ox = 192 * Math.round(x / 192), oy = 192 * Math.round(y / 192);
    await focus(x, y);
    const tick = on => ice(x, y, ox, oy, on);
    const pending = () => jobs.queue.filter(j => j.label === label).length;
    detailLevel.value = 2;
    tick(true);
    tick(true);
    assert.equal(pending(), 1, label + ' 必须且只能有一个构建任务');
    jobs.run(.1);
    tick(false);
    jobs.run(1e6);
    assert.equal(pending(), 0);
    for (const tier of [2, 0, 2]) {
      detailLevel.value = tier;
      tick(true);
      jobs.run(1e6);
      tick(true);
      assert.equal(pending(), 0);
      let triangles = 0, calls = 0, detailed = 0;
      bay.traverseVisible(m => {
        if (!m.isMesh) return;
        const count = (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3;
        triangles += count * (m.count ?? 1);
        if (m.geometry.attributes.look) {
          assert(m.count <= m.instanceMatrix.count);
          if (count > 900) detailed += m.count;
        }
        calls++;
      });
      assert(detailed > 10, label + ' 缺少近景形态');
      assert(triangles < (tier ? 690000 : 480000) && calls <= 30);
      console.log('浮冰完成', { label, tier, triangles, calls, detailed });
    }
    // 同一帧交替看正面、后视镜和斜裁面的倒影。模拟 GPU 只接收被标脏的区间。
    const gpu = new WeakMap(), sphere = new T.Sphere(), view = new T.Frustum();
    function buffer(a) {
      let data = gpu.get(a);
      if (!data) {
        data = { array: a.array.slice(), version: a.version };
        gpu.set(a, data);
      } else if (a.version !== data.version) {
        if (!a.updateRanges.length) data.array.set(a.array);
        for (const { start, count } of a.updateRanges) data.array.set(a.array.subarray(start, start + count), start);
        data.version = a.version;
      }
      a.clearUpdateRanges();
      return data.array;
    }
    const camera = new T.PerspectiveCamera(61, 960 / 504, .22, 62000);
    bay.updateMatrixWorld();
    const facing = label === 'ice-lagoon' ? -.62 : 3.4;
    const totals = [];
    for (const pass of ['main', 'rear', 'reflection', 'main']) {
      const reverse = pass === 'rear', water = pass === 'reflection', a = facing + (reverse ? Math.PI : 0);
      camera.layers.set(pass === 'main' ? 0 : 3);
      camera.position.set(x - ox, water ? -3 : 3, oy - y);
      camera.lookAt(camera.position.x + Math.sin(a), camera.position.y, camera.position.z - Math.cos(a));
      camera.updateMatrixWorld();
      view.setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      if (water) view.planes[5].setComponents(0, 1, 0, -.05);
      let shown = 0;
      bay.traverseVisible(m => {
        if (!m.geometry?.attributes.look) return;
        assert(m.layers.test(camera.layers));
        const draw = m.intersectsFrustum(view);
        assert.equal(draw, m.count > 0);
        const { look, layering, transition } = m.geometry.attributes;
        const matrices = draw && buffer(m.instanceMatrix), blends = draw && buffer(transition);
        const colors = draw && buffer(look), layers = draw && buffer(layering);
        const { order } = m.userData;
        for (let i = 0; i < order.length; i++) {
          const r = order[i];
          sphere.center.setFromMatrixPosition(r.matrix).add(m.parent.position);
          sphere.radius = r.bound;
          assert.equal(i < m.count, view.intersectsSphere(sphere), pass + ' 冰体可见性不符');
          if (i >= m.count) continue;
          assert.equal(matrices[i * 16 + 12], Math.fround(r.x));
          assert.equal(colors[i * 4 + 3], Math.fround(r.look[3]));
          assert.equal(layers[i * 3], Math.fround(r.layering[0]));
          assert.equal(blends[i * 2], r.blend);
          assert.equal(blends[i * 2 + 1], r.scale);
        }
        shown += m.count * m.geometry.index.count / 3;
      });
      totals.push(shown);
    }
    assert(totals[0] > 0 && totals[0] < 300000 && totals[0] === totals[3]);
    assert(totals[1] > 0 && totals[1] !== totals[0] && totals[2] > 0);
    console.log(label, '正面、后视、倒影、正面三角数', totals);
  }
}

function linkTerrain({ vertex, fragment, footprint, surf, sand, braid, gridCover, packed, stride, mineral, output, mirrorShader, iceVertex, iceFragment }) {
  const canvas = document.createElement('canvas');
  const width = canvas.width = 352, height = canvas.height = 176;
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) throw Error('没有可用的 WebGL2 上下文');
  const samplers = new Set([
    gl.SAMPLER_2D, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_CUBE, gl.SAMPLER_3D,
    gl.INT_SAMPLER_2D, gl.INT_SAMPLER_2D_ARRAY, gl.UNSIGNED_INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D_ARRAY,
  ]);
  function link(vs, fs, low) {
    const common = `#version 300 es
#define texture2D texture
#define LOW_TERRAIN ${low}
precision highp float;
precision highp int;
uniform vec3 cameraPosition;
uniform mat4 viewMatrix,projectionMatrix;
`;
    const program = gl.createProgram();
    for (const [stage, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const shader = gl.createShader(stage);
      gl.shaderSource(shader, common + text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    return program;
  }
  // 实例矩阵按四列占四格。检查冰体双层位置、法线、融坑和实例过渡量的顶点槽上限。
  const ice = link('#define attribute in\n#define varying out\nin mat4 instanceMatrix;in vec3 position,normal;uniform mat4 modelMatrix;\n' + iceVertex,
    '#define varying in\n#define gl_FragColor finalColor\nout vec4 finalColor;\n' + iceFragment, 0);
  let iceSlots = 0;
  for (let i = 0; i < gl.getProgramParameter(ice, gl.ACTIVE_ATTRIBUTES); i++)
    iceSlots += gl.getActiveAttrib(ice,i).type === gl.FLOAT_MAT4 ? 4 : 1;
  gl.deleteProgram(ice);
  // 正面地形和水面分开链接，均衡档另有提前写深度的河槽。
  const rows = [
    ['精致地形', 0, '', 14], ['流畅和均衡地形', 1, '', 13],
    ['精致水面', 0, '#define WATER_PASS', 12],
    ['流畅及补丁水面', 1, '#define WATER_PASS', 11],
    ['均衡水面', 1, '#define WATER_PASS\n#define SEPARATE_FORD', 11],
    ['均衡河槽', 1, '#define FORD_PASS', 7],
  ].map(([name, low, flags, limit]) => {
    const program = link(flags + '\nin vec3 position;in vec2 uv;\n' + vertex, flags + '\n' + fragment, low);
    const textures = [];
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const u = gl.getActiveUniform(program, i);
      if (samplers.has(u.type)) for (let n = 0; n < u.size; n++) textures.push(u.name);
    }
    gl.deleteProgram(program);
    return { name, low, limit, textures };
  });
  // 东部隧道口。旧坐标的差分会归零，局部坐标的差分应保持非零且灰色图集始终返回灰色。
  const triangle = `
void main(){
 vec2 v=vec2(float(gl_VertexID==1),float(gl_VertexID==2));
 gl_Position=vec4(v*4.-1.,0.,1.);
}`;
  const test = link(triangle, `
uniform sampler2D field;
uniform highp sampler2DArray photoGround;
const float detailLevel=2.;
out vec4 pixel;
${footprint}
bool collapsed(Footprint f){return dot(f.dx,f.dx)*dot(f.dy,f.dy)==0.;}
void main(){
 vec2 q=vec2(gl_FragCoord.x-176.,150.)*(1.6/(95.-gl_FragCoord.y*.405));
 vec2 p=vec2(726144.,509952.);
 mat2 r=mat2(.81,.586,-.586,.81);
 Footprint a,b;
 tileFootprints(q,p,r,vec4(.5),vec4(.5),length(q),a,b);
 vec3 sampleColor=macroLayer(a,0)+macroLayer(b,0);
 bool valid=all(lessThan(abs(sampleColor-vec3(256./255.)),vec3(.01)));
 pixel=vec4(float(!valid),float(collapsed(a)||collapsed(b)),float(collapsed(footprint(r*(p+q)*.011))),1.);
}`, 0);
  gl.useProgram(test);
  const ext = gl.getExtension('EXT_texture_filter_anisotropic');
  const data = new Uint8Array(32 * 32 * 4).fill(128);
  for (const [unit, name, type] of [[0, 'field', gl.TEXTURE_2D], [1, 'photoGround', gl.TEXTURE_2D_ARRAY]]) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(type, gl.createTexture());
    if (unit === 0) gl.texImage2D(type, 0, gl.RGBA8, 32, 32, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    else {
      gl.texImage3D(type, 0, gl.RGBA8, 32, 32, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      if (ext) gl.texParameterf(type, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(6, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    }
    gl.generateMipmap(type);
    gl.texParameteri(type, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.uniform1i(gl.getUniformLocation(test, name), unit);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const pixels = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  if (gl.getError() !== gl.NO_ERROR) throw Error('地表取样测试绘制失败');
  let invalid = 0, flat = 0, control = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i]) invalid++;
    if (pixels[i + 1]) flat++;
    if (pixels[i + 2]) control++;
  }
  // 静止的水舌只改变退浪量。原点跨越一个地块时，浪花和干湿过渡带的沙纹都要留在原处。
  const shore = link(triangle, `
uniform sampler2D field;
uniform highp sampler2DArray photoResponse;
const float wind=.4;
${surf}
${sand}
out vec4 pixel;
void main(){
 vec2 p=gl_FragCoord.xy*.025,home=vec2(497664.,321536.),shift=vec2(1024.,-1024.);
 float coast=25.+gl_FragCoord.y*.21;
 vec3 a=vec3(.2),b=a;vec4 response=vec4(.5);
 float first=volcanicSand(a,response,p,home,coast,1.,.2,1.,20.,vec4(.5),vec4(.8));
 float moved=volcanicSand(b,response,p-shift,home+shift,coast,1.,.2,1.,20.,vec4(.5),vec4(.8));
 mat2 axes=mat2(-.924,.383,.383,.924);
 Surf s;s.reach=9.;s.ebb=gl_FragCoord.x/${width}.;
 vec2 anchor=home-vec2(500000.,400000.),a0,a1,a2;
 vec2 q=swashUV(axes,p,anchor,p.y,s,a0);
 vec2 r=swashUV(axes,p-shift,anchor+shift,p.y,s,a1);
 s.ebb+=.01;
 vec2 t=swashUV(axes,p,anchor,p.y,s,a2);
 pixel=vec4(length((r-q)+(a1-a0))*10.,length((t-q)+(a2-a0)),abs(first-moved)*100.,1.);
}`, 1);
  gl.useProgram(shore);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  if (gl.getError() !== gl.NO_ERROR) throw Error('海滩纹理测试绘制失败');
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] > 40 || pixels[i + 2] > 8) throw Error('跨原点时浪花或沙纹跳动');
    if (pixels[i + 1] > 12) throw Error('退潮时泡沫纹理移动过快');
  }
  // 以水道图原点为中心，跨越原图四个角。让材质图集为空，只靠水边层恢复细流。
  const channel = link(triangle, `
uniform highp sampler2DArray photoResponse,geoMaps;
const vec2 hydroSize=vec2(8.),gridOrigin=vec2(500000.,400000.);
float mapByte(ivec2 k,vec2 dim,int b){return 192./255.;}
float classAt(vec2 p){
 vec2 tile=floor((p-gridOrigin)/100.+.5);
 return mod(tile.x+tile.y,2.)==0.?1.:3.;
}
${gridCover}
${braid}
out vec4 pixel;
void main(){
 vec2 p=2.*gl_FragCoord.xy-vec2(${width}.,${height}.);
 RiverGrid grid=riverGrid(p+gridOrigin);
 vec3 stream=braidAt(grid,p+gridOrigin,1.,dFdx(p),dFdy(p));
 // 第二个水道位于 590 米高地。扰动地类格的起点，横跨真格界和扰动后的格界。
 vec2 q=p*.5,base=gridOrigin+floor(q/100.+vec2(.119,-.109))*100.;
 ivec4 ids=ivec4(classAt(base),classAt(base+vec2(100.,0.)),classAt(base+vec2(0.,100.)),classAt(base+100.));
 float cover=braidCover(q+gridOrigin,base,ids);
 float shift=34.*smoothstep(.80,.93,cover);
 vec3 narrow=braidAt(riverGrid(q+gridOrigin),q+gridOrigin,2.6,dFdx(q),dFdy(q));
 // 流向正东。桥头横坡不能激起白水，凹河槽内的顺流落差要留下。
 float grain=gl_FragCoord.x/${width}.,grade=.075,chute=.1,rapid=.245;
 float bank=riverBank(grid,vec3(-.023,1.,.071),.078,grain,1.,.5,grade);
 float bed=riverBank(grid,vec3(.07,1.,.04),-.1,grain,1.,.74,chute);
 float foam=riverBank(grid,vec3(.224,1.,.099),0.,grain,1.,.94,rapid);
 float side=riverBank(grid,vec3(.224,1.,.099),0.,grain,1.,.65,rapid);
 bool slopes=grade<.001&&bank>.8&&abs(chute-.07)<.001&&bed<.01&&rapid>.2&&foam<.1&&side>.62;
 // 734 号路旁 (468300,546700) 的河段。中心及周围三米水深 0.378–0.426 米，横坡不能遮住河心。
 RiverGrid valley=RiverGrid(ivec2(610,646),vec2(.25),vec4(102.,100.,108.,0.),vec4(13.,13.,14.,0.));
 float drop=.138;
 float hidden=riverBank(valley,vec3(-.10317,1.,.09183),0.,grain,1.,mix(.9409,1.,grain),drop);
 bool deep=drop<.001&&hidden==0.;
 // 让细波顶点跨过流向格边界，复用四格应与按世界坐标直接查询一致。
 grid.code=vec4(100.,101.,110.,111.)+float(grid.base.x+10*grid.base.y);
 vec2 corner=p+vec2(24.,-26.);
 int expected=100+int(floor(corner.x/400.))+10*int(floor(corner.y/400.));
 bool direction=riverCode(grid,corner+gridOrigin)==expected;
 pixel=vec4(float(stream.x<=0.),cover,float(cover>.48&&narrow.x<=shift),deep?float(slopes&&direction):.5);
}`, 1);
  gl.useProgram(channel);
  const array = gl.TEXTURE_2D_ARRAY;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(array, gl.createTexture());
  gl.texStorage3D(array, 1, gl.R8, 1, 1, 15);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(array, gl.createTexture());
  gl.texStorage3D(array, 1, gl.R8, stride, stride, 4);
  gl.texSubImage3D(array, 0, 0, 0, 3, stride, stride, 1, gl.RED, gl.UNSIGNED_BYTE,
    Uint8Array.from(atob(packed), c => c.charCodeAt(0)));
  gl.texParameteri(array, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.uniform1i(gl.getUniformLocation(channel, 'geoMaps'), 1);
  gl.uniform1i(gl.getUniformLocation(channel, 'fineBraid'), 1);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  if (gl.getError() !== gl.NO_ERROR) throw Error('辫状河取样测试绘制失败');
  let wet = '', narrow = '', grid = '';
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) throw Error('河岸坡降或跨格波纹流向异常');
    if (pixels[i + 3] !== 255) throw Error('734 号路旁深水河槽被横坡遮挡或误判急流');
    wet += pixels[i] ? '1' : '0';
    narrow += pixels[i + 2] ? '1' : '0';
    grid += String.fromCharCode(pixels[i + 1]);
  }
  // R08 北侧三个喷口、两个热泥塘，公路出生点及前方直段、弯道和路肩。
  const heat = link(triangle, `
uniform float winter;
${mineral}
out vec4 pixel;
void main(){
 const vec2 at[11]=vec2[11](
   vec2(600737.,573491.),vec2(600689.,573468.),vec2(600610.,573459.),
   vec2(600668.,573482.),vec2(600702.,573507.),
   vec2(600789.,573508.),vec2(600769.,573506.),vec2(600745.,573509.),
   vec2(600738.,573511.),vec2(600769.,573501.),vec2(600738.,573506.));
 vec2 p=at[int(gl_FragCoord.x)];
 pixel=vec4(hverirMelt(p,-.25),hverirMelt(p,0.),hverirMelt(p,.25),1.);
}`, 1);
  gl.useProgram(heat);
  gl.viewport(0, 0, 11, 1);
  const readings = [0, 1].map(winter => {
    gl.uniform1f(gl.getUniformLocation(heat, 'winter'), winter);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, 11, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError() !== gl.NO_ERROR) throw Error('热泉地表融雪测试绘制失败');
    return Array.from(pixels.subarray(0, 44)).filter((_, i) => i % 4 !== 3);
  });
  // 纯白不透明的倒影覆盖整个视野，水面平静，反射线从向下倾斜扫到向上。
  // RGB 同时测量岸色与透明黑的混合。天空由主画面补上。
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4).fill(255));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  const mirror = link(triangle, `
${output}
uniform sampler2D lakeMirror;
const float mirrorHeight=0.,mirrorValid=1.;
const vec3 local=vec3(0.);
const mat4 mirrorMatrix=mat4(vec4(0.),vec4(0.),vec4(0.),vec4(0.,0.,0.,1.));
float reflectedShare=0.;
vec3 waveNormal(vec2 slope){return vec3(0.,1.,0.);}
${mirrorShader}
out vec4 pixel;
void main(){
 float coverage=(gl_FragCoord.x-.5)/256.;
 vec3 sky=vec3(.55,.62,.70),shore=vec3(.38,.42,.49);
 vec3 raw=(linearOutput>.5?toScene(shore):shore)*coverage;
 float y=(coverage-.5)*.1;
 shoreMirror(sky,vec3(0.,y,sqrt(1.-y*y)),vec2(0.),0.,20.,1.);
 pixel=vec4(sky*(1.-coverage)+reflectedColor(vec4(raw,coverage)),reflectedShare);
}`, 0);
  gl.useProgram(mirror);
  gl.viewport(0,0,257,1);
  const mirrorErrors = [0,1].map(linear => {
    gl.uniform1f(gl.getUniformLocation(mirror,'linearOutput'),linear);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.readPixels(0,0,257,1,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    if (gl.getError() !== gl.NO_ERROR) throw Error('倒影颜色读回失败');
    let max = 0;
    for (let i = 0; i <= 256; i++) for (let c = 0; c < 3; c++) {
      const expected = [.55,.62,.70][c]*(1-i/256) + [.38,.42,.49][c]*(i/256);
      max = Math.max(max,Math.abs(pixels[4*i+c] - expected*255));
    }
    for (let i = 0; i <= 256; i++) {
      const share = pixels[4*i+3];
      const delta = i ? share - pixels[4*i-1] : 0;
      if (delta < 0 || delta > 6 || (i <= 110 && share > 1) || (i >= 200 && share < 254))
        throw Error(`掠射倒影在第 ${i} 档明暗跳变`);
    }
    return max;
  });
  return { rows, iceSlots, invalid, flat, control, count: width * height, anisotropy: !!ext, wet, narrow, grid, width, height, readings, mirrorErrors };
}
if (process.argv.includes('--gpu')) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  await import('./drive/hooks.mjs');
  const { terrainVertex, terrainFragment } = await import('../src/world/landscape.js');
  const { iceVertex, iceFragment } = await import('../src/world/ice.js');
  const { footprintGLSL } = await import('../src/world/photo-ground.js');
  const { mineralPools } = await import('../src/world/geothermal.js');
  const { outputGLSL } = await import('../src/render/scene-color.js');
  const { shoreMirrorGLSL } = await import('../src/world/water-shade.js');
  const { surfGLSL, shoreGroundGLSL } = await import('../src/world/shore-ground.js');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    const stride = braidRows + 6, data = Buffer.alloc(stride * stride);
    packBraidEdge(data.subarray((stride - braidRows) * stride), stride);
    const { rows, iceSlots, invalid, flat, control, count, anisotropy, wet, narrow, grid, width, height, readings, mirrorErrors } = await page.evaluate(linkTerrain,
      { vertex: terrainVertex, fragment: terrainFragment, iceVertex, iceFragment, footprint: footprintGLSL, braid: braidGLSL, gridCover: braidCoverGLSL,
        surf: surfGLSL, sand: shoreGroundGLSL, packed: data.toString('base64'), stride, mineral: mineralPools, output: outputGLSL, mirrorShader: shoreMirrorGLSL });
    assert(iceSlots > 9 && iceSlots <= 16);
    console.log('冰体形变顶点属性', iceSlots, '/ 16');
    console.log('倒影岸线 257 档覆盖率最大颜色误差，显示色与线性色，量程 255',mirrorErrors);
    assert(mirrorErrors.every(e => e < 1.1), '倒影透明边界溢亮');
    for (const { name, low, limit, textures } of rows) {
      console.log(name, textures.length, '个采样器', textures.join(' '));
      assert(textures.length > 0 && textures.length <= limit && limit <= 14);
      if (low) assert(!textures.includes('lakeMirror'));
    }
    console.log('地表取样', { count, anisotropy, control, flat, invalid });
    assert(control > 0 && flat === 0 && invalid === 0);
    const code = Object.assign(() => 192, { origin: [500000, 400000] });
    let union = 0, both = 0;
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const contact = braidDepth(i * 2 + 1 - width, j * 2 + 1 - height, 1, 20, code) > 0;
      const visible = wet[j * width + i] === '1';
      if (contact || visible) union++;
      if (contact && visible) both++;
    }
    console.log('流畅档水道与行驶水深', { both, union, overlap: both / union });
    assert(union > 1000 && both / union > .975);
    both = union = 0;
    let error = 0;
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const x = i + .5 - width / 2, y = j + .5 - height / 2;
      const a = Math.abs(x/100 - 2*Math.round(x/200)), b = Math.abs(y/100 - 2*Math.round(y/200));
      const cover = (1-a)*(1-b) + a*b;
      error = Math.max(error, Math.abs(grid.charCodeAt(j*width+i) - cover*255));
      const contact = cover > .48 && braidDepth(x, y, cover, 590, code) > 0;
      const visible = narrow[j * width + i] === '1';
      if (contact || visible) union++;
      if (contact && visible) both++;
    }
    console.log('高地细水道与行驶水深', { both, union, overlap: both / union, error });
    assert(error < 1.01 && union > 1000 && both / union > .975);
    const [summer, winter] = readings;
    const core = Math.min(...winter.slice(0, 15)), road = Math.max(...winter.slice(15));
    console.log('地热融雪量，量程 255', { core, road });
    assert(summer.every(n => n === 0) && core === 255 && road < 92);
  } finally {
    await browser.close();
  }
}
