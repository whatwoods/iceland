// node tools/landmark-contact.mjs
// 按游戏的远近网格、高低两档可见地形和实际碰撞面验收。无需启动浏览器。
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { world, project } from './drive/island.mjs';
import { compose, compositions } from './postcard-views.mjs';
import patches from '../src/generated/relief.json' with { type: 'json' };
import { decodeArrays } from '../src/world/hero-codec.js';
import { rainbowPaving, pavingLayers } from '../src/world/plaza-contact.js';

const { makeSite, sites } = await import('../src/world/landmarks.js');
const { plantingHeight } = await import('../src/world/near-ground.js');
const { geo, roads, ground, focus } = await world();
function asset(id) {
  const file = new URL('../public/hero/' + id + '.js', import.meta.url);
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  const packed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  return { ...decodeArrays(packed), bake: packed.bake };
}
function drain(gen) {
  let item;
  do { item = gen.next(); } while (!item.done);
  return item.value;
}
// 遗车使用整车包，生成完应当只有一组实体网格。
const { relicModels } = await import('../src/game/discovery-models.js');
const relic = sites.find(s => s.type === 'relic');
const bytes = fs.readFileSync(new URL('../public/cars/' + relicModels.get(relic.id) + '-far.bin', import.meta.url));
const start = 4 + bytes.readUInt32LE(0);
const file = { id: relicModels.get(relic.id), ...JSON.parse(bytes.subarray(4, start)), stream: bytes.subarray(start) };
const wreck = drain(makeSite(relic, 1, geo, file)).geometry;
assert(wreck.index.count > 0 && wreck.groups.length === 1 && wreck.groups[0].count === wreck.index.count);
wreck.dispose();

const supports = {
  // 每项是需要置于地面下的下沿。楼角、台基、塔和旗杆落点都测。
  hallgrimskirkja: [[0, -18.55, 18.1, 47.98], [-5, 42, 5.06, 6.06], [0, 17.85, 9.04, 4.54]],
  akureyrarkirkja: [[0, -5, 18.06, 30.06], [-6.9, 10.2, 4.75, 5.61], [6.9, 10.2, 4.75, 5.61]],
  reykjanesviti: [],
  'solheimasandur-dc3': [],
  seydisfjardarkirkja: [],
  budakirkja: [],
  vikurkirkja: [[-15.4, 7.92, .14, .14]],
};
for (const [id, w] of [['seydisfjardarkirkja', 8.4], ['budakirkja', 5.8], ['vikurkirkja', 8.8]])
  supports[id].push([0, -w * .26, w * 1.045, w * 2.09], [0, w * .88, w * .406, w * .267], [0, w * 1.045, w * .35, w * .24]);

// 哈帕和教堂要能同时加载。用已生成的铺面作基准，交错加载、换档、卸载。
const harpa = sites.find(q => q.id === 'harpa');
await focus(harpa.x, harpa.y);
const quay = drain(makeSite(harpa, 1, geo));
const quayAt = [harpa.x - 69.5 * harpa.cs + 46 * harpa.sn, harpa.y - 69.5 * harpa.sn - 46 * harpa.cs];
function overlap(site, pos, paving) {
  const layers = pavingLayers(), bridge = quay.paving(...quayAt, -Infinity), plaza = paving(...pos, -Infinity);
  assert(Number.isFinite(bridge) && Number.isFinite(plaza));
  layers.set(harpa, quay.paving);
  layers.set(site, paving);
  assert.equal(layers.contact(...quayAt, -Infinity), bridge);
  layers.set(harpa, quay.paving);
  assert.equal(layers.contact(...pos, -Infinity), plaza);
  layers.set(harpa, null);
  assert.equal(layers.contact(...pos, -Infinity), plaza);
  assert.equal(layers.contact(...quayAt, -Infinity), -Infinity);
  layers.set(harpa, quay.paving);
  layers.set(site, null);
  assert.equal(layers.contact(...quayAt, -Infinity), bridge);
  assert.equal(layers.contact(...pos, -Infinity), -Infinity);
  layers.set(harpa, null);
  assert.equal(layers.contact, null);
}

