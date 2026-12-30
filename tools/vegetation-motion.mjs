// node tools/vegetation-motion.mjs [--stress] [--travel]
// node tools/vegetation-motion.mjs --origin 单独检查浮动原点越过两千米边界。
// node tools/vegetation-motion.mjs --adaptive 原地自动切档，补格任务延迟 8 帧。
// node tools/vegetation-motion.mjs --adaptive --travel 行进中连续踩遍三档，共用路床、岩石任务队列。
// 沿固定方位驾驶，先执行上一帧的生成任务，再移动车位。按生成器的分段计预算，机器快慢不影响结果。
import assert from 'node:assert/strict';
import * as T from 'three';
import { sceneryStep } from '../src/quality.js';
import { project, world } from './drive/island.mjs';

const { Jobs, travelBudget } = await import('../src/world/jobs.js');
const { coverPatch, nearGround } = await import('../src/world/near-ground.js');
const { pavement } = await import('../src/world/pavement.js');
const { cardSpan, tuftBlend } = await import('../src/world/meadow-cards.js');
const { parcelSeed } = await import('../src/world/meadow-ground.js');
const { convergence } = await import('../src/world/projection.js');
const { ground, focus } = await world();
const travel = process.argv.includes('--travel');
const shifting = process.argv.includes('--adaptive');
if (travel) ground.jobs.wake = null;

const sites = [
  ['R07', 64.735502, -14.419839, 325.50388],
  ['R01', 63.523132, -19.538381, 104.510607],
  ['R13', 63.492701, -18.525454, 44.695957],
];
const fract = (v) => v - Math.floor(v);
const smooth = T.MathUtils.smoothstep;
const allSides = new T.Frustum();
for (const plane of allSides.planes) plane.constant = 1e5;

// 草根的位置、主种和远近交接与 meadow-cards.js 一致。忽略花簇、植被遮挡和水岸剔除，取本格显示权重上界。
function cardWeight(mesh, index, col, row, dense) {
  const m = mesh.instanceMatrix.array, mi = index * 16;
  const g = mesh.geometry, { eye, innerBand, reach, tallReach, grassLevel } = mesh.material.uniforms;
  const roots = g.attributes.tuft, cover = g.attributes.cover;
  const stride = roots.count / g.userData.tufts, count = g.drawRange.count / g.userData.perTuft;
  const span = cardSpan(dense), plot = parcelSeed(col, row);
  let max = 0;
  for (let i = 0; i < count; i++) {
    const k = i * stride, t = roots.getZ(k);
    const kind = fract(t + plot * 3.43) < cover.getZ(index) ? cover.getY(index) : cover.getX(index);
    if (kind < -.5) continue;
    const born = g.attributes.tuftRank.getX(k) + .05*fract(plot*10.431 + t);
    const weight = smooth(grassLevel.value-born,0,tuftBlend);
    let x = (fract(roots.getX(k) / span + .5 + plot * 13.71) - .5) * span;
    let z = (fract(roots.getY(k) / span + .5 + plot * 51.29) - .5) * span;
    let seed = fract(t * 7.31 + plot * 23.7);
    const lawn = m[mi + 5] < .40 && kind < 3;
    const split = dense && (kind < 3 || cover.getX(index) < -.5 || kind === 5 || kind === 6);
    for (let j = 0; j < (split ? 2 : 1); j++) {
      if (j) {
        const sx = (fract(seed * 14.1) - .5) * (lawn ? .43 : .54);
        const sz = (fract(seed * 67.3) - .5) * (lawn ? .43 : .54);
        x += Math.abs(x + sx) >= .5 * span ? -sx : sx;
        z += Math.abs(z + sz) >= .5 * span ? -sz : sz;
        seed = fract(seed + .479);
      }
      const dx = m[mi + 12] + m[mi] * x + m[mi + 8] * z - eye.value.x;
      const dz = m[mi + 14] + m[mi + 2] * x + m[mi + 10] * z - eye.value.y;
      const limit = kind === 1 || kind === 3 || kind === 4 || kind >= 6 ? tallReach.value : reach.value;
      const d = Math.hypot(dx, dz), jitter = Math.min(4, limit * .14) * (seed - .5);
      const outer = 1 - smooth(d + jitter, limit * .62, limit);
      max = Math.max(max, weight * outer * smooth(d, innerBand.value.x, innerBand.value.y));
      if (max === 1) return max;
    }
  }
  return max;
}

