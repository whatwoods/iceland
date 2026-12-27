// 独立 Chromium 中点真实的发车、成绩和领车按钮，使用正式旅程与对手，不加载三维场景。
// node tools/first-race-check.mjs；浏览器配置沿用 tools/cdp.mjs。
// 加 --borders 单独核对跨区挑战停车时的推荐。加 --travel 核对地图车费和通关后换车。
// 加 --challenge 检查双向路边挑战、计分和手机视线。
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { build } from 'vite';
import { withBrowser } from './cdp.mjs';

const travel = process.argv.includes('--travel'), challenge = process.argv.includes('--challenge');
const style = challenge ? '<style>' + ['ui.css', 'shell/passport.css'].map((f) =>
  readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n') + '</style>' : '';
const [bundle] = await build({
  configFile: false, publicDir: false, logLevel: 'error',
  build: {
    target: 'esnext', write: false, minify: false,
    lib: { entry: challenge ? 'tools/first-challenge-page.js' : travel ? 'tools/first-travel-page.js' : 'tools/first-race-page.js', formats: ['es'] },
    rollupOptions: { output: { codeSplitting: false } },
  },
});
const script = bundle.output.find((f) => f.type === 'chunk' && f.isEntry).code;
const server = createServer((req, res) => {
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html;charset=utf-8');
    res.end('<!doctype html><html lang="zh-CN"><link rel="icon" href="data:,">' + style + '<body class="landscape"><main id="hud"></main>');
  } else if (challenge && ['/fonts/gale.woff2', '/fonts/gale-num.woff2'].includes(req.url)) {
    res.setHeader('Content-Type', 'font/woff2');
    res.end(readFileSync(new URL('../public' + req.url, import.meta.url)));
  } else if (req.url === '/race.js') {
    res.setHeader('Content-Type', 'text/javascript;charset=utf-8');
    res.end(script);
  } else res.writeHead(404).end();
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
try {
  await withBrowser(async ({ send, on, evaluate }) => {
    await send('Page.enable');
    const ready = new Promise((resolve) => on('Page.loadEventFired', resolve));
    await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' });
    await ready;
    const borders = process.argv.includes('--borders');
    const result = await evaluate('import("/race.js").then(m => m.run(' + borders + '))');
    console.log(challenge ? '挑战接入与计分' : travel ? '地图与护照快速旅行' : borders ? '跨区停车' : '首场按钮、发车、重试、结算、领车', result);
  });
} finally {
  server.close();
}
