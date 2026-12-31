import { islandGLSL, surveyGLSL } from './photo-ground.js';
import { fallsDesertGLSL } from './falls-ground.js';

// 瀑布、崖壁、溪水和水雾的着色。材质编号：80 崖壁，81 崖顶草皮，90–92 水帘，93 落水白沫，94 水潭，47 溪流。
export const fallsGLSL = `
${islandGLSL}
${surveyGLSL}
${fallsDesertGLSL}
float luma3(vec3 c){return dot(c,vec3(.27,.61,.12));}
uniform highp sampler2DArray fallRock;uniform float fallReady;
vec3 tilted(vec3 N,float height){
 vec3 dx=dFdx(p),dy=dFdy(p),r1=cross(dy,N),r2=cross(N,dx);
 float area=dot(dx,r1);
 vec3 g=(r1*dFdx(height)+r2*dFdy(height))*sign(area)/max(abs(area),1e-5);
 return normalize(N-clamp(g,vec3(-.75),vec3(.75)));
}
vec3 slopeTurf(vec3 world,float dist){
 vec2 q=vec2(world.x,-world.z);
 // 细纹理按模型坐标取样：全岛坐标几十万米，乘上频率以后浮点不够用，草地上会裂出一道道弧纹。
 // 陡面换成竖直投影，不然平面贴图沿坡往下拉成一条条。
 vec3 face=abs(normalize(cross(dFdx(local),dFdy(local))+vec3(0.,1e-9,0.)));
 vec2 st=face.y>.62?local.xz:vec2(face.x>face.z?local.z:local.x,-local.y*1.15);
 vec3 near=texture(photoGround,vec3(st*.21,3.)).rgb,wide=texture(photoGround,vec3(st*.037+.3,3.)).rgb;
 vec3 turf=mix(near,wide,.35+.3*smoothstep(30.,220.,dist));
 vec3 c=surveyColor(turf,mix(islandColor(q),vec3(.220,.220,.154),.72),.34+.50*smoothstep(10.,220.,dist));
 // 草坡不是一张绒布：成团的深草、枯黄和露土的斑。
 vec4 clump=texture(field,st*.043),patchy=texture(field,(q+world.y)*.0105);
 c*=mix(vec3(1.),vec3(.96,.86,.70),smoothstep(.52,.74,patchy.a));
 // field 的绿通道是细胞噪声，拿来做斑会成一个个圆点。
 c=mix(c,vec3(.150,.128,.092)*(.8+.6*near.g),smoothstep(.56,.86,patchy.r+.4*(clump.a-.5))*.34);
 return mix(c,vec3(.174,.162,.135)*(.72+.53*clump.r),.24+.43*(1.-face.y))*(.80+.26*clump.r);
}
// 草皮里露出成片的裸岩：grass 是草的占比，1 为整片草。
vec3 rockyTurf(vec3 world,inout vec3 N,float grass,float dist){
 vec3 turf=slopeTurf(world,dist);
 // 斯科加湿坡。崖头从苔丛过渡到迎风的草甸，外缘透出凝灰岩。
 if(st.z>81.1){
   vec2 cliffUV=local.xz+vec2(.18,-.12)*local.y;
   vec4 mats=texture2D(field,cliffUV*.014),tuft=texture2D(field,cliffUV*.091);
   float crest=smoothstep(.09,.81,st.y+.18*(mats.a-.5));
   float dry=smoothstep(.23,.79,.65*mats.r+.35*tuft.g+.09*crest);
   vec3 live=mix(vec3(.126,.141,.099),vec3(.225,.225,.146),dry)*(.77+.36*tuft.r);
   vec3 peat=mix(vec3(.132,.121,.102),vec3(.256,.244,.195),mats.g);
   float bank=1.-smoothstep(.36,.75,abs(N.y)+.42*(mats.r-.5));
   turf=mix(live,turf,.13+.10*crest);
   turf=mix(turf,peat,bank*(.57+.21*tuft.a));
   return turf*mix(vec3(1.),vec3(1.19,.94,.71),autumn*.82);
 }
 if(grass>.99)return turf;
 vec2 q=local.xz;
 float cover=texture2D(field,q*.027).r+.45*(texture2D(field,q*.13).a-.5)+.3*(texture2D(field,q*.61).b-.5);
 float bare=smoothstep(grass-.16,grass+.16,cover+.22*(texture2D(field,q*1.7).r-.5));
 vec3 grit=texture(photoGround,vec3(q*.19,4.)).rgb;
 N=tilted(N,luma3(grit)*.118*bare*(1.-smoothstep(30.,160.,dist)));
 vec3 stone=vec3(.345,.315,.262)*(.45+1.6*luma3(grit))*(.75+.5*texture2D(field,q*.047).a);
 stone=mix(stone,vec3(.30,.29,.17),smoothstep(.55,.75,texture2D(field,q*.33).r)*.45);
 return mix(turf,stone,bare);
}
// 玄武岩柱和崩落的断块以各自景点为原点。端面保留颗粒，横向节理只横切直立的岩壁。
vec3 columnFace(vec3 body,inout vec3 N,vec3 paint,float dist){
 // 崩落的六棱柱同时有斜断面和碎角。插值法线会在同一个面中途换轴。
 vec3 w=abs(cross(dFdx(body),dFdy(body)));
 vec2 q=w.y>max(w.x,w.z)?body.xz:vec2(w.x>w.z?body.z:body.x,body.y);
 float wear=texture(field,q*vec2(.18,.091)).r;
 float seed=clamp((st.z-85.01)*5.,0.,1.);
 float strata=body.y*(.45+.32*seed)+seed*2.3+.052*wear;
 float aa=clamp(fwidth(strata),.005,.32),joint=abs(fract(strata)-.5);
 float crack=(1.-smoothstep(.002,.026+aa,joint))*(1.-smoothstep(.044,.26,aa));
 crack*=step(85.005,st.z)*(1.-smoothstep(.16,.61,abs(N.y)));
 vec3 grit=texture(photoGround,vec3(q*vec2(.29,.22),4.)).rgb;
 float g=luma3(grit);
 float face=mix(g*.47,luma3(texture(fallRock,vec3(q*vec2(.44,.28),2.)).rgb),fallReady);
 N=tilted(N,(g*.031+face*.068)*(1.-smoothstep(22.,144.,dist)));
 float rough=clamp(.49+.68*g+1.48*face,.52,1.48);
 vec3 c=luma3(paint)*vec3(.78,.84,.93)*rough*(.73+.49*wear)*(1.-.52*crack);
 // 斯科加瀑布旁的断面挂苔，朝天的湿岩面接住水雾里的散射光。
 if(st.z>85.25){
   float wet=1.-smoothstep(17.,44.,abs(body.x));
   vec3 R=reflect(normalize(p-cameraPosition),N);
   c=paint*rough*(.67+.51*wear)*(1.-.26*wet);
   c+=vec3(.080,.087,.093)*smoothstep(.27,.79,R.y)*wet;
   return mix(c,vec3(.142,.161,.078)*rough,smoothstep(.2,.73,N.y+.7*(wear-.5))*(1.-winter));
 }
 float lichen=smoothstep(.44,.9,N.y)*smoothstep(.54,.86,wear)*(1.-winter);
 return mix(c,vec3(.235,.245,.16)*(.6+.8*g),lichen*.63);
}
vec3 barrenCap(vec3 world,float dist){
 vec2 q=vec2(world.x,-world.z);
 return vec3(.80,.77,.70)*surveyColor(texture(photoGround,vec3(local.xz*.17,2.)).rgb,islandColor(q),.4+.5*smoothstep(10.,220.,dist));
}
// style，2 夹红土层，3 几乎不长苔的灰崖。
// 层 0 岩壁反照率，1 岩壁法线，2 黑玄武岩反照率，3 苔草反照率。没到货前用地表贴图顶着。
vec4 rockTap(float layer,vec2 uv){
 vec4 scan=texture(fallRock,vec3(uv,layer));
 if(fallReady>=1.)return scan;
 if(layer==1.)return mix(vec4(.5,.5,1.,1.),scan,fallReady);
 vec3 c=texture(photoGround,vec3(uv*1.7,layer>2.5?3.:4.)).rgb;float g=luma3(c);
 vec4 base=vec4((layer>2.5?vec3(.446,.381,.143):layer>1.5?vec3(.129,.110,.092):vec3(.486,.324,.194))*(.3+1.9*g),1.);
 return mix(base,scan,fallReady);
}
vec3 fallCliff(vec3 world,inout vec3 N,vec3 paint,float dist,float style){
 // 三个投影按法线加权，台面单独从上往下投，不做坐标扭曲：扭曲会把岩纹拧成圈。
 vec3 w=abs(N);w*=w;w*=w;w/=max(.001,w.x+w.y+w.z);
 vec2 top=mat2(axisX.xz,vec2(-axisX.z,axisX.x))*local.xz;
 vec2 zy=vec2(top.y,-world.y),xy2=vec2(top.x,-world.y);
 #define TRI(layer,scale,shift) (rockTap(layer,zy*(scale)+(shift)).rgb*w.x+rockTap(layer,xy2*(scale)+(shift)).rgb*w.z+rockTap(layer,top*(scale)+(shift)).rgb*w.y)
 float along=dot(top,vec2(.83,.56));
 vec4 broad=texture2D(field,vec2(along*.0046,world.y*.0071));
 vec4 mid=texture2D(field,vec2(along*.019,world.y*.031)+.37);
 vec4 fine=texture2D(field,vec2(along*.094,world.y*.083)+.71);
 float close=1.-smoothstep(35.,140.,dist),far=smoothstep(150.,900.,dist);
 // 熔岩一层层叠上去：层厚不一，层顶是台面，层底被上一层遮住发暗。
 float at=world.y*.14+2.1*(broad.r-.5)+1.2*(mid.a-.5)+.35*(fine.g-.5);
 float bed=floor(at),f=at-bed;
 float soft=clamp(fwidth(at),.02,.5),keep=1.-smoothstep(.2,.5,soft);
 float lush=step(style,-.5),barren=step(2.5,style);
 float under=smoothstep(.66,.97,f)*keep;
 float lip=(1.-smoothstep(.0,.16,f))*keep;
 float tone=texture2D(field,vec2(bed*.173+.11,along*.0031)).a;
 vec2 s0=vec2(.071),shift=vec2(bed*.37,0.);
 vec3 strata=TRI(0.,.071,shift);
 vec3 block=TRI(2.,.093,shift.yx);
 vec3 grain=TRI(2.,.41,vec2(.3));
 float g=luma3(strata)/.345,gb=luma3(block)/.112,gn=mix(1.,luma3(grain)/.112,.8*close);
 vec3 nt=(rockTap(1.,zy*s0+shift).rgb*w.x+rockTap(1.,xy2*s0+shift).rgb*w.z)*2.-1.;
 // 贴图的横轴沿 z 或 x，纵轴向上是法线贴图的绿通道。
 vec3 bump=vec3(nt.x*w.z,nt.y*(w.x+w.z),nt.x*w.x*sign(N.x));bump.x*=sign(N.z);
 N=normalize(N+bump*(1.-.75*far)*.9);
 // 竖向节理：每层里错开的暗缝，近处再加一道细的。
 float jn=texture2D(field,vec2(along*.071+bed*.29,world.y*.0042+bed*.13)).r;
 float jf=texture2D(field,vec2(along*.23+bed*.61,world.y*.017+bed*.37)).g;
 // 节理走走停停，不是从头划到底的一道。
 float broken=smoothstep(.30,.62,fine.b+.5*(mid.r-.5));
 float joint=(1.-smoothstep(.0,.038,abs(jn-.5)))*(1.-smoothstep(90.,420.,dist))*(1.-w.y)*(.3+.7*broken);
 float hair=(1.-smoothstep(.0,.035,abs(jf-.48)))*close*(1.-w.y)*broken;
 // 横向的碎裂面，近看把竖纹截开。
 hair=max(hair,(1.-smoothstep(.0,.03,abs(texture2D(field,vec2(along*.027,world.y*.19+bed*.3)).g-.5)))*close*(1.-w.y));
 vec3 rock=mix(vec3(.170,.165,.152),vec3(.285,.262,.222),smoothstep(.30,.72,tone));
 rock=mix(rock,vec3(.255,.212,.155),smoothstep(.60,.86,mid.g)*.5);
 // 整根整根的岩柱深浅不一，远处看得出竖向。
 rock*=.78+.44*texture2D(field,vec2(along*.034+.19,world.y*.006+bed*.07)).a;
 if(barren>.5){rock=mix(vec3(.385,.350,.290),vec3(.575,.525,.435),tone);strata=vec3(luma3(strata))*vec3(1.01,1.,.97);joint=max(joint,(1.-smoothstep(.0,.055,abs(jn-.5)))*(1.-smoothstep(120.,520.,dist))*(1.-w.y)*(.45+.55*broken));}
 rock*=mix(strata/max(.05,luma3(strata)),vec3(1.),.55)*mix(g,gb,.45)*gn;
 rock*=(1.-.50*under)*(1.-.62*joint)*(1.-.30*hair)*(1.+.28*lip);
 // 渗水从上往下挂成竖痕，水雾够得着的地方整片发湿。
 float seep=smoothstep(.56,.80,texture2D(field,vec2(along*.052,world.y*.0046)).g);
 float soaked=clamp(paint.z*smoothstep(.30,.65,mid.b+.3*(fine.r-.5)),0.,1.);
 rock*=(1.-.34*seep)*(1.-.26*soaked);
 rock=mix(rock,rock*vec3(.92,.97,1.04),max(seep,soaked));
 // 苔只在台面、裂缝和打湿处生根，边缘用苔草贴图和细噪声打碎。
 vec3 leaf=TRI(3.,.19,vec2(0.)),sprig=TRI(3.,.63,vec2(.5));
 float tuft=luma3(leaf)/.385,tiny=luma3(sprig)/.385;
 float shelf=max(smoothstep(.22,.62,N.y),.85*lip);
 float crevice=max(1.-smoothstep(.0,.085,abs(jn-.5)),1.-smoothstep(.0,.05,abs(jf-.48)));
 // 崖沿垂下来的草帘，下缘参差。
 float drape=smoothstep(.80-.08*lush,.95-.05*lush,st.y+.30*(mid.g-.5)+.22*(fine.r-.5));
 float seat=.62*shelf+.30*crevice+.24*soaked+.46*lush+.9*drape-.30*under;
 float grow=seat+.95*(broad.g-.5)+.65*(mid.r-.5)-.40
  +mix(.0,.34*(tuft-1.)+.26*(tiny-1.)*close+.45*(fine.a-.5),1.-far);
 // 水汽足的陡壁上，整块苔褥随岩阶垂落。远处细小裂缝由相邻苔色覆盖。
 if(lush>.5){
   float blanket=.76*(broad.a-.5)+.52*(mid.r-.5)+.16*(fine.a-.5);
   float ledges=.22+.31*shelf+.53*drape+.15*soaked-.13*under+blanket;
   grow=mix(grow,ledges,.48+.40*smoothstep(65.,190.,dist));
 }
 float moss=smoothstep(-.11*lush,.07+soft*.2+.35*lush,grow);
 if(style>1.)moss*=barren>.5?.15:.4;
 moss=max(moss,paint.y*(barren>.5?.25:smoothstep(.15,.75,paint.y+.5*(tiny-1.)+.6*(mid.a-.5))));
 if(style>1.5&&style<2.5){
  float red=world.y*.094+.5*(broad.r-.5)+.10*(g-1.),band=abs(fract(red)-.5);
  float clay=(1.-smoothstep(.07,.115,band))*smoothstep(.30,.52,texture2D(field,vec2(floor(red)*.37,along*.0023)).a);
  rock=mix(rock,vec3(.335,.150,.105)*g,clay*.86);moss*=1.-.8*clay;
 }
 vec3 cushion=mix(vec3(.130,.144,.088),vec3(.254,.264,.162),clamp((mid.a-.5)*1.7+(broad.a-.5)+.5,0.,1.));
 cushion=mix(cushion,vec3(.34,.29,.12),smoothstep(.56,.78,fine.g)*.55);
 cushion*=(.45+.55*mix(tuft,tiny,.5*close))*(1.-.18*soaked);
 cushion=mix(cushion,slopeTurf(world,dist)*(.65+.35*tuft),max(paint.y,.45*drape));
 if(lush>.5){
   float matHue=smoothstep(.24,.81,.56*broad.a+.32*mid.a+.12*fine.r);
   vec3 denseMoss=mix(vec3(.119,.135,.090),vec3(.239,.248,.152),matHue);
   cushion=mix(cushion,denseMoss*(.72+.24*tuft+.14*mid.g),.73);
   rock=mix(rock,vec3(.201,.187,.158)*(.76+.35*mid.r),.23);
 }
 // 陡壁常年淋水，暗苔留在能积土的岩阶上。
 float basalt=(1.-barren)*(.46+.41*(1.-shelf));
 rock=mix(rock,luma3(rock)*vec3(.68,.68,.67),basalt);
 moss*=1.-basalt*(.81-.52*drape);
 vec3 c=mix(rock,cushion,moss*(.72+.28*smoothstep(.0,.3,grow+drape)));
 c*=1.-.14*paint.z*(1.-.55*moss);
 #undef TRI
 // 背阴处压暗有限度，不落成死黑。
 float wet=clamp(.20*basalt+.82*soaked+.38*seep*paint.z,0.,1.)*(1.-.77*moss);
 vec3 V=normalize(cameraPosition-p),R=reflect(-V,N);
 float shine=smoothstep(.13,.72,R.y)*(.075+.19*(1.-abs(dot(N,V))));
 shine+=.67*pow(max(0.,dot(R,sun)),52.)*(1.-cloud)*smoothstep(.0,.12,sun.y);
 return c*(.34+.66*paint.x)+vec3(.81,.91,.96)*shine*wet;
}
// 落水处被水雾打湿，离开水潭后从大卵石过渡到碎砾。
vec3 shingle(vec3 world,inout vec3 N,float dist){
 vec2 q=local.xz;
 float sorted=texture(field,q*.024).a;
 vec4 big=texture(photoGround,vec3(q*.23,2.));
 vec4 small=texture(photoGround,vec3(q*.41,9.));
 vec4 rock=mix(small,big,.34+.52*smoothstep(.23,.72,sorted));
 N=tilted(N,.095*rock.a*(1.-smoothstep(25.,95.,dist)));
 float wet=1.-smoothstep(12.,55.,length(q)+13.*(sorted-.5));
 return rock.rgb*mix(vec3(.76,.75,.72),vec3(.50,.53,.54),wet);
}
float fallSheet(vec2 uv,float shutter){
 vec2 q=uv*vec2(.5,.5),f=abs(fract(q)*2.-1.);
 f.x=.07+.84*f.x;
 // 落到下半程时一帧内已走过好几个纹素。合并投影像素和约 1/90 秒的运动长度，取同一张图的较粗级。
 vec2 dx=dFdx(uv),dy=dFdy(uv);
 dy.y=sqrt(dy.y*dy.y+shutter*shutter);
 return textureGrad(waterAtlas,(vec2(1)+.008+.984*f)*.5,dx*vec2(.413,.492),dy*vec2(.413,.492)).g;
}
// 水柱各有初速。按飞行时间推进纹理，相邻股的相位差不会随运行时间发散。
vec4 fallingWater(float layer,vec3 tint,float sunshine){
 float drop=max(0.,tint.x*128.*st.y);
 float head=.09+.71*clamp(tint.y,0.,1.);
 float phase=sqrt(drop+head)-sqrt(head)-seconds*sqrt(9.81*.5)*(1.-.055*layer);
 float x=local.x+local.z*.35+layer*3.7;
 float pulse=texture2D(field,vec2(x*.047+layer*.31,phase*.115)).r;
 float spray=smoothstep(0.,21.,drop);
 float sway=(.18+.24*spray)*sin(phase*1.54+x*.7)*spray+(pulse-.5)*spray*(1.+wind*1.35);
 vec2 uv=vec2((x+sway)*.105,phase*.31);
 float strand=fallSheet(uv,.0076);
 float fine=fallSheet(uv*vec2(2.7,2.1)+vec2(.37*layer,.21),.016);
 float comet=texture2D(field,vec2((x-sway)*.13,phase*.21+layer*.4)).a;
 float bundle=texture2D(field,vec2(st.x*1.24+.016*sway+.41*layer,.036*phase)).a;
 float body=.52*strand+.28*fine+.44*(pulse-.45)+.24*(comet-.45)+.43*(bundle-.46);
 float fallen=clamp(st.y,0.,1.);
 float edge=min(st.x,1.-st.x);
 // 两边的薄水束先被风撕开，厚水束在下半段才散成飞沫。
 float tear=(.018+.15*fallen*(1.2-tint.y))*(.4+1.3*pulse);
 tear+=spray*(.075*(pulse-.5)+.044*(comet-.5));
 float side=smoothstep(0.,.05+.13*fallen,edge-max(0.,tear)*.55);
 float thick=mix(1.22,.86,smoothstep(0.,.55,fallen))*tint.y;
 float open=mix(.02,.30+.09*layer,smoothstep(.02,.5,fallen));
 float dense=smoothstep(open-.10,open+.42,body*thick+.16*(1.-fallen));
 // 主水帘越往下夹气越多。补回细丝之间的散射，薄支流仍可看到背后的岩石。
 float bubbles=smoothstep(.56,1.12,tint.y)*spray*(.12+.22*pulse+.21*fallen);
 dense+=bubbles*(1.-dense);
 // 宽瀑内层始终遮住坎壁，外层仍按水量分股。
 if(layer<.5)dense=max(dense,smoothstep(.80,1.22,tint.y)*.77+.19*smoothstep(.08,.24,tint.z));
 dense=max(dense,.92*(1.-smoothstep(.4,3.2,drop))*smoothstep(.12,.75,tint.y));
 float px=fwidth(uv.x)*9.;
 dense=mix(dense,min(.98,.70*tint.y),smoothstep(.6,2.5,px));
 float white=clamp(.04+1.17*body+.26*fallen+.13*(pulse-.5),0.,1.);
 float shade=mix(.67,1.,smoothstep(.19,.87,tint.y))*(.83+.24*bundle);
 float glassy=1.-smoothstep(.3,3.4,drop+2.*(strand-.5));
 // 水帘是白到暖灰：背阴处的天光偏蓝，底色往暖里配才不发青。
 vec3 c=mix(vec3(.42,.51,.52),vec3(.995,.994,.974),white);
 c=mix(c,vec3(.28,.38,.356)+.29*strand,.62*glassy);
 c=mix(c,c*mix(vec3(.66,.58,.45),vec3(.84,.78,.66),white),tint.z);
 vec3 lit=illuminate(c*shade,.36+.44*max(0.,dot(normalize(n),sun))+.36*(body-.5),sunshine);
 lit=mix(lit,vec3(luma3(lit))*vec3(1.01,1.,.98),.36);
 return vec4(lit,dense*side*(1.-.35*smoothstep(.86,1.,fallen)));
}
vec3 creekWater(vec3 world,vec3 V,vec2 flow,float depth,float froth,float silt,float sunshine,float dist){
 vec2 q=local.xz,run=vec2(dot(local.xz,vec2(-flow.y,flow.x)),dot(local.xz,flow));
 vec2 warp=texture2D(field,run*.021-vec2(0.,seconds*.017)).ra-.5;
 vec2 uv=run*vec2(.12,.055)+warp*.35-vec2(0.,seconds*.105);
 float a=sampleCell(waterAtlas,vec2(1,0),uv).g,b=sampleCell(waterAtlas,vec2(1,0),uv*2.3+vec2(.4,-seconds*.09)).g;
 vec2 r1=texture2D(field,run*vec2(.23,.11)-vec2(0.,seconds*.22)).ra-.5,r2=texture2D(field,run*vec2(.61,.37)+vec2(seconds*.07,-seconds*.31)).ra-.5;
 vec2 tilt=(r1*.34+r2*.20)*(1.-.75*smoothstep(25.,260.,dist));
 vec3 N=normalize(vec3(tilt.x,1.,tilt.y)),R=reflect(-V,N);R.y=abs(R.y);
 // 清浅的溪水先看见河床，只有掠射时才映出天色，倒影的蓝也收一半。
 float fres=.02+.55*pow(1.-clamp(mix(V.y,dot(V,N),.55),0.,1.),4.3);
 vec3 bed=texture(photoGround,vec3(q*.22+tilt*.33*depth,2.)).rgb*vec3(.80,.76,.66);
 vec3 body=illuminate(mix(bed,mix(vec3(.089,.185,.165),vec3(.40,.405,.33),silt),1.-exp(-(1.3+6.*silt)*depth)),.6,sunshine);
 vec3 sky=horizonColor(R)*(.59+.41*smoothstep(.0,.37,R.y));
 vec3 c=mix(body,mix(sky,vec3(luma3(sky))*vec3(.98,1.,.96),.55),fres);
 c+=vec3(.9,.82,.66)*pow(max(0.,dot(R,sun)),190.)*daylight*sunshine*(1.-cloud*.8)*.8;
 float foam=smoothstep(.72-.62*froth,1.02-.42*froth,.62*a+.38*b+.25*froth);
 return mix(c,illuminate(vec3(.91,.895,.85),.62,sunshine),foam*.93);
}
// 冰川河的急流：灰褐浑水打底，顺流拖长的白水在坎下连成片。c.g 是翻白，c.b 是退成缓水（渐隐进下面的河面）。
vec4 rapidsWater(vec3 tint,vec3 N,vec3 view,float sunshine){
 float bank=tint.x,drop=tint.y,calm=tint.z;
 if(bank<=0.||calm>=1.)discard;
 vec2 q=vec2(local.x,local.z);
 // 慢变横流弯折泡带。坎下整片翻白，坎间只有浪脊破碎。
 vec2 current=texture(field,q*vec2(.007,.004)-vec2(0.,seconds*.012)).ra-.5;
 vec2 w=q-vec2(0.,seconds*4.1);
 vec2 bend=texture(field,w*vec2(.026,.014)+.19*current).ar-.5;
 vec2 stream=w+current*1.9+bend*.49;
 float n2=texture(field,stream*vec2(.061,.031)).a;
 float n3=sampleCell(waterAtlas,vec2(1,0),stream*vec2(.109,.085)+bend*.034).g;
 vec2 uv=mat2(.84,.54,-.54,.84)*stream*.138;
 float ripple=texture(field,uv).r-texture(field,uv+.052).r;
 float surge=clamp(drop+.23*current.x+.19*bend.y,0.,1.);
 float lace=.43*n2+.39*n3+.43*bend.x+.33*ripple;
 float foam=smoothstep(.42,.78,lace+.52*surge)*(1.-.94*calm);
 vec3 silt=mix(vec3(.236,.29,.269),vec3(.48,.50,.41),smoothstep(.12,.89,n2+.37*current.x))*(1.+.36*ripple);
 float fres=.03+.55*pow(1.-clamp(dot(N,view),0.,1.),4.);
 silt=mix(silt,horizonColor(reflect(-view,N))*.8,fres*.55);
 vec3 white=vec3(.86,.86,.82)*(.69+.38*n3+.40*ripple);
 vec3 seen=illuminate(mix(silt,white,clamp(foam+.11*drop*n2,0.,1.)),.50+.45*max(0.,dot(N,sun)),sunshine);
 // 岸形已经由网格确定。只让浪花在岸内动，不能让整段岸线跟着 n2 漂移。
 return vec4(seen,smoothstep(0.,.029,bank)*(1.-smoothstep(.39,1.,calm)));
}
`;

