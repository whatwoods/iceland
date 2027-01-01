// node tools/vegetation-check.mjs [--island]  检查三档草丛、林地切换、花圃；可选真岛道路
// node tools/look.mjs dist shots/plants "$(node tools/vegetation-check.mjs --views)" size=960x480
import assert from 'node:assert/strict';
import * as T from 'three';
import './drive/hooks.mjs';

const forest = '64.0189865,-16.9887908,-48.541';
const dense = '64.0194231,-16.9910018,-69.219';
const church = '65.6802782,-18.0901812,208';
const field = '63.523695,-19.544190,190';
const lavaViews = ['63.972292,-22.364606,51.748967', '63.697,-18.408,84'];
if (process.argv.includes('--views')) {
  console.log([
    `grove|${forest}|13|clear|winter|chase|D`,
    `dense|${dense}|13|clear|winter|chase|D`,
    `leaf|${forest}|14|clear|summer|photo,1.7,-62,0,4|D`,
    `stair|${church}|14|clear|summer|photo,2,226,0,6|D`,
    `stairIce|${church}|13|clear|winter|photo,2,226,0,6|D`,
    `edge|${field}|13|clear|winter|photo,1.18,190,0,-9|D`,
    `grass|${field}|14|clear|summer|photo,1.18,190,0,-9|D`,
    'lupin|63.523132,-19.538381,104.51|15|clear|summer|chase|D',
    `lava|${lavaViews[0]}|15|cloudy|summer|chase|D`,
    `moss|${lavaViews[1]}|14|clear|summer|chase|D`,
  ].join(';'));
  process.exit(0);
}

const { cardGeometry, drawMeadow, meadowAtlas, tuftBlend } = await import('../src/world/meadow-cards.js');
const { meadowRoots, hash } = await import('../src/world/meadow-plants.js');
const { species, treeGeometry, treeModel, atlasRows } = await import('../src/world/tree-shapes.js');
const { treePlacements, farTreeCapacity } = await import('../src/world/birch.js');
const { stairBeds } = await import('../src/world/meadow-flowers.js');
const { LandmarkMesh } = await import('../src/world/site-mesh.js');
const { townLawn, fillTownGround } = await import('../src/world/meadow-ground.js');
const { default: cities } = await import('../src/generated/landuse.js');

// 和着色器共用两位地类，逐个检查跨字节、跨城区的草坪与步道边界。
{
  const n = cities.areas.reduce((sum, [, , w, h]) => sum + w * h / 4, 0);
  const cells = new Uint8Array(n);
  assert.equal(fillTownGround(cells, 0), n);
  let offset = 0;
  for (const [x, y, w, h] of cities.areas) {
    let lawns = 0;
    for (let j = 1; j < h - 1; j += 5) for (let i = 1; i < w - 1; i += 5) {
      const ok = townLawn(cells, x + i * cities.step, y + j * cities.step);
      let green = true;
      for (let a = j - 1; a <= j + 1; a++) for (let b = i - 1; b <= i + 1; b++) {
        const value = cells[offset + a * (w / 4) + Math.floor(b / 4)];
        if ((value >> (2 * (b % 4)) & 3) !== 1) green = false;
      }
      assert.equal(ok, green, '停车场、步道和未标注区域须留空');
      lawns += +ok;
    }
    assert(lawns > 0);
    offset += w * h / 4;
  }
}

