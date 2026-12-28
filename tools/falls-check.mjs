// node tools/falls-check.mjs
// 按实际 10 米高程检查近景硅华台地和峡谷上缘。浏览器里的贴图另用实拍复核。
import assert from 'node:assert/strict';
import * as T from 'three';
import { world } from './drive/island.mjs';

const { default: patches } = await import('../src/generated/relief.json');
const { geyser, geysers } = await import('../src/world/geyser.js');
const { geo, ground, focus, roads } = await world();
async function load(name, x, y) {
  const patch = patches.find(v => v.name === name);
  const file = { name: 'relief-' + name + '.png', w: patch.size, h: patch.size, sx: 0, sy: 0 };
  geo.relief.wanted = patch;
  let original;
  await geo.pixels(file, data => {
    original = data;
    for (const _ of geo.relief.install(patch, file, null, { format: 'RGBA', data })) {}
  });
  await focus(x, y);
  assert.equal(geo.relief.active, patch);
  return { original, patch };
}
await load('geysir', ...geysers[0]);
const scene = new T.Scene(), originalImage = globalThis.Image;
const spout = geyser(scene, ground, { u: { seconds: { value: 0 } } });
const [ox, oy] = geysers[0];
try {
  globalThis.Image = class {};
  spout(ox, oy, ox, oy, true);
} finally {
  if (originalImage === undefined) delete globalThis.Image;
  else globalThis.Image = originalImage;
}
const group = scene.children[0], stones = group.children.find(t => t.isInstancedMesh);
const ray = new T.Raycaster(), point = new T.Vector3(), m = new T.Matrix4();
const down = new T.Vector3(0, -1, 0);
scene.updateMatrixWorld();
const summary = [];
for (let i = 0; i < geysers.length; i++) {
  const [x, y, radius] = geysers[i];
  const basin = group.children[i], { index, attributes: { position, normal } } = basin.geometry;
  const triangles = index.count / 3;
  assert(triangles <= 37440);
  let top = -Infinity, bottom = Infinity, clearance = Infinity;
  for (let j = 0; j < position.count; j++) {
    const px = position.getX(j), pz = position.getZ(j);
    assert(normal.getY(j) > 0);
    if (Math.hypot(px, pz) > radius + .68) continue;
    const h = position.getY(j) + basin.position.y;
    top = Math.max(top, h);
    bottom = Math.min(bottom, h);
    clearance = Math.min(clearance, h - ground.height(x + px, y - pz));
  }
  assert(top - bottom < .001 && clearance > .01, '水面需水平且不穿地');
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  for (let j = 0; j < index.count; j += 3) {
    a.fromBufferAttribute(position, index.getX(j));
    b.fromBufferAttribute(position, index.getX(j + 1));
    c.fromBufferAttribute(position, index.getX(j + 2));
    assert(b.sub(a).cross(c.sub(a)).y > 0, '硅华台地翻面');
  }
  // 逐池间隔抽查。射线和模型完全独立，能发现南北号反转及石块悬浮。
  let offset = 0, samples = 0;
  for (let k = 0; k < stones.count; k += 31) {
    stones.getMatrixAt(k, m);
    point.setFromMatrixPosition(m).add(stones.position);
    if (Math.hypot(point.x - basin.position.x, point.z - basin.position.z) > 50) continue;
    point.y += 2;
    ray.set(point, down);
    const hit = ray.intersectObject(basin)[0];
    assert(hit, '碎块脱离台地');
    offset = Math.max(offset, Math.abs(hit.distance - 2));
    samples++;
  }
  assert(samples > 30 && offset < .001, '碎块未接触台地');
  summary.push({ radius, triangles, clearance: +clearance.toFixed(3), samples, offset: +offset.toFixed(6) });
}
console.log('间歇泉', summary);

