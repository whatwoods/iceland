// node tools/long-frames.mjs shots/b shots/run [kef,airport,highland,rain,city,jokul,south] [秒]
// 每次只占用一个机位。rows.json 保存逐帧数据，时间为 ms，上传量为字节。
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

async function measure(seconds) {
  const g = window.__g, r = g.renderer, gl = r.getContext();
  const frames = [], seen = new Set(), originals = {}, direct = r.renderBufferDirect;
  const initial = g.stats();
  let version, installed, f, last, jobs, previous = initial;
  const round = x => Math.round(x * 100) / 100;
  function hook(name, count) {
    const fn = originals[name] = gl[name];
    gl[name] = function(...args) {
      if (f) count(...args);
      return fn.apply(gl, args);
    };
  }
  for (const dim of [2,3]) for (const sub of [true,false]) {
    hook('tex' + (sub ? 'Sub' : '') + 'Image' + dim + 'D', (...a) => {
      const index = sub ? 2 + dim : 3;
      const format = a.at(-3), type = a.at(-2), img = a.at(-1);
      if (!sub && img === null) return;
      const short = dim === 2 && a.length < 9;
      const w = short ? img.width : a[index], h = short ? img.height : a[index+1];
      const channels = [gl.RED,gl.RED_INTEGER,gl.DEPTH_COMPONENT].includes(format) ? 1 : format === gl.RG ? 2 : format === gl.RGB ? 3 : 4;
      const bytes = w*h*(dim === 3 ? a[index+2] : 1)*channels*(type === gl.UNSIGNED_BYTE ? 1 : type === gl.FLOAT ? 4 : 2);
      f.texture += bytes;
      if (bytes >= 16384) (f.maps ||= []).push([dim === 3 ? a[4] : -1,w,h,bytes]);
    });
  }
  for (const name of ['bufferData','bufferSubData']) hook(name, (...a) => {
    const i = name === 'bufferData' ? 1 : 2, src = a[i];
    if (src.byteLength) f.buffer += a[4] ? a[4]*src.BYTES_PER_ELEMENT : src.byteLength - (a[3] || 0)*src.BYTES_PER_ELEMENT;
  });
  hook('linkProgram', () => f.links++);
  r.renderBufferDirect = function(camera, scene, geometry, material, object, group) {
    const links = f?.links;
    const result = direct.call(this,camera,scene,geometry,material,object,group);
    if (f && (!seen.has(material.id) || links !== f.links)) {
      const draw = [material.id,material.name || material.type,r.properties.get(material).currentProgram?.id,
        camera.layers.mask,Object.keys(geometry.attributes).join(','),{...material.defines},object.name];
      if (links !== f.links) (f.compiled ||= []).push(draw);
      if (!seen.has(material.id)) (f.first ||= []).push(draw);
      seen.add(material.id);
    }
    return result;
  };
  try {
    await new Promise(resolve => {
      g.traceFrame((key,value,geo) => {
        if (key === 'start') {
          if (f) {
            f.ms = round(value-f.start);
            f.wait = round(f.ms-(last-f.start));
            frames.push(f);
            if (value-frames[0].start >= seconds*1000) { resolve(); return; }
          }
          last = value;
          f = {start:value,cpu:{},texture:0,buffer:0,links:0};
        } else if (f) {
          const now = performance.now();
          f.cpu[key] = round((f.cpu[key] || 0) + now-last);
          last = now;
          if (key === 'jobs') {
            if (jobs) for (const k in value) if (value[k] !== jobs[k]) (f.jobs ||= {})[k] = round(value[k]-(jobs[k]||0));
            jobs = {...value};
            if (geo && (geo.version !== version || geo.fine.installed !== installed)) {
              version = geo.version; installed = geo.fine.installed;
              f.tiles = {version,installed,detail:[...geo.loaded],fine:[...geo.fine.slots].filter(k=>k>=0)};
            }
          }
          if (key === 'end') {
            const s = g.stats();
            for (const k of ['pendingTiles','verifiedPNGs','geometries','programs'])
              if (s[k] !== previous[k]) (f.changes ||= {})[k] = s[k];
            previous = s;
          }
        }
      });
      g.auto(true);
    });
  } finally {
    g.auto(false);
    g.traceFrame(null);
    Object.assign(gl, originals);
    r.renderBufferDirect = direct;
  }
  return {initial,final:g.stats(),frames};
}

const [root,out,list='kef,airport,highland,rain,city,jokul,south',seconds='20'] = process.argv.slice(2);
const views = JSON.parse(readFileSync(new URL('./gpu-views.json',import.meta.url)));
views.kef = [64.000646,-22.561465,45,14,'clear','summer','photo,1.65,45,0,-8','D'];
views.airport = [63.9978436,-22.6241443,91,14,'clear','summer','chase','D'];
for (const name of list.split(',')) {
  const dir = out+'/'+name, script = dir+'/measure.js';
  mkdirSync(dir,{recursive:true});
  writeFileSync(script,'('+measure+')('+Number(seconds)+')');
  const [lat,lon,heading,...rest] = views[name];
  const run = spawnSync(process.execPath,['tools/gpu-look.mjs',root,dir,'at='+[name,[lat,lon,heading],...rest].join('|'),'eval='+script],{stdio:['ignore','ignore','inherit']});
  if (run.status !== 0) process.exit(run.status ?? 1);
  const {frames,initial,final} = JSON.parse(readFileSync(dir+'/rows.json'))[0].eval;
  frames.sort((a,b)=>b.ms-a.ms);
  console.log(name, frames.length, (final.km-initial.km).toFixed(2), 'km', 'mean', (frames.reduce((s,f)=>s+f.ms,0)/frames.length).toFixed(2),
    'p99', frames[Math.floor(frames.length*.01)].ms, 'max', frames[0].ms, '>33',frames.filter(f=>f.ms>33).length,'peak texture',Math.max(...frames.map(f=>f.texture)));
  for (const f of frames.slice(0,5)) {
    if (f.ms <= 11) break;
    const [phase,cost] = Object.entries({...f.cpu,wait:f.wait}).sort((a,b)=>b[1]-a[1])[0];
    console.log(' ',f.ms,phase,cost,'ms',f.texture,'tex',f.buffer,'buf',f.compiled || f.first || f.jobs || '');
  }
}