// 每种植被独占一层，每层都要能单独缩小，避免上一行的草根混入草尖。
function checkAtlas() {
  const create = document.createElement;
  try {
    for (const half of [false, true]) {
      const origins = [];
      const ctx = new Proxy({
        translate(x, y) { origins.push([x, y]); },
      }, { get: (obj, key) => obj[key] ?? (() => {}) });
      document.createElement = () => ({ getContext: () => ctx });
      const atlas = meadowAtlas(half), image = atlas.image;
      const width = half ? 256 : 512, height = width/2;
      assert(atlas.isDataArrayTexture && atlas.premultiplyAlpha && atlas.generateMipmaps && !atlas.flipY);
      assert.equal(atlas.version, 1);
      assert.deepEqual([image.width, image.height, image.depth], [width, height, 10]);
      assert.equal(image.data.width, width);
      assert.equal(image.data.height, height*image.depth);
      assert.equal(atlas.minFilter, T.LinearMipmapLinearFilter);
      assert.equal(atlas.magFilter, T.LinearFilter);
      assert.deepEqual(origins, Array.from({ length: 10 }, (_, i) => [0, i*256]));
      atlas.dispose();
    }
  } finally {
    document.createElement = create;
  }
}
checkAtlas();

function geometry(g) {
  const n = g.attributes.position.count;
  assert(n > 0 && g.index.count % 3 === 0);
  assert(g.index.array.every(i => i < n));
  for (const a of Object.values(g.attributes)) {
    assert.equal(a.count, n);
    assert(a.array.every(Number.isFinite));
  }
  return g.index.count / 3;
}

for (const close of [true, false]) {
  const g = cardGeometry(close);
  geometry(g);
  const roots = meadowRoots(g.userData.tufts);
  assert.deepEqual(roots, meadowRoots(roots.length));
  let min = 1;
  for (let i = 0; i < roots.length; i++) for (let j = 0; j < i; j++) {
    const d = roots[i].map((x, axis) => Math.abs(x - roots[j][axis]));
    min = Math.min(min, Math.hypot(...d.map(x => Math.min(x, 1 - x))));
  }
  assert(min > .04, '草根挤在一起');
  const tiers = [];
  for (const tier of [0, 1, 2]) {
    const count = [];
    for (const winter of [0, 1]) {
      drawMeadow(g, tier, winter);
      const { start, count: indices } = g.drawRange;
      assert(indices > 0 && start + indices <= g.index.count && indices % 3 === 0);
      count.push(indices / 3);
    }
    assert(count[0] <= (close ? 90 : 40), '单格草簇三角形超出预算');
    assert(close ? count[1] < count[0] && count[1] <= 54 : count[1] === count[0]);
    tiers.push(count.join('/'));
  }
  const {tuftRank} = g.attributes, {tufts,perTuft,perWinter} = g.userData;
  const stride = tuftRank.count/tufts;
  let peak = 0;
  for (let i = 0; i < tufts; i++) {
    const rank = tuftRank.getX(i*stride);
    for (let k = 1; k < stride; k++) assert.equal(tuftRank.getX(i*stride+k),rank,'同一草簇分两次出现');
  }
  for (const winter of [0,1]) for (let j = 0; j <= 60; j++) {
    const level = j/30;
    drawMeadow(g,level,winter);
    const drawn = g.drawRange.count / (winter && perWinter ? perWinter : perTuft);
    assert(Number.isInteger(drawn) && drawn <= tufts, '切档时绘制了不完整的草簇');
    for (let i = 0; i < tufts; i++) {
      const rank = tuftRank.getX(i*stride);
      if (i >= drawn) assert(rank+1e-6 >= level,'切档时提前裁去尚未隐去的草簇');
      for (const phase of [0,.025,.05]) {
        const weight = v => T.MathUtils.smoothstep(v - rank - phase,0,tuftBlend);
        if (j) peak = Math.max(peak, weight(level) - weight(level-1/30));
        assert(weight(level) - weight(level-.075) < .34,'低帧率下换档草根突变');
      }
    }
  }
  assert(peak < .16, '草簇换档单帧权重过大');
  console.log(close ? '近草' : '远草', '每格夏/冬三角', ...tiers, '换档根级步幅', peak);
}