// 只量水团，保证底部不会靠透明度极低的雾粒掩住空洞。
// 尺寸取每个精灵中心 55% 的竖直范围，以覆盖颗粒纹理造成的镂空。
{
  const jet = group.children.find(t => t.geometry.attributes.spray);
  const { spray } = jet.geometry.attributes;
  const { seconds, phase, span } = jet.material.uniforms;
  assert.equal(spray.count, 620);
  function measure(t) {
    const ranges = [];
    for (let i = 0; i < spray.count; i++) {
      const velocity = spray.getZ(i), age = t - spray.getY(i), k = age / spray.getW(i);
      if (velocity < 0 || age < .024 || k > .84) continue;
      const h = velocity * age * (1 - k);
      const half = (.85 + k * 2.35 + spray.getX(i) * 31 % 1 * .72) * .43;
      ranges.push([h - half, h + half]);
    }
    let gap = 0, top = 0;
    for (const [a, b] of ranges.sort((p, q) => p[0] - q[0])) {
      if (top < 24) gap = Math.max(gap, a - top);
      top = Math.max(top, b);
    }
    return { gap, top };
  }
  seconds.value = 25.12;
  spout(ox, oy, ox, oy, true);
  const peak = measure(phase.value * span.value);
  const gap = Math.max(...Array.from({ length: 258 }, (_, i) => measure(.31 + i * .01).gap));
  console.log('水柱喷发', { peak, gap });
  assert(peak.top > 34 && peak.top < 45 && peak.gap < .4 && gap < .8);
}
{
  // 每块喷气石的中心均落回本锥形网格，防止改动轮廓后碎石重新悬空。
  const { geothermal } = await import('../src/world/geothermal.js');
  const scene = new T.Scene(), [x, y] = [600737, 573370];
  await focus(x, y);
  const field = geothermal(scene, ground, { u: { seconds: { value: 0 } } });
  try {
    globalThis.Image = class {};
    field(x, y, x, y, true);
  } finally {
    if (originalImage === undefined) delete globalThis.Image;
    else globalThis.Image = originalImage;
  }
  const models = [];
  scene.traverseVisible(t => { if (t.isInstancedMesh) models.push(t); });
  const cone = models.find(t => t.geometry.type === 'LatheGeometry');
  const stones = models.find(t => t.count === 46 * cone.count);
  const { index, attributes: { position } } = cone.geometry;
  const inv = new T.Matrix4(), face = new T.Triangle(), p = new T.Vector3();
  let max = 0;
  for (let k = 0; k < stones.count; k++) {
    cone.getMatrixAt(Math.floor(k / 46), inv);
    stones.getMatrixAt(k, m);
    point.setFromMatrixPosition(m).applyMatrix4(inv.invert());
    let min = Infinity;
    for (let i = 0; i < index.count; i += 3) {
      face.setFromAttributeAndIndices(position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
      min = Math.min(min, face.closestPointToPoint(point, p).distanceTo(point));
    }
    max = Math.max(max, min);
  }
  console.log('泥泉石锥', { count: stones.count, max });
  assert(stones.count >= 200 && max < .001);
}

const { sites } = await import('../src/world/landmarks.js');
const { skogaField } = await import('../src/world/falls-ground.js');
const skoga = sites.find(s => s.id === 'skogafoss');
await load('eyjafjoll', skoga.x, skoga.y);
for (const [u, v] of [[-54, 94], [-51, 152], [55, 155], [75, 216]]) {
  const x = skoga.x + skoga.cs * u + skoga.sn * v, y = skoga.y + skoga.sn * u - skoga.cs * v;
  assert(skogaField(x, y));
  assert.equal(geo.waterDepth(x, y), 0, '斯科加草坡被认作河道');
  assert.notEqual(geo.type(x, y), 1);
}
assert(!skogaField(skoga.x, skoga.y));
// 在冰川山麓补丁上检查梯段和休息台。各自投影到崖壁时，曾在同一段木梯内留下数米的缺级。
const { skogafoss, gullfoss, svartifoss } = await import('../src/world/falls.js');
const { LandmarkMesh } = await import('../src/world/site-mesh.js');
for (const fine of [false, true]) {
  const terrain = (x, z) => geo.base(skoga.x + skoga.cs * x + skoga.sn * z, skoga.y + skoga.sn * x - skoga.cs * z);
  const h = skoga.size.height_m;
  const base = Math.min(...[0, h * .5 + 4, h * .9 + 6, h * .28 + 4].map(z => terrain(0, z)));
  const mesh = new LandmarkMesh(), cliff = new LandmarkMesh();
  skogafoss(mesh, skoga, fine, (x, z) => terrain(x, z) - base);
  cliff.grids = mesh.grids.filter(grid => [88, 81.15, 81.25].includes(grid[4]));
  const build = cliff.build();
  let next;
  do { next = build.next(); } while (!next.done);
  const slope = new T.Mesh(next.value, new T.MeshBasicMaterial({ side: T.DoubleSide }));
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, 0, -1), .08, 21.9);
  let last, gap = 0, rise = 0, steps = 0, decks = 0;
  for (const [nx, ny, at, , kind] of mesh.grids) {
    if (kind !== 1 || nx !== 1) continue;
    const a = new T.Vector3(...at(.5, 0)), b = new T.Vector3(...at(.5, 1));
    if (last) gap = Math.max(gap, a.distanceTo(last));
    if (Math.abs(a.y - b.y) < .001) decks++;
    if (ny > 1) {
      steps += ny / 2;
      rise = Math.max(rise, 2 * (b.y - a.y) / ny);
    }
    for (let j = 0; j <= ny; j += ny > 1 ? 2 : 1) {
      ray.ray.origin.set(...at(.5, j / ny));
      ray.ray.origin.z += 22;
      assert.equal(ray.intersectObject(slope).length, 0, '梯段被崖体或草坡掩埋');
    }
    // 观景台背向水帘的一角会贴着草坡，中心无遮挡时也要核到边缘。
    if (Math.abs(a.y - b.y) < .001) for (const side of [0, 1]) for (const v of [.5, .75, 1]) {
      ray.ray.origin.set(...at(side, v));
      ray.ray.origin.z += 22;
      assert.equal(ray.intersectObject(slope).length, 0, '草坡盖住休息台边缘');
    }
    last = b;
  }
  assert(decks >= 5 && gap < .001 && (!fine || (steps >= 350 && rise <= .18)));
  console.log('斯科加观景梯', { fine, steps, decks, rise, gap });
  slope.geometry.dispose();
  slope.material.dispose();
}

