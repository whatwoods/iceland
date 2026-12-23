// 试玩：从新存档起按“下一步”一路开。只点玩家点得到的按钮，车用真物理开（时间加速）。
// node tools/play-main.mjs <存档目录> <现实秒数> [倍速] [水平] [phone|pc] [dist]
// 存档目录留着，下次接着开。每行开头是游戏内时间（不含菜单）。日志追加到 <存档目录>/log.txt，截图在同一处。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/')('playwright');
const [dir, limit = '240', rate = '20', skill = '.7', ui = 'phone', root = new URL('../dist', import.meta.url).pathname] = process.argv.slice(2);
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
const ctx = await chromium.launchPersistentContext(path.join(dir, 'profile'), { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], ...(ui === 'pc' ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }) });
const page = ctx.pages()[0] || await ctx.newPage(), began = Date.now();
page.on('pageerror', (e) => log('抛错 ' + e.stack.slice(0, 300)));
page.on('console', (m) => m.type() === 'error' && log('报错 ' + m.text().slice(0, 200)));
await page.route('**/toy-sdk.js', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
await page.goto('http://127.0.0.1:' + server.address().port + '/?quality=low&ui=' + ui);
await page.waitForFunction(() => window.__g && __g.stats().teleportReadyMs !== null, null, { timeout: 120000, polling: 300 });
const shot = async (n) => { try { await page.screenshot({ path: path.join(dir, String(state.n++).padStart(3, '0') + '-' + n + '.png'), timeout: 30000 }); } catch {} };
await page.evaluate(({ skill, t }) => {
  const P = (window.__play = { t, out: [], note: '', still: 0, put: 0, x: 0, y: 0 }), g = __g.game;
  const cp = (way, m) => { m = Math.max(0, Math.min(way.length, m)); let lo = 0, hi = way.parts.length - 1; while (lo < hi) { const k = (lo + hi + 1) >> 1; way.parts[k].start <= m ? (lo = k) : (hi = k - 1); } const q = way.parts[lo], s = q.s, k = (m - q.start) / s.len * q.dir + q.a; return { x: s.x + s.dx * k, y: s.y + s.dy * k, ux: s.dx / s.len * q.dir, uy: s.dy / s.len * q.dir, half: s.half, soft: s.edge.attr[2] }; };
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let still = 0, back = 0, side = 0;
  // 比赛里自己开：前瞻一百六十米的弯，倒推现在该多快。
  function racer(V, r, dt) {
    const c = r.course, s = c.progress, v = Math.abs(V.speed), look = clamp(4 + v * .45, 6, 26), q = cp(c, s + look), wild = r.event.points, mu = V.core.spec.tire.mu * 1.2;
    let want = 0; for (const d of r.ai) { const gap = d.meters - s; if (!d.finish && gap > -4 && gap < 28 && d.speed < v + 3) want = (d.lane > 0 ? -1 : 1) * Math.min(2.6, Math.max(0, q.half - 1)); }
    if (r.event.special === 'lava' && r.closures[r.barrier] - s < 90) want = 2.2;
    side += clamp(want - side, -dt * 3, dt * 3);
    let top = wild ? 27 * skill + 3 : 80 * skill;
    for (let d = 5; d < 170; d += 8) { const a = cp(c, s + d - 9), b = cp(c, s + d + 9), turn = Math.abs(wrap(Math.atan2(b.ux, b.uy) - Math.atan2(a.ux, a.uy))), k = wild ? .5 : b.soft ? .66 : 1, bend = Math.sqrt(mu * k * 7.85 * skill * 18 / Math.max(.02, turn)); top = Math.min(top, Math.sqrt(bend * bend + 2 * Math.max(0, d - 6) * mu * k * 6 * skill)); }
    const err = wrap(Math.atan2(q.x + q.uy * side - V.x, q.y - q.ux * side - V.y) - V.heading);
    if (Math.abs(err) > 1) top = Math.min(top, 5);
    still = v < .7 && r.elapsed > 2 && back <= 0 ? still + dt : 0;
    if (still > 1.5) { back = 2.2; still = 0; P.out.push('卡住倒车 ' + r.event.id + '@' + Math.round(s)); }
    if (back > 0) { back -= dt; return { steer: err > 0 ? -1 : 1, gas: 0, brake: 1, hand: 0 }; }
    return { pilot: true, steer: clamp(Math.atan(5.4 * Math.sin(err) / look) / .53, -1, 1), gas: clamp((top - v) / 1.5, 0, 1), brake: clamp((v - top) / 3, 0, 1) };
  }
  let V = null;
  const bind = () => { const c = __g.vehicle(); if (c === V || c.__mine) return; V = c; c.__mine = true; const step = c.step.bind(c), reset = c.reset.bind(c); c.step = (dt, cmd) => { const r = g.race; return step(dt, r && r.phase === 'running' && !P.hands ? racer(c, r, dt) : cmd); }; c.reset = (...a) => { const r = g.race; if (r?.phase === 'running') { P.put++; P.out.push('放回 ' + r.event.id + '@' + Math.round(r.course.progress) + (c.stall ? ' 水里熄火' : '')); } return reset(...a); }; };
  bind();
  // 每一步记时间；提示、大字、讲解换了就记一条。
  const seen = {}, watch = [['#activity', '提示'], ['#shout', '大字'], ['#entry', '起点卡'], ['#caption', '讲解'], ['#freeze', '明信片'], ['.rm-chip', '路遇牌'], ['#feat', '成就牌']];
  const step = g.step.bind(g); let n = 0;
  g.step = (dt, a) => {
    P.t += dt; bind();
    if (++n % 10 === 0) {
      for (const [q, name] of watch) { const el = document.querySelector(q), text = el && !el.hidden ? [...el.querySelectorAll('b,span,small,h2')].map((e) => e.textContent).filter(Boolean).join('｜') || el.textContent : ''; if (text !== seen[q]) { seen[q] = text; if (text) P.out.push([P.t, name + ' ' + text.slice(0, 90)]); } }
      const c = __g.vehicle(); if (Math.hypot(c.x - P.x, c.y - P.y) > 12) { P.x = c.x; P.y = c.y; P.still = 0; } else P.still += dt * 10;
    }
    return step(dt, a);
  };
}, { skill: +skill, t: state.t });
const snap = () => page.evaluate(() => {
  const P = __play, g = __g.game, p = g.progress, r = g.race, box = document.querySelector('#hud .modal:not([hidden])'), go = g.goal(), out = P.out.splice(0);
  return { out, t: P.t, screen: __g.stats().ui, intro: !!__g.opening(), modal: box && box.id, text: box && box.innerText.replace(/\s+/g, ' ').slice(0, 170), go: box && box.querySelector('.go:not([disabled])')?.innerText.replace(/\s+/g, ' '), race: r && { id: r.event.id, phase: r.phase, t: r.elapsed, rank: r.rank, ok: r.success, medal: r.medal, at: r.course.progress, len: r.course.length }, rem: __g.stats().routeRemainingKm, still: P.still, put: P.put,
    trip: __g.trip()?.t.id, goal: { kind: go.kind, name: go.name, text: go.text, id: go.event?.id, region: go.region }, money: p.money, xp: p.xp, stamps: p.stamps.length, owned: p.owned.join(), car: __g.vehicle().id, speed: __g.vehicle().speed * 3.6, km: p.km, finale: !!__g.finale && document.body.classList.contains('finale'), camp: p.camps.length, load: !document.querySelector('#loading').hidden, x: __g.vehicle().x, y: __g.vehicle().y, scene: __g.roam().scene?.kind || '' };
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
      if (s.race && !s.race.ok && s.race.phase === 'result' && state.fails[s.race.id] >= 4) { log('连着没过 ' + state.fails[s.race.id] + ' 次，退出 ' + s.race.id); await click('#race-result footer button:not(.go)'); await wait(500); state.skip = s.race.id; continue; }
      const b = await click('#hud .modal:not([hidden]) .go'); if (s.modal !== 'race-result' || b) log('点「' + b + '」'); await wait(600); continue;
    }
    if (s.race) {
      if (s.race.phase === 'running' || s.race.phase === 'countdown') {
        await setRate(+rate); await page.evaluate(() => __g.auto(false));
        if (s.still > 90) { log('比赛里九十秒没挪 12 米：' + s.race.id + '@' + Math.round(s.race.at)); await shot('dead-' + s.race.id); await page.evaluate(() => { __play.still = 0; __g.game.actions.leave(); }); }
      }
      continue;
    }
    if (s.finale) { await setRate(+rate); continue; }
    if (s.screen !== 'drive') { await page.evaluate(() => __g.ui('drive')); await wait(300); continue; }
    // 空着：有导航就开，没有就翻开护照点下一步。
    await setRate(+rate);
    if (s.rem !== null && s.still < 60) { await page.evaluate(() => __g.auto(true)); continue; }
    if (s.rem !== null) { log('导航中一分钟没挪动，还剩 ' + s.rem.toFixed(1) + ' 公里'); await shot('navstuck'); }
    await page.evaluate(() => __g.auto(false));
    if (s.still > 5 || s.rem === null && Math.abs(s.speed) < 1) {
      const what = await page.evaluate(() => { __play.still = 0; __g.game.actions.passport(); return true; });
      await wait(500);
      const footer = await page.evaluate(() => [...document.querySelectorAll('.pp-slab footer button')].map((b) => b.innerText + (b.disabled ? '×' : '')).join('/'));
      if (state.last === goal) order++; else order = 0;
      state.last = goal;
      if (order >= 3) {
        log('同一个下一步点了四次还没变：' + goal); await shot('loop'); order = 0;
        const alt = await page.evaluate(() => { const g = __g.game, r = g.goal().region, e = g.content.events.find((e) => e.region === r && !e.elite && !e.special && !e.id.startsWith('duel') && !g.progress.finishes[e.id] && !g.eligible(e)); if (e) g.start(e, false, false, true); return e?.name; });
        if (alt) { log('改从赛事页挑：' + alt); await wait(900); continue; }
      }
      const b = await click('.pp-slab footer .go') || await click('.pp-slab footer button');
      log('护照［' + footer + '］点「' + b + '」');
      if (!b) { await shot('noway'); await page.evaluate(() => __g.ui('drive')); }
      await wait(900);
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
