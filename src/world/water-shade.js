import { project } from './projection.js';
import { braidGLSL } from './braids.js';
import { reflectionEdgeGLSL } from '../render/scene-color.js';

// 冰川湖、泥水湖的位置：[中心, 内半径, 外半径]。水质见 docs/水体.md 的系数表。
const at = (lat, lon) => project(lat, lon).map((v) => v.toFixed(0) + '.').join(',');
const disc = ([lat, lon, near, far]) => `(1.-smoothstep(${near}.,${far}.,length(xy-vec2(${at(lat, lon)}))))`;
const lagoon = [64.05, -16.18, 1600, 4800];
const milky = [[64.0184, -16.392, 900, 1500], [64.0274, -16.8886, 1700, 2600]].map(disc);
const myvatn = [65.60, -17.0, 5200, 7000], silica = [63.8796, -22.4481, 260, 420];

export const shoreMirrorGLSL = `${reflectionEdgeGLSL}
// 岸上的山、房子和冰块来自平面倒影，盖在天空 env 上。反射线打到一两百米外的景物上再投进倒影图：掠视时自然竖着拉长。
vec3 shoreMirror(vec3 env,vec3 V,vec2 tilt,float rough,float dist,float level){
 if(mirrorValid<.5||level<.05)return env;
 level*=(1.-smoothstep(5.,8.,abs(local.y-mirrorHeight)))*(1.-smoothstep(3300.,4200.,dist));
 if(level<.005)return env;
 // 远处的水面几乎和视线平行，取得太近会落在倒影图里挖掉的湖面上，映成一条亮线：越远打得越远、越高。
 // 按被像素吞没的坡度取倒影的预滤级。低角度的反射线被前浪遮住，逐渐退回天光。
 vec3 Q=reflect(-V,waveNormal(tilt*.82));
 float spread=sqrt(rough),clear=smoothstep(-.008-spread*.4,.025+spread*.45,Q.y);
 Q.y=max(.004+.018*smoothstep(120.,900.,dist),Q.y);
 vec4 uv=mirrorMatrix*vec4(vec3(local.x,mirrorHeight,local.z)+Q*max(min(240.,40.+dist),dist*.5),1.);
 vec2 st=uv.xy/max(uv.w,.01)*.5+.5;
 vec2 border=smoothstep(vec2(-.10,0.),vec2(0.,.05),st)*(1.-smoothstep(vec2(1.,.95),vec2(1.10,1.),st));
 float keep=level*clear*border.x*step(0.,uv.w)*mix(1.,border.y,step(st.y,.5));
 vec4 m=textureLod(lakeMirror,clamp(st,.002,.998),min(3.5,log2(1.+spread*36.)));
 reflectedShare=m.a*keep;
 return env*(1.-reflectedShare)+reflectedColor(m)*keep;
}
`;

