import * as T from 'three';
import { localFords } from './objects.js';
import { wakeContact } from './wake-contact.js';

export function fordUniforms(ground) {
  const u = {
    wakeStrength: { value: 0 },
    fordCenter: { value: new T.Vector2(1e6, 1e6) },
    fordPosts: { value: new T.Vector4() },
    fordAxis: { value: new T.Vector2() },
    fordWake: { value: new T.Vector4() },
    wakeHull: { value: new T.Vector2() },
  };
  const hull = {};
  let fixtures, posts, gx,
    gy,
    point = null;
  return {
    u,
    update(car, ox, oy) {
      const cx = Math.floor(car.x / 64),
        cy = Math.floor(car.y / 64);
      if (cx !== gx || cy !== gy) {
        gx = cx;
        gy = cy;
        posts = null;
        point = null;
        let nearest = 220;
        for (const p of localFords(car.x, car.y, 240)) {
          const d = Math.hypot(car.x - p[0], car.y - p[1]);
          if (d > nearest) continue;
          const q = ground.roads.nearest(...p, 12);
          if (!q || q.s.edge.attr[4]) continue;
          const { s } = q;
          nearest = d;
          point = p;
          u.fordAxis.value.set(s.dy / s.len, s.dx / s.len);
        }
      }
      if (point) {
        u.fordCenter.value.set(point[0] - ox, oy - point[1]);
        // 用场景里实际立着的最近一对标杆，撞倒后一起消失。
        if (!posts || fixtures !== ground.fixtures) {
          fixtures = ground.fixtures;
          const d = f => (f.x-point[0])**2 + (f.y-point[1])**2;
          posts = fixtures ? fixtures.markers().filter(f => d(f)<196).sort((a,b) => d(a)-d(b)) : [];
        }
        const [a,b] = posts;
        u.fordPosts.value.set(a && fixtures.standing(a) ? a.x-ox : 1e6, a ? oy-a.y : 0,
          b && fixtures.standing(b) ? b.x-ox : 1e6, b ? oy-b.y : 0);
      }
      else u.fordCenter.value.set(1e6, 1e6);
      u.wakeStrength.value = wakeContact(car, hull);
      if (u.wakeStrength.value > 0) {
        u.fordWake.value.set(car.x - ox, oy - car.y, hull.ux, -hull.uy);
        u.wakeHull.value.set(hull.half, hull.lead);
      }
    },
  };
}
// 植被也要按同一条河岸避开水面，单独导出。
export const fordShapeGLSL = `
// 河岸弯弯曲曲、宽窄不一；过路处中线仍穿过涉水点。返回 (离中泓的距离, 半宽)。
vec2 fordShape(float stream,float crossing){
 float middle=5.2*sin(stream*.082)+2.1*sin(stream*.21);
 vec4 ragged=textureLod(field,vec2(stream*.021,.37),0.),nick=textureLod(field,vec2(stream,crossing)*.11,0.);
 float half_=3.7+1.5*sin(stream*.12+2.1)+(ragged.a-.5)*2.6;
 return vec2(abs(crossing-middle)+(nick.a-.5)*1.3,max(1.8,half_));
}
`;
export const fordGLSL = `
uniform highp sampler2DArray photoGround;
uniform float wakeStrength;uniform vec2 fordCenter,fordAxis,wakeHull;uniform vec4 fordWake,fordPosts;
${fordShapeGLSL}
// 迎水轮向两侧推起的弓波、后方逐渐散开的斜浪与两道车辙，返回 (坡度, 白沫)。
vec3 carWake(vec2 at){
 vec2 tail=at-fordWake.xy;
 if(wakeStrength<.01||dot(tail,tail)>484.)return vec3(0.);
 vec2 ahead=fordWake.zw,right=vec2(-ahead.y,ahead.x);
 float back=wakeHull.y-dot(tail,ahead),across=dot(tail,right),side=abs(across);
 float energy=wakeStrength,run=max(back,0.),gap=side-wakeHull.x;
 // 采样跟随车轮，移动世界原点时，破碎的浪尖仍连续。
 vec4 torn=textureLod(field,vec2(across*.41+back*.21,back*.29-across*.25)-seconds*vec2(.31,.42),0.);
 float noise=torn.a-.5,arm=gap-run*(.20+.13*energy)+noise*(.14+.05*run);
 float gone=smoothstep(-.46,.34,back)*(1.-smoothstep(3.,6.+11.*energy,run))*exp(-run*.13);
 vec2 out_=right*sign(across)*.94+ahead*.34;
 float ripple=sin(arm*6.2)*exp(-arm*arm*2.)*gone;
 // 车头的弧线在两肩汇入斜浪，斜率和泡沫都用连续的边沿。
 float span=side/max(.25,wakeHull.x),bow=back+.39+.51*energy-.51*span*span+.24*noise;
 float push=exp(-bow*bow*10.)*(1.-smoothstep(.02,.52,gap));
 vec2 crest=normalize(ahead+right*across*1.2)*push*clamp(-bow*4.,-1.,1.);
 float tires=exp(-gap*gap*15.)*(1.-smoothstep(1.,6.,run));
 float foam=(exp(-arm*arm*11.)*.94+tires*.62)*gone*smoothstep(.27,.61,torn.a+.12*tires)
   +push*smoothstep(.23,.59,torn.r)*.94;
 return energy*vec3(out_*ripple*.48+crest*.56,min(1.,foam));
}
// 水线、砾滩和车轮扰动都在同一套涉水点局部坐标中。
vec2 fordCourse(vec2 rel){
 return vec2(dot(rel,fordAxis),dot(rel,vec2(-fordAxis.y,fordAxis.x)));
}
// 投到水面上的倒影按掠射角拉长，波坡只打碎离开杆脚的部分。
float postImage(vec2 delta,vec3 V,vec2 tilt,float px){
 if(dot(delta,delta)>36.)return 0.;
 float horiz=max(.18,length(V.xz));
 vec2 ray=V.xz/horiz;
 float run=-dot(delta,ray);
 float lateral=dot(delta,vec2(-ray.y,ray.x));
 float spread=.042+min(.12,px)+abs(run)*.044;
 float miss=abs(lateral+dot(tilt,vec2(-ray.y,ray.x))*run*1.5);
 return (1.-smoothstep(.022,spread+.046,miss))*smoothstep(-.09,.04,run)
   *(1.-smoothstep(.67,1.22,run*max(.16,V.y)/horiz));
}
vec3 fordColor(vec3 bed,vec3 pos,vec3 V,vec2 q,float edge){
 float reach=1.-smoothstep(36.,51.,abs(q.x));
 if(edge>6.6)return bed;
 vec2 dx=dFdx(q),dy=dFdy(q);
 float px=max(length(dx),length(dy));
 float fieldLod=log2(max(.001,px)*float(textureSize(field,0).x));
 vec4 pool=textureLod(field,q*vec2(.039,.073),fieldLod-4.);
 float shingle=(1.-smoothstep(.8,3.6+3.*pool.a,edge))*reach*(1.-.85*winter);
 if(shingle<=0.)return bed;
 float cover=(1.-smoothstep(-.40,.32,edge))*reach;
 float wet=1.-smoothstep(.12,1.68+1.2*(pool.a-.5),edge);
 // 砂砾层的实测高度留下零星突石。底石才随折射偏移，露头和背水涡始终锚在原地。
 // 河面上的三层贴图共用像素足迹，避免掠视时逐层重复各向异性过滤。
 float lod=log2(max(.001,px)*float(textureSize(photoGround,0).x));
 vec4 bar=textureLod(photoGround,vec3(q*.109,9.),lod-3.4);
 float barTop=smoothstep(.76,.95,bar.a);
 float channel=smoothstep(-.12,2.8,-edge+.6*(pool.a-.5));
 float depth=(.045+.48*channel)*(.52+.95*pool.r);
 float shoal=1.-smoothstep(.07,.31,depth-.15*(barTop-.5));
 float detail=1.-smoothstep(.035,.14,px);
 vec2 slope=vec2(0.);
 vec3 wake=vec3(0.);
 vec4 wave=vec4(.5);
 vec3 lace=vec3(.5);
 if(cover>0.){
   vec2 current=q+(pool.ra-.5)*vec2(.36,.19);
   vec2 k=vec2(.53,.69);
   wave=textureLod(field,current*k-vec2(fract(seconds*.21),0.),fieldLod-.72);
   // 短波和气泡顺流越过长波，显式足迹避免折射把河床的 mip 冲糊。
   vec2 scale=vec2(.58,.86);
   lace=textureLod(photoGround,vec3(current*scale-vec2(fract(seconds*.34),0.)+.042*(wave.ar-.5),10.),lod-.5).rgb;
   slope=((wave.ra-.5)*vec2(.25,.29)+detail*(lace.br-.5)*.34)*(.89+.45*shoal);
   wake=carWake(pos.xz);
 }
 vec2 uv=(q+slope*depth*.65)*.225+(pool.ar-.5)*.055;
 vec3 rock=textureLod(photoGround,vec3(uv,2.),lod-2.47).rgb;
 rock=mix(rock,bar.rgb,smoothstep(.45,.72,pool.a)*.58);
 rock=max(vec3(.042),rock*1.26-.086)*mix(vec3(.76,.74,.70),vec3(.54,.515,.465),wet);
 if(cover<=0.)return mix(bed,illuminate(rock,max(.12,sun.y),1.),shingle);
 vec2 tilt=fordAxis*slope.x+vec2(-fordAxis.y,fordAxis.x)*slope.y+wake.xy;
 vec3 N=normalize(vec3(-tilt.x,1.,-tilt.y));
 float view=clamp(dot(V,N),0.,1.);
 vec3 reflection=reflect(-V,N);
 float angle=clamp(mix(V.y,view,.84),0.,1.);
 float grazing=1.-angle;
 float fresnel=.043+.89*grazing*grazing*grazing*grazing;
 // 高岸挡住低仰角天光。迎光的小波脊才会映出亮天。
 vec3 sky=horizonColor(reflection)*mix(vec3(.26,.27,.27),vec3(1.04,1.06,1.06),smoothstep(.01,.39,reflection.y));
 vec3 through=exp(-depth*vec3(1.56,1.21,1.42));
 vec3 body=mix(vec3(.14,.162,.142),rock,through)*(.84+.32*wave.a);
 vec3 water=illuminate(body,.38+.58*max(0.,sun.y),1.);
 water=sqrt(mix(water*water,sky*sky,fresnel));
 vec2 a=fordPosts.xy-pos.xz,b=fordPosts.zw-pos.xz;
 vec2 pole=dot(a,a)<dot(b,b)?a:b;
 float foot=dot(pole,pole);
 float reflectedPost=postImage(pole,V,tilt,px);
 water=mix(water,vec3(.22,.172,.055)*daylight,.74*reflectedPost);
 water*=.62+.38*smoothstep(.005,.064,foot);
 if(cloud<.85&&sun.y>.01){
   float flash=pow(max(0.,dot(N,normalize(V+sun))),mix(56.,310.,detail));
   water+=vec3(1.,.94,.82)*daylight*(1.-.95*cloud)*flash*(.09+.68*detail);
 }
 // 水面穿过石顶，在露头边缘留下破碎的泡沫。
 if(shoal<=0.&&wake.z<=0.&&cover>=1.)return water;
 float obstacle=smoothstep(.81,.94,bar.a)*shoal;
 if(shoal>.04){
   vec2 eye=fordCourse(V.xz);
   float chip=textureLod(photoGround,vec3((q-eye*.16+slope*.075)*.109,9.),lod-3.4).a;
   water*=1.-.53*shoal*smoothstep(.69,.90,chip);
 }
 float froth=shoal*smoothstep(.47,.76,.50*wave.a+.50*lace.b)*(.40+.60*barTop);
 float amount=max(wake.z*.83,max(froth,obstacle*.74));
 float bubbles=smoothstep(.86-.67*amount,1.01-.67*amount,.70*lace.r+.30*lace.g);
 float foam=mix(.73*amount,bubbles*smoothstep(.0,.17,amount),detail);
 water=mix(water,illuminate(vec3(.88,.91,.89)*(.66+.47*lace.g),.48+.52*max(0.,sun.y),1.),foam);
 water=mix(water,illuminate(bar.rgb*.69,max(.14,sun.y),1.),smoothstep(.50,.88,obstacle));
 return mix(mix(bed,illuminate(rock,max(.12,sun.y),1.),shingle),water,cover);
}
vec3 fordWater(vec3 bed,vec3 pos,vec3 V){
 vec2 rel=pos.xz-fordCenter;
 if(dot(rel,rel)>2704.)return bed;
 vec2 q=fordCourse(rel);
 if(abs(q.y)>21.||abs(q.x)>=51.)return bed;
 vec2 shape=fordShape(q.x,q.y);
 return fordColor(bed,pos,V,q,shape.x-shape.y);
}
// 水面和湿砾完全覆盖处无需先画一遍地面。冬季岸边要保留积雪。
float carContact(vec3 pos);
bool fordInterior(vec3 pos,float altitude,out vec4 color){
 vec2 rel=pos.xz-fordCenter;
 if(dot(rel,rel)>1500.)return false;
 vec2 q=fordCourse(rel);
 if(abs(q.x)>36.||abs(q.y)>14.)return false;
 vec2 shape=fordShape(q.x,q.y);
 if(shape.x>shape.y+(winter>0.?-.4:.8))return false;
 vec3 V=normalize(cameraPosition-pos);
 vec3 c=fordColor(vec3(0.),pos,V,q,shape.x-shape.y)*carContact(pos);
 vec3 extra=vec3(0.);
 if(headK.x>.001)extra=toScene(vec3(.17,.195,.18))*headLight(pos,vec3(0.,1.,0.),.12);
 c=haze(c,-V,length(cameraPosition-pos),altitude);
 color=vec4(finishColor(c,extra*airTransmit),1.);
 return true;
}
`;