// 车位和视锥固定，延迟升档所需的大窗口，同时检查降档时离开窗口的地块。
function adaptive(label, x, y) {
  const ox = 1024*Math.round(x/1024), oy = 1024*Math.round(y/1024);
  const jobs = new Jobs(), u = { winter: { value: 0 }, seconds: { value: 0 }, sceneryLevel: {value: 2} };
  for (const dense of [true, false]) {
    const step = dense ? 2.5 : 7;
    const patch = coverPatch(new T.Scene(), ground, { u }, jobs, dense, { value:null });
    function snapshot(tier, run) {
      patch.update(x,y,ox,oy,tier,true);
      if (run) jobs.run(1e8);
      patch.cull(allSides);
      const result = new Map();
      for (const [kind,mesh] of patch.root.children.entries()) {
        const {reach,offset} = mesh.material.uniforms, m = mesh.instanceMatrix.array;
        for (let i = 0; i < mesh.count; i++) {
          const a = ox + offset.value.x + m[16*i+12], b = oy - offset.value.y - m[16*i+14];
          const col = Math.floor(a / step), row = Math.floor(b / step);
          const weight = kind ? 1-smooth(Math.hypot(x-a,y-b),reach.value*.72,reach.value)
            : cardWeight(mesh,i,col,row,dense);
          const amount = weight * (1-mesh.geometry.attributes.entering.getX(i));
          const id = (row*400000 + col)*2 + kind;
          if (amount > 0) result.set(id,amount);
        }
      }
      return result;
    }
    function change(a,b) {
      let max = 0;
      for (const [k,v] of a) max = Math.max(max,Math.abs(v-(b.get(k)||0)));
      for (const [k,v] of b) if (!a.has(k)) max = Math.max(max,v);
      return max;
    }
    const start = snapshot(2,true), counts = [start.size];
    let prior = start, peak = 0;
    for (const target of [1,0,1,2]) {
      for (let i = 0; i < 38; i++) {
        u.seconds.value += 1/30;
        u.sceneryLevel.value = sceneryStep(u.sceneryLevel.value,target,1/30);
        const current = snapshot(target,i >= 8);
        peak = Math.max(peak,change(current,prior));
        prior = current;
      }
      counts.push(prior.size);
    }
    const drift = change(start,prior);
    console.log(label,dense?'近草与碎石':'远草',{counts,peak,drift});
    assert(counts[0] > 0 && peak < .40 && drift < .01,'草格换档时覆盖率突变');
  }
}

// --travel 与实车一样让草丛、地面岩石、路面和路床争用同一队列，按本机实际毫秒调度。
// 正交视锥包含整个散布窗口，隔离镜头运动造成的正常剔除。
function roadside(scene, jobs, u, tier) {
  Object.assign(u, { detailLevel: { value: tier }, daylight: { value: 1 }, wetness: { value: 0 } });
  const road = pavement(scene, ground, jobs, { u });
  const detail = nearGround(scene, ground, { u }, jobs);
  const camera = new T.OrthographicCamera(-5000, 5000, 5000, -5000, .1, 10000);
  camera.position.z = 5000;
  const layers = [];
  scene.traverse((mesh) => {
    if (!mesh.geometry?.attributes.entering || !mesh.geometry.attributes.tuft) return;
    const dense = mesh.parent.children.length === 2;
    layers.push({ dense, step: dense ? 2.5 : 7, patch: { root: mesh.parent } });
  });
  assert.equal(layers.length, 2);
  return {
    layers,
    update(x, y, ox, oy, heading, speed) {
      road.update(x, y, ox, oy, ground.height(x, y), heading, null, true, speed);
      // 只跳过岩石材质请求。地形不用浏览器的 WebP 解码路径。
      globalThis.Image = class {};
      try { detail.update(x, y, ox, oy, u.detailLevel.value, true, true); }
      finally { delete globalThis.Image; }
    },
    cull() { detail.cull(camera); },
  };
}

