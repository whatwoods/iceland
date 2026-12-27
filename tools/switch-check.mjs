// 没有动画帧时，换车和切座舱仍能完成。其他任务必须留在原来的帧预算里。
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { Jobs, foreground, pumpJobs } from '../src/world/jobs.js';
import { loadCar, carGeometry } from '../src/fleet.js';
import garage from '../src/generated/garage.js';
import { setImmediate } from 'node:timers/promises';

const local = globalThis.fetch;
globalThis.fetch = async uri => new Response(await readFile(new URL('../public/' + uri, import.meta.url)));
let boot = false, jump = false;
const jobs = new Jobs(), end = pumpJobs(jobs, () => boot, () => jump);
const timer = setTimeout(() => { throw Error('没有动画帧时解码超时'); }, 240000);
const calls = [];
function* work(key) { calls.push(key); yield; return key; }
try {
  const parked = jobs.add(work('parked'), -1), pixels = jobs.add(work('pixels'), 3);
  const vehicle = jobs.add(work('vehicle'), foreground), cabin = jobs.add(work('cabin'), foreground);
  assert.deepEqual(await Promise.all([vehicle,cabin]), ['vehicle','cabin']);
  await setImmediate();
  assert.deepEqual(calls, ['vehicle','cabin']);
  assert.equal(jobs.queue.length, 2);
  jobs.run(Infinity);
  assert.deepEqual(await Promise.all([pixels, parked]), ['pixels','parked']);
  assert.deepEqual(calls, ['vehicle','cabin','pixels','parked']);
  const frameTask = jobs.add(work('do-not-drain'), 0);
  const broken = jobs.add((function* () {throw Error('坏车模');})(), foreground);
  await assert.rejects(broken, /坏车模/);
  const cases = process.argv.length>2 ? process.argv.slice(2) : Object.keys(garage);
  let steps = 0, ms = 0;
  for (const id of cases) {
    const file = await loadCar(id);
    const start = performance.now();
    const result = await jobs.add((function* () {
      for (const it=carGeometry(file);;) {
        const r = it.next();
        if (r.done) return r.value;
        steps++; yield;
      }
    })(),foreground,'car');
    ms += performance.now()-start;
    assert(result.geo.paint && result.wheels.length===4, id);
    assert.deepEqual(jobs.queue.map(t=>t.priority),[0]);
  }
  jump = true;
  jobs.wake();
  assert.equal(await frameTask,'do-not-drain');
  jump = false; boot = true;
  assert.equal(await jobs.add(work('boot'),-2),'boot');
  assert.equal(jobs.queue.length,0);
  console.log(cases.length, '台车，零动画帧完成', steps, '段解码，队列总耗时', Math.round(ms), 'ms，切换、异常、优先级、启动与传送通过');
} finally {
  clearTimeout(timer);
  end(); globalThis.fetch=local;
}