// 用在地形着色器里。要求前面已有 airGLSL、fordGLSL、surfGLSL、waterSurfaceGLSL、frozenWater。
export const waterShadeGLSL = `
float reflectedShare=0.;
vec3 waterGlow=vec3(.02);
${braidGLSL}
struct Water{float inland,sea,fringe,fetch,calm,channel,silt,steep;vec2 flow;float shallow;RiverGrid grid;};
vec2 riverFlow(int code,vec2 other){
 if(code<1)return other;
 float a=(float(code%128)-1.)*6.283185/126.-3.14159;return vec2(cos(a),sin(a));
}
vec2 streamType(vec4 weight,vec4 water,vec4 mud){
 float river=dot(weight,water),silt=dot(weight,mud);
 return vec2(smoothstep(.12,.45,river),smoothstep(.12,.45,silt/max(.01,river))*smoothstep(.04,.16,river));
}
// 同一组 400 米格网同时提供泥沙颜色和河滩轮廓。水色按距离连续插值；
// 河滩保留 braidDepth 的权重和覆盖范围，车轮碰水的位置不随调色改变。
vec2 riverNature(RiverGrid grid,out vec2 bed,out vec2 flow){
 vec4 w=riverWeights(grid.f),water=step(.5,grid.code),mud=step(127.5,grid.code);
 int nearest=int(grid.f.x>=.5)+2*int(grid.f.y>=.5);
 flow=riverFlow(int(grid.code[nearest]),vec2(.914,.406));
 bed=streamType(w+.04,water,mud);
 return streamType(w*1.16,water,mud);
}
// 露出水面的砾石滩（0 到 1），水道图见 braids.js。冰川河在平原上摊开，用原尺寸；小溪在百米格里也占一格宽，
// 缩小两倍半，把它收成几股浅水。barRise 是滩离水道多远：越远越高越干。waterEdge 是离水边的米数。
float barRise=0.,waterEdge=-32.;
// 高档的调色在阴天把白水压灰，补回来；低档本来就白。
float foamLift(){return LOW_TERRAIN==1?1.:1.+.38*cloud;}
vec3 foamLight(float grain,float visibility){
 vec3 lit=illuminate(vec3(.90,.925,.92)*(.78+.25*grain),max(.30,.50+.55*sun.y)*foamLift(),visibility);
 vec3 bright=max(vec3(0.),lit-.82);
 return lit-bright*bright/(.18+bright);
}
float riverBars(RiverGrid grid,vec2 bed,vec2 point,float height,float cover,float grain,float full){
 float wide=bed.y*(1.-smoothstep(60.,130.,height)),narrow=bed.x*(1.-smoothstep(.80,.93,cover))*(1.-wide);
 // 大瀑布的上下游水面是满的。
 wide*=full;narrow*=full;
 if(wide+narrow<.01)return 0.;
 vec2 p=vec2(local.x,-local.z),dx=dFdx(p),dy=dFdy(p);
 float px=max(length(dx),length(dy)),dry=0.;
 for(int i=0;i<2;i++){
  float share=i==0?wide:narrow,scale=i==0?1.:2.6;
  if(share<.01)continue;
  vec3 b=braidAt(grid,point,scale,dx,dy);
  // 石头把水边咬得毛糙。
  // 出了河滩水道越来越宽，直到整片是水：岸线始终是一条清楚的边，不会半干半湿。
  float d=b.x+(grain-.5)*.45*(1.-smoothstep(1.,4.,px))-34.*(1.-share),soft=max(.18,.78*px);
  // 一个像素罩住数米水道时，覆盖率还没有计入局部涨水。用水边距离补回淹到的浅滩。
  float channel=1.-smoothstep(-soft,soft,d);
  float filled=max(b.y,.80*channel*(1.-smoothstep(9.,25.,px*scale)));
  dry=max(dry,mix(1.-channel,(1.-filled)*share,smoothstep(2.,6.,px*scale)));
  if(i==0?wide>=.5:wide<.5){barRise=smoothstep(.02,.9,b.z);waterEdge=d;}
 }
 return dry;
}
// 滩上的砾石：深灰，粗细分选成片，高处干得发浅、长点苔；只有贴水的一两米是湿的。
vec3 barGravel(float broad,vec4 grit,float stone,float off){
 float sorted=smoothstep(.30,.70,.55*broad+.45*grit.r);
 vec3 c=mix(vec3(.195,.194,.196),vec3(.330,.322,.302),sorted)*(.55+.95*stone)*(.84+.32*grit.a);
 // 水退下去的边上留一层浅灰的细泥。
 c=mix(c,vec3(.335,.330,.312)*(.7+.6*grit.a),.40*(1.-smoothstep(1.5,9.,off))*smoothstep(.40,.60,grit.a));
 c=mix(c,vec3(.150,.158,.098)*(.7+.6*grit.a),.28*smoothstep(.55,1.,barRise)*smoothstep(.45,.65,broad));
 // 平缓的细泥滩保水更久，高砾滩先变干。
 float damp=(1.-smoothstep(.0,1.8+1.7*grit.a,off))*(1.-.48*barRise);
 return c*mix(vec3(1.),vec3(.72,.74,.76),damp);
}
// 用岸距梯度回找最近水线。超过岸距图量程的旧水域格不再铺满河滩。
vec3 channelBank(vec3 ground,float d,float slope,vec2 p,float dist,float visibility,float snow){
 vec2 dx=dFdx(p),dy=dFdy(p);
 vec2 grad=vec2(dFdx(d),dFdy(d))*mat2(dy.y,-dx.y,-dy.x,dx.x);
 grad/=max(.00001,length(grad));
 float off=max(0.,d);
 vec3 bank=ground;
 if(dist>350.){
   vec2 shoal=textureGrad(field,p*.003+fract(origin*.003),dx*.003,dy*.003).ra;
   float dry=smoothstep(0.,15.+14.*(shoal.x-.5),off);
   vec3 gravel=mix(vec3(.126,.132,.125),vec3(.253,.245,.207),dry);
   float floorWeight=(1.-smoothstep(.008,.026,slope))*(1.-smoothstep(2500.,4600.,dist));
   bank=mix(ground,illuminate(gravel*(.66+.68*shoal.y),.32+.62*max(0.,sun.y),visibility),
              floorWeight*(1.-snow)*(1.-dry)*.81);
   if(dist>=950.)return bank;
 }
 // 用地形法线沿垂岸方向估计短距离高差，不在每个砾石像素重新解码整套高程。
 float rise=abs(dot(grad,vec2(landNormal.x,-landNormal.z)))*off/max(.1,landNormal.y);
 float valleyFloor=(1.-smoothstep(.003,.026,slope))*(1.-smoothstep(.72,2.8,rise));
 vec2 broad=textureGrad(field,p*.008+fract(origin*.008),dx*.008,dy*.008).ra;
 vec2 small=textureGrad(field,p*.06+fract(origin*.06),dx*.06,dy*.06).ra;
 float grain=.55*small.y+.45*broad.x;
 float edge=off+19.*(broad.y-.5)+8.*(small.x-.5);
 float wet=1.-smoothstep(.4,3.4,off+1.5*(small.y-.5));
 float upland=smoothstep(115.,260.,altitude);
 float meadow=(1.-upland)*(1.-smoothstep(487000.,510000.,xy.x));
 float dry=smoothstep(2.,21.,edge);
 float grass=mix(.58*smoothstep(.52,.67,grain),.95,meadow)*dry;
 vec3 stone=vec3(.29,.28,.26);
 if(dist<240.){
   vec3 coarse=textureGrad(photoGround,vec3(p*.123+fract(origin*.123),17.),dx*.123,dy*.123).rgb;
   vec3 fine=textureGrad(photoGround,vec3(p*.29+fract(origin*.29),9.),dx*.29,dy*.29).rgb;
   vec3 rock=mix(coarse,fine,smoothstep(.34,.68,grain));
   float gray=dot(rock,vec3(.29,.58,.13));
   vec3 gravel=vec3(1.02,1.,.96)*clamp(.345+1.82*(gray-.29),.064,.84)+.10*(rock-gray);
   stone=mix(gravel,stone,smoothstep(110.,240.,dist));
 }
 stone*=mix(1.06,.56,wet)*(.78+.43*grain);
 vec3 leaf=vec3(.30,.342,.178)*(.72+.57*small.x+.32*(broad.x-.5));
 leaf*=.66+.92*textureGrad(photoGround,vec3(p*.29+fract(origin*.29),3.),dx*.29,dy*.29).g;
 vec3 c=illuminate(mix(stone,leaf,grass),.31+.62*max(0.,sun.y),visibility);
 c=mix(c,horizonColor(vec3(0.,.04,1.)),.095*wet);
 return mix(mix(ground,c,valleyFloor*(1.-snow)*(1.-smoothstep(20.,33.,off))),bank,smoothstep(350.,950.,dist));
}
// 沿岸的方向，归成十六个：逐点变的方向去转几十万米的坐标，图案会被拧成漩涡。
vec2 shoreRun(vec2 xy){vec2 d=swellDirection(xy);float a=floor(atan(d.y,d.x)*2.5464791+.5)*.39269908;return vec2(-sin(a),cos(a));}
vec3 squared(vec3 c){return c*c;}
#if LOW_TERRAIN != 1
${shoreMirrorGLSL}
#endif
// 大风带顺风拉长，短阵风斜穿其中。前两项偏移波组相位，第三项控制未解析的细皱。
vec3 seaWind(vec2 xy,float px){
 vec2 q=xy-vec2(500000.,400000.);
 vec2 flow=mat2(.912,.410,-.410,.912)*q;
 float lod=log2(max(.01,px));
 vec2 front=textureLod(field,(flow-vec2(windTravel,0.))*vec2(.00013,.00041),max(2.5,lod-3.)).ra-.5;
 vec2 uv=(windBasis*q-vec2(.39,-.08)*windTravel)*vec2(.00073,.00245);
 vec2 patchWind=textureLod(field,uv+.23*front.yx,max(1.5,lod-.5)).ra-.5;
 return vec3(.54*front.yx+.36*patchWind,clamp(.5+dot(front,vec2(.94,.32))+dot(patchWind,vec2(.68,.42)),0.,1.));
}
vec3 seaStrength(float gust){
 return vec3(.68,.79,.70)*(.46+.76*wind)*mix(vec3(.80,.36,.29),vec3(1.12,1.52,1.68),gust);
}
const vec3 seaAbsorb=vec3(.34,.095,.062),seaScatter=vec3(.003,.008,.010);
// 波面映到的是一片天空。天顶与中空沿用天空的测光，只在低太阳方向保留大面积暖色。
vec3 seaSky(vec3 R){
 float facing=max(0.,dot(R,sun));
 vec3 high=mix(skyK[2],skyK[4],.42+.5*R.y);
 vec3 sky=mix(high,skyK[3],.46*facing*facing);
 float rim=(.66+.12*gold)/(1.+3.2*R.y);
 return mix(horizonColor(R),sky*vec3(.91,.99,1.),daylight*(1.-rim));
}
#if LOW_TERRAIN != 1
// 外海没有可见的河床、拍岸浪和近岸倒影。保留风浪图的二阶矩，远处只剩未解析的粗糙度。
vec3 offshoreLight(vec3 V,float visibility){
 vec2 p=vec2(local.x,-local.z),dx=dFdx(p),dy=dFdy(p);
 float px=max(length(dx),length(dy));
 vec3 breeze=seaWind(xy,px);
 Waves waves=waterWaves(p,dx,dy,seaStrength(breeze.z),seconds,vec3(breeze.xy,1.));
 vec2 slope=waves.tilt;
 float rough=waves.rough+.0006+.01*rain;
 vec3 N=waveNormal(slope);
 float angle=clamp(mix(V.y,dot(V,N),.72),.02,1.);
 vec3 R=waveMirror(V,N,rough);
 vec3 k,deep=deepWater(seaAbsorb,seaScatter,k);
 vec3 body=illuminate(sqrt(deep),.30+.62*max(0.,sun.y),visibility);
 vec3 color=sqrt(mix(body*body,squared(seaSky(R)),waterFresnel(angle,rough)));
 if(daylight>.01)color+=glitterTone()*visibility*sunGlitter(V,sun,slope,rough);
 if(daylight<.6&&moon.w>.01)color+=vec3(.62,.72,.88)*moon.w*(1.-daylight)*(1.-cloud*.9)*.55*sunGlitter(V,moon.xyz,slope,rough);
 float caps=3.84e-6*pow(max(0.,2.+15.*wind),3.41);
 float top=1.02-.62*sqrt(caps*2.);
 float white=mix(smoothstep(top-.05,top+.08,waves.crest)*.85,caps,smoothstep(3.,30.,px));
 if(white>.01&&px<2.){
   float froth=textureLod(photoGround,vec3(p*.18+fract(mod(origin,100.)*.18),10.),log2(max(.001,px)*96.)).r;
   white=mix(smoothstep(.96-white,1.1-white,froth),white,smoothstep(.12,2.,px));
 }
 color*=1.+.46*(waves.crest-.5)-.27*(1.-cloudShade(xy));
 return white>.001?mix(color,foamLight(.5,visibility),white):color;
}
// 两遍使用同一判定，陆地通道就能在读取地表缓存前剔除整片外海。
bool offshoreWater(){
 return altitude<1.1&&coastal.y>=.86&&shoreAt(xy)<=-178.&&classAt(xy)==0.&&harbourCalm(xy)<=.0;
}
bool offshorePixel(vec3 V,float dist,out vec4 result){
 if(!offshoreWater())return false;
 moonDiffuse=max(0.,moon.y);
 vec3 sea=offshoreLight(V,localSunlight(local));
 result=vec4(emitColor(haze(sea,-V,dist,altitude)),1.);
 return true;
}
#endif
/** 任何天然水面的颜色。under 是水底已经打好光的颜色（岸边用）；foamy 传入浪花覆盖率。 */
vec3 shadeWater(vec3 under,Water w,vec2 xy,vec3 V,float dist,float visibility,float foamy,float bubbles,vec2 lean,vec4 macro,float valley){
 vec2 p=vec2(local.x,-local.z),anchor=origin-vec2(500000.,400000.),dx=dFdx(p),dy=dFdy(p);
 float px=max(length(dx),length(dy));
 vec2 glacierAt=w.inland<=0.?vec2(0.):vec2(${disc(lagoon)},max(${milky.join(',')}));
 // 冰河湖有自己的水质，出湖河段的泥沙和流纹不往湖里漫。
 w.silt*=1.-glacierAt.x;w.channel*=1.-glacierAt.x;
 float open=w.sea*(1.-w.inland)*(1.-w.calm),river=w.channel*w.inland,lake=w.inland*(1.-w.channel);
 float streak=.5,streamMix=0.,gust=.5;
 // 在岸距扰动之前就过渡到外海参数，只求一次浪坡。
 float ocean=open*smoothstep(120.,168.,-w.fringe)*smoothstep(.60,.86,w.fetch);
 // 高地冰川河的石脊仍被薄水盖住。沿用水道图，不让浅滩改变干湿边界。
 float ridge=0.,riffle=.5;
 float melt=river*w.silt*smoothstep(130.,210.,local.y);
 if(melt>.01){
   int cell=int(w.grid.f.x>.5)+2*int(w.grid.f.y>.5);
   vec2 border=abs(w.grid.f-.5);
   float join=smoothstep(.0,.052,min(border.x,border.y))*step(.5,w.grid.code[cell]);
   vec2 bank=textureLod(field,p*.027+fract(mod(anchor,1000.)*.027),1.4).ra-.5;
   vec3 bar=braidCell((xy-vec2(500000.,400000.)+bank*3.7)*5.2,w.grid.way[cell],dx*5.2,dy*5.2);
   ridge=melt*join*smoothstep(2.5,9.,(bar.x*255.-128.)*.25)*(1.-.62*bar.y);
   w.shallow*=1.-.96*ridge;
 }
 Waves waves;
#if LOW_TERRAIN != 1
 // 水道格交界淡入连续的底波，格内短波和泡沫共用流向与足迹。
 if(river>.28&&px<2.2){
   vec2 border=abs(w.grid.f-.5);
   streamMix=smoothstep(.28,.54,river)*(1.-smoothstep(1.55,2.2,px))*smoothstep(.0,.035,min(border.x,border.y));
   vec2 run=w.flow;
   mat2 M=mat2(run.x,-run.y,run.y,run.x);
   vec2 center=gridOrigin-origin+(vec2(w.grid.base)+step(.5,w.grid.f)+.5)*400.;
   vec2 track=M*(p-center);
   float lod=log2(max(.001,px)*float(textureSize(photoResponse,0).x));
   vec4 a=seaTile(track/vec2(3.6,2.9)-vec2(fract(seconds*.33),0.),lod-1.82);
   streak=textureLod(photoGround,vec3(track/vec2(9.,2.6)-vec2(fract(seconds*.19),0.),10.),lod-2.3).r;
   vec2 drift=p*.17+fract(mod(anchor,100.)*.17);
   vec4 rip=textureLod(field,drift-run*seconds*.13,clamp(log2(max(.001,px)*5.),0.,7.));
   riffle=mix(.5,rip.a,streamMix);
   float k=(.46+1.32*smoothstep(.006,.06,w.steep))*(.75+.5*macro.r);
   waves=Waves((a.xy*M)*k+(rip.ra-.5)*(.087+.15*ridge),a.z*k*k+.002,a.w);
 }
#endif
 if(streamMix<.999){
   // 纯河道的波纹和白沫只随流速，省去两次阵风取样。
   vec3 strength=vec3(.055,.21,.51)*(.80+1.5*smoothstep(.004,.05,w.steep));
   vec2 shift=vec2(0.);
   if(river<1.){
     if(open>.001){
       vec3 band=seaWind(xy,px);
       shift=band.xy*open;
       gust=band.z;
     }else{
       vec2 drift=vec2(.0009,.0005)*seconds;
       // 湖泊和港池保留小风时的细皱。
       vec4 front=textureGrad(field,frontBasis*p*.00061+wavePhase[5]-drift,frontBasis*dx*.00061,frontBasis*dy*.00061);
       vec2 streakUV=windBasis*p*.0037+wavePhase[4]-drift*3.1;
       vec4 windlet=textureGrad(field,streakUV+(front.ar-.5)*.12,windBasis*dx*.0037,windBasis*dy*.0037);
       gust=front.r*.49+front.a*.13+windlet.a*.25+windlet.r*.13;
     }
     float ruffle=smoothstep(.34,.66,gust+.42*(wind-.28));
     // 湖和峡湾里头吹不出大浪：小风只剩一层看不出形状的细皱，倒影轮廓清楚；风过三级才一片片起皱。
     float breeze=smoothstep(.24,.56,wind);
     vec3 still=mix(vec3(0.,.030,.085)*(.45+.9*ruffle),vec3(.05,.32,.58)*(.22+1.02*ruffle)*(.55+.9*wind),breeze);
     vec3 windStrength=mix(still,seaStrength(gust),open*(smoothstep(.02,.45,w.fetch)*.9+.1));
     float glacial=w.inland*max(glacierAt.x,glacierAt.y);
     windStrength*=1.-.45*glacial;
     strength=mix(windStrength,strength,river);
   }
   Waves calm=waterWaves(p,dx,dy,strength,seconds,vec3(shift,open));
   if(streamMix>.001){
     waves.tilt=mix(calm.tilt,waves.tilt,streamMix);
     waves.rough=mix(calm.rough,waves.rough,streamMix);
     waves.crest=mix(calm.crest,waves.crest,streamMix);
     streak=mix(.5,streak,streamMix);
   }else waves=calm;
 }
 vec2 tilt=waves.tilt+lean*(1.-ocean);
 if(open>.01&&px<22.)tilt+=(1.-ocean)*open*w.fetch*openSwell(xy,seconds).yz*(1.-smoothstep(6.,22.,px));
 float shower=rain*(1.-smoothstep(14.,46.,dist));
 if(shower>.02)tilt+=rainRings(p,anchor,seconds)*.17*shower;
 vec3 wake=dist<60.?carWake(local.xz):vec3(0.);tilt+=vec2(wake.x,-wake.y);
 float rough=waves.rough+.0006+.010*rain;
 vec3 wn=waveNormal(tilt),R=waveMirror(V,wn,rough);

 // 水体：每米吸收和后向散射（红、绿、蓝）。
 float light=.30+.62*max(0.,sun.y);
 moonDiffuse=max(0.,moon.y);
 float turbid=0.,pool=0.;
 vec3 body;
 // 远离岸线时没有可见的沙底和卷入的气泡，深水反照率是常量。
 if(open==1.&&w.fringe< -190.){
   vec3 k,deep=deepWater(seaAbsorb,seaScatter,k);
   waterGlow=deep*.6;
   body=illuminate(sqrt(deep),light,visibility);
 }else{
   vec3 a=vec3(.30,.080,.070),b=vec3(.0040,.0058,.0070);
   if(w.inland>0.){
     float shallowLake=lake*${disc(myvatn)};
     a=mix(a,vec3(.30,.085,.060),lake);b=mix(b,vec3(.0030,.0042,.0048),lake);
     a=mix(a,vec3(.42,.20,.44),shallowLake);b=mix(b,vec3(.015,.017,.015),shallowLake);
     a=mix(a,vec3(.65,.17,.23),river);b=mix(b,vec3(.006,.007,.007),river);
     a=mix(a,vec3(.31,.100,.092),w.inland*glacierAt.x);b=mix(b,vec3(.050),w.inland*glacierAt.x);
     a=mix(a,vec3(.43,.50,.78),w.inland*glacierAt.y);b=mix(b,vec3(.60),w.inland*glacierAt.y);
     a=mix(a,vec3(.95,.98,1.10),sqrt(w.silt));b=mix(b,vec3(1.60),w.silt);
     // 冲积平原的冰川岩粉偏浅灰褐，河心比浅滩遮底。
     float plain=river*w.silt*(1.-smoothstep(100.,160.,altitude));
     a=mix(a,vec3(.69,.76,.92),plain);
     b=mix(b,vec3(1.56,1.50,1.42),plain);
     // 瀑布上下游的浑水带土黄，和急流、水帘同色（rapidsWater 的底色）。
     turbid=w.inland*fallsSilt(xy);
     a=mix(a,vec3(.36,.45,1.10),turbid);
     pool=w.inland*${disc(silica)};
     a=mix(a,vec3(.95,.105,.030),pool);b=mix(b,vec3(2.),pool);
   }
   if(open>0.){
     float shoal=open*(1.-smoothstep(8.,158.,-w.fringe));
     a=mix(a,seaAbsorb,open);
     b=mix(b,seaScatter,open)+shoal*vec3(.006,.033,.012);
   }
   // 破浪打进水里的气泡只散射不吸收，加进海水就是浪后那片青绿；离岸近的再混进翻起的黑沙。
   float stir=(1.-ocean)*open*exp(-max(0.,-w.fringe)*.055);
   b+=vec3(.22)*bubbles*(1.-ocean)+vec3(.030,.028,.024)*stir;a+=vec3(.06,.075,.11)*stir;
   vec3 k,deep=deepWater(a,b,k);
   // 车灯照进清水里几乎不回来，只有浑水会亮。
   waterGlow=deep*.6;
   float lakeDepth=max(0.,w.shallow)*3.4+pow(max(0.,w.shallow),3.)*7.;
   float streamDepth=mix(.05,.9,smoothstep(.1,1.,w.shallow))+.40*w.silt;
   float depth=open>.5||w.sea>.5?max(0.,-w.fringe)*.058:mix(lakeDepth,streamDepth,smoothstep(.18,.79,river));

   vec3 through=exp(-k*depth*(1.15+1./sqrt(1.-.56*(1.-V.y*V.y))));
   through*=1.-smoothstep(94.,168.,-w.fringe)*float(w.inland==0.);
   light+=.32*turbid;
   body=illuminate(sqrt(deep),light,visibility);
   float bedSeen=max(through.r,max(through.g,through.b));
   if(bedSeen>.03){
     vec3 bed=under;
     if(w.sea<.5){
       // 湖底、河底的卵石按水深偏折；浪尖把光聚成晃动的亮网。
       vec3 stone=vec3(.300,.285,.235);
       if(px<.9){
         vec2 st=(p+tilt*depth*.46)*.24+fract(mod(anchor,100.)*.24);
         stone=mix(textureGrad(photoGround,vec3(st,2.),dx*.24,dy*.24).rgb*vec3(.76,.72,.61),stone,smoothstep(.12,.9,px));
       }
       stone*=mix(vec3(1.),vec3(.61,.72,.74),river*(1.-w.silt));
       stone*=1.+(waves.crest-.5)*1.5*smoothstep(.02,.4,depth)*visibility*(1.-cloud)*(1.-smoothstep(.1,.6,px));
       bed=illuminate(stone,light,visibility);
     }else bed*=.86;
     body=sqrt(mix(squared(body),squared(bed),through*(1.-pool)));
   }
 }
 // 反射：天空按粗糙度抹匀，岸上的东西来自平面倒影。
 vec3 env=horizonColor(R);float lost=1.;
 if(open>0.)env=mix(env,seaSky(R),open);
 float level=max(w.inland,max(w.calm,w.sea*(1.-smoothstep(.25,.55,w.fetch))));
 // 西角那片湾和潮滩连着，同样映着山。
 float bay=1.-smoothstep(3900.,4800.,length(xy-vec2(695263.,423172.)));level=max(level,bay);
#if LOW_TERRAIN != 1
 // 外海的一个像素里有朝各个方向的浪面，映的是一大片天的平均；再远就只剩天边的颜色。
 float far=max(max(smoothstep(.12,.68,open),smoothstep(.18,.64,river)),smoothstep(2.5,7.,px));
 // 有风的湾内仍看得见远岸山脚；白浪多的外海只保留天光。
 level=max(level,coastal.x*step(600000.,xy.x)*open*(1.-smoothstep(.47,.84,w.fetch)));
 if(far<1.){skyBlur=min(5.6,log2(1.+sqrt(rough)*.32*float(textureSize(cloudPhoto,0).x)));env=mix(skyColor(R,visibility),env,far);skyBlur=0.;}
 // 在倒影图覆盖的水位、距离内，图里空着的地方多半是低岸上面的天。
 if(mirrorValid>.5)lost-=.65*(1.-smoothstep(3000.,4200.,dist))*(1.-smoothstep(5.,8.,abs(local.y-mirrorHeight)));
#endif
 // 低岸遮一部分天。掠射时迎着视线的浪坡还能照见天光，横越风带时水色随之变化。
 // 先处理天空底色，避免西角湾和倒影图的半透明边缘被二次压黑。
 float shore=(1.-valley)*lost*level*(.69+.31*daylight)*(1.-smoothstep(.017,.092,V.y+min(.041,.18*(R.y-V.y))));
 env*=1.-vec3(.51,.43,.43)*shore;
#if LOW_TERRAIN != 1
 env=shoreMirror(env,V,tilt,rough,dist,level);
#endif
 float cosine=max(.02,mix(V.y,dot(V,wn),.72)),facetRough=rough;
 float pathWeight=1.,whiteWater=0.;
 if(valley>0.&&w.sea<.01){
   // 用反射方向和浪坡的角宽估计可见天空，平面倒影已覆盖的部分不再遮挡。
   vec2 ray=vec2(R.x,-R.z);
   float rise=max((baseHeight((xy+ray*175.-gridOrigin)/200.)-altitude)/175.,
                  (baseHeight((xy+ray*580.-gridOrigin)/200.)-altitude)/580.);
   float spread=.035+1.35*sqrt(rough);
   float sky=smoothstep(-spread,spread,R.y-rise);
   float depth=smoothstep(.08,.72,w.shallow);
   vec2 broken=textureLod(field,xy*.004,2.).ra;
   // 深槽的长波和浅滩的碎浪改变迎光坡度。按世界坐标分布，远景不随帧跳动。
   float riffles=smoothstep(.37,.63,broken.y*.65+macro.a*.35);
   float rapid=smoothstep(.006,.085,w.steep);
   float chop=(.25+.75*rapid)*(1.-.72*depth);
   float facet=riffles*(.065+.21*depth+.11*rapid);
   cosine+=valley*(facet-.045);
   facetRough*=mix(1.,.24+chop+.94*riffles,valley);
   pathWeight=mix(1.,sky*(1.-.84*riffles),valley);
   env=mix(env,body,valley*(1.-sky)*(1.-reflectedShare));
   whiteWater=valley*chop*smoothstep(.36,.76,broken.x)*(.26+.52*riffles);
 }
 float F=waterFresnel(clamp(cosine,.02,1.),facetRough);
 // 浑水流急，水面碎，朝着人的小坡面多，映天的少。
 F*=1.-.35*w.silt-.45*turbid;env=mix(env,dot(env,vec3(.27,.61,.12))*vec3(1.03,1.,.92),.8*turbid);
 vec3 c=sqrt(mix(squared(body),squared(env),F));
 if(river>.1){
   float crest=smoothstep(.24,.76,riffle);
   c*=1.+river*(.155*(crest-.5)+.13*(streak-.5)-.05*melt);
   c=mix(c,illuminate(vec3(.19,.185,.16)*(.60+.45*riffle),light,visibility),ridge*(.75-.14*crest));
 }
 // 太阳低的时候，太阳周围那团亮天也映在水上，铺成比日光本身宽得多的一片暖色。
 float path=sunGlitter(V,sun,tilt,rough);
 if(gold>.01)path+=(1.-ocean)*.34*gold*sunGlitter(V,sun,tilt*.6,rough+.035);
 c+=glitterTone()*visibility*path*pathWeight*(1.-reflectedShare);
 if(daylight<.6&&moon.w>.01)c+=vec3(.62,.72,.88)*moon.w*(1.-daylight)*(1.-cloud*.9)*.55*sunGlitter(V,moon.xyz,tilt,rough);

 // 白水：外海白帽按风速的覆盖率（Monahan 1980），河里看坡降，岸边是一线细沫。
 float U=2.+15.*wind,caps=3.84e-6*pow(max(0.,U),3.41);
 float amount=max(foamy*(.86+.34*(waves.crest-.5)+.26*(gust-.5)),wake.z);
 if(open>.01){
   float worn=smoothstep(3.,30.,px),top=1.02-.62*sqrt(caps*2.);
#if LOW_TERRAIN == 1
   // 流畅档没有时间抗锯齿，小白帽在远处按覆盖率显示。
   worn=smoothstep(.12,2.4,px);
#endif
   amount=max(amount,open*w.fetch*mix(smoothstep(top-.05,top+.08,waves.crest+.10*(gust-.5))*.85,caps,worn));
 }
#if LOW_TERRAIN != 1
 if(river>.24){
   float shallows=1.-smoothstep(.08,.58,w.shallow);
   float rapid=smoothstep(.014,.10,w.steep)*(1.-.85*turbid)*shallows,rim=.12*shallows;
   amount=max(amount,river*smoothstep(.24,.58,river)*clamp(smoothstep(.60-.26*rapid,.98-.22*rapid,.62*streak+.38*waves.crest)*(.12*shallows+.88*rapid)+rim*streak,0.,mix(.95,.42,smoothstep(1.,6.,px))));
 }
#endif
 if(amount>.015||whiteWater>.015){
   // 泡沫在海里沿岸拉长，在河里沿流向拉长。
   vec2 run=open>.01?shoreRun(xy):w.flow;
   mat2 F=mat2(run.x*.72,-run.y,run.y*.72,run.x);
   if(open<=.01&&river<=.24)F=mat2(1.);
   float grain,lace=foamLace(F*p,F*anchor,F*dx,F*dy,amount,grain);
#if LOW_TERRAIN == 1
   // 小于一个像素的泡沫网眼直接按面积混色，避免低分辨率下门槛图反复开关。
   lace=mix(lace,amount*.92,smoothstep(.035,.32,px));
#else
   // 岸边的薄沫窄于远处一个像素，按覆盖率消退。
   lace=mix(lace,amount*(1.-.81*valley),max(valley,.55*streamMix));
#endif
   c=mix(c,foamLight(grain,visibility),min(1.,max(lace,whiteWater)));
 }
#if LOW_TERRAIN != 1
 if(open>.01)c*=1.+open*(.46*(waves.crest-.5)-.27*(1.-cloudShade(xy)));
#endif
 return c;
}
// 过渡带由上层海水负责浪花，只补水膜反射，避免同一像素画两次碎沫。
vec3 swashBed(vec3 sand,Surf s,float coast,vec3 V,float grit,float amount){
 float reach=s.reach-coast+.55*(grit-.5);
 float film=smoothstep(-.19,.22,reach);
 float wet=1.-smoothstep(s.reach-.3,max(s.reach,s.wetEdge)+2.6,coast);
 float F=pow(clamp(1.-V.y,0.,1.),4.);
 float reflectance=mix(wet*(.026+.7*F),.02+.91*F,film);
 return sqrt(mix(squared(sand),squared(horizonColor(-V)),amount*reflectance));
}
// 冲上滩又退回去的一层薄水：上冲时前沿一道厚沫，退下时沫被拉成丝，水退尽的湿沙短时间像镜子。
vec3 shadeSwash(vec3 sand,vec3 dryLit,Surf s,vec2 xy,float coast,vec3 V,float visibility,float amount){
 float inside=s.reach-coast;
 if(inside<-26.||amount<.01)return sand;
 vec2 p=vec2(local.x,-local.z),anchor=origin-vec2(500000.,400000.),dx=dFdx(p),dy=dFdy(p);
 float span=max(length(dx),length(dy));
 float feather=LOW_TERRAIN==1?min(2.5,.65*span):min(.9,.4*span);
 vec2 rip=textureGrad(field,p*.17+fract(anchor*.17)+vec2(0.,seconds*.03),dx*.17,dy*.17).ra-.5;
 inside+=.58*rip.x+.23*rip.y;
 float film=smoothstep(-.05-feather,.12+feather,inside)*amount;
 float exposed=(1.-smoothstep(s.reach-.3,max(s.reach,s.wetEdge)+2.6,coast+.8*rip.y))*(1.-film)*amount;
 float up=clamp(V.y,0.,1.);
 vec3 ray=reflect(-V,normalize(vec3(rip.x*.10*film,1.,rip.y*.10*film)));ray.y=max(.02,ray.y);
 float blend=smoothstep(1.8,5.,coast+.45*rip.y);
 vec3 sky=horizonColor(ray);
 if(LOW_TERRAIN!=1&&blend*daylight>.0)sky=mix(sky,skyPhoto(ray,0.),blend*daylight);
 float F=.02+.98*pow(1.-up,5.);
 // 水膜先把沙浸黑，再映天。
 vec3 c=mix(sand,sand*.72,film);
 c=sqrt(mix(squared(c),squared(sky),clamp(film*F+exposed*(.031+.94*pow(1.-up,3.8))*(.75+.50*rip.y),0.,1.)));
 // 太阳低的时候，湿沙和水膜朝太阳那一溜是亮的。
 c+=glitterTone()*visibility*(film+exposed*.47)*sunGlitter(V,sun,rip*.08,.012);
 if(film>.01){
   vec2 along=shoreRun(xy),toShore=vec2(along.y,-along.x);
   float pull=s.ebb*.32;
   // 沫带平行岸线；退浪把网眼往海里拽长。
   vec2 stretch=vec2(.50,1.-pull);
   mat2 M=mat2(along.x,toShore.x,along.y,toShore.y);
   vec2 o,q=swashUV(M,p,anchor,inside,s,o);
   float rim=exp(-max(0.,inside)*mix(2.1,1.4,s.ebb)),sheet=exp(-max(0.,inside)*mix(.13,.21,s.ebb));
   // 每一次退水留下一道沫线：带子贴着等岸距线走，沿岸断断续续。
   vec2 trail=textureLod(field,vec2(dot(p+anchor,along)*.027,inside*.14),1.).ra;
   float ribbon=smoothstep(.32,.69,trail.y+.47*rip.y);
   rim*=smoothstep(.13,.59,trail.x+.64*rip.x);
   float wave=mix(s.last,s.height,smoothstep(0.,.4*swellT,s.age));
   float cover=clamp(rim*mix(.90,.46,s.ebb)+sheet*mix(.36,.52,s.ebb)*(.25+.98*ribbon),0.,1.);
   float grain;cover*=film*(.10+.90*smoothstep(.10,.55,wave));
   float lace=foamLace(q,o,(M*dx)*stretch,(M*dy)*stretch,cover,grain);
#if LOW_TERRAIN == 1
   lace=mix(lace,cover*.92,smoothstep(.035,.32,span));
#endif
   c=mix(c,foamLight(grain,visibility),lace*smoothstep(0.,.06,cover));
 }
 return c;
}
`;
