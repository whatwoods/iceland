import { tuffGLSL } from './coast-rocks.js';
import { carContactGLSL } from './road-cars.js';
import { parkingGLSL, reynisLot } from './reynis-parking.js';
import { calvingReflectionGLSL } from './ice-bed.js';
import { runwayGLSL } from './airfield-ground.js';
import { apronPaintGLSL } from './airport-apron.js';
import { fallsDesertGLSL } from './falls-ground.js';
import { basaltGLSL } from './basalt.js';
import { localSunlightGLSL } from './sunlight.js';
import { iceSwash } from './hero-diamond.js';
import { myvatn, myvatnBank, lakeReflection } from './hero-myvatn.js';
import { fellSlope } from './hero-kirkjufell.js';
import { mountainLightGLSL } from './mountain-light.js';
import { mineralPools } from './geothermal.js';
import { meadowGLSL } from './meadow-ground.js';
import { frozenGroundGLSL, snowLightGLSL } from './frozen-ground.js';
import { stokksnesGLSL } from './stokksnes.js';
import { shoreGroundGLSL, surfGLSL } from './shore-ground.js';
import { waterSurfaceGLSL } from './water-surface.js';
import { waterShadeGLSL } from './water-shade.js';
import { channelGLSL } from './river-channels.js';
import { braidCoverGLSL } from './braids.js';
import { harbourPortGLSL, townDryGLSL } from './harbours.js';
import { volcanicGLSL } from './volcanic-ground.js';
import { photoGLSL } from './photo-ground.js';
import { fordGLSL } from './ford.js';
import { snowGLSL } from './road-state.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { readCacheGLSL } from './ground-cache.js';
import { palette } from './classes.js';

