// node tools/audition-check.mjs [试听导出目录] [车号...]。核对转速、静音、改装和真实 Web Audio 渲染。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { makeSpec } from '../src/drive/specs.js';
import models from '../src/generated/garage.js';
import { testStand } from '../src/audio/audition.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2], sr = 24000;
const ids = process.argv.length>3 ? process.argv.slice(3) : Object.keys(models);
if(out)fs.mkdirSync(out,{recursive:true});
function specFor(id,power=0){return makeSpec(id,models[id].hubs,{power});}
function rise(spec, hz) {
  const dyno=testStand(spec), idle=dyno.tel.rpm, max=spec.engine.redline;
  assert(!dyno.sounding);
  dyno.press();
  let rise, t=0;
  for(let i=0;i<2*hz;i++){
    dyno.update(1/hz);t+=1/hz;
    if(dyno.tel.rpm>max*.8&&rise===undefined)rise=t;
    assert(dyno.tel.rpm<max*1.02&&dyno.tel.rpm>=idle);
  }
  assert(rise<1.75);
  dyno.release();
  for(let i=0;i<3*hz;i++)dyno.update(1/hz);
  assert.equal(dyno.tel.rpm,idle);
  assert(!dyno.sounding);
  dyno.press(); dyno.stop();
  assert(!dyno.sounding);
  dyno.press(1.1);
  for(let i=0;i<4*hz;i++)dyno.update(1/hz);
  assert(!dyno.sounding);
  return rise;
}
for(const id of ids){
  const slow=rise(specFor(id),30), fast=rise(specFor(id),120);
  assert(Math.abs(slow-fast)<.065,id);
  assert(rise(specFor(id,3),120)<=fast+.001,id+' 满改升转');
}
const server=await createServer({configFile:false,appType:'custom',logLevel:'error',server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
server.middlewares.use('/audition',(_,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end('<!doctype html><link rel="icon" href="data:,"><body>');
});
let browser;
try {
  await server.listen();
  browser=await chromium.launch({ executablePath: process.env.CHROME_BIN });
  const page=await browser.newPage(), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(['error','warning'].includes(m.type())) errors.push(m.text());});
  await page.goto(server.resolvedUrls.local[0]+'audition',{timeout:180000});
  for(const id of ids) {
    const data=await page.evaluate(async ({spec,sr,save})=>{
      const {audition,testStand}=await import('/src/audio/audition.js');
      const studio=audition(), car=testStand(spec);
      const raw=new OfflineAudioContext(1,sr*5,sr);
      let clock=0;
      const ctx=new Proxy(raw,{get(c,k){
        if(k==='state')return 'running';
        if(k==='currentTime')return clock;
        const prop=c[k];return typeof prop==='function'?prop.bind(c):prop;
      }});
      for(const name of ['createBufferSource','createOscillator']) {
        const init=raw[name].bind(raw);
        raw[name]=(...args)=>{
          const node=init(...args),start=node.start.bind(node);
          node.start=(t=0,...a)=>start(Math.max(t,clock),...a);
          return node;
        };
      }
      studio.set(car);
      const master=raw.createGain();master.gain.value=.39;master.connect(raw.destination);
      const play=()=>studio.frame(ctx,master,true,1/60,1);
      if(play())throw Error('未触发不能响');
      while(studio.queued)await new Promise(r=>setTimeout(r,20));
      for(let i=1;i<300;i++){
        clock=i/60;
        if(i===30) car.press();
        if(i===119) car.release();
        car.update(1/60);play();
      }
      const output=await raw.startRendering(), pcm=output.getChannelData(0);
      studio.set(null);
      if(play())throw Error('离开后不能继续响');
      const level=(a,b)=>Math.sqrt(pcm.slice(a*sr,b*sr).reduce((v,s)=>v+s*s,0)/((b-a)*sr));
      const result={peak:pcm.reduce((v,s)=>Math.max(v,Math.abs(s)),0),start:level(.05,.45),rev:level(.7,1.8),release:level(2.05,2.75),end:level(4.58,4.98)};
      if(save) {
        const bytes=new Uint8Array(Int16Array.from(pcm,x=>Math.round(Math.max(-1,Math.min(1,x))*32767)).buffer);
        let s='';
        for(let i=0;i<bytes.length;i+=4096)s+=String.fromCharCode(...bytes.subarray(i,i+4096));
        result.samples=btoa(s);
      }
      return result;
    }, {sr,spec:specFor(id),save:!!out});
    const {samples,...row}=data;
    console.log(id,Object.values(row).map(v=>v.toFixed(5)).join(' '));
    assert(row.peak<.95&&row.start<.0001&&row.rev>.001&&row.release>.0001&&row.end<.0001,id+' 动态或静音不符');
    if(out){
      const pcm=Buffer.from(samples,'base64'),h=Buffer.alloc(44);
      h.write('RIFF'); h.writeUInt32LE(36+pcm.length,4); h.write('WAVEfmt ',8); h.writeUInt32LE(16,16);
      h.writeUInt16LE(1,20); h.writeUInt16LE(1,22);
      h.writeUInt32LE(sr,24); h.writeUInt32LE(sr*2,28); h.writeUInt16LE(2,32); h.writeUInt16LE(16,34);
      h.write('data',36); h.writeUInt32LE(pcm.length,40);
      fs.writeFileSync(path.join(out,id+'.wav'),Buffer.concat([h,pcm]));
    }
  }
  assert.deepEqual(errors,[]);
  console.log('通过',ids.length,'台试听');
} finally {
  await browser?.close();await server.close();
}