// 两个窗口共用 Jobs。延迟模式用连续六帧零份额模拟优先解码地形，并在停车后检查临时过渡完全结束。
function drive(x, y, heading, tier, stride, budget, stall, totals) {
  const jobs = travel ? ground.jobs : new Jobs(), scene = new T.Scene();
  const u = { winter: { value: 0 }, seconds: { value: 0 } };
  if (shifting) u.sceneryLevel = {value:tier};
  const roadsideScene = travel && roadside(scene, jobs, u, tier);
  const layers = travel ? roadsideScene.layers : [true, false].map((dense) => ({
    dense, step: dense ? 2.5 : 7, patch: coverPatch(scene, ground, { u }, jobs, dense, { value: null }),
  }));
  const cull = () => {
    if (travel) roadsideScene.cull();
    else for (const { patch } of layers) patch.cull(allSides);
  };
  let previous = new Map();
  const frames = shifting || process.argv.includes('--stress') ? 180 : 90;
  const dt = 1 / 30, speed = stride / dt;
  for (let n = 0; n <= frames + 1; n++) {
    const travelled = Math.min(n, frames) * stride;
    const a = x + Math.sin(heading) * travelled, b = y + Math.cos(heading) * travelled;
    const ox = 1024 * Math.round(a / 1024), oy = 1024 * Math.round(b / 1024);
    if (n % 47 === 35) ground.geo.version++;
    const stopped = n > frames, blocked = stall && n % 67 >= 36 && n % 67 < 42;
    if (travel) {
      ground.update(a, b);
      if (!blocked) jobs.run(travelBudget(speed, dt));
    } else for (let j = 0; !blocked && j < budget && jobs.queue.length; j++) {
      const job = jobs.queue[0];
      if (job.generator.next().done) {
        jobs.queue.shift();
        job.resolve();
      }
    }
    u.seconds.value += dt;
    if (shifting) {
      // 第八帧开始换档。每次切档保留十帧给窗口收敛，第四次回到起始档。
      const phase = (tier + Math.floor((n+32)/40))%4;
      u.detailLevel.value = phase === 3 ? 1 : phase;
      u.sceneryLevel.value = sceneryStep(u.sceneryLevel.value,u.detailLevel.value,dt);
    }
    if (travel) roadsideScene.update(a, b, ox, oy, heading, speed);
    else for (const { patch } of layers) patch.update(a, b, ox, oy, tier, true);
    if (!n || stopped) jobs.run(1e8);
    if (stopped) {
      // 先让刚刚排空的尾批在停车位置完成首帧剔除，再前进一秒。
      cull();
      u.seconds.value += 1;
    }
    cull();
    const current = new Map();
    for (const { dense, step, patch } of layers) {
      for (const [type, mesh] of patch.root.children.entries()) {
        const m = mesh.instanceMatrix.array, { offset, reach } = mesh.material.uniforms;
        const attrs = mesh.geometry.attributes, layer = dense ? type : 2;
        for (let i = 0; i < mesh.count; i++) {
          const px = ox + offset.value.x + m[i * 16 + 12], py = oy - offset.value.y - m[i * 16 + 14];
          const col = Math.floor(px / step), row = Math.floor(py / step);
          const id = (row * 400000 + col) * 3 + layer;
          assert(!current.has(id), '同一草格被重复提交');
          // 中间可见带内的地块即使下一帧仍在有效视距内，也不应因为重新调度而整格消失。
          const shown = 1 - attrs.entering.getX(i);
          const retain = previous.get(id) || { px, py, layer };
          retain.reach = reach.value;
          retain.inner = mesh.material.uniforms.innerBand.value.y;
          retain.shown = shown;
          current.set(id, retain);
          if (!stopped && (!n || previous.has(id))) continue;
          if (stopped) {
            assert(Math.abs(shown - 1) < 1e-5, '停稳后过渡残留');
            continue;
          }
          const d = Math.hypot(px - a, py - b);
          const raw = type ? 1 - smooth(d, reach.value * .72, reach.value) : cardWeight(mesh, i, col, row, dense);
          const entry = totals[layer];
          entry.count++;
          entry.peak = Math.max(entry.peak, raw * shown);
          if (raw > .40) entry.late++;
          if (raw * shown > .40) {
            entry.pops++;
            if (entry.pops <= 3) console.log('突变', { n, tier, stride, d, reach: reach.value, raw, shown });
          }
        }
      }
    }
    for (const [id, old] of previous) {
      if (current.has(id) || old.shown <= .4) continue;
      const distance = Math.hypot(old.px - a, old.py - b);
      if (distance > old.inner && distance < .80 * old.reach) totals[old.layer].lost++;
    }
    previous = current;
  }
  scene.traverse((mesh) => {
    mesh.geometry?.dispose();
    mesh.material?.dispose();
  });
}

