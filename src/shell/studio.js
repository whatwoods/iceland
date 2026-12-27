// 赏车室。背景、边灯、地面都在同一坐标系，车内转头时仍能看见同一面墙。
import * as T from 'three';
import { showReflection } from '../world/rear-mirror.js';
import { at as points, line, trace } from '../ring-chart.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

const floorSurface = {
  ...Reflector.ReflectorShader,
  vertexShader: Reflector.ReflectorShader.vertexShader
    .replace('void main()', 'varying vec2 p; void main()')
    .replace('vUv =', 'p=position.xy; vUv ='),
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec3 color;
    varying vec4 vUv;
    varying vec2 p;
    void main() {
      vec2 uv=vUv.xy/vUv.w;
      float r=length(p);
      float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00583))))-.5;
      float w=.004+smoothstep(1.,4.6,r)*.022;
      vec3 gloss=texture2D(tDiffuse,uv).rgb*.28;
      for (int i=1;i<5;i++){
        vec2 d=vec2(grain*w*.5,(float(i)+grain)*w);
        gloss+=.09*(texture2D(tDiffuse,uv+d).rgb+texture2D(tDiffuse,uv-d).rgb);
      }
      // 微磨砂地坪和洗墙灯。浅嵌色环在车影之外。
      float strip=1.-smoothstep(.0,.018+fwidth(r),abs(r-3.95));
      float glow=pow(smoothstep(6.,14.,p.y),2.);
      vec3 base=vec3(.068,.079,.097)*(.26+.74*(1.-smoothstep(1.,10.,r))+.52*glow);
      base+=.24*strip*color+.012*grain;
      gl_FragColor=vec4(base+gloss*(.17-.1*smoothstep(2.,5.,r)),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

// 同一座展厅的夜间模式。照明带贴合圆墙轮廓，开关只切换颜色和光强，不重建反射探头。
function nightWall(canvas) {
  const g=canvas.getContext('2d');
  const W=canvas.width,H=canvas.height;
  const sky=g.createLinearGradient(0,40,0,H);
  sky.addColorStop(0,'#07101f');
  sky.addColorStop(.6,'#132139');
  sky.addColorStop(.9,'#342e44');
  sky.addColorStop(1,'#101821');
  g.fillStyle=sky; g.fillRect(0,0,W,H);
  let seed=1857;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<1330;i++){
    g.fillStyle='rgba(192,224,255,'+(.21+.7*rand())+')';
    const s=rand()>.85?1.45:1;
    g.fillRect(rand()*W,rand()*418,s,s);
  }
  g.globalCompositeOperation='lighter';
  const tau=2*Math.PI;
  for(const [phase,h,color] of [[.3,328,'69,192,151'],[2.2,259,'91,112,213'],[5.65,350,'56,153,179']]) {
    for(let x=0;x<W;x++){
      const t=x/W*tau;
      const u=t+Math.sin(2*t+phase)*.41+Math.sin(7*t+phase)*.19;
      const base=h+42*Math.sin(4*u+phase)+23*Math.sin(t+phase);
      const k=.42+.32*Math.sin(t*5+phase)+.22*rand();
      const g1=g.createLinearGradient(x,base-117,x,base+26);
      g1.addColorStop(0,'rgba('+color+',0)');
      g1.addColorStop(.67,'rgba('+color+','+(.15*k)+')');
      g1.addColorStop(.82,'rgba('+color+','+(.74*k)+')');
      g1.addColorStop(1,'rgba('+color+',0)');
      g.fillStyle=g1;g.fillRect(x,base-117,1,144);
    }
  }
  g.globalCompositeOperation='source-over';
  for(let i=0;i<3;i++){
    const offset=[351,381,416][i];
    g.fillStyle=['#142439','#111c2c','#0b101d'][i];
    g.beginPath(); g.moveTo(0,H);
    let last=0;
    for(let x=0;x<=W;x+=2) {
      const a=tau*x/W,t=a+.41*i;
      last=.78*last+(rand()-.5)*3;
      const z=38*Math.cos(t*3)+17*Math.sin(6*t)+12*Math.cos(17*t)+last;
      g.lineTo(x,offset+z*(1-i*.25));
    }
    g.lineTo(W,H);g.fill();
  }
  for(let x=0;x<W;x+=256){
    g.fillStyle='#070d18';g.fillRect(x,0,5,H);
    g.fillStyle='#72869c';g.fillRect(x+5,0,1,H);
    g.fillStyle='#4aa798';g.fillRect(x+6,454,250,2);
    g.fillStyle='#a2f8f6';g.fillRect(x+12,455,239,1.5);
    g.fillStyle='#080a10';g.fillRect(x,471,256,41);
  }
}
function ceiling() {
  // 车内环顾能看见上方灯箱。透过天幕时不要出现黑洞。
  const image=document.createElement('canvas');
  image.width=image.height=512;
  const c=image.getContext('2d');
  const glow=c.createRadialGradient(256,256,18,256,256,252);
  glow.addColorStop(0,'#8493a0');glow.addColorStop(.7,'#293541');glow.addColorStop(1,'#0c1118');
  c.fillStyle=glow;c.fillRect(0,0,512,512);
  for(let i=0;i<4;i++){
    c.beginPath();c.arc(256,256,96+41*i,0,Math.PI*2);c.lineWidth=i%2?3:6;
    c.strokeStyle=i%2?'#6d8797':'#f4ffff';c.stroke();
  }
  const map=new T.CanvasTexture(image);map.colorSpace=T.SRGBColorSpace;
  const disk=new T.Mesh(new T.CircleGeometry(15.1,64),new T.MeshBasicMaterial({map}));
  disk.position.y=13.96;disk.rotation.x=Math.PI*.5;
  return disk;
}