const meshes = {};
for (const key of species) {
  const tree = treeModel(key);
  const variants = [[key, false, 256], [key + 'Far', true, farTreeCapacity(key)]];
  if (key === 'birch') {
    assert.equal(tree.crowns.length, 5);
    variants.push(['birchGrove', 'grove', 512]);
  }
  for (const [name, mode, max] of variants) {
    const g = treeGeometry(tree, mode), n = geometry(g);
    if (mode === 'grove') assert(n <= 150);
    if (mode === true) assert(n <= 12);
    const { uv, treeSurface } = g.attributes;
    for (let i = 0; i < uv.count; i++) {
      const part = treeSurface.getX(i);
      const u = uv.getX(i) + (part === 5 ? .25 : 0);
      const v = uv.getY(i) - (part === 1 || part === 3 ? 1 / atlasRows : 0);
      assert(u >= 0 && u <= 1 && v >= 0 && v <= 1, name + ' 冬季越格');
    }
    const batch = meshes[name] = new T.InstancedMesh(g, null, max);
    batch.instanceColor = new T.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    batch.count = 0;
  }
}

const treeTime = { value: 0 };
for (const mesh of Object.values(meshes)) mesh.material = { userData: { treeTime } };
const lod = treePlacements(meshes), shape = new T.Object3D(), color = new T.Color();
function place(key, x, y, z, w, h, d, a, tint, pitch = 0, reach = 0, low) {
  shape.position.set(x, z, -y);
  shape.scale.set(w, h, d);
  shape.rotation.y = a;
  shape.updateMatrix();
  lod.put(lod.groups[key], shape.matrix, color.setHex(tint), reach, low);
}
function audit() {
  let count = 0, triangles = 0;
  for (const m of Object.values(meshes)) {
    assert(m.count <= m.instanceMatrix.count);
    count += m.count;
    triangles += m.count * m.geometry.index.count / 3;
  }
  return { count, triangles };
}
function stand(origin) {
  lod.begin();
  for (let i = 0; i < 1356; i++) {
    const r = 7 * Math.sqrt(i), a = i * 2.4, h = 2 + hash(i, 1, 4) * 6;
    place('birch', r * Math.cos(a) - origin, r * Math.sin(a), h * .5, h, h, h, a, 0xffffff);
  }
  lod.commit(origin, 0, 2);
}
stand(0);
let peak = 0, submitted = 0, capacity = 0;
const versions = new Map();
for (let x = 0; x <= 240; x++) {
  lod.update(x, 0);
  for (const mesh of Object.values(meshes)) {
    for (const attr of [mesh.instanceMatrix,mesh.instanceColor,mesh.geometry.attributes.treeReach]) {
      const previous = versions.get(attr);
      if (attr.version === previous) continue;
      versions.set(attr,attr.version);
      if (!mesh.count || !x) continue;
      assert.deepEqual(attr.updateRanges,[{start:0,count:mesh.count*attr.itemSize}]);
      submitted += mesh.count*attr.itemSize*attr.array.BYTES_PER_ELEMENT;
      capacity += attr.array.byteLength;
    }
  }
  const { count, triangles } = audit();
  assert.equal(count, 1356);
  if (x === 97) {
    const before = lod.groups.birch.mask.slice();
    stand(192);
    assert.deepEqual(lod.groups.birch.mask, before, '平移后同一位置的分档发生跳动');
  }
  peak = Math.max(peak, triangles);
}
assert(peak < 110000);
console.log('模拟桦林 241 个位置，单遍树木峰值', peak, '三角');
assert(submitted > 0 && submitted < capacity);
console.log('树木实例属性更新字节数与整段容量',submitted,capacity);

for (const fine of [false, true]) {
  const m = new LandmarkMesh();
  for (const _ of stairBeds(m, (x, z) => -.24 * z + .03 * x, 1.05, fine));
  const build = m.build();
  let result = build.next();
  while (!result.done) result = build.next();
  const g = result.value, n = geometry(g);
  const layers = new Set();
  for (let i = 0; i < g.attributes.surface.count; i++) layers.add(g.attributes.surface.getZ(i));
  assert.deepEqual(layers, new Set([56, 57, 58, 59, 60, 61]));
  assert(n <= 3000 && g.attributes.normal.array.every(Number.isFinite));
  console.log(fine ? '近花圃' : '远花圃', n, '三角');
}

