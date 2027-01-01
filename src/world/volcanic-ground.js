import { lavaZones } from './projection.js';
// 贴地苔垫和扫描岩顶共用灰绿色，低太阳下仍留一点冷色。
export const mossTint = 'vec3(.81,.88,.99)';
const inEllipse = (x, y, cx, cy, rx, ry) => Math.hypot((x - cx) / rx, (y - cy) / ry);
const fade = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const { west, fields, towns } = lavaZones;
export function mossyLavaAt(x, y) {
  let amount = (1 - fade(west.x[0], west.x[1], x)) * (1 - fade(west.y[0], west.y[1], y));
  if (amount > 0) {
    let town = 0;
    for (let i = 0; i < towns.length; i++) {
      const [cx,cy,rx,ry] = towns[i];
      if (Math.abs(x-cx) < rx*1.15 && Math.abs(y-cy) < ry*1.15)
        town = Math.max(town, 1 - fade(.85,1.15,inEllipse(x,y,cx,cy,rx,ry)));
    }
    amount *= 1 - town;
  }
  for (let i = 0; i < fields.length && amount < 1; i++) {
    const [cx,cy,rx,ry,from,to] = fields[i];
    if (Math.abs(x-cx) < rx*to && Math.abs(y-cy) < ry*to)
      amount = Math.max(amount, 1 - fade(from,to,inEllipse(x,y,cx,cy,rx,ry)));
  }
  return amount;
}
// 一圈的外接方形。只在整个窗口都超出范围或落在无苔区时才停掉这一层。
export function nearLava(x, y, pad) {
  if (x-pad < west.x[1] && y-pad < west.y[1] &&
      !towns.some(([a,b,u,v]) => Math.hypot((Math.abs(x-a)+pad)/u,(Math.abs(y-b)+pad)/v) < .85))
    return true;
  return fields.some(([a,b,u,v,,end]) =>
    Math.hypot(Math.max(0,Math.abs(x-a)-pad)/u, Math.max(0,Math.abs(y-b)-pad)/v) < end);
}
// 同一份范围写进着色器。
const num = (v) => Number.isInteger(v) ? v + '.' : String(v);
const ellipse = (cx, cy, rx, ry) => `length((p-vec2(${num(cx)},${num(cy)}))/vec2(${num(rx)},${num(ry)}))`;
const mossyGLSL = `float mossyLava(vec2 p){
  float coast=(1.-smoothstep(${west.x.map(num)},p.x))*(1.-smoothstep(${west.y.map(num)},p.y));
  float town=max(${towns.map((t) => `1.-smoothstep(.85,1.15,${ellipse(...t)})`).join(',')});
  float inland=max(${fields.map(([cx, cy, rx, ry, from, to]) => `1.-smoothstep(${num(from)},${num(to)},${ellipse(cx, cy, rx, ry)})`).join(',')});
  return max(coast*(1.-town),inland);
}`;
// 盖层权重依次为苔生熔岩、裸岩与碎石、流纹岩、热液蚀变区。
export const provincesGLSL = `
vec2 volcanicProvinces(vec2 point){
  return 1.-smoothstep(vec2(5000.,430.),vec2(16000.,1800.),
    vec2(length(point-vec2(497063.,387405.)),length(point-vec2(600813.,573100.))));
}
// 长满苔藓的熔岩原。
${mossyGLSL}
`;
export const volcanicGLSL = `
${provincesGLSL}
vec3 driftGravel(vec3 base,vec2 p,vec2 dx,vec2 dy,float dist,float wet,vec4 broad,vec4 stones,vec4 clods){
  float tone=dot(base,vec3(.24,.60,.16));
  vec3 ash=mix(vec3(.145,.148,.153),vec3(.253,.24,.218),.61*broad.r+.39*clods.a);
  ash*=(.72+1.26*min(tone,.54))*(1.-.31*wet);
  if(dist<210.){
    mat2 wind=mat2(.012,-.039,.005,.094);
    vec2 uv=wind*p+fract(wind*mod(origin,1000.))+.25*(stones.rr-.5)+.72*(broad.ra-.5);
    vec4 drift=textureGrad(field,uv,wind*dx,wind*dy);
    float fines=smoothstep(.38,.76,.68*drift.r+.32*stones.r+.16*(clods.a-.5));
    vec4 grit=textureGrad(photoGround,vec3(p*.46+fract(mod(origin,50.)*.46),9.),dx*.46,dy*.46);
    vec4 rubble=textureGrad(photoGround,vec3(p*.213+fract(mod(origin,1000.)*.213),2.),dx*.213,dy*.213);
    float chips=dot(grit.rgb,vec3(.27,.61,.12));
    float blocks=smoothstep(.45,.8,.49*stones.a+.31*clods.r+.20*rubble.a)*(1.-.53*fines);
    float grain=mix(3.26*(chips-.27),2.60*(rubble.g-.36)+.92*(rubble.a-.75),blocks);
    float close=1.-smoothstep(54.,210.,dist);
    ash*=1.+close*clamp(grain*(1.-.49*fines)+.40*(fines-.42)+.27*(clods.r-.5),-.54,.95);
    ash=mix(ash,vec3(.358,.344,.218)*(.52+1.4*chips),close*smoothstep(.72,.9,.6*stones.a+.4*clods.a)*.67);
  }
  return ash;
}
// 热泉和蓝湖周边地是暖的，不积雪。wobble 让雪线犬牙交错。
float thawed(vec2 p,float wobble){
  float spring=min(length(p-vec2(437072.,424038.)),length(p-vec2(437133.,424148.))*.8);
  float warm=1.-smoothstep(24.,46.,spring+wobble*22.);
  warm=max(warm,1.-smoothstep(190.,330.,length(p-vec2(330619.,379716.))+wobble*110.));
  return max(warm,hverirMelt(p,wobble));
}
// 蓝湖背后的山是黑褐色的火山岩和枯草，不是牧场绿。
void lagoonHills(inout vec3 color,vec2 point,float bare,float speck){
  float near=(1.-smoothstep(2600.,4200.,length(point-vec2(330619.,379716.))))*bare;
  if(near<.002)return;
  color=mix(color,vec3(.255,.190,.125)*(.45+1.9*dot(color,vec3(.3,.6,.1)))*(.75+.5*speck),near*.8);
}
void silicaSinter(inout vec3 color,inout float relief,vec2 point,vec4 blocks,vec4 fines,float bare){
  vec2 toGeysir=point-vec2(437133.,424148.),toStrokkur=point-vec2(437072.,424038.);
  if(max(abs(toGeysir.x),abs(toGeysir.y))>170.)return;
  float rG=length(toGeysir),rS=length(toStrokkur);
  // 台地外是踩秃的红褐土和枯草。
  float dead=max(1.-smoothstep(60.,150.,rG+40.*(blocks.a-.5)),1.-smoothstep(40.,120.,rS+40.*(blocks.a-.5)))*bare;
  if(dead<.002)return;
  color=mix(color,mix(vec3(.300,.225,.135),vec3(.420,.330,.200),blocks.r)*(.7+.6*fines.a),dead*.8);
  float apron=max(1.-smoothstep(30.,66.,rG),1.-smoothstep(20.,46.,rS))*bare;
  if(apron<.002)return;
  float channel=1.-smoothstep(.15,.51,blocks.g+.23*(fines.r-.5));
  float phase=min(rG,rS)*.41+1.1*blocks.a+.42*fines.r;
  float width=clamp(fwidth(phase),.015,.62);
  float rim=.12*(1.-smoothstep(.06,.20+width,abs(fract(phase)-.5)))*(1.-smoothstep(.23,.62,width));
  rim*=smoothstep(.27,.68,blocks.r+.23*channel);
  float dry=smoothstep(.18,.78,blocks.r+.18*(fines.a-.5));
  vec3 sinter=mix(vec3(.59,.478,.359),vec3(.823,.783,.666),dry);
  sinter=mix(sinter,vec3(.444,.403,.334),channel*.57)+vec3(.072,.067,.053)*rim;
  float grain=clamp(.72+.82*dot(color,vec3(.24,.62,.14)),.77,1.24);
  color=mix(color,sinter*grain,apron*.87);
  relief+=apron*(.027*rim-.046*channel);
}
void volcanicSurface(inout vec3 color,inout vec4 response,inout float relief,vec2 point,float height,
                     vec3 normal,float bend,float dist,vec4 cover,vec4 broad,vec4 blocks,vec4 fines){
  if(max(max(cover.x,cover.y),max(cover.z,cover.w))<.002)return;
  float slope=1.-clamp(normal.y,0.,1.);
  float grain=.66+clamp(dot(color,vec3(.27,.60,.13))*1.08,.02,.71);
  float shoulder=smoothstep(.012,.16,bend);
  float detail=1.-smoothstep(48.,580.,dist);
  float regional=1.-max(cover.z,cover.w);
  if(max(cover.x,cover.y)*regional>.002){
    // 熔岩冷却时拱起的小丘、断块和碎屑三级叠加。苔藓盖住高处，低缝和迎风面露出黑岩。
    vec2 strike=mat2(.83,-.56,.56,.83)*point;
    vec4 flows=texture(field,strike*vec2(.0049,.0083)+(broad.ra-.5)*.31+(blocks.ra-.5)*.045);
    float hump=.40*flows.g+.36*blocks.g+.24*fines.g;
    float joint=1.-smoothstep(.10,.42,hump);
    float chips=smoothstep(.18,.77,fines.g);
    vec3 basalt=mix(vec3(.150,.146,.140),vec3(.300,.280,.248),.55*blocks.r+.45*fines.r)*grain;
    float hold=hump+.46*(flows.r-.5)+.30*(blocks.a-.5)+.24*(broad.a-.5)+.10*shoulder-.4*slope;
    float lichen=mix(smoothstep(.22,.42,hold),.80+.6*(flows.r-.5),smoothstep(140.,620.,dist));
    float ash=smoothstep(.25,.74,.40*broad.r+.34*flows.a+.26*blocks.r);
    float fibers=clamp(.55+1.35*dot(color,vec3(.27,.60,.13)),.70,1.25);
    // 和 lava.js 的苔同色，团与团之间由低处的苔连起来。
    vec3 cushions=mix(vec3(.325,.305,.195),vec3(.440,.420,.310),ash)*fibers*(.35+1.05*smoothstep(.15,.75,hump));
    float west=(1.-smoothstep(365000.,390000.,point.x))*(1.-smoothstep(412000.,438000.,point.y));
    float rift=1.-smoothstep(600.,1100.,length(point-vec2(397015.,419068.)));
    vec3 lava=mix(basalt*(1.-.27*joint),cushions*(1.-.40*west-.34*rift),clamp(lichen-.3*west,0.,1.));
    float moss=cover.x*regional;
    color=mix(color,lava,moss*(.95-.22*smoothstep(400.,3600.,dist)));
    float talus=smoothstep(.006,.13,slope)*(1.-smoothstep(.25,.47,slope));
    talus=clamp(.20+.52*talus+.27*smoothstep(.01,.17,-bend)+.16*(flows.r-.5),0.,1.);
    vec3 scree=mix(vec3(.255,.238,.205),vec3(.459,.435,.382),.62*chips+.38*blocks.r)*grain;
    float rock=cover.y*regional;
    color=mix(color,mix(basalt*(1.-joint*.20),scree,talus),rock*(.57-.20*smoothstep(200.,3600.,dist)));
    response.a=mix(response.a,.83+.15*lichen-.13*joint,moss*.63);
    response.rg=mix(response.rg,vec2(.5),moss*.15);
    relief+=detail*(moss*(.40*hump+.05*lichen)+rock*(.07*flows.g+.024*chips*talus));
  }
  if(cover.z>.002){
    // 高程和倾斜的地层面相交，形成沿坡展布的蚀变带。层厚和颜色在横向连续变化。
    vec2 rhyolite=(origin-vec2(497063.,387405.))+vec2(local.x,-local.z);
    vec2 section=vec2(dot(rhyolite,vec2(.00037,.00019)),height*.00154+dot(rhyolite,vec2(-.000089,.000063)));
    vec2 fracture=broad.ra;
#if LOW_TERRAIN != 1
    // 沿山坡的红褐色铁锈带被浅沟分段。谷底仍沿用河滩的细砾色。
    fracture=texture(field,mat2(.86,.51,-.51,.86)*rhyolite*.0021+height*vec2(-.0011,.0012)).ra;
#endif
    vec4 bed=texture(field,section+(broad.ra-.5)*.12+(fracture-.5)*.088);
    // 蚀变带之间是混着滚下来的碎屑，不是一条清楚的线
    float mingle=.34*(blocks.r-.5)+.26*(fines.r-.5)+.22*(blocks.a-.5);
    float iron=smoothstep(.30,.74,bed.r+mingle);
    float cooled=smoothstep(.40,.92,bed.a+.15*(broad.r-.5)-mingle)*(.52+.34*bed.g);
    vec3 ash=mix(vec3(.680,.592,.436),vec3(.545,.318,.205),iron);
    ash=mix(ash,vec3(.335,.372,.325),cooled);
    float slag=smoothstep(.12,.57,slope)*smoothstep(.36,.71,blocks.r+.17*shoulder)*(1.-smoothstep(.11,.45,bed.g));
    ash=mix(ash,vec3(.229,.218,.209),slag*.71);
    float outcrop=smoothstep(.002,.06,slope);
    // 谷底是灰褐的河砾和黑曜岩屑，彩色留在坡上
    ash=mix(mix(vec3(.300,.282,.255),vec3(.420,.388,.335),blocks.r),ash,.22+.78*outcrop);
    color=mix(color,ash*min(grain,1.12),cover.z*(.62+.24*outcrop));
    relief+=cover.z*detail*(.032*fines.g+.092*bed.g*smoothstep(.02,.27,slope));
  }
  if(cover.w>.002){
    // 热液光地：赭黄的细土为主，灰白的泥滩成大片，硫黄只在喷口边，黑褐渣堆零星。
    float vent=ventRange(point);
    float halo=1.-smoothstep(.9,3.6,vent);
    float apron=1.-smoothstep(5.,30.,vent);
    // 纳马山的蚀变灰泥沿沟汇集。用地层剖面扰动湿斑，打断宏观湿度场沿整片山坡的平直色带。
    vec2 slopeUV=mat2(.46,.888,-.888,.46)*((origin-vec2(600813.,573100.))+vec2(local.x,-local.z));
    vec2 seam=slopeUV*vec2(.0031,.0023)+(height-360.)*vec2(-.0022,.0011);
    vec4 soil=broad;
#if LOW_TERRAIN != 1
    soil=texture(field,mat2(.8,.6,-.6,.8)*slopeUV*.0011);
#endif
    vec4 vein=texture(field,seam+.09*(soil.ra-.5));
    float pocket=.035*soil.a+.19*soil.r+.31*vein.r+.23*vein.a+.25*vein.g+.12*(blocks.r-.5);
    float flats=smoothstep(.39,.76,pocket);
    float iron=.39*vein.g+.35*vein.r+.26*vein.a+.17*(blocks.a-.5);
    vec3 earth=mix(vec3(.597,.395,.252),vec3(.690,.535,.370),smoothstep(.22,.76,soil.r+.23*(vein.a-.5)+.18*(blocks.r-.5)));
    earth=mix(earth,vec3(.440,.258,.168),smoothstep(.50,.79,iron)*.68);
    vec3 pale=mix(vec3(.695,.625,.511),vec3(.502,.514,.511),smoothstep(.42,.82,soil.r+.34*(vein.r-.5)+.28*(blocks.r-.5)));
    vec3 mineral=mix(earth,pale,max(flats*.88,apron*smoothstep(.32,.73,iron+.23*(blocks.r-.5))));
    float sulfur=halo*smoothstep(.45,.75,blocks.r+.35*(fines.a-.5));
    mineral=mix(mineral,vec3(.660,.580,.280),sulfur*.75);
    float slag=smoothstep(.64,.84,.44*blocks.g+.56*fines.r+.24*(vein.g-.5))*(1.-flats);
    mineral=mix(mineral,vec3(.300,.205,.150),slag*.45);
    float grains=1.+(.37*(fines.r-.5)+.20*(blocks.a-.5))*detail+.18*(vein.a-.5);
    color=mix(color,mineral*grains,cover.w*.96);
    response.rg=mix(response.rg,vec2(.5),cover.w*.8);
    response.b=mix(response.b,.85,cover.w);
    response.a=mix(response.a,.93,cover.w*.7);
    vec2 ripple=vec2(fines.r,blocks.a);
#if LOW_TERRAIN != 1
    if(detail>.01)ripple=texture(field,slopeUV*vec2(.024,.018)+.043*vein.ar).ra;
#endif
    relief+=detail*cover.w*(1.-flats*.8)*(.005*ripple.r+.009*ripple.g+.005*slag);
  }
}
void volcanicLow(inout vec3 color,vec2 point,float height,vec3 normal,float dist,int id,float bare,vec4 broad){
  vec2 zones=volcanicProvinces(point);
  vec4 response=vec4(.5,.5,.8,1.);float relief=0.;
  silicaSinter(color,relief,point,broad,broad,bare);
  float rock=float(id==3),west=mossyLava(point)*(1.-smoothstep(.06,.17,1.-normal.y));
  float lichen=clamp(float(id==5)+west*(rock+.65*float(id==6)),0.,1.);
  float cliff=1.-smoothstep(.67,.88,normal.y);
  vec4 cover=vec4(lichen*(1.-cliff),rock*(1.-lichen)*(1.-cliff),zones.x*max(rock,cliff),zones.y)*bare;
  if(max(max(cover.x,cover.y),max(cover.z,cover.w))<.002)return;
  vec4 chips=texture(field,point*.035+(broad.ra-.5)*.20);
  volcanicSurface(color,response,relief,point,height,normal,0.,dist,cover,broad,chips,chips);
}
`;
