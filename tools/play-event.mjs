// 试玩：浏览器里跑一场，车用真物理。node tools/play-event.mjs <phone|pc> <输出目录> <赛事:车[:水平[:选项json]]>…
// 选项：lane 躲熔岩时偏右几米，rate 倍速，snaps 在这些里程截图，again 再来几次。
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { install } from './play-pilot.mjs';
const { chromium } = createRequire('/opt/')('playwright');
const [ui, out, ...jobs] = process.argv.slice(2), root = process.env.DIST || fileURLToPath(new URL('../dist', import.meta.url));
fs.mkdirSync(out, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'); fs.readFile(path.join(root, u), (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': mime[path.extname(u)] || 'application/octet-stream' }); r.end(b); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext(ui === 'pc' ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })).newPage();
page.on('pageerror', (e) => console.log('抛错', e.stack.slice(0, 300)));
await page.route('**/toy-sdk.js', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
await page.goto('http://127.0.0.1:' + server.address().port + '/?home&quality=' + (process.env.Q || 'low') + '&ui=' + ui);
await page.waitForFunction(() => window.__g && __g.stats().teleportReadyMs !== null, null, { timeout: 120000, polling: 300 });
await page.evaluate(install, { skill: .8, t: 0 });
const ev = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms);
await ev(() => { const p = __g.game.progress; p.intro = 5; p.camps = __g.game.content.camps.map((c) => c.id); __g.ui('drive'); });
for (const job of jobs) {
  const [id, car, skill = '.8', ...rest] = job.split(':'), o = rest.length ? JSON.parse(rest.join(':')) : {}, snaps = [...(o.snaps || [])], tag = `${ui}-${id}-${car}`;
  const shot = (n) => page.screenshot({ path: path.join(out, `${tag}-${n}.png`), timeout: 40000 }).catch(() => {});
  await ev(async ([car, skill, lane]) => { __play.skill = skill; __play.lane = lane; if (__g.vehicle().id !== car) await __g.car(car); }, [car, +skill, o.lane]);
  await ev((id) => { __play.put = 0; __play.out = []; __g.game.start(id, true, false, true); }, id);
  await page.waitForFunction(() => __g.stats().teleportReadyMs !== null && !document.querySelector('#grid').hidden, null, { timeout: 60000, polling: 300 }).catch(() => {});
  if (o.grid) { await wait(5000); await shot('赛前'); }
  await ev((r) => { __g.auto(false); __g.game.go(); __g.measureRate(r); }, o.rate || 12);
  const t0 = Date.now(); let r;
  while (Date.now() - t0 < (o.wall || 60) * 1000) {
    await wait(150);
    r = await ev(() => { const r = __g.game.race; return r && { phase: r.phase, t: r.elapsed, at: r.course.progress, len: r.course.length, rank: r.rank, of: r.fieldSize, ok: r.success, medal: r.medal, put: __play.put, bright: r.score / r.course.length }; });
    if (snaps.length && r.at >= snaps[0]) { await ev(() => __g.measureRate(1)); await wait(400); await shot(snaps.shift()); await ev((r) => __g.measureRate(r), o.rate || 12); }
    if (r.phase === 'result') break;
  }
  await wait(900); await shot('结束');
  const log = await ev(() => __play.out.splice(0).map((v) => (Array.isArray(v) ? v[0].toFixed(0) + 's ' + v[1] : v)));
  console.log(tag, '水平' + skill, r.phase === 'result' ? (r.ok ? '完赛' : '没过') : '没跑完就停表', '第' + r.rank + '/' + r.of, r.t.toFixed(1) + '秒', Math.round(r.at) + '/' + Math.round(r.len), '牌' + r.medal, '放回' + r.put, r.bright ? '亮度' + r.bright.toFixed(2) : '', '页上写「' + await ev(() => { const b = document.querySelector('#race-result'); return b.hidden ? '' : b.innerText.replace(/\s+/g, ' '); }) + '」');
  console.log('  ' + log.slice(-14).join('\n  '));
  await ev(() => { __g.measureRate(1); __g.game.actions.leave(); }); await wait(300);
}
await browser.close(); server.close(); process.exit(0);