for (const [id, feet] of Object.entries(supports)) {
  const s = sites.find(q => q.id === id), { x, y, cs, sn } = s;
  const model = asset(id), camera = compositions[id] && compose(s).camera;
  const [cx, cy] = camera ? project(camera.lat, camera.lon) : [x, y];
  if (id === 'vikurkirkja') {
    const p = patches.find(k => k.name === 'vikurfjara');
    const f = { name: 'relief-' + p.name + '.png', w: p.size, h: p.size };
    geo.relief.wanted = p;
    await geo.pixels(f, data => {
      for (const _ of geo.relief.install(p, f, null, { format: 'RGBA', data })) {}
    });
  }
  await focus(x, y);
  const at = (u, v) => [x + u * cs + v * sn, y + u * sn - v * cs];
  const floor = (u, v, detail) => {
    const [a, b] = at(u, v);
    return plantingHeight(ground, a, b, cx, cy, detail);
  };
  let prior;
  for (const detail of [1, 2]) {
    const { geometry, base, paving } = drain(makeSite(s, detail, geo, model));
    const { position: p, surface } = geometry.attributes;
    const indices = geometry.index.array;
    assert(p.array.every(Number.isFinite));
    const distinct = new Set(indices);
    const lower = (u, v) => {
      let low = Infinity;
      for (const i of distinct) if (Math.hypot(u - p.getX(i), v - p.getZ(i)) < .001)
        low = Math.min(low, p.getY(i));
      assert(Number.isFinite(low), id + ' 未找到地基');
      return base + low;
    };
    let margin = Infinity, n = 0;
    function covers(u, v, low) {
      for (const tier of [12, 32]) margin = Math.min(margin, floor(u, v, tier) - low);
      n++;
    }
    for (const [x0, z0, w, d] of feet) {
      for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
        const edge = t => [x0 + w * (axis ? sign / 2 : t - .5), z0 + d * (axis ? t - .5 : sign / 2)];
        const a = lower(...edge(0)), b = lower(...edge(1));
        const count = Math.ceil(Math.max(d, w) * 4);
        for (let i = 0; i <= count; i++) covers(...edge(i / count), a + (b - a) * i / count);
      }
    }
    if (s.type === 'lighthouse') {
      for (let i = 0; i < 24; i++) {
        const x0 = 4.8 * Math.cos(Math.PI * i / 12), z0 = 4.8 * Math.sin(Math.PI * i / 12);
        covers(x0, z0, lower(x0, z0));
      }
    }
    if (s.type === 'wreck') {
      // 残骸散件也有接地可能，所以额外要求主机身前后都有一段进入沙面。
      for (const tier of [12, 32]) {
        const touching = [];
        let deepest = -Infinity;
        for (const i of distinct) {
          const u = p.getX(i), v = p.getZ(i);
          const depth = floor(u, v, tier) - base - p.getY(i);
          if (depth >= 0) touching.push(u);
          deepest = Math.max(deepest, depth);
        }
        const span = Math.max(...touching) - Math.min(...touching);
        console.log(id, detail, tier, '入沙点', touching.length, '深度', deepest.toFixed(3), '跨度', span.toFixed(1));
        assert(deepest > .1 && deepest < .42 && span >= 7, '飞机残骸悬空或埋入过深');
      }
    } else {
      console.log(id, detail, '基座采样', n, '最小埋深', margin.toFixed(3));
      assert(n && margin >= .03, id + ' 基座悬空');
    }
    if (id === 'hallgrimskirkja') {
      overlap(s, at(-12, 37), paving);
      let distance = Infinity, clearance = Infinity, lip = -Infinity, tilt = 0, sampled = 0;
      for (const i of distinct) if (surface.getZ(i) === 53) {
        const u = p.getX(i), v = p.getZ(i);
        const near = roads.nearest(...at(u, v), 24, {});
        if (near) distance = Math.min(distance, near.d - near.s.half);
      }
      for (let j = 0; j < indices.length; j += 3) {
        const [a, b, c] = indices.subarray(j, j + 3);
        if (surface.getZ(a) !== 53) continue;
        const delta = (k, i) => p.array[i * 3 + k] - p.array[a * 3 + k];
        const dx = delta(0, b), dz = delta(2, b), dh = delta(1, b);
        const du = delta(0, c), dv = delta(2, c), dw = delta(1, c);
        tilt = Math.max(tilt, Math.hypot(dh * dv - dw * dz, dw * dx - dh * du) / Math.abs(dx * dv - du * dz));
        for (const [i, k] of [[a, b], [b, c], [c, a]]) {
          const side = surface.getX(i);
          if (!((side === 0 || side === 1) && side === surface.getX(k))
            && !((p.getZ(i) === -1 || p.getZ(i) === 58) && p.getZ(i) === p.getZ(k))) continue;
          for (let m = 0; m <= 32; m++) {
            const t = m / 32;
            const point = axis => p.array[i * 3 + axis] * (1 - t) + p.array[k * 3 + axis] * t;
            const x0 = point(0), y0 = point(2);
            const gap = base + point(1) - Math.min(floor(x0, y0, 12), floor(x0, y0, 32));
            lip = Math.max(lip, gap);
          }
        }
      }
      geo.cityPaving = paving;
      for (let v = 6; v <= 46; v += .5) for (let u = -18; u <= 8; u += .5) {
        const point = at(u, v), h = paving(...point, -Infinity);
        assert(Math.abs(h - ground.contact(...point).h) < .0001, '广场接触面与画面高度不一致');
        clearance = Math.min(clearance, h - Math.max(floor(u, v, 12), floor(u, v, 32)));
      }
      geo.cityPaving = null;
      // 在旧矩形边界内，沿巷道每半米测一次车道中央和每侧临近边线的位置。
      const streets = new Set();
      for (const t of roads.segments(x, y, 180)) for (let j = 0; j <= t.len; j += .5) for (const sign of [-1, 0, 1]) {
        const d = (t.half - .06) * sign;
        const a = t.x + (t.dx * j - t.dy * d) / t.len, b = t.y + (t.dy * j + t.dx * d) / t.len;
        const u = (a - x) * cs + (b - y) * sn, v = (a - x) * sn - (b - y) * cs;
        if (Math.abs(u) > 42 || v < -49 || v > 66 || !ground.contact(a, b).hit) continue;
        streets.add(t.edge.id);
        assert.equal(paving(a, b, -Infinity), -Infinity, '广场压住道路 ' + t.edge.id);
        sampled++;
      }
      console.log('广场', streets.size, '街段', sampled, '路面采样，车道净距', distance.toFixed(3),
        '最低净空', clearance.toFixed(3), '边缘最大高差', lip.toFixed(3), '最大坡度', tilt.toFixed(3));
      assert(distance > 1.5 && sampled > 1000 && clearance > .005 && lip < 0 && tilt < .21);
      if (detail === 2) quay.geometry.dispose();
    }
    if (id === 'seydisfjardarkirkja') {
      assert(paving, '步道高度缺失');
      for (const i of distinct) if (p.getZ(i) > 10) assert.equal(surface.getZ(i), rainbowPaving, '旧的悬空油漆仍覆盖步道');
      const bands = new Map();
      for (const i of distinct) if (surface.getZ(i) === rainbowPaving && Math.abs(p.getX(i)) <= 2.161) {
        const rgb = geometry.attributes.color.array.slice(3 * i, 3 * i + 3).join(',');
        const span = bands.get(rgb) ?? new Set();
        span.add(p.getZ(i));
        bands.set(rgb, span);
      }
      const stripes = [...bands.values()].filter(span => span.size >= 38);
      assert.equal(stripes.length, 7, '六色油漆和一条灰边都需连续');
      const probe = at(.5, 38), bare = ground.contact(...probe).h;
      geo.cityPaving = paving;
      let clearance = Infinity, slope = 0;
      const heights = [];
      for (let i = -21; i <= 21; i++) {
        const u = i / 10;
        let last;
        for (let j = 0; j <= 582; j++) {
          const v = 9 + j / 8;
          const [a, b] = at(u, v), h = paving(a, b, -Infinity);
          const contact = ground.contact(a, b);
          assert(!contact.hit && Math.abs(contact.h - h) < .0001, '步道压车道或接触面异常');
          clearance = Math.min(clearance, h - Math.max(ground.height(a, b), floor(u, v, 12), floor(u, v, 32)));
          if (last !== undefined) slope = Math.max(slope, Math.abs(h - last) * 8);
          last = h;
          heights.push(h);
        }
      }
      assert(clearance > .005 && slope < .06, '步道露地或存在断阶');
      if (prior) assert.deepEqual(heights, prior, '切换细节档位改变了接触面');
      prior = heights;
      geo.cityPaving = null;
      assert.equal(ground.contact(...probe).h, bare, '卸载后残留碰撞面');
      console.log('彩虹路', heights.length, '采样，最低净空', clearance.toFixed(3), '最大纵坡', slope.toFixed(3));
    }
    geometry.dispose();
  }
}
