// COCKPIT_DIR=... node tools/cockpit-check.mjs [车号...]。默认全车库，用实际舱内视角检查驾驶位。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { cars } from '../src/drivetrain.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = process.env.COCKPIT_DIR;
if (root) fs.mkdirSync(root, { recursive: true });
const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: ['three', 'three/examples/jsm/environments/RoomEnvironment.js'] } });
server.middlewares.use('/inspect', (_, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end('<!DOCTYPE html><link rel="icon" href="data:,"><body><script type="module" src="/tools/cockpit-view.js"></script>');
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => { console.error(e.message); errors.push(e.message); });
  page.on('console', x => { if (x.type() === 'error') { console.error(x.text()); errors.push(x.text()); } });
  await page.goto(server.resolvedUrls.local[0] + 'inspect', { timeout: 200000 });
  await page.waitForFunction(() => !!window.inspect, null, { timeout: 180000 });
  const ids = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(cars);
  let live = 0, wings = 0;
  const wingsBlocked=[];
  for (const id of ids) {
    const { photos, gauge, glError, reflection, wing } = await page.evaluate(id => window.inspect(id), id);
    assert.deepEqual(glError, [], id);
    assert.deepEqual(errors, [], id);
    if (gauge) {
      assert(gauge.finite && gauge.updates === 2 && gauge.digits === 2 && gauge.uploads === 2, JSON.stringify({id, gauge}));
      live++;
    }
    const hasMirror = !['stratos','testa','wrangler','ev','classic'].includes(id);
    assert.equal(!!reflection?.updated, hasMirror, id + ' 内镜刷新状态');
    if (hasMirror) {
      assert.equal(reflection.samples.length, 2, id + ' 内镜超出视野');
      const {good,left,right}=reflection.coverage;
      if(good<55 || Math.min(left,right)<26) wingsBlocked.push({id,...reflection.coverage});
      const [a,b] = reflection.samples;
      assert(a[0] > a[2]+70 && b[2] > b[0]+70, id + ' 内镜被挡或左右错误 ' + JSON.stringify(reflection.samples));
    }
    for(const {side,pixels,color,photo} of wing) {
      if (root) fs.writeFileSync(path.join(root,id+'-'+(side>0?'left':'right')+'.webp'),Buffer.from(photo.split(',')[1],'base64'));
      if (pixels<4) wingsBlocked.push({id,side,pixels,color});
      wings++;
      console.log(id,'外镜',side,pixels,color.join('/'));
    }
    assert.equal(new Set(photos).size, 4);
    for (const [i, s] of photos.entries()) {
      const b = Buffer.from(s.split(',')[1], 'base64');
      assert(b.length > 2000, id + '/' + i);
      if (root) fs.writeFileSync(path.join(root, id + '-' + i + '.webp'), b);
    }
    console.log(id, gauge?.quads || 0, 'OK', reflection ? JSON.stringify(reflection) : '');
  }
  assert.equal(live, ids.length);
  console.log('外镜',wings,'扇，色标未通过',JSON.stringify(wingsBlocked));
  assert.deepEqual(wingsBlocked,[]);
  console.log(ids.length, '台，白天和夜间舱内、前后外观', ids.length * 4, '张，联动仪表', live, '套');
} finally {
  await browser?.close();
  await server.close();
}
