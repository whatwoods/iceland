// 一次启动连拍多个机位。用法：
//   node tools/look.mjs <静态目录> <输出目录> '<机位>;<机位>' [quality=high] [size=1280x592] [query=...] [hud=1] [hd=1] [timeout=480000]
// 机位：名字|纬度,经度,朝向|时刻|天气|季节|机位参数|车。后五项可空；机位参数是 __g.view 的参数，
//   空 = 追车；photo,1.6,朝向,0,俯仰 = 人眼（不带车）；photo,40,朝向,0,-12 = 航拍。
// 天气名见 climate.js 的 weather：clear cloudy rain fog wind sandstorm snow；季节 summer autumn winter。
// 同一台机器最多两份同时跑，多的排队；环境变量 LOOK_SLOTS 改份数。
// terrain=1 逐帧核对倒影与主视角的地形裁面，建议用港口 65.680080,-18.087323,2.370434。
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [root, out, list, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.map((s) => [s.slice(0, s.indexOf('=')), s.slice(s.indexOf('=') + 1)]));
const timeout = +opt.timeout || 480000;
const [width, height] = (opt.size || '1280x592').split('x').map(Number);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let slot;
for (const t0 = Date.now(); !slot; await wait(1000)) {
  for (let i = 0; i < (+process.env.LOOK_SLOTS || 2) && !slot; i++) {
    const f = path.join(os.tmpdir(), 'iceland-look-' + i);
    try { process.kill(+fs.readFileSync(f, 'utf8'), 0); } catch (e) { if (e.code !== 'EPERM') fs.rmSync(f, { force: true }); }
    try { fs.writeFileSync(f, String(process.pid), { flag: 'wx' }); slot = f; } catch { /* 有人在用 */ }
  }
  if (!slot && Date.now() - t0 > 540000) throw Error('等不到截图位');
}
process.on('exit', () => fs.rmSync(slot, { force: true }));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
fs.mkdirSync(out, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json' };
const server = http.createServer((q, r) => fs.readFile(path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')), (e, b) => {
  if (e) console.log('文件未找到', q.url, e.code);
  r.writeHead(e ? 404 : 200, { 'content-type': mime[path.extname(q.url.split('?')[0])] || (q.url.startsWith('/?') ? 'text/html' : 'application/octet-stream') });
  r.end(b);
}));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') { failed = true; console.log('控制台', m.text().slice(0, 900)); } });
  page.on('pageerror', (e) => { failed = true; console.log('报错', e.message); });
  const scenes = list.split(';').filter(Boolean).map((s) => s.split('|'));
  const t0 = Date.now();
  page.setDefaultTimeout(timeout);
  await page.goto(`http://127.0.0.1:${server.address().port}/?at=${scenes[0][1]}&${opt.motion === '1' ? '' : 'still&'}quality=${opt.quality || 'high'}&${opt.query || ''}`);
  await page.waitForFunction(() => window.__g, null, { timeout, polling: 200 });
  if (opt.hud !== '1') await page.addStyleTag({ content: '#hud,.icon-btn{display:none!important}' });
  if (opt.hd === '1') await page.waitForFunction(() => __g.stats().texturesReady, null, {timeout,polling:200});
  if (opt.terrain === '1') await page.evaluate(() => {
    const r = __g.renderer, render = r.renderBufferDirect, gl = r.getContext();
    const check = window.terrainCheck = { draws: 0, mismatches: 0 };
    r.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      const result = render.apply(this, arguments);
      if (geometry.userData.sectors) {
        const program = gl.getParameter(gl.CURRENT_PROGRAM);
        const value = gl.getUniform(program, gl.getUniformLocation(program, 'groundCone'));
        const expected = material.uniforms.groundCone.value;
        if (!value.every((n, i) => Math.abs(n - expected.getComponent(i)) < 1e-5)) check.mismatches++;
        check.draws++;
      }
      return result;
    };
  });
  console.log('启动', Date.now() - t0, 'ms');
  for (const [name, at, t, weather, season, cam, car] of scenes) {
    const from = Date.now();
    await page.evaluate(async ([at, t, weather, season, cam, car]) => {
      const g = window.__g;
      if (car) await g.car(car);
      g.view('chase');
      if (season) g.setSeason(season);
      if (weather) g.setWeather(weather);
      if (t) g.setTime(+t);
      g.teleport(...at.split(',').map(Number));
      if (cam) g.view(...cam.split(',').map((v, i) => i ? +v : v));
    }, [at, t, weather, season, cam, car]);
    if (cam === 'cockpit') await page.waitForFunction(() => window.__g.vehicle().inside, null, { timeout, polling: 100 });
    await page.waitForFunction(() => window.__g.stats().teleportReadyMs !== null && document.querySelector('#wipe').hidden, null, { timeout, polling: 200 });
    // 曝光和时间抗锯齿跟上要几帧。
    const n = await page.evaluate(() => window.__g.stats().frames);
    const testTerrain = opt.terrain === '1';
    await page.waitForFunction((n) => window.__g.stats().frames >= n, n + (+opt.frames || (testTerrain ? 24 : 3)), { timeout, polling: 100 });
    await page.screenshot({ path: path.join(out, name + '.png'), timeout });
    if (testTerrain) {
      const check = await page.evaluate(() => {
        const sample = { ...terrainCheck };
        terrainCheck.draws = terrainCheck.mismatches = 0;
        return sample;
      });
      if (!check.draws || check.mismatches) failed = true;
      console.log(name, '地形裁面', check);
    }
    const s = await page.evaluate(() => window.__g.stats());
    const actual=s.environment;
    console.log(name, Date.now() - from, 'ms', s.drawCalls, '次绘制', s.triangles, '三角', s.photoSize, s.cloudSize, s.roadHD, actual.hour.toFixed(3),actual.weather,actual.season);
    if (opt.motion!=='1' && t && Math.abs(actual.hour-((+t%24+24)%24))>.02) {
      failed = true; console.log(name,'曝光后时刻不符',t,actual.hour);
    }
    if (opt.hd === '1' && !s.texturesReady) { failed = true; console.log(name, '高清贴图未就绪'); }
  }
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
