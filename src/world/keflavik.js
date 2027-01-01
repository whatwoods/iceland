(() => {
'use strict';
// 每条轴线从较小的跑道号指向另一端，坐标为 ISN93 米。
const axes = [[323432.94,389600.32,323610.68,392650.95], [321143.88,392024,324202.55,391848.36]];
const socks = [[323577,389961],[322719,392054],[321530,392129],[323640,391074]];

function equipment(SiteMesh, ground) {
  const mesh = new SiteMesh();
  function base(x,y) {
    return [x-323000,ground.height(x,y),392000-y];
  }
  for (const [a,b,c,d] of axes) {
    const length = Math.hypot(c-a,d-b), dx = (c-a)/length, dy = (d-b)/length;
    for (const side of [-1,1]) {
      for (let i=0; i<=52; ++i) {
        const x = a+(c-a)*i/52+side*dy*32, y = b+(d-b)*i/52-side*dx*32;
        const [u,h,v] = base(x,y);
        if (ground.geo.type(x,y)===8) continue;
        mesh.box(u,h-.3,v,.12,.85,.12,0xecaa27);
        mesh.box(u,h+.52,v,.23,.19,.23,0xfff5ca,1);
      }
      // 进近灯横排，避开场外公路。
      for (let i=1;i<=24;i++) {
        const s = side===1 ? length+i*30 : -i*30;
        const x = a+dx*s, y = b+dy*s;
        if (ground.roads.nearest(x,y,10) || ground.geo.type(x,y)===8) continue;
        const [u,h,v] = base(x,y), height = 1.8+i*.18;
        for (let k=0;k<4;k++) mesh.box(u,h-.5+k*(height+.5)/4,v,.22,(height+.5)/4,.22,k%2 ? 0xe83e14 : 0xece7d6);
        const count = i===10 || i===5 ? 10 : 2;
        mesh.box(u,h+height,v,Math.abs(dy)*count*1.2+.18,.15,Math.abs(dx)*count*1.2+.18,0x652d22);
        for (let j=-count;j<=count;j++)
          mesh.box(u+j*dy*.6,h+height+.14,v+j*dx*.6,.28,.23,.28,0xfff4c2,1);
      }
    }
  }
  for (const [x,y] of socks) {
    const [u,h,v] = base(x,y);
    for(let i=0;i<6;i++) mesh.box(u,h-.5+1.5*i,v,.16,1.5,.16,i%2 ? 0xf15b18 : 0xf6f0db);
    for(let i=0;i<5;i++) mesh.grid(12,2,(s,t)=>{
      const a = s*Math.PI*2, f=(t+i)*.2, r=.51-.31*f;
      return [u+3.5*f-.41*r*Math.sin(a), h+8.46+r*Math.cos(a), v+1.57*f+.91*r*Math.sin(a)];
    },i%2?0xfff7e4:0xff490b,2);
  }
  return mesh.geometry();
}

document.currentScript.createPlace = async function({T, SiteMesh, scene, ground, uniforms, lighting, readMap, surface}, url) {
  const geo=ground.geo, sample=await readMap(url);
  const depth=(x,y)=>sample((x-320400)*.4,(y-389200)*.4)/16-8;
  let mesh, version, revision;
  return {
    runways:true,
    install() {
      geo.fine.upload(5);
      uniforms.atAirport.value=true;
    },
    type(x,y) { if (depth(x,y)>=0) return 8; },
    clearGrass(x,y,step) { return depth(x,y)>-.58*step; },
    clearRocks(x,y,r) {
      // 距离图只存外侧八米。大苔丘再探四个侧边，避免外缘伸进铺装。
      if (depth(x,y)>-Math.min(7.99,2.55*r+1)) return true;
      if (r<2.7) return false;
      const d=1.8*r;
      return depth(x+d,y)>-7.99 || depth(x-d,y)>-7.99 ||
        depth(x,y+d)>-7.99 || depth(x,y-d)>-7.99;
    },
    height(x,y,h,noise) {
      const t=Math.max(0,Math.min(1,1+depth(x,y)/6));
      return h+noise*(1-t*t*(3-2*t));
    },
    update(x,y,ox,oy) {
      if (!mesh) {
        const material=new T.ShaderMaterial({
          uniforms, side:T.DoubleSide,
          vertexShader:`attribute vec3 color,surface;varying vec3 p,n,c;varying float lamp;uniform float wind,seconds;
            void main(){
              vec3 q=position;
              if(surface.z>1.5){
                float f=fract((position.y+position.x)*.01);
                q.y+=wind*.14*sin(6.*seconds+position.x*1.7+f);
                q.z+=wind*.18*sin(4.*seconds+position.x);
              }
              p=(modelMatrix*vec4(q,1.)).xyz;n=normal;c=color;lamp=float(surface.z==1.);
              gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
            }`,
          fragmentShader:lighting+`varying vec3 p,n,c;varying float lamp;
            void main(){
              vec3 v=p-cameraPosition;
              vec3 light=illuminate(c,.35+.65*max(0.,dot(normalize(n),sun)),localSunlight(p));
              light+=lamp*vec3(1.,.83,.54)*(1.1-.56*daylight);
              gl_FragColor=vec4(emitColor(haze(light,normalize(v),length(v),p.y)),1.);
            }`
        });
        mesh=new T.Mesh(equipment(SiteMesh,ground),material);
        scene.add(mesh);
        revision=surface(geo,320400,389000,4400);
        version=geo.version;
      }
      if(version!==geo.version) {
        version=geo.version;
        const key=surface(geo,320400,389000,4400);
        if(revision!==key){
          revision=key;
          mesh.geometry.dispose();
          mesh.geometry=equipment(SiteMesh,ground);
        }
      }
      mesh.position.set(323000-ox,0,oy-392000);
    },
    dispose() {
      uniforms.atAirport.value=false;
      if(mesh) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    }
  };
};
})();
