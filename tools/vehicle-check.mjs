// VEHICLE_DIR=... node tools/vehicle-check.mjs [车号...] 检查车身昼夜和画质切换。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { cars } from '../src/drivetrain.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = process.env.VEHICLE_DIR;
if (root) fs.mkdirSync(root, { recursive: true });
const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: ['three', 'three/examples/jsm/environments/RoomEnvironment.js'] } });
server.middlewares.use('/inspect', (_, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end('<!DOCTYPE html><link rel="icon" href="data:,"><body><script type="module" src="/tools/vehicle-scenes.js"></script>');
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => { console.error(e.message); errors.push(e.message); });
  page.on('console', x => { if (x.type() === 'error') { console.error(x.text()); errors.push(x.text()); } });
  await page.goto(server.resolvedUrls.local[0] + 'inspect', { timeout: 480000 });
  await page.waitForFunction(() => !!window.vehicleTest, null, {timeout: 260000});
  const scenes = (process.env.VEHICLE_SCENES || 'back front sunset wet-mud night night-brake night-reverse low low-brake low-reverse back-again').split(' ');
  if (process.argv.includes('--continuity')) {
    const stats=await page.evaluate(()=>window.continuity());
    console.log('车尾连续帧和湿路反射',stats);
    assert.deepEqual(errors,[]);
    assert.equal(stats.error,0);
    assert(stats.visible>500);
    assert.equal(stats.bad,0);
    assert.deepEqual(stats.shadows,[stats.full,stats.full],'座舱车影必须保留完整车身，停车复用，改装后重画');
    assert(stats.inside<stats.full,'投影后恢复座舱的可见范围');
    for(const {tier,changes,contrast} of stats.results) {
      assert(changes<50 && (!tier || contrast>30),'车后阴影异常 '+tier);
    }
  } else for (const id of (process.argv.length>2?process.argv.slice(2):Object.keys(cars))) {
    const frames = await page.evaluate(([id,scenes]) => window.vehicleTest(id,scenes), [id,scenes]);
    for (const {name,pic,error,units,calls,faces} of frames) {
      const data = Buffer.from(pic.split(',')[1],'base64');
      if (root) fs.writeFileSync(path.join(root,id+'-'+name+'.webp'),data);
      assert.equal(error,0,id + name);
      assert(units<=14 && units>0);
      assert(calls>4 && faces>2000 && data.length>1000,id+name);
    }
    if (scenes.includes('back-again') && scenes.includes('back'))
      assert(frames.find(f=>f.name==='back').pic === frames.find(f=>f.name==='back-again').pic, id + ' 高低档切换未还原');
    for (const name of ['night','low']) {
      const off=frames.find(f=>f.name===name), on=frames.find(f=>f.name===name+'-brake');
      const reverse=frames.find(f=>f.name===name+'-reverse');
      if (off && reverse) {
        console.log(id,name,'倒车灯增亮像素',reverse.left,reverse.right);
        assert(reverse.left>=2&&reverse.right>=2,id+' '+name+' 至少有一侧倒车灯被挡');
      }
      if (off && on) {
        const gain=on.red-off.red;
        console.log(id,name,'刹车红光增量',gain);
        assert(gain>150 && on.brightness>off.brightness, id+' '+name+' 刹车灯没有明显点亮');
      }
    }
    assert.deepEqual(errors,[]);
    console.log(id, frames.length, '个场景通过，最大采样器数',Math.max(...frames.map(f=>f.units)));
  }
} finally {
  await browser?.close();
  await server.close();
}
