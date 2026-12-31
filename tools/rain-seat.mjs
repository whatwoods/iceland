// RAIN_DIR=... node tools/rain-seat.mjs [车号 ...]。投影、画面差异、扫动、水珠覆盖、隧道、设置。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { cars } from '../src/drivetrain.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = process.env.RAIN_DIR;
if (root) fs.mkdirSync(root, { recursive: true });
const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: ['three', 'three/examples/jsm/environments/RoomEnvironment.js'] } });
server.middlewares.use('/inspect', (_, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end('<!DOCTYPE html><link rel="icon" href="data:,"><body><script type="module" src="/tools/rain-seat.js"></script>');
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => { console.error(e.message); errors.push(e.message); });
  page.on('console', x => { if (x.type() === 'error') { console.error(x.text()); errors.push(x.text()); } });
  await page.goto(server.resolvedUrls.local[0] + 'inspect', { timeout: 200000 });
  await page.waitForFunction(() => !!window.testRain, null, { timeout: 180000 });
  const ids = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(cars);

  const rejected=[];
  for(const id of ids) {
    try{
      const {photos,...stats}=await page.evaluate(([id,save])=>window.testRain(id,save),[id,!!root]);
      assert.deepEqual(errors,[],id);
      for(let j=0;j<photos.length;j++){
        const b=Buffer.from(photos[j].split(',')[1],'base64');
        fs.writeFileSync(path.join(root,id+'-'+j+'.webp'),b);
      }
      console.log(JSON.stringify(stats));
    }catch(e){
      console.error(e.message.slice(0,360));
      rejected.push(id);
      if(errors.length || page.isClosed()) break;
      await page.reload({timeout:180000});
      await page.waitForFunction(()=>!!window.testRain,null,{timeout:180000});
    }
  }
  assert.deepEqual(rejected,[]);
  console.log(ids.length,'台。前挡清扫往返通过。');
}finally{
  await browser?.close();
  await server.close();
}
