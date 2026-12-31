// 界面走查：手机横屏尺寸，真手指和假手柄。node tools/ui-flow.mjs <dist> <输出目录> [分组,分组]
import http from 'node:http';
import { unproject } from '../src/world/projection.js';
import stops from '../src/generated/stops.js';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [root = 'dist', out = 'shots', only = 'touch,menus,race'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json' };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html');
  fs.readFile(path.join(root, u), (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': mime[path.extname(u)] || 'application/octet-stream' }); r.end(b); });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
let failed = 0;
// WebGL 首帧和换场淡出都就绪后再操作。后台重编译或软件渲染时不能靠固定毫秒数猜帧数。
const ready = page => page.waitForFunction(()=>window.__g && document.querySelector('#loading')?.hidden &&
  document.querySelector('#wipe')?.hidden, null, {timeout:900000,polling:200});
const frames = (page, n) => page.evaluate(n=>new Promise(resolve=>{
  const tick=()=> --n<=0 ? resolve() : requestAnimationFrame(tick);
  requestAnimationFrame(tick);
}),n);
async function group(name, query, run, mock) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })).newPage();
    page.on('console', (m) => { if (m.type() === 'error') { failed++; console.log(name, '报错', m.text().slice(0, 300)); } });
    page.on('pageerror', (e) => { failed++; console.log(name, '抛错', e.stack.slice(0, 500)); });
    await page.addInitScript(() => { window.pads = []; navigator.getGamepads = () => window.pads; });
    await page.route('**/toy-sdk.js', (r) => r.fulfill({ contentType: 'application/javascript', body: mock || '' }));
    await page.goto('http://127.0.0.1:' + server.address().port + '/?quality=low&' + query);
    page.setDefaultTimeout(240000);
    await ready(page);
    const cdp = await page.context().newCDPSession(page);
    const t = {
      page,
      shot: async n => {
        await ready(page);
        await frames(page,2);
        await page.screenshot({timeout:240000,path:path.join(out,name+'-'+n+'.png')});
      },
      wait: ms => Promise.all([page.waitForTimeout(ms), frames(page,3)]),
      get: (f, a) => page.evaluate(f, a),
      touch: (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) }),
      pad: (o) => page.evaluate((v) => {
        window.pads = v ? [{ index: 0, id: 'test', connected: true, axes: v.axes || [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!v[i], value: v[i] || 0 })) }] : [];
      }, o),
      ok(what, value, info = '') { if (!value) failed++; console.log(value ? '过  ' : '没过', name, what, info); },
    };
    await run(t);
  } catch (e) { failed++; console.log(name, '中断', e.message.slice(0, 400)); } finally { await browser.close(); }
}
const v = () => { const c = __g.vehicle(); return { speed: c.speed, steer: c.steer, heading: c.heading, ui: __g.stats().ui }; };
const groups = {
  album: () => group('album','at='+[...unproject(...stops['keflavik-airport']),180].join(','),async t=>{
    const first='keflavik-airport',second='hallgrimskirkja';
    const board=()=>t.get(()=>{
      const root=document.querySelector('#album');
      const preview=root.querySelector('.al-shot img');
      const viewer=root.querySelector('.viewer:not([hidden])');
      const selected=root.querySelector('.al-card.pick');
      const locked=root.querySelectorAll('.al-card.empty img');
      return {seen:[...root.querySelectorAll('.al-card img')].map(i=>i.getAttribute('src')),
        caption:root.querySelector('.pp-slab h2')?.textContent,
        selected:selected?.getAttribute('aria-label'),preview:preview?.naturalWidth,
        open:!!viewer,width:viewer?.querySelector('img')?.naturalWidth,
        n:root.querySelectorAll('.al-card').length,locked:locked.length,
        top:document.body.className,ui:__g.stats().ui};
    });
    await t.page.waitForFunction(id=>__g.game.progress.discoveries.includes(id),first);
    await t.get(()=>{
      window.pictureTakesOver=false;
      const monitor=new MutationObserver(()=>{
        if(document.body.classList.contains('postcard')||!document.querySelector('#wipe').hidden)window.pictureTakesOver=true;
      });
      monitor.observe(document.body,{attributes:true});
      monitor.observe(document.querySelector('#wipe'),{attributes:true});
    });
    await t.page.keyboard.down('KeyW'); await t.wait(740);
    await t.page.keyboard.up('KeyW');
    const running=await t.get(()=>({speed:__g.vehicle().speed,ui:__g.stats().ui,
      photo:document.body.classList.contains('postcard')||window.pictureTakesOver}));
    t.ok('发现时可继续开车',Math.abs(running.speed)>.1&&running.ui==='drive'&&!running.photo,running);
    await t.shot('on-road');
    await t.get(()=>__g.ui('pause')); await t.wait(180);
    t.ok('发现后能正常暂停',await t.get(()=>!document.querySelector('#pause').hidden&&document.querySelector('#pause').innerText.length>4));
    await t.get(id=>{
      if(!__g.game.progress.discoveries.includes(id))__g.game.progress.discoveries.push(id);
      __g.shell('album');
    },second);
    await t.page.waitForFunction(()=>document.querySelector('#album .al-shot img')?.naturalWidth>0);
    const a=await board();
    t.ok('只请求已解锁的缩略图',a.n===40&&a.seen.length===2&&!a.locked&&a.preview===320&&a.caption===a.selected,a);
    await t.shot('wall');
    await t.page.locator('#album .al-shot').tap();
    const full=()=>t.page.waitForFunction(()=>document.querySelector('#album .viewer:not([hidden]) img')?.naturalWidth>=1280);
    await full();
    await t.shot('view');
    await t.page.keyboard.press('ArrowRight');
    await full();
    const b=await board();
    t.ok('上一张与下一张',b.open&&b.selected!==a.selected&&b.width>=1280,b);
    await t.touch('touchStart',[[510,215]]);
    await t.touch('touchMove',[[350,213]]);
    await t.touch('touchEnd',[]);
    await full();
    const c=await board();
    t.ok('横滑循环翻页',c.open&&c.selected===a.selected,c);
    const link=await t.get(async()=>{
      const proto=HTMLAnchorElement.prototype,prev=proto.click;
      return new Promise(ok=>{
        const timer=setTimeout(()=>{proto.click=prev;ok({});},7000);
        proto.click=function(){
          clearTimeout(timer);proto.click=prev;ok({name:this.download,length:this.href.length,type:this.href.slice(0,15)});
        };
        document.querySelector('#album .v-btns button:last-of-type').click();
      });
    });
    t.ok('导出完整照片',link.name?.includes(c.selected)&&link.name.endsWith('.jpg')&&link.length>30000&&link.type==='data:image/jpeg',link);
    await t.page.keyboard.press('Escape'); await t.wait(200);
    const d=await board();
    t.ok('返回相册并保留位置',!d.open&&d.ui==='shell'&&d.selected===c.selected,d);
  }),
  ring: () => group('ring','at=63.4195,-19.0060,180',async t=>{
    const open=async()=>{
      await t.get(()=>{
        __g.shell('journal');
        [...document.querySelectorAll('#journal header button')].find(b=>b.textContent==='旅途').click();
        document.querySelector('.pp-ring').scrollIntoView({block:'center'});
      });
      await t.wait(120);
    };
    const state=()=>t.get(()=>{
      const a=__g.game.actions, leg=a.ringActive();
      return {ready:a.ringOpen(), dir:leg?.ringDirection||0,len:leg?.length||0,
        target:leg?.ringTarget, buttons:document.querySelectorAll('.ring-buttons button').length,
        info:document.querySelector('.ring-note')?.textContent, ui:__g.stats().ui};
    });
    await open();
    let s=await state();
    t.ok('两种方向',s.ready&&s.buttons===2,s);
    await t.shot('start');
    for(const d of [1,-1]) {
      await t.get(i=>document.querySelectorAll('.ring-buttons button')[i]?.click(),d===1?0:1);
      await t.wait(1500); s=await state();
      t.ok('导航 '+d,s.dir===d&&s.len>0&&s.ui==='drive',s);
      if(d===1) await t.shot('drive');
      await t.get(()=>document.querySelector('#goal').click());
      await t.wait(200); s=await state();
      t.ok('目标回到旅途',s.ui==='shell'&&s.info?.includes('导航中'),s);
      await t.get(()=>document.querySelector('.pp-ring')?.scrollIntoView({block:'center'}));
      if(d===1) await t.shot('active');
      await t.get(()=>document.querySelector('.ring-buttons button.lead')?.click());
      await t.wait(220);s=await state();
      t.ok('重新规划',s.len>0&&s.dir===d&&s.ui==='drive',s);
      await open();
      await t.get(()=>document.querySelector('.ring-buttons button:last-child')?.click());
      s=await state();
      t.ok('关闭逐站导航',!s.dir&&s.ui==='drive',s);
      await open();
    }
    await t.get(()=>{__g.game.progress.certificate={km:1322.9,seconds:44801,days:3,date:'2026/12/26'};});
    await open();
    await t.shot('finish');
    const url=await t.get(async ()=>{
      const proto=HTMLAnchorElement.prototype,save=proto.click;
      let url='';
      try{
        proto.click=function(){url=this.href;};
        await __g.game.actions.certificate();
      } finally {proto.click=save;}
      return url;
    });
    t.ok('导出证书',url.startsWith('data:image/jpeg')&&url.length>20000,url.length);
    if(url)fs.writeFileSync(path.join(out,'ring-certificate.jpg'),Buffer.from(url.split(',')[1],'base64'));
  }),
  touch: () => group('touch', 'at=63.62,-19.99,100', async (t) => {
    const gas = await t.page.locator('.gas').boundingBox(), brake = await t.page.locator('[data-key=brake]').boundingBox();
    const g = [gas.x + gas.width / 2, gas.y + 20], left = [180, 280];
    await t.touch('touchStart', [left, g]);
    await t.touch('touchMove', [[230, 280], g]);
    await t.page.waitForFunction(()=>__g.vehicle().speed>1 && __g.vehicle().steer>.05);
    let s = await t.get(v);
    t.ok('左手转向、右手油门同时有效', s.speed > 1 && s.steer > .05, JSON.stringify(s));
    await t.shot('drive');
    await t.touch('touchEnd', []);
    await t.page.waitForFunction(()=>Math.abs(__g.vehicle().steer)<.1);
    s = await t.get(v);
    t.ok('松手回正', Math.abs(s.steer) < .1, s.steer.toFixed(2));
    await t.touch('touchStart', [[brake.x - 15, brake.y + 20]]);
    await t.wait(300);
    t.ok('键外 15 px 也收', await t.get(() => document.querySelector('[data-key=brake]').classList.contains('on')));
    await t.touch('touchEnd', []);
    await t.touch('touchStart', [[560, 120]]);
    await t.touch('touchMove', [[660, 120]]);
    await t.wait(1200);
    await t.shot('look');
    await t.touch('touchEnd', []);
  }),
  menus: () => group('menus', 'at=63.4195,-19.0060,180', async (t) => {
    await t.pad({ 7: 1 });
    await t.page.waitForFunction(()=>__g.vehicle().speed>1);
    t.ok('扳机起步并收起踏板', (await t.get(v)).speed > 1 && await t.get(() => getComputedStyle(document.querySelector('.pedals')).display === 'none'));
    await t.shot('pad');
    await t.pad({ 9: 1 }); await t.wait(500);
    await t.pad({}); await t.wait(300);
    t.ok('Start 暂停', (await t.get(v)).ui === 'pause' || await t.get(() => !document.querySelector('#pause').hidden));
    for (const [k, n] of [[13, 1], [15, 2]]) for (let i = 0; i < n; i++) { await t.pad({ [k]: 1 }); await t.wait(180); await t.pad({}); await t.wait(180); }
    t.ok('十字键移焦点', await t.get(() => document.activeElement.tagName === 'BUTTON'), await t.get(() => document.activeElement.textContent));
    await t.shot('pause');
    await t.get(() => __g.ui('settings')); await t.wait(300); await t.shot('settings');
    await t.get(() => { __g.ui('pause'); document.querySelector('.pause-photo').click(); }); await t.wait(2500); await t.shot('photo');
    await t.get(() => [...document.querySelectorAll('.photo-lens button')].find((b) => b.textContent === '85').click()); await t.wait(1500); await t.shot('photo85');
  }),
  map: () => group('map', 'at=63.4195,-19.0060,180', async (t) => {
    await t.get(() => __g.ui('map')); await t.wait(1500); await t.shot('first');
    const from = Date.now();
    t.ok('底图画好', await t.page.waitForFunction(() => { const c = document.querySelector('#chart'), p = c.getContext('2d').getImageData(c.width / 2 | 0, c.height * .55 | 0, 1, 1).data; return p[0] + p[1] + p[2] > 90; }, null, { timeout: 60000 }).then(() => true, () => false), Date.now() - from + ' ms');
    await t.page.waitForFunction(() => !__g.stats().pendingTiles && !__g.geo?.base800, null, { timeout: 60000 }).catch(() => {});
    await t.wait(1200); await t.shot('all');
    const inspect=()=>t.get(()=>{
      const tool=document.querySelector('.chart-switch'), pane=document.querySelector('.chart-legend'), x=tool.getBoundingClientRect(),a=pane.getBoundingClientRect();
      return {scale:pane.textContent,valid:x.left>0&&x.right<=innerWidth&&a.left>=0&&a.right<innerWidth&&a.bottom<=innerHeight};
    });
    const viewAll = await inspect();
    t.ok('全岛比例尺',viewAll.valid&&viewAll.scale.includes('公里'),viewAll);
    for(const [id,pic] of [['locate','local'],['in','streets'],['in','near'],['out','out'],['fit','full']]) {
      await t.page.locator('.chart-'+id).tap();
      await t.wait(90);
      const detail=await inspect();
      t.ok('地图缩放 '+pic,detail.valid&&(id==='fit'?viewAll.scale===detail.scale:viewAll.scale!==detail.scale),detail);
      await t.shot(pic);
    }
    // 传送后首个可见帧，小地图上要有路，不能只剩箭头。
    const mini=await t.get(async()=>{
      __g.ui('drive');
      const c=__g.vehicle();
      const canvas=document.querySelector('#mini');
      const read=()=>{
        const p=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
        const colors=new Set();let clear=0;
        for(let j=0;j<canvas.height;j++)for(let i=0;i<canvas.width;i++){
          const d=4*(i+canvas.width*j);
          if(Math.abs(i/canvas.width-.5)<.16&&Math.abs(j/canvas.height-.5)<.16||i<canvas.width*.4&&j>canvas.height*.67)continue;
          colors.add(p[d]*65536+p[d+1]*256+p[d+2]);if(p[d]>100)clear++;
        }
        return {clear,colors:colors.size};
      };
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const a=read();
      __g.teleport(65.68,-18.09,230);
      while(!document.querySelector('#wipe').hidden || __g.stats().teleportReadyMs===null) await new Promise(requestAnimationFrame);
      return [a,read()];
    });
    t.ok('小地图矢量路网',mini.every(m=>m.clear>15&&m.colors>=4),mini);
  }),
  cards: () => group('cards', 'home', async (t) => {
    const click = (sel, text) => t.get(([sel, text]) => { const b = [...document.querySelectorAll(sel)].find((b) => b.textContent.includes(text) && b.offsetParent); b?.click(); return !!b; }, [sel, text]);
    const rows = () => t.get(() => [...document.querySelectorAll('.hm-row')].filter((b) => b.offsetParent).length);
    await t.get(() => __g.ui('home')); await t.wait(1200);
    t.ok('新存档首页只有继续上路', (await rows()) === 1);
    await t.get(() => { const p = __g.game.progress; p.intro = 5; p.camps = ['capital']; __g.ui('drive'); __g.ui('home'); }); await t.wait(600);
    t.ok('开营后多出赛事和车库', (await rows()) === 3);
    t.ok('进赛事', await click('button', '赛事')); await t.wait(800);
    t.ok('开一张赛事卡', await click('.hp-row', '')); await t.wait(1200); await t.shot('event');
    t.ok('赛事详情有操作按钮',await t.get(()=>!!document.querySelector('.hp-sheet:not([hidden]) .btns button')));
    await click('.hp-dismiss','');
    t.ok('展开名路',await click('.el-chip','名路'));
    t.ok('十场名路海报',await t.get(()=>document.querySelectorAll('.el-poster').length===10));
    await click('.el-poster',''); await t.shot('elite');
    await t.get(()=>{
      const g=__g.game,p=g.progress;
      for(const e of g.content.events.filter(e=>!e.elite).slice(0,4))p.finishes[e.id]={medal:1,seconds:240};
      __g.ui('drive'); __g.ui('home');
    });
    t.ok('四场后开放公路之旅',await click('.hm-row','公路之旅'));
    t.ok('开旅行卡',await click('.hp-row',''));
    t.ok('可以出发',await t.get(()=>document.querySelector('.hp-sheet:not([hidden]) .btns button')?.textContent==='出发'));
    await t.wait(800); await t.shot('trip');
  }),
  race: () => group('race', 'event=' + process.env.EVENT, async (t) => {
    await t.wait(1500); await t.shot('count');
    await t.pad({ 7: 1 }); await t.page.waitForFunction(()=>__g.game.race?.phase==='running' && __g.vehicle().speed>1); await t.shot('run');
    await t.pad({ 9: 1 }); await t.wait(500); await t.pad({}); await t.wait(200); await t.shot('pause');
    await t.get(() => [...document.querySelectorAll('.tile')].find((b) => b.textContent === '重来').click());
    await t.wait(2500);
    const r = await t.get(() => ({ phase: __g.game.race?.phase, t: __g.game.race?.elapsed }));
    t.ok('重来后重新倒数', r.t < 3, JSON.stringify(r));
  }),
  // 弯道路牌和时间差：开进一条公路之旅，车停在弯前不远处，给它车速。
  signs: () => group('signs', 'ui=pc&event=rally-05', async (t) => {
    await t.wait(4500);
    const near = () => t.page.waitForFunction(() => { const b = document.querySelector('#bend'); return !b.hidden; }, null, { timeout: 120000 }).then(() => true, () => false);
    await t.get(() => { const c = __g.vehicle(); c.settle(c.x, c.y, c.heading, 24); });
    await t.pad({ 7: 1 });
    t.ok('弯前出路牌', await near(), await t.get(() => document.querySelector('#bend').textContent.trim().replace(/\s+/g, ' ')));
    await t.shot('bend');
    await t.wait(2500);
    t.ok('时间差', await t.get(() => !document.querySelector('#racebar .gap').hidden), await t.get(() => document.querySelector('#racebar .gap strong').textContent));
    t.ok('海拔线占满一格', await t.get(() => { const c = document.querySelector('#racebar canvas'); return c.clientWidth > c.parentNode.clientWidth * .85; }), await t.get(() => { const c = document.querySelector('#racebar canvas'); return [c.clientWidth, c.clientHeight, c.width, c.height, c.parentNode.clientWidth, devicePixelRatio].join(); }));
    await t.shot('gap');
    await t.pad({});
  }),
  // 路面引导带按车速变色：同一处，慢、快各一张。
  band: () => group('band', 'event=circuit-01', async (t) => {
    await t.wait(5000);
    // 起步后往前挪五十米，前面就是急弯
    const at = await t.get(() => { const c = __g.vehicle(), h = c.heading; return [c.x + 50 * Math.sin(h), c.y + 50 * Math.cos(h), h]; });
    for (const v of [6, 16, 30]) {
      await t.get(([x, y, h, v]) => { const c = __g.vehicle(); c.settle(x, y, h, v); }, [...at, v]);
      await t.wait(300); await t.shot('v' + v);
    }
  }),
  // B 站包：假 SDK，云存档放在页面外，换台设备（清掉本机存档）要能读回来。
  toy: () => group('toy', 'home', async (t) => {
    await t.page.exposeFunction('cloudSet', (o) => { Object.assign(cloud, o); });
    await t.page.exposeFunction('cloudGet', () => cloud);
    await t.wait(500);
    await t.get(async () => { const s = __g.save(); s.progress.money = 54321; s.settings.volume = .31; await __g.load(s); __g.ui('drive'); });
    await ready(t.page);
    await t.page.waitForFunction(()=>__g.game.progress.discoveries.includes('keflavik-airport'));
    const head=cloud['ring-m'];
    const before=await t.get(() => {__g.ui('pause'); return __g.save().progress;});
    t.ok('抵达机场只得一份发现奖励',before.money===54321+1500&&before.discoveries.filter(k=>k==='keflavik-airport').length===1,before.money);
    for(let i=0;i<80&&cloud['ring-m']===head;i++) await t.page.waitForTimeout(250);
    await t.wait(450);
    t.ok('暂停时写云端', !!cloud['ring-m'] && cloud['ring-m']!==head, cloud['ring-m']);
    t.ok('每块不超过 1024 字节', Object.values(cloud).every((v) => Buffer.byteLength(v) <= 1024), Object.keys(cloud).length + ' 块');
    const view=await t.get(()=>{
      const el=document.querySelector('#pause'), rec=el.querySelector('.slab').getBoundingClientRect();
      const css=e=>[e.tagName,e.id,e.className,getComputedStyle(e).visibility,getComputedStyle(e).opacity,getComputedStyle(e).display];
      return {screen:__g.stats().ui,hidden:el.hidden,text:el.innerText.slice(0,48),w:rec.width,x:rec.x,raw:el.textContent.trim().slice(0,65),stack:document.elementsFromPoint(110,110).slice(0,5).map(css),nodes:[document.body,el,el.querySelector('.slab'),el.querySelector('.tiles')].map(css)};
    });
    t.ok('暂停界面就绪', view.screen==='pause'&&!view.hidden&&view.w>0&&view.text.length>4,view);
    await t.shot('pause');
    await t.page.addInitScript(() => { if (!sessionStorage.gone) { localStorage.clear(); sessionStorage.gone = 1; } });
    await t.page.reload();
    await ready(t.page);
    const s = await t.get(() => __g.save());
    t.ok('换设备读回', s.progress.money===before.money && s.settings.volume===.31 && s.progress.discoveries.join()===before.discoveries.join(), s.progress.money);
    await t.shot('home');
    await t.get(()=>__g.ui('drive')); await t.wait(350);
    const after=await t.get(()=>__g.save().progress);
    t.ok('读档后不重复领奖',after.money===before.money&&after.discoveries.filter(k=>k==='keflavik-airport').length===1,after.money);
  }, `window.toy={isSupport:async()=>true,getCloudStorage:async()=>window.cloudGet?window.cloudGet():{},setCloudStorage:async o=>window.cloudSet(o),removeCloudStorage:async()=>{},
    setContainerMode:async()=>{},getContainerState:async()=>({safeArea:{top:54,right:0,bottom:0,left:62},viewport:{width:844,height:390}}),onContainerChange(){}};`),
};
const cloud = {};
if (!process.env.EVENT) process.env.EVENT = (await import('../src/generated/events.js')).default.events.find((e) => e.type === 'road').id;
for(const k of only.split(',')) await groups[k]();
server.close();
process.exit(failed ? 1 : 0);
