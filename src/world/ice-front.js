(() => {
'use strict';
// OSM 798963168 是湖和冰川共同的边，u 轴沿冰崖向东北，v 朝湖心。
// 两侧接回 1013218017 和 1019483167。单位米，相对 (632800,403200)。
const edge = [[-2250,-460],[-1775,-29],[-1575,162],[-1464,-74],[-1391,-258],[-1187,-245],
  [-950,-201],[-792,-153],[-551,-304],[-297,-419],[355,-416],[635,-405],[1047,-163],
  [1350,-134],[1519,-22],[2011,-86],[2250,-43]];
const rows = [-24,-4,0,2,5,12,21,34,49,67,90,119,154,197,252,323,415,531,680,860,1100,1420];
const columns=601, pitch=7.5;
function smooth(a,b,x) {
  const f=Math.min(1,Math.max(0,(x-a)/(b-a)));
  return f*f*(3-2*f);
}

function* tongue(T,geo,noise) {
  const positions=[], relief=[], indices=[], front=new Float32Array(columns);
  for(let i=0,j=1;i<columns;i++){
    const u=i*pitch-2250;
    while(edge[j][0]<u)j++;
    const [a,b]=edge[j-1],[c,d]=edge[j];
    front[i]=b+(d-b)*(u-a)/(c-a)+13*(noise(i,1)-.5)+9*Math.sin(.034*u)+4*Math.sin(.013*u);
  }
  for(let j=0;j<rows.length;j++){
    const r=rows[j];
    for(let i=0;i<columns;i++){
      const u=i*pitch-2250, v=front[i]-r;
      const x=u*.8+v*.6,y=u*.6-v*.8;
      const dem=geo.coarseHeight(x+632800,y+403200);
      // 崩口沿纵向裂隙塌落，尖齿保留到后面两三道冰脊。
      const groove=Math.abs(Math.sin(.061*u+.012*r+1.2*Math.sin(.018*u+.031*r)+.8*noise(i,j)));
      const split=(1-smooth(.02,.26,groove))*(.4+.6*noise(i,7));
      const shard=11*Math.sin(.026*u+.056*r)+6*Math.sin(.052*u-.062*r)+25*(noise(i,4)-.5);
      const top=64+12*Math.sin(u*.008)+shard*(1-smooth(45,350,r))+.095*r
        +10*(noise(i,j)-.5)-split*34;
      const lip=smooth(-3,7+6*noise(i,4),r);
      const back=smooth(85,672,r+55*Math.sin(.011*u+.003*r));
      const side=smooth(1510,2210,Math.abs(u));
      const h=top*lip-9*(1-lip);
      // 压低旧冰面处的过渡带结束前，冰盖要越过原来的山脊。
      const ridge=dem+12+noise(i,j)*11+9*Math.sin(.016*u+.023*r);
      const z=h+(ridge-h)*back;
      const cap=z+(dem-15-z)*side-55*smooth(810,1420,r);
      positions.push(x,cap,-y);
      relief.push(u,r,split);
      if(i&&j){
        const k=i+j*columns;
        indices.push(k-columns-1,k-columns,k-1,k-1,k-columns,k);
      }
      if(!(i%128))yield;
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('relief',new T.Float32BufferAttribute(relief,3));
  const heights=geometry.attributes.position.array;
  function surface(u,v) {
    const t=(u+2250)/pitch,i=Math.floor(t);
    if(i<0||i>=columns-1)return -Infinity;
    const x=t-i,depth=front[i]*(1-x)+front[i+1]*x-v;
    if(depth<rows[0]||depth>rows[rows.length-1])return -Infinity;
    let j=0;
    while(rows[j+1]<depth)j++;
    const y=(depth-rows[j])/(rows[j+1]-rows[j]);
    // 同一对角线两侧分别取渲染三角面的重心坐标。
    const k=(i+j*columns)*3+1,e=k+3,n=k+columns*3;
    return x+y<1 ? heights[k]*(1-x-y)+heights[e]*x+heights[n]*y
      : heights[n+3]*(x+y-1)+heights[e]*(1-y)+heights[n]*(1-x);
  }
  return {geometry,surface};
}

const vertexShader=`
attribute vec3 relief;
varying vec3 p,q,site;
void main(){
  p=(modelMatrix*vec4(position,1.)).xyz;
  q=relief;site=position;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const fragment=`
varying vec3 p,q,site;
void main(){
  vec3 n=normalize(cross(dFdx(p),dFdy(p)));
  vec3 v=p-cameraPosition;
  vec2 uv=vec2(q.x,q.y+site.y*.8);
  vec4 cracks=texture2D(field,uv*vec2(.093,.012));
  vec4 blocks=texture2D(field,uv*.021);
  vec4 grain=texture2D(field,uv*.37);
  float vein=q.x+q.y*.21+32.*sin(q.y*.004+q.x*.007)+24.*(blocks.g-.5);
  float ash=texture2D(field,vec2(vein*.005,q.y*.0011)).a;
  float moraine=smoothstep(.43,.72,ash+.13*(grain.r-.5)+.13*sin(.022*vein));
  // 接续上游两条纵碛，近崩口处分叉变窄。
  float stream=q.x+51.*sin(.004*q.y)+74.*(blocks.g-.5)+23.*(grain.r-.5);
  float width=40.+.13*max(0.,q.y);
  float mainVein=1.-smoothstep(.37*width,width,abs(stream-125.-.07*q.y));
  float westVein=1.-smoothstep(16.,62.,abs(stream+1420.+.29*q.y));
  moraine=max(moraine,max(mainVein,westVein)*(.81+.19*cracks.g));
  float seam=smoothstep(.48,.92,q.z+.67*(cracks.r-.4)+.18*(blocks.g-.4));
  float face=1.-smoothstep(4.,28.,q.y);
  vec3 blue=mix(vec3(.19,.43,.56),vec3(.51,.72,.78),smoothstep(-3.,49.,p.y));
  vec3 ice=mix(vec3(.74,.82,.84),blue,max(.21,face));
  ice=mix(ice,vec3(.13,.28,.34),seam*.95);
  ice=mix(ice,vec3(.16,.175,.18),moraine*(.81-.48*winter)*(1.-.47*face));
  ice*=(.70+.3*blocks.r+.23*grain.a+.11*cracks.a)*(1.-.2*smoothstep(90.,850.,q.y));
  vec3 lit=illuminate(ice,.26+.74*max(0.,dot(n,sun)),localSunlight(p));
  gl_FragColor=vec4(emitColor(haze(lit,normalize(v),length(v),p.y)),1.);
}`;

document.currentScript.createPlace = async function({T,scene,ground,uniforms,lighting,noise,readMap},url) {
  const geo=ground.geo;
  const {geometry,surface}=await geo.jobs.add(tongue(T,geo,noise),1,'calving');
  const mask=await readMap(url);
  function sample(x,y,base,query) {
    const dx=x-632800,dy=y-403200;
    if(Math.abs(dx)>4800||Math.abs(dy)>4800)return base;
    const u=dx*.8+dy*.6,v=dx*.6-dy*.8;
    const cut=mask((u+2560)*.1,(v+1600)*.1)/255;
    const ice=surface(u,v);
    if(query)return ice>0&&ice>geo.coarseHeight(x,y)*(1-cut) ? 2 : cut>.99 ? 1 : undefined;
    return Math.max(ice,base*(1-cut));
  }
  let mesh;
  return {
    install(){
      mesh=new T.Mesh(geometry,new T.ShaderMaterial({
        uniforms,vertexShader,fragmentShader:lighting+fragment,side:T.DoubleSide,
      }));
      mesh.layers.enable(3);
      scene.add(mesh);
      geo.fine.upload();
      uniforms.iceBed.value=true;
    },
    height(x,y,h,noise){return sample(x,y,h+noise,false);},
    iceDepth(x,y){
      const kind=sample(x,y,undefined,true);
      return kind===2 ? 0 : kind===1 ? 1.55 : undefined;
    },
    type(x,y){return sample(x,y,undefined,true);},
    update(x,y,ox,oy){mesh.position.set(632800-ox,0,oy-403200);},
    dispose(){
      uniforms.iceBed.value=false;
      scene.remove(mesh);
      geometry.dispose();
      mesh.material.dispose();
    }
  };
};
})();