function coverCells(patch) {
  const cells = new Map();
  for (const mesh of patch.root.children) {
    const {cover, bed, groundLift, edgeLift, entering} = mesh.geometry.attributes;
    const matrix = mesh.instanceMatrix.array;
    for (let i=0; i<mesh.count; i++) {
      const pos = [matrix[i*16+12], matrix[i*16+14]].join(',');
      const record = [mesh.instanceMatrix, cover, bed, groundLift, edgeLift, entering].filter(Boolean)
        .map(a => a.array.slice(i*a.itemSize,(i+1)*a.itemSize));
      assert(!cells.has(pos), '转向后重复提交了同一草格');
      cells.set(pos, record);
    }
  }
  return cells;
}

// 转动视角时半透明草簇应保留相对顺序与植被属性。
function checkVisible(patch) {
  const all = coverCells(patch);
  const eye = patch.root.children[0].material.uniforms.eye.value;
  for (const sign of [1,-1]) {
    const selected = allSides.clone();
    selected.planes[0].setComponents(sign,0,0,-sign*eye.x);
    patch.cull(selected);
    const partial = coverCells(patch);
    assert.deepEqual([...partial.keys()], [...all.keys()].filter(id => partial.has(id)), '转向时半透明草簇绘制顺序改变');
    for (const [id, attrs] of all) {
      if (sign*(attrs[0][12]-eye.x)>0) assert(partial.has(id), '视锥内的草格被误删');
    }
    for (const [id, attrs] of partial) {
      assert.deepEqual(attrs, all.get(id), '草格补位后错用了别处的属性');
    }
  }
  patch.cull(allSides);
  assert.deepEqual(coverCells(patch), all, '转身后草地发生缺失');
}

