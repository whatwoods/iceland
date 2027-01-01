(() => {
'use strict';
// 田界按整米保存在 32 km 分区中。只在相邻分区变动时取新文件。
function* decode(buffer, tile, rows) {
  const view = new DataView(buffer), cx=400000+32000*(tile%5), cy=336000+32000*Math.floor(tile/5);
  for(let i=0;i<buffer.byteLength;){
    const n=view.getUint16(i,true), kind=view.getUint8(i+2), axis=view.getUint8(i+3), cut=view.getUint8(i+4);
    i+=5;
    const path=new Path2D();
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for(let j=0;j<n;j++,i+=4){
      const x=cx+view.getInt16(i,true), y=cy+view.getInt16(i+2,true);
      if(j)path.lineTo(x,y);else path.moveTo(x,y);
      left=Math.min(left,x);right=Math.max(right,x);
      top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
    const color=kind===3?'black':`rgb(${cut},${axis},${kind?144:72})`;
    rows.push({left,right,top,bottom,path,color,kind,axis,cut});
    if(!(rows.length%64))yield;
  }
}

function chart(T,size,step) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  const map=new T.CanvasTexture(canvas);
  map.flipY=map.generateMipmaps=false;
  map.minFilter=map.magFilter=T.LinearFilter;
  const span=step*size, shift=span/4;
  let left,top,data;
  return {
    map,
    draw(x,y,tiles,origin,dirty) {
      const a=Math.round(x/shift)*shift-span/2, b=Math.round(y/shift)*shift-span/2;
      if(!dirty&&left===a&&top===b)return;
      left=a;top=b;
      ctx.resetTransform();
      ctx.clearRect(0,0,size,size);
      ctx.setTransform(1/step,0,0,1/step,-a/step,-b/step);
      const visible=[[],[],[]];
      for(const rows of tiles.values()) for(const f of rows){
        if(f.right<a || f.left>a+span || f.bottom<b || f.top>b+span)continue;
        visible[f.kind===3?1:f.kind].push(f);
      }
      // 红为留茬、绿为方向、蓝区分推测/实测和沟底。实际沟渠压在地界上。
      for(const row of visible)for(const f of row){
        if(f.kind!==2){
          ctx.fillStyle=f.color;
          ctx.fill(f.path);
        }
        if(f.kind===3)continue;
        ctx.strokeStyle=f.kind===2?'rgb(0,0,255)':'rgb(0,0,205)';
        ctx.lineWidth=f.kind===2?4.8:f.kind===1?2.7:2.1;
        ctx.stroke(f.path);
      }
      if(step<2)data=ctx.getImageData(0,0,size,size).data;
      origin.set(left,top);
      map.needsUpdate=true;
      return true;
    },
    cut(x,y,channel=0) {
      const u=Math.floor((x-left)/step),v=Math.floor((y-top)/step);
      if(!data||u<0||v<0||u>=size||v>=size)return;
      const k=(u+size*v)*4;
      if(data[k+2]>32)return data[k+channel]/255;
    }
  };
}

document.currentScript.createPlace = function({T,ground,uniforms,houses,raced}, urls) {
  const geo=ground.geo, tiles=new Map();
  const near=chart(T,1024,1.5), far=chart(T,1536,12);
  let live=true, dirty=false, last='';
  // 收割后的裹膜草捆借用农舍的模型和碰撞，实测田界与推算地块共用同一张割茬图。
  const stacks=[];
  function gather(x,y) {
    stacks.length=0;
    const cx=Math.floor(x/105), cy=Math.floor(y/105);
    for(let i=cx-6;i<=cx+6;i++)for(let j=cy-6;j<=cy+6;j++){
      const seed=Math.imul(i,73856093)^Math.imul(j,19349663);
      const a=i*105+18+(seed&63), b=j*105+18+((seed>>>6)&63);
      if(!(near.cut(a,b)>.49) || (seed&3)===0)continue;
      const type=geo.cellType(a,b);
      if((type!==6 && type!==7) || geo.coarseHeight(a,b)>74 || ground.roads.nearest(a,b,14))continue;
      const h=geo.coarseHeight(a,b);
      if(Math.abs(geo.coarseHeight(a+20,b)-h)+Math.abs(geo.coarseHeight(a,b+20)-h)>1.9)continue;
      if(raced(a,b,4) || !houses(a,b,32).next().done)continue;
      const w=(2+(seed>>>12)%4)*1.36;
      stacks.push([a,b,w,1.36,near.cut(a,b,1)*Math.PI,w*1.36,a+b,14,0,0]);
    }
  }
  function load(id) {
    const key=Symbol('hay-'+id), rows=[];
    tiles.set(id,rows);
    geo.pending.add(key);
    fetch(urls[id]).then(response=>{
      if(!response.ok)throw Error(response.statusText);
      return response.arrayBuffer();
    }).then(buffer=>live&&tiles.get(id)===rows&&ground.jobs.add(decode(buffer,id,rows),2,'fields')).then(()=>{
      if(!live||tiles.get(id)!==rows)return;
      dirty=true;
    }).catch(error=>{geo.failed.set(urls[id],error.message);console.error(error);})
      .finally(()=>geo.pending.delete(key));
  }
  return {
    install(){
      uniforms.hayNear.value=near.map;
      uniforms.hayFar.value=far.map;
    },
    update(x,y) {
      const key=Math.floor(x/512)+Math.floor(y/512)*2048;
      if(key!==last){
        last=key;
        for(const [name] of Object.entries(urls)){
          const i=Number(name), dx=x-400000-32000*(i%5), dy=y-336000-32000*Math.floor(i/5);
          if(Math.max(Math.abs(dx),Math.abs(dy))<30000){
            if(!tiles.has(i))load(i);
          }else tiles.delete(i);
        }
      }
      if(near.draw(x,y,tiles,uniforms.hayOrigin.value,dirty))gather(x,y);
      far.draw(x,y,tiles,uniforms.hayWide.value,dirty);
      if(dirty){
        dirty=false;
        geo.version++;
      }
    },
    *bales(x,y,r){
      for(const row of stacks)if(Math.abs(row[0]-x)<=r && Math.abs(row[1]-y)<=r)yield row;
    },
    cut: near.cut,
    type(x,y){
      if(near.cut(x,y)!==undefined && geo.cellType(x,y)===6 && geo.coarseHeight(x,y)<95)return 7;
    },
    dispose(){
      live=false;
      tiles.clear();
      near.map.dispose();far.map.dispose();
      uniforms.hayNear.value=uniforms.hayFar.value=null;
      uniforms.hayOrigin.value.set(0,0);
    }
  };
};
})();