if (process.argv.includes('--island') || process.argv.includes('--motion')) {
  const { world, project } = await import('./drive/island.mjs');
  const { treeStands } = await import('../src/world/tree-stands.js');
  const { convergence } = await import('../src/world/projection.js');
  const { ground, focus } = await world();
  for (const at of [forest, dense]) {
    const [x, y] = project(...at.split(',').map(Number));
    const ox = Math.round(x / 192) * 192, oy = Math.round(y / 192) * 192;
    await focus(x, y);
    const add = (k, a, b, ...rest) => place(k, a - ox, b - oy, ...rest);
    lod.begin();
    for (const _ of treeStands(ground, ox, oy, 2, add).populate());
    lod.update(x, y);
    lod.commit(ox, oy, 2);
    const { count, triangles } = audit();
    assert(count > 950 && triangles < 125000);
    console.log(at, '真岛树木', count, '株，单遍', triangles, '三角');
    // 高档降到流畅时先按 treeReach.z 退远树，稍后才换成低档批次。检查两个阶段的完整近冠。
    function nearBirches() {
      const roots = new Set();
      for (const mesh of lod.groups.birch.meshes) {
        const matrix = mesh.instanceMatrix.array, range = mesh.geometry.attributes.treeReach;
        for (let i = 0; i < mesh.count; i++) {
          const p = 16 * i + 12, tx = matrix[p], tz = matrix[p + 2], d = Math.hypot(ox + tx - x, oy - tz - y);
          if (d > 50) continue;
          assert(d <= .76 * range.getZ(i), '近处幼桦在流畅档过早隐去');
          roots.add(tx + ',' + tz);
        }
      }
      return roots;
    }
    const near = nearBirches();
    lod.begin();
    for (const _ of treeStands(ground, ox, oy, 0, add).populate());
    lod.commit(ox, oy, 0);
    assert(near.size > 20);
    assert.deepEqual(nearBirches(), near, '换到流畅档时近处幼桦缺失');
    console.log('两档 50 米内一致', near.size, '株，流畅档单遍', audit().triangles, '三角');
    if (at === dense) {
      // 地块边界和角点相同车位的树不得因换格消失。读已经提交的实例，包含满批次截断的影响。
      for (const tier of [0, 1, 2]) {
        const tiles = new Map();
        function inspect(cx, cy, eyeX, eyeY) {
          const id = cx + ',' + cy;
          if (!tiles.has(id)) {
            const saved = [];
            for (const _ of treeStands(ground, cx, cy, tier, (...args) => saved.push(args)).populate());
            tiles.set(id, saved);
          }
          lod.begin();
          for (const [name, px, py, ...rest] of tiles.get(id)) place(name, px - cx, py - cy, ...rest);
          lod.update(eyeX, eyeY);
          lod.commit(cx, cy, tier);
          const seen = new Map();
          for (const [name, mesh] of Object.entries(meshes)) {
            const m = mesh.instanceMatrix.array;
            for (let i = 0; i < mesh.count; i++) {
              const tx = cx + m[i * 16 + 12], ty = cy - m[i * 16 + 14], d = Math.hypot(tx - eyeX, ty - eyeY);
              const reach = mesh.geometry.attributes.treeReach.getX(i);
              if (reach && d >= reach) continue;
              const key = Math.round(tx * 64) * 6e7 + Math.round(ty * 64);
              const end = mesh.geometry.attributes.treeReach.getY(i);
              seen.set(key, { name, reach, d, end });
            }
          }
          return seen;
        }
        let checked = 0, late = 0, sudden = 0;
        for (const [dx, dy] of [[192, 0], [0, 192], [-192, 0], [0, -192], [192, 192], [-192, -192]]) {
          const ex = ox + dx / 2, ey = oy + dy / 2;
          const a = inspect(ox, oy, ex, ey), b = inspect(ox + dx, oy + dy, ex, ey);
          assert(a.size > 100 && b.size > 100);
          for (const [left, right] of [[a, b], [b, a]]) for (const [id, tree] of left) {
            const other = right.get(id);
            assert(other && tree.name === other.name && Math.abs(tree.reach - other.reach) < .01,
              `地块切换时 ${tree.d.toFixed(2)} 米处的 ${tree.name} 突变`);
          }
          checked += a.size;
          // 模拟地形队列拥塞，整整驶入 96 米才完成换格。以遮挡前的最大树冠覆盖率检查迟到树木。
          treeTime.value += 1;
          const lag = 96 / Math.hypot(dx, dy), lx = ex + dx * lag, ly = ey + dy * lag;
          const past = inspect(ox, oy, lx, ly), current = inspect(ox + dx, oy + dy, lx, ly);
          for (const [id, tree] of current) {
            if (past.has(id)) continue;
            const amount = tree.reach ? 1 - T.MathUtils.smoothstep(tree.d, .76 * tree.reach, tree.reach) : 1;
            if (amount > .4) sudden++;
            assert(Math.abs(tree.end - treeTime.value - .24) < .001, '迟到树木未从零覆盖率淡入');
            late++;
          }
          treeTime.value += .12;
          const again = inspect(ox + dx, oy + dy, lx, ly);
          for (const [id, tree] of current)
            if (!past.has(id)) assert.equal(again.get(id)?.end, tree.end, '重复换片打断了树木过渡');
        }
        console.log('六条相邻地块交界，档位', tier, '核对', checked, '株树');
        assert(late > 0 && sudden > 0);
        console.log('换格延迟 96 米，档位', tier, '迟到', late, '株，其中超过四成覆盖率', sudden, '株');
      }
    }
  }

  // 持续行驶会改变树种批次的占用率。只检查地块边界上的静帧无法发现视距因容量变化而突然收缩。
  if (process.argv.includes('--motion')) {
    for (const at of [dense, forest, '64.255964,-21.140989,38.33124']) {
      const [lat, lon, bearing] = at.split(',').map(Number), [x, y] = project(lat, lon);
      const heading = (bearing - convergence(lon)) * Math.PI / 180;
      await focus(x, y);
      for (const tier of [0, 1, 2]) {
        const saved = new Map();
        function populate(cx, cy) {
          const key = cx + ',' + cy;
          if (!saved.has(key)) {
            const trees = [];
            for (const _ of treeStands(ground, cx, cy, tier, (...args) => trees.push(args)).populate());
            saved.set(key, trees);
          }
          lod.begin();
          for (const [kind, a, b, ...args] of saved.get(key)) place(kind, a - cx, b - cy, ...args);
          lod.commit(cx, cy, tier);
        }
        let peak = 0, count = 0, skipped = 0, frames = 0, triangles = 0;
        for (const wait of [0, 8, 34, 76]) {
          let tag = '', due = -1, ox, oy, previous = new Map(), current = new Map();
          treeTime.value += 1;
          for (let n = 0; n < 475; n++) {
            const along = (n - 146) * 2.78;
            const ex = x + along * Math.sin(heading), ey = y + along * Math.cos(heading);
            const cx = Math.round(ex / 192) * 192, cy = Math.round(ey / 192) * 192;
            const key = cx + ',' + cy;
            treeTime.value += 1 / 30;
            lod.update(ex, ey);
            if (key !== tag) {
              if (due >= 0) skipped++;
              tag = key;
              due = n ? n + wait : 0;
            }
            if (due === n) {
              ox = cx;
              oy = cy;
              due = -1;
              populate(ox, oy);
            }
            current.clear();
            triangles = Math.max(triangles, audit().triangles);
            for (const mesh of Object.values(meshes)) {
              const m = mesh.instanceMatrix.array, range = mesh.geometry.attributes.treeReach;
              for (let i = 0; i < mesh.count; i++) {
                const tx = ox + m[i * 16 + 12], ty = oy - m[i * 16 + 14];
                const id = Math.round(tx * 64) * 6e7 + Math.round(ty * 64);
                const d = Math.hypot(tx - ex, ty - ey), reach = range.getX(i);
                const present = reach ? 1 - T.MathUtils.smoothstep(d, reach * .76, reach) : 1;
                const arrival = 1 - T.MathUtils.smoothstep(range.getY(i) - treeTime.value, 0, .24);
                if (present * arrival <= 0) continue;
                current.set(id, present * arrival);
                if (n) peak = Math.max(peak, Math.abs(present * arrival - (previous.get(id) || 0)));
              }
            }
            for (const [id, amount] of previous) if (!current.has(id)) peak = Math.max(peak, amount);
            count += current.size;
            frames++;
            [previous, current] = [current, previous];
          }
        }
        console.log('连续林地', { at, tier, frames, count, triangles, skipped, peak });
        assert(count > 20000 && skipped > 0);
        assert(peak <= .40, '换格或分档造成树冠整株跳变');
      }
    }
  }

  // 在两片实地熔岩上单独检查绒毛实例的排列。用向上的地面法线，排除坡度剔除的影响。
  const { lavaField, fleeceEnd } = await import('../src/world/lava.js');
  const jobs = { add(task) { for (const _ of task); } };
  for (const at of lavaViews) {
    const [lat, lon, bearing] = at.split(',').map(Number), [x, y] = project(lat, lon);
    await focus(x, y);
    const heading = (bearing - convergence(lon)) * Math.PI / 180;
    const camera = new T.PerspectiveCamera(58, 2, .22, 62000);
    camera.position.set(-5.82 * Math.sin(heading), ground.height(x, y) + 2.93, 5.82 * Math.cos(heading));
    camera.lookAt(camera.position.x + Math.sin(heading), camera.position.y - .185, camera.position.z - Math.cos(heading));
    camera.updateMatrixWorld();
    const frustum = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const winter = { value: 0 }, root = new T.Group();
    const lava = lavaField(root, ground, { u: { winter } }, jobs, () => false);
    function read(tier, snow) {
      winter.value = snow;
      // 只在地衣材质请求期间提供空图片，不能让纯 Node 地图载入器误判为浏览器。
      const previous = globalThis.Image;
      globalThis.Image ??= class {};
      try {
        lava.update(x, y, x, y, tier, true, (a, b, cx, cy, normal) => {
          normal.set(0, 1, 0);
          return ground.height(a, b);
        });
      } finally {
        if (!previous) delete globalThis.Image;
      }
      lava.cull(frustum);
      const base = [];
      let fur = 0, expected = 0;
      for (const m of root.children) {
        if (!m.visible) continue;
        const { shell, band, eye } = m.material.uniforms;
        if (band.value.x >= 0) continue;
        const { lavaTrait, lavaSkin } = m.geometry.attributes;
        assert(lavaSkin.array.every(Number.isFinite));
        for (let i = 0; i < m.count; ++i) {
          const a = m.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
          const visible = lavaTrait.getX(i) === 0 && Math.hypot(a[12] - eye.value.x, a[14] - eye.value.y) < fleeceEnd;
          if (shell.value) {
            assert(visible, '裸岩或远处仍在绘制绒毛');
            fur++;
          } else {
            if (visible && tier && !snow) expected += 2;
            base.push([a.join(), lavaTrait.array.subarray(i * 4, i * 4 + 4).join()].join());
          }
        }
      }
      assert.equal(fur, expected);
      assert(base.length > 35);
      return { base: base.sort(), fur };
    }
    const summer = read(2, 0), snow = read(2, 1);
    assert.deepEqual(snow.base, summer.base, '冬季剔除绒毛改变了主岩块');
    assert.equal(summer.fur > 0, at === lavaViews[1]);
    assert.equal(read(0, 0).fur, 0);
    console.log(at, '近中景熔岩', summer.base.length, '团，夏冬绒片', summer.fur, snow.fur);
  }
}
