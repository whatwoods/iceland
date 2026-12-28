// 比较同步与开场分批生成的树冠、树皮、冬季贴图。使用真 Canvas 2D，不要求 WebGL。
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { withBrowser } from '../cdp.mjs';

async function check() {
  const { treeModels } = await import('/src/world/birch.js');
  const { Jobs, pumpJobs } = await import('/src/world/jobs.js');
  const jobs = new Jobs(), stop = pumpJobs(jobs, () => true, () => false);
  let count = 0;
  try {
    const deferred = treeModels({ u: {} }, jobs), map = deferred.leaves.map;
    if (map.image || jobs.queue[0]?.label !== 'treeAtlas') throw Error('未延迟生成');
    const painting = jobs.queue[0].generator, next = painting.next.bind(painting);
    painting.next = () => {
      count++;
      return next();
    };
    // 生成任务按用时轮转，空任务可能先完成。与交车一样等开场队列清空。
    while (jobs.queue.length) await new Promise(requestAnimationFrame);
    if (jobs.queue.length || !(map.image instanceof ImageData) || !map.version || map.userData.canvas)
      throw Error('开场纹理未就绪或仍保留画布');
    if (map !== deferred.depth.map || map !== deferred.leaves.map) throw Error('叶片与阴影没有共享纹理');
    const { width, height, data } = map.image;
    const sync = treeModels({ u: {} }).leaves.map.image;
    if (data.length !== sync.data.length) throw Error('纹理尺寸不同');
    const coverage = new Uint32Array(24);
    for (let i = 0; i < data.length; i++) {
      if (sync.data[i] !== data[i]) throw Error('分批生成改变了字节 ' + i);
      if (i % 4 !== 3 || !data[i]) continue;
      const p = i >>> 2;
      coverage[Math.floor(p / width / 256) * 4 + Math.floor((p % width) / 256)]++;
    }
    return { width, height, bytes: data.length, tiles: coverage.filter(Boolean).length, count };
  } finally {
    stop();
  }
}
const server = await createServer({
  configFile: false, appType: 'custom', logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
});
server.middlewares.use('/tree-test.html', (req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.end('<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">');
});
try {
  await server.listen();
  await withBrowser(async ({ send, evaluate }) => {
    await send('Page.navigate', { url: 'http://127.0.0.1:' + server.httpServer.address().port + '/tree-test.html' });
    const { width, height, bytes, count, tiles } = await evaluate('(' + check + ')()', 180000);
    assert.deepEqual([width, height, bytes, tiles], [1024, 1536, 6291456, 24]);
    assert.ok(count > tiles);
    console.log('树木图集分', count, '步完成，', tiles, '格叶片与阴影共享，', bytes, '字节逐个一致');
  });
} finally {
  await server.close();
}
