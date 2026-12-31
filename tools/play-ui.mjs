// 试玩：把每个页面都拍一遍。node tools/play-ui.mjs <phone|pc> <new|mid|end> <输出目录> [dist] [存档 json]
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/')('playwright');
const [ui = 'phone', kind = 'mid', out = 'shots', root = fileURLToPath(new URL('../dist', import.meta.url))] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'); fs.readFile(path.join(root, u), (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': mime[path.extname(u)] || 'application/octet-stream' }); r.end(b); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext(ui === 'pc' ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })).newPage();
page.on('pageerror', (e) => console.log('抛错', e.stack.slice(0, 300)));
page.on('console', (m) => m.type() === 'error' && console.log('报错', m.text().slice(0, 200)));
await page.route('**/toy-sdk.js', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
await page.goto('http://127.0.0.1:' + server.address().port + '/?home&quality=low&ui=' + ui);
await page.waitForFunction(() => window.__g && __g.stats().teleportReadyMs !== null, null, { timeout: 120000, polling: 300 });
const wait = (ms) => page.waitForTimeout(ms), ev = (f, a) => page.evaluate(f, a);
let n = 0;
const shot = async (name) => { await wait(700); await page.screenshot({ path: path.join(out, `${ui}-${kind}-${String(n++).padStart(2, '0')}-${name}.png`), timeout: 40000 }); };
const click = (sel, text = '') => ev(([sel, text]) => { const b = [...document.querySelectorAll(sel)].find((b) => b.offsetParent && b.textContent.includes(text)); b?.click(); return !!b; }, [sel, text]);
const each = async (sel, name) => { const all = await ev((sel) => [...document.querySelectorAll(sel)].filter((b) => b.offsetParent).map((b) => b.textContent.trim()), sel); for (let i = 0; i < all.length; i++) { await ev(([sel, i]) => [...document.querySelectorAll(sel)].filter((b) => b.offsetParent)[i]?.click(), [sel, i]); await shot(name + '-' + all[i].replace(/[^\u4e00-\u9fa5\w]/g, '').slice(0, 8)); } };
// 中段存档是手改的：三枚章、八场赛事、几处景点；末段八枚章加终章。只为看页面，不算走过。
if (kind !== 'new') await ev((kind) => {
  const p = __g.game.progress, c = __g.game.content, R = ['capital', 'golden', 'south', 'southeast', 'eastfjords', 'north', 'snaefellsnes', 'highlands'], end = kind === 'end';
  p.intro = 5; p.money = end ? 603000 : 148000; p.xp = end ? 34000 : 9000; p.earned = p.money + 60000; p.km = end ? 900 : 210; p.races = 12; p.won = 8;
  p.camps = R.slice(0, end ? 8 : 4); p.stamps = [...R.slice(0, end ? 8 : 3), ...(end ? ['finale'] : [])]; p.owned = end ? ['D', 'C', 'open', 'pickup', 'awd', 'ev', 'gt', 'buggy', 'super', 'B', 'box'] : ['D', 'C', 'open', 'pickup'];
  for (const e of c.events.filter((e) => !e.elite && p.camps.includes(e.region)).slice(0, end ? 40 : 9)) p.finishes[e.id] = { seconds: e.medals[1] - 3, phys: 3, medal: 2, place: 1 };
  for (const x of c.challenges.slice(0, end ? 60 : 14)) p.best[x.id] = { score: x.stars[1], stars: 2 };
  p.discoveries = __g.game.sites.filter((s) => s.kind !== 'relic').slice(0, end ? 30 : 7).map((s) => s.id);
}, kind);
await ev(() => { __g.ui('drive'); __g.ui('home'); }); await wait(1200);
await shot('首页');
for (const [k, name] of [['赛事', '赛事'], ['公路之旅', '公路之旅'], ['本周', '本周']]) {
  await ev(() => __g.ui('home')); await wait(300);
  if (!(await click('.hm-row', k))) { console.log('没有入口', k); continue; }
  await shot(name);
  if (k === '赛事') { for (const t of ['名路', '压轴', '雷克雅未克']) if (await click('.hp-tabs .chip', t)) { await shot('赛事-' + t); } if (await click('.hp-row')) await shot('赛事卡'); await ev(() => __g.ui('drive')); }
  if (k === '公路之旅') { await click('.hp-row'); await shot('公路卡'); await ev(() => __g.ui('drive')); }
  if (k === '本周') { const list = await ev(() => [...document.querySelectorAll('.hp-body button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim().slice(0, 16))); console.log('本周按钮', list.join(' | ')); await ev(() => __g.ui('drive')); }
}
await ev(() => __g.ui('home')); await wait(300);
for (const [k, name] of [['journal', '护照'], ['garage', '车库'], ['album', '相册']]) {
  await ev((k) => __g.shell(k), k); await wait(k === 'garage' ? 3000 : 600); await shot(name);
  if (k === 'journal') await each('.pp-tabs button', '护照页');
  if (k === 'garage') { const tabs = await ev(() => [...document.querySelectorAll('#garage nav button, #garage [role=tab]')].filter((b) => b.offsetParent).map((b) => b.textContent.trim())); console.log('车库标签', tabs.join('|')); await each('#garage nav button', '车库页'); }
  await ev(() => __g.ui('home')); await wait(300);
}
await ev(() => __g.ui('settings')); await wait(500); await each('#settings nav button', '设置');
await ev(() => __g.ui('map')); await wait(3000); await shot('地图');
await ev(() => __g.ui('drive')); await wait(1500); await shot('驾驶');
await ev(() => __g.ui('pause')); await shot('暂停');
if (kind !== 'new') { await ev(() => __g.game.start(__g.game.content.events[0], true, false, true)); await ev(() => __g.ui('drive')); await wait(6000); await shot('赛前'); await click('#grid .go'); await wait(6000); await shot('比赛'); await ev(() => __g.ui('pause')); await shot('比赛暂停'); }
await browser.close(); server.close(); process.exit(0);
