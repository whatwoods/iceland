import * as T from 'three';
import { SiteMesh, noise } from './site-mesh.js';
import { raced } from './rocks.js';
import { houses } from './settlement-data.js';
import { surface } from './rock-window.js';
import { airGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';

// 发行入口是单文件 IIFE。将无外部依赖的地点模块作为独立资源，进范围才请求。
// Node 的地形检查只构造网格，不经过 Vite 的资源管线。
const files = import.meta.env ? import.meta.glob([
  './keflavik.js','./keflavik.png','./hayfields.js','./hay-*.bin','./ice-front.js','./ice-bed.png',
], { eager:true, query:'?url&no-inline', import:'default' }) : {};
const tiles = {};
for (const [name,url] of Object.entries(files)) {
  const tile=name.match(/hay-(\d+)/);
  if (tile) tiles[tile[1]]=url;
}
const air = files['./keflavik.js'], ice = files['./ice-front.js'], fields = files['./hayfields.js'];
const graphics = {
  Mesh:T.Mesh, ShaderMaterial:T.ShaderMaterial, DoubleSide:T.DoubleSide,
  BufferGeometry:T.BufferGeometry, Float32BufferAttribute:T.Float32BufferAttribute,
  CanvasTexture:T.CanvasTexture, LinearFilter:T.LinearFilter,
};

// Toy 只收 ES2017 普通脚本，工厂挂在自己的 script 元素上，离开后没有全局引用。
function loadScript(url) {
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=url;
    script.onload=()=>{
      script.remove();
      resolve(script.createPlace);
    };
    script.onerror=()=>{
      script.remove();
      reject(Error('地点脚本加载失败 '+url));
    };
    document.head.append(script);
  });
}

// geoMaps 第六层 1024 列往右按地点复用。CPU 同样双线性读取。
async function readMap(geo,url,current) {
  const image = new Image();
  image.src=url;
  await image.decode();
  const canvas=document.createElement('canvas'), size=image.width;
  canvas.width=size;
  canvas.height=32;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const bytes=geo.fine.places, stride=geo.w;
  await geo.jobs.add((function*(){
    for(let j=0;j<size && current();j+=32) {
      ctx.drawImage(image,0,j,size,32,0,0,size,32);
      const rows=ctx.getImageData(0,0,size,32).data;
      for(let k=0,r=0;r<32;r++){
        const start=(j+r)*stride+1024;
        for(let i=0;i<size;i++,k+=4)bytes[start+i]=rows[k];
      }
      // 换区时旧地点已退出。边解码边上传，全部完成后再打开新地点。
      if ((j+32)%128===0) geo.fine.copy(5,1024,j-96,size,128);
      yield;
    }
  })(),2,'local-map');
  canvas.width=0;
  return (u,v)=>{
    if (u<0 || v<0 || u>=size-1 || v>=size-1) return 0;
    const i=Math.floor(u), j=Math.floor(v), k=j*stride+1024+i, p=u-i, q=v-j;
    return (1-q)*((1-p)*bytes[k]+p*bytes[k+1])+q*((1-p)*bytes[k+stride]+p*bytes[k+stride+1]);
  };
}

export function localPlaces(scene, ground, uniforms) {
  const geo=ground.geo;
  const context={ T:graphics, houses, raced, SiteMesh, noise, surface, scene, ground, uniforms, lighting:airGLSL+localSunlightGLSL };
  uniforms.atAirport={ value:false };
  uniforms.iceBed={ value:false };
  uniforms.hayOrigin={ value:new T.Vector2() };
  uniforms.hayWide={ value:new T.Vector2() };
  uniforms.hayNear={ value:null };
  uniforms.hayFar={ value:null };
  let wanted, active, request;
  async function enter(url,id) {
    const current=()=>id===request;
    geo.pending.add(id);
    try {
      const create=await loadScript(url);
      if (!current())return;
      const data=url===air ? files['./keflavik.png'] : url===ice ? files['./ice-bed.png'] : tiles;
      const place=await create({...context,readMap:src=>readMap(geo,src,current)},data);
      if(!current())return;
      active=geo.localPlace=place;
      place.install();
      geo.version++;
    } catch(error) {
      geo.failed.set(url,error.message);
      console.error(error);
    } finally { geo.pending.delete(id); }
  }
  return (x,y,ox,oy)=>{
    // 南岸田块最高只画到 135 米。上山稍晚卸载，以免在坡顶反复申请两张田地图。
    const url=Math.abs(x-322600)<11500 && Math.abs(y-391500)<11500 ? air
      : Math.abs(x-633000)<18500 && Math.abs(y-403000)<18500 ? ice
      : x>380000 && x<547000 && y>314000 && y<389000 &&
        geo.coarseHeight(x,y)<(wanted===fields?260:185) ? fields : null;
    if(wanted!==url){
      request=Symbol(url);
      wanted=url;
      if(active){
        active.dispose();
        active=geo.localPlace=null;
        geo.version++;
      }
      if(url)enter(url,request);
    }
    active?.update(x,y,ox,oy);
  };
}