function wallMap(night=false) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048; canvas.height = 512;
  const c = canvas.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#0e1016');
  g.addColorStop(.55, '#191e28');
  g.addColorStop(.86, '#495364');
  g.addColorStop(1, '#171c25');
  c.fillStyle = g; c.fillRect(0,0,2048,512);
  for (let x = 0; x < 2048; x += 256) {
    const lamp = c.createRadialGradient(x+128, 413, 0, x+128, 413, 120);
    lamp.addColorStop(0,'rgba(202,226,255,.16)');
    lamp.addColorStop(1,'rgba(202,226,255,0)');
    c.fillStyle = lamp; c.fillRect(x,240,256,272);
    c.fillStyle = '#111821'; c.fillRect(x,0,2,512);
    c.fillStyle = '#d9eaff'; c.fillRect(x+3,471,250,2);
    c.fillStyle = '#080b0f'; c.fillRect(x,505,256,7);
    if (x%512 === 0) {
      c.lineWidth = 1.35; c.strokeStyle = '#9ba8b4';
      c.strokeRect(x+117,360,22,21);
      c.textAlign='center'; c.fillStyle = '#bac5d0'; c.font='italic 900 18px sans-serif';
      c.fillText('1', x+128, 377);
    }
  }
  if (night) nightWall(canvas);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.wrapS = T.RepeatWrapping;
  map.repeat.x = -2;
  return map;
}

