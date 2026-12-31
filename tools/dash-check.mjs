// 用正式首页、驾驶 HUD 和路网校验横屏布局，不开 WebGL。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const folder = process.argv[2];
if (folder) fs.mkdirSync(folder,{recursive:true});
const shell = fs.readFileSync('index.html','utf8').replace('<script type="module" src="/src/main.js"></script>',`
<script type="module">
import { watchScreen } from '/src/ui/screen.js';
import { driveDial } from '/src/ui.js';
import { trips } from '/src/game/trips.js';
import { newProgress, PHYS } from '/src/game/progress.js';
import { home } from '/src/shell/home.js';
import { Roads } from '/src/world/roads.js';
import { Geography } from '/src/world/data.js';
import { Jobs, pumpJobs } from '/src/world/jobs.js';
import manifest from '/src/generated/manifest.js';
import { cars } from '/src/drivetrain.js';
import content from '/src/generated/events.js';
import graph from '/src/generated/roads.js';
import '/src/shell/shell.css';
import '/src/shell/passport.css';
import '/src/shell/feats.css';
import '/src/shell/settings.css';
watchScreen();
const $=s=>document.querySelector(s);
$('#loading').hidden=true;
const roads=new Roads();
for (const _ of roads.build(graph)) {}
const start=content.events[0].start;
const car={ id:'D', spec:cars.D, x:start[0], y:start[1], inside:false, speed:0,
 core:{ tel:{rpm:6100,gear:5}, spec:{engine:{redline:6300}} } };
const p=newProgress(), targets=[], update=driveDial();
const dest=[start[0]+4200,start[1]], g={progress:p,content, freshSeason:()=>{}, eligible:()=>null,
 goal:()=>p.intro<5 ? {start:dest,text:'先跑第一场',name:'凯夫拉维克公路赛'} : {start:dest,text:'去冰川东南盖章',name:'杰古沙龙冰河湖'}};
const jobs=new Jobs();
const geo=new Geography(manifest,jobs);
const stop=pumpJobs(jobs,()=>true,()=>false);
try {
 await Promise.all(geo.files.filter(f=>f.layer==='base').map(f=>geo.loadCore(f)));
}finally{stop()}
const view=home({geo,journey:()=>g,getCar:()=>car,
 inRun:()=>window.app.inRun, startEvent:e=>targets.push(e.id),startTrip:t=>targets.push(t.id),
 navTo:x=>targets.push(x===dest?'nav':'other'),show:x=>targets.push(x),openShell:x=>targets.push(x),roads});
function dash(inside,left,pad,scale,manual,speed=358) {
 view.close();
 document.body.classList.toggle('lefty',left);
 document.body.classList.toggle('manual',manual);
 document.documentElement.style.setProperty('--pedal', scale);
 $('#hud').hidden=false;
 $('#hud').classList.toggle('pad',pad);
 car.inside=inside;car.speed=speed/3.6;
 update(car,{unit:'km'});
}
function front(late) {
 $('#hud').hidden=true;
 document.body.classList.remove('manual','lefty');
 p.intro=late?7:3;
 p.xp=late?39500:0; p.money=late?10235555:0;
 p.owned=late?Object.keys(cars):['D'];
 p.finishes=late?Object.fromEntries(content.events.slice(0,6).map((e,i)=>[e.id,{medal:1+i%3,seconds:141+i*.5,phys:i?PHYS:0,place:1}])):{};
 car.id=late?'rx7':'D'; car.spec=cars[car.id];
 view.open();
}
window.app={dash,front,view,targets,car,p,content,PHYS,cars,trips,inRun:false};
</script>`);
const server=await createServer({configFile:false,appType:'custom',logLevel:'error',
  server:{host:'127.0.0.1',port:0,hmr:false,watch:null},
  optimizeDeps:{noDiscovery:true, include:['three']}});
