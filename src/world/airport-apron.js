import records from '../../docs/data/landmarks.json';
import { project, convergence } from './projection.js';

// 航站楼当地坐标。u 沿建筑正面，v 指向站前广场。铺装跟随真实地面和路床。
const site = records.find(s => s.id === 'keflavik-airport');
const [x, y] = project(site.lat, site.lon);
const angle = Math.PI - (site.facing_deg - convergence(site.lon)) * Math.PI / 180;
const cs = Math.cos(angle), sn = Math.sin(angle);
const lots = [
  [-182, 182, -34, 158], [-139, 126, -94, -29],
  [-136, -39, 145, 213], [46, 239, 135, 224], [46, 76, 218, 249],
];

export function apronEdge(px, py) {
  const dx = px - x, dy = py - y;
  if (Math.abs(dx) > 300 || Math.abs(dy) > 270) return 500;
  const u = cs * dx + sn * dy, v = sn * dx - cs * dy;
  let d = Infinity;
  for (let i = 0; i < lots.length; i++) {
    const a = lots[i];
    d = Math.min(d, Math.max(a[0] - u, u - a[1], a[2] - v, v - a[3]));
  }
  return d;
}

export const apronGLSL = `
const vec2 terminalCenter=vec2(${x.toFixed(5)},${y.toFixed(5)});
vec2 terminalLocal(vec2 delta){
 const vec2 a=vec2(${cs.toFixed(8)},${sn.toFixed(8)});
 return vec2(dot(delta,a),dot(delta,vec2(a.y,-a.x)));
}
float apronEdge(vec2 world){
 vec2 q=world-terminalCenter;
 if(abs(q.x)>300.||abs(q.y)>270.)return 500.;
 vec2 p=terminalLocal(q);
 float d=500.;
 ${lots.map(([x0,x1,z0,z1]) => `d=min(d,max(max(${x0}.-p.x,p.x-(${x1}.)),max(${z0}.-p.y,p.y-(${z1}.))));`).join('\n ')}
 return d;
}`;

// 比普通道路稀疏的白色漆线、接驳车黄线和门前两道斑马线。用局部坐标作差分。
// 漆线随路面覆雪和打湿，不另铺一块穿过车辆轮胎的站前平面。
export const apronPaintGLSL = `
vec3 apronAsphalt(vec2 meters,out vec3 spill){
 vec2 p=terminalLocal(meters+(origin-terminalCenter));
 vec2 pixel=max(fwidth(p),vec2(.012));
 vec4 n=texture(field,p*.049);
 float aggregate=dot(texture(photoGround,vec3(p*.54,2.)).rgb,vec3(.25,.60,.15));
 float lane=min(abs(p.y-29.),abs(p.y-45.));
 float tracks=1.-smoothstep(.18,.62,abs(lane-.93)+.3*(n.r-.5));
 vec3 base=vec3(.287,.294,.294)*(.69+.67*aggregate+.13*n.a-.087*tracks-.21*wetness);
 if(p.y<-35.){
   float arm=abs(mod(p.x+117.5,45.)-22.5);
   float lead=min(abs(arm-10.),abs(p.y+43.));
   base=mix(base,vec3(.86,.64,.26),(1.-smoothstep(.05,.14,lead))*(1.-smoothstep(.06,.34,pixel.x+pixel.y))*.71);
 }
 if(p.x>-132.&&p.x<76.){
   vec2 plate=abs(fract(p*vec2(.54,.96))-.5);
   float joint=smoothstep(.435,.495,max(plate.x,plate.y))*(1.-smoothstep(.06,.28,pixel.x+pixel.y));
   vec3 slab=vec3(.51,.49,.43)*(.78+.31*aggregate+.12*n.g-.17*joint);
   base=mix(base,slab,(1.-smoothstep(25.82,26.,p.y))*smoothstep(11.,12.,p.y));
   float soffit=(1.-smoothstep(19.,25.,p.y))*smoothstep(10.,16.,p.y)*(1.-smoothstep(94.,104.,abs(p.x+23.)));
   vec2 pier=vec2(mod(p.x+23.,12.)-6.,p.y-22.1);
   base*=1.-.28*soffit-.26*exp(-dot(pier,pier)*1.83)*(1.-smoothstep(90.,95.,abs(p.x+23.)));
   float stop=abs(p.y-26.16)-.12;
   float dash=min(abs(p.y-40.5),abs(p.y-52.5))-.089;
   float white=(1.-smoothstep(-pixel.y,pixel.y,dash))*step(.58,fract(p.x/11.));
   float stepAcross=min(abs(p.x+23.),abs(p.x-37.));
   if(stepAcross<2.72&&p.y>26.4&&p.y<40.)
     white=max(white,1.-smoothstep(.235-pixel.y,.235+pixel.y,abs(fract(p.y)-.5)));
   if(p.x>-115.&&p.x<63.&&p.y>65.&&p.y<125.){
     vec2 bay=abs(fract((p-vec2(0.,65.))/vec2(2.72,18.))-.5)*vec2(2.72,18.);
     white=max(white,(1.-smoothstep(.046-pixel.x,.046+pixel.x,bay.x))*step(bay.y,5.2));
     white=max(white,1.-smoothstep(.055-pixel.y,.055+pixel.y,bay.y));
   }
   float fade=(1.-smoothstep(.13,.63,max(pixel.x,pixel.y)))*(.63+.28*n.b);
   base=mix(base,vec3(.82,.815,.765),white*fade);
   base=mix(base,vec3(.93,.65,.16),(1.-smoothstep(-pixel.y,pixel.y,stop))*fade);
 }
 vec2 lamp=vec2(mod(p.x+14.5,29.)-14.5,p.y-34.);
 float glow=exp(-dot(lamp,lamp)*.013)*(1.-smoothstep(116.,131.,abs(p.x)));
 float door=exp(-.014*dot(vec2(mod(p.x+53.,60.)-30.,p.y-20.),vec2(mod(p.x+53.,60.)-30.,p.y-20.)));
 base*=1.-.31*exp(-dot(lamp,lamp)*2.4)*(1.-smoothstep(116.,120.,abs(p.x)));
 spill=(1.-smoothstep(.07,.52,daylight))*(vec3(.165,.145,.107)*glow
   +vec3(.21,.165,.110)*door*(1.-smoothstep(61.,76.,abs(p.x+23.))));
 return base;
}`;
