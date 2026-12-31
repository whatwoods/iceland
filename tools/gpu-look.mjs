// 本机真 GPU 拍图和量帧时，全机一把锁，多份同时跑会排队。
//   node tools/gpu-look.mjs <构建目录> <输出目录> [机位名,机位名|all] [quality=high] [bench=秒] [size=1470x956] [dpr=2] [query=...] [hud=1]
//   机位在 tools/gpu-views.json：[纬度,经度,朝向,时刻,天气,季节,机位参数,车]。临时机位用 at='名|纬度,经度,朝向|时刻|天气|季节|机位参数|车'。
//   eval=脚本.js 在每个机位拍完后于页面内执行，返回值记进 rows.json。
//   bench=3 时每个机位解除限帧沿路自动行驶 3 秒，报不限帧的帧间隔（主线程与显卡取慢者）。按游戏每帧开始的时刻算，旧构建没有 traceFrame 时退回回调计数。
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
const [root, out, ...more] = process.argv.slice(2);
const names = more[0] && !more[0].includes('=') ? more.shift() : 'all', rest = more;
const opt = Object.fromEntries(rest.map((s) => [s.slice(0, s.indexOf('=')), s.slice(s.indexOf('=') + 1)]));
const base = path.join(os.homedir(), '.cache/puppeteer/chrome-headless-shell');
process.env.CHROME_BIN ||= fs.readdirSync(base).sort().reverse().map((v) => path.join(base, v, 'chrome-headless-shell-mac-arm64/chrome-headless-shell')).find((f) => fs.existsSync(f));
process.env.DESKTOP = '1'; process.env.SIZE = opt.size || '1470x956'; process.env.DPR = opt.dpr || '2';
process.env.CHROME_ARGS = '--disable-frame-rate-limit --disable-gpu-vsync';
const { withBrowser } = await import('./cdp.mjs');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lock = path.join(os.tmpdir(), 'iceland-gpu-lock');
for (let held = false; !held;) {
  try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); held = true; } catch {
    try { process.kill(+fs.readFileSync(lock, 'utf8'), 0); await wait(500); } catch (e) { if (e.code === 'ESRCH' ) fs.rmSync(lock, { force: true }); else await wait(500); }
  }
}
process.on('exit', () => fs.rmSync(lock, { force: true }));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
const all = JSON.parse(fs.readFileSync(new URL('./gpu-views.json', import.meta.url)));
const views = opt.at ? opt.at.split(';').map((s) => { const [n, at, ...o] = s.split('|'); return [n, [...at.split(',').map(Number), ...o]]; })
  : Object.entries(all).filter(([n]) => names === 'all' || names.split(',').includes(n));
if (!views.length) { console.error('没有这个机位：' + names); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json' };
const server = http.createServer((q, r) => fs.readFile(path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')), (e, b) => {
  r.writeHead(e ? 404 : 200, { 'content-type': mime[path.extname(q.url.split('?')[0])] || (q.url.startsWith('/?') ? 'text/html' : 'application/octet-stream') }); r.end(b);
}));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const rows = [];
try {
  await withBrowser(async ({ send, evaluate }) => {
    const first = views[0][1];
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?at=${first.slice(0, 3)}&quality=${opt.quality || 'high'}&${opt.query || ''}` });
    await evaluate(`(async()=>{while(!window.__g||!__g.stats().texturesReady||__g.stats().teleportReadyMs===null)await new Promise(r=>setTimeout(r,50));
      ${opt.hud === '1' ? '' : "const s=document.createElement('style');s.textContent='#hud,.icon-btn{display:none!important}';document.head.append(s);"}
      __g.settings&&(__g.settings.frameCap='max');})()`, 180000);
    for (const [name, [lat, lon, heading, hour, weather, season, cam, car]] of views) {
      await evaluate(`(async()=>{const g=__g;g.auto(false);${car ? `await g.car(${JSON.stringify(car)});` : ''}g.view('chase');
        g.setSeason(${JSON.stringify(season || 'summer')});g.setWeather(${JSON.stringify(weather || 'clear')});g.setTime(${+hour || 15});
        g.teleport(${lat},${lon},${heading});${cam && cam !== 'chase' ? `g.view(${JSON.stringify(cam.split(',').map((v, i) => i ? +v : v)).slice(1, -1)});` : ''}
        while(__g.stats().teleportReadyMs===null||!__g.stats().texturesReady||!document.querySelector('#wipe').hidden)await new Promise(r=>setTimeout(r,50));
        const t=performance.now(),n=g.stats().frames;while(performance.now()-t<800||g.stats().frames-n<30)await new Promise(requestAnimationFrame);})()`, 120000);
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
      fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from(data, 'base64'));
      const row = await evaluate(`(async()=>{const g=__g,ms=${(+opt.bench || 0) * 1000};if(!ms){const s=g.stats();return{calls:s.drawCalls,triangles:s.triangles};}
        g.auto(true);await new Promise(r=>setTimeout(r,500));const a=g.stats(),marks=[];let t=[];g.traceFrame?.((k,v)=>{if(k==='start')marks.push(v);});let last=performance.now(),n=a.frames,start=last;
        while(last-start<ms){await new Promise(requestAnimationFrame);const f=g.stats().frames,now=performance.now();if(f===n)continue;for(let k=n;k<f;k++)t.push((now-last)/(f-n));n=f;last=now;}
        g.traceFrame?.(null);if(marks.length>2)t=marks.slice(1).map((v,i)=>v-marks[i]);const mean=t.reduce((x,y)=>x+y,0)/t.length;t.sort((x,y)=>x-y);const q=p=>+t[Math.min(t.length-1,Math.floor(p*t.length))].toFixed(1),s=g.stats();g.auto(false);
        const c=g.renderer.domElement;return{mean:+mean.toFixed(2),p50:q(.5),p95:q(.95),p99:q(.99),max:q(1),frames:t.length,canvas:c.width+'x'+c.height,calls:s.drawCalls,triangles:s.triangles,km:+(s.km-a.km).toFixed(2)};})()`, 120000);
      if (opt.eval) Object.assign(row, { eval: await evaluate(fs.readFileSync(opt.eval, 'utf8'), 90000) });
      rows.push({ name, ...row });
      console.log(name, JSON.stringify(row));
    }
  });
} finally { server.close(); }
fs.writeFileSync(path.join(out, 'rows.json'), JSON.stringify(rows, null, 1));
process.exit(0);