// 把观察点放在草格内，正好距旧原点 2048 米。前后移动 10 厘米触发换原点，不应重新播种。
function rebase(label, x, y) {
  const px = 35*Math.round(x/35)+1, py = 35*Math.round(y/35)+1;
  const ox = Math.round(px/1024)*1024, oy = Math.round(py/1024)*1024;
  const counts = [0, 0, 0];
  let submitted = 0, capacity = 0;
  for (const tier of [0, 1, 2]) for (const dense of [false, true]) {
    const jobs = new Jobs(), u = { winter: { value: 0 }, seconds: { value: 0 } };
    const patch = coverPatch(new T.Scene(), ground, { u }, jobs, dense, { value: null });
    function snapshot(a, b) {
      patch.update(px, py, a, b, tier, true);
      jobs.run(1e8);
      patch.cull(allSides);
      return patch.root.children.map(mesh => {
        const offset = mesh.material.uniforms.offset.value;
        const matrix = Float64Array.from(mesh.instanceMatrix.array.subarray(0, 16*mesh.count));
        for (let i = 0; i < matrix.length; i += 16) {
          matrix[i+12] += a + offset.x;
          matrix[i+14] += offset.y - b;
        }
        const { cover, bed, groundLift, edgeLift, entering } = mesh.geometry.attributes;
        const fields = [cover, bed, groundLift];
        if (mesh.geometry.attributes.tuft) fields.push(edgeLift);
        const data = [...fields, entering].map(field => field.array.slice(0, field.itemSize * mesh.count));
        if (a === ox && mesh.count) for (const attr of [mesh.instanceMatrix, ...fields]) {
          assert.deepEqual(attr.updateRanges,[{start:0,count:mesh.count*attr.itemSize}]);
          submitted += mesh.count*attr.itemSize*attr.array.BYTES_PER_ELEMENT;
          capacity += attr.array.byteLength;
        }
        return { matrix, data };
      });
    }
    const old = snapshot(px+2048, py-2048);
    patch.update(px-.1, py+.1, ox, oy, tier, true);
    assert.equal(jobs.queue.length, 0, '仅换原点时不应重新生成草地');
    const fresh = snapshot(ox, oy);
    assert.deepEqual(old, fresh, '浮动原点平移后，世界坐标或草格属性有变化');
    if (!dense && !ground.geo.port) {
      // 先在视距边缘播种，驶近后应与在终点现场生成的草格一致。
      function arrive(path) {
        const grass = coverPatch(new T.Scene(), ground, { u }, jobs, false, { value:null });
        for (const x of path) {
          grass.update(x,py,ox,oy,tier,true,true);
          jobs.run(1e8);
        }
        grass.cull(allSides);
        return coverCells(grass);
      }
      const moving = arrive([px-47,px]);
      for (const [id, record] of arrive([px])) {
        assert.deepEqual(moving.get(id), record, '草根沿用了进入视距时的粗网格高程');
      }
    }
    if (tier === 2) {
      checkVisible(patch);
      // 冻结时间，让未完成的生成任务发生同地传送。
      const jump = dense ? 42 : 110;
      patch.update(px+jump,py,ox,oy,tier,true);
      jobs.run(1e8);
      patch.cull(allSides);
      patch.update(px+jump,py,ox,oy,tier,true,true);
      patch.cull(allSides);
      for (const mesh of patch.root.children) {
        assert(mesh.geometry.attributes.entering.array.subarray(0,mesh.count).every(v=>!v),
          '冻结环境时间后有草格停留在淡入过程中');
      }
    }
    fresh.forEach((row, i) => { counts[dense ? i : 2] += row.matrix.length / 16; });
  }
  console.log(label, '原点平移前后一致，近草、碎石、远草各', counts);
  assert(submitted > 0 && submitted < capacity);
  console.log('平移后实例属性更新字节数与整段容量',submitted,capacity);
  assert(counts[0] && counts[2] && (label !== 'R13' || counts[1]));
}

const limits = [[1.50, 8], [2.35, 5]];
if (process.argv.includes('--stress')) limits.push([2.35, 8], [1.50, 5], [1.50, 3]);
if (travel) {
  limits.splice(0, limits.length, [.45], [1.5], [2.78]);
  console.log('地面、岩石、路床共用的每帧预算（毫秒）', limits.map(([s]) => travelBudget(30*s, 1 / 30).toFixed(3)));
}
for (const [label, lat, lon, bearing] of sites) {
  const [x, y] = project(lat, lon);
  await focus(x, y);
  if (shifting && !travel) {
    adaptive(label,x,y);
    continue;
  }
  if (process.argv.includes('--origin')) {
    rebase(label, x, y);
    continue;
  }
  const heading = (bearing - convergence(lon)) * Math.PI / 180;
  for (const stall of [false, true]) {
    const totals = ['近草', '碎石', '远草'].map((kind) => ({ kind, count: 0, peak: 0, late: 0, pops: 0, lost: 0 }));
    // 换档模式默认从高档出发，一趟内会经过全部档位。长测轮换起始档位。
    for (const tier of shifting && !process.argv.includes('--stress') ? [2] : [2, 1, 0])
      for (const [stride, budget] of limits) drive(x, y, heading, tier, stride, budget, stall, totals);
    console.log(label, stall ? '阻塞' : '正常', totals);
    assert(totals[0].count > 100 && totals[2].count > 100 && (label !== 'R13' || totals[1].count > 100));
    if (process.argv.includes('--report')) continue;
    for (const row of totals) {
      assert.equal(row.pops, 0, label + row.kind + '整格突然出现');
      assert.equal(row.lost, 0, label + row.kind + '可见带整格消失');
    }
  }
}
