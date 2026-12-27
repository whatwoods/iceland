// 新档判定、首段坐标、加载中跳过。用真实路网，平台存储和镜头由台架模拟。
import assert from 'node:assert/strict';
import { firstOpening, opening } from '../../src/game/opening.js';
import { Roads } from '../../src/world/roads.js';
import graph from '../../src/generated/roads.js';
import events from '../../src/generated/events.js';
import { fresh } from '../../src/store.js';

const count = graph.edges.length;
const empty = fresh(count), existing = fresh(count);
existing.progress.intro = 5;
existing.at = [64, -22, 95];
const backup = JSON.stringify(existing);
const legacy = JSON.stringify({ version: 1, car: 'C', visited: existing.visited, at: null });
let serial = 0;
const silent = () => {};
globalThis.window = new EventTarget();
globalThis.fetch = async () => { throw Error('下一辆车预取失败'); };
async function read({ local = null, remote, platform = false, broken } = {}) {
  const warnings = [], writes = [];
  let cloudWrites = 0;
  globalThis.localStorage = {
    getItem: k => {
      if (broken === 'local') throw Error('存储不可用');
      return k.endsWith('.at') ? '2' : local;
    },
    setItem: (k, v) => writes.push([k, v]),
  };
  window.toy = remote !== undefined || broken === 'remote' ? {
    isSupport: async () => true,
    getCloudStorage: async () => {
      if (broken === 'remote') throw Error('云端不可用');
      if (remote === null) return {};
      // 模拟旧版 B 站云档。每块上限一千字节，超过一块的存档不能整个塞进第零块。
      const raw = remote.replace(/[\u0080-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
      const parts = { 'ring-m': Math.ceil(raw.length / 1000) + ':3' };
      for (let i = 0; i < raw.length; i += 1000) parts['ring-' + i / 1000] = raw.slice(i, i + 1000);
      return parts;
    },
    setCloudStorage: async () => { cloudWrites++; throw Error('不应写入云存档'); },
  } : null;
  window.xhs = platform ? { launchOptions: { miniToolEnv: { buildVersion: 10000000 } }, miniTool: {
    getStorageInfo: async () => ({ keys: local === null ? [] : ['iceland.ring.m1'] }),
    getStorage: async () => ({ data: local }),
    setStorage: async value => writes.push(value),
  } } : null;
  const store = await import('../../src/store.js?case=' + serial++);
  const log = console.warn;
  console.warn = msg => warnings.push(msg);
  try {
    const result = await store.initStore(count);
    if (remote === backup) {
      assert.deepEqual(writes.map(([key]) => key), ['iceland.ring.m1', 'iceland.ring.m1.at']);
      assert.deepEqual(JSON.parse(writes[0][1]), JSON.parse(JSON.stringify(result)));
      assert.equal(writes[1][1], '3');
    } else assert.equal(writes.length, 0);
    if (warnings.length) {
      await store.writeSave(empty);
      assert.equal(writes.length, 0, '存档损坏时不可覆盖');
    }
    assert.equal(cloudWrites, 0, '读取开场状态不可写入云端');
    return result;
  } finally {
    console.warn = log;
  }
}
const freshVisit = await read();
for (const visit of [freshVisit, await read({ remote: null }), await read({ platform: true })]) {
  const plan = firstOpening(visit, new URLSearchParams('quality=low'));
  assert.equal(plan?.car, 'super');
  assert.deepEqual(visit.progress.owned, ['D']);
}
for (const opts of [
  { local: backup }, { local: backup, platform: true }, { remote: backup },
  { local: JSON.stringify(empty), remote: backup }, { local: backup, broken: 'remote' },
]) {
  const visit = await read(opts);
  assert.equal(firstOpening(visit, new URLSearchParams()), null);
  assert.deepEqual(visit.at, existing.at);
  assert.equal(visit.progress.intro, 5);
}
for (const opts of [
  { local: JSON.stringify(empty) }, { local: 'bad' }, { local: '' }, { remote: 'bad' },
  { broken: 'local' }, { broken: 'remote' },
]) assert.equal(firstOpening(await read(opts), new URLSearchParams()), null);
const migrated = await read({ local: legacy });
assert.equal(firstOpening(migrated, new URLSearchParams()), null);
assert.equal(migrated.car, 'C');
assert.ok(migrated.progress.owned.includes('C'));
const keys = ['home', 'opening', 'car=D', 'auto', 'event=road-01', 'at=64,-22,45', 'drive', 'debug'];
for (const param of keys) assert.equal(firstOpening(freshVisit, new URLSearchParams(param)), null);
console.log(serial, '组本机、云端和平台存档，', keys.length, '种指定入口通过');

const roads = new Roads();
for (const _ of roads.build(graph)) { /* 跑完生成器 */ }
const plan = firstOpening(freshVisit, new URLSearchParams()), start = plan.point(roads);
assert.ok(Math.hypot(start[0] - plan.focus[0], start[1] - plan.focus[1]) < 60);
const event = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
};
for (const when of ['loaded', 'pending', 'immediate']) {
  const switched = [], sequence = [], tips = [];
  let method = 'key', steering = false;
  const car = { hit: null, settle(x, y, yaw, speed) { assert.equal(speed, 27); } };
  const requested = event(), loading = event(), ready = event(), done = event();
  const intro = opening({
    roads, events: events.events,
    car: () => car,
    async switchCar(id) {
      switched.push(id);
      if (id === 'super') { requested.resolve(); await loading.promise; }
    },
    put(...args) { assert.deepEqual(args, start); },
    setNav(nav) { assert.equal(nav.progress, 40); },
    auto: silent, title: silent, release: silent, curtain: silent, climate: silent,
    words(t) { assert.ok(t[method]); return t.key.includes('{rewind}') ? 'rewind' : method; }, touched: () => steering,
    caption: text => tips.push(text), ready: async () => {}, uncover: ready.resolve,
    film: { play: silent, stop: silent }, finish() { sequence.push('finish'); },
    done() { sequence.push('done'); done.resolve(); },
  });
  intro.start();
  if (when !== 'immediate') await requested.promise;
  if (when === 'loaded') {
    loading.resolve();
    await ready.promise;
    assert.ok(intro.lesson?.segments.size, '开场练习路段缺失');
    // 一条提示仍在屏幕上时换设备，更新一次；同一个设备不反复提交文字。
    const advance = n => { while (n--) intro.step(1 / 60, {}); };
    advance(240);
    method = 'pad'; advance(30);
    method = 'touch'; advance(30);
    advance(450);
    assert.deepEqual(tips, ['key', 'pad', 'touch', '']);
    // 接管后离开路面 1 秒又回来不打断。持续离开才提前讲倒带，只讲一次。
    steering = true; advance(60);
    car.hit = {}; advance(20);
    assert.equal(tips.length, 4);
    car.hit = null; advance(110);
    assert.equal(tips.at(-1), 'rewind');
    car.hit = {}; advance(40);
    car.hit = null; advance(120);
    assert.deepEqual(tips.slice(4), ['rewind', '']);
  }
  intro.skip();
  assert.ok(!intro.lesson, '跳过后不能继续限制普通道路的车流');
  if (when === 'pending') {
    await new Promise(r => setTimeout(r, 400));
    assert.deepEqual(switched, ['super']);
    loading.resolve();
  }
  await done.promise;
  assert.deepEqual(switched, when === 'immediate' ? ['D'] : ['super', 'D']);
  assert.deepEqual(sequence, ['finish', 'done']);
}
console.log('首段借车、切换提示、预取失败、三种跳过时机和机场归还通过');
