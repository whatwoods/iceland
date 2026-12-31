// 试玩：从新存档起按“下一步”一路开。只点玩家点得到的按钮，车用真物理开（时间加速）。
// node tools/play-main.mjs <存档目录> <现实秒数> [倍速] [水平] [phone|pc] [dist]
// 存档目录留着，下次接着开。每行开头是游戏内时间（不含菜单）。日志追加到 <存档目录>/log.txt，截图在同一处。
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { install } from './play-pilot.mjs';
const { chromium } = createRequire('/opt/')('playwright');
const [dir, limit = '240', rate = '20', skill = '.7', ui = 'phone', root = fileURLToPath(new URL('../dist', import.meta.url))] = process.argv.slice(2);
fs.mkdirSync(dir, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html');
  fs.readFile(path.join(root, u), (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': mime[path.extname(u)] || 'application/octet-stream' }); r.end(b); });
});
const portFile = path.join(dir, 'port'), port = fs.existsSync(portFile) ? +fs.readFileSync(portFile) : 0; // 端口不变，存档才读得回
await new Promise((r) => server.listen(port, '127.0.0.1', r));
fs.writeFileSync(portFile, String(server.address().port));
const stateFile = path.join(dir, 'state.json'), state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile)) : { t: 0, n: 0, fails: {}, tries: {} };
const log = (s) => { const line = String(Math.floor(state.t / 60)).padStart(3) + ':' + String(Math.floor(state.t % 60)).padStart(2, '0') + ' ' + s; console.log(line); fs.appendFileSync(path.join(dir, 'log.txt'), line + '\n'); };
process.on('SIGTERM', () => { began = 0; });
let began = Date.now();
const ctx = await chromium.launchPersistentContext(path.join(dir, 'profile'), { handleSIGTERM: false, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], ...(ui === 'pc' ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }) });
const page = ctx.pages()[0] || await ctx.newPage();
page.on('pageerror', (e) => log('抛错 ' + e.stack.slice(0, 300)));
page.on('console', (m) => m.type() === 'error' && log('报错 ' + m.text().slice(0, 200)));
await page.route('**/toy-sdk.js', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
await page.goto('http://127.0.0.1:' + server.address().port + '/?quality=low&ui=' + ui);
await page.waitForFunction(() => window.__g && __g.stats().teleportReadyMs !== null, null, { timeout: 120000, polling: 300 });
const shot = async (n) => { try { await page.screenshot({ path: path.join(dir, String(state.n++).padStart(3, '0') + '-' + n + '.png'), timeout: 30000 }); } catch {} };
await page.evaluate(install, { skill: +skill, t: state.t });
const snap = () => page.evaluate(() => {
  const P = __play, g = __g.game, p = g.progress, r = g.race, box = document.querySelector('#hud .modal:not([hidden])'), go = g.goal(), out = P.out.splice(0);
  return { out, t: P.t, screen: __g.stats().ui, intro: !!__g.opening(), modal: box && box.id, text: box && box.innerText.replace(/\s+/g, ' ').slice(0, 170), go: box && box.querySelector('.go:not([disabled])')?.innerText.replace(/\s+/g, ' '), race: r && { id: r.event.id, phase: r.phase, t: r.elapsed, rank: r.rank, ok: r.success, medal: r.medal, at: r.course.progress, len: r.course.length }, entry: document.querySelector('#entry').hidden ? '' : document.querySelector('#entry h2')?.textContent, rem: __g.stats().routeRemainingKm, still: P.still, put: P.put,
    trip: __g.trip()?.t.id, site: go.start && !go.event && go.kind === 'marks', goal: { event: !!go.event, kind: go.kind, name: go.name, text: go.text, id: go.event?.id, region: go.region }, money: p.money, xp: p.xp, stamps: p.stamps.length, owned: p.owned.join(), car: __g.vehicle().id, speed: __g.vehicle().speed * 3.6, km: p.km, finale: !!__g.finale && document.body.classList.contains('finale'), camp: p.camps.length, load: !document.querySelector('#loading').hidden, x: __g.vehicle().x, y: __g.vehicle().y, scene: __g.roam().scene?.kind || '' };
});
const click = (sel) => page.evaluate((sel) => { const b = [...document.querySelectorAll(sel)].find((b) => !b.disabled && b.offsetParent); b?.click(); return b ? b.innerText.replace(/\s+/g, ' ') : null; }, sel);
const setRate = (n) => page.evaluate((n) => __g.measureRate(n), n);
let last = {}, idle = 0, wasGoal = '', order = 0, stuckNav = 0, seenResult = '';
const wait = (ms) => page.waitForTimeout(ms);
log('—— 接着开，倍速 ' + rate + '，水平 ' + skill);
try {
  while (Date.now() - began < limit * 1000) {
    await wait(250);
    const s = await snap();
    for (const o of s.out) { if (Array.isArray(o)) { const keep = state.t; state.t = o[0]; log(o[1]); state.t = keep; } else log(o); }
    state.t = s.t;
    if (s.money !== last.money && last.money !== undefined) log('　钱 ' + (s.money - last.money > 0 ? '+' : '') + (s.money - last.money) + ' → ' + s.money);
    if (s.owned !== last.owned && last.owned !== undefined) log('　车库 ' + s.owned);
    if (s.stamps !== last.stamps && last.stamps !== undefined) { log('★ 第 ' + s.stamps + ' 枚章'); await shot('stamp' + s.stamps); }
    if (Math.floor(s.t / 60) !== state.min) { state.min = Math.floor(s.t / 60); log('　· ' + Math.round(s.speed) + ' 公里时速，共 ' + s.km.toFixed(1) + ' 公里，' + (s.race ? s.race.id + ' ' + Math.round(s.race.at) + '/' + Math.round(s.race.len) + ' 第' + s.race.rank : s.rem !== null ? '导航剩 ' + s.rem.toFixed(1) : '没导航') + (s.trip ? ' ' + s.trip : '') + ' 等级经验 ' + s.xp + ' 静止 ' + Math.round(s.still)); }
    const goal = [s.goal.text, s.goal.name].join('：');
    if (goal !== wasGoal) { wasGoal = goal; log('　下一步 ' + goal); }
    last = s;
    if (s.intro) { await setRate(2); continue; }
    if (s.load) continue;
    if (s.screen === 'home') { log('首页，点继续上路'); await shot('home'); await click('.hm-row.go'); await wait(800); continue; }
    if (s.modal) {
      const key = s.modal + s.text;
      if (key !== seenResult) {
        seenResult = key;
        if (s.modal === 'race-result' || s.modal === 'stamp' || s.modal === 'prize') { await wait(500); log('【' + s.modal + '】' + s.text); await shot(s.modal + '-' + (s.race?.id || '')); }
        if (s.modal === 'race-result' && s.race && !s.race.ok) state.fails[s.race.id] = (state.fails[s.race.id] || 0) + 1;
      }
      if (s.race && !s.race.ok && s.race.phase === 'result' && state.fails[s.race.id] >= 4 && !(s.race.id === 'aurora' && !state.lit)) { log('连着没过 ' + state.fails[s.race.id] + ' 次，退出 ' + s.race.id); await click('#race-result footer button:not(.go)'); await wait(500); state.skip = s.race.id; continue; }
      const b = await click('#hud .modal:not([hidden]) .go'); if (b) log('点「' + b + '」'); else if ((state.blind = (state.blind || 0) + 1) % 20 === 5) { log('这一页没有可点的主按钮：' + s.modal + ' ' + s.text); await shot('blind'); }
      if (b) state.blind = 0; else if (state.blind > 60) { await page.evaluate(() => __g.game.actions.leave()); state.blind = 0; }
      await wait(600); continue;
    }
    if (s.race) {
      if (s.race.phase === 'running' || s.race.phase === 'countdown') {
        if (state.race !== s.race.id + s.race.phase) { state.race = s.race.id + s.race.phase; await page.evaluate(() => { __play.put = 0; }); s.put = 0; }
        await setRate(+rate); await page.evaluate(() => __g.auto(false));
        if (s.race.id === 'aurora' && state.fails.aurora >= 4) { if (!state.lit) { state.lit = 1; log('【跳过】极光六次都不够亮，直接把亮度加满'); } await page.evaluate(() => { const r = __g.game.race; if (r) r.score = Math.max(r.score, r.course.progress * .5); }); }
        if (s.put > 12) { log('连着放回 ' + s.put + ' 次，认输退出：' + s.race.id + '@' + Math.round(s.race.at) + '，车 ' + s.car); await shot('water-' + s.race.id); (state.bad ||= []).push(s.race.id); await page.evaluate(() => { __play.put = 0; __g.game.actions.leave(); }); await wait(500); state.last = ''; order = 9; continue; }
        if (s.still > 90) { log('比赛里九十秒没挪 12 米：' + s.race.id + '@' + Math.round(s.race.at)); await shot('dead-' + s.race.id); await page.evaluate(() => { __play.still = 0; __g.game.actions.leave(); }); }
      }
      continue;
    }
    if (s.finale) { await setRate(+rate); continue; }
    if (s.screen !== 'drive') { await page.evaluate(() => __g.ui('drive')); await wait(300); continue; }
    // 到了起点门口：停下点进场。
    if (s.entry && s.goal.event && s.entry === s.goal.name && !(state.bad || []).includes(s.goal.id)) { await setRate(1); await page.evaluate(() => __g.auto(false)); const b = await click('#entry .go'); log('起点卡，点「' + b + '」'); await wait(900); if (b) continue; }
    // 空着：有导航就开，没有就翻开护照点下一步。
    await setRate(+rate);
    if (s.rem !== null && s.rem < .12 && !s.site) { // 快到了：松手停车
      await page.evaluate(() => __g.auto(false)); await setRate(4); await page.evaluate(() => { __play.stop = true; }); if (s.still < 8) continue;
    } else await page.evaluate(() => { __play.stop = false; });
    if (s.rem !== null && s.still < 45) { state.free = s.t; await page.evaluate(() => __g.auto(true)); continue; }
    if (s.rem !== null && s.rem > .12 && (state.back = (state.back || 0) + 1) % 4) { log('代驾撞住了，点回到路上，还剩 ' + s.rem.toFixed(1) + ' 公里'); if (state.back % 4 === 1) await shot('dead'); await page.evaluate(() => { __play.still = 0; __g.ui('pause'); }); await wait(500);
      await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.offsetParent && b.textContent.includes('回到路上'))?.click()); await wait(600); await page.evaluate(() => { __g.ui('drive'); __g.auto(true); __play.still = 0; }); continue; }
    if (s.rem === null && s.site && state.free !== undefined && s.t - state.free < 40) { await page.evaluate(() => __g.auto(true)); continue; }
    await page.evaluate(() => __g.auto(false));
    if (s.still > (s.goal.kind === 'intro' || s.goal.text === '去开第一个营地' ? 25 : 5)) {
      const what = await page.evaluate(() => { __play.still = 0; __g.game.actions.passport(); return true; });
      await wait(500);
      const footer = await page.evaluate(() => [...document.querySelectorAll('.pp-slab footer button')].map((b) => b.innerText + (b.disabled ? '×' : '')).join('/'));
      if (state.last === goal || (state.bad || []).some((id) => id === s.goal.id)) order += state.last === goal ? 1 : 9; else order = 0;
      state.last = goal;
      if (order >= (s.site ? 1 : 2)) {
        log('同一个下一步点了三次还没变：' + goal); await shot('loop'); order = 0;
        const cheat = s.site && await page.evaluate(() => { const g = __g.game, t = g.goal().target; if (!t) return null; if (t.kind === 'sight') { __g.teleport(t.camera.lat, t.camera.lon, t.camera.heading_deg); return '传送到拍照点：' + t.name_zh; } if (t.kind) { g.progress.discoveries.push(t.id); return '直接记成到过：' + t.name_zh; } if (!__play[t.id]) { __play[t.id] = 1; g.actions.approach(t); return '直接去挑战点：' + t.id; } g.progress.best[t.id] = { score: t.stars[2], stars: 3 }; return '直接给满星：' + t.id; });
        if (cheat) { log('【跳过】' + cheat); state.free = s.t; await wait(2500); await page.evaluate(() => { __g.ui('drive'); __g.auto(true); __play.still = 0; }); continue; }
        const alt = await page.evaluate((bad) => { const g = __g.game, r = g.goal().region, e = g.content.events.find((e) => e.region === r && !e.elite && !e.special && !e.id.startsWith('duel') && !g.progress.finishes[e.id] && !bad.includes(e.id) && !g.eligible(e)); if (e) { __g.ui('drive'); g.start(e, false, false, true); } return e?.name; }, state.bad || []);
        if (!alt && (state.bad || []).includes(s.goal.id)) { await page.evaluate((id) => { const e = __g.game.content.events.find((e) => e.id === id); __g.game.progress.finishes[id] = { seconds: e.medals[2], phys: 3, medal: 3, place: 1 }; __g.game.actions.home?.(); __g.ui('drive'); }, s.goal.id); log('【跳过】这场怎么都过不去，直接记金牌：' + s.goal.id); continue; }
        if (alt) { log('改从赛事页挑：' + alt); await wait(900); continue; }
      }
      const b = await click('.pp-slab footer .go') || await click('.pp-slab footer button');
      log('护照［' + footer + '］点「' + b + '」');
      if (!b) { await shot('noway'); await page.evaluate(() => __g.ui('drive')); }
      await wait(900); if (s.rem === null) await page.evaluate(() => { __play.still = 0; __g.auto(true); });
    }
  }
} catch (e) { log('中断 ' + e.message.slice(0, 300)); }
state.t = await page.evaluate(() => __play.t).catch(() => state.t);
await page.evaluate(() => { if (!__g.game.race) __g.ui('pause'); }).catch(() => {});
fs.writeFileSync(path.join(dir, 'save.json'), JSON.stringify(await page.evaluate(() => __g.save()).catch(() => null)));
await wait(600);
fs.writeFileSync(stateFile, JSON.stringify(state));
await ctx.close(); server.close();
process.exit(0);
