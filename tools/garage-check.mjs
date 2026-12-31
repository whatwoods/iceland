// 用正式车库、车辆资源和驾驶数据，单独检查切车、筛选、获取提示和屏幕适配。
// node tools/garage-check.mjs [截图目录] [all]，all 加载全车库近模、座舱，CARDS=1 另导出 32 张展示卡。
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'vite';
import { cars, disciplines, isTwoWheel } from '../src/drivetrain.js';
import { SPECS } from '../src/drive/specs.js';
import models from '../src/generated/garage.js';
import { figures } from '../src/game/workshop.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const folder = process.argv[2], ids = Object.keys(cars);
if (folder) fs.mkdirSync(folder, { recursive: true });
const each = process.argv[3] === 'all';
const sizes = process.env.VIEW ? [process.env.VIEW.split('x').map((v,i)=>i?+v:v)] : [['phone',844,390], ['pc',1440,900], ['phone',667,375], ['pc',1280,720]];
for (const k of ids) {
  const m = models[k], [base,,props] = SPECS[k], numbers = figures(k, {});
  assert.equal(m.hubs.length, 4, k);
  assert.equal(isTwoWheel(k),(props.drive || base.drive) !== 'awd',k+' 驱动');
  assert.equal(numbers.grade, cars[k].grade, k+' 级别');
  for (const t of ['acc','top','stop','grip','rough','wade','snow']) assert(Number.isFinite(numbers[t]), k+' 缺 '+t);
  for (const suffix of ['.bin','-far.bin','-cabin.bin','-cabin.jpg','.webp']) {
    const path = 'public/cars/'+k+suffix;
    const b = fs.readFileSync(path);
    assert(b.length > 1024, path);
    if (suffix === '.webp') assert.equal(b.toString('ascii',8,12),'WEBP',path);
    if (suffix === '-cabin.jpg') assert.equal(b.readUInt16BE(0),0xffd8,path);
    if (suffix.endsWith('bin')) {
      const h = JSON.parse(b.subarray(4,b.readUInt32LE()+4));
      assert(h.size > 0 && h.size < 40e6, path);
      if (suffix === '-cabin.bin') assert(h.steer && h.g.some(v=>v[0]==='steer'),path);
    }
  }
}
console.log('车型规格与资源',ids.length,'台');
const server = await createServer({
  configFile:false, appType:'custom', server:{ host:'127.0.0.1', port:0, hmr:false, watch:null },
  logLevel:'error',
});
server.middlewares.use('/garage-check', (req,res) => {
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="zh-CN"><link rel="icon" href="data:,"><link rel="stylesheet" href="/src/ui.css">
<body class="landscape"><script type="module">
import { watchScreen } from '/src/ui/screen.js';
import { newProgress, equipPrice } from '/src/game/progress.js';
import { garage } from '/src/shell/garage.js';
import '/src/shell/shell.css';
watchScreen();
const p = newProgress();
p.intro = 9;
p.money = 500000;
const car = { id:'D' };
const ui = garage({
  actions: { audition:car=>window.stand=car,camp:()=>true, equip:async k=>{
    const cost= equipPrice(p,k);
    if(p.money < cost) throw Error('余额不足');
    p.money -= cost;
    if(!p.owned.includes(k))p.owned.push(k);
    car.id=k;
  } },
  progress:()=>p, car:()=>car, nearestCamp:()=>null, back:()=>{},
});
ui.open();
window.test={p,ui,car};
</script></body></html>`);
});
let browser;
const problems = [];
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args:['--enable-unsafe-swiftshader'] });
  for (const [plat,width,height] of sizes) {
    const page = await browser.newPage({ viewport:{ width,height }, hasTouch:plat==='phone', deviceScaleFactor:1 });
    const tag=plat+'-'+width;
    page.setDefaultTimeout(180000);
    page.on('pageerror', e=>{ problems.push(tag+' '+e.message); console.error(e); });
    page.on('response', res=>{ if(res.status()>=400) problems.push(res.status()+' '+res.url()); });
    page.on('console', m=>{ if(m.type()==='error') { problems.push(tag+' '+m.text().slice(0,180)); console.log(tag, m.text().slice(0,520)); } });
    const button = k=>page.locator('[data-k="'+k+'"]');
    const choose = k=>button(k).evaluate(el=>el.click());
    const ready = k=>page.waitForFunction(k=>document.querySelector('.gr-stage')?.dataset.car===k,k);
    const shot = async label=>{
      if(!folder)return;
      await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
      await page.screenshot({path:folder+'/'+tag+'-'+label+'.png'});
    };
    const fits = async label=>{
      const errs = await page.evaluate(()=>{
        const out=[];
        for(const e of document.querySelectorAll('.gr-top h2,.gr-shelf button,.gr-panel button,.gr-panel .gr-note,.gr-deck .car b,.gr-deck .car img,.gr-wallet,.gr-deck .gr-count')) {
          if(!e.offsetWidth) continue;
          const {top,left,bottom,right}=e.getBoundingClientRect();
          if(top<-.5 || left<-.5 || bottom>innerHeight+.5 || right>innerWidth+.5 || (e.clientWidth>0 && e.scrollWidth>e.clientWidth+2))out.push(e.tagName+' '+e.className+' '+e.textContent.trim()+' '+[left,top,right,bottom,e.scrollWidth,e.clientWidth].map(Math.round).join(','));
        }
        const a=document.querySelector('.gr-top h2').getBoundingClientRect(), b=document.querySelector('.gr-tabs').getBoundingClientRect();
        if(a.right>b.left+.5)out.push('车型名压住页签');
        return out;
      });
      for(const err of errs)problems.push(tag+' '+label+' '+err);
    };
    await page.goto(server.resolvedUrls.local[0]+'garage-check?ui='+plat);
    await ready('D');
    await shot('start');
    await fits('start');
    const inspect = async id => {
      const saved = await page.evaluate(()=>JSON.stringify(window.test.p));
      await ready(id);
      assert(await button('inspect').evaluate(e=>{
        const r=e.getBoundingClientRect();
        return new Set([.26,.5,.74].map(f=>e.contains(document.elementFromPoint(r.left+r.width*f,r.top+r.height/2)))).has(false)===false;
      }), '赏车入口被挡');
      if(plat==='phone') await button('inspect').tap(); else await button('inspect').click();
      const fitsCabin=async()=> {
        const err=await page.evaluate(()=> {
          const buttons=[...document.querySelectorAll('.st-view button')];
          const covered = buttons.filter(e=>{
            const r=e.getBoundingClientRect();
            return !e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
          });
          const rect=s=>document.querySelector(s).getBoundingClientRect();
          if(rect('.st-name').right>rect('.st-modes').left||rect('.st-camera').right>rect('.st-audio').left||rect('.st-cars').right>rect('.st-camera').left) return '赏车控件重叠';
          return covered.map(e=>e.textContent||e.ariaLabel).join(',');
        });
        if(err) problems.push(tag+' '+id+' '+err);
      };
      await fitsCabin();
      const capture=width!==844||['D','p959','raid','ev','rx7','super','camper','wrangler','baja','mini'].includes(id);
      if(capture) await shot('room-'+id);
      if(['D','p959','raid','super','ev'].includes(id)){
        await choose('night');
        assert.equal(await button('night').getAttribute('aria-pressed'),'true');
        await shot('night-'+id);
        await choose('night');
      }
      if ((width===844&&process.env.CARDS==='1') || id==='D') {
        const url = await page.evaluate(async()=>{
          document.querySelector('.st-shutter').click();
          const image=document.querySelector('.st-viewer img');
          if(!image)throw Error('未生成赏车卡');
          await image.decode();
          if(image.naturalWidth<1400)throw Error('赏车卡像素不够');
          return image.getAttribute('src');
        });
        if(folder)fs.writeFileSync(folder+'/'+tag+'-'+id+'.jpg',Buffer.from(url.split(',')[1],'base64'));
        if(id==='D')await shot('photo');
        await page.evaluate(()=>window.test.ui.leaveInspect());
        assert.equal(await page.locator('#garage.inspecting').count(),1);
      }
      await choose('cabin');
      await page.waitForFunction(id=>document.querySelector('.gr-stage').dataset.cabin===id,id);
      const rev=button('rev');
      await rev.focus();
      await page.keyboard.down('Space');
      await page.waitForFunction(()=>window.stand.tel.rpm>window.stand.spec.engine.redline*.32);
      if(capture) await shot('seat-'+id);
      await page.keyboard.up('Space');
      await page.waitForFunction(()=>!window.stand.pressed, null, {timeout:30000});
      if (id==='D') {
        await choose('night');await shot('dark-seat-D');await choose('night');
      }
      await choose('outside');
      assert(await page.evaluate(()=>!document.querySelector('.gr-stage').dataset.cabin));
      if(id==='D') {
        await page.mouse.move(width*.5,height*.46);
        await page.mouse.down(); await page.mouse.move(width*.33,height*.66,{steps:6}); await page.mouse.up();
        await page.mouse.wheel(0,-120);
        await page.locator('.st-camera button').nth(1).click();
        await page.keyboard.press('PageDown');
        await page.waitForFunction(()=>document.querySelector('.gr-stage').dataset.car!=='D');
        await page.keyboard.press('PageUp');
        await ready('D');
        await choose('cabin');
        await choose('outside');
        await page.keyboard.press('PageDown');
        await page.keyboard.press('PageUp');
        await ready('D');
      }
      await page.evaluate(()=>window.test.ui.leaveInspect());
      assert.equal(await page.evaluate(()=>window.stand),null);
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.k),'inspect');
      assert.equal(await page.evaluate(()=>JSON.stringify(window.test.p)),saved,'赏车不能改存档');
      console.log(tag,'赏车就绪',id);
    };
    await inspect('D');
    const grouped = Object.groupBy(ids,k=>cars[k].grade);
    const idset = async()=>page.locator('.gr-strip button').evaluateAll(els=>els.map(b=>b.dataset.k.slice(4)));
    for (const [grade, keys] of Object.entries(grouped)) {
      await choose('class-'+grade);
      assert.deepEqual(new Set(await idset()), new Set(keys));
      for(const k of keys) {
        await choose('car-'+k);
        const info=await page.locator('.gr-foot').textContent();
        assert(info && !/undefined|NaN/.test(info), k+' 获取提示');
        if(k!=='D')assert.equal((await page.locator('.gr-foot button').count())>0,cars[k].source==='shop',k+' 购买入口');
        if(k!=='D' && ((each && width===844)||k==='p959'||k==='raid'))await inspect(k);
        if(['giulia','duster','a45','p959','baja','raid','turbo'].includes(k)) await fits(k);
        if(k==='a45'||k==='raid') {
          await ready(k);
          await shot(k);
        }
      }
    }
    for(const kind of Object.keys(disciplines)) {
      await choose('filter-'+kind);
      const checked = new Set();
      for(const grade of Object.keys(grouped)){
        if(await button('class-'+grade).isDisabled())continue;
        await choose('class-'+grade);
        for(const k of await idset())checked.add(k);
      }
      assert.deepEqual(checked,new Set(ids.filter(k=>cars[k].discipline===kind)));
    }
    await choose('filter-all');
    await choose('class-D');
    await choose('car-mini');
    if(plat==='phone')await button('main').tap(); else await button('main').click();
    await page.waitForFunction(()=>window.test.car.id==='mini');
    assert.equal(await page.evaluate(()=>window.test.p.money),500000-cars.mini.price);
    await choose('filter-mine');
    assert.deepEqual(new Set(await idset()),new Set(['D','mini']));
    await ready('mini');
    await choose('tab-tune');
    await shot('tune');
    await choose('tab-bond'); await choose('tab-paint'); await choose('tab-stats');
    await choose('filter-all');
    await page.keyboard.press('PageDown');
    assert.equal(await button('class-C').getAttribute('aria-pressed'),'true');
    await page.evaluate(()=>window.test.ui.close());
    assert.equal(await page.locator('.gr-stage canvas').count(),0);
    console.log(tag,'选车、筛选、购买与退出已走完',problems.length);
    await page.close();
  }
  assert.deepEqual([...new Set(problems)],[]);
} finally {
  await browser?.close();
  await server.close();
}
