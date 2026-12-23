import { tuffGLSL } from './coast-rocks.js';
import { carContactGLSL } from './road-cars.js';
import { parkingGLSL } from './reynis-parking.js';
import { fallsDesertGLSL } from './falls-ground.js';
import { basaltGLSL } from './basalt.js';
import { localSunlightGLSL } from './sunlight.js';
import { mountainLightGLSL } from './mountain-light.js';
import { mineralPools } from './geothermal.js';
import { meadowGLSL, meadowTerrain, meadowLowTerrain } from './meadow-ground.js';
import { frozenGroundGLSL, snowLightGLSL } from './frozen-ground.js';
import { stokksnesGLSL } from './stokksnes.js';
import { shoreGroundGLSL, surfGLSL } from './shore-ground.js';
import { waterSurfaceGLSL } from './water-surface.js';
import { waterShadeGLSL } from './water-shade.js';
import { harbourGLSL, harbourPortGLSL, townDryGLSL } from './harbours.js';
import { volcanicGLSL } from './volcanic-ground.js';
import { photoGLSL } from './photo-ground.js';
import { fordGLSL } from './ford.js';
import { snowGLSL } from './road-state.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { palette } from './classes.js';

export const landMaterial = `
${airGLSL}
#if LOW_TERRAIN == 1
#define detailLevel 0.
#endif
${shadowGLSL}
uniform vec4 roadWx;uniform vec3 keyDir;
${snowGLSL}
${fordGLSL}
in vec3 local,landNormal;in vec2 xy,coastal;in float altitude,ridgeLight,terrainBend;
out vec4 pixel;
${photoGLSL}
${basaltGLSL}
${mountainLightGLSL}
${localSunlightGLSL}
${mineralPools}
${volcanicGLSL}
${tuffGLSL}
${shoreGroundGLSL}
uniform vec2 carXY,carDir,origin;${carContactGLSL}
${surfGLSL}
${waterSurfaceGLSL}
${frozenGroundGLSL}
${snowLightGLSL}
// 潮水漫得到的滩、地热区不积雪。
float snowBare(float shore,float height){return 1.-(1.-smoothstep(9.,24.,shore))*(1.-smoothstep(2.2,5.,height));}
uniform bool debugMap,reflecting;uniform sampler2D lakeMirror;
uniform vec2 hydroSize,aoSize;
float mapByte(ivec2 p,vec2 size,int offset){
 ivec2 k=clamp(p,ivec2(0),ivec2(size)-1);
 int i=offset+k.x+k.y*int(size.x),w=textureSize(geoMaps,0).x;
 return texelFetch(geoMaps,ivec3(i%w,i/w,3),0).r;
}
float ambientMap(vec2 p){
 ivec2 a=ivec2(floor(p));vec2 f=fract(p);int offset=int(hydroSize.x*hydroSize.y);
 return mix(mix(mapByte(a,aoSize,offset),mapByte(a+ivec2(1,0),aoSize,offset),f.x),
            mix(mapByte(a+ivec2(0,1),aoSize,offset),mapByte(a+1,aoSize,offset),f.x),f.y);
}
uniform mat4 mirrorMatrix;uniform float mirrorHeight,mirrorValid;
const vec3 palette[10]=vec3[10](${palette.map((c) => 'vec3(' + c.map((n) => (n / 255).toFixed(4)).join(',') + ')').join(',')});
${parkingGLSL}
float reynisSand(vec2 p){
 return float(p.x>497280. && p.x<498160. && p.y<322090.)*
   (1.-smoothstep(-6.,2.,p.y-322088.+.33*(p.x-497730.)))*(1.-smoothstep(8.,14.,altitude));
}
${harbourGLSL}
${harbourPortGLSL}
${townDryGLSL}
float weight(ivec4 ids,vec4 w,int code){return dot(vec4(equal(ids,ivec4(code))),w);}
${meadowGLSL}
${fallsDesertGLSL}
${waterShadeGLSL}
${stokksnesGLSL}
#if LOW_TERRAIN == 1
void main(){
 int id=int(classAt(xy));
 if(id<3 && fallsMeadow(xy))id=6;
 if(id==1 && fallsDry(xy,altitude))id=6;
 if(debugMap){pixel=vec4(palette[id],1.);return;}
 vec3 V=normalize(cameraPosition-local),N=normalize(landNormal);
 float d=length(cameraPosition-local);
 vec2 frame=mountainSurface(N,d);
 float coast=localCoast(xy,(255.*coastGrid((xy-gridOrigin)/200.)-127.)*3.);
 coast=mix(coast,max(coast,60.),townDry(xy));
 float sea=(1.-smoothstep(-2.,2.,coast))*(1.-smoothstep(1.8,5.,altitude));
 vec4 broad=texture(field,xy*.008);
 float lakeShore=(1.-smoothstep(1600.,4800.,length(xy-vec2(637702.,397165.))));
 // 百米水域格是方的：坡上、滩上高出水面的部分按高程还给陆地。
 float lake=0.,cover=0.;
 if(id==1){
   // 和物理同一条水线：四角双线性过半才是水，水深随它加深，岸是斜着切过去的。
   vec2 g=(xy-gridOrigin)/100.,f=fract(g);vec2 at=gridOrigin+floor(g)*100.;
   vec4 wet=vec4(classAt(at),classAt(at+vec2(100.,0.)),classAt(at+vec2(0.,100.)),classAt(at+100.));wet=1.-min(vec4(1.),abs(wet-1.));
   cover=mix(mix(wet.x,wet.y,f.x),mix(wet.z,wet.w,f.x),f.y);
   lake=smoothstep(.46,.52,cover+.05*(broad.a-.5));
 }
 lake*=(1.-smoothstep(.002,.048,1.-N.y))*(1.-townDry(xy))*(1.-lakeShore*smoothstep(.5,1.3,altitude));
 float steepness=length(N.xz)/N.y,snow=0.,visibility=1.;
 float calm=harbourCalm(xy),surfZone=(1.-calm)*float(id!=1)*(1.-smoothstep(5.,8.,altitude));
 Surf surf;surf.reach=-1.;surf.wetEdge=3.;
 if(coast>-190.&&coast<60.&&surfZone>0.)surf=surfAt(xy,coast,coastal.y,seconds);
 vec3 col,lampBase;
 vec2 groundMeters=vec2(local.x,-local.z);
 // 整片都是水的像素不算地面。
 if(lake>.99||(sea>.99&&coast<-8.)){
  visibility=localSunlight(local);col=lampBase=illuminate(vec3(.17,.168,.162),.6,visibility);
 }else{
 Hillside hill=hillside(xy,altitude,N,d,float(id==2));
 N=hillNormal(N,hill);
 vec3 aerialColor=islandColor(xy);
 snow=snowField(float(id==9)*(1.-freshAsh(xy)*(1.-winter)),smoothstep(950.,1220.,altitude)*(1.-freshAsh(xy)*(1.-winter)),aerialColor,N,frame.x,hill,broad.r,broad.a);
 snow*=mix(1.,snowBare(coast+14.*(broad.a-.5),altitude),winter);
 snow*=1.-thawed(xy,broad.a-.5);
 bool parking=reynisParking(xy);
 float port=harbourPort(xy);
 int baseLayer=(id==4||coast<16.)&&port<.5||reynisSand(xy)>.5||parking?1:id==3||id==8?2:id==5?0:3;
 int layer=id==2?8:id==9||snow>.65?7:baseLayer;
 float plantPixel=max(length(dFdx(groundMeters)),length(dFdy(groundMeters)));
 vec2 uv=groundMeters*.22+fract(origin*.22);
 vec3 ground=texture(photoGround,vec3(uv,float(layer))).rgb;
 if(layer==7&&id!=9&&snow<.94)
   ground=mix(texture(photoGround,vec3(uv,float(baseLayer))).rgb,ground,smoothstep(.35,.94,snow));
 float grain=broad.r;
 vec3 dry=surveyColor(ground,aerialColor,(.32+.56*smoothstep(12.,260.,d))*(1.-snow)*float(layer<7));
 ${meadowLowTerrain}
 volcanicLow(dry,xy,altitude,N,d,id,(1.-snow)*(1.-mossHabitat)*float(layer!=1&&layer<7),broad);
 hillsideCover(dry,hill,N,altitude,steepness,(1.-snow)*(1.-sea)*float(id!=2),d,broad,texture(field,groundMeters*.013+fract(origin*.013)));
 lagoonHills(dry,xy,(1.-snow)*(1.-sea)*float(id!=2),broad.a);
 dry*=mix(vec3(1.),massifTone(altitude,steepness,d),(1.-snow)*(1.-sea)*float(id!=2));
 vec4 lowResponse=vec4(.5,.5,.78,1.);
 float wetEdge=surf.wetEdge;
 float damp=beachMoisture(coast,altitude,wetEdge,broad.a)*(1.-port);
 if(layer==1&&!parking){
   vec4 clods=texture(field,groundMeters*.083+fract(origin*.083));
   volcanicSand(dry,lowResponse,groundMeters,origin,coast,altitude,max(wetness,damp),1.-snow,d,broad,clods);
 }
 if(id==4)braidedPlain(dry,xy,altitude,1.-N.y,(1.-snow)*(1.-sea),broad.arga);
 if(coastal.x>0. && xy.x>600000. && coast<75. && altitude<17. && id!=8){
   float shingle=coastal.x*(1.-smoothstep(14.,68.,coast))*(1.-smoothstep(6.,17.,altitude))*(1.-snow);
   dry=mix(dry,vec3(.31,.34,.34)*(.56+.78*broad.a+.34*ground.g)*(1.-.32*max(wetness,damp)),.76*shingle);
 }
 dry=mix(dry,vec3(.17,.205,.085)*(.7+.6*broad.a),port*float(id==4)*(1.-snow));
 dry=mix(dry,quayPaving(xy,broad.a),port*(1.-smoothstep(14.,24.,coast))*(1.-snow));
 // 低档地面也要和高档一样：冰河湖岸是黑灰砂，不是草。
 dry=mix(dry,vec3(.115,.118,.122)*(.75+.55*broad.r),lakeShore*(1.-smoothstep(8.,40.,altitude))*(1.-snow));
 vec2 dyrLow=dyrRockAt(xy,1.-N.y,altitude);
 if(dyrLow.x>.001)dry=mix(dry,dyrTuff(vec3(local.x,altitude,local.z),.35),dyrLow.x*(1.-.7*snow));
 frozenLand(dry,N,xy,snow,float(id==2),d,hill);
 dry=mix(fallsAutumn(desertGravel(dry,xy,groundMeters,d,1.-N.y,altitude),xy,1.-N.y,altitude,winter),dry,snow);
 float openSky=ambientMap((xy-gridOrigin)/800.)*(.48+.84*hill.hollow)*(1.-.17*smoothstep(.016,.19,-frame.x));
 visibility=localSunlight(local);
 lampBase=dry*(.86+.28*grain);
 moonDiffuse=max(0.,dot(N,moon.xyz));
 col=mountainLight(lampBase,mix(max(0.,dot(N,sun)),max(0.,(dot(N,sun)+.30)/1.30),snow),visibility,openSky);
 col=mix(col,snowLight(lampBase,col,N,visibility,mix(1.,openSky,.35)),snow);
 if(coast>-6.&&coast<40.&&surfZone>0.&&sea<1.)col=shadeSwash(col,col,surf,xy,coast,V,visibility,surfZone*(1.-snow)*damp);
 if(layer==1)col=stokksnesFilm(col,xy,V,1.,visibility,coast-8.,altitude,d);
 }
 if(sea>.01||lake>.01){
   int code=riverCode(xy);
   Water w;
   w.inland=float(lake>.01);w.sea=w.inland>.5?0.:1.;w.fringe=coast;w.fetch=coastal.y;w.calm=calm;w.channel=0.;w.silt=0.;
   if(w.inland>.5){vec2 nature=riverNature(xy);w.channel=nature.x;w.silt=max(nature.y,fallsSilt(xy));}
  w.steep=steepness;w.flow=riverFlow(code,vec2(.914,.406));w.shallow=max(0.,cover-.485)*2.;
   if(w.inland>.5){
     float bars=riverBars(w,xy,d,altitude,cover,broad.a);
     w.shallow=mix(w.shallow,clamp(-waterEdge*.09,0.,1.),min(1.,bars*4.));lake*=1.-bars;
     vec4 grit=texture(field,groundMeters.yx*.0113+fract(origin.yx*.0113));
     col=mix(col,illuminate(mix(vec3(.205,.240,.105)*(.7+.6*broad.r),barGravel(broad.r,grit,.5,max(0.,waterEdge)),w.silt),max(0.,sun.y),visibility),max(bars,1.-smoothstep(.5,.62,cover))*mix(.75,.90,w.silt)*(1.-snow));
   }
   bool rolling=w.sea>.5&&surfZone>0.&&coast>-190.;
   vec3 water=shadeWater(col,w,xy,V,d,visibility,rolling?surfFoam(surf)*surfZone:0.,rolling?surf.broken*exp(-surf.age/7.):0.,vec2(0.),broad);
   if(lake>.01&&winter>.01)water=frozenWater(water,xy,V,w.flow,1.,w.channel,d,visibility);
   col=mix(col,water,lake>.01?smoothstep(.35,.65,lake):sea);
 }
 col=fordWater(col,local,V);
 col*=carContact(local);
 vec3 E=headLight(local,N,.12+.22*winter);
 col=haze(col,-V,d,altitude);
 pixel=vec4(finishColor(col,toScene(lake>.5?mix(waterGlow,waterAlbedo,waterIsIce):lampBase)*E*airTransmit),1.);
}
#else
void main(){
 if(patchVisible&&!reflecting&&!patchPass){
   vec2 r=(xy-reliefRegion.xy)/reliefRegion.w;
   // 补丁边缘和底层三角形的折线不完全重合，留一格重叠以封住掠视山坡上的像素缝。
   if(min(min(r.x,r.y),reliefRegion.z-1.-max(r.x,r.y))>1.)discard;
 }
 int id=int(classAt(xy));if(debugMap){pixel=vec4(palette[id],1);return;}
 if(reflecting && altitude<mirrorHeight+.35)discard;
 vec3 V=normalize(cameraPosition-local),n=normalize(landNormal);
 float dist=length(cameraPosition-local);
 vec2 frame=mountainSurface(n,dist);
 float slope=1.-n.y;
 mat2 rot=mat2(.81,.586,-.586,.81);
 vec4 basin=texture(field,rot*xy*.000071);
 vec4 macro=texture(field,xy*.00039+basin.ra*.69);
 vec4 middle=texture(field,rot*xy*.0068+macro.ra*.67+basin.ar*.48);
 float aerial=smoothstep(135.,850.,dist);
 middle=mix(middle,.55*macro+.45*basin,aerial*.78);
 vec2 uvLocal=vec2(local.x,-local.z);
 vec4 stones=texture(field,rot*uvLocal*.031+fract(rot*origin*.031)+middle.ar*.23);
 vec4 clods=texture(field,uvLocal*.083+fract(origin*.083)+stones.ar*.065);

 vec2 grid=(xy-gridOrigin)/100.+(middle.ar-.5)*.28;
 vec2 base=gridOrigin+floor(grid)*100.,f=smoothstep(.0,1.,fract(grid));
 ivec4 ids=ivec4(classAt(base),classAt(base+vec2(100,0)),classAt(base+vec2(0,100)),classAt(base+100.));
 if(fallsDry(xy,altitude)) ids=ivec4(mix(vec4(ids),vec4(6.),vec4(equal(ids,ivec4(1)))));
 vec4 w=vec4((1.-f.x)*(1.-f.y),f.x*(1.-f.y),(1.-f.x)*f.y,f.x*f.y);
 float coast=(255.*coastGrid((xy-gridOrigin)/200.)-127.)*3.;
 coast=localCoast(xy,coast);
 // 城里漫到路上房前的水抠掉（harbours.js）。
 float dryTown=townDry(xy);coast=mix(coast,max(coast,60.),dryTown);
 float shoreNoise=coastalRelief?7.+(middle.r-.5)*1.8:middle.r*6.+macro.r*10.;
 float fjordCoast=coastal.x*float(xy.x>600000.);
 shoreNoise+=fjordCoast*(1.-smoothstep(0.,80.,abs(coast)))*(10.*(middle.r-.5)+5.*(stones.a-.5));
 float sea=1.-smoothstep(-2.,2.,coast+shoreNoise-8.);
 float sandCover=max(weight(ids,w,4),1.-smoothstep(9.,45.,coast+shoreNoise-8.));
 if(coastalRelief && altitude<13.)sandCover=max(sandCover,1.-smoothstep(25.,80.,coast));
 float port=harbourPort(xy),wetShare=weight(ids,w,1);
 float fringe=coast+shoreNoise-8.,calm=harbourCalm(xy);
 vec3 col=vec3(0.),lampBase=vec3(.05),lampNormal=n;
 float snowCover=0.,inland=0.,diffuse=max(0.,sun.y),visibility=1.,sand=0.;
 // 一列列浪只算一次：沙滩的湿痕、水舌和水面的白浪读同一份。
 Surf surf;surf.reach=-1.2;surf.wetEdge=3.;
 float surfZone=(1.-calm)*(1.-smoothstep(5.,8.,altitude));
 if(fringe>-190.&&fringe<60.&&surfZone>0.)surf=surfAt(xy,fringe,coastal.y,seconds);
 float wetEdge=surf.wetEdge;
 float lagoonShore=1.-smoothstep(1600.,4800.,length(xy-vec2(637702.,397165.)));
 // 四角都是水、离岸够远：整段地面的取图和混合都不走，直接画水。
 bool lakeOnly=slope<.002&&all(equal(ids,ivec4(1)))&&(altitude<10.||length(xy-vec2(637702.,397165.))>11000.)&&(altitude<.5||lagoonShore<.01)&&length(xy-vec2(474557.9,336455.6))>300.&&length(xy-vec2(296191.56,498726.18))>52.;
 bool openWaterOnly=dryTown<.01&&(lakeOnly||(fringe<-7.&&altitude<1.1&&all(lessThan(ids,ivec4(2)))));
 // 湖面本身不进倒影图，否则远处的水域格在倒影里是一个个方块。
 if(reflecting&&lakeOnly)discard;
 if(openWaterOnly){
  inland=float(lakeOnly);
  if(!reflecting)visibility=localSunlight(local);
  col=lampBase=illuminate(vec3(.17,.168,.162),.6,visibility);
 }else{
 sandCover*=1.-port;
 float carpark=float(reynisParking(xy));
 sandCover=max(sandCover,max(reynisSand(xy),carpark));
 float ice=weight(ids,w,2),snow=weight(ids,w,9);
 float rock=weight(ids,w,3)+snow;
 float westLava=mossyLava(xy)*(1.-smoothstep(.06,.17,slope));
 float moss=clamp(weight(ids,w,5)+rock*westLava+weight(ids,w,6)*westLava*.65,0.,1.);
 vec3 facet=normalize(cross(dFdx(local),dFdy(local))+vec3(0.,1e-12,0.));
 if(facet.y<0.)facet=-facet;
 float cliff=1.-smoothstep(.67,.88,mix(n.y,min(n.y,facet.y),.20*(1.-smoothstep(50.,420.,dist))));
 Hillside hill=hillside(xy,altitude,n,dist,ice);
 float steepness=length(n.xz)/n.y;
 n=hillNormal(n,hill);
 vec2 provinces=volcanicProvinces(xy);
 float rhyolite=provinces.x,hot=provinces.y;
 sandCover=max(sandCover,lagoonShore*(1.-smoothstep(8.,40.,altitude)));
 moss*=1.-sandCover;
 // 赫克拉的残雪成条，在 mountain-light 里画，不盖整个雪帽。
 float crest=smoothstep(960.-autumn*350.,1260.-autumn*350.,altitude+macro.r*155.-cliff*165.)*(1.-freshAsh(xy)*(1.-winter));
 vec2 surveyUV;
 vec3 aerialColor=islandColor(xy,surveyUV);
 snowCover=snowField(snow*(1.-freshAsh(xy)*(1.-winter)),crest,aerialColor,n,frame.x,hill,basin.r,middle.a);
 snowCover*=mix(1.,snowBare(coast+14.*(middle.a-.5),altitude)*(1.-.9*hot),winter);
 snowCover*=1.-thawed(xy,middle.a-.5);
 float steep=cliff*(1.-max(ice,snowCover));
 float urban=weight(ids,w,8);
 float weights[9];
 weights[0]=moss;weights[1]=sandCover;weights[2]=max(rock*(1.-moss),urban);
 weights[3]=max(.001,1.-moss-rock-sandCover-urban);weights[4]=0.;
 weights[5]=rhyolite*max(rock,cliff);weights[6]=hot;
 weights[7]=snowCover;weights[8]=ice;
 for(int i=0;i<5;i++)weights[i]*=(1.-max(hot,rhyolite*rock));
 for(int i=0;i<7;i++)weights[i]*=(1.-max(ice,snowCover));
 int first=0,second=1;
 for(int i=1;i<9;i++)if(weights[i]>weights[first])first=i;
 second=first==0?1:0;
 for(int i=0;i<9;i++)if(i!=first&&weights[i]>weights[second])second=i;
 vec2 baseUV=uvLocal*.29+fract(origin*.29);
 vec2 macroUV=rot*xy*.011+(macro.ar-.5)*.9+(basin.ra-.5)*2.;
 vec2 du=dFdx(uvLocal)*.29,dv=dFdy(uvLocal)*.29;
 // 在地表混合的可变循环外求导，让相邻片元选取一致的纹理层级。
 vec2 wanderUV=macroUV*.041;
 vec2 wanderDx=dFdx(wanderUV),wanderDy=dFdy(wanderUV);
 vec2 wander=vec2(0.);
 if(dist<155. && detailLevel>=.5)
   wander=textureGrad(field,wanderUV,wanderDx,wanderDy).ra*(1.-smoothstep(80.,155.,dist));
 Footprint broadUV=footprint(macroUV+wander*2.8),toneUV=footprint(macroUV*.126+wander);
 Sample material=Sample(vec3(0.),vec4(.5,.5,.78,.96),0.);
 float mw=first==0?1.:0.;
 int layers=steep>=.999?0:(weights[second]>.008?2:1);
 for(int i=0;i<layers;i++){
   int id=i==0?first:second;
   Sample layer=scan(id,baseUV,du,dv,broadUV,toneUV,dist);
   if(i==0)material=layer;
   else{
     float share=weights[second]/(weights[first]+weights[second]);
     float blend=smoothstep(.12,.88,share+(layer.height-material.height)*.43);
     material.color=mix(material.color,layer.color,blend);
     material.response=mix(material.response,layer.response,blend);
     mw=mix(mw,second==0?1.:0.,blend);
   }
 }
 col=material.color*(.94+.24*basin.r+.28*macro.r);
 col*=mix(vec3(1.),vec3(1.11,.71,.47),mw*autumn*(.49+.51*middle.r));
 col*=mix(vec3(1.),vec3(.82,.95,.80),float(first==3)*(.28+.46*macro.r));
 float bare=1.-max(snowCover,ice);
 float medium=smoothstep(10.,220.,dist);
 inland=lakeBoundary(xy,base,ids,weight(ids,w,1),surveyUV,aerialColor,dist)*(1.-smoothstep(.002,.048,slope));
 if(fallsDry(xy,altitude))inland=0.;
 inland*=1.-dryTown;
 // 冰河湖通海，水面就在零米：百米水域格盖到滩上的部分按高程还给陆地。
 inland*=1.-lagoonShore*smoothstep(.5,1.3,altitude+.6*(middle.r-.5));
 // 数据里冰舌下段标成了水：冰河湖周围高出湖面的“水面”按冰处理。
 float tongue=smoothstep(10.,28.,altitude)*(1.-smoothstep(9000.,11000.,length(xy-vec2(637702.,397165.))));
 ice=max(ice,inland*tongue);inland*=1.-tongue;
 vec3 substrate=col;
 col=surveyColor(col,aerialColor,(.34+.53*medium)*bare*(1.-carpark));
 float grainLight=dot(substrate,vec3(.25,.61,.14));
 col*=1.+bare*medium*clamp((grainLight-.30)*1.1,-.19,.23);
 float snowRelief=.79+.30*dot(aerialColor,vec3(.25,.61,.14));
 col*=mix(1.,mix(snowRelief,1.,.7*winter),max(ice,snowCover));
 col*=mix(vec3(1.),vec3(1.13,.89,.66),autumn*bare*(mw+float(first==3))*.65);
 ${meadowTerrain}
 if(steep>.001){
   vec3 rockNormal=normalize(mix(n,facet,.18*(1.-smoothstep(50.,420.,dist))));
   vec3 wall=basaltFace(vec3(xy.x,altitude,-xy.y),rockNormal);
   col=mix(col,surveyColor(wall,aerialColor,.44*medium),steep);
   material.response=mix(material.response,vec4(.5,.5,.78,.96),steep);
 }
 volcanicSurface(col,material.response,grassyRelief,xy,altitude,n,frame.x,dist,
   vec4(max(0.,moss-mossHabitat)*(1.-steep),rock*(1.-moss)*(1.-steep),rhyolite*max(rock,cliff),hot)*bare*(1.-carpark)*(1.-max(sea,inland)),macro,stones,clods);
 silicaSinter(col,grassyRelief,xy,stones,clods,bare*(1.-carpark));
 float craterZone=1.-smoothstep(95.,152.,length(xy-vec2(407930.,394450.)));
 col=mix(col,col*vec3(1.44,.79,.67)+vec3(.085,.014,.008),craterZone*.84*(1.-winter));
 float damp=beachMoisture(fringe,altitude,wetEdge,clods.a)*(1.-port);
 float wet=max(wetness,damp*sandCover);
 sand=clamp(sandCover*bare*(1.-max(sea,inland))*(1.-carpark)*(1.-steep),0.,1.);
 float sandHeight=volcanicSand(col,material.response,uvLocal,origin,fringe,altitude,wet,sand,dist,middle,clods);
 braidedPlain(col,xy,altitude,slope,sand,middle);
 col*=1.-wet*(.31-.21*sand)*(1.-snowCover);
 // 港区里归到沙滩类的地面实地是草坡。
 col=mix(col,vec3(.17,.205,.085)*(.7+.6*middle.r),port*weight(ids,w,4)*(1.-max(sea,inland))*(1.-snowCover));
 col=mix(col,quayPaving(xy,middle.r),port*(1.-smoothstep(14.,26.,coast+shoreNoise-8.))*(1.-max(sea,inland))*(1.-snowCover));
 vec2 detailN=(material.response.rg-.5)*2.;
 n=normalize(n+vec3(detailN.x,0.,-detailN.y)*(1.-smoothstep(80.,400.,dist))*(.66+cliff*.7));
 float reliefHeight=grassyRelief+sandHeight;
 vec3 dx=dFdx(local),dy=dFdy(local);
 vec3 acrossSlope=cross(dy,n),alongSlope=cross(n,dx);
 float area=dot(dx,acrossSlope);
 vec3 gradient=(acrossSlope*dFdx(reliefHeight)+alongSlope*dFdy(reliefHeight))*sign(area)/max(abs(area),.00001);
 n=normalize(n-clamp(gradient,vec3(-.48),vec3(.48)));
 // 细屑积存在实测凹坡，裸露岩肩和坡脚保留各自的底色。
 float hollow=smoothstep(.012,.16,-frame.x),shoulder=smoothstep(.018,.19,frame.x);
 float upland=smoothstep(.02,.16,slope)*bare*(1.-inland)*(1.-sea)*(1.-carpark);
 float talus=upland*hollow*(.24+.40*rock)*(.65+.35*macro.r);
 col=mix(col,col*vec3(.82,.84,.84)+vec3(.034,.024,.018),talus);
 col*=1.+upland*(.08*shoulder-.07*hollow);
 float hillCover=bare*(1.-max(inland,sea))*(1.-max(urban,sandCover))*(1.-max(hot,rhyolite));
 float turf=clamp(weight(ids,w,6)+weight(ids,w,7)+moss,0.,1.)*(1.-.76*max(vegetationCover.r,vegetationCover.g));
 rockOutcrops(col,n,xy,altitude,frame.x,slope,hillCover*(1.-steep*.55),turf,dist,macro);
 plainRelief(col,n,xy,slope,hillCover*(1.-steep),dist,stones);
 hillsideCover(col,hill,n,altitude,steepness,hillCover+rhyolite*.35*bare,dist,macro,stones);
 lagoonHills(col,xy,bare*(1.-sea)*(1.-carpark),stones.a);
  col*=mix(vec3(1.),massifTone(altitude,steepness,dist),bare*float(id!=2));
 frozenLand(col,n,xy,snowCover,ice,dist,hill);
 col=mix(col,fallsAutumn(desertGravel(col,xy,uvLocal,dist,slope,altitude),xy,slope,altitude,winter),(1.-max(sea,inland))*(1.-snowCover));
 snowLedges(col,hill,altitude,steepness,snowCover*(1.-ice),dist,macro,stones);
 // 迪霍拉里：岬角的陡坡和海里的小岛露岩，颜色和石拱网格一致（coast-rocks.js）。
 vec2 dyr=dyrRockAt(xy,slope+.05*(middle.r-.5),altitude);
 float dyrIslet=dyr.y;
 if(dyr.x>.001)
   col=mix(col,dyrTuff(vec3(local.x,altitude,local.z),dot(texture(photoGround,vec3(uvLocal*.11,2.)).rgb,vec3(.27,.61,.12))),dyr.x*(1.-.7*snowCover));
 float landAO=ambientMap((xy-gridOrigin)/800.);
 float openSky=landAO*(.48+.84*hill.hollow)*(1.-.19*hollow)*(.88+.12*max(0.,n.y));
 vec2 lightUV=sunlightUV(local);
 float localWeight=sunlightCoverage(lightUV);
 visibility=localWeight>0.?mappedSunlight(lightUV,local.y):1.;
 if(localWeight<1.)visibility=mix(mountainShadow(dist,frame.y)*cloudShade(xy),visibility,localWeight);
 visibility*=castVisibility(local);
 diffuse=mix(max(0.,dot(sun,n)),max(0.,(dot(sun,n)+.30)/1.30),snowCover);
 lampBase=col;lampNormal=n;
 moonDiffuse=max(0.,dot(n,moon.xyz));
 col=mountainLight(col,diffuse,visibility,openSky)*material.response.a;
 col=mix(col,snowLight(lampBase,col,n,visibility,mix(1.,openSky,.35))*mix(1.,material.response.a,.3),snowCover);
 if(fjordCoast>.001 && fringe<86. && altitude<17.){
   // 湾内滩脊的向海脚部被潮水浸暗，较高的砾石舌依坡面和冲沟间断露出。
   float terrace=fringe-11.*(middle.a-.5)-23.*(macro.r-.5);
   float toe=1.-smoothstep(12.,69.,terrace);
   float coverage=fjordCoast*toe*(1.-smoothstep(6.,17.,altitude))*(1.-max(sea,inland))*bare*(1.-urban);
   float blocks=smoothstep(.26,.74,.43*middle.a+.28*macro.r+.29*stones.a+frame.x*.21);
   vec3 pebble=textureGrad(photoGround,vec3(uvLocal*.51+fract(origin*.51),9.),du*(.51/.29),dv*(.51/.29)).rgb;
   float chips=dot(pebble,vec3(.25,.61,.14));
   vec3 debris=mix(vec3(.209,.238,.248),vec3(.426,.449,.441),blocks)*(.62+1.20*chips);
   float tide=(1.-smoothstep(wetEdge-.5,wetEdge+7.,terrace))*(1.-smoothstep(.8,6.,altitude));
   col=mix(col,illuminate(debris*(1.-.40*max(wetness,tide)),diffuse,visibility),coverage*(.48+.50*blocks));
 }
 vec3 R=reflect(-V,n);
 float fres=pow(1.-max(0.,dot(V,n)),4.);
 col+=wet*(horizonColor(R)*fres*(1.-material.response.b*.7)*.53+vec3(1.,.83,.65)*pow(max(0.,dot(R,sun)),72.)*.58*visibility)*daylight;
 if(sand>.01&&fringe>-14.&&fringe<40.&&surfZone>0.)col=shadeSwash(col,lampBase,surf,xy,fringe,V,visibility,surfZone*sand*(1.-snowCover));
 col=stokksnesFilm(col,xy,V,sand,visibility,fringe,altitude,dist);
 if(carpark>.5)col=illuminate(texture(photoGround,vec3(uvLocal*.73,2.)).rgb*vec3(.68,.66,.65),diffuse,visibility);
 vec2 sk=xy-vec2(474557.9,336455.6);
 float riverAlong=dot(sk,vec2(-.551,-.834)),across=dot(sk,vec2(.834,-.551));
 float bend=riverAlong*.31+8.*sin(riverAlong*.019);
 float skBank=smoothstep(-8.,14.,riverAlong)*(1.-smoothstep(255.,286.,riverAlong))*(1.-smoothstep(21.,50.,abs(across-bend)));
 float apron=max(skBank,1.-smoothstep(122.,158.,length(xy-vec2(450974.4,346034.6))));
 if(apron>.001 && slope<.36){
   vec3 stone=texture(photoGround,vec3(xy*.64,skBank>.01?9.:2.)).rgb*vec3(.72,.74,.73);
   // 塞里亚兰崖前是草地，碎石只在水潭和小路边。
   float meadowed=(1.-skBank)*smoothstep(27.,44.,length(xy-vec2(450974.4,346034.6))+16.*(middle.r-.5)+9.*(stones.a-.5));
   if(meadowed>.01)stone=mix(stone,surveyColor(texture(photoGround,vec3(xy*.29,3.)).rgb,vec3(.375,.455,.185),.34+.53*medium),meadowed);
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
 }
 float water=max(inland,sea*(1.-smoothstep(1.1,4.2,altitude)));
 if(water>.015&&!reflecting){
   int code=riverCode(xy);
   Water w;
   w.inland=inland;w.sea=inland>.5?0.:sea;w.fringe=fringe;w.fetch=coastal.y;w.calm=calm;
   w.channel=0.;w.silt=0.;
   if(inland>.02){vec2 nature=riverNature(xy);w.channel=nature.x;w.silt=inland*max(nature.y,fallsSilt(xy));}
  
   w.steep=length(landNormal.xz)/max(.2,landNormal.y);w.flow=riverFlow(code,vec2(.914,.406));
   // 石滩的颗粒另取一次：stones 的坐标是揉过的，拿来画石头会拧成大理石纹。
   vec4 pebbly=inland>.02?textureGrad(field,uvLocal.yx*.057+fract(origin.yx*.057),dFdx(uvLocal.yx)*.057,dFdy(uvLocal.yx)*.057):vec4(.5);
   float bars=w.inland>.02?riverBars(w,xy,dist,altitude,wetShare,pebbly.a):0.;
   w.shallow=max(0.,inland-.485)*2.;
   if(waterEdge>-31.)w.shallow=min(w.shallow,max(0.,-waterEdge*.09));
   bool rolling=w.sea>.01&&surfZone>0.&&fringe>-190.;
   vec2 lean=vec2(0.);float foam=0.,bubbles=0.,face=0.;
   if(rolling){
     foam=surfFoam(surf)*surfZone;bubbles=surf.broken*exp(-surf.age/6.)+.7*surf.brokenLast*exp(-(surf.age+swellT)/6.);
     // 浪坡按解析式给法线，和顶点抬起来的是同一个函数，粗网格上也有陡坡。
     float c=sqrt(.6*surf.offshore+1.),grain=.5+.7*fwidth(fringe);
     Surf ahead=surf;ahead.age+=1./c;ahead.ahead-=1./c;
     float rise=surfLift(ahead,grain)-surfLift(surf,grain);
     lean=swellDirection(xy)*clamp(-rise,-.75,.75)*(1.-calm);
     face=max(0.,rise)*(1.-foam);
   }
   vec3 liquid=shadeWater(col,w,xy,V,dist,visibility,foam,bubbles,lean,macro);
   // 将破未破的前坡薄，光从背后透过来。
   // 立起来的前坡看不到天，比周围暗。
   liquid*=1.-.42*min(1.,face*1.3);
   if(face>.02)liquid=mix(liquid,illuminate(vec3(.20,.47,.43),.5+.5*max(0.,dot(-V,sun)),visibility),min(.55,face*1.1)*(1.-.75*cloud)*smoothstep(.7,1.6,surf.next));
   liquid=frozenWater(liquid,xy,V,w.flow,inland,w.channel,dist,visibility);
   float shore=water+(stones.r-.5)*.033+(clods.a-.5)*.010;
   if(inland>.02&&!lakeOnly||bars>.01){
     vec3 shingle=dist<260.?textureGrad(photoGround,vec3(uvLocal*.51+fract(origin*.51),9.),dFdx(uvLocal)*.51,dFdy(uvLocal)*.51).rgb:vec3(.36,.35,.32);
     shingle=mix(shingle,vec3(dot(shingle,vec3(.33))),.4)*(.60+.34*macro.r+.30*middle.a);
     // 水道里的滩：冰川河是深色砾石，清水河的滩上长着草，露出原来的地面。
     if(bars>.01)shingle=mix(shingle,barGravel(macro.r,vec4(middle.r,0.,0.,pebbly.a),dot(shingle,vec3(.33)),max(0.,waterEdge)),min(1.,bars*2.)*max(.4,w.silt));
     // 水边一圈被浸湿的石子：越近水线越黑，和水底接上。
     float soaked=smoothstep(.40,.50,shore)*(1.-bars),edge=smoothstep(.415,.47,shore)*inland*(1.-snowCover)*(1.-winter);
     col=mix(col,illuminate(shingle*mix(vec3(.80,.80,.79),vec3(.52,.51,.47),soaked),diffuse,visibility),max(edge*.86,(.30+.70*w.silt)*smoothstep(.05,.35,bars)*.94*smoothstep(.46,.52,water)*(1.-snowCover)));
   }
   float waterAA=clamp(fwidth(shore),.006,.05);
   col=mix(col,liquid,inland>.02||w.sea<.01?smoothstep(.50-waterAA,.50+waterAA,shore)*(1.-bars):water);
 }
 col=fordWater(col,local,V);
 col*=carContact(local);
 vec3 extra=toScene(mix(lampBase,mix(waterGlow,waterAlbedo,waterIsIce),smoothstep(.45,.55,water)))*headLight(local,lampNormal,.12+.22*winter);
 float frosted=snowCover*(1.-smoothstep(.45,.55,water)*(1.-waterIsIce));
 if(frosted>.1&&dist<170.){
  col=mix(col,illuminate(vec3(.85,.88,.90),.35,visibility),groundDrift(vec2(local.x,-local.z),origin-vec2(500000.,400000.),dist)*.55*frosted);
  vec3 HL=normalize(headP-local);
  extra+=frosted*.8*(vec3(1.,.93,.80)*iceSparkle(local,V,lampNormal,HL,dist)*min(1.,beamLobe(-HL)*2.)*step(.01,headK.x)+(daylight*visibility+moon.w*.5)*iceSparkle(local,V,lampNormal,keyDir,dist));
 }
 col=haze(col,-V,dist,altitude);
 pixel=vec4(finishColor(col,extra*airTransmit),1);
}
#endif
`;
