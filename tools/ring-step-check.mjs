// 以真实 1 号路每 40 米一个采样回放。--ground 另走驾驶接触面和实际车道偏移，不启用 WebGL。
import assert from 'node:assert/strict';
import graph from '../src/generated/roads.js';
import { Roads, foot } from '../src/world/roads.js';
import { unproject } from '../src/world/projection.js';
import { trip } from '../src/world/navigation.js';
import { waypoint } from '../src/world/itineraries.js';
import { coursePoint } from '../src/game/course.js';
import { ringStep, points, CELL, MIN_KM, onRingRecord } from '../src/game/ring.js';
import { fresh, validate } from '../src/store.js';

const island = process.argv.includes('--ground') && await (await import('./drive/island.mjs')).world();
const roads = island ? island.roads : new Roads();
if (!island) for (const _ of roads.build(graph));
const count = roads.edges.length, start = Date.UTC(2026, 10, 21), day = 86400000;
const stops = points.map(p => waypoint(roads, [...unproject(...p), '1']));
const all = (1 << stops.length) - 1, station = i => (i + stops.length) % stops.length;
const main = { links: roads.links.map(list => list.filter(([e]) => e.attr[0] === '1')) };
const onRing = q => q.hit?.s.edge.attr[0] === '1';
assert.equal(stops.length, 13);
assert.equal(MIN_KM, 1150);
let loads = 0, bytes = 0, passes = 0;

// 各路线只采样一次。每个起点轮换同一条实测轨迹，不依赖护照导航选择方向。
async function circuit(dir, links = main) {
  const path = [], at = [], middle = [], contact = { nearest: {} };
  let meters = 0, off = 0, next = 0;
  for (let j = 0; j < stops.length; j++) {
    const i = station(j * dir), leg = trip(links, [stops[i], stops[station(i + dir)]]);
    const steps = Math.ceil(leg.length / 40), delta = leg.length / steps;
    at[i] = path.length;
    middle[i] = path.length + Math.floor(steps * .45);
    for (let k = 0; k < steps; k++) {
      const q = coursePoint(leg, k * delta), s = leg.parts[q.index].s;
      q.delta = delta;
      q.hit = foot(s, q.x, q.y);
      if (island && links === main) {
        q.x += 1.4 * q.uy;
        q.y -= 1.4 * q.ux;
        if (meters >= next) {
          await island.focus(q.x, q.y);
          next += 20000;
        }
        const z = island.ground.roadHeight(s, q.hit.t) + .6;
        const hit = island.ground.contact(q.x, q.y, z, contact).hit;
        q.hit = hit && { s: hit.s, t: hit.t };
      }
      meters += delta;
      if (!onRing(q)) off += delta;
      path.push(q);
    }
  }
  for (const offsets of [at, middle]) for (const i of stops.keys()) {
    while (!onRing(path[offsets[i]])) offsets[i]++;
  }
  console.log('方向', dir, links === main ? '1 号路' : '普通最短路', '全程和非主路公里', (meters / 1000).toFixed(2), (off / 1000).toFixed(2));
  return { dir, path, at, middle };
}

function reload(data, q) {
  data.at = [...unproject(q.x, q.y), Math.atan2(q.ux, q.uy) * 180 / Math.PI];
  const read = validate(JSON.parse(JSON.stringify(data)), count);
  assert.deepEqual(read.progress.ring, data.progress.ring);
  assert.deepEqual(read.progress.certificate, data.progress.certificate);
  const size = JSON.stringify(read.progress.ring).length;
  assert.ok(size < 4096);
  bytes = Math.max(bytes, size);
  loads++;
  return read;
}

function replay({ dir, path }, offset, legacy = false) {
  let data = fresh(count), now = start, mask = 0, days = 1, distance = 0, n = 0;
  let seed = offset + 11;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  let saveAt = 200 + random() * 33000;
  for (let i = 0; i <= path.length; i++) {
    const q = path[(offset + i) % path.length], m = i ? path[(offset + i - 1) % path.length].delta : .01;
    distance += m;
    now += m * 40;
    ringStep(data.progress, q, m / 1000, m / 25, now);
    const r = data.progress.ring;
    if (!r) break;
    if (q.hit) assert.equal(onRingRecord(r, q.hit.s, q.hit.t), onRing(q));
    assert.equal(mask & r.mask, mask);
    mask = r.mask;
    if (r.dir) assert.equal(r.dir, dir);
    if (distance >= saveAt) {
      if (legacy && n === 6) {
        delete r.road;
        delete r.verified;
      }
      data = reload(data, q);
      saveAt += 12000 + random() * 120000;
      if (++n === 3 || n === 10) { now += day; days++; }
    }
  }
  assert.equal(mask, all);
  const cert = data.progress.certificate;
  assert.ok(cert?.km > 1150, '未发证，方向 ' + dir + ' 起点 ' + offset);
  assert.equal(data.progress.ring, null);
  assert.equal(cert.days, days);
  assert.equal(cert.seconds, Math.round(cert.km * 40));
  const loaded = reload(data, path[offset]);
  ringStep(loaded.progress, path[0], .1, 4, now + day);
  assert.deepEqual(loaded.progress.certificate, cert);
  assert.equal(loaded.progress.ring, null);
  passes++;
}

