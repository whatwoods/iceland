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
  // 每块独立取走向和断裂宽度，缺口穿过几层平台。网格横向间距只供插值。
  const slabs=[];
  for(let i=0,j=1,start=0,end=0;i<columns;i++){
    const u=i*pitch-2250;
    while(edge[j][0]<u)j++;
    const [a,b]=edge[j-1],[c,d]=edge[j];
    if(i===end){
      start=end;
      end+=3+Math.floor(21*noise(start,43)**1.4);
    }
    const t=(i-start)/(end-start);
    const fall=noise(start,19)>.69;
    const inset=fall?50+45*noise(start,3):22*noise(start,13);
    const lean=(noise(start,7)-.5)*.63;
    front[i]=b+(d-b)*(u-a)/(c-a)+lean*(t-.5)*(end-start)*pitch-inset
      +13*Math.sin(u*.017)+3*(noise(i,1)-.5);
    slabs.push({start,t,fall,lean,span:(end-start)*pitch});
  }
  for(let j=0;j<rows.length;j++){
    const r=rows[j];
    for(let i=0;i<columns;i++){
      const u=i*pitch-2250, v=front[i]-r;
      const x=u*.8+v*.6,y=u*.6-v*.8;
      const dem=geo.coarseHeight(x+632800,y+403200);
      const {start,t,fall,lean,span}=slabs[i];
      const phase=t+r*lean/span+.09*Math.sin(r*.075+.009*u);
      const fracture=Math.abs(phase-Math.round(phase))*span;
      const split=(1-smooth(2,9+12*noise(start,23),fracture))*(.5+.5*noise(start,11));
      const chip=8*Math.sin(.053*u-.032*r)+12*(noise(i,j)-.5);
      const crown=(fall?7:38)+55*noise(start,32)+lean*(t-.5)*70;
      const top=68+.095*r+(crown-68+chip-split*39)*(1-smooth(42,225,r))
        +10*Math.sin(.008*u+.02*r)+7*(noise(i,j)-.5);
      const rake=5+noise(start,81)*28+(fall?42:0);
      const lip=smooth(-5,Math.max(3,rake+lean*t*22)+12*split,r);
      const back=smooth(85,672,r+55*Math.sin(.011*u+.003*r));
      const side=smooth(1510,2210,Math.abs(u));
      const h=Math.max(4,top)*lip-9*(1-lip);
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
  // 脱离冰壁的浮冰只在深水区。围绕崩塌段成簇分布，顶面和侧面各自倾斜。
  for(let k=0;k<1850;k++){
    const i=107+Math.floor(noise(k,54)*386);
    const u=i*pitch-2250+7*noise(k,94);
    const v=Math.max(front[i],front[i+1])+25+(slabs[i].fall?430:210)*noise(k,53)**1.8;
    const radius=1+noise(k,22)**4*(slabs[i].fall?18:9);
    const apex=radius*(.25+.76*noise(k,38)),base=positions.length/3;
    for(let l=0;l<2;l++)for(let m=0;m<5;m++){
      const angle=1.256637*m+noise(k,31)*5;
      const size=radius*(.74+.5*noise(k,m+40))*(l ? .62 : 1);
      const x=u+Math.cos(angle)*size,y=v+Math.sin(angle)*size*.83;
      positions.push(.8*x+.6*y,l?apex*(.35+.7*noise(k,m+11)):-2,.8*y-.6*x);
      relief.push(x,y,-1);
      if(l){
        const a=base+m,b=base+(m+1)%5;
        indices.push(a,b,a+5,a+5,b,b+5);
        if(m>0&&m<4)indices.push(base+5,a+5,b+5);
      }
    }
    if(k%100===0)yield;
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
  // 断面剖面占冰床图下方三行，存岸线、崖高和朝向明暗。
  const profile=new Uint8Array(columns*3);
  for(let i=0;i<columns;i++){
    let peak=0;
    for(let j=4;j<=10;j++)peak=Math.max(peak,heights[(i+j*columns)*3+1]);
    profile[i]=Math.round((front[i]+720)/4);
    profile[i+columns]=Math.round(peak*1.5);
    profile[i+2*columns]=Math.round(255*(.45+slabs[i].lean+.16*noise(i,32)));
  }
  return {geometry,surface,profile};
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
  // 深缺口两侧的网格行相同，用朝湖的实际距离给侧壁展开纹理。
  float depth=dot(site.xz,vec2(.6,.8));
  vec2 uv=vec2(q.x+.43*site.y+.49*depth,.25*q.y-.75*depth+site.y*.83);
  vec4 cracks=texture2D(field,uv*vec2(.093,.012));
  vec4 blocks=texture2D(field,uv*.021);
  vec4 grain=texture2D(field,uv*.37);
  float vein=q.x-.21*depth+32.*sin(q.y*.004+q.x*.007)+18.*(blocks.r-.5);
  float ash=texture2D(field,vec2(vein*.005,uv.y*.0011)).a;
  float moraine=smoothstep(.49,.81,ash+.14*(grain.r-.5)+.13*sin(.022*vein));
  // 接续上游两条纵碛，近崩口处分叉变窄。
  float stream=q.x+51.*sin(.004*q.y)+74.*(blocks.r-.5)+23.*(grain.r-.5);
  float width=40.+.13*max(0.,q.y);
  float mainVein=1.-smoothstep(.37*width,width,abs(stream-125.-.07*q.y));
  float westVein=1.-smoothstep(16.,62.,abs(stream+1420.+.29*q.y));
  moraine=max(moraine,max(mainVein,westVein)*(.81+.19*cracks.a));
  float seam=smoothstep(.48,.92,q.z+.67*(cracks.r-.4)+.18*(blocks.r-.4));
  float face=(1.-smoothstep(.23,.87,abs(n.y)))*(1.-smoothstep(20.,96.,q.y));
  face*=smoothstep(.43,.82,blocks.r+.16*cracks.a);
  vec3 blue=mix(vec3(.19,.43,.56),vec3(.51,.72,.78),smoothstep(-3.,49.,p.y));
  vec3 ice=mix(vec3(.77,.79,.785),blue,face);
  ice=mix(ice,vec3(.13,.28,.34),seam*.95);
  float band=texture2D(field,vec2(uv.x*.008,(site.y+.053*depth+.031*q.x+6.*blocks.r)*.21)).a;
  ice=mix(ice,vec3(.16,.175,.18),moraine*(.81-.48*winter)*(1.-.47*face));
  ice*=1.+(.09+.18*face)*(band-.5);
  ice*=(.70+.3*blocks.r+.23*grain.a+.11*cracks.a)*(1.-.2*smoothstep(90.,850.,q.y));
  if(q.z<0.)ice=mix(blue,vec3(.82,.85,.85),.3+.6*abs(n.y));
  vec3 lit=illuminate(ice,.43+.57*max(0.,dot(n,sun)),localSunlight(p));
  gl_FragColor=vec4(emitColor(haze(lit,normalize(v),length(v),p.y)),1.);
}`;

document.currentScript.createPlace = async function({T,scene,ground,uniforms,lighting,noise,readMap},url) {
  const geo=ground.geo;
  const {geometry,surface,profile}=await geo.jobs.add(tongue(T,geo,noise),1,'calving');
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
      for(let i=0;i<3;i++)geo.fine.places.set(profile.subarray(i*columns,(i+1)*columns),(512+i)*geo.w+1024);
      geo.fine.copy(5,1024,512,columns,3);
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