const gold = sites.find(s => s.id === 'gullfoss');
const { patch } = await load(gold.id, gold.x, gold.y);
const { reliefSegments } = await import('../src/world/local-relief.js');
const pointAt = (u, v) => [gold.x + u * gold.cs + v * gold.sn, gold.y + u * gold.sn - v * gold.cs];
const g = (u, v) => geo.base(...pointAt(u, v));
const span = (patch.size - 1) * (patch.step ?? 10) / reliefSegments(patch.size, patch.name);
// GPU 画两个三角面。只测双线性高度会漏掉崖沿上凸的那条对角线。
function ridge(x, y) {
  const i = (x - patch.x) / span, j = (y - patch.y) / span;
  const u = i - Math.floor(i), v = j - Math.floor(j);
  const a = x - u * span, b = y - v * span;
  const north = geo.base(a, b + span), east = geo.base(a + span, b);
  return u + v < 1
    ? (1 - u - v) * geo.base(a, b) + u * east + v * north
    : (u + v - 1) * geo.base(a + span, b + span) + (1 - v) * east + (1 - u) * north;
}
const height = gold.size.height_m;
const base = Math.min(...[0, height * .5 + 4, height * .9 + 6, height * .28 + 4].map(v => g(0, v)));
for (const fine of [false, true]) {
  const mesh = new LandmarkMesh();
  gullfoss(mesh, gold, fine, (u, v) => g(u, v) - base);
  // 对三棱绳的每个截面取中心，检查张力和地形造成的落差。
  let lowest = Infinity, highest = -Infinity, ropes = 0;
  for (const [nx, ny, at, , kind] of mesh.grids) {
    if (kind !== 3 || nx !== 3) continue;
    ropes++;
    for (let j = 0; j <= ny; j++) {
      const p = new T.Vector3();
      for (let k = 0; k < nx; k++) p.add(new T.Vector3(...at(k / nx, j / ny)));
      p.multiplyScalar(1 / nx);
      const clearance = p.y + base - g(p.x, p.z);
      lowest = Math.min(lowest, clearance);
      highest = Math.max(highest, clearance);
    }
  }
  console.log('黄金瀑布护索', { fine, ropes, lowest, highest });
  assert(ropes > 80 && lowest > .55 && highest < 1.3, '护索入地或悬空');
  const [cols, rows, cap] = mesh.grids.find(a => a[4] === 81);
  let min = Infinity;
  for (const s of [.8095, .8118, .8163, .8207]) for (const t of [.091, .1139, .1347]) {
    const i = Math.floor(s * cols), j = Math.floor(t * rows);
    const u = s * cols - i, v = t * rows - j;
    const a = new T.Vector3(...cap(i / cols, j / rows));
    const b = new T.Vector3(...cap((i + 1) / cols, j / rows));
    const c = new T.Vector3(...cap(i / cols, (j + 1) / rows));
    const d = new T.Vector3(...cap((i + 1) / cols, (j + 1) / rows));
    const p = u + v <= 1
      ? a.multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v)
      : d.multiplyScalar(u + v - 1).addScaledVector(b, 1 - v).addScaledVector(c, 1 - u);
    min = Math.min(min, p.y + base - ridge(...pointAt(p.x, p.z)));
  }
  console.log('古佛斯东岸', { cols, rows, min });
  assert(min > .05, '崖沿草皮与高程凸脊重合');
}
for (const id of ['dettifoss', 'svartifoss']) {
  const site = sites.find(s => s.id === id), { x, y, cs, sn } = site;
  const { original, patch } = await load(id, x, y);
  const step = patch.step ?? 10, n = patch.size;
  let clearance = 130, changed = 0;
  for (let i = 0; i < n * n; i++) {
    const k = 4 * i, old = (original[k] * 256 + original[k + 1]) * .1;
    assert.equal(geo.relief.data[i * 2 + 1], original[k + 2] - 128);
    if (Math.abs(geo.relief.data[i * 2] - old) <= .001) continue;
    changed++;
    const px = patch.x + i % n * step, py = patch.y + Math.floor(i / n) * step;
    const q = roads.nearest(px, py, 130, {});
    if (q) clearance = Math.min(clearance, q.d - q.s.half);
  }
  const at = (u, v) => geo.base(x + u * cs + v * sn, y + u * sn - v * cs);
  const support = id === 'dettifoss' ? at(81, 176) : at(0, -6);
  console.log(id, { changed, clearance, support });
  assert(changed > 0 && changed < 64);
  assert(clearance > Math.SQRT2 * step, '瀑布地形调整进入公路插值范围');
  if (id === 'dettifoss') {
    assert(support > 253.9 && support < 255);
    const { canyon, canyonBank } = await import('../src/world/falls-floor.js');
    const { centre, half } = canyon(166), wall = centre + half + canyonBank(166, 1);
    assert(at(85, 166) < 256 && at(wall, 166) < 256, '砾石滩在崖脚前抬起');
    assert(at(wall + 24, 166) > 292, '柱壁后缘没有接回台地');
  } else {
    const h = site.size.height_m, base = Math.min(...[0, h*.5+4, h*.9+6, h*.28+4].map(z => at(0,z)));
    for (const fine of [false, true]) {
      const mesh = new LandmarkMesh();
      svartifoss(mesh, site, fine, (x,z) => at(x,z) - base);
      const pool = mesh.grids.find(g => g[4] === 94), foam = mesh.grids.find(g => g[4] === 93);
      assert(mesh.grids.indexOf(pool) < mesh.grids.indexOf(foam), '潭面不能盖住白沫');
      const level = pool[2](0,0)[1], center = foam[2](0,0);
      for (let i = 0; i <= foam[0]; i++) {
        const u = i / foam[0];
        assert.deepEqual(foam[2](u,0), center, '白沫中心有空洞');
        assert(Math.abs(foam[2](u,1)[1] - level) < .05, '白沫边缘离开水面');
      }
      const sheets = mesh.grids.filter(g => g[4] >= 90 && g[4] <= 92);
      assert.equal(sheets.length, 3);
      for (const [cols, rows, point] of sheets) for (let i = 0; i <= cols; i++) {
        const u = i / cols, [x,y,z] = point(u,1);
        assert(Math.hypot(x/9,(z+3)/6.5) < .76 && y < level, '水帘末端没有浸入潭面');
        assert(point(u,1-1/rows)[1] > level, '最后一段水帘不应完全没入水中');
      }
    }
    for (let u = -10; u <= 10; u++) {
      assert(at(u, -6) < 215.8 && at(u, -2) < 215.5, '潭后的斜坡穿出柱廊');
    }
    for (const u of [-17, 17]) assert(at(u, -6) < 216.7, '柱廊两翼仍有突出的雪坡');
  }
}