// 温泉和间歇泉的蒸汽是一团团面向镜头的片。
export const mistVertex = `uniform float seconds,wind;attribute vec3 sprayInfo,sprayOrigin;
varying float age,seed,nearFade;varying vec2 sprite;
void main(){seed=sprayInfo.x;float r=sprayInfo.y;
 age=fract(seed*7.31+seconds*.14);
 vec3 drift=vec3(age*age*(wind+.19)*r,age*r*.60,sin(seed*86.)*r*.24*age);
 vec4 eye=modelViewMatrix*vec4(sprayOrigin+drift,1.);
 nearFade=smoothstep(.4,8.,-eye.z);sprite=position.xy*2.;
 eye.xy+=position.xy*vec2(1.47,1.)*r*(.84+.67*age);
 gl_Position=projectionMatrix*eye;}`;

export const mistFragment = `uniform sampler2D field;uniform float daylight,seconds;
varying float age,seed,nearFade;varying vec2 sprite;
void main(){vec2 q=sprite;
 float grain=texture2D(field,q*.28+vec2(seed*3.,age*.16+seed)).r,curl=texture2D(field,q*.67+vec2(age*.20,seed*5.)).a;
 float wisp=texture2D(field,sprite*vec2(.19,.11)+vec2(seed*7.,-seconds*.02-age*.3)).r;
 q+=.22*(vec2(grain,wisp)-.5)*2.;
 float body=max(0.,1.-dot(q,q));
 float a=body*body*smoothstep(.22,.82,grain*.6+curl*.4)*sin(age*3.14159)*.38*nearFade;
 if(a<.004)discard;
 vec3 mist=vec3(.965,.95,.925)*(.80+.18*grain)*(.14+.86*daylight);
 gl_FragColor=vec4(emitColor(mist),a);}`;

