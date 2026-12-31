// node tools/gpu-cost.mjs shots/b south [shots/cost] [depth] [cpu] [fast]
// depth 对照关闭预绘，cpu 只量行驶且不拦截 GL 调用，fast 从 86 km/h 起步。时间单位 ms，分项是吞吐差值，小项可能在噪声内为负。
// 和 gpu-look 共用排队、机位、浏览器和分辨率。一次只量一个机位，输出 rows.json。
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { HalfFloatType } from 'three';

async function profile(depth, cpuOnly, fast, halfFloat) {
  const game = window.__g, r = game.renderer, gl = r.getContext();
  if (!game.traceFrame) throw Error('请使用带 traceFrame 的 m3 构建');
  const raf = () => new Promise(requestAnimationFrame);
  const mean = a => a.reduce((s,x)=>s+x,0)/a.length;
  const q = (a,p=.5) => [...a].sort((x,y)=>x-y)[Math.floor(a.length*p)];
  const stats = a => ({ mean:mean(a), p50:q(a), p95:q(a,.95), max:Math.max(...a) });
  const frames = [], hits = {};
  let f, last, previousJobs, replay;
  const render = r.render, direct = r.renderBufferDirect, shadows = r.shadowMap.render;
  const pass = (root, camera) => {
    const mask = camera.layers.mask;
    if (mask === 2) return 'cube';
    if (mask === 4) return 'town';
    if (mask === 256) return 'car';
    if (mask === 10) return 'water';
    if (mask === 26) return 'wet';
    if (mask === 74) return 'rear';
    if (root.isScene && !camera.isPerspectiveCamera) return 'sun';
  };
  function hit(key) { if (key && f && !f.passes.includes(key)) { hits[key]++; f.passes.push(key); } }
  for (const key of ['cube','town','car','water','wet','rear','sun','near']) hits[key]=0;
  // 浏览器命令队列满时会在任意一次 uniform / bind 中等前帧。只拆出毫秒级阻塞。
  const calls={};
  const submit=/^(uniform|bind|activeTexture|draw|buffer|texSub|useProgram|vertexAttrib|enable|disable|clear|flush)/;
  if (!cpuOnly) for (const name in gl) {
    if (!submit.test(name) || typeof gl[name]!=='function') continue;
    const fn=calls[name]=gl[name];
    gl[name]=function(...args) {
      const begin=performance.now(), value=fn.apply(gl,args), dt=performance.now()-begin;
      if(f && dt>1) { f.blocked+=dt; f.stall=name; }
      return value;
    };
  }
  const car=game.vehicle();
  if (fast) car.settle(car.x,car.y,car.heading,24);
  game.auto(true);
  await new Promise(resolve=>setTimeout(resolve,650));
  const start = performance.now(), km = game.stats().km;
  game.traceFrame((k,value,stamp)=>{
    if (k==='start') { last=value; f={ start:value, stamp, cpu:{}, passes:[], blocked:0, lastBlock:0 }; return; }
    if (!f) return;
    const t=performance.now();
    f.cpu[k]=(f.cpu[k]||0)+t-last;
    f.cpu[k]-=f.blocked-f.lastBlock;
    f.lastBlock=f.blocked;
    last=t;
    if (k==='jobs') {
      if (previousJobs) f.jobs=Object.fromEntries(Object.entries(value).map(([key,v])=>[key,v-(previousJobs[key]||0)]).filter(([,v])=>v>0));
      previousJobs={...value};
    }
    if (k==='render') replay=value;
    if (k==='end') { f.busy=t-f.start-f.blocked; frames.push(f); f=null; }
  });
  r.render=function(root,cam) { hit(pass(root,cam)); render.call(r,root,cam); };
  r.shadowMap.render=function(...args) { if(this.needsUpdate && args[0].length) hit('near'); shadows.apply(this,args); };
  while (performance.now()-start<3000) await raf();
  game.traceFrame(null);
  Object.assign(gl,calls);
  game.auto(false);
  r.render=render;
  r.shadowMap.render=shadows;
  const state=game.stats(), n=frames.length;
  const end=frames.pop().start, gaps=[];
  const loading=['stream','jobs','terrain','road','town','cover','sites'];
  for (const [i,row] of frames.entries()) {
    row.gap=(frames[i+1]?.start ?? end)-row.start;
    row.wait=row.gap-row.busy;
    row.generation=loading.reduce((sum,k)=>sum+(row.cpu[k]||0),0);
    gaps.push(row.gap);
  }
  const cpu=Object.fromEntries(Object.keys(frames[0].cpu).map(k=>[k,stats(frames.map(row=>row.cpu[k]||0))]));
  const longest=key=>[...frames].sort((a,b)=>b[key]-a[key]).slice(0,4);
  const result={ scene:state.sceneSize, frames:n, km:state.km-km, speed:state.speedKmh, hits,
    gap:stats(gaps), pairs:stats(gaps.slice(1).map((v,i)=>(v+gaps[i])/2)),
    blocked:cpuOnly ? null : stats(frames.map(row=>row.blocked)),
    generation:stats(frames.map(row=>row.generation)), slowGeneration:longest('generation'),
    busy:stats(frames.map(row=>row.busy)),cpu, longCPU:longest('busy'),longGap:longest('gap'),sequence:gaps.slice(0,30) };
  // Metal 的连续 TIME_ELAPSED 查询会重复计入队列等待。固定一帧，整批提交后才等 GPU。
  const pixel=new Uint8Array(4), floatPixel=new Float32Array(4);
  function drain() {
    const t=r.getRenderTarget();
    if(t && t.texture.isRenderTargetTexture && t.texture.type===halfFloat) gl.readPixels(0,0,1,1,gl.RGBA,gl.FLOAT,floatPixel);
    else {
      const fb=gl.getParameter(gl.FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    }
  }
  function batch(fn,count) {
    drain();
    const t=performance.now();
    for(let i=0;i<count;i++) { fn(); gl.flush(); }
    drain();
    return (performance.now()-t)/count;
  }
  function time(fn,count=12,rounds=5) {
    fn();
    return q(Array.from({length:rounds},()=>batch(fn,count)))-q(Array.from({length:5},()=>batch(()=>{},count)));
  }
  if (!cpuOnly) {
    const cost={}, faces=new Set();
    // 反射在自己的相机、层和原点仍有效时复测。按行驶实际命中率折算到每帧。
    r.render=function(root,cam) {
      const key=pass(root,cam), face=r.getActiveCubeFace();
      if (key==='cube' ? !faces.has(face) : key && !(key in cost)) {
        const v=time(()=>render.call(r,root,cam),6,3);
        if(key==='cube') { faces.add(face); cost.cube=(cost.cube||0)+v; }
        else cost[key]=v;
      }
      render.call(r,root,cam);
    };
    r.shadowMap.render=function(...args) {
      if(this.needsUpdate && args[0].length && !('near' in cost)) {
        cost.near=time(()=>{this.needsUpdate=true; shadows.apply(this,args);});
        this.needsUpdate=true;
      }
      shadows.apply(this,args);
    };
    // 短行程未必撞上远影的更新。主动转动光源一次，命中数仍只用上面实测的行驶段。
    game.setTime(state.environment.hour+.15);
    const count=game.stats().frames;
    while(game.stats().frames===count) await raf();
    game.setTime(state.environment.hour);
    while(game.stats().frames-count<26) await raf();
    r.render=render;
    r.shadowMap.render=shadows;
    if(faces.size) cost.cube/=faces.size;
    result.aux=Object.fromEntries(Object.keys(hits).map(k=>[k,{draw:cost[k]??null,perFrame:hits[k]?(cost[k]??NaN)*hits[k]/n:0}]));
    // 主画面逐层截断，保留之前所有遮挡。后期单独重复，读取同一幅已完成的场景。
    let main, limit=Infinity, prepass=true;
    const layers=[], materials={};
    const vehicle=new Set();
    game.vehicle().body.traverse(o=>vehicle.add(o));
    function group(m,o) {
      if(vehicle.has(o)) return m.transparent?'glass':'car';
      if(m.uniforms?.patchPass) return m.uniforms.patchPass.value?'patch':'terrain';
      if(m.defines?.SKY_DOME) return 'sky';
      if(o.renderOrder===7) return 'road';
      if(m.uniforms?.grassLevel) return 'grass';
      if(m.transparent) return 'transparent';
      if(m.uniforms?.cameraRange) return 'rocks';
      return 'opaque';
    }
    r.render=function(root,cam) {
      if(root.isScene) { main=[root,cam,r.getRenderTarget()]; render.call(r,root,cam); }
    };
    r.renderBufferDirect=function(cam,root,g,m,o,part) {
      const key=group(m,o);
      if(!layers.includes(key)) layers.push(key);
      if(layers.indexOf(key)>limit) return;
      if(!prepass && !m.colorWrite && m.uniforms?.patchPass) return;
      direct.call(r,cam,root,g,m,o,part);
    };
    replay();
    const [world,cam,target]=main;
    r.setRenderTarget(target);
    const draw=()=>render.call(r,world,cam);
    let prev=0;
    for (limit=0;limit<layers.length;limit++) {
      const v=time(draw,5);
      materials[layers[limit]]=v-prev;
      prev=v;
    }
    result.main={ms:prev,materials};
    if(depth) {
      // 负值表示保留预绘更快。
      const pairs=[];
      for(let i=0;i<5;i++) {
        prepass=false; const normal=batch(draw,6);
        prepass=true; pairs.push(batch(draw,6)-normal);
      }
      result.depthDelta=q(pairs);
    }
    r.renderBufferDirect=direct;
    r.render=render;
    replay();
    r.render=function(root,cam) { if(root!==world) render.call(r,root,cam); };
    const stages=[];
    r.renderBufferDirect=function(cam,root,g,m,o,part) {
      const u=m.uniforms, w=r.getRenderTarget()?.width;
      const key=u.uHistory?'taa':u.uLens?'occlusion':u.tScene?'final':u.th?'down'+w:u.at?'rays':u.k?'up'+w:'meter';
      if(!stages.includes(key)) stages.push(key);
      if(stages.indexOf(key)<=limit) direct.call(r,cam,root,g,m,o,part);
    };
    replay();
    const post={};
    prev=0;
    for(limit=0;limit<stages.length;limit++){
      const v=time(replay,12);
      post[stages[limit]]=v-prev;prev=v;
    }
    result.post={ms:prev,stages:post};
    r.render=render; r.renderBufferDirect=direct;
    replay();
    result.error=gl.getError();
  }
  return JSON.parse(JSON.stringify(result,(k,v)=>typeof v==='number'?+v.toFixed(3):v));
}
const [root='shots/b', name='south', out='shots/cost/'+name, ...flags]=process.argv.slice(2);
if (name.includes(',')||name==='all') throw Error('每次只测一个机位');
mkdirSync(out,{recursive:true});
const file=join(out,'profile.js');
writeFileSync(file,`(${profile})(${flags.includes('depth')},${flags.includes('cpu')},${flags.includes('fast')},${HalfFloatType})`);
const run=spawnSync(process.execPath,['tools/gpu-look.mjs',root,out,name,'eval='+file],{stdio:'inherit'});
process.exitCode=run.status??1;
