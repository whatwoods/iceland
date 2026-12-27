// 读取正式车身包。并发加载、切车、释放、座舱淘汰与原生/分段解包，不依赖 WebGL。
// node tools/drive/fleet-check.mjs [--js]，--js 模拟不支持 deflate-raw 的 WebView。
import fs from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import assert from 'node:assert/strict';
import garage from '../../src/generated/garage.js';
import traffic from '../../src/generated/traffic.js';
const fallback = process.argv.includes('--js');
if (fallback) globalThis.DecompressionStream = undefined;
const { loadCar, carGeometry, farGeometry, inflateSteps } = await import('../../src/fleet.js');
const cars = Object.keys(garage), dots = traffic.map((c) => c.id), all = [...new Set([...cars, ...dots])];
let calls = 0;
globalThis.fetch = async (name) => {
  if (++calls === 1) return new Response(null, { status: 503 });
  return new Response(await fs.readFile(new URL('../../public/' + name, import.meta.url)));
};
function drain(iter) {
  let count = 0, step;
  do { step = iter.next(); count++; } while (!step.done);
  return { result: step.value, count };
}
const parts = m => [...Object.values(m.geo), ...Object.values(m.wheelGeo)];
const bytes = g => [g.index, ...Object.values(g.attributes)].reduce((n, v) => n + v.array.byteLength, 0);
const maxTwo = sizes => sizes.sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
const modelSizes = [], cabinSizes = [], near = [];
let cold = 0, hot = 0, far = 0, copies = 0;
const failed = loadCar(cars[0]);
assert.equal(failed, loadCar(cars[0]));
await assert.rejects(failed, /车身读取失败/);
for (const id of cars) {
  const once = loadCar(id);
  assert.equal(once, loadCar(id));
  const file = await once;
  near.push(file);
  const a = drain(carGeometry(file)), b = drain(carGeometry(file));
  cold += a.count; hot += b.count;
  assert.ok(a.count > b.count, id + ' 复用解码');
  const one = parts(a.result), two = parts(b.result);
  assert.equal(one.length, two.length);
  modelSizes.push(one.reduce((n, g) => n + bytes(g), 0));
  for (let i = 0; i < one.length; i++) {
    const g = one[i], h = two[i];
    g.setDrawRange(0, 0);
    g.dispose();
    assert.notEqual(g, h);
    assert.equal(h.drawRange.count, Infinity);
    assert.notEqual(g.attributes.position, h.attributes.position);
    assert.equal(g.attributes.position.array, h.attributes.position.array);
    assert.equal(g.index.array, h.index.array);
    h.dispose();
  }
}
assert.equal(calls, cars.length + 1);
const [first, second, third] = near;
// 中断转台任务后，驾驶调用者应能继续推进同一份解码。
const interrupted = carGeometry(first), driving = carGeometry(first);
assert.equal(interrupted.next().done, false);
driving.next();
interrupted.return();
const a = drain(driving).result, saved = parts(a)[0].index.array;
assert.equal(a.wheels.length, 4);
drain(carGeometry(second));
assert.equal(parts(drain(carGeometry(first)).result)[0].index.array, saved);
drain(carGeometry(second)); drain(carGeometry(third));
assert.notEqual(parts(drain(carGeometry(first)).result)[0].index.array, saved, '过期的近景仍被复用');

for (const [ids, kind] of [[all, '-far'], [dots, '-dot']]) {
  for (const id of ids) {
    const file = await loadCar(id, kind), one = farGeometry(file), two = farGeometry(file);
    assert.equal(one.next().done, false);
    const b = drain(two).result, c = drain(one).result;
    assert.notEqual(b.geometry, c.geometry);
    assert.notEqual(b.ends, c.ends);
    assert.equal(b.geometry.attributes.position.array, c.geometry.attributes.position.array);
    const paint = b.geometry.attributes.bodyPaint.array;
    paint.fill(2);
    assert.ok(!c.geometry.attributes.bodyPaint.array.includes(2), id + ' 刹车灯污染另一批车漆');
    assert.equal(drain(farGeometry(file)).count, 1);
    far += bytes(b.geometry);
    copies += bytes(b.geometry) - paint.byteLength;
    b.geometry.dispose(); c.geometry.dispose();
  }
}
const cabin = [];
for (const id of cars) {
  const p = loadCar(id, '-cabin');
  assert.equal(p, loadCar(id, '-cabin'));
  cabin.push(p);
  const file = await p;
  cabinSizes.push(file.stream.buffer.byteLength);
}
assert.equal(loadCar(cars.at(-1), '-cabin'), cabin.at(-1));
assert.equal(loadCar(cars.at(-2), '-cabin'), cabin.at(-2));
let preloaded = 0;
for (const p of cabin) {
  const file = await p, decoded = drain(inflateSteps(file.stream, file.size, 6144));
  if (decoded.count === 1) preloaded += decoded.result.length;
  assert.ok(inflateRawSync(file.stream).equals(decoded.result), file.id + ' 座舱数据');
}
assert.ok(preloaded <= 2 * 1024 * 1024);
if (fallback) assert.equal(preloaded, 0);
const reloaded = loadCar(cars[0], '-cabin');
assert.notEqual(reloaded, cabin[0]);
await reloaded;
console.log(cars.length, '台近景，同车型切车生成器步数', cold, '→', hot, '，最近两台只读网格至多', maxTwo(modelSizes), 'B');
console.log(all.length, '台中模、', dots.length, '台远模，解码', far, 'B，每种各复用一遍可共享', copies, 'B');
console.log('座舱压缩流总计', cabinSizes.reduce((a, b) => a + b, 0), 'B，驻留至多', maxTwo(cabinSizes), 'B，未取原生解码', preloaded, 'B');

// 遍历车库后近景网格会被淘汰，压缩流仍在。复访和并发点进同一座舱都不应重新请求资源。
let revisit = 0, cabinSteps = 0, nativeAgain = 0;
// 使最近两辆与首次完整遍历后的状态一致。下一轮从首辆开始，每次都要重建网格。
for (const file of near.slice(-2)) for (const g of parts(drain(carGeometry(file)).result)) g.dispose();
const before = calls;
for (const [i, id] of cars.entries()) {
  const pending = loadCar(id);
  assert.equal(pending, loadCar(id));
  const file = await pending;
  assert.equal(file, near[i]);
  const m = drain(carGeometry(file));
  assert.equal(m.result.wheels.length, 4);
  revisit += m.count;
  for (const g of parts(m.result)) g.dispose();
}
assert.equal(calls, before);
assert.equal(revisit, cold, '复访整组近模应和首次装配使用同样的解压路径');
for (const id of cars) {
  const file = await loadCar(id, '-cabin');
  const first = drain(inflateSteps(file.stream, file.size, 6144));
  const hits = calls, pending = loadCar(id, '-cabin');
  assert.equal(pending, loadCar(id, '-cabin'));
  assert.equal(await pending, file);
  assert.equal(calls, hits);
  const repeat = drain(inflateSteps(file.stream, file.size, 6144));
  assert.deepEqual(repeat.result, first.result);
  assert.equal(repeat.count, first.count, id + ' 复访座舱解压步数');
  nativeAgain += +(repeat.count === 1);
  cabinSteps += repeat.count;
}
if (fallback) assert.equal(nativeAgain, 0);
console.log('复访近模', revisit, '步，座舱解压', cabinSteps, '步，其中原生解压', nativeAgain, '台');
