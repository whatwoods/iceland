// 先构建 m3，在 Chromium 核对正式图集。可用 GEO_DATA 指向另一份 m3 的 data 目录。
// 独立加载地形读写模块，无 WebGL。保留正式 Jobs 的队列和 4 ms 开局预算。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { build } from 'vite';
import { withBrowser } from '../cdp.mjs';

const data = process.env.GEO_DATA || 'dist/data', entry = resolve('geo-test.js');
const bundle = await build({
  configFile: false, mode: 'm3', publicDir: false, logLevel: 'silent',
  plugins: [{
    name: 'geo-test',
    resolveId(id) { if (id === entry) return entry; },
    load(id) {
      if (id !== entry) return;
      return `
        import { Geography, packed } from './src/world/data.js';
        import { Jobs } from './src/world/jobs.js';
        import { project } from './src/world/projection.js';
        import { airport } from './src/world/itineraries.js';
        import manifest from './src/generated/manifest.js';
        window.coreTest = { Geography, packed, Jobs, manifest, start: project(...airport) };
      `;
    },
  }],
  build: { write: false, lib: { entry, name: 'geoTest', formats: ['iife'] } },
});
const source = (Array.isArray(bundle) ? bundle[0] : bundle).output.find(o => o.type === 'chunk').code;
const server = createServer(async (req, res) => {
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html');
    return res.end('<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><script src="/geo.js"></script>');
  }
  if (req.url === '/geo.js') {
    res.setHeader('Content-Type', 'text/javascript');
    return res.end(source);
  }
  if (/^\/data\/(base|height|surface)-\d+\.webp$/.test(req.url)) {
    try {
      const bytes = await readFile(resolve(data, req.url.slice(6)));
      res.setHeader('Content-Type', 'image/webp');
      return res.end(bytes);
    } catch { /* 由地形读取器报告缺图。 */ }
  }
  res.writeHead(404).end();
});

async function scenario(nearby) {
  const { Geography, packed, Jobs, manifest, start } = coreTest;
  if (!packed) throw Error('未启用 m3 图集');
  if (!nearby) window.VideoFrame = undefined;
  const jobs = new Jobs(), channel = new MessageChannel(), geo = new Geography(manifest, jobs);
  let scheduled = false;
  jobs.wake = () => {
    if (!scheduled) {
      scheduled = true;
      channel.port2.postMessage(0);
    }
  };
  channel.port1.onmessage = () => {
    scheduled = false;
    jobs.run(4);
    if (jobs.queue.length) jobs.wake();
  };
  const sheets = new Set(), slots = new Set();
  let active = 0, lanes = 0, peak = 0, maxSheets = 0, last = 0, reads = 0;
  const image = geo.image.bind(geo), load = geo.loadCore.bind(geo);
  geo.image = async f => {
    const sheet = await image(f);
    if (f.name.startsWith('height-')) {
      if (!sheets.has(sheet)) reads++;
      sheets.add(sheet);
      let bytes = 0, count = 0;
      for (const item of sheets) if (item.width) {
        count++;
        bytes += item.width * item.height * 4;
      }
      peak = Math.max(peak, bytes);
      maxSheets = Math.max(maxSheets, count);
    }
    return sheet;
  };
  geo.loadCore = async (file, scratch) => {
    if (scratch && !Array.from(slots).some(ref => ref.deref() === scratch)) slots.add(new WeakRef(scratch));
    lanes = Math.max(lanes, ++active);
    await load(file, scratch);
    active--;
  };
  const hash = async array => {
    const bytes = await crypto.subtle.digest('SHA-256', array);
    return Array.from(new Uint8Array(bytes)).map(c => c.toString(16).padStart(2, '0')).join('');
  };
  const snapshot = async () => ({
    height: await hash(geo.coarse), layers: await hash(geo.mapLayers),
    files: manifest.core.length, pairs: manifest.core.filter(f => f[0] === 'height').length,
    verified: geo.verified, fallback: geo.fallback, failed: geo.failed.size, pending: geo.pending.size,
    live: Array.from(sheets).filter(s => s.width).length, shared: geo.shared.size, allocated: slots.size,
    lanes, peak, maxSheets, reads, progress: last,
  });
  // 只有完整加载后会通知材质下次上传整张图集。
  geo.mapTexture = { clearLayerUpdates() {} };
  await geo.start(p => {
    if (p <= last || p > 1) throw Error('地形进度不连续');
    last = p;
  }, nearby ? start : null);
  window.slotsAlive = () => Array.from(slots).filter(s => s.deref()).length;
  window.finish = async () => {
    if (nearby) {
      peak = maxSheets = 0;
      const load = geo.complete();
      if (load !== geo.complete()) throw Error('重复加载全岛');
      await load;
    }
    channel.port1.close();
    channel.port2.close();
    return snapshot();
  };
  return snapshot();
}

try {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  await withBrowser(async ({ send, evaluate }) => {
    await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' });
    await evaluate(`(async () => {
      const t = Date.now();
      while (!window.coreTest) {
        if (Date.now() - t > 60000) throw Error('地形台架未就绪');
        await new Promise(r => setTimeout(r, 20));
      }
    })()`);
    const run = nearby => evaluate('(' + scenario + ')(' + nearby + ')');
    const near = await run(true);
    const check = r => {
      assert.equal(r.fallback + r.failed + r.live + r.pending, 0);
      assert.equal(r.progress, 1);
      assert.equal(r.lanes, 6);
      assert.ok(r.maxSheets > 0 && r.maxSheets <= r.lanes);
    };
    check(near);
    assert.ok(near.verified < near.files && near.allocated === near.lanes);
    await send('HeapProfiler.collectGarbage');
    assert.equal(await evaluate('slotsAlive()'), 0, '近区读取完成后还持有 RGBA 工作区');
    const far = await evaluate('finish()');
    await run(false);
    const all = await evaluate('finish()');
    for (const r of [far, all]) {
      check(r);
      assert.equal(r.verified, r.files);
      assert.equal(r.reads, r.pairs);
      assert.equal(r.shared, 0);
    }
    assert.equal(all.allocated, 0);
    assert.equal(far.height, all.height);
    assert.equal(far.layers, all.layers);
    console.log('机场', near.verified, '项校验，6 份临时缓冲均已释放');
    console.log('补齐全岛与直接加载的', far.files, '项校验、地类和高程一致，分别只解码', far.reads, '张海岸高程图集');
    for (const [label, r] of [['近区', near], ['远区', far], ['全图画布回退', all]])
      console.log(label, '最多同时打开', r.maxSheets, '张图集，按 RGBA 计', r.peak, 'B');
  });
} finally {
  server.close();
}