server.middlewares.use('/dash-check',(_,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(shell.replace('<head>', '<head><link rel="icon" href="data:,">'));
});
const sizes=[['phone',844,390],['pc',1440,900],['phone',667,375],['pc',1280,720],['phone',740,360],['phone',1024,768]];
let browser;
const problems=[];
try {
  await server.listen();
  browser=await chromium.launch({ executablePath: process.env.CHROME_BIN });
  for(const [kind,width,height] of sizes.filter(([,w])=>!process.env.WIDTHS || process.env.WIDTHS.split(',').includes(String(w)))) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:kind==='phone'});
    page.on('pageerror',e=>{problems.push(e.stack); console.error(e.stack?.slice(0,500));});
    page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,180));});
    await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/dash-check?ui='+kind,{timeout:120000});
    await page.waitForFunction(()=>!!window.app,null,{timeout:220000});
    await page.addStyleTag({content:'*,*::before,*::after{animation:none!important;transition:none!important} #world { background:linear-gradient(#7499bb,#ccc 48%,#768963 49%,#50565b 80%); }'});
    const shot=async name=>{
      if(!folder)return;
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:path.join(folder,kind+'-'+width+'-'+name+'.png'),timeout:120000});
    };
    for (const late of [false,true]) {
      await page.evaluate(late=>app.front(late),late);
      await shot(late?'front':'first');
      const result=await page.evaluate(()=>{
        const visible=s=>[...document.querySelectorAll(s)].filter(x=>x.getClientRects().length);
        const issues=[];
        for (const x of visible('.hm-row,.home-id,.home-corner,.home-info,.hm-goal,.home-hint,.home-car')) {
          const b=x.getBoundingClientRect();
          if(b.left< -1||b.right>innerWidth+1||b.top< -1||b.bottom>innerHeight+1)
            issues.push(x.className+' 越界');
        }
        if(document.querySelector('.home-id').getBoundingClientRect().right>document.querySelector('.home-corner').getBoundingClientRect().left)
          issues.push('首页入口盖住目标');
        const links=visible('.home-destination');
        if(!links.length)issues.push('找不到目的地');
        else {links[0].click();if(app.targets.pop()!=='nav')issues.push('导航传错位置');}
        for(const x of visible('.hm-row b,.class-block,.home-car .model,.home-stamps,.home-funds,.home-id .lv,.goal-title b')){
          if(x.scrollWidth>x.clientWidth+2)issues.push(x.className+' 标题未显示全');
        }
        if(!document.querySelector('.home-car').textContent.match(/[DCBAS]/))issues.push('未显示车级');
        if(/null|undefined|NaN/.test(document.querySelector('.home-front').innerText))issues.push('缺字段');
        return {issues,count:visible('.hm-row').length};
      });
      if(result.count!==(late?5:1))problems.push(width+' 首页面板数量 '+result.count);
      for(const issue of result.issues)problems.push(width+' '+issue);
    }
    const pages=await page.evaluate(()=>{
      const {p,content,targets,view,car,cars,PHYS} = app;
      const faults=[];
      const n=(s,k=0)=>document.querySelectorAll(s)[k];
      const rows=s=>Array.from(document.querySelectorAll(s));
      const tabs=()=>rows('.hp-tabs .chip');
      const first=content.events.find(e=>!e.elite);
      const seen = new Set();
      const events=content.events;
      if(n('.hm-row .n',1).textContent!=='6/'+events.length)faults.push('首页赛事总数错误');
      if(n('.hm-row .n',4).textContent!==p.owned.length+'/'+Object.keys(cars).length)faults.push('首页车库总数错误');
      app.inRun=true;
      view.open();
      if(n('.home-destination'))faults.push('赛中更改了导航目标');
      app.inRun=false;
      p.owned=['D'];
      view.open();
      if(!n('.home-car .loan'))faults.push('借用车辆未标记');
      n('.hm-row',1).click();
      if(view.page!=='events')faults.push('未开启赛事页');
      const raceTabs=tabs().length;
      let posters=0;
      for(let i=0;i<raceTabs;i++) {
        tabs()[i].click();
        const cards=rows('.hp-list .hp-row'), elite=rows('.el-poster');
        const total=Number(n('.hp-tabs .chip.on small').textContent.split('/')[1]);
        if(cards.length+elite.length!==total)faults.push('赛事栏数量不符');
        for(const row of cards) {
          const id=row.dataset.id;
          if(seen.has(id))faults.push('重复赛事 '+id);
          seen.add(id);
          const current=p.finishes[id]?.phys===PHYS;
          if(row.querySelector('.rt').textContent.includes('最佳')!==current)faults.push(id+' 旧用时误用');
        }
        posters+=elite.length;
      }
      if(seen.size+posters!==events.length||!events.every(e=>e.elite||seen.has(e.id)))faults.push('赛事页缺项');
      tabs()[1].click();
      const row=rows('.hp-row').find(r=>r.dataset.id===first.id)??n('.hp-row');
      row.click();
      const title=n('.hp-sheet h3')?.textContent;
      if(title!==events.find(e=>e.id===row.dataset.id).name)faults.push('详情与选中赛事不同');
      n('.hp-sheet .primary').click();
      if(targets.pop()!==row.dataset.id)faults.push('点击发车目标错误');
      return faults;
    });
    for(const issue of pages)problems.push(width+' '+issue);
    const routeCheck=async tag=>{
      await page.waitForFunction(()=> {
        const plan=document.querySelector('.hp-sheet .route-shape'), line=document.querySelector('.hp-sheet .ridge');
        return !!plan && !!line && plan.width===Math.round(plan.clientWidth*devicePixelRatio) &&
          line.width===Math.round(line.clientWidth*devicePixelRatio);
      },null,{timeout:45000});
      const issues=await page.evaluate(()=>{
        const sheet=document.querySelector('.hp-sheet'), errors=[];
        const rect=sheet.getBoundingClientRect(),btn=sheet.querySelector('.primary').getBoundingClientRect();
        if(rect.top<0||rect.bottom>innerHeight+.5||btn.bottom>rect.bottom+.5||btn.top<rect.top)errors.push('未显示发车按钮');
        const paper=sheet.querySelector('canvas.route-shape'), p=paper.getContext('2d').getImageData(0,0,paper.width,paper.height).data;
        let amber=0;
        for(let i=0;i<p.length;i+=4)if(p[i]>200&&p[i+1]>125&&p[i+2]<120)amber++;
        if(amber<6)errors.push('未绘制路线');
        if(/null|undefined|NaN/.test(sheet.innerText))errors.push('错误字段');
        return errors;
      });
      for(const issue of issues)problems.push(width+' '+tag+' '+issue);
      await shot(tag);
    };
    await routeCheck('event');
    await page.evaluate(()=>{ app.view.open(); document.querySelectorAll('.hm-row')[2].click();document.querySelector('.hp-row').click();});
    await routeCheck('trip');
    const trip=await page.evaluate(()=>{
      document.querySelector('.hp-sheet .primary').click();
      return app.targets.pop()===app.trips[0].id;
    });
    if(!trip)problems.push(width+' 旅程目标错误');
    await page.evaluate(()=>{app.view.open(); document.querySelectorAll('.hm-row')[1].click(); document.querySelector('.el-chip').click();});
    await shot('elite');
    await page.evaluate(()=>document.querySelector('.el-poster').click());
    await routeCheck('elite-card');
    await page.evaluate(()=>document.querySelector('.hp-dismiss').click());
    if(!await page.evaluate(()=>document.querySelector('.hp-sheet').hidden))problems.push(width+' 收起名路详情失败');
    const info=await page.evaluate(()=>{
      const issues=[];
      const e=s=>document.querySelector(s), box=s=>e(s).getBoundingClientRect();
      const collision=(a,b)=>a.left<b.right && a.right>b.left && a.bottom>b.top && a.top<b.bottom;
      for (const left of [false,true]) for (const pad of [false,true]) for(const scale of [.86,1,1.18]){
        app.dash(false,left,pad,scale,true);
        const base=box('.dial'), gas=box('.gas');
        app.dash(true,left,pad,scale,true);
        const d=box('.dial'), speed=box('#speed'), side=box('.dial .side');
        if(d.width>=base.width || d.height>=base.height || d.left<0 || d.right>innerWidth || d.bottom>innerHeight || speed.left<d.left || side.right>d.right || collision(speed,side))issues.push('舱内时速越界');
        if(e('#speed').textContent!=='358'||e('.gear').textContent!=='5'||!e('.dial').classList.contains('hot'))issues.push('时速、挡位或红线错误');
        if(gas.width && (collision(d,gas)||collision(d,box('.shifts'))||collision(d,box('[data-key=brake]'))||box('.gas').x!==gas.x))issues.push('触屏热区变化');
      }
      app.dash(false,false,false,1,false,-8);
      if(e('.gear').textContent!=='R'||e('.dial').classList.contains('cabin'))issues.push('倒车或外部机位异常');
      return [...new Set(issues)];
    });
    for(const issue of info)problems.push(width+' '+issue);
    await page.evaluate(()=>app.dash(true,false,false,1,false,127));
    await shot('cockpit');
    await page.evaluate(()=>app.dash(true,true,false,1.18,true,308));
    await shot('left');
    await page.close();
    console.log(width,height,'首进、首页、赛事、旅程及 12 组踏板与仪表已测量');
  }
  assert.deepEqual(problems,[]);
}finally{
  await browser?.close();
  await server.close();
}
