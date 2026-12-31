// 实测设置页。可指定截图目录；不用载入世界，也不打开站外链接。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import sources from '../src/generated/credits.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const folder = process.argv[2];
if (folder) fs.mkdirSync(folder, { recursive: true });
const server = await createServer({ configFile:false, appType:'custom', logLevel:'error',
  server: { host:'127.0.0.1', port:0, hmr:false, watch:null } });
server.middlewares.use('/check', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="zh-CN"><link rel="icon" href="data:,"><link rel="stylesheet" href="/src/ui.css">
    <body class="landscape"><section id="settings" class="overlay"></section>
    <script type="module">
    import { watchScreen } from '/src/ui/screen.js';
    import { fresh } from '/src/settings.js';
    import { settingsPage } from '/src/shell/settings.js';
    import '/src/shell/shell.css';
    watchScreen();
    window.prefs = fresh();
    const noop = () => {};
    const page = settingsPage({ root: document.querySelector('#settings'), settings: () => prefs, change: (k,v) => prefs[k] = v,
      trackTitle: () => window.skipped ? '午夜冰湖' : '海岬公路', skipTrack: () => { window.skipped = true; page.updateTrack(); },
      reset: noop, racing: () => false, wipe: noop, replay: noop, back: noop });
    page.render();
    </script>`);
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  for (const [width, height, mode] of [[667,375,'phone'], [844,390,'phone'], [1280,720,'pc'], [1440,900,'pc']]) {
    const errors = [];
    const page = await browser.newPage({viewport:{width, height}, hasTouch:mode === 'phone'});
    page.setDefaultTimeout(90000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
    await page.goto(server.resolvedUrls.local[0]+'check?ui='+mode);
    const by = (role, name) => page.getByRole(role, {name, exact:true});
    async function activate(loc) { await (mode === 'phone' ? loc.tap() : loc.click()); }
    async function shot(name) {
      if (folder) await page.screenshot({path:path.join(folder,mode+'-'+width+'-'+name+'.png')});
    }
    await activate(by('tab','声音'));
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await by('button','下一首').count(), 0);
    await activate(by('radio','环线'));
    await page.getByText('海岬公路', {exact:true}).waitFor();
    await activate(by('button','下一首'));
    await page.getByText('午夜冰湖', {exact:true}).waitFor();
    assert.equal(await page.evaluate(() => prefs.musicMode), 'ring');
    const recordings = await page.evaluate(() => prefs.recordings);
    await activate(by('switch','增强音效'));
    assert.equal(await page.evaluate(() => prefs.recordings), !recordings);
    await shot('audio');
    await activate(by('tab','其他'));
    await activate(page.locator('.st-models summary'));
    const links = await page.locator('.st-models a').evaluateAll(nodes => nodes.map(a=>a.href));
    assert.deepEqual(links, ['https://creativecommons.org/licenses/by/4.0/',...sources.flatMap(s=>[s[2], s[4]])].map(v=>new URL(v).href));
    const rows = page.locator('.st-models > div');
    assert.equal(await rows.count(), sources.length);
    for (let i = 0; i < sources.length; i++) {
      const visible = await rows.nth(i).evaluate(e => {
        e.scrollIntoView({block:'center',behavior:'instant'});
        const a = e.getBoundingClientRect(), b = e.closest('.st-body').getBoundingClientRect();
        return a.left>=b.left-1 && a.right<=b.right+1 && a.top>=b.top-1 && a.bottom<=b.bottom+1 &&
          e.scrollWidth<=e.clientWidth+1 && [...e.children].every(c => c.scrollWidth <= c.clientWidth+1);
      });
      if (i === 1 || i === sources.length-1 || !visible) await shot('credits-'+i);
      assert(visible, mode+width+' 署名行 '+i+' 被挡住');
    }
    await activate(by('tab','声音'));
    assert.equal(await by('radio','环线').getAttribute('aria-checked'),'true');
    await activate(page.locator('.st-undo'));
    await page.waitForFunction(() => !document.querySelector('.st-undo'));
    assert.equal(await page.evaluate(() => prefs.recordings),recordings);
    assert.deepEqual(errors, []);
    console.log(mode, width, height, links.length, '条许可与署名链接，配乐/增强音效/恢复默认通过');
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
