// node tools/rock-drive.mjs dist /tmp/rocks high 174 lava
// 正式游戏固定时钟回放。仅冻结天气并控制时间步长，仍会运行物理、车流、地形调度和绘制。
// 绘制很慢时会逐帧等待，不能将视频的输出帧率当作硬件实时性能。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
import assert from 'node:assert/strict';
const [root,out,quality='high',amount='165',tag='lava']=process.argv.slice(2);
const frames=+amount, width=+(process.env.WIDTH || 1024),height=width/2;
assert(root&&out&&Number.isInteger(frames)&&frames>0&&fs.existsSync(path.join(root,'index.html')));
assert(['low','mid','high'].includes(quality));
const spots={
 lava:'63.98445141,-22.31838312,60.7465',
 highland:'64.67227451,-19.53885215,8.5387',
 east:'64.255964,-21.140989,38.33124',
 R03:'63.972292,-22.364606,51.748967'
};
const point=spots[tag];
assert(point);
fs.mkdirSync(out,{recursive:true});
const mime = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.json':'application/json'};
const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost'),p=u.pathname==='/'?'index.html':decodeURIComponent(u.pathname).slice(1);
  if(!path.resolve(root,p).startsWith(path.resolve(root)+'/')){res.writeHead(400).end();return;}
  fs.readFile(path.resolve(root,p),(e,b)=>{
   res.writeHead(e?404:200,{'content-type':mime[path.extname(p)]||'application/octet-stream'});res.end(b);
  });
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try {
  browser=await chromium.launch({ executablePath: process.env.CHROME_BIN,args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
  const start=Date.now();
  const errors=[],log=(...a)=>console.log(Math.round((Date.now()-start)/1000)+'s',...a);
  page.setDefaultTimeout(7200000);
  page.on('pageerror',err=>{log('页面报错',err.message);errors.push(err.message)});
  page.on('console',m=>{if(m.type()==='error'){log('报错',m.text().slice(0,260));errors.push(m.text().slice(0,260))}});
  page.on('response',r=>{if(r.status()>=400)log('资源',r.status(),r.url());});
  const record=[];
  await page.exposeFunction('saveFrame',({i,img,...data})=>{
    const n=String(i).padStart(4,'0'),buf=Buffer.from(img.split(',')[1],'base64');
    fs.writeFileSync(path.join(out,n+'.jpg'),buf);
    assert(buf.length>2048,'空画面 '+i);
    assert.equal(i,record.length);
    record.push(data);
    if(i%12===0||!i)log(n,Math.round(buf.length/1024)+'KiB',data.east.toFixed(2),data.north.toFixed(2),data.speed.toFixed(1)+'km/h',data.tri);
    fs.writeFileSync(path.join(out,'frames.json'),JSON.stringify(record));
  });
  // 软件渲染时，一次 RAF 可能经过数秒。给游戏真实回调一条固定 30 Hz 时钟。
  await page.addInitScript(()=>{
    const raf=window.requestAnimationFrame.bind(window);
    let previous=-1, shown=-1, sample=0;
    window.requestAnimationFrame=fn=>raf(ms=>{
      if(!window.__g||window.sync===undefined)return fn(ms);
      if(ms!==previous){window.sync+=1000/30;previous=ms;}
      const result=fn(window.sync);
      const s=__g.stats();
      if (s.frames>shown&&window.go&&sample<window.limit) {
        shown=s.frames;
        const img=__g.renderer.domElement.toDataURL('image/jpeg',.966);
        window.saveFrame({i:sample++,img,east:s.east,north:s.north,speed:s.speedKmh,tri:s.triangles,draws:s.drawCalls,
          bad:s.failedTiles,tiles:s.pendingTiles,level:s.profile,frame:s.frames,dt:s.frameMs,weather:s.environment.weather});
      }
      return result;
    });
  });
  const args='?at='+point+'&car=D&quality='+quality+'&weather=cloudy&t=15&season=summer&still';
  log('载入',root,args);
  await page.goto('http://127.0.0.1:'+server.address().port+'/'+args,{timeout:5400000});
  await page.waitForFunction(()=>window.__g&&__g.stats().texturesReady&&__g.stats().ui==='drive',null,{polling:230});
  log('驾驶已就绪');
  await page.evaluate(async ([count,point])=>{
    const idle=async n=>{while(n-->0)await new Promise(requestAnimationFrame)};
    __g.view('chase');
    await idle(6);
    // 新存档在机场附近会自动导航去首场比赛。回到原机位清掉路线，让回放按镜头方向沿路驾驶。
    if (__g.stats().routeKm!==null) {
      __g.teleport(...point.split(',').map(Number));
      while (__g.stats().teleportReadyMs===null || !document.querySelector('#wipe').hidden) await idle(1);
      await idle(6);
    }
    if (__g.stats().routeKm!==null) throw Error('仍有生涯导航');
    window.sync=performance.now();
    const car=__g.vehicle(), hit=car.ground.roads.nearest(car.x,car.y,12);
    if(!hit)throw Error('未落在道路');
    const sign=hit.s.dx*Math.sin(car.heading)+hit.s.dy*Math.cos(car.heading)>0?1:-1;
    const a=sign*hit.s.dx/hit.s.len,b=sign*hit.s.dy/hit.s.len;
    car.settle(hit.x+b*1.3,hit.y-a*1.3,Math.atan2(a,b),26);
    __g.auto(true);
    await idle(8);
    window.limit=count;
    window.go=true;
  },[frames,point]);
  while(record.length<frames&&!errors.length){
    if(Date.now()-start>21600000)throw Error('录制超时');
    await new Promise(r=>setTimeout(r,1200));
  }
  assert.deepEqual(errors,[]);
  assert.equal(record.length,frames);
  assert(record.every(s=>s.speed>15&&s.tri>50000&&s.bad.length===0));
  assert(record.every((s,i)=>!i||s.frame===record[i-1].frame+1));
  assert(record.every(s=>Math.abs(s.dt-1000/30)<.01 && Number.isFinite(s.east+s.north)));
  assert(record.every(s=>s.weather==='cloudy'));
  log('帧序与路况检查通过');
}finally{
 await browser?.close();
 server.close();
}
