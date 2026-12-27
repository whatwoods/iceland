// 黛提瀑布四周是冰碛荒漠：航拍底色和分类图都偏绿，按地点改成灰褐碎石，草和矮灌也不长。
const at = [619586, 593274], reach = 1500;
export const inFallsDesert = (x, y) => Math.abs(x - at[0]) < reach && Math.abs(y - at[1]) < reach &&
  Math.hypot(x - at[0], y - at[1]) < reach - 150;

// 古佛斯两岸：照片里是秋草黄和褐色的湿岩。
const gold = [445759, 425410], autumnReach = 700;
export const inFallsAutumn = (x, y) => Math.hypot(x - gold[0], y - gold[1]) < autumnReach;

// 斯科加瀑布两侧的步道和低矮草甸。u 沿崖面，v 沿水流方向。
// 对齐原来两条草坡的范围，向河边收窄，避开水潭和溪流。
const skoga = [474557.9, 336455.6];
export function skogaField(x, y, planting = false) {
  const dx = x - skoga[0], dy = y - skoga[1];
  if (Math.abs(dx) > 258 || Math.abs(dy) > 296) return false;
  const u = .834 * dx - .551 * dy, v = -.551 * dx - .834 * dy;
  if (v < 72 || v > 250) return false;
  const inside = 48 - 13 * Math.min(1, Math.max(0, (v - 100) / 65)) + 3.2 * Math.sin(v * .085);
  if (Math.abs(u) < inside || u < -60 || u > 88) return false;
  const trail = v < 130 ? 48 + .47 * (130 - v) : 48 - .20 * (v - 130);
  return !planting || v > 191 || Math.abs(u - trail) > 1.49;
}

// 塞里雅兰瀑布前的草地在百米分类格里被记成了水面，按瀑布的局部坐标把草补回来。
const selja = { x: 450974.4, y: 346034.6, cos: -.34031, sin: -.94031 };
export function inFallsMeadow(x, y) {
  const dx = x - selja.x, dy = y - selja.y;
  if (dx * dx + dy * dy > 230 * 230) return false;
  const u = dx * selja.cos + dy * selja.sin, v = dx * selja.sin - dy * selja.cos;
  // 崖体、水潭、溪流和步道不长草。
  return v > 5 && v < 190 && Math.abs(u) < 130 && ((u + 1) / 34) ** 2 + ((v - 14) / 22) ** 2 > 1 &&
    !(v > 22 && v < 160 && Math.abs(u - (-3 - v * .1 - 5 * Math.sin(v * .031))) < 4.4) &&
    !(u > -48 && u < -28 && v > 10);
}

// 古佛斯瀑布下游两岸：百米分类格把崖上的地面也记成了河面，高出河床的部分按陆地画。河床海拔约 156 米。
export const inFallsDry = (x, y, height) => {
  const dx = x - gold[0], dy = y - gold[1];
  return dx * dx + dy * dy < 400 * 400 && dx * -.98486 + dy * -.17336 > 0 && height() > 160;
};

// 三座冰川河瀑布的上下游水面是满的，不露石滩；和着色器的 fallsSilt 是同一组范围，取中线。
export const inFallsRiver = (x, y) => Math.hypot(x - gold[0], y - gold[1]) < 1350 ||
  Math.hypot(x - at[0], y - at[1]) < 1350 || Math.hypot(x - 566620, y - 576890) < 850;

