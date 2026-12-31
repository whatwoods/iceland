// 离线给原厂车拍透明底缩略图。换车后从仓库根运行 node tools/garage-cards.mjs。
// 只在这里载入全车库；游戏切车时不为选车条同时加载多辆车。
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { cars } from '../src/drivetrain.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const ids = Object.keys(cars);
const server = await createServer({
  configFile: false, appType: 'custom', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  logLevel: 'error', optimizeDeps: { noDiscovery: true, include: ['three', 'three/examples/jsm/environments/RoomEnvironment.js'] },
});
server.middlewares.use('/take', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end('<!DOCTYPE html><link rel="icon" href="data:,"><body><script type="module" src="/tools/garage-cards-view.js"></script>');
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.error(e.message));
  page.on('console', m => { if (m.type() === 'error') console.error(m.text()); });
  await page.goto(server.resolvedUrls.local[0] + 'take');
  await page.waitForFunction(() => typeof window.shoot === 'function', null, { timeout: 90000 });
  await page.evaluate(() => window.begin());
  const folder = 'public/cars/';
  let total = 0;
  for (const id of ids) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) continue;
    const image = await page.evaluate(id => window.shoot(id), id);
    if (!image.startsWith('data:image/webp;base64,')) throw Error('当前 Chromium 无 WebP 编码器');
    const data = Buffer.from(image.split(',')[1], 'base64');
    fs.writeFileSync(folder + id + '.webp', data);
    console.log(id, data.length);
    total += data.length;
  }
  console.log('缩略图合计', total, '字节');
} finally {
  await browser?.close();
  await server.close();
}
