// node tools/lamp-check.mjs。车标、镀铬饰条不得随夜灯发白。以实际 WebGL 程序采样车头前 60 米光照。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { createRequire } from 'node:module';
import garage from '../src/generated/garage.js';
import { carGeometry } from '../src/fleet.js';
import { lampUniforms,lampGLSL } from '../src/world/lamps.js';
import { nightLights } from '../src/world/night-lights.js';
import { roadCars } from '../src/world/road-cars.js';
import { reverseLamp } from '../src/reverse-lamp.js';

function unpack(id) {
  const b=fs.readFileSync(new URL('../public/cars/'+id+'.bin',import.meta.url)), n=b.readUInt32LE(0);
  const it=carGeometry({id,...JSON.parse(b.subarray(4,n+4)),stream:b.subarray(n+4)});
  let q; do q=it.next(); while (!q.done);
  return q.value;
}
let active=0, dark=0, lit=0;
for (const [id, spec] of Object.entries(garage)) {
  const m=unpack(id);
  assert(m.geo.brake?.index.count>0,id+' 缺少刹车灯');
  for(const k of ['detail','lens']) {
    const a=m.geo[k]?.attributes;
    if (!a) continue;
    const {position:p,color:c,finish:f}=a;
    for(let i=0;i<p.count;i++) {
      if (p.getZ(i)>.12) {
        if(f.getZ(i)>.2)lit++;
        continue;
      }
      if (c.getY(i)*1.48<c.getX(i)||c.getZ(i)*2<c.getX(i)) continue;
      if (c.getY(i)>.1)dark++;
      assert.equal(f.getZ(i),0,id+' 非红色车尾仍有常亮白光');
    }
  }
  const mesh=reverseLamp(id,spec.lift);
  assert(mesh && !mesh.visible,id+' 倒车灯不是默认关闭');
  mesh.geometry.computeBoundingBox();
  const {min,max}=mesh.geometry.boundingBox;
  assert.equal(min.x,-max.x,id+' 倒车灯不对称');
  assert(max.z<0&&max.z<-spec.length*.32&&max.y<spec.height&&min.y>.20,id+' 灯片越界');
  mesh.geometry.dispose();mesh.material.dispose();
  active++;
}
assert(lit>500 && dark>5000);
console.log(active,'台，非红色饰件检查',dark,'个顶点，车头保留',lit,'个发光顶点');

const u={...lampUniforms(),daylight:{value:0},wetness:{value:.7}};
const pool=nightLights(new T.Scene(),{u},()=>[]);
const reflect=roadCars(u);
const car={id:'D',x:42,y:25,h:12,heading:0,core:{wheels:[],controls:{}},finish:{brakeLamp:{value:0}}};
for(const day of [0,1]) for(const reverse of [false,true]) for(const dir of [0,.5,2.6,-3.12]) {
  car.heading=dir;
  u.daylight.value=day;
  car.core.controls.reverse=reverse;
  pool(car,[],42,25,2,true);
  assert.equal(u.lampN.value,Number(!day&&reverse));
  const back=new T.Vector3(-Math.sin(dir),0,Math.cos(dir));
  if(!day && reverse) {
    const p=u.lampP.value[0];
    assert(p.x*back.x+p.z*back.z>2.5);
    assert(u.lampC.value[0].z>u.lampC.value[0].x);
  }
  reflect(car,[],42,25,back.multiplyScalar(6),true);
  const reflected=u.wetLamp.value.filter(q=>q.w>0).length;
  assert.equal(reflected,reverse?4:2);
  if (reverse) assert(u.wetTint.value[2].z>u.wetTint.value[2].x);
}
console.log('昼夜四个方向进退挡，白光和湿地倒影 16 组通过');

if (!process.argv.includes('--gpu')) process.exit(0);
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({ executablePath: process.env.CHROME_BIN,args:['--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage();
  const rows=await page.evaluate(code=>{
    const c=document.createElement('canvas');c.width=601;c.height=5;
    const gl=c.getContext('webgl2',{antialias:false});
    const prog=gl.createProgram();
    const shader=(kind,body)=>{
      const s=gl.createShader(kind);
      gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+body);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog,s);
    };
    shader(gl.VERTEX_SHADER,'void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}');
    shader(gl.FRAGMENT_SHADER,'uniform vec3 cameraPosition;\n'+code+
      'out vec4 frag;void main(){vec3 v=headLight(vec3((floor(gl_FragCoord.y)-2.)*1.65,0.,floor(gl_FragCoord.x)*.1),vec3(0.,1.,0.),0.);frag=vec4(v*.5,1.);}');
    gl.linkProgram(prog);
    if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const u=n=>gl.getUniformLocation(prog,n);
    gl.uniform3f(u('headP'),0,.72,0);
    gl.uniform3f(u('headR'),-1,0,0);
    gl.uniform3f(u('headF'),0,-.012,.999928);
    gl.uniform3f(u('headU'),0,1,0);
    gl.uniform4f(u('headK'),1,0,.62,2.2);
    gl.viewport(0,0,c.width,c.height);
    gl.drawArrays(gl.TRIANGLES,0,3);
    const pixels=new Uint8Array(c.width*c.height*4);
    gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    return Array.from({length:c.height},(_,j)=>Array.from({length:c.width},(_,i)=>2*pixels[4*(j*c.width+i)]/255));
  },lampGLSL);
  const m=rows[2], sample=[0,6,8,10,13,15,18,20,30,50,100,200,300,600].map(i=>[i/10,+m[i].toFixed(3)]);
  const step=Math.max(...m.slice(1,55).map((v,i)=>Math.abs(v-m[i])));
  console.log('每 10 厘米最大照度差',step.toFixed(3),'中心照度',JSON.stringify(sample));
  assert(m[0]<.28&&m[8]>.17&&m[30]>.85&&m[50]>.95&&m[200]>.68&&step<.12);
  assert(rows.every(row=>row.every(v=>v>=0&&v<1.68)));
} finally {await browser.close();}