export function studio(renderer, scene) {
  const hall = new T.Group(), key = new T.DirectionalLight(0xc6deff, 2.35);
  key.position.set(3, 4.2, -5);
  const wall = new T.Mesh(new T.CylinderGeometry(15,15,14,96,1,true), new T.MeshBasicMaterial({ side:T.BackSide, map:wallMap() }));
  const day = wall.material.map, roof=ceiling();
  let sky, dark=false;
  wall.position.y = 7;
  // 没有浮点颜色附件的手机使用同色哑光地坪。
  const plane = new T.PlaneGeometry(32,32);
  const floor = renderer.extensions.has('EXT_color_buffer_float')
    ? new Reflector(plane,{ textureWidth:512, textureHeight:256, multisample:0, clipBias:.001, shader:floorSurface })
    : new T.Mesh(plane,new T.MeshStandardMaterial({ color:0x40454e, roughness:.62 }));
  floor.rotation.x = -Math.PI/2;
  floor.position.y = -.005;
  hall.add(wall, floor, key, roof);
  scene.add(hall);
  const sun = new T.DataTexture(new Uint8Array([255,255,255,255]),1,1);
  sun.needsUpdate = true;
  const climate = { u: { daylight:{ value:1 }, sunVisibilityMap:{ value:sun }, sunVisibilityGrid:{ value:new T.Vector4() } } };
  const board = document.createElement('canvas');
  board.width = board.height = 192;
  const g = board.getContext('2d');
  g.fillStyle = '#13232c'; g.fillRect(0,0,192,192);
  const dot = ([x,y])=>[.34*x-44,.34*y-9];
  g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = '#ffcb40';
  trace(g,line.map(dot)); g.stroke();
  g.fillStyle = '#fff';
  for (const p of points) {g.beginPath(); g.arc(...dot(p),4,0,7);g.fill();}
  g.textAlign = 'center'; g.font = 'italic bold 24px sans-serif';
  g.fillText('01',96,94);
  g.strokeRect(73,70,46,32);
  // 车与展厅静止，镜面只在进入驾驶位时取一次。专用第七层不能把座舱画回镜子。
  const mirrorTarget = new T.WebGLRenderTarget(288,60);
  const mirrorCam = new T.PerspectiveCamera(24, 4.8, .1, 36);
  mirrorCam.layers.set(7);
  wall.layers.enable(7);
  const mat = new T.Mesh(new T.PlaneGeometry(32,32), new T.MeshBasicMaterial({color:0x434954}));
  mat.rotation.x = -Math.PI/2; mat.position.y = -.006;
  mat.layers.enable(7);
  hall.add(mat);
  return {
    climate,
    settle(cab, y) {
      cab.navigate?.(board,{speed:0,heading:0},performance.now(),true,false);
      if (!cab.mirrors.length) return;
      mirrorCam.position.set(0,y,0);
      const old = renderer.getRenderTarget();
      renderer.setRenderTarget(mirrorTarget);
      try { renderer.render(scene,mirrorCam); }
      finally { renderer.setRenderTarget(old); }
      for (const glass of cab.mirrors) showReflection(glass,mirrorTarget.texture);
    },
    contrast(night) {
      dark=night;
      if(dark && !sky)sky=wallMap(true);
      wall.material.map=dark?sky:day;
      key.color.setHex(dark?0x90ebff:0xc6deff);
      key.intensity=dark?2.15:2.35;
      roof.material.color.setHex(dark?0x738594:0xffffff);
      climate.u.daylight.value=dark?.16:1;
    },
    light(on, seated, accent) {
      hall.visible = on;
      if (floor.isReflector && accent) floor.material.uniforms.color.value.set(accent);
      scene.background = on ? new T.Color(0x12161e) : null;
      scene.environmentIntensity = on ? dark ? .35 : seated ? 1 : .85 : 1;
      renderer.toneMappingExposure = on&&dark?(seated?1.06:.94):seated?1.22:1.05;
      floor.visible = !seated;
      mat.visible = seated;
    },
    dispose() {
      scene.remove(hall);
      wall.geometry.dispose(); day.dispose(); sky?.dispose(); wall.material.dispose();
      roof.geometry.dispose(); roof.material.map.dispose(); roof.material.dispose();
      plane.dispose(); sun.dispose(); mirrorTarget.dispose();
      mat.geometry.dispose(); mat.material.dispose();
      if (floor.isReflector) floor.dispose();
      else floor.material.dispose();
    },
  };
}
