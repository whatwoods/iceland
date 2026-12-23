// 界面走查：手机横屏尺寸，真手指和假手柄。node tools/ui-flow.mjs <dist> <输出目录> [分组,分组]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/')('playwright');
const [root = 'dist', out = 'shots', only = 'touch,menus,race'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json' };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html');
  fs.readFile(path.join(root, u), (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': mime[path.extname(u)] || 'application/octet-stream' }); r.end(b); });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
let failed = 0;
async function group(name, query, run, mock) {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })).newPage();
    page.on('console', (m) => { if (m.type() === 'error') { failed++; console.log(name, '报错', m.text().slice(0, 300)); } });
    page.on('pageerror', (e) => { failed++; console.log(name, '抛错', e.stack.slice(0, 500)); });
    await page.addInitScript(() => { window.pads = []; navigator.getGamepads = () => window.pads; });
    await page.route('**/toy-sdk.js', (r) => r.fulfill({ contentType: 'application/javascript', body: mock || '' }));
    await page.goto('http://127.0.0.1:' + server.address().port + '/?quality=low&' + query);
    await page.waitForFunction(() => window.__g, null, { timeout: 240000 });
    const cdp = await page.context().newCDPSession(page);
    const t = {
      page,
      shot: (n) => page.screenshot({ timeout: 120000, path: path.join(out, name + '-' + n + '.png') }),
      wait: (ms) => page.waitForTimeout(ms),
      get: (f, a) => page.evaluate(f, a),
      touch: (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) }),
      pad: (o) => page.evaluate((v) => {
        window.pads = v ? [{ index: 0, id: 'test', connected: true, axes: v.axes || [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!v[i], value: v[i] || 0 })) }] : [];
      }, o),
      ok(what, value, info = '') { if (!value) failed++; console.log(value ? '过  ' : '没过', name, what, info); },
    };
    await run(t);
  } catch (e) { failed++; console.log(name, '中断', e.message.slice(0, 400)); } finally { await browser.close(); }
}
const v = () => { const c = __g.vehicle(); return { speed: c.speed, steer: c.steer, heading: c.heading, ui: __g.stats().ui }; };
const groups = {
  touch: () => group('touch', 'at=63.62,-19.99,100', async (t) => {
    const gas = await t.page.locator('.gas').boundingBox(), brake = await t.page.locator('[data-key=brake]').boundingBox();
    const g = [gas.x + gas.width / 2, gas.y + 20], left = [180, 280];
    await t.touch('touchStart', [left, g]);
    await t.touch('touchMove', [[230, 280], g]);
    await t.wait(4000);
    let s = await t.get(v);
    t.ok('左手转向、右手油门同时有效', s.speed > 1 && s.steer > .05, JSON.stringify(s));
    await t.shot('drive');
    await t.touch('touchEnd', []);
    await t.wait(1200);
    s = await t.get(v);
    t.ok('松手回正', Math.abs(s.steer) < .1, s.steer.toFixed(2));
    await t.touch('touchStart', [[brake.x - 15, brake.y + 20]]);
    await t.wait(300);
    t.ok('键外 15 px 也收', await t.get(() => document.querySelector('[data-key=brake]').classList.contains('on')));
    await t.touch('touchEnd', []);
    await t.touch('touchStart', [[560, 120]]);
    await t.touch('touchMove', [[660, 120]]);
    await t.wait(1200);
    await t.shot('look');
    await t.touch('touchEnd', []);
  }),
  menus: () => group('menus', 'at=63.4195,-19.0060,180', async (t) => {
    await t.pad({ 7: 1 });
    await t.wait(2500);
    t.ok('扳机起步并收起踏板', (await t.get(v)).speed > 1 && await t.get(() => getComputedStyle(document.querySelector('.pedals')).display === 'none'));
    await t.shot('pad');
    await t.pad({ 9: 1 }); await t.wait(500);
    await t.pad({}); await t.wait(300);
    t.ok('Start 暂停', (await t.get(v)).ui === 'pause' || await t.get(() => !document.querySelector('#pause').hidden));
    for (const [k, n] of [[13, 1], [15, 2]]) for (let i = 0; i < n; i++) { await t.pad({ [k]: 1 }); await t.wait(180); await t.pad({}); await t.wait(180); }
    t.ok('十字键移焦点', await t.get(() => document.activeElement.tagName === 'BUTTON'), await t.get(() => document.activeElement.textContent));
    await t.shot('pause');
    await t.get(() => __g.ui('settings')); await t.wait(300); await t.shot('settings');
    await t.get(() => { __g.ui('pause'); document.querySelector('.pause-photo').click(); }); await t.wait(2500); await t.shot('photo');
    await t.get(() => [...document.querySelectorAll('.photo-lens button')].find((b) => b.textContent === '85').click()); await t.wait(1500); await t.shot('photo85');
  }),
  map: () => group('map', 'at=63.4195,-19.0060,180', async (t) => {
    await t.get(() => __g.ui('map')); await t.wait(1500); await t.shot('first');
    const from = Date.now();
    t.ok('底图画好', await t.page.waitForFunction(() => { const c = document.querySelector('#chart'), p = c.getContext('2d').getImageData(c.width / 2 | 0, c.height * .55 | 0, 1, 1).data; return p[0] + p[1] + p[2] > 90; }, null, { timeout: 60000 }).then(() => true, () => false), Date.now() - from + ' ms');
    await t.page.waitForFunction(() => !__g.stats().pendingTiles && !__g.geo?.base800, null, { timeout: 60000 }).catch(() => {});
    await t.wait(30000); await t.shot('all');
  }),
  cards: () => group('cards', 'home', async (t) => {
    const click = (sel, text) => t.get(([sel, text]) => { const b = [...document.querySelectorAll(sel)].find((b) => b.textContent.includes(text) && b.offsetParent); b?.click(); return !!b; }, [sel, text]);
    const rows = () => t.get(() => [...document.querySelectorAll('.hm-row')].filter((b) => b.offsetParent).length);
    await t.get(() => __g.ui('home')); await t.wait(1200);
    t.ok('新存档首页只有继续上路', (await rows()) === 1);
    await t.get(() => { const p = __g.game.progress; p.intro = 5; p.camps = ['capital']; __g.ui('drive'); __g.ui('home'); }); await t.wait(600);
    t.ok('开营后多出赛事和车库', (await rows()) === 3);
    t.ok('进赛事', await click('button', '赛事')); await t.wait(800);
    t.ok('开一张赛事卡', await click('.hp-row', '')); await t.wait(1200); await t.shot('event');
    await t.get(() => __g.ui('home')); await t.wait(600);
    await click('button', '公路之旅'); await t.wait(800); await click('.hp-row', ''); await t.wait(2000); await t.shot('trip');
  }),
  race: () => group('race', 'event=' + process.env.EVENT, async (t) => {
    await t.wait(1500); await t.shot('count');
    await t.pad({ 7: 1 }); await t.wait(7000); await t.shot('run');
    await t.pad({ 9: 1 }); await t.wait(500); await t.pad({}); await t.wait(200); await t.shot('pause');
    await t.get(() => [...document.querySelectorAll('.tile')].find((b) => b.textContent === '重来').click());
    await t.wait(2500);
    const r = await t.get(() => ({ phase: __g.game.race?.phase, t: __g.game.race?.elapsed }));
    t.ok('重来后重新倒数', r.t < 3, JSON.stringify(r));
  }),
  // 弯道路牌和时间差：开进一条公路之旅，车停在弯前不远处，给它车速。
  signs: () => group('signs', 'ui=pc&event=rally-05', async (t) => {
    await t.wait(4500);
    const near = () => t.page.waitForFunction(() => { const b = document.querySelector('#bend'); return !b.hidden; }, null, { timeout: 25000 }).then(() => true, () => false);
    await t.get(() => { const c = __g.vehicle(); c.settle(c.x, c.y, c.heading, 24); });
    await t.pad({ 7: 1 });
    t.ok('弯前出路牌', await near(), await t.get(() => document.querySelector('#bend').textContent.trim().replace(/\s+/g, ' ')));
    await t.shot('bend');
    await t.wait(2500);
    t.ok('时间差', await t.get(() => !document.querySelector('#racebar .gap').hidden), await t.get(() => document.querySelector('#racebar .gap strong').textContent));
    t.ok('海拔线占满一格', await t.get(() => { const c = document.querySelector('#racebar canvas'); return c.clientWidth > c.parentNode.clientWidth * .85; }), await t.get(() => { const c = document.querySelector('#racebar canvas'); return [c.clientWidth, c.clientHeight, c.width, c.height, c.parentNode.clientWidth, devicePixelRatio].join(); }));
    await t.shot('gap');
    await t.pad({});
  }),
  // 路面引导带按车速变色：同一处，慢、快各一张。
  band: () => group('band', 'event=circuit-01', async (t) => {
    await t.wait(5000);
    // 起步后往前挪五十米，前面就是急弯
    const at = await t.get(() => { const c = __g.vehicle(), h = c.heading; return [c.x + 50 * Math.sin(h), c.y + 50 * Math.cos(h), h]; });
    for (const v of [6, 16, 30]) {
      await t.get(([x, y, h, v]) => { const c = __g.vehicle(); c.settle(x, y, h, v); }, [...at, v]);
      await t.wait(300); await t.shot('v' + v);
    }
  }),
  // B 站包：假 SDK，云存档放在页面外，换台设备（清掉本机存档）要能读回来。
  toy: () => group('toy', 'home', async (t) => {
    await t.page.exposeFunction('cloudSet', (o) => { Object.assign(cloud, o); });
    await t.page.exposeFunction('cloudGet', () => cloud);
    await t.wait(500);
    await t.get(async () => { const s = __g.save(); s.progress.money = 54321; s.settings.volume = .31; await __g.load(s); __g.ui('drive'); });
    await t.wait(800);
    await t.get(() => __g.ui('pause'));
    await t.wait(1200);
    t.ok('暂停时写云端', !!cloud['ring-m'], cloud['ring-m']);
    t.ok('每块不超过 1024 字节', Object.values(cloud).every((v) => Buffer.byteLength(v) <= 1024), Object.keys(cloud).length + ' 块');
    await t.shot('pause');
    await t.page.addInitScript(() => { if (!sessionStorage.gone) { localStorage.clear(); sessionStorage.gone = 1; } });
    await t.page.reload();
    await t.page.waitForFunction(() => window.__g, null, { timeout: 240000 });
    const s = await t.get(() => __g.save());
    t.ok('换设备读回', s.progress.money === 54321 && s.settings.volume === .31, s.progress.money);
    await t.shot('home');
  }, `window.toy={isSupport:async()=>true,getCloudStorage:async()=>window.cloudGet?window.cloudGet():{},setCloudStorage:async o=>window.cloudSet(o),removeCloudStorage:async()=>{},
    setContainerMode:async()=>{},getContainerState:async()=>({safeArea:{top:54,right:0,bottom:0,left:62},viewport:{width:844,height:390}}),onContainerChange(){}};`),
};
const cloud = {};
if (!process.env.EVENT) process.env.EVENT = (await import('../src/generated/events.js')).default.events.find((e) => e.type === 'road').id;
await Promise.all(only.split(',').map((k) => groups[k]()));
server.close();
process.exit(failed ? 1 : 0);