export const fallsDesertGLSL = `
float skogaTurf(vec2 p){
 vec2 d=p-vec2(${skoga[0]},${skoga[1]});
 if(abs(d.x)>258.||abs(d.y)>296.)return 0.;
 float u=dot(d,vec2(.834,-.551)),v=dot(d,vec2(-.551,-.834));
 float away=abs(u)-48.+13.*clamp((v-100.)/65.,0.,1.)-3.2*sin(v*.085);
 float edge=min(min(away,min(v-72.,250.-v)),min(88.-u,u+60.));
 return smoothstep(-8.,8.,edge);
}
bool fallsDry(vec2 p,float h){
 vec2 d=p-vec2(${gold[0]}.,${gold[1]}.);
 return dot(d,d)<${400 * 400}. && dot(d,vec2(-.98486,-.17336))>0. && h>160.;
}
// 冰川河（古佛斯、黛提、众神）的上下游是灰褐的浑水，不是蓝色。
float fallsSilt(vec2 p){
 return max(max(1.-smoothstep(1100.,1600.,length(p-vec2(${gold[0]}.,${gold[1]}.))),
   1.-smoothstep(1100.,1600.,length(p-vec2(${at[0]}.,${at[1]}.)))),
   1.-smoothstep(700.,1000.,length(p-vec2(566620.,576890.))));
}
// 低画质按分类直接画水面，塞里雅兰崖前的草地在这里改回草地。
bool fallsMeadow(vec2 p){
 vec2 d=p-vec2(${selja.x},${selja.y});
 float v=d.x*(${selja.sin})-d.y*(${selja.cos});
 return dot(d,d)<${230 * 230}. && v>5.;
}
vec3 fallsAutumn(vec3 col,vec2 p,float slope,float height,float frost){
 vec2 d=p-vec2(${gold[0]}.,${gold[1]}.);
 if(abs(d.x)>${autumnReach}. || abs(d.y)>${autumnReach}.)return col;
 float amount=(1.-frost)*(1.-smoothstep(${autumnReach - 300}.,${autumnReach}.,length(d)+(texture(field,p*.0031).r-.5)*220.));
 float light=dot(col,vec3(.27,.61,.12));
 vec4 patchy=texture(field,p*.011),fine=texture(field,p*.057);
 vec3 straw=mix(vec3(1.16,1.04,.66),vec3(1.38,1.07,.62),smoothstep(.44,.70,patchy.r));
 straw=mix(straw,vec3(.98,1.03,.76),smoothstep(.54,.74,patchy.a));
 vec3 grass=light*straw*(.84+.36*fine.g);
 // 东岸的凝灰岩有横向层理和交错的断口。高度与局部里程共同决定裂隙。
 vec2 cut=mat2(.806,.592,-.592,.806)*d;
 float warp=7.*(fine.a-.5)+18.*(patchy.g-.5);
 float bed=texture(field,vec2((height+warp)*.029,cut.y*.012+.71)).a;
 vec2 plane=vec2(.051*cut.x,.037*height+.011*cut.y);
 vec4 joint=texture(field,plane+vec2(.12,.06)*patchy.ar);
 float crack=joint.g*.64+joint.b*.36;
 vec3 rock=mix(vec3(.216,.186,.139),vec3(.352,.304,.225),smoothstep(.30,.72,bed));
 rock*=(.80+.30*crack+.14*fine.r)*(.85+.25*smoothstep(.25,.68,joint.r));
 float wall=smoothstep(.039,.22,slope+(patchy.g-.5)*.086);
 return mix(col,mix(grass,rock*1.45,wall),amount*(1.-.25*(1.-wall)));
}
float fallsDesert(vec2 p){
 vec2 d=p-vec2(${at[0]}.,${at[1]}.);
 if(abs(d.x)>${reach}. || abs(d.y)>${reach}.)return 0.;
 float ragged=(texture(field,p*.0027).r-.5)*420.+(texture(field,p*.019).a-.5)*90.;
 return 1.-smoothstep(${reach - 420}.,${reach}.,length(d)+ragged);
}
// metres 是局部水平米坐标，碎石按两档尺度铺，远处收成带斑驳的灰褐。
// 高程里缓成土坡的峡壁按坡度画成成层的玄武岩。
vec3 desertGravel(vec3 col,vec2 p,vec2 metres,float dist,float slope,float height){
 float amount=fallsDesert(p);
 if(amount<.002)return col;
 float near=1.-smoothstep(60.,320.,dist);
 float wall=smoothstep(.05,.25,slope);
 vec2 west=vec2(dot(metres,vec2(.41,-.91)),-height);
 vec2 st=wall>.5?west:metres;
 vec3 grit=texture(photoGround,vec3(st*.31,2.)).rgb,wide=texture(photoGround,vec3(st*.043,2.)).rgb;
 float g=dot(mix(wide,grit,.35+.35*near),vec3(.27,.61,.12));
 vec4 patchy=texture(field,p*.0061);
 vec3 tone=mix(vec3(.365,.330,.268),vec3(.440,.405,.335),smoothstep(.30,.72,patchy.r));
 tone=mix(tone,vec3(.280,.268,.240),smoothstep(.58,.80,patchy.a)*.55);
 vec3 rubble=tone*(.52+1.05*g);
 if(wall>0.){
   float warp=(texture(field,p*.011).r-.5)*9.;
   float bed=texture(field,vec2((height+warp)*.013,.37+west.x*.0009)).a;
   float crack=texture(field,west*vec2(.047,.028)+patchy.ar*.11).g;
   float column=texture(field,west*vec2(.103,.046)+patchy.br*.046).r;
   vec3 rock=mix(vec3(.332,.316,.287),vec3(.493,.462,.411),smoothstep(.32,.69,bed))*(.69+.41*crack+.21*column)*(.76+.80*g);
   rubble=mix(rubble,rock,wall);
 }
 return mix(col,rubble,amount);
}
`;
