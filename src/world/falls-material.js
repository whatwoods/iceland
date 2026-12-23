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
 vec3 c=surveyColor(turf,mix(islandColor(q),vec3(.262,.292,.150),.72),.34+.50*smoothstep(10.,220.,dist));
 // 草坡不是一张绒布：成团的深草、枯黄和露土的斑。
 vec4 clump=texture(field,st*.043),patchy=texture(field,(q+world.y)*.0105);
 c*=mix(vec3(1.),vec3(.96,.86,.70),smoothstep(.52,.74,patchy.a));
 // field 的绿通道是细胞噪声，拿来做斑会成一个个圆点。
 c=mix(c,vec3(.150,.128,.092)*(.8+.6*near.g),smoothstep(.56,.86,patchy.r+.4*(clump.a-.5))*.34);
 return c*(.86+.28*clump.r);
}
// 草皮里露出成片的裸岩：grass 是草的占比，1 为整片草。
vec3 rockyTurf(vec3 world,inout vec3 N,float grass,float dist){
 vec3 turf=slopeTurf(world,dist);
 if(grass>.99)return turf;
 vec2 q=local.xz;
 float cover=texture2D(field,q*.027).r+.45*(texture2D(field,q*.13).a-.5)+.3*(texture2D(field,q*.61).b-.5);
 float bare=smoothstep(grass-.16,grass+.16,cover+.22*(texture2D(field,q*1.7).r-.5));
 vec3 grit=texture(photoGround,vec3(q*.19,4.)).rgb;
 N=tilted(N,luma3(grit)*1.4*bare*(1.-smoothstep(30.,160.,dist)));
 vec3 stone=vec3(.345,.315,.262)*(.45+1.6*luma3(grit))*(.75+.5*texture2D(field,q*.047).a);
 stone=mix(stone,vec3(.30,.29,.17),smoothstep(.55,.75,texture2D(field,q*.33).r)*.45);
 return mix(turf,stone,bare);
}
// 灰黑的熔岩层夹着凹进的凝灰层，苔挂在檐口和背阴的湿处，坡脚铺草。
// 单根石柱：横向节理每隔一两米一道，海浪溅得到的下半截发黑，柱头落着鸟粪和地衣。
vec3 columnFace(vec3 world,inout vec3 N,vec3 paint,float dist){
 vec2 q=vec2(world.x*.8+world.z*.6,world.y);
 float cellId=floor(q.x/1.3),wear=texture2D(field,q*vec2(.21,.13)).r;
 float joint=abs(fract(q.y*.62+texture2D(field,vec2(cellId*.137,.41)).a*5.)-.5);
 float crackLine=(1.-smoothstep(.0,.035,joint))*(1.-smoothstep(40.,130.,dist));
 vec3 grit=texture(photoGround,vec3(q*vec2(.23,.15),2.)).rgb;
 float g=luma3(grit);
 N=tilted(N,g*.9*(1.-smoothstep(30.,200.,dist)));
 vec3 c=paint*(.95+.34*g)*(.72+.55*wear)*(1.-.55*crackLine);
 c*=mix(.62,1.,smoothstep(4.2,8.5,world.y+2.5*(wear-.5)));
 float lichen=smoothstep(.55,.9,N.y+.5*(wear-.5))*smoothstep(7.,14.,world.y);
 return mix(c,vec3(.29,.30,.19)*(.6+.8*g),lichen*.6);
}
vec3 barrenCap(vec3 world,float dist){
 vec2 q=vec2(world.x,-world.z);
 return vec3(.80,.77,.70)*surveyColor(texture(photoGround,vec3(q*.17,2.)).rgb,islandColor(q),.4+.5*smoothstep(10.,220.,dist));
}
// style，2 夹红土层，3 几乎不长苔的灰崖。
// 层 0 岩壁反照率，1 岩壁法线，2 黑玄武岩反照率，3 苔草反照率。没到货前用地表贴图顶着。
vec4 rockTap(float layer,vec2 uv){
 if(fallReady>.5)return texture(fallRock,vec3(uv,layer));
 if(layer==1.)return vec4(.5,.5,1.,1.);
 vec3 c=texture(photoGround,vec3(uv*1.7,layer>2.5?3.:4.)).rgb;float g=luma3(c);
 return vec4((layer>2.5?vec3(.446,.381,.143):layer>1.5?vec3(.129,.110,.092):vec3(.486,.324,.194))*(.3+1.9*g),1.);
}
vec3 fallCliff(vec3 world,inout vec3 N,vec3 paint,float dist,float style){
 // 三个投影按法线加权，台面单独从上往下投，不做坐标扭曲：扭曲会把岩纹拧成圈。
 vec3 w=abs(N);w*=w;w*=w;w/=max(.001,w.x+w.y+w.z);
 vec2 zy=vec2(world.z,-world.y),xy2=vec2(world.x,-world.y),top=world.xz;
 #define TRI(layer,scale,shift) (rockTap(layer,zy*(scale)+(shift)).rgb*w.x+rockTap(layer,xy2*(scale)+(shift)).rgb*w.z+rockTap(layer,top*(scale)+(shift)).rgb*w.y)
 float along=dot(world.xz,vec2(.83,.56));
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
 float moss=smoothstep(.0,.07+soft*.2,grow);
 if(style>1.)moss*=barren>.5?.15:.4;
 moss=max(moss,paint.y*(barren>.5?.25:smoothstep(.15,.75,paint.y+.5*(tiny-1.)+.6*(mid.a-.5))));
 if(style>1.5&&style<2.5){
  float red=world.y*.094+.5*(broad.r-.5)+.10*(g-1.),band=abs(fract(red)-.5);
  float clay=(1.-smoothstep(.07,.115,band))*smoothstep(.30,.52,texture2D(field,vec2(floor(red)*.37,along*.0023)).a);
  rock=mix(rock,vec3(.335,.150,.105)*g,clay*.86);moss*=1.-.8*clay;
 }
 vec3 cushion=mix(vec3(.170,.230,.070),vec3(.395,.450,.125),clamp((mid.a-.5)*1.7+(broad.a-.5)+.5,0.,1.));
 cushion=mix(cushion,vec3(.34,.29,.12),smoothstep(.56,.78,fine.g)*.55);
 cushion*=(.45+.55*mix(tuft,tiny,.5*close))*(1.-.18*soaked);
 cushion=mix(cushion,slopeTurf(world,dist)*(.65+.35*tuft),max(paint.y,.45*drape));
 // 苔边薄处透出底下的石色。
 vec3 c=mix(rock,cushion,moss*(.72+.28*smoothstep(.0,.3,grow+drape)));
 c*=1.-.14*paint.z*(1.-.55*moss);
 #undef TRI
 // 背阴处压暗有限度，不落成死黑。
 return c*(.34+.66*paint.x);
}
// 河滩卵石：两档大小的石块，缝里发黑，远处收成带斑驳的灰。
vec3 shingle(vec3 world,inout vec3 N,float dist){
 vec2 q=world.xz;
 vec3 sum=vec3(0.);float height=0.,keep=1.-smoothstep(80.,300.,dist);
 for(int k=0;k<2;k++){
  float size=k==0?.34:1.15;
  vec2 st=q/size+(texture2D(field,q*.09).ra-.5)*.9,cell=floor(st),f=fract(st);
  float best=8.,id=0.;vec2 way=vec2(0.);
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
   vec2 o=vec2(i,j),c=cell+o;
   vec2 r=fract(sin(vec2(dot(c,vec2(12.7,31.1)),dot(c,vec2(26.9,8.3))))*4375.5);
   vec2 d=o+.15+.7*r-f;float l=dot(d,d);
   if(l<best){best=l;id=fract(r.x*7.3+r.y*3.1);way=d;}
  }
  float stone=1.-smoothstep(.20,.50,best);
  vec3 c=mix(vec3(.22,.214,.20),vec3(.62,.60,.555),id*id);
  c=mix(c,vec3(.34,.27,.19),step(.86,fract(id*13.7))*.7);
  float cover=k==0?1.:step(.62,id)*stone;
  c*=mix(.42,1.,stone);
  sum=k==0?c:mix(sum,c,cover);
  if(cover>.5||k==0){height=stone;N=normalize(vec3(way.x*.9*keep,1.,way.y*.9*keep));}
 }
 vec4 mottle=texture2D(field,q*.021);
 vec3 mean=vec3(.34,.328,.30)*(.8+.45*texture2D(field,q*.074+.3).a);
 return mix(mean,sum,keep)*(.74+.55*mottle.r)*(.9+.2*texture2D(field,q*.13).g);
}
vec3 fallSheet(vec2 uv){
 vec2 q=uv*vec2(.5,.5),f=abs(fract(q)*2.-1.);
 f.x=.07+.84*f.x;
 return textureGrad(waterAtlas,(vec2(1)+.008+.984*f)*.5,dFdx(uv)*vec2(.413,.492),dFdy(uv)*.492).rgb;
}
// 水自由落体，花纹按下落时间铺开：越往下拉得越长、跑得越快。
vec4 fallingWater(float layer,vec3 tint,float sunshine){
 float drop=tint.x*128.*st.y,tau=sqrt(drop+.35);
 float speed=seconds*1.9;
 float x=local.x+local.z*.35+layer*3.7;
 float sway=.22*sin(tau*2.1+x*.7-seconds*1.3)*smoothstep(0.,9.,drop);
 vec2 uv=vec2((x+sway)*.105,tau*.31-speed*.14);
 float strand=fallSheet(uv).g;
 float fine=fallSheet(uv*vec2(2.7,2.1)+vec2(.37*layer,-seconds*.13)).g;
 // 成团的水头一段一段往下掉。
 float pulse=texture2D(field,vec2((x+sway)*.047+layer*.31,tau*.115-speed*.052)).r;
 float comet=texture2D(field,vec2((x-sway)*.13,tau*.21-speed*.094+layer*.4)).a;
 float body=.55*strand+.30*fine+.42*(pulse-.45)+.30*(comet-.45);
 float fallen=clamp(st.y,0.,1.);
 float edge=min(st.x,1.-st.x);
 float tear=(.018+.15*fallen*(1.2-tint.y))*(.4+1.3*pulse);
 float side=smoothstep(0.,.05+.13*fallen,edge-tear*.55);
 float thick=mix(1.22,.80,smoothstep(0.,.55,fallen))*tint.y;
 float open=mix(.02,.34+.10*layer,smoothstep(.02,.5,fallen));
 float dense=smoothstep(open-.10,open+.42,body*thick+.16*(1.-fallen));
 dense=max(dense,.93*(1.-smoothstep(.4,3.2,drop))*side);
 float px=fwidth(uv.x)*9.;
 dense=mix(dense,.70*tint.y,smoothstep(.6,2.5,px));
 float white=clamp(.10+1.35*body+.16*fallen,0.,1.);
 float glassy=1.-smoothstep(.3,3.4,drop+2.*(strand-.5));
 // 水帘是白到暖灰：背阴处的天光偏蓝，底色往暖里配才不发青。
 vec3 c=mix(vec3(.50,.485,.45),vec3(.985,.965,.925),white);
 c=mix(c,vec3(.43,.43,.35)+.35*strand,.62*glassy);
 c=mix(c,c*mix(vec3(.66,.58,.45),vec3(.84,.78,.66),white),tint.z);
 vec3 lit=illuminate(c,.34+.46*max(0.,dot(normalize(n),sun))+.55*(body-.5),sunshine);
 lit=mix(lit,vec3(luma3(lit))*vec3(1.025,1.,.95),.55);
 return vec4(lit,dense*side*(1.-.35*smoothstep(.86,1.,fallen)));
}
vec3 creekWater(vec3 world,vec3 V,vec2 flow,float depth,float froth,float silt,float sunshine,float dist){
 vec2 q=vec2(world.x,-world.z),run=vec2(dot(local.xz,vec2(-flow.y,flow.x)),dot(local.xz,flow));
 vec2 warp=texture2D(field,run*.021-vec2(0.,seconds*.017)).ra-.5;
 vec2 uv=run*vec2(.12,.055)+warp*.35-vec2(0.,seconds*.105);
 float a=sampleCell(waterAtlas,vec2(1,0),uv).g,b=sampleCell(waterAtlas,vec2(1,0),uv*2.3+vec2(.4,-seconds*.09)).g;
 vec2 r1=texture2D(field,run*vec2(.23,.11)-vec2(0.,seconds*.22)).ra-.5,r2=texture2D(field,run*vec2(.61,.37)+vec2(seconds*.07,-seconds*.31)).ra-.5;
 vec2 tilt=(r1*.34+r2*.20)*(1.-.75*smoothstep(25.,260.,dist));
 vec3 N=normalize(vec3(tilt.x,1.,tilt.y)),R=reflect(-V,N);R.y=abs(R.y);
 // 清浅的溪水先看见河床，只有掠射时才映出天色，倒影的蓝也收一半。
 float fres=.02+.55*pow(1.-clamp(mix(V.y,dot(V,N),.55),0.,1.),4.3);
 vec3 bed=texture(photoGround,vec3(q*.41+tilt*.25*depth,9.)).rgb*vec3(.80,.76,.66);
 vec3 body=illuminate(mix(bed,mix(vec3(.105,.125,.085),vec3(.40,.405,.33),silt),1.-exp(-(1.3+6.*silt)*depth)),.6,sunshine);
 vec3 sky=mix(skyColor(R,sunshine),horizonColor(R),.65);
 vec3 c=mix(body,mix(sky,vec3(luma3(sky))*vec3(.98,1.,.96),.55),fres);
 c+=vec3(.9,.82,.66)*pow(max(0.,dot(R,sun)),190.)*daylight*sunshine*(1.-cloud*.8)*.8;
 float foam=smoothstep(.72-.62*froth,1.02-.42*froth,.62*a+.38*b+.25*froth);
 return mix(c,illuminate(vec3(.91,.895,.85),.62,sunshine),foam*.93);
}
// 冰川河的急流：灰褐浑水打底，顺流拖长的白水在坎下连成片。c.g 是翻白，c.b 是退成缓水（渐隐进下面的河面）。
vec4 rapidsWater(vec2 st,vec3 tint,vec3 N,vec3 view,float sunshine){
 float drop=tint.y,calm=tint.z;
 vec2 q=vec2(local.x,local.z);
 // 两套转过角度、周期不成比例的噪声叠着扭曲，免得白水排成格子。
 vec2 warp=texture2D(field,mat2(.92,.39,-.39,.92)*q*.011-vec2(0.,seconds*.019)).ra-.5;
 vec2 warp2=texture2D(field,q*.047-vec2(0.,seconds*.09)).ar-.5;
 float n1=texture2D(field,vec2(q.x*.033+warp.x*.9+warp2.x*.25,q.y*.0105+warp.y*.4-seconds*.075)).r;
 float n2=texture2D(field,mat2(.98,.2,-.2,.98)*vec2(q.x*.127+warp.y+warp2.y*.6,q.y*.043-seconds*.31)).a;
 float n3=texture2D(field,vec2(q.x*.39+warp2.x*1.4,q.y*.14-seconds*.98)).r;
 // 顺流拉长的浪纹：明暗成对，不靠色块。
 vec2 w=vec2(q.x*.17+warp.x*1.6+warp2.x*.5,q.y*.075-seconds*.38);
 float ripple=texture2D(field,w).r-texture2D(field,w+vec2(0.,.045)).r;
 float lace=.40*n1+.36*n2+.24*n3+.30*drop+.07;
 float foam=smoothstep(.43-.13*drop,.70-.08*drop,lace)*(1.-.9*calm);
 vec3 silt=mix(vec3(.43,.405,.30),vec3(.60,.575,.46),smoothstep(.3,.7,n2))*(1.+.9*ripple);
 float fres=.03+.55*pow(1.-clamp(dot(N,view),0.,1.),4.);
 silt=mix(silt,horizonColor(reflect(-view,N))*.8,fres*.55);
 vec3 white=vec3(.91,.895,.84)*(.78+.34*n3+.7*ripple);
 vec3 seen=illuminate(mix(silt,white,clamp(foam+.3*drop*n2,0.,1.)),.50+.45*max(0.,dot(N,sun)),sunshine);
 float bank=min(st.x,1.-st.x);
 return vec4(seen,smoothstep(0.,.035,bank+.07*(n2-.5))*(1.-smoothstep(.45,1.,calm+.25*(n1-.5))));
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
varying vec3 ray,rayFrom;varying vec4 shape;varying vec3 axisU,axisZ;
void main(){
 shape=plumeShape;axisU=vec3(plumeAxis.x,0.,-plumeAxis.y);axisZ=vec3(plumeAxis.y,0.,plumeAxis.x);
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
varying vec3 ray,rayFrom;varying vec4 shape;varying vec3 axisU,axisZ;
void main(){
 vec3 dir=normalize(ray),safe=mix(dir,vec3(1e-4),vec3(lessThan(abs(dir),vec3(1e-4))));
 float W=shape.x,L=shape.y,H=shape.z;
 vec3 low=vec3(-W*2.2,0.,-H*.7),high=vec3(W*2.2,H*2.4,L*1.5);
 vec3 ta=(low-rayFrom)/safe,tb=(high-rayFrom)/safe,tmin=min(ta,tb),tmax=max(ta,tb);
 float enter=max(max(tmin.x,tmin.y),max(tmin.z,.8)),leave=min(min(tmax.x,tmax.y),tmax.z);
 if(leave<=enter)discard;
 float ds=(leave-enter)/12.;
 float t=enter+ds*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 float total=0.,first=-1.,skew=(.10+.55*wind)*.6,scale=1./max(5.,H*1.7);
 for(int i=0;i<12;i++,t+=ds){
   vec3 q=rayFrom+dir*t;
   float run=clamp(q.z/L,0.,1.5),across=abs(q.x-skew*max(0.,q.z))/(W*(1.+.7*run));
   float top=H*(1.-.62*min(1.,run)),up=max(0.,q.y)/max(.5,top);
   // 紧贴落水处最浓，向下游指数变薄，盒子的边界前就淡到零。
   float d=smoothstep(-H*.65,H*.15,q.z)*exp(-2.1*run)*(1.-smoothstep(1.1,1.5,run))
     *(1.-smoothstep(.45,1.45,across))*exp(-1.7*up*up)*(1.-smoothstep(1.5,2.3,up));
   if(d<.004)continue;
   vec2 flow=vec2(q.x*.75+q.y*.3,q.z*.3-q.y*.55-seconds*(1.1+H*.045))*scale*1.35;
   float n=texture2D(field,flow).r*.62+texture2D(field,vec2(q.x*.9-q.z*.15,q.y*1.5-seconds*2.1)*scale*1.9+.37).a*.38;
   // 噪声从外缘往里啃：浓处连成一片，稀处撕成丝缕。
   d=max(0.,d*(.20+2.2*n*n*1.5)-(1.-n)*.34);
   if(d>0.&&first<0.)first=t;
   total+=d*ds;
 }
 float a=(1.-exp(-total*shape.w*2.1/max(4.,H)))*.82*smoothstep(0.,7.,enter+ds*3.);
 if(a<.006||first<0.)discard;
 vec3 world=cameraPosition+(axisU*dir.x+vec3(0.,dir.y,0.)+axisZ*dir.z)*first;
 vec4 clip=projectionMatrix*viewMatrix*vec4(world,1.);
 gl_FragDepth=clip.z/clip.w*.5+.5;
 vec3 view=normalize(world-cameraPosition);
 // 虹在反日点外 42 度，和观者的位置有关，不贴在水雾上。
 float deg=degrees(acos(clamp(dot(view,-sun),-1.,1.)));
 vec3 band=exp(-(vec3(42.1,41.2,40.2)-deg)*(vec3(42.1,41.2,40.2)-deg)*1.1);
 float bow=.55*(1.-smoothstep(.45,.85,cloud))*daylight;
 vec3 tone=mix(vec3(.935,.925,.905),vec3(1.0,.85,.70),gold)*(.14+.86*daylight)+band*bow*.10;
 gl_FragColor=vec4(emitColor(tone),a);
}`;