export const landMaterial = `
${airGLSL}
${shadowGLSL}
uniform vec4 roadWx;uniform vec3 keyDir;
${snowGLSL}
${fordGLSL}
in vec3 local,landNormal;in vec2 xy,coastal;in float coastRange,altitude,ridgeLight,terrainBend;
uniform vec2 carXY,carDir,origin;
out vec4 pixel;
${photoGLSL}
${basaltGLSL}
${mountainLightGLSL}
${localSunlightGLSL}
${mineralPools}
${volcanicGLSL}
${tuffGLSL}
${shoreGroundGLSL}
${carContactGLSL}
${surfGLSL}
${waterSurfaceGLSL}
${frozenGroundGLSL}
${snowLightGLSL}
// 风蚀纹横断面一侧陡、一侧缓。近景用横风方向的高度差，远处只留山坡自身的朝向。
void winterField(inout vec3 col,inout vec3 N,vec2 metres,float amount,float dist,vec4 basin,vec4 drift,vec4 chips){
 col=mix(col,dot(col,vec3(.26,.56,.18))*vec3(1.07,.96,.78),.85);
 if(amount<.015)return;
 float exposure=smoothstep(.008,.095,1.-N.y)+.46*smoothstep(.022,.19,terrainBend);
 float scour=smoothstep(.78,1.09,.54*drift.r+.27*basin.r+.19*chips.r+.406*exposure);
 vec3 crust=vec3(.79,.819,.84)*(.97+.15*(basin.r-.5)+.12*(drift.r-.5)-.56*scour);
 if(dist<165.){
   mat2 windAxis=mat2(.912,.410,-.410,.912);
   vec2 q=windAxis*metres,anchor=windAxis*(origin-vec2(500000.,400000.));
   vec2 wide=vec2(.007,.039),fine=vec2(.024,.152);
   vec2 st=q*wide+fract(anchor*wide)+.088*(drift.ar-.5)+.015*(chips.ra-.5);
   vec4 wave=texture(field,st);
   vec2 uv=q*fine+fract(anchor*fine)+.086*(wave.ra-.5);
   vec4 cuts=texture(field,uv);
   float level=.55*wave.a+.22*cuts.r+.23*wave.r+.095*(chips.r-.5);
   float face=smoothstep(.38,.50,level)*(1.-smoothstep(.51,.60,level));
   float ridge=smoothstep(.52,.61,level)*(1.-smoothstep(.61,.78,level));
   float detail=amount*(1.-smoothstep(23.,165.,dist));
   float flank=(texture(field,st+vec2(0.,.008)).a-wave.a)*face;
   float flutes=(texture(field,uv+vec2(0.,.006)).a-cuts.a)*smoothstep(.32,.65,level);
   N=normalize(N+vec3(.410,0.,.912)*(flank*1.55+flutes*.81)*detail);
   crust*=1.+detail*(.064*ridge-.042*face+.12*(cuts.r-.5)+.17*(chips.b-.5));
 }
 col=mix(col,crust,amount);
}
// 潮水漫得到的滩、地热区不积雪。
float snowBare(float shore,float height){return 1.-(1.-smoothstep(9.,24.,shore))*(1.-smoothstep(2.2,5.,height));}
// 杰古沙龙低滩。按接地采样的 0.9 米等高线分开滩和水，黑砂之间留一层潮痕。
float iceLagoonBank(float h,float bankNoise,float grit){
 float edge=h+.86*(bankNoise-.5)+.38*(grit-.5);
 return smoothstep(.14,1.66,edge);
}
float iceLagoonFilm(float cover,float grit,float bank,float eye){
 float film=smoothstep(.02,.36,cover)*(1.-smoothstep(.33,.91,cover));
 return bank*(1.-winter)*film*(.36+.33*grit)*(.66-.43*clamp(eye,0.,1.));
}
// 兰德曼纳劳卡河滩有浅色流纹岩碎屑。干高地偏暖，最靠水的一米能见到湿砾的反光。
// 用水道图的实际边距，百米水域格在同一条砾滩内是连续的，不能用它来区分干湿。
vec3 uplandShingle(vec3 gravel,float amount,float broad,vec4 chips,float stone,float edge){
 float grain=chips.a;
 float bank=smoothstep(.13,2.3,edge+.64*(grain-.5));
 float sorted=smoothstep(.27,.72,.58*broad+.42*grain+.21*(stone-.38));
 vec3 dry=mix(vec3(.258,.226,.207),vec3(.406,.367,.331),sorted);
 // 细砾沿水流分选，高频用原来的颗粒通道。中远景按像素覆盖面积自然变平。
 float rough=.86+.28*stone+.19*grain+.59*(chips.b-.5)+.21*(chips.g-.37);
 return mix(gravel,dry*rough*(.88+.12*bank),amount);
}
// 冰川河低滩保水，贴水的几米在掠视时仍映天。只有水道边缘有水膜，坡上的砾石不映天。
float barFilm(float upland,float silt,float bars,float grain,float edge,float eye){
 float gravel=.53*upland*(1.-smoothstep(.0,1.65,edge+.49*(grain-.5)));
 float damp=smoothstep(-1.,.1,edge)*(1.-smoothstep(.1,4.+3.*grain,edge));
 float gloss=1.-smoothstep(.02,.33,eye);
 return bars*max(gravel,damp*gloss*smoothstep(.66,.97,silt)*(.35+.6*grain)*(1.-winter));
}
// 岸线的一个像素可能跨过多道破浪。按垂直岸线的宽度混合，保留近处完整的水舌和白沫。
struct SurfPixel{float edge,swash,breaker;};
SurfPixel surfPixel(float coast){
 float span=fwidth(coast),far=smoothstep(8.,12.,span);
 return SurfPixel(mix(2.,min(18.,.5*span),far),mix(1.,6./max(6.,span),far),12./max(12.,span));
}
// 新雪会把车灯散向四周，沿用积雪路面的回光比例。压掉底图中少量偏色的高光。
vec3 groundLamp(vec3 base,float snow){
 float value=min(.90,dot(base,vec3(.26,.56,.18)));
 vec3 reflected=mix(base,vec3(.97,1.,1.02)*value,.70*snow);
 return toScene(reflected)*mix(1.,.35,snow);
}
uniform bool debugMap;uniform sampler2D lakeMirror;
uniform vec2 hydroSize,aoSize;
float mapByte(ivec2 p,vec2 size,int offset){
 ivec2 k=clamp(p,ivec2(0),ivec2(size)-1);
 int i=offset+k.x+k.y*int(size.x),w=textureSize(geoMaps,0).x;
 return texelFetch(geoMaps,ivec3(i%w,i/w,3),0).r;
}
uniform mat4 mirrorMatrix;uniform float mirrorHeight,mirrorValid;
const vec3 palette[10]=vec3[10](${palette.map((c) => 'vec3(' + c.map((n) => (n / 255).toFixed(4)).join(',') + ')').join(',')});
${parkingGLSL}
float reynisSand(vec2 p){
 return float(p.x>497280. && p.x<498160. && p.y<322090.)*
   (1.-smoothstep(-6.,2.,p.y-322088.+.33*(p.x-497730.)))*(1.-smoothstep(8.,14.,altitude));
}
${harbourPortGLSL}
${townDryGLSL}
${meadowGLSL}
${fallsDesertGLSL}
${waterShadeGLSL}
${stokksnesGLSL}
${apronPaintGLSL}
${runwayGLSL}
${calvingReflectionGLSL}
bool underPatch(){
 if(!patchVisible||reflecting||patchPass)return false;
 // 边缘和底层三角折线不完全重合，留一格重叠封住掠视像素缝。
 return patchMargin(xy)>1.;
}
vec3 waterBed(float visibility){return illuminate(vec3(.17,.168,.162),.6,visibility);}
${braidCoverGLSL}
${channelGLSL}
${readCacheGLSL}
#ifdef FORD_PASS
void main(){
 if(underPatch()||!fordInterior(local,altitude,pixel))discard;
}
#else
void main(){
 if(underPatch())discard;
 if(debugMap){pixel=vec4(palette[int(classAt(xy))],1);return;}
 if(reflecting && altitude<mirrorHeight+.35)discard;
 vec3 V=normalize(cameraPosition-local),n=normalize(landNormal);
 float dist=length(cameraPosition-local);
 bool coastalPixel=altitude<26.&&(coastRange<134.||dist>1500.);
 // 车位和相机可以分离。只有前三层覆盖完整时才能用近图剔除水面。
 vec2 offsetToChart=abs(xy-riverNear.xy),fromCenter=abs(xy-center);
 bool dryRiver=max(offsetToChart.x,offsetToChart.y)<riverNear.z&&
   max(max(fromCenter.x,fromCenter.y),.25*dist)<450.&&
   firstSoil==0&&soilReady[0]==1.&&soilReady[1]==1.&&soilReady[2]==1.;
#ifdef WATER_PASS
 if(dryRiver&&!coastalPixel&&length(local.xz-fordCenter)>54.)discard;
#if LOW_TERRAIN == 1
#ifndef SEPARATE_FORD
 if(fordInterior(local,altitude,pixel))return;
#endif
#else
 if(fordInterior(local,altitude,pixel)||offshorePixel(V,dist,pixel))return;
#endif
#endif
 vec2 toFord=local.xz-fordCenter;
 // 只让河槽和湿砾接管地面，外沿与 fordColor 的最大浸湿宽度相同。
 vec2 course=fordCourse(toFord);
 bool nearFord=dot(toFord,toFord)<=2704.&&abs(course.y)<=21.&&abs(course.x)<51.;
 float fordEdge=0.;
 if(nearFord){
   vec2 shape=fordShape(course.x,course.y);
   fordEdge=shape.x-shape.y;
   nearFord=fordEdge<=6.6;
 }
#ifndef WATER_PASS
#if LOW_TERRAIN == 1
 if(!reflecting&&nearFord)discard;
#else
 if(!reflecting&&(nearFord||(coastRange< -150.&&offshoreWater())))discard;
#endif
#endif
 vec2 uvLocal=vec2(local.x,-local.z);
 vec2 du=dFdx(uvLocal)*.29,dv=dFdy(uvLocal)*.29;
 Soil soil=soilAt(xy,n,uvLocal,dist);
 float slope=1.-n.y;
 vec4 macro=vec4(.5),middle=vec4(.5),stones=vec4(.5),clods=vec4(.5);
 float coast=380.,port=0.,calm=0.,dryTown=0.,fringe=380.,sea=0.,surfZone=0.;
 float fjordCoast=coastal.x*float(xy.x>600000.);
 SurfPixel waterPixel=SurfPixel(2.,1.,1.);
 Surf surf;surf.reach=-1.2;surf.wetEdge=3.;
 vec2 dyr=vec2(0.);
 float lagDist=distance(xy,vec2(637702.,397165.));
 float lagoonShore=1.-smoothstep(1600.,4800.,lagDist);
 float inland=soil.mask.r*(1.-smoothstep(.002,.048,slope));
 // 近处无水的陆地不取河图，也不用算河槽边缘的像素宽度。
 float bankEdge=35.;
 bool riverBed=false;
 if(!dryRiver){
   bankEdge=(channelEdge(xy)-80.)*.2;
   if(bankEdge<34.3){
     inland=0.;
   }
 }
#ifdef WATER_PASS
 bool mappedRiver=bankEdge<34.3;
#endif
 // 两遍用同一断面判定水线，让远岸干地保留地表的光照、草和砾石。
 if(bankEdge<8.){
   float blend=smoothstep(335.,510.,max(fromCenter.x,fromCenter.y));
   float radius;
   bankEdge=sectionEdge(xy,bankEdge,blend,radius);
   // 掠视时相邻两行可能跨过整条河，不能把一次跳过的岸距当成河宽。
   float px=max(.1,length(du)/.29);
   float footprint=mix(fwidth(bankEdge),clamp(fwidth(bankEdge),px,4.*px),blend);
   float aa=clamp(.6*footprint,.22,7.);
   if(abs(bankEdge)<4.)bankEdge+=bankRoughness(xy)*(1.-smoothstep(.7,2.,aa));
   float width=2.*radius;
   float coverage=smoothstep(.3,1.9,width/px)*min(1.,width/max(.1,footprint));
   inland=(1.-smoothstep(-aa,aa,bankEdge))*mix(1.,coverage,blend);
   if(inland<=.015)inland=0.;
   riverBed=inland>0.;
 }
 if(iceBed)inland=max(inland,smoothstep(.94,1.,lakeCut(xy)));
 ${myvatn}
 float groundType=(soil.mask.a*255.-128.)/127.;
 float sandCover=max(0.,groundType),moss=max(0.,-groundType);
#ifdef WATER_PASS
 // 远离岸线、河床和涉水口的格子不需要第二次求地表。
 if(!coastalPixel&&inland<=.015&&!nearFord&&!riverBed)discard;
#endif
 // 局地沙滩也要读沉积纹理，否则海岸和水域格的取样边界会切断整片沙原。
 float carpark=float(reynisParking(xy));
 float localSand=max(max(reynisSand(xy),carpark),lagoonShore*(1.-smoothstep(8.,40.,altitude)));
 if(coastalPixel||inland>0.||max(sandCover,localSand)>.01||winter>.01||soil.mask.g+soil.mask.b>0.){
   macro=texture(field,xy*.00039);
   middle=texture(field,xy*.0068);
   stones=texture(field,uvLocal*.031+fract(origin*.031));
   clods=texture(field,uvLocal*.083+fract(origin*.083));
 }
 if(coastalPixel){
   coast=shoreAt(xy);
   if(altitude<8.)coast=mix(coast,-25.,basinWater(xy));
   dryTown=townDry(xy);coast=mix(coast,max(coast,60.),dryTown);
   float shoreNoise=coastalRelief?7.+(middle.r-.5)*1.8:middle.r*6.+macro.r*10.;
   shoreNoise+=fjordCoast*(1.-smoothstep(0.,80.,abs(coast)))*(10.*(middle.r-.5)+5.*(stones.a-.5));
   waterPixel=surfPixel(coast);
   fringe=coast+shoreNoise-8.;
   sea=1.-smoothstep(-waterPixel.edge,waterPixel.edge,fringe);
   float beach=1.-smoothstep(9.,45.,fringe);
   if(coastalRelief && altitude<13.)beach=max(beach,1.-smoothstep(25.,80.,coast));
   port=harbourPort(xy);
   sandCover=max(sandCover,beach*(1.-smoothstep(15.,26.,altitude)));
   calm=harbourCalm(xy);
   surfZone=(1.-calm)*(1.-smoothstep(5.,8.,altitude));
   dyr=dyrRockAt(xy,slope+.05*(middle.r-.5),altitude);
   surfZone*=1.-dyr.y*smoothstep(.03,.38,altitude);
   if(fringe>-190.&&fringe<60.&&surfZone>0.)surf=surfAt(xy,fringe,coastal.y,seconds);
 }
 float wetEdge=surf.wetEdge;
 if(inland>.001){
   if(!coastalPixel)dryTown=townDry(xy);
   // 城镇百米格插值会延伸到湖边街区。水线外的庭院仍由陆地通道画材质和投影。
   if(fallsDry(xy,altitude)||(inland<.40&&classAt(xy)==8.))inland=0.;
   inland*=(1.-dryTown)*(1.-lagoonShore*iceLagoonBank(altitude,middle.r,stones.a));
 }
 float tongue=smoothstep(10.,28.,altitude)*(1.-smoothstep(9000.,11000.,lagDist));
 float ice=max(soil.mask.g,inland*tongue);inland*=1.-tongue;
 vec3 col=vec3(0.),lampBase=vec3(.05),lampNormal=n;
 float snowCover=0.,diffuse=max(0.,sun.y),visibility=1.,sand=0.;
 bool lakeOnly=inland>.995&&length(xy-vec2(474557.9,336455.6))>300.&&length(xy-vec2(296191.56,498726.18))>52.;
 float seaCover=sea*(1.-smoothstep(1.1,4.2,altitude)),portWater=port*seaCover;
 bool openWaterOnly=lakeOnly||portWater>=1.||(fringe<-max(7.,waterPixel.edge)&&altitude<1.1&&classAt(xy)<2.);
 // 涉水带只扩展砾滩，不能扩展水面。水下仍用原岸距。
 if(bankEdge<34.3&&bankEdge>0.&&dot(toFord,toFord)<2500.){
   bankEdge=min(bankEdge,length(max(abs(course)-vec2(34.,5.),vec2(0.))));
 }
 // 湖面本身不进倒影图，否则远处的水域格在倒影里是一个个方块。
 if(reflecting&&lakeOnly)discard;
 // 混合岸线只在水面通道着色一次，普通陆地程序不带河床、浪和反射。
 bool wetPixel=!reflecting&&(inland>.015||seaCover>.015||riverBed);
#ifdef WATER_PASS
 if(!wetPixel&&!nearFord)discard;
#else
 if(wetPixel)discard;
#endif
 // 冰川冲积扇上沿谷向的浅色旧河床。
 if(bankEdge<34.3&&slope<.008&&xy.x>510000.&&xy.x<682000.&&xy.y<400000.&&altitude<145.&&soil.mask.r>.01){
   vec2 valley=xy-vec2(600000.,360000.);
   float across=valley.x-.27*valley.y;
   float drift=textureLod(field,valley*.00023,2.).a-.5;
   drift+=.15*(textureLod(field,valley*.00112,2.).r-.5);
   vec2 old=textureLod(field,vec2(across+134.*drift,valley.y*.12)*.0017,1.).ra;
   float bed=1.-smoothstep(.01,.14,abs(old.y-.56));
   float k=(1.-smoothstep(.001,.008,slope))*smoothstep(.02,.88,soil.mask.r);
   vec3 bar=vec3(.247,.24,.234)*(.92+.16*old.x+.13*bed);
   soil.color.rgb=mix(soil.color.rgb,bar,k*smoothstep(18.,160.,dist));
 }

 if(openWaterOnly){
  inland=float(lakeOnly);
  if(!reflecting)visibility=localSunlight(local);
  col=lampBase=waterBed(visibility);
 }else{
 sandCover=max(sandCover*(1.-port),localSand);
 float medium=smoothstep(10.,220.,dist);
#ifdef WATER_PASS
 // 岸线只从缓存取底材。涉水砾石、河滩和浪花在覆盖率确定后各自取近景细节。
 visibility=localSunlight(local);
 diffuse=max(0.,dot(sun,n));
 snowCover=max(winter,soil.mask.b)*snowBare(fringe,altitude)*(1.-thawed(xy,middle.a-.5));
 lampBase=mix(soil.color.rgb*(1.-.26*wetness),vec3(.73,.75,.77),snowCover);
 col=illuminate(lampBase,diffuse,visibility);
 if(seaCover<1.&&seaCover>.0&&fringe>-14.&&surfZone>0.){
   float wash=surfZone*sandCover*(1.-snowCover)*waterPixel.swash;
#if LOW_TERRAIN == 1
   // 水陆两遍交界也保留滩上的白沫，横移时不会一像素一像素地跳掉。
   col=shadeSwash(col,lampBase,surf,xy,fringe,V,visibility,wash);
#else
   col=swashBed(col,surf,fringe,V,clods.a,wash);
#endif
 }
#else
 vec2 tilt=(soil.response.rg-.5)*2.;
 vec3 measured=vec3(tilt.x,sqrt(max(.001,1.-dot(tilt,tilt))),tilt.y);
 n=normalize(mix(n,measured,.91));
 float cliff=smoothstep(.09,.32,slope);
 float plant=soil.color.a;
 col=soil.color.rgb*mix(vec3(1.),vec3(1.17,.85,.61),plant*autumn*(1.-.82*moss));
 float rough=soil.response.b;
 float openSky=soil.response.a;
 float urban=0.;
 vec2 px=dFdx(uvLocal),py=dFdy(uvLocal);
 vec2 dh=vec2(dFdx(altitude),dFdy(altitude));
 // 低分辨率的高程抹平了远处的支沟。大沟沿实测坡向，背阴的沟床留残雪，陡壁露岩。
 float mountain=smoothstep(1050.,2860.,dist);
 float ridge=mountain*smoothstep(48.,246.,altitude)*smoothstep(.001,.019,slope)*(1.-ice);
 vec4 fold=vec4(0.);
 float rib=0.,basin=0.;
 vec2 q=uvLocal+(origin-vec2(500000.,400000.));
 float terraces=fjordCoast*smoothstep(26.,110.,dist);
 if(ridge>.002||terraces*slope>.0001){
   fold=textureGrad(field,q*.00061,px*.00061,py*.00061)-.5;
   vec4 cut=slopeSection(q+vec2(47.,-52.)*fold.r,altitude+37.*fold.r,px,py,dh,vec2(.00046,.00113),12.);
   rib=cut.r-.5;
   basin=1.62-2.*cut.a-.47*terrainBend+.24*fold.r;
 }
 if(winter>.001||soil.mask.b>.001||altitude>600.){
   float crest=smoothstep(960.-autumn*350.,1260.-autumn*350.,altitude+macro.r*155.-cliff*165.);
   float high=max(soil.mask.b,crest);
   if(ridge>.002&&winter<1.){
     vec4 chips=textureGrad(field,q*.0036,px*.0036,py*.0036)-.5;
     float drift=altitude+386.*basin+176.*fold.r+102.*fold.a+275.*chips.r+170.*chips.a-270.*slope;
     float north=smoothstep(539000.,570000.,xy.y);
     float patchSnow=smoothstep(881.,1100.,drift+376.*north+180.*autumn)*smoothstep(600.,715.,altitude);
     float exposed=smoothstep(.055,.24,slope-.14*basin+.1*abs(rib));
     high=mix(high,max(high,patchSnow)*(1.-.92*exposed),ridge*(1.-winter));
   }
   high*=1.-freshAsh(xy)*(1.-winter);
   float cover=snowRetention(max(winter,high),normalize(landNormal),terrainBend,macro.r,middle.a);
   snowCover=mix(smoothstep(.30,.56,cover+.16*(stones.a-.5)),smoothstep(.02,.64,cover),winter);
   snowCover*=mix(1.,snowBare(coast+14.*(middle.a-.5),altitude)*rockSnow(landNormal.y,middle.a),winter);
   snowCover*=1.-dyr.y*(1.-smoothstep(2.5,6.3,altitude));
   float melt=thawed(xy,.61*middle.a+.25*stones.r+.14*clods.a-.5);
   if(melt>0.){
     float crust=textureGrad(photoGround,vec3(uvLocal*.14+fract(origin*.14),17.),du*.483,dv*.483).a;
     melt=smoothstep(.04,.96,melt+(.75-crust)*min(1.,4.*melt*(1.-melt)));
   }
   snowCover*=1.-melt;
 }
 float bare=1.-max(ice,snowCover);
 float hillside=smoothstep(.004,.055,slope)*(1.-smoothstep(4000.,9500.,dist))*bare;
 // 扫描已完全覆盖的近坡不再取百米级岩层、碎石和草甸，交接带内才混合两种尺度。
 float nearSlope=smoothstep(.019,.037,slope)*(1.-smoothstep(24.,96.,dist))*bare;
 if(hillside>.002&&nearSlope<.999){
   // 缓坡由水平投影主导，越陡越偏向两个立面，避免把崖壁纵纹平铺在草坡上。
   vec3 w=landNormal*landNormal;
   w*=w; w/=dot(w,vec3(1.));
   mat2 turn=mat2(.6,-.8,.8,.6);
   vec4 top=textureGrad(photoGround,vec3(turn*q/183.,18.),turn*px/183.,turn*py/183.);
#if LOW_TERRAIN == 1
   vec4 face=top;
#else
   vec4 side=w.x<.006?top:textureGrad(photoGround,vec3(vec2(q.y,-altitude)/127.,18.),vec2(px.y,-dh.x)/127.,vec2(py.y,-dh.y)/127.);
   vec4 front=w.z<.006?top:textureGrad(photoGround,vec3(vec2(q.x,-altitude)/149.,18.),vec2(px.x,-dh.x)/149.,vec2(py.x,-dh.y)/149.);
   vec4 face=side*w.x+top*w.y+front*w.z;
#endif
   mat2 strike=mat2(.96,.28,-.28,.96);
   vec4 debris=textureGrad(photoGround,vec3(strike*q/94.,17.),strike*px/94.,strike*py/94.);
   float grain=dot(face.rgb,vec3(.28,.60,.12))-.31;
   float pocket=face.a-.75;
   float cut=debris.a-.75;
   float grit=debris.r-.41;
   // 层理随等高线缓倾，在冲沟和覆草段中断。屏幕足迹跨过台阶时滤去细层。
   float bed=altitude+dot(q,vec2(-.021,.013))+8.*pocket+9.*cut+9.*grain;
   float span=abs(dh.x)+abs(dh.y);
   float seam=smoothstep(.29,1.08,sin(bed*.214)+.63*sin(bed*.107)+.46*sin(bed*.35));
   seam*=smoothstep(-.16,.11,grain+pocket+cut)*(1.-smoothstep(2.,9.,span));
   seam*=1.-mountain;
   float ledge=smoothstep(.017,.105,slope)*smoothstep(.25,.77,.43*(1.-plant)+.79*seam+pocket+grain+.74*cut);
   float basalt=1.-volcanicProvinces(xy).x;
   ${fellSlope}
   col=mix(col,vec3(.218,.221,.23),hillside*ledge*basalt*.79*(1.-terraces));
   if(terraces>.001){
     vec3 beds=fjordBeds(q,px,py,dh,slope,bed,grain+cut,fold,rib,basin);
     col=mix(col,beds,terraces*hillside*.88);
   }
   float relief=1.16*pocket+1.56*grain+.64*cut-.15*seam*(1.-terraces)+.81*grit;
#if LOW_TERRAIN != 1
   // 苔坡的沟纹顺坡下泄，缓和覆草处岩层扫描的亮暗截断。远处仍由岩阶接手。
   float heath=plant*(1.-smoothstep(.09,.23,slope))*(1.-smoothstep(380.,1100.,dist))*(1.-autumn);
   if(heath>.002){
     vec2 scan=slopeSection(q+vec2(2.,-3.)*pocket,altitude,px,py,dh,vec2(.042,.032),21.).ba-.753;
     float tuft=smoothstep(-.28,.32,.8*scan.x+.61*pocket+.46*cut+.33*grain);
     vec3 mat=mix(vec3(.267,.258,.205),vec3(.398,.412,.244),tuft);
     col=mix(col,mat,.49*heath*hillside);
     relief=mix(relief,.45*relief+.68*scan.x+.74*scan.y,heath);
   }
#endif
   col*=1.+hillside*clamp(relief,-.39,.51);
   vec2 perturb=vec2(grain+cut,pocket+grit)*(.83+.59*ledge);
   n=normalize(n+vec3(-perturb.x,0.,perturb.y)*hillside*(1.-smoothstep(3400.,7000.,dist)));
 }
 // 两组地貌只提供色调，用同一像素足迹选择层级；近景颗粒和法线保留各向异性过滤。
#if LOW_TERRAIN == 1
 bool matCover=detailLevel<.5&&moss>.99&&dist<120.&&bare>.99;
 if(dist<430.&&bare>.01&&!matCover&&dist>20.&&nearSlope<.999){
   vec4 detail=textureGrad(photoGround,vec3((uvLocal+vec2(ivec2(origin)%13))/13.,20.),px/13.,py/13.);
   col*=1.+smoothstep(20.,40.,dist)*bare*clamp(2.*(detail.g-.39)+.45*(detail.a-.75),-.52,.67)*(1.-.52*hillside)*(1.-smoothstep(55.,430.,dist));
 }
#else
 const bool matCover=false;
 if(dist<1400.&&bare>.01&&nearSlope<.999&&hillside<.999){
   float level=smoothstep(55.,490.,dist);
   float footprint=.5*log2(max(.000001,max(dot(px,px),dot(py,py))))+log2(float(textureSize(photoGround,0).x))-.45;
   // 草甸扫描的亮斑每 13 米重复。两层用同一片不规则的地表起伏错开相位。
   vec2 drift=textureGrad(field,q*.0017,px*.0017,py*.0017).ra-.5;
   vec2 turf=mat2(.8,-.6,.6,.8)*(uvLocal+vec2(ivec2(origin)%65)+drift*7.)/13.;
   vec2 stonesUV=mat2(.8,.6,-.6,.8)*(uvLocal+vec2(ivec2(origin)%360)+drift.yx*13.)/72.;
   vec4 dune=textureLod(photoGround,vec3(turf,20.),footprint-log2(13.));
   vec4 clast=textureLod(photoGround,vec3(stonesUV,17.),footprint-log2(72.));
   float speck=dot(clast.rgb,vec3(.27,.62,.11))-.289;
   float glint=dot(dune.rgb,vec3(.25,.65,.10))-.386;
   float detail=clamp((glint*1.72+.34*(dune.a-.75))*(1.-level*.78)
                +(speck*1.16+.48*(clast.a-.75))*(.35+.75*level),-.49,.58);
   col*=1.+bare*detail*(1.-hillside)*(1.-smoothstep(430.,1400.,dist));
 }
#endif
 // 内陆满铺的风积砂已有细砂与两级砾石，不再垫一层海滩法线。
 float topCover=max(hillside,sandCover*smoothstep(44.,80.,fringe)*(1.-cliff));
 if(dist<170.&&bare>.01&&max(topCover,nearSlope)<.999&&!matCover){
   float layer=sandCover>.5?19.:plant>.5?(moss>.5?16.:15.):cliff>.5?18.:17.;
   vec2 uv=uvLocal*.29+fract(mod(origin,100.)*.29);
   vec4 grain=textureGrad(photoGround,vec3(uv,layer),du,dv);
   vec4 response=textureGrad(photoResponse,vec3(uv,layer),du,dv);
   float fine=(1.-smoothstep(36.,170.,dist))*bare*(1.-topCover);
   float avg=layer==17.?.29:layer==18.?.31:.38;
   float tone=dot(grain.rgb,vec3(.28,.58,.14));
   col*=1.+fine*clamp(1.23*(tone/avg-1.)+1.36*(grain.a-.75)+.99*(response.a-.89),-.52,.65);
   n=normalize(n+vec3(response.r-.5,0.,.5-response.g)*1.12*fine);
#if LOW_TERRAIN != 1
   // 人眼高度再取亚米尺度的实测法线与孔隙，按屏幕足迹过滤。
   if(dist<12.){
     vec2 micro=uvLocal*1.37+fract(mod(origin,100.)*1.37);
     vec4 grit=textureGrad(photoResponse,vec3(micro,layer),du*4.724,dv*4.724);
     float close=fine*(1.-smoothstep(6.,12.,dist));
     n=normalize(n+vec3(grit.r-.5,0.,.5-grit.g)*close*1.56);
     col*=1.+close*clamp(1.32*(grit.a-.935),-.41,.085);
   }
#else
   if(plant>.15&&moss<.5&&dist<52.){
     vec3 blades=textureGrad(photoGround,vec3(uvLocal*.125+fract(origin*.125),12.),px*.125,py*.125).rgb;
     float straw=blades.g-.4*blades.r;
     col*=1.+fine*plant*(1.-smoothstep(21.,52.,dist))*(1.8*(blades.b-.46*blades.r)+vec3(.28,.07,-.15)*straw);
   }
#endif
   rough=mix(rough,response.b,fine);
 }
 if(nearSlope>.001){
   // 按 5 米周期对整米原点取余，避免浮点重排丢掉厘米级细节。
   vec3 p=vec3(uvLocal+vec2(ivec2(origin)%5),-altitude);
   // 三个投影面的切线方向不同，先将法线扰动转回世界空间再混合。
#if LOW_TERRAIN == 1
   vec3 w=vec3(0.,1.,0.);
#else
   vec3 w=landNormal*landNormal;
   w*=w; w/=dot(w,vec3(1.));
#endif
   vec4 padTop=slopeScan(p.xy,px,py)*w.y;
   vec2 surface=padTop.ba;
   vec3 bump=vec3(padTop.x,0.,-padTop.y);
#if LOW_TERRAIN != 1
   if(w.x>.01){
     vec4 t=slopeScan(p.yz,vec2(px.y,-dh.x),vec2(py.y,-dh.y))*w.x;
     surface+=t.ba;
     bump+=vec3(0.,-t.y,-t.x);
   }
   if(w.z>.01){
     vec4 t=slopeScan(p.xz,vec2(px.x,-dh.x),vec2(py.x,-dh.y))*w.z;
     surface+=t.ba;
     bump+=vec3(t.x,-t.y,0.);
   }
#endif
   float growth=.12*plant+.76*(soil.color.g-.325)-.10*cliff;
   float pad=smoothstep(-.17,.16,surface.x+growth);
   vec3 earth=mix(vec3(.287,.235,.181),vec3(.251,.246,.227),smoothstep(-.09,.12,surface.y));
   vec3 turf=mix(soil.color.rgb,vec3(.358,.375,.213),.49*(1.-cliff));
   vec3 cover=mix(earth,turf,.19+.81*pad);
   float detail=mix(3.15*surface.y,1.29*surface.x,pad);
   col=mix(col,cover*(1.+clamp(detail,-.61,.72)),nearSlope);
   n=normalize(mix(n,measured+bump*(.67+.85*pad),nearSlope));
 }
 vec3 mapped;
 urban=residentialCover(xy,classAt(xy),mapped);
 if(urban>0.){
   vec3 yard=townYard(xy,mapped,col,col,stones.a,clods.r,plant,dist);
   if(dist<100.){
     vec3 lawn=textureGrad(photoGround,vec3(uvLocal*.41+fract(origin*.41),15.),px*.41,py*.41).rgb;
     float blades=dot(lawn,vec3(.25,.63,.12));
     yard*=1.+clamp(2.6*(blades-.34),-.29,.36)*(1.-mapped.g-mapped.b)*(1.-smoothstep(48.,100.,dist));
   }
   // 远处的草坪和未标注庭院回到影像地块色，保留测绘的硬地和步道。
   float hard=mapped.g+mapped.b;
   float yardFade=mix(smoothstep(32.,145.,dist),smoothstep(65.,520.,dist),mapped.r);
   col=mix(col,yard,bare*urban*mix(1.,hard,yardFade));
   pressTownSnow(col,snowCover,mapped,1.,clods.r,dist);
 }
 col*=mix(vec3(1.),canopyShade(sun.y,cloud),plant*bare*(1.-urban));
 col*=1.-.092*plant*bare*(1.-urban)*smoothstep(.14,.54,V.y)*(1.-smoothstep(.35,.79,cloud));
 // 掠射光下草根在冠层里接收散射光，抑制碎法线造成的孤立亮斑。
 n=normalize(mix(n,landNormal,.44*plant*bare*(1.-smoothstep(.04,.32,sun.y))*(1.-smoothstep(15.,36.,dist))));
 col*=1.-.065*plant*bare*(1.-smoothstep(8.,16.,dist))*smoothstep(.21,.55,sun.y)*(1.-smoothstep(.38,.78,cloud));
#if LOW_TERRAIN == 1
 // 没有密集苔垫遮住熔岩时，用扫描的高度和孔隙补出向阳苔冠与暗缝。
 if(detailLevel<.5&&moss>.01&&bare>.01&&dist<275.){
   vec4 pad=textureGrad(photoGround,vec3(uvLocal*.248+fract(origin*.248),16.),px*.248,py*.248);
   float cushion=smoothstep(.58,.816,pad.a+.18*(clods.r-.5));
   vec3 lichen=lichenTone(cushion)*(.68+.32*smoothstep(4.,23.,dist));
   vec4 nap=textureGrad(photoResponse,vec3(uvLocal*.248+fract(origin*.248),16.),px*.248,py*.248);
   n=normalize(n+vec3(nap.r-.5,0.,.5-nap.g)*1.38*moss*bare*(1.-smoothstep(22.,90.,dist)));
   col=mix(col,lichen*vec3(.94,1.03,1.14)*(.61+.95*pad.g),bare*moss*(1.-smoothstep(120.,275.,dist)));
 }
#endif
 if(vegetationCover.r>.01)col=mix(col,col*vec3(.74,.84,.85),vegetationCover.r*plant);
 float damp=beachMoisture(fringe,altitude,wetEdge,clods.a)*(1.-port);
 float wet=max(wetness,damp*sandCover);
 sand=clamp(sandCover*bare*(1.-max(sea,inland))*(1.-carpark)*(1.-cliff),0.,1.);
 float sandDetail=1.-smoothstep(190.,1450.,dist);
 if(sand*sandDetail>.01){
   vec3 bedColor=col;
   // 只有潮间带保留退浪纹，沙原上的细砂按风向成带积在碎石间。
   float beach=(1.-smoothstep(20.,44.,fringe))*(1.-smoothstep(3.,12.,altitude));
   if(beach>.001){
     vec4 response=vec4(.5,.5,rough,1.);
     volcanicSand(col,response,uvLocal,origin,fringe,altitude,wet,sand,dist,middle,clods);
     rough=response.b;
   }
   float plain=sand*(1.-beach);
   if(plain>.001){
     vec3 ash=driftGravel(bedColor,uvLocal,px,py,dist,wet,middle,stones,clods);
     col=mix(col,mix(bedColor,ash,sand*(.90-.34*smoothstep(160.,1400.,dist))),1.-beach);
     rough=mix(rough,mix(.87,.28,wet),plain);
   }
   braidedPlain(col,xy,altitude,slope,sand,middle);
   col=mix(bedColor,col*vec3(.93,.905,.87),sandDetail);
 }
 col*=1.-wet*(.31-.21*sand)*(1.-snowCover);
 if(port>0.)col=mix(col,quayPaving(xy,middle.r),port*max(dryTown,1.-smoothstep(14.,26.,fringe))*bare);
 if(max(ice,snowCover)>.01){
   // 厚雪盖住岩土起伏，风蚀雪壳另用细颗粒法线。
   n=normalize(mix(n,normalize(landNormal),snowCover*.82));
   col=mix(col,vec3(.73,.75,.77)*(.94+.12*stones.a),snowCover);
   if(winter>.5&&ice<.015)winterField(col,n,uvLocal,snowCover,dist,macro,middle,clods);
   else frozenLand(col,n,xy,snowCover,ice,dist,vec4(stones.ra,clods.ra));
   if(dist<130.&&snowCover>.01){
     vec3 uv=vec3(uvLocal*.58+fract(mod(origin,100.)*.58),7.);
     vec4 powder=textureGrad(photoGround,uv,du*2.,dv*2.);
     vec4 response=textureGrad(photoResponse,uv,du*2.,dv*2.);
     float shell=snowCover*(1.-smoothstep(35.,130.,dist));
     n=normalize(n+vec3(response.r-.5,0.,.5-response.g)*.68*shell);
     col*=1.+shell*(.24*(powder.a-.75)+.34*(response.a-.94));
   }
   openSky=mix(openSky,1.,snowCover*.42);
 }
 float reliefHeight=0.;
 silicaSinter(col,reliefHeight,xy,stones,clods,bare);
 lagoonHills(col,xy,bare,stones.a);
 float craterZone=1.-smoothstep(95.,152.,length(xy-vec2(407930.,394450.)));
 col=mix(col,col*vec3(1.44,.79,.67)+vec3(.085,.014,.008),craterZone*.84*bare);
 col=mix(col,fallsAutumn(desertGravel(col,xy,uvLocal+(origin-vec2(619586.,593274.)),dist,slope,altitude),xy,slope,altitude,winter),bare);
 // 迪霍拉里：岬角的陡坡和海里的小岛露岩，颜色和石拱网格一致（coast-rocks.js）。
 if(dyr.x>.001)
   col=mix(col,dyrTuff(dyrFrame(vec3(xy.x,altitude,-xy.y)),dot(texture(photoGround,vec3(uvLocal*.11+fract(mod(origin,100.)*.11),2.)).rgb,vec3(.27,.61,.12))),dyr.x*(1.-.87*snowCover));
 if(atAirport)col=airfieldSurface(col,uvLocal,snowCover,n);
 vec2 lightUV=sunlightUV(local);
 float localWeight=sunlightCoverage(lightUV);
 visibility=localWeight>0.?mappedSunlight(lightUV,local.y):1.;
 if(localWeight<1.)visibility=mix(mountainShadow(dist,altitude)*cloudShade(xy),visibility,localWeight);
 float shadow=castVisibility(local);
 visibility*=shadow;
 diffuse=mix(max(0.,dot(sun,n)),max(0.,(dot(sun,n)+.30)/1.30),snowCover);
 vec3 apronLight=vec3(0.);
 if(apronEdge(xy)<=0.)col=mix(apronAsphalt(uvLocal,apronLight),col,snowCover);
#if LOW_TERRAIN == 1
 if(detailLevel<.5)col*=mix(directGround,vec3(1.045,1.015,.99),max(urban,snowCover));
#endif
 lampBase=col;lampNormal=n;
 moonDiffuse=max(0.,dot(n,moon.xyz));
 col=mountainLight(col,diffuse,visibility,openSky);
 // 背光时朝上的岩阶仍接收天光，雾和逆光光晕留给空气透视。
 if(sun.y<.39&&hillside>.01){
   float back=smoothstep(.48,.93,-dot(V,sun))*(1.-smoothstep(.08,.39,sun.y));
   float shelf=hillside*smoothstep(200.,750.,dist)*openSky*(1.-cloud);
   col+=back*shelf*daylight*vec3(.58,.61,.65)*max(vec3(0.),lampBase-.145);
 }
 if(snowCover>0.){
   // 阴天直射光很弱，房檐和灯杆仍会遮挡雪地上方的部分天光。
   float snowSky=mix(1.,openSky,.35)*(1.-.18*urban*cloud*(1.-shadow));
   float crust=1.-smoothstep(38.,135.,dist);
   vec3 powder=lampBase*mix(vec3(.968,.941,.926),vec3(1.017,.974,.963),crust);
   vec3 snowNormal=normalize(mix(n,landNormal,.21*crust));
   col=mix(col,snowLight(powder,col,snowNormal,visibility*(.71+.10*crust),snowSky),snowCover);
 }
 col+=apronLight;
 // 阴天靠天光的方向和沟底遮蔽分开明暗，直射足时交回原来的日照。
 if(ridge>.002){
   float skylight=.58*landNormal.x-.30*landNormal.z+1.2*terrainBend;
   float relief=skylight+.63*rib-.69*basin+.41*fold.r;
   float crag=smoothstep(.029,.115,slope+.05*abs(rib)-.08*basin);
   relief=(relief-.31*crag)*(1.-.69*snowCover)-.09*snowCover;
   col*=1.+ridge*(1.-.52*terraces)*(.15+.85*cloud)*daylight*clamp(relief,-.50,.54)*(1.-.53*winter);
 }
 if(ice>.015)col=glacierLight(col,ice,snowCover);
 if(fjordCoast>.001 && fringe<86. && altitude<17.){
   // 湾内滩脊的向海脚部被潮水浸暗，较高的砾石舌依坡面和冲沟间断露出。
   float terrace=fringe-11.*(middle.a-.5)-23.*(macro.r-.5);
   float toe=1.-smoothstep(12.,69.,terrace);
   float coverage=fjordCoast*toe*(1.-smoothstep(6.,17.,altitude))*(1.-max(sea,inland))*bare*(1.-urban);
   float blocks=smoothstep(.26,.74,.43*middle.a+.28*macro.r+.29*stones.a+terrainBend*.21);
   vec3 pebble=textureGrad(photoGround,vec3(uvLocal*.51+fract(origin*.51),9.),du*(.51/.29),dv*(.51/.29)).rgb;
   float chips=dot(pebble,vec3(.25,.61,.14));
   vec3 debris=mix(vec3(.209,.238,.248),vec3(.426,.449,.441),blocks)*(.62+1.20*chips);
   float tide=(1.-smoothstep(wetEdge-.5,wetEdge+7.,terrace))*(1.-smoothstep(.8,6.,altitude));
   col=mix(col,illuminate(debris*(1.-.40*max(wetness,tide)),diffuse,visibility),coverage*(.48+.50*blocks));
 }
 if(wet>0.&&daylight>0.){
   vec3 R=reflect(-V,n);
   float fres=pow(clamp(1.-dot(V,n),0.,1.),4.);
   col+=wet*(horizonColor(R)*fres*(1.-rough*.7)*.53+vec3(1.,.83,.65)*pow(max(0.,dot(R,sun)),72.)*.58*visibility)*daylight;
 }
 if(sand>.01&&fringe>-14.&&fringe<40.&&surfZone>0.)col=shadeSwash(col,lampBase,surf,xy,fringe,V,visibility,surfZone*sand*(1.-snowCover)*waterPixel.swash);
 col=stokksnesFilm(col,xy,V,sand,visibility,fringe,altitude,dist);
 if(carpark>.5){
   vec2 lot=uvLocal+(origin-vec2(${reynisLot.x}.,${reynisLot.y}.));
   vec3 chips=textureGrad(photoGround,vec3(lot*.73,2.),du*(.73/.29),dv*(.73/.29)).rgb;
   vec3 gravel=parkingGravel(lot,chips,vec2(stones.a,clods.r),wet,max(length(du),length(dv))/.29);
   lampBase=mix(gravel,lampBase,snowCover);
   col=mix(illuminate(gravel,diffuse,visibility),col,snowCover);
 }
#endif
 ${myvatnBank}
 vec2 sk=xy-vec2(474557.9,336455.6);
 float riverAlong=dot(sk,vec2(-.551,-.834)),across=dot(sk,vec2(.834,-.551));
 float bend=riverAlong*.31+8.*sin(riverAlong*.019);
 float skBank=smoothstep(-8.,14.,riverAlong)*(1.-smoothstep(255.,286.,riverAlong))*(1.-smoothstep(21.,50.,abs(across-bend)));
 float skField=skogaTurf(xy);
 float apron=max(max(skField,skBank),1.-smoothstep(122.,158.,length(xy-vec2(450974.4,346034.6))));
 if(apron>.001 && slope<.36){
   vec3 stone=texture(photoGround,vec3(uvLocal*.64+fract(mod(origin,100.)*.64),skBank>.01?9.:2.)).rgb*vec3(.72,.74,.73);
   // 塞里亚兰崖前是草地，碎石只在水潭和小路边。
   float meadowed=max(skField,(1.-max(skField,skBank))*smoothstep(27.,44.,length(xy-vec2(450974.4,346034.6))+16.*(middle.r-.5)+9.*(stones.a-.5)));
   if(meadowed>.01){
     vec3 leaf=texture(photoGround,vec3(uvLocal*.29+fract(mod(origin,100.)*.29),3.)).rgb;
     vec3 pasture=surveyColor(leaf,vec3(.375,.455,.185),.34+.53*medium);
     if(skField>.001){
       float lush=smoothstep(.24,.72,.55*middle.r+.31*clods.a+.14*stones.b);
       vec3 grass=mix(vec3(.292,.299,.161),vec3(.215,.266,.135),lush);
       grass*=.58+.74*dot(leaf,vec3(.25,.61,.14))+.25*stones.r;
       pasture=mix(pasture,grass*mix(vec3(1.),vec3(1.34,.94,.58),autumn),skField);
     }
     stone=mix(stone,pasture,meadowed);
   }
   col=mix(col,illuminate(stone,diffuse,visibility),apron*(1.-snowCover));
   inland*=1.-apron;
 }
 vec2 kf=xy-vec2(296191.56,498726.18);
 float creekBank=(1.-smoothstep(22.,51.,length(kf)));
 if(creekBank>.001){
   vec3 grassy=texture(photoGround,vec3(xy*.21,0.)).rgb;
   float gravel=smoothstep(-2.,3.,dot(kf,vec2(.315,-.949)))*
      (1.-smoothstep(7.,13.,abs(dot(kf,vec2(.95,.31)))));
   vec3 bank=mix(grassy*vec3(.93,1.10,.75),texture(photoGround,vec3(xy*.43,9.)).rgb,gravel);
   col=mix(col,illuminate(bank,diffuse,visibility),creekBank*(1.-snowCover));
   inland*=1.-creekBank;
 }
 if(portWater>0.)col=mix(col,waterBed(visibility),port);
 }
 if(bankEdge<33.&&seaCover<.01&&inland<.999&&slope<.026&&dist<4600.)
   col=channelBank(col,bankEdge,slope,uvLocal,dist,visibility,snowCover);
 float water=max(inland,seaCover);
#ifdef WATER_PASS
#if LOW_TERRAIN == 1
 // 远离主水道的湿岸没有可辨认的波面，按覆盖率分配天光。
 if(!mappedRiver&&inland>.015&&inland<.15&&seaCover<=.015&&winter<.01){
   float film=iceLagoonFilm(inland,clods.a,max(lagoonShore,.78*volcanicProvinces(xy).x),V.y);
   col=mix(col,horizonColor(reflect(-V,n)),film*waterFresnel(V.y,.08));
 }else
#endif
 if(water>.015&&stillLake<1.){
   Water w;
   w.inland=inland;w.sea=inland>.5?0.:sea;w.fringe=fringe;w.fetch=coastal.y;w.calm=calm;
   w.channel=0.;w.silt=0.;
   w.steep=length(landNormal.xz)/max(.2,landNormal.y);w.flow=vec2(.914,.406);
   // 石滩的颗粒另取一次：stones 的坐标是揉过的，拿来画石头会拧成大理石纹。
   vec4 pebbly=inland>.02?textureGrad(field,uvLocal.yx*.057+fract(origin.yx*.057),dFdx(uvLocal.yx)*.057,dFdy(uvLocal.yx)*.057):vec4(.5);
   float bars=0.,bankSlope=0.;
   w.shallow=max(0.,inland-.485)*2.;
   if(inland>.02){
     w.grid=riverGrid(xy);
     vec2 bed;vec2 nature=riverNature(w.grid,bed,w.flow);float dirty=fallsSilt(xy);
     w.channel=nature.x;w.silt=inland*max(nature.y,dirty);bed.y=max(bed.y,dirty);
     if(mappedRiver){
       w.channel=1.;w.silt=nature.y;
       w.shallow=clamp(.06-bankEdge*.10,0.,1.);
       w.steep=max(0.,dot(vec2(landNormal.x,-landNormal.z),w.flow));
     }else{
       vec2 base=gridOrigin+floor((xy-gridOrigin)/100.)*100.;
       ivec4 ids=classQuad(ivec2(floor((xy-gridOrigin)/100.)));
       float wetShare=bed.x>.01?braidCover(xy,base,ids):0.;
       bars=riverBars(w.grid,bed,xy,altitude,wetShare,pebbly.a,1.-dirty);
       bankSlope=riverBank(w.grid,landNormal,terrainBend,pebbly.a,w.channel*(1.-dirty),wetShare,w.steep);
       bars=max(bars,bankSlope);
       if(bed.x>.01)w.shallow=mix(w.shallow,max(0.,wetShare-.485)*2.,w.channel);
       if(waterEdge>-31.)w.shallow=min(w.shallow,max(0.,-waterEdge*.09));
     }
   }
   vec3 under=col;
   float shore=water+(stones.r-.5)*.033+(clods.a-.5)*.010;
   // 高地河谷里，百米水域格与砾坡相交时会留下直而发黑的窄边。
   // 借已有岸边卵石和浅水反光把石滩连到水底，支流沙洲仍按原掩模露出。
   float upland=inland>.02?volcanicProvinces(xy).x*(1.-winter):0.;
   if(!mappedRiver&&(inland>.015&&!lakeOnly||bars>.01)){
     // 裸露的高地砾滩用大颗粒扫描，保留掠视时横向仍能分辨的石子。
     bool coarse=upland>.5&&bars>.01;
     float scale=coarse?.123:.51;
     float footprint=coarse?.307:.51/.29;
     vec3 shingle=dist<260.?textureGrad(photoGround,vec3(uvLocal*scale+fract(origin*scale),coarse?17.:9.),du*footprint,dv*footprint).rgb:vec3(.36,.35,.32);
     float grain=dot(shingle,vec3(.29,.59,.12));
     shingle=mix(shingle,vec3(dot(shingle,vec3(.33))),.4)*(.60+.34*macro.r+.30*middle.a);
     // 水道里的滩：冰川河是深色砾石，清水河的滩上长着草，露出原来的地面。
     if(bars>.01){
       float stone=dot(shingle,vec3(.33));
       vec3 gravel=barGravel(macro.r,vec4(middle.r,0.,0.,pebbly.a),stone,max(0.,waterEdge));
       gravel=uplandShingle(gravel,upland,middle.r,pebbly,stone,waterEdge);
       gravel*=1.+upland*clamp(3.78*(grain-.288)+.81*(stone-.26),-.64,1.03)*(1.-smoothstep(76.,150.,dist));
       shingle=mix(shingle,gravel,min(1.,bars*2.)*max(max(.4,w.silt),upland));
     }
     // 水边一圈被浸湿的石子：越近水线越黑，和水底接上。
     float soaked=smoothstep(.40,.50,shore)*(1.-bars),edge=smoothstep(.415,.47,shore)*inland*(1.-snowCover)*(1.-winter);
     float bank=upland*smoothstep(.16,.40,shore)*(1.-snowCover);
     edge=max(edge,bank);
     soaked*=1.-.45*bank;
     float gravel=max(edge*.86,(.30+.70*w.silt)*smoothstep(.05,.35,bars)*.94*smoothstep(.46,.52,water)*(1.-snowCover));
     if(!lakeOnly)gravel*=1.-.74*bankSlope*(1.-upland);
     // 水域格的陆侧没有植被分类，缓存会补成草色。湖滩接续干砾，临水才浸暗。
     if(w.channel<1.||lagoonShore>0.){
       float strand=smoothstep(.16,.41,shore+.09*(pebbly.r-.5));
       float lake=max(lagoonShore,strand*(1.-w.channel)*(1.-bars))*(1.-snowCover)*(1.-smoothstep(1500.,4000.,dist));
       float grit=.52+1.25*grain+.28*(stones.r-.5)+.21*clods.a;
       shingle=mix(shingle,vec3(.259,.254,.245)*grit,lake);
       soaked=mix(soaked,smoothstep(.04,.61,shore+.17*(clods.a-.5)),lake);
       gravel=max(gravel,lake);
     }
     col=mix(col,illuminate(shingle*mix(vec3(.80,.80,.79),vec3(.52,.51,.47),soaked),diffuse,visibility),gravel);
   }
   float lagoonEdge=lagoonShore*smoothstep(.01,.14,inland)*(1.-smoothstep(1.3,1.9,altitude));
   float film=iceLagoonFilm(inland,pebbly.a,max(lagoonEdge,.78*upland),V.y);
   film=film*(1.-bars)+barFilm(upland,w.silt,bars,pebbly.a,waterEdge,V.y);
   float waterAA=max(clamp(fwidth(shore),.006,.05),max(.17*lagoonEdge,.085*upland));
   // 薄水膜与主水面共用反射，完全露出的滩跳过波纹、倒影和白沫。
   float share=inland>.02||w.sea<.01?smoothstep(.50-waterAA,.50+waterAA,shore)*(1.-bars):water;
#if LOW_TERRAIN == 1
   if(film>0.&&winter<.01){
     col=mix(col,horizonColor(reflect(-V,n)),film*waterFresnel(V.y,.08));
     film=0.;
   }
#endif
   share=mappedRiver&&seaCover<.01?inland:mix(film,1.,share);
   if(share>0.){
     bool rolling=w.sea>.01&&surfZone>0.&&fringe>-190.;
     vec2 lean=vec2(0.);float foam=0.,bubbles=0.,face=0.;
     if(rolling){
       float breaker=surfZone*waterPixel.breaker;
       foam=surfFoam(surf)*breaker;bubbles=surfBubbles(surf)*breaker;
       // 浪坡按解析式给法线，和顶点抬起来的是同一个函数，粗网格上也有陡坡。
       float c=sqrt(.6*surf.offshore+1.),grain=.5+.7*fwidth(fringe);
       Surf ahead=surf;ahead.age+=1./c;ahead.ahead-=1./c;
       float rise=surfLift(ahead,grain)-surfLift(surf,grain);
       lean=swellDirection(xy)*clamp(-rise,-.75,.75)*(1.-calm);
       face=max(0.,rise)*(1.-foam);
     }
     vec3 liquid=shadeWater(under,w,xy,V,dist,visibility,foam,bubbles,lean,macro,riverBed?smoothstep(126.,360.,dist):0.);
     // 将破未破的前坡薄，光从背后透过来。
     // 立起来的前坡看不到天，比周围暗。
     liquid*=1.-.42*min(1.,face*1.3);
     if(face>.02)liquid=mix(liquid,illuminate(vec3(.20,.47,.43),.5+.5*max(0.,dot(-V,sun)),visibility),min(.55,face*1.1)*(1.-.75*cloud)*smoothstep(.7,1.6,surf.next));
     if(iceBed)liquid=glacierEcho(liquid,xy,V,visibility);
     liquid=frozenWater(liquid,xy,V,w.flow,inland,w.channel,dist,visibility);
     col=mix(col,liquid,share);
   }
   water*=1.-bars;
 }
 ${lakeReflection}
 if(nearFord)col=fordColor(col,local,V,course,fordEdge);
#endif
 ${iceSwash}
 col*=carContact(local);
 float covered=smoothstep(.45,.55,water);
 vec3 extra=groundLamp(mix(lampBase,mix(waterGlow,waterAlbedo,waterIsIce),covered),snowCover*(1.-covered))*headLight(local,lampNormal,.12+.22*winter);
 float frosted=snowCover*(1.-covered*(1.-waterIsIce));
 if(frosted>.1&&dist<170.){
  col=mix(col,illuminate(vec3(.85,.88,.90),.35,visibility),groundDrift(vec2(local.x,-local.z),origin-vec2(500000.,400000.),dist)*.55*frosted);
  vec3 HL=normalize(headP-local);
  extra+=frosted*.8*(vec3(1.,.93,.80)*iceSparkle(local,V,lampNormal,HL,dist)*min(1.,beamLobe(-HL)*2.)*step(.01,headK.x)+(daylight*visibility+moon.w*.5)*iceSparkle(local,V,lampNormal,keyDir,dist));
 }
 col=haze(col,-V,dist,altitude,slopeCloud(xy,altitude,dist));
 pixel=vec4(finishColor(col,extra*airTransmit),1);
}
#endif
`;
