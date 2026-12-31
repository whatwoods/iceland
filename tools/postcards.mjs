// 用成品游戏的真实地形、建筑和天空离线拍摄，默认不覆盖通过检查的照片。
// node tools/postcards.mjs dist public/postcards [id,id,...]   node tools/postcards.mjs --check
// node tools/postcards.mjs --plan [id,id,...]  只列出解析后的机位，不启动游戏，不写照片。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { imageSize } from './texture-size.mjs';
import { compose, compositions } from './postcard-views.mjs';
import landmarks from '../docs/data/landmarks.json' with { type: 'json' };
const [root='dist',out='public/postcards',ids='']=process.argv.slice(2);
const sights=landmarks.filter(s=>s.kind==='sight');
assert.deepEqual(Object.keys(compositions).sort(),sights.map(s=>s.id).sort());
for(const s of sights){
  const {camera:c,seconds}=compose(s);
  const {from,aim,gps}=compositions[s.id];
  assert([c.heading_deg,c.lat,c.lon,c.hour,c.focal_mm,c.height_m,seconds].every(Number.isFinite),s.id);
  assert(c.height_m>0&&c.focal_mm>0&&c.hour>=0&&c.hour<24&&Math.abs(c.pitch_deg??0)<90,s.id);
  if(from)assert(!gps&&Math.hypot(aim[0]-from[0],aim[1]-from[1])>0,'无效取景方向 '+s.id);
}
function select(list){
  return list.split(',').map(id=>{
    const s=sights.find(s=>s.id===id.trim());
    if(!s)throw Error('未知景点 '+id);
    return s;
  });
}
if(root==='--plan'){
  const wanted=process.argv[3]?select(process.argv[3]):sights;
  fs.writeFileSync(1,JSON.stringify(wanted.map(s=>({id:s.id,...compose(s)})),null,2)+'\n');
  process.exit(0);
}
const width=+(process.env.WIDTH||1280),samples=+(process.env.SAMPLES||4);
const file=s=>path.join(out,s.id+'.jpg');
const small=s=>path.join(out,'small',s.id+'.jpg');
function thumbnail(s) {
  fs.mkdirSync(path.dirname(small(s)),{recursive:true});
  execFileSync('convert',[file(s),'-resize','320x180','-strip','-sampling-factor','4:2:0','-quality','87',small(s)]);
}
function hasThumb(s) {
  try {
    const [w,h]=imageSize(fs.readFileSync(small(s)),small(s));
    return w===320&&h===180;
  } catch {return false;}
}
const ready=s=>{
  try {
    const b=fs.readFileSync(file(s));
    const [w,h]=imageSize(b,file(s));
    return b.length>12000&&w>=width&&Math.abs(w*9-h*16)<8;
  } catch {return false;}
};
if(root==='--thumbs') {
  const available=sights.filter(ready);
  available.forEach(thumbnail);
  console.log('导出相册缩略图',available.length);
  process.exit(0);
}
if(root==='--check') {
  assert.equal(sights.length,40);
  const bad=sights.filter(s=>!ready(s)||!hasThumb(s));
  assert.equal(bad.length,0,'明信片缺少或无效 '+bad.map(s=>s.id).join(' '));
  console.log('40 张明信片',sights.reduce((sum,s)=>sum+fs.statSync(file(s)).size+fs.statSync(small(s)).size,0),'字节');
  process.exit(0);
}
const input=ids?select(ids):sights.filter(s=>!ready(s));
if(!input.length)process.exit(0);
fs.mkdirSync(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.json':'application/json','.png':'image/png'};
const server=http.createServer((req,res)=>{
  const target=decodeURIComponent(req.url.split('?')[0]);
  const name=path.join(root,path.normalize(target==='/'?'/index.html':target));
  fs.readFile(name,(err,b)=>{
    res.writeHead(err?404:200,{'content-type':mime[path.extname(name)]||'application/octet-stream'});
    res.end(b);
  });
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const {chromium}=createRequire(import.meta.url)('playwright');
const timeout=5400000;
const browser=await chromium.launch({ executablePath: process.env.CHROME_BIN,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
let failed=false;
try{
  const page=await browser.newPage({viewport:{width:672,height:378},deviceScaleFactor:1});
  page.setDefaultTimeout(timeout);
  page.on('pageerror',e=>{failed=true;console.error('报错',e.stack.slice(0,420));});
  page.on('console',m=>{if(m.type()==='error'){failed=true;console.error(m.text().slice(0,420));}});
  const p=compose(input[0]).camera;
  console.log('拍摄',input.length,'个景点',width,samples);
  await page.goto('http://127.0.0.1:'+server.address().port+'/?debug&postcards&still&quality=high&at='+[p.lat,p.lon,p.heading_deg].join(','));
  await page.waitForFunction(()=>window.__g,null,{polling:300});
  console.log('已进游戏');
  await page.waitForFunction(()=>window.__g?.stats().texturesReady&&document.querySelector('#wipe').hidden,null,{polling:300});
  for(const s of input) {
    console.log('准备',s.id);
    const t=Date.now();
    try {
      const preset=compose(s);
      const result=await page.evaluate(async opt=>{
        const data=await window.__g.printSite(opt.id,opt);
        const img=new Image(); img.src=data;await img.decode();
        const c=document.createElement('canvas');c.width=80;c.height=45;
        const g=c.getContext('2d');g.drawImage(img,0,0,80,45);
        const bytes=g.getImageData(0,0,80,45).data;
        let min=255,max=0,black=0;
        for(let i=0;i<bytes.length;i+=4){
          const l=(bytes[i]+bytes[i+1]+bytes[i+2])/3;
          min=Math.min(l,min);max=Math.max(l,max);
          if(l<3)black++;
        }
        const {triangles,drawCalls,texturesReady,environment,failedTiles}=__g.stats();
        return {data,range:max-min,black,triangles,drawCalls,texturesReady,environment,failedTiles};
      },{id:s.id,width,samples,...preset});
      const {data,...stats}=result;
      assert.equal(stats.environment.weather,preset.weather);
      assert.equal(stats.environment.season,preset.season);
      assert(Math.abs(stats.environment.hour-preset.camera.hour)<.02,'拍摄时间漂移 '+stats.environment.hour);
      assert(!stats.failedTiles.length,'地形加载异常 '+stats.failedTiles.join(' '));
      assert(stats.texturesReady&&stats.range>26&&stats.black<3000,'画面范围异常 '+JSON.stringify(stats));
      const bytes=Buffer.from(data.split(',')[1],'base64');
      assert.equal(imageSize(bytes,file(s))[0],width);
      fs.writeFileSync(file(s),bytes);
      thumbnail(s);
      // 同地同季也可能更换过取景方向。保存到拍摄日志，后续可与 --plan 直接核对。
      console.log('完成',s.id,Math.round((Date.now()-t)/1000)+'s',bytes.length,
        JSON.stringify({...stats,camera:preset.camera,seconds:preset.seconds}));
    } catch(err) {
      failed=true;console.error('需复查',s.id,err.message.slice(0,540));
      if(page.isClosed())break;
    }
  }
} finally {
  await browser.close();
  server.close();
}
process.exitCode=failed?1:0;
