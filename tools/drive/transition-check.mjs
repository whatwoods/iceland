// node tools/drive/transition-check.mjs [dist] [--tier=low|mid|high] [--cpu|--buffers] [--travel|--intro|--controls=pc|phone [--race]] [--baseline]
// 默认跑完整绘制。--buffers 保留 WebGL 提交前的上传与编译，--cpu 隔离场景 CPU 和下载。
// --baseline 仅供早期发行版。记录其遮罩退出而就绪信号仍为空的情况。
// --frames=1200 [--route=ring|city|race|player] [--size=1280x720] 固定驾驶时钟。player 用键盘输入跑比赛起步，其他路线用代驾。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, createReadStream } from 'node:fs';
import { resolve, sep } from 'node:path';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { withBrowser } from '../cdp.mjs';
import { allocationProbe, cpuProbe } from './transition-probe.mjs';

const { positionals, values: flags } = parseArgs({
  allowPositionals: true,
  options: {
    tier: { type: 'string', default: 'low' }, cpu: { type: 'boolean' }, buffers: { type: 'boolean' },
    controls: { type: 'string' }, race: { type: 'boolean' }, baseline: { type: 'boolean' }, travel: { type: 'boolean' }, intro: { type: 'boolean' },
    frames: { type: 'string' }, route: { type: 'string' }, size: { type: 'string' },
  },
});
const tier = flags.tier;
assert.ok(!flags.race || flags.controls, '--race 搭配 --controls=pc 或 --controls=phone');
assert.ok(['low', 'mid', 'high'].includes(tier) && positionals.length <= 1);
assert.ok(!(flags.cpu && flags.buffers || flags.intro && flags.travel));
const root = resolve(positionals[0] || 'dist');
const index = readdirSync(resolve(root, 'js')).filter(name => /^index-[\w-]+\.js$/.test(name));
assert.equal(index.length, 1, '请使用独立的 m3 构建目录');
const script = resolve(root, 'js', index[0]);
let code = readFileSync(script, 'utf8');
if (flags.frames) {
  assert.ok(!flags.controls && !flags.race && !flags.baseline && !flags.travel && !flags.intro);
  const start = /(\.driveReadyMs=performance\.now\(\)[,;])requestAnimationFrame\(([\w$]+)\)/g;
  assert.equal(code.match(start)?.length, 1, '无法定位驾驶循环');
  code = code.replace(start, '$1window.startDrive($2)');
} else assert.ok(!flags.route && !flags.size);
if (flags.cpu) {
  // 仅改测试响应中的渲染器构造，磁盘与正式发行包不变。编译器改写时明确报错。
  const renderer = /new [\w$]+\(\{context:([\w$]+),canvas:([\w$]+),antialias:!1,alpha:!1,powerPreference:[\x60"']high-performance[\x60"']\}\);(?=[\w$]+\.contextMs)/g;
  assert.equal(code.match(renderer)?.length, 1, '无法定位唯一的渲染器');
  code = code.replace(renderer, 'new window.CPUMarker({context:$1,canvas:$2});');
}
const mime = { html: 'text/html', woff2: 'font/woff2', js: 'text/javascript', css: 'text/css',
  webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', json: 'application/json' };
const requests = [];
const server = createServer((req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname;
  const path = resolve(root, '.' + name);
  if (req.method !== 'GET' || !path.startsWith(root + sep) || !statSync(path, { throwIfNoEntry: false })?.isFile()) {
    res.writeHead(404).end();
    return;
  }
  const size = path === script ? Buffer.byteLength(code) : statSync(path).size;
  requests.push({ name, size });
  res.setHeader('Content-Length', size);
  if (flags.frames) {
    // Chromium 的 WebGL 计时查询需要跨源隔离的测试页。
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  }
  res.setHeader('Content-Type', mime[name.split('.').at(-1)] || 'application/octet-stream');
  res.setHeader('Cache-Control', path.endsWith('.html') ? 'no-store' : 'public,max-age=3600,immutable');
  if (path === script) res.end(code);
  else createReadStream(path).pipe(res);
});

// 只在临时测试页将机场标为已发现，避免旧版首次自动拍摄打断切车。新档开场照常测试。
function discovered() {
  Object.defineProperty(window, '__g', {
    configurable: true,
    set(g) {
      Object.defineProperty(window, '__g', { value: g, writable: true, configurable: true });
      const list = g.game.progress.discoveries;
      if (!list.includes('keflavik-airport')) list.push('keflavik-airport');
    },
  });
}
async function observe(operation, arg) {
  const frame = () => new Promise(requestAnimationFrame);
  const start = performance.now(), tick = window.__g?.stats().frames || 0;
  if (operation === 'teleport') __g.teleport(...arg);
  if (operation === 'car') await __g.car(arg);
  if (operation === 'view') __g.view(arg);
  let s;
  while (true) {
    s = window.__g?.stats();
    const wipe = document.getElementById('wipe');
    const shown = wipe && (wipe.hidden || wipe.classList.contains('out')) && !s?.pendingTiles;
    if (operation === 'cold' && s?.timings.driveReadyMs ||
        operation === 'opening' && s?.car === 'super' && __g.film.on && s.teleportReadyMs != null ||
        operation === 'ready' && s.frames >= 8 && shown ||
        operation === 'view' && !!__g.vehicle().inside === (arg === 'cockpit') ||
        operation === 'car' && s.car === arg ||
        operation === 'teleport' && shown && s.frames > tick ||
        operation === 'gc') break;
    if (performance.now() - start > 720000) throw Error(operation + ' 超时 ' + JSON.stringify(s));
    await frame();
  }
  const elapsed = operation === 'cold' ? s.timings.driveReadyMs : performance.now() - start;
  if (!['cold', 'gc'].includes(operation)) for (let i = 0; i < 2; i++) await frame();
  return { elapsed, frames: s.frames - tick, stats: s, gl: window.readAllocation?.() };
}

const city = [64.14709325, -21.93664998, -145.07], vik = [63.41817849, -19.00408235, 156.54],
  airport = [63.99716399, -22.62475587, 17.28];
async function test({ send, evaluate }) {
  await send('Emulation.setDeviceMetricsOverride', { width: 720, height: 405, mobile: true, deviceScaleFactor: 1 });
  await send('Page.enable');
  await send('Performance.enable', { timeDomain: 'threadTicks' });
  const probe = flags.cpu ? cpuProbe : allocationProbe;
  const source = '(' + probe + ')(' + !!flags.buffers + ');' + (flags.intro ? '' : '(' + discovered + ')();');
  await send('Page.addScriptToEvaluateOnNewDocument', { source });
  const meter = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  let prev = await meter(), sampling = false;
  const rows = [], memory = [];
  const sample = async () => {
    if (sampling) return;
    sampling = true;
    try { memory.push(await send('Runtime.getHeapUsage')); } finally { sampling = false; }
  };
  const timer = setInterval(() => sample().catch(() => {}), 95);
  const mark = async (name, operation = name, arg = null) => {
    const { elapsed, frames, stats, gl } = await evaluate('(' + observe + ')(...' + JSON.stringify([operation, arg]) + ')', 850000);
    const cpu = await meter();
    const final = await send('Runtime.getHeapUsage');
    memory.push(final);
    assert.equal(stats.quality, tier);
    assert.equal(stats.failedTiles.length, 0, name);
    if (operation === 'teleport') {
      assert.ok(Math.hypot(stats.lat - arg[0], stats.lon - arg[1]) < .00025, name + ' 位置错误');
      assert.equal(stats.ui, 'drive', name);
      if (!flags.baseline) assert.ok(stats.teleportReadyMs != null, name + ' 遮罩已退但驾驶未报告就绪');
    }
    const sum = list => list.reduce((n, file) => n + file.size, 0);
    const prefix = '/cars/' + stats.car;
    const body = sum(requests.filter(f => f.name === prefix + '.bin'));
    const cabin = sum(requests.filter(f => f.name.startsWith(prefix + '-cabin.')));
    if (['cached', 'D', 'seat-D'].includes(name)) assert.equal(body + cabin, 0, name + ' 复访不应重取车辆文件');
    const row = {
      name, car: stats.car, requests: requests.length, bytes: sum(requests), body, cabin,
      elapsed: Math.round(elapsed), frames, ready: stats.teleportReadyMs == null ? null : Math.round(stats.teleportReadyMs),
      thread: Math.round((cpu.ThreadTime - prev.ThreadTime) * 1000),
      script: Math.round((cpu.ScriptDuration - prev.ScriptDuration) * 1000),
      heap: Math.max(...memory.map(r => r.usedSize)),
      heapAndBuffers: Math.max(...memory.map(r => r.usedSize + r.backingStorageSize)),
      retained: final.usedSize + final.backingStorageSize,
      gl: gl?.peak, live: gl?.live, meshes: stats.geometries, textures: stats.textures,
    };
    console.log(JSON.stringify(row));
    rows.push(row);
    requests.length = memory.length = 0;
    prev = cpu;
  };
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/index.html?quality=' + tier + (flags.intro ? '' : '&drive');
    console.log(tier, flags.cpu ? 'CPU 隔离' : flags.buffers ? 'WebGL 跳过光栅化' : '完整绘制');
    await send('Page.navigate', { url });
    await mark('cold');
    if (flags.intro) await mark('opening');
    else {
      await mark('ready');
      if (!flags.travel) {
        await mark('cabin', 'view', 'cockpit');
        await mark('back', 'view', 'chase');
        await mark('cached', 'view', 'cockpit');
        for (const id of ['super', 'D']) {
          await evaluate('__g.view("chase")');
          await mark(id, 'car', id);
          await mark('seat-' + id, 'view', 'cockpit');
        }
        await evaluate('__g.view("chase")');
      }
      await mark('city', 'teleport', city);
      await mark('coast', 'teleport', vik);
      await mark('return-city', 'teleport', city);
      await mark('airport', 'teleport', airport);
      if (flags.travel) for (const [i, dest] of [city, vik, airport].entries()) await mark('repeat-' + i, 'teleport', dest);
    }
    await send('HeapProfiler.collectGarbage');
    await mark('gc');
    console.log('观测到的 JS 堆、含外部缓冲和 GL 分配峰值（字节）',
      ...['heap', 'heapAndBuffers', 'gl'].map(k => Math.max(...rows.map(r => r[k] || 0))));
  } finally {
    clearInterval(timer);
  }
}
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  if (flags.frames) {
    const { measureFrames } = await import('./frame-check.mjs');
    await withBrowser(browser => measureFrames(browser, server.address().port, flags, discovered));
  } else if (flags.controls) {
    assert.ok(['pc', 'phone'].includes(flags.controls) && !flags.buffers && !flags.travel && !flags.intro && !flags.baseline);
    const { controlRoute } = await import('./control-route.mjs');
    const url = 'http://127.0.0.1:' + server.address().port + '/index.html?quality=' + tier + '&ui=' + flags.controls;
    await withBrowser(browser => controlRoute(browser, url, flags.controls, flags.cpu, flags.race));
  } else await withBrowser(test);
} finally {
  server.close();
}