function excursions({ path, at }, shortcut) {
  function ride() {
    let data = fresh(count), index = at[0], now = start;
    function feed(q) {
      now += q.delta * 40;
      ringStep(data.progress, q, q.delta / 1000, q.delta / 25, now);
    }
    function drive(to, off = false) {
      while (to !== index) {
        index += Math.sign(to - index);
        const q = path[index % path.length];
        feed(off ? { ...q, hit: null } : q);
      }
    }
    feed(path[index]);
    return { drive, feed, p: () => data.progress, save() { data = reload(data, path[index % path.length]); } };
  }
  const finish = at[0] + path.length;
  for (const back of [5, 4, 3]) {
    const t = ride();
    t.drive(at[5] + 90);
    const old = t.p().ring.mask;
    t.save();
    t.drive(at[back]);
    t.feed(path[at[10]]); // 顺序之外的远站不能撤章或加章。
    assert.equal(t.p().ring.mask, old);
    t.drive(finish);
    assert.ok(t.p().certificate);
  }
  const t = ride();
  t.drive(at[5]);
  const paused = structuredClone(t.p().ring);
  t.drive(at[7] + 10, true);
  ringStep(t.p(), path[at[7]], 0, 100, start);
  assert.deepEqual(t.p().ring, paused);
  t.drive(finish);
  assert.ok(!t.p().certificate);
  assert.notEqual(t.p().ring.mask, all);
  t.p().ring = null; // 传送清进度后的首个采样。
  t.feed(path[at[1]]);
  assert.equal(t.p().ring.mask, 1 << 1);
  assert.equal(t.p().ring.verified, CELL);
  const visited = path[at[1]].hit, missed = path[at[2]].hit;
  assert.ok(onRingRecord(t.p().ring, visited.s, visited.t));
  assert.ok(!onRingRecord(t.p().ring, missed.s, missed.t));
  assert.ok(!onRingRecord(null, visited.s, visited.t));
  assert.ok(!onRingRecord(t.p().ring, shortcut.path.find(q => !onRing(q)).hit.s, .5));
  // 已到过的站允许折返，遇见另一端相邻站时应切换方向。
  const reverse = ride();
  reverse.drive(at[1]);
  reverse.drive(at[0]);
  reverse.save();
  for (let i = path.length - 1; i >= at[12]; i--) reverse.feed(path[i]);
  assert.equal(reverse.p().ring.dir, -1);
  assert.equal(reverse.p().ring.mask, (1 << 12) | 3);
  for (let i = at[12] - 1; i >= at[0]; i--) reverse.feed(path[i]);
  assert.ok(reverse.p().certificate);
  for (const test of ['stations', 'shortcut']) {
    const u = ride();
    for (let j = 0; j < 15; j++) { u.drive(at[1]); u.drive(at[0]); }
    assert.ok(u.p().ring.km > 1400 && u.p().ring.verified < 60000);
    u.save();
    if (test === 'stations') {
      // 旧档只走了两站，历史总公里不得全部用于达标。
      const old = fresh(count);
      old.progress.ring = structuredClone(u.p().ring);
      delete old.progress.ring.road;
      delete old.progress.ring.verified;
      const { progress } = reload(old, path[at[0]]);
      assert.ok(!onRingRecord(progress.ring, visited.s, visited.t));
      ringStep(progress, path[at[0]], .01, .4, start + day);
      const { ring: r } = progress;
      for (const key of ['x', 'y', 'started', 'last', 'mask', 'dir']) assert.equal(r[key], old.progress.ring[key]);
      assert.equal(r.km, old.progress.ring.km + .01);
      assert.equal(r.seconds, old.progress.ring.seconds + .4);
      assert.ok(r.verified <= 540080);
    }
    if (test === 'stations') {
      for (const i of stops.keys()) u.feed(path[at[i]]);
      u.feed(path[at[0]]);
    } else {
      for (const q of shortcut.path) u.feed(q);
      u.feed(shortcut.path[0]);
    }
    assert.ok(!u.p().certificate);
    assert.equal(u.p().ring.mask, all);
    assert.ok(u.p().ring.verified < 1150000);
    console.log(test, '不发证，总计和去重公里', u.p().ring.km.toFixed(2), (u.p().ring.verified / 1000).toFixed(2));
  }
}

for (const dir of [1, -1]) {
  const route = await circuit(dir);
  for (const i of stops.keys()) {
    replay(route, route.at[i]);
    replay(route, route.middle[i]);
  }
  replay(route, route.middle[5], true);
  if (dir === 1) excursions(route, await circuit(dir, roads));
}
console.log('环岛完成', passes, '圈，含两个旧档，读写次数', loads, '最大环岛记录字节', bytes);
