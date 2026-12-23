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
import { shoreGroundGLSL } from './shore-ground.js';
import { waterSurfaceGLSL } from './water-surface.js';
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
${waterSurfaceGLSL}
${frozenGroundGLSL}
${stokksnesGLSL}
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
 Hillside hill=hillside(xy,altitude,N,d,float(id==2));
 float steepness=length(N.xz)/N.y;
 N=hillNormal(N,hill);
 vec3 aerialColor=islandColor(xy);
 float snow=snowField(float(id==9)*(1.-freshAsh(xy)*(1.-winter)),smoothstep(950.,1220.,altitude)*(1.-freshAsh(xy)*(1.-winter)),aerialColor,N,frame.x,hill,broad.r,broad.a);
 snow*=mix(1.,snowBare(coast+14.*(broad.a-.5),altitude),winter);
 snow*=1.-thawed(xy,broad.a-.5);
 bool parking=reynisParking(xy);
 float port=harbourPort(xy);
 int baseLayer=(id==4||coast<16.)&&port<.5||reynisSand(xy)>.5||parking?1:id==3||id==8?2:id==5?0:3;
 int layer=id==2?8:id==9||snow>.65?7:baseLayer;
 vec2 groundMeters=vec2(local.x,-local.z);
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
 float surge=sin(seconds*.85+.45*sin(xy.x*.02));
 float reach=5.8+5.5*surge,wetEdge=reach;
 vec3 train=vec3(0.);
 if(coastal.x>0. && coast> -117. && coast<80. && altitude<8.){
   train=seaTrain(xy,coast,seconds);
   reach=mix(reach,swashReach(train.z,train.y,coastal.y),coastal.x);
   wetEdge=max(reach,mix(wetEdge,swashReach(train.z+1.1,train.y,coastal.y)-.7,coastal.x));
 }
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
 float lakeShore=(1.-smoothstep(1600.,4800.,length(xy-vec2(637702.,397165.))))*(1.-smoothstep(8.,40.,altitude));
 dry=mix(dry,vec3(.115,.118,.122)*(.75+.55*broad.r),lakeShore*(1.-snow));
 vec2 dyrLow=dyrRockAt(xy,1.-N.y,altitude);
 if(dyrLow.x>.001)dry=mix(dry,dyrTuff(vec3(local.x,altitude,local.z),.35),dyrLow.x*(1.-.7*snow));
 frozenLand(dry,N,xy,snow,float(id==2),d,hill);
 dry=mix(fallsAutumn(desertGravel(dry,xy,groundMeters,d,1.-N.y,altitude),xy,1.-N.y,altitude,winter),dry,snow);
 float openSky=ambientMap((xy-gridOrigin)/800.)*(.48+.84*hill.hollow)*(1.-.17*smoothstep(.016,.19,-frame.x));
 float visibility=localSunlight(local);
 vec3 lampBase=dry*(.86+.28*grain);
 moonDiffuse=max(0.,dot(N,moon.xyz));
 vec3 col=mountainLight(lampBase,mix(max(0.,dot(N,sun)),max(0.,(dot(N,sun)+.30)/1.30),snow),visibility,openSky);
 col=mix(col,snowLight(lampBase,col,N,visibility,mix(1.,openSky,.35)),snow);
 if(coast<22. && altitude<7.){
   float film=(1.-smoothstep(wetEdge-2.,wetEdge+5.,coast))*damp;
   col=mix(col,horizonColor(-V)*.72,film*(.05+.52*pow(1.-max(0.,V.y),4.)));
 }
 if(sea>.01 || id==1){
   float hydro=id==1?mapByte(ivec2(floor((xy-gridOrigin)/400.)),hydroSize,0)*255.:0.;
   float channel=step(.5,hydro);
   float direction=(mod(floor(hydro+.5),128.)-1.)*6.283185/126.-3.14159;
   vec2 flow=channel>.5?vec2(cos(direction),sin(direction)):vec2(.914,.406);
   vec2 p=groundMeters+(origin-vec2(500000.,400000.));
   float open=sea*(1.-float(id==1));
   Waves w=waterWaves(groundMeters,origin-vec2(500000.,400000.),flow,channel,mix(vec3(.18,.42,.60),vec3(.80,.72,.70),open)*(.55+.85*wind+.35*channel),seconds);
   vec3 wn=waveNormal(w.tilt),R=waveMirror(V,wn,w.rough);
   float cosine=max(.02,mix(V.y,dot(V,wn),.7));
   vec3 body=mix(mix(vec3(.055,.135,.15),vec3(.030,.098,.120),open),vec3(.29,.31,.295),max(channel*step(127.5,hydro),fallsSilt(xy)))*(.14+.86*daylight);
   vec3 water=mix(body,horizonColor(R),waterFresnel(cosine,w.rough));
   water+=glitterTone()*visibility*sunGlitter(V,w.tilt,w.rough);
   float thin=open*exp(-.115*max(0.,-coast));
   water=mix(water,col*.86,thin*.8);
   if(id==1&&winter>.01)water=frozenWater(water,xy,V,flow,1.,channel,d,visibility);
   col=mix(col,water,id==1?1.:sea);
 }
 if(coastal.x>0. && coast<20. && coast> -117. && altitude<5.){
   float foam=surfFoam(train,coast,reach,coastal.y,groundMeters,broad.r,wind,seconds);
   col=mix(col,illuminate(vec3(.89,.92,.91),max(.2,sun.y),visibility),coastal.x*foam*(1.-harbourCalm(xy))*(1.-smoothstep(1.8,5.,altitude)));
 }
 if(layer==1)col=stokksnesCheap(col,xy,V,visibility,coast-8.,altitude);
 col=fordWater(col,local,V);
 col*=carContact(local);
 vec3 E=headLight(local,N,.12+.22*winter);
 col=haze(col,-V,d,altitude);
 pixel=vec4(finishColor(col,toScene(id==1?mix(vec3(.05),waterAlbedo,waterIsIce):lampBase)*E*airTransmit),1.);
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
 float port=harbourPort(xy);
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
 float lagoonShore=1.-smoothstep(1600.,4800.,length(xy-vec2(637702.,397165.)));
 sandCover=max(sandCover,lagoonShore*(1.-smoothstep(8.,40.,altitude)));
 moss*=1.-sandCover;
 // 赫克拉的残雪成条，在 mountain-light 里画，不盖整个雪帽。
 float crest=smoothstep(960.-autumn*350.,1260.-autumn*350.,altitude+macro.r*155.-cliff*165.)*(1.-freshAsh(xy)*(1.-winter));
 vec2 surveyUV;
 vec3 aerialColor=islandColor(xy,surveyUV);
 float snowCover=snowField(snow*(1.-freshAsh(xy)*(1.-winter)),crest,aerialColor,n,frame.x,hill,basin.r,middle.a);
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
 vec3 col=material.color*(.94+.24*basin.r+.28*macro.r);
 col*=mix(vec3(1.),vec3(1.11,.71,.47),mw*autumn*(.49+.51*middle.r));
 col*=mix(vec3(1.),vec3(.82,.95,.80),float(first==3)*(.28+.46*macro.r));
 float bare=1.-max(snowCover,ice);
 float medium=smoothstep(10.,220.,dist);
 float inland=lakeBoundary(xy,base,ids,weight(ids,w,1),surveyUV,aerialColor,dist)*(1.-smoothstep(.002,.048,slope));
 if(fallsDry(xy,altitude))inland=0.;
 inland*=1.-dryTown;
 // 冰河湖水面就在海拔零米：百米水域格盖到了滩上，高处的平地会冒出孤立的水洼。
 inland*=1.-lagoonShore*smoothstep(.8,2.,altitude);
 // 冰河湖东岸观景处脚下：百米水域格加抖动在滩上留下一块孤立的水洼。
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
 float swashPhase=seconds*.85+sin(xy.x*.02)*.45;
 float fringe=coast+shoreNoise-8.;
 float retreat=max(sin(swashPhase),max(.87*sin(swashPhase-.65),.72*sin(swashPhase-1.32)));
 float reach=5.8+5.5*sin(swashPhase),wetEdge=5.8+5.5*retreat;
 vec3 train=vec3(0.);
 vec2 swashRip=vec2(.5);
 if(coastal.x>0. && coast> -117. && coast<80. && altitude<8.){
   train=seaTrain(xy,coast,seconds);
   float front=swashReach(train.z,train.y,coastal.y);
   reach=mix(reach,front,coastal.x);
   wetEdge=mix(wetEdge,max(front,swashReach(train.z+1.1,train.y,coastal.y)-.7),coastal.x);
   if(abs(fringe)<28. && dist<220.){
     vec2 incoming=swellDirection(xy);
     float along=dot(xy-vec2(500000.,400000.),vec2(-incoming.y,incoming.x));
     vec2 uv=vec2(along*.064,fringe*.19+seconds*.058);
     swashRip=texture(field,uv+vec2(middle.r*.27,-.28*sin(train.z))).rg;
     float fingers=(3.2*(swashRip.x-.5)+1.25*sin(along*.36+middle.a*2.+seconds*.27))*
                    (1.-smoothstep(95.,220.,dist))*(1.-smoothstep(17.,28.,abs(fringe)));
     reach+=coastal.x*fingers;
     wetEdge+=coastal.x*fingers;
   }
 }
 float damp=beachMoisture(fringe,altitude,wetEdge,clods.a)*(1.-port);
 float wet=max(wetness,damp*sandCover);
 float sand=clamp(sandCover*bare*(1.-max(sea,inland))*(1.-carpark)*(1.-steep),0.,1.);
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
 float visibility=localWeight>0.?mappedSunlight(lightUV,local.y):1.;
 if(localWeight<1.)visibility=mix(mountainShadow(dist,frame.y)*cloudShade(xy),visibility,localWeight);
 visibility*=castVisibility(local);
 float diffuse=mix(max(0.,dot(sun,n)),max(0.,(dot(sun,n)+.30)/1.30),snowCover);
 vec3 lampBase=col,lampNormal=n;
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
 if(sand>.01 && fringe<100. && altitude<8.){
   float film=(1.-smoothstep(wetEdge-2.5,wetEdge+4.,fringe+1.9*(stones.a-.5)))*damp;
   vec3 filmN=normalize(vec3((swashRip.x-.5)*.14,1.,(swashRip.y-.5)*.14));
   vec3 ray=reflect(-V,filmN);ray.y=max(.035,ray.y);
   vec3 sheen=skyColor(normalize(ray),visibility);
   float wash=coastal.x*(1.-smoothstep(18.,32.,abs(fringe)));
   film*=mix(1.,.56+.44*smoothstep(.27,.70,swashRip.y),wash);
   col=mix(col,sheen*.86,sand*film*(.045+.74*fres));
 }
 col=stokksnesMirror(col,xy,V,sand,visibility,fringe,altitude);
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
 float water=max(inland,sea*(1.-smoothstep(1.1,4.2,altitude)));
 if((water>.015||abs(coast)<38.)&&!reflecting){
   float code=mapByte(ivec2(floor((xy-gridOrigin)/400.)),hydroSize,0)*255.;
   float channel=step(.5,code),river=channel*inland;
   float dir=(mod(floor(code+.5),128.)-1.)*6.283185/126.-3.14159;
   vec2 flow=code>.5 ? vec2(cos(dir),sin(dir)) : vec2(.914,.406);
   vec2 waterP=uvLocal+(origin-vec2(500000.,400000.));
   float turbidity=max(river*step(127.5,code),inland*fallsSilt(xy));
   float dry=turbidity>.01?gravelBars(waterP,clods.a,dist)*turbidity*(1.-smoothstep(60.,130.,altitude)):0.;
   // 港内平静（harbours.js）：去掉涌浪、白浪和拍岸沫，水面只剩细纹，照出船和房子。
   float calm=harbourCalm(xy);
   float localSea=coastal.x*sea*(1.-inland)*(1.-calm);
   float open=sea*(1.-inland)*(1.-calm);
   vec2 course=vec2(-.19,.982);
   vec3 gusts=mix(vec3(.16,.44,.66),vec3(.85,.78,.74),open);
   gusts=mix(gusts,vec3(.10,.95,1.25),river);
   gusts*=(.52+.85*wind)*(.70+.60*macro.r)*mix(1.,.34+.80*coastal.y,localSea);
   // 冰河湖被冰山和岸围着，水面平静，倒影清楚。
   float glacial=max(1.-smoothstep(900.,1500.,length(xy-vec2(627500.,393200.))),1.-smoothstep(1700.,2600.,length(xy-vec2(603200.,393300.))));
   gusts*=1.-.66*inland*max(lagoonShore,glacial);
   gusts*=1.-.7*calm;
   Waves waves=waterWaves(uvLocal,origin-vec2(500000.,400000.),flow,river,gusts,seconds);
   vec2 slopeXY=waves.tilt;
   float swell=filteredWave(dot(waterP,course)*.17-seconds*.73+macro.r*3.5);
   if(localSea>.001)slopeXY+=localSea*coastal.y*course*.054*filteredWave(dot(waterP,course)*.061-seconds*.62+macro.r*2.8);
   vec3 wn=waveNormal(slopeXY);
   vec3 reflected=waveMirror(V,wn,waves.rough);
   float farWater=smoothstep(180.,2600.,dist);
   skyBlur=min(4.4,log2(1.+sqrt(waves.rough)*.17*float(textureSize(cloudPhoto,0).x)));
   vec3 env=mix(skyColor(reflected,visibility),horizonColor(reflected)*vec3(.76,.86,.92),.12+.49*farWater);
   skyBlur=0.;
   float fjord=localSea*float(xy.x>600000.);
   if(mirrorValid>.5 && max(max(inland,fjord),calm)>.2 && abs(altitude-mirrorHeight)<8.){
     vec4 uv=mirrorMatrix*vec4(local.x,mirrorHeight,local.z,1.);
     vec2 st=uv.xy/uv.w*.5+.5+wn.xz*vec2(.028,.035);
     if(uv.w>0.&&all(greaterThan(st,vec2(.004)))&&all(lessThan(st,vec2(.996)))){
       float border=min(min(st.x,st.y),1.-max(st.x,st.y));
       vec4 mirror=texture(lakeMirror,st);if(linearOutput>.5)mirror.rgb=toDisplay(mirror.rgb);
       float strength=mix(mix(.53,.84-.25*coastal.y,fjord),.92,inland*lagoonShore)*smoothstep(.004,.10,border);
       strength=mix(strength,.9*smoothstep(.004,.10,border),calm);
       env=env*(1.-mirror.a*strength)+mirror.rgb*strength;
     }
   }
   vec3 deep=mix(mix(vec3(.034,.104,.126),vec3(.055,.142,.150),1.-open),vec3(.070,.165,.160),river);
   deep=mix(deep,vec3(.43,.445,.415),turbidity);
   float cosine=max(.02,mix(V.y,dot(V,wn),.72));
   float reflectance=waterFresnel(cosine,waves.rough)*(1.-.5*inland*glacial);
   deep=mix(deep,vec3(.177,.283,.292),inland*lagoonShore*.90);
   // 费亚德尔冰湖的水是灰褐色的冰川乳。
   deep=mix(deep,vec3(.41,.39,.335),inland*glacial);
   // 蓝湖：硅土把水染成不透明的乳蓝。
   float silica=inland*(1.-smoothstep(260.,420.,length(xy-vec2(330619.,379716.))));
   deep=mix(deep,vec3(.40,.66,.71),silica);
   vec3 waterBody=deep*(.14+.86*daylight);
   // 浅处透出湿沙；拍岸浪把泥沙搅起来，近岸一带是浑浊的灰绿。
   float seaDepth=max(0.,-fringe)*.042;
   float murk=open*exp(-seaDepth*.42);
   waterBody=mix(waterBody,illuminate(vec3(.155,.215,.205)*(.82+.40*middle.r),max(.24,sun.y),visibility),murk*(.34+.46*coastal.y)*(.5+.5*max(0.,V.y)));
   float seaVeil=exp(-seaDepth*(2.1+1.5*coastal.y)/max(.35,V.y+.25))*open;
   waterBody=mix(waterBody,col*vec3(.80,.86,.85),seaVeil);
   float bar=clamp(.59*middle.r+.41*stones.a,0.,1.);
   float nearBank=1.-smoothstep(.48,.87,inland);
   // 岸线处水深为零，按百米格的坡度往里加深。
   float lakeDepth=max(0.,inland-.485)*100.*(.030+.035*macro.r);
   float clearBed=river*(1.-turbidity)*(.26+.63*bar)+inland*exp(-lakeDepth*(1.15+30.*silica))*(1.-river);
   vec3 bed=mix(vec3(.129,.142,.122),vec3(.32,.291,.231),stones.g)*(.75+.36*clods.r);
   if(clearBed>.025 && dist<185.){
     vec2 st=uvLocal*.63+fract(origin*.63)+wn.xz*.075;
     vec3 cobbles=textureGrad(photoGround,vec3(st,9.),du*(.63/.29),dv*(.63/.29)).rgb;
     float transmission=clearBed*(1.-smoothstep(80.,185.,dist))*(.55+.35*max(V.y,0.));
     waterBody=mix(waterBody,illuminate(cobbles*vec3(.64,.78,.74),diffuse,visibility),transmission);
   }
   vec3 liquid=mix(waterBody,env,reflectance);
   float shower=rain*(1.-smoothstep(20.,110.,dist));
   if(shower>.015){
     vec2 drops=uvLocal*1.3+fract(origin*1.3);
     vec2 cell=floor(drops),p=fract(drops)-.5;
     float seed=texture(field,(cell+floor(origin*1.3))*.013).a;
     float age=fract(seconds*1.93+seed*13.);
     float r=length(p-(seed-.5)*.25);
     float rim=1.-smoothstep(.018,.032+clamp(fwidth(r),0.,.12),abs(r-age*.40));
     liquid+=vec3(.056,.064,.070)*shower*(1.-age)*rim*daylight;
   }
   float shallows=(1.-smoothstep(11.,125.,length(local.xz-fordCenter)))*inland;
   if(shallows>.001){
     vec3 cobbles=texture(photoGround,vec3(uvLocal*.42+waves.tilt*.05,2.)).rgb;
     liquid=mix(liquid,mix(illuminate(cobbles*vec3(.61,.72,.67),diffuse,visibility),deep*(.2+.8*daylight),.21+.2*turbidity),shallows*.90);
   }
   liquid+=glitterTone()*visibility*sunGlitter(V,slopeXY,waves.rough);
   if(open>.01&&wind>.3){
     // 大风里外海翻白浪。
     float caps=smoothstep(.62,.80,texture(field,waterP*vec2(.0071,.0052)+vec2(seconds*.004)).r+.30*(waves.tilt.x+waves.tilt.y)+.20*(wind-.6));
     liquid=mix(liquid,vec3(.78,.83,.84)*(.18+.82*daylight),open*caps*foamLace(uvLocal,.42,seconds)*.8*(1.-.6*farWater));
   }
   float riffle=river*smoothstep(.55,.95,.5+1.6*(waves.tilt.x+waves.tilt.y)+.10*swell+.42*(bar-.45))*(1.-smoothstep(150.,900.,dist));
   liquid=mix(liquid,vec3(.74,.78,.77)*(.16+.84*daylight),riffle*foamLace(uvLocal,.5,seconds)*.8);
   // 冰川河灰浆似的浑水盖过天光，和瀑布的水色接上。
   float silted=inland*fallsSilt(xy);
   if(silted>.001)liquid=mix(liquid,illuminate(vec3(.47,.455,.39)*(.86+.28*macro.r),diffuse,visibility),.72*silted);
   liquid=frozenWater(liquid,xy,V,flow,inland,channel,dist,visibility);
   float shore=water-dry*.62+(stones.r-.5)*.033+(clods.a-.5)*.010;
   if(dry>.01){
     vec3 flats=textureGrad(photoGround,vec3(uvLocal*.51+fract(origin*.51),9.),du*(.51/.29),dv*(.51/.29)).rgb;
     col=mix(col,illuminate(mix(flats,vec3(dot(flats,vec3(.33))),.4)*vec3(.80,.80,.79)*(.72+.45*macro.r),diffuse,visibility),smoothstep(.05,.35,dry)*smoothstep(.46,.52,water)*(1.-snowCover));
   }
   float bank=smoothstep(.426,.49,shore)*(1.-smoothstep(.495,.55,shore))*inland;
   col=mix(col,illuminate(bed*vec3(.72,.74,.70),diffuse,visibility),bank*(1.-winter)*.84);
   float waterAA=max(clamp(fwidth(shore),.004,.036),coastal.x*(1.-inland)*.36);
   col=mix(col,liquid,smoothstep(.50-waterAA,.50+waterAA,shore));
   // 湖水和缓流在岸边留一线细沫，风大时更宽。
   float lap=inland*(1.-turbidity)*(1.-winter)*(1.-smoothstep(60.,240.,dist))*smoothstep(.495,.503,shore)*(1.-smoothstep(.505,.522+.012*wind,shore+.006*sin(seconds*.9+waterP.x*.21)));
   if(lap>.01)col=mix(col,illuminate(vec3(.82,.86,.85),.5,visibility),lap*(.22+.6*wind)*foamLace(uvLocal*2.,.52,seconds));
   float phase=fringe-sin(swashPhase)*5.5;
   if(coastal.x>0. && coast>-116. && coast<20. && altitude<6.){
     // 退潮后的湿沙像一层薄镜，越靠水边越亮。
     float sheen=coastal.x*smoothstep(-.4,.6,fringe-reach)*(1.-smoothstep(reach+1.5,reach+9.+6.*clods.a,fringe))*(1.-smoothstep(1.6,4.,altitude))*(1.-snowCover);
     if(sheen>.01)col=mix(col,horizonColor(waveMirror(V,normalize(vec3(0.,1.,0.)+.05*vec3(middle.r-.5,0.,clods.a-.5)),.004)),sheen*(.06+.80*pow(1.-clamp(V.y,0.,1.),3.5)));
     // 迪霍拉里岬角下是深水：浪带会绕着小岛画同心圆，去掉。
     float foam=surfFoam(train,fringe,reach,coastal.y,uvLocal,.6*middle.r+.4*macro.r,wind,seconds)*(1.-dyrIslet);
     float breaker=smoothstep(-106.,-64.,coast)*(1.-smoothstep(-8.,3.,coast));
     float face=(1.-dyrIslet)*breaker*coastal.x*coastal.y*train.y*smoothstep(-.28,.79,cos(train.x-.58))*(1.-foam);
     float faceLight=clamp(1.-facet.y,0.,1.)*(.65+.35*dot(-V.xz,sun.xz));
     col=mix(col,mix(vec3(.040,.125,.140),vec3(.13,.36,.31),faceLight)*(.24+.76*daylight),face*.77);
     col=mix(col,illuminate(vec3(.91,.94,.92),max(.2,sun.y),visibility),foam*coastal.x*(1.-calm)*(1.-smoothstep(2.,6.,altitude)));
   }
   // 钻石沙滩的退浪：沿着向海的坡面拉出一绺绺白沫，越靠浪头越密，带着细碎的泡点流回海里。
   // 用局部坐标，大坐标的浮点步长会让细纹成马赛克。
   vec2 diamond=uvLocal+(origin-vec2(637822.,396389.));
   float backZone=1.-smoothstep(320.,520.,length(diamond));
   if(backZone>.001 && altitude<3.5){
     vec2 seaward=vec2(-.292,-.956);
     float al=dot(diamond,vec2(-seaward.y,seaward.x)),ac=dot(diamond,seaward)-seconds*1.5;
     float sway=coastNoise(vec2(al*.21,ac*.11));
     float streak=.55*coastNoise(vec2(al*1.9+3.2*sway,ac*.12))+.45*coastNoise(vec2(al*5.3+6.*sway,ac*.34+9.));
     float lace=coastNoise(vec2(al*4.1,ac*2.3))*.6+.4*coastNoise(vec2(al*11.,ac*7.));
     float surge=fringe+5.*(coastNoise(vec2(al*.09,seconds*.11))-.5)-4.*sin(seconds*.62+al*.045);
     float run=smoothstep(-7.,0.,surge)*(1.-smoothstep(9.,23.,surge));
     float lip=exp(-abs(surge-13.)*.55)*smoothstep(.25,.7,sway+.4*clods.a-.2);
     float white=run*(smoothstep(.45,.85,streak)*(.25+.8*lace)+.45*smoothstep(.66,.88,lace))+lip*(.2+.8*smoothstep(.3,.72,lace));
     col=mix(col,illuminate(vec3(.88,.91,.91),max(.35,sun.y),visibility),clamp(white*1.35,0.,.9)*backZone*(1.-snowCover));
   }
   if(coastal.x<1. && fringe>-190. && fringe<80. && altitude<4.1){
     float aa=min(16.,fwidth(coast));
     float foam=exp(-abs(phase+4.)/(3.5+aa))+.69*exp(-abs(phase+22.+7.*swell)/(4.+aa))+.41*exp(-abs(phase+48.+11.*swell)/(4.+aa));
     float breaker=sin(fringe*.22-seconds*1.15+middle.r*2.4);
     foam+=smoothstep(.61,.93,breaker)*smoothstep(-94.,-14.,fringe)*(1.-smoothstep(-3.,4.,fringe))*.65;
     foam*=(.58+.42*clods.r)*(1.-smoothstep(1.3,4.1,altitude));
     col=mix(col,vec3(.83,.87,.87)*(.15+.85*daylight),(1.-coastal.x)*(1.-calm)*min(.89,foam*(.24+.91*stones.r)));
   }
 }
 col=fordWater(col,local,V);
 col*=carContact(local);
 vec3 extra=toScene(mix(lampBase,mix(vec3(.05),waterAlbedo,waterIsIce),smoothstep(.45,.55,water)))*headLight(local,lampNormal,.12+.22*winter);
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