// 瀑布的水雾是一整片体积：从落点贴着水面铺开，往下游和下风侧越拉越长、越薄。
// 一个瀑布只画一个盒子的背面，沿视线在盒子里积分，所以没有一团团的圆片，填充也只有一层。
export const plumeVertex = `attribute vec4 plumeAt,plumeShape;attribute vec2 plumeAxis;
varying vec3 ray,rayFrom;varying float plumeMode;varying vec4 shape;varying vec3 axisU,axisZ;
void main(){
 shape=plumeShape;plumeMode=plumeAt.w;
 // 落入窄峡谷的宽瀑，雾沿对壁翻上来。
 shape.z*=1.+1.62*smoothstep(1.,3.,shape.x/shape.y);
 axisU=vec3(plumeAxis.x,0.,-plumeAxis.y);axisZ=vec3(plumeAxis.y,0.,plumeAxis.x);
 // shape：落点处半宽、下游长度、高、浓度。
 vec3 local=vec3(position.x*shape.x*2.2,position.y*shape.z*2.4,mix(-shape.z*.7,shape.y*1.5,position.z));
 vec3 origin=(modelMatrix*vec4(plumeAt.xyz,1.)).xyz;
 vec3 world=origin+axisU*local.x+vec3(0.,local.y,0.)+axisZ*local.z;
 vec3 eye=cameraPosition-origin;
 rayFrom=vec3(dot(eye,axisU),eye.y,dot(eye,axisZ));
 ray=vec3(dot(world-cameraPosition,axisU),world.y-cameraPosition.y,dot(world-cameraPosition,axisZ));
 gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;

export const plumeFragment = `uniform sampler2D field;uniform float daylight,cloud,gold,seconds,wind;uniform vec3 sun;
uniform mat4 projectionMatrix;
varying vec3 ray,rayFrom;varying float plumeMode;varying vec4 shape;varying vec3 axisU,axisZ;
void main(){
 vec3 dir=normalize(ray),safe=mix(dir,vec3(1e-4),vec3(lessThan(abs(dir),vec3(1e-4))));
 float W=shape.x,L=shape.y,H=shape.z;
 vec3 low=vec3(-W*2.2,0.,-H*.7),high=vec3(W*2.2,H*2.4,L*1.5);
 vec3 ta=(low-rayFrom)/safe,tb=(high-rayFrom)/safe,tmin=min(ta,tb),tmax=max(ta,tb);
 float enter=max(max(tmin.x,tmin.y),max(tmin.z,.8)),leave=min(min(tmax.x,tmax.y),tmax.z);
 if(leave<=enter)discard;
 // 宽瀑和单股窄瀑的落点近似椭球，沿射线积分高斯密度，噪声只改变雾量。
 if(plumeMode<0.){
   vec3 invScale=1./vec3(W,H,L*.61);
   vec3 o=(rayFrom-vec3(0.,.07*H,.13*L))*invScale,v=dir*invScale;
   float mid=clamp(-dot(o,v)/dot(v,v),enter,leave);
   vec3 q=rayFrom+mid*dir,r=o+mid*v;
   float density=exp(-1.86*dot(r,r))*min(1.,(leave-enter)*length(v));
   if(density<.014)discard;
   vec2 uv=vec2(q.x+.22*q.y,q.y+q.z*.31-seconds*1.93)/H;
   vec2 billow=textureLod(field,uv*.39,1.2).ar;
   float n=textureLod(field,uv*.94+.089*billow,1.5).a;
   float a=smoothstep(.013,.89,density*(.23+.74*billow.r+.57*n+.28*billow.g));
   a*=shape.w*.58*smoothstep(.4,5.,mid);
   float first=max(enter,mid-.48/length(v));
   vec3 world=cameraPosition+(axisU*dir.x+vec3(0.,dir.y,0.)+axisZ*dir.z)*first;
   vec4 clip=projectionMatrix*viewMatrix*vec4(world,1.);
   gl_FragDepth=clip.z/clip.w*.5+.5;
   vec3 tone=mix(vec3(.826,.873,.935),vec3(.99,.89,.765),gold*.75);
   gl_FragColor=vec4(emitColor(tone*(.14+.86*daylight)*(.81+.23*n)),a);
   return;
 }
 float ds=(leave-enter)/12.,t=enter+.5*ds;
 // 把近地风投到瀑口横向。飞沫自冲击区向上翻，离开瀑脚后主要随风和水流漂移。
 float total=0.,litMass=0.,mass=0.,moment=0.,square=0.,skew=(.10+.55*wind)*.6*dot(axisU.xz,vec2(.912,.410)),scale=1./max(5.,H*1.7);
 // 足迹取屏幕像素张角和射线步长中的较大者。稀薄云边跳过采样，也沿用同一层级。
 float pixelArc=max(length(dFdx(dir)),length(dFdy(dir)));
 float lod=clamp(log2(max(1.,256.*scale*max(pixelArc*(enter+leave)*.62,ds*.044))),0.,4.);
 vec3 lightAxis=vec3(dot(sun,axisU),sun.y,dot(sun,axisZ));
 for(int i=0;i<12;i++,t+=ds){
   vec3 q=rayFrom+dir*t;
   float run=clamp(q.z/L,0.,1.5),across=abs(q.x-skew*(max(0.,q.z)+q.y))/(W*(1.+.7*run));
   float top=H*(1.-.48*min(1.,run)),up=max(0.,q.y)/max(.5,top);
   // 紧贴落水处最浓，向下游指数变薄，盒子的边界前就淡到零。
   float d=smoothstep(-H*.65,H*.15,q.z)*exp(-2.6*run)*(1.-smoothstep(1.1,1.5,run))
     *(1.-smoothstep(.43,1.32,across))*exp(-1.7*up*up)*(1.-smoothstep(1.5,2.3,up));
   if(d<.004)continue;
   // 噪声只推动雾丝的浓淡。让前缘跟随整团水雾，避免一缕流动的水汽把前景石头盖住又露出。
   float w=d*(.08+.92*d),sampleAt=float(i)+.5;
   mass+=w;
   moment+=w*sampleAt;
   square+=w*sampleAt*sampleAt;
   float jet=1.-smoothstep(.03,.58,run);
   float speed=1.1+H*.045;
   vec2 flow=vec2((q.x-skew*q.z)*.75+q.y*.23,q.z*.34+q.y*.82-seconds*speed)*scale*.87;
   vec2 billow=textureLod(field,flow,lod).ra;
   vec2 fine=vec2(q.x*.9-q.z*.31,q.y*1.3+q.z*.21-seconds*2.1)*scale*1.68+.37;
   float n=.63*billow.r+.37*textureLod(field,fine+.066*(billow-.5),lod+.45).a;
   d*=1.+jet*(1.46*billow.y-.66);
   // 噪声从外缘往里啃：浓处连成一片，稀处撕成丝缕。
   d=max(0.,d*(.28+2.47*n*n)-(1.-n)*.158);
   total+=d;
   vec3 flank=vec3((q.x-skew*q.z)/W,up,run-.22);
   float facing=dot(flank,lightAxis);
   litMass+=d*clamp(.38+.50*up+.47*facing+.36*(billow.y-.5)-.17*d,0.,1.);
 }
 float a=(1.-exp(-total*ds*shape.w*2.3/max(4.,min(H,L))))*.72*smoothstep(0.,7.,enter+ds*3.);
 if(a<.006)discard;
 // 用雾团的浓度重心和纵深估算前缘，消除岩岸上逐像素跳动的深度网点。
 float centre=moment/mass;
 float first=enter+ds*max(0.,centre-1.55*sqrt(max(0.,square/mass-centre*centre)));
 vec3 world=cameraPosition+(axisU*dir.x+vec3(0.,dir.y,0.)+axisZ*dir.z)*first;
 vec4 clip=projectionMatrix*viewMatrix*vec4(world,1.);
 gl_FragDepth=clip.z/clip.w*.5+.5;
 vec3 view=normalize(world-cameraPosition);
 // 虹在反日点外 42 度，和观者的位置有关，不贴在水雾上。
 float deg=degrees(acos(clamp(dot(view,-sun),-1.,1.)));
 vec3 band=exp(-(vec3(42.1,41.2,40.2)-deg)*(vec3(42.1,41.2,40.2)-deg)*1.1);
 float bow=.55*(1.-smoothstep(.45,.85,cloud))*daylight;
 // 斯科加浓雾的外虹光谱顺序相反，晴天从河滩上看更接近这个角度。
 vec3 outer=vec3(50.8,52.1,53.4)-deg;
 band+=plumeMode*(band*1.2+1.05*exp(-outer*outer*.75));
 vec3 tone=mix(vec3(.895,.913,.942),vec3(1.0,.87,.73),gold*(.56-.28*cloud))*(.14+.86*daylight)+band*bow*.10;
 gl_FragColor=vec4(emitColor(tone*(.67+.43*litMass/total)),a);
}`;
