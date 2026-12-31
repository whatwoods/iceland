// ROCK_DIR=/tmp/rocks node tools/rock-view.mjs [--ridge] [--travel] [--all] [--contact] [lava rock ...]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = process.env.ROCK_DIR;
const ridge = process.argv.includes('--ridge');
const contact = process.argv.includes('--contact');
const travel = process.argv.includes('--travel');
if (root) fs.mkdirSync(root,{recursive:true});
const server = await createServer({ configFile: false, cacheDir:process.env.ROCK_CACHE, appType:'custom', logLevel:'error',
  server:{host:'127.0.0.1', port:0,hmr:false,watch:null},
  optimizeDeps:{noDiscovery:true, include:['three','three/examples/jsm/utils/BufferGeometryUtils.js']} });
server.middlewares.use('/inspect',(_,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end('<!doctype html><link rel="icon" href="data:,"><body><script type="module" src="/tools/rock-view.js"></script>');
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN,args:['--enable-unsafe-swiftshader']});
  const page = await browser.newPage(), errors=[];
  page.on('pageerror',e=>{console.error(e.message);errors.push(e.message);});
  page.on('console',m=>{if (m.type()==='error') {console.error(m.text());errors.push(m.text());}});
  page.on('response',r=>{if(!r.ok()) console.error(r.status(),r.url());});
  if (root) await page.exposeFunction('writeFrame',(name,url)=>{
    fs.writeFileSync(path.join(root,name+'.png'),Buffer.from(url.split(',')[1],'base64'));
  });
  await page.goto(server.resolvedUrls.local[0]+(ridge?'inspect?ridge':'inspect'),{timeout:180000});
  await page.waitForFunction(()=>!!window.probe,null,{timeout:360000});
  const ids = process.argv.slice(2).filter(v=>!v.startsWith('--'));
  if (!ids.length && ridge) ids.push('R03','R15','west','field');
  if (!ids.length) ids.push('lava','field','rock','sand','gravel','glass');
  for (const tier of process.argv.includes('--all') ? [2,1,0] : [2]) for (const id of ids) {
    console.log('开始',id,tier);
    const rows = await page.evaluate(args=>window.probe(...args),[id,tier,!!root,travel,contact]);
    assert.deepEqual(errors,[],id);
    const count = Math.max(...rows.map(r=>r.count));
    assert(count > 1,id);
    const changes = rows.filter(r=>r.i>=1 && r.i<=8);
    console.log(id,tier,count,ridge?'去掉远丘、仅留远丘后的变化像素':'单米内变化像素', changes.map(r=>r.changed).join(), '平均色差',changes.map(r=>r.mean).join());
    if (ridge && contact && id==='field') {
      console.log('苔面四像素相关',rows[0].moss.map(m=>m.repeat.toFixed(3)).join());
      for(const m of rows[0].moss) assert(m.rms>3 && Math.abs(m.repeat)<.3,JSON.stringify(m));
    }
    if(!travel && !contact && !ridge) {
      for(const row of changes) {
        assert(row.changed<1100 && row.mean<.85,id+' '+tier+' '+JSON.stringify(row));
      }
    }
    if (root) fs.writeFileSync(path.join(root,id+'-'+tier+'.json'),JSON.stringify(rows));
  }
} finally {
  await browser?.close();
  await server.close();
}
