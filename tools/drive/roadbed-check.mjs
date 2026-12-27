// 在同一份高程与道路上比较路床。可传同期旧版 src/world/ground.js，断面及过桥规则应相同。
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { world, project } from './island.mjs';
import { Jobs } from '../../src/world/jobs.js';
const { Ground } = await import('../../src/world/ground.js');

const { geo, roads, ground, focus } = await world();
const points = [
  [64.14709325, -21.93664998], [63.41817849, -19.00408235], [63.99716399, -22.62475587],
  [65.6801, -18.094], [64.1387, -21.9115], [64.1108, -21.8928], [64.1537, -21.9434], [65.709, -18.0032],
].map(p => project(...p));
for (const e of roads.edges.filter(e => e.attr[5]).slice(0, 3)) points.push([e.segs[0].x, e.segs[0].y]);
const now = process.threadCpuUsage || process.cpuUsage;
const versions = process.argv[2] ? [(await import(pathToFileURL(process.argv[2]))).Ground, Ground] : [Ground];
const tests = versions.map(Type => ({ g: new Type(geo, roads, new Jobs()), counts: 0, ms: 0 }));
for (const [i, p] of points.entries()) {
  await focus(...p);
  for (const test of i % 2 ? [...tests].reverse() : tests) {
    const { g } = test, jobs = g.jobs;
    // 先生成一小部分过期窗口，再中途传送，已发布数据在整块完成前不能被污染。
    const old = g.beds.map(b => b.data.slice());
    g.update(points[0][0] - 256, points[0][1] - 192);
    let interrupted = 0;
    for (const job of jobs.queue) {
      let n = 0;
      while (n < 12 && !job.generator.next().done) n++;
      if (n === 12) {
        interrupted++;
        assert.deepEqual(job.owner.data, old[g.beds.indexOf(job.owner)]);
      }
    }
    assert.ok(interrupted);
    g.update(...p);
    assert.equal(jobs.queue.length, 2);
    for (const job of jobs.queue) {
      const next = job.generator.next.bind(job.generator);
      job.generator.next = () => { test.counts++; return next(); };
    }
    const start = now();
    while (jobs.queue.length) jobs.run();
    const { user, system } = now(start);
    test.ms += (user + system) / 1000;
    for (const [k, bed] of g.beds.entries()) {
      const reference = ground.beds[k];
      assert.deepEqual([bed.x, bed.y], [reference.x, reference.y]);
      for (const key of ['data', 'weights', 'cover']) assert.deepEqual(bed[key], reference[key], key + ' @ ' + p);
    }
  }
}
console.log(points.length, '处双层路床和隧道相同，中途传送未发布半成品');
for (const test of tests) console.log('生成器调用', test.counts, '次，线程 CPU', Math.round(test.ms), '毫秒');
