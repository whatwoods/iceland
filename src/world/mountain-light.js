import { heightScale, heightBias } from './grid.js';

// 坡面图是七格灰度（tools/tex/hillside.py），拼成两张 RGBA：横坡度、顺坡度、岩石、凹处明暗。
// 凹处明暗放在 alpha 的上半段，免得画布的预乘把颜色压丢。
export function hillsideSwatch(image) {
  const n = image.width, canvas = document.createElement('canvas');
  canvas.width = n;
  canvas.height = n * 7;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const planes = ctx.getImageData(0, 0, n, n * 7).data;
  return [[0, 1, 2, 3], [4, 5, -1, 6]].map((cells) => {
    const face = document.createElement('canvas');
    face.width = face.height = n;
    const out = face.getContext('2d'), pixels = out.createImageData(n, n);
    cells.forEach((cell, k) => {
      if (cell < 0) return;
      for (let i = 0; i < n * n; i++) {
        const value = planes[(cell * n * n + i) * 4];
        pixels.data[i * 4 + k] = k < 3 ? value : 128 + (value >> 1);
      }
    });
    out.putImageData(pixels, 0, 0);
    return face;
  });
}

export const mountainLightGLSL = `
float mountainSample(ivec2 cell,int source){
 if(source==1)return deltaAt(cell);
 if(source==3)return fineAt(cell);
 if(source==2)return texelFetch(reliefMap,clamp(cell,ivec2(0),textureSize(reliefMap,0)-1),0).r;
 return float(texelFetch(baseMap,clamp(cell,ivec2(0),textureSize(baseMap,0)-1),0).r)/${heightScale}.0-${heightBias}.0;
}
// 在测量格点上求坡向和凹凸，再在格点间插值。采样位置取决于地形坐标，和相机、三角形无关。
vec4 mountainFrame(vec2 grid,float spacing,int source){
 ivec2 p=ivec2(floor(grid));vec2 f=fract(grid);
 float a=mountainSample(p,source), b=mountainSample(p+ivec2(1,0),source);
 float c=mountainSample(p+ivec2(0,1),source), d=mountainSample(p+1,source);
 vec2 west=vec2(mountainSample(p+ivec2(-1,0),source),mountainSample(p+ivec2(-1,1),source));
 vec2 east=vec2(mountainSample(p+ivec2(2,0),source),mountainSample(p+ivec2(2,1),source));
 vec2 south=vec2(mountainSample(p+ivec2(0,-1),source),mountainSample(p+ivec2(1,-1),source));
 vec2 north=vec2(mountainSample(p+ivec2(0,2),source),mountainSample(p+ivec2(1,2),source));
 vec2 h=mix(vec2(a,c),vec2(b,d),f.x);
 float center=mix(h.x,h.y,f.y);
 vec2 left=mix(west,vec2(a,c),f.x),right=mix(vec2(b,d),east,f.x);
 vec2 down=mix(south,vec2(a,b),f.y),up=mix(vec2(c,d),north,f.y);
 float l=mix(left.x,left.y,f.y),r=mix(right.x,right.y,f.y);
 float s=mix(down.x,down.y,f.x),n=mix(up.x,up.y,f.x);
 return vec4(vec3(r-l,n-s,4.*center-l-r-s-n)*(.5/spacing),center);
}
vec2 mountainSurface(inout vec3 normal,float dist){
 float blend=smoothstep(140.,600.,dist)*max(smoothstep(.003,.028,1.-normal.y),smoothstep(45.,180.,altitude));
#if LOW_TERRAIN == 1
 // 近程道路残差与地标 DEM 已体现在顶点法线中，低档保留这部分坡形。
 blend*=mix(.38,1.,smoothstep(1800.,4000.,dist));
#endif
 vec2 frame=vec2(terrainBend,altitude);
 if(blend<.002)return frame;
 vec4 coarse;
#if LOW_TERRAIN == 1
 coarse=mountainFrame((xy-gridOrigin)/200.,200.,0);
#else
 vec2 region=(xy-reliefRegion.xy)/reliefRegion.w;
 float patchEdge=min(min(region.x,region.y),reliefRegion.z-1.-max(region.x,region.y));
 float patchWeight=smoothstep(.5,6.,patchEdge);
 if(patchWeight>=.999){
   coarse=mountainFrame(region,reliefRegion.w,2);
 }else{
   coarse=mountainFrame((xy-gridOrigin)/200.,200.,0);
   float residual=detailWeight(xy);
   if(residual>.001)coarse+=mountainFrame(xy/30.,30.,1)*residual;
   float far=fineWeight(xy);
   if(far>.001)coarse+=mountainFrame(xy/30.,30.,3)*far*(1.-slopeOverlap(xy,coarse.w)*residual);
   if(patchWeight>.001)coarse=mix(coarse,mountainFrame(region,reliefRegion.w,2),patchWeight);
 }
#endif
 vec3 measured=normalize(vec3(-coarse.x,1.,coarse.y));
 normal=normalize(mix(normal,measured,blend));
 return mix(frame,coarse.zw,blend);
}
// 高程格 30 至 200 米，格子里的冲沟、岩阶和坡积从坡面图取。横坐标沿等高线，纵坐标是海拔，
// 所以岩阶保持水平，冲沟顺坡向下。坡向分八个方位，只在相邻方位的过渡带里取两次。
struct Hillside{vec2 slope;float rock,hollow,amount,layered;vec4 debris;};
vec2 volcanicProvinces(vec2 point);
// 不是层状玄武岩的名山：西角山和东角山是辉长岩、花岗斑岩侵入体，赫克拉是新熔岩和火山灰。
float intrusive(vec2 p){
  return 1.-smoothstep(2900.,4600.,min(length(p-vec2(696100.,425900.)),length(p-vec2(714700.,441900.))));
}
float freshAsh(vec2 p){return 1.-smoothstep(5500.,9500.,length((p-vec2(467400.,387800.))*mat2(.8,.6,-.6,.8)*vec2(.62,1.)));}
float layerHash(float n){return fract(sin(n*91.345)*4758.5453);}
// 一层层熔岩流：上缘是直立的黑崖，下面是碎石和草的阶面。返回 x 崖面占比、y 崖顶下的阴影、z 本层的随机数。
// run 是沿等高线走的噪声：同一层忽厚忽薄、时断时续，不成等高线。
vec3 lavaBeds(float bedded,float period,float aa,vec4 run){
  float k=bedded/period+1.7*texture(field,vec2(bedded/(period*61.),.213)).a+.22*(run.r-.5);
  float cell=floor(k),f=fract(k),r=layerHash(cell+period);
  float w=clamp(.14+.50*layerHash(cell*1.7+period)+.75*(fract(run.a+r*3.1)-.5),0.,.82);
  float e=clamp(aa,.01,1.);
  float face=smoothstep(1.-w-e,1.-w+e,f)*(1.-smoothstep(1.-e,1.,f)*.5);
  float shade=smoothstep(1.-w-.22-e,1.-w-.04,f)*(1.-smoothstep(1.-w-e,1.-w+e,f));
  float blur=smoothstep(.28,.75,aa);
  return vec3(mix(face,w,blur),mix(shade,.13,blur),mix(r,.5,blur));
}
// 第三纪玄武岩区（东部、西峡湾、北部、西部）岩阶分明；裂谷带的凝灰岩山多冲沟，少岩阶。
float layeredBasalt(vec2 p){
 vec2 q=p-vec2(500000.,400000.);
 float rift=mix(-20000.+.10*q.y,88000.+.12*q.y,smoothstep(-20000.,40000.,q.y));
 float east=smoothstep(35000.,75000.,q.x-max(rift,60000.+.10*q.y));
 float northwest=smoothstep(-5000.,30000.,q.y-20000.+.55*(q.x+130000.))
   *(1.-smoothstep(0.,40000.,q.x-mix(-30000.,45000.,smoothstep(90000.,140000.,q.y))))
   *smoothstep(22000.,45000.,length(q-vec2(-45000.,60000.)));
 northwest=max(northwest,smoothstep(8000.,20000.,q.y)*(1.-smoothstep(-122000.,-112000.,q.x)));
 float south=smoothstep(-20000.,30000.,q.x+80000.)*(1.-smoothstep(-32000.,-18000.,q.y));
 return max(max(east,northwest),.80*south);
}
vec4 hillLayer(vec2 uv,vec2 dx,vec2 dy,float layered){
 vec4 a=layered>.02?textureGrad(photoResponse,vec3(uv,11.),dx,dy):vec4(.5,.5,0.,.81);
 if(layered<.98)a=mix(textureGrad(photoResponse,vec3(uv*.78+.37,12.),dx*.78,dy*.78),a,layered);
 return a;
}
vec3 hillAt(vec2 p,vec2 px,vec2 py,float h,vec2 hd,vec2 up,int side,vec2 warp,float scale,float layered,out vec2 slope){
 float a=float(side)*.785398163;
 vec2 along=vec2(-sin(a),cos(a));
 vec2 unit=vec2(1./610.,1./640.)*scale;
 vec2 uv=vec2(dot(p,along),h)*unit+warp+vec2(float(side)*.377,float(side)*.0);
 vec4 s=hillLayer(uv,vec2(dot(px,along),hd.x)*unit,vec2(dot(py,along),hd.y)*unit,layered);
 slope=along*(s.r-.502)*2.9+up*(s.g-.502)*2.7;
 return vec3(s.b,s.a*2.-1.,0.);
}
// 冰舌坡度小，放大后借冲沟坡那张图画出顺流的冰脊和中碛。
Hillside hillside(vec2 point,float height,vec3 normal,float dist,float ice){
 Hillside hill=Hillside(vec2(0.),0.,.62,0.,0.,vec4(.5));
 vec2 grade=vec2(-normal.x,normal.z)/max(.2,normal.y);
 // 200 米格把陡崖摊成了缓坡，远处按原来的陡度补回
 float steep=length(grade);
 float boost=dist>3200.?.7*smoothstep(3200.,8000.,dist)*(1.-fineWeight(point)):0.;
 grade*=1.+boost;steep*=(1.+boost)*(1.+2.5*ice);
 vec2 meters=vec2(local.x,-local.z);
 vec2 px=dFdx(meters),py=dFdy(meters),hd=vec2(dFdx(height),dFdy(height));
 hill.amount=smoothstep(.10,.42,steep)*smoothstep(12.,40.,dist)*smoothstep(4.,16.,height);
 // 流纹岩的冲沟另按坡向画。
 vec2 province=volcanicProvinces(point);
 hill.amount*=1.-.9*province.x;
 if(hill.amount<.004)return hill;
 // 近乎贴着坡面看时，一个像素在坡上的投影被拉长。用投影长宽比让细沟退场，
 // 正对山体、山脊远景和冰舌仍保留地层走向。
 vec3 axisX=vec3(px,hd.x),axisY=vec3(py,hd.y),area=cross(axisX,axisY);
 float trace=dot(axisX,axisX)+dot(axisY,axisY);
 float edge=(1.-smoothstep(.022,.158,dot(area,area)/max(1.e-9,trace*trace)))
           *smoothstep(18.,65.,dist)*(1.-smoothstep(1950.,4350.,dist))*(1.-.7*ice);
 vec2 up=grade/max(.001,steep),p=point-vec2(500000.,400000.);
 float sector=atan(up.y,up.x)*1.27323954;
 float base=floor(sector),turn=smoothstep(.36,.64,sector-base);
 int side=int(base)&7;
 // 熔岩层整体微倾；再用公里级的噪声错开，避免每 640 米重复。
 vec4 broad=textureLod(field,p*.00009,3.);
 float layered=clamp(layeredBasalt(point)+.45*(broad.a-.5),0.,1.)*(1.-step(.02,ice));
 float igneous=intrusive(point);
 // 纳马山的热液蚀变使岩脊变软，细土和雪会填浅顺坡的长沟。
 float altered=.72*province.y;
 layered*=(1.-igneous)*(1.-freshAsh(point))*(1.-province.x)*(1.-.88*altered);
 float bedded=height+dot(p,vec2(-.021,.013));
 vec2 warp=(broad.ra-.5)*vec2(.95,.10);
 // 东南海岬的侵入体沿断口崩落为碎石扇。山脊保留深沟，坡下沉积层使坡度转缓，冲沟分叉、变浅。
 float cone=max(igneous,altered)*(1.-smoothstep(.68,1.23,steep))*(1.-ice);
 float filled=0.;
 // 200 米格无法给出每条支沟的走向。在倾斜切面取同一份裂隙场，让径流分叉、错位，
 // 减弱相邻八向投影的平行明暗线。冰舌按下方自己的权重抑制法线。
 float sculpt=max(smoothstep(210.,1170.,dist),.92*province.y*smoothstep(155.,520.,dist));
 vec4 seam=vec4(0.);
 if(sculpt>.001){
   mat2 fold=mat2(.895,.446,-.446,.895);
   vec2 st=fold*p+height*vec2(-.38,.49);
   seam=textureGrad(field,st*.00061,(fold*px+hd.x*vec2(-.38,.49))*.00061,(fold*py+hd.y*vec2(-.38,.49))*.00061)-.5;
   hill.debris=seam+.5;
   warp+=vec2(.213*seam.r+.041*seam.a+.017*seam.g,.115*seam.r+.071*seam.g)*sculpt;
   // 赫尔聚布雷兹桌山上部的熔岩盖，下部仍是松散的玻屑凝灰岩。
   float crown=1.-smoothstep(1750.,3300.,length(point-vec2(624329.,522109.)));
   float rim=smoothstep(1000.,1260.,height+104.*seam.r)*(1.-ice);
   layered=max(layered,.92*crown*rim*sculpt);
 }
 if(cone>.004){
   mat2 fold=mat2(.792,.610,-.610,.792);
   vec2 rise=vec2(.41,-.67);
   vec2 st=fold*p+height*rise;
   vec2 branch=textureGrad(field,st*.00138,(fold*px+hd.x*rise)*.00138,(fold*py+hd.y*rise)*.00138).ra-.5;
   warp+=vec2(.097,.067)*branch*cone;
   warp+=vec2(.088,.033)*branch.yx*altered;
   filled=cone*(.28+.56*smoothstep(-.19,.25,branch.x+.38*branch.y));
   filled+=altered*.56*(1.-filled);
 }
 vec2 slope,other;
 vec3 m=hillAt(p,px,py,bedded,hd,up,turn>.5?side+1&7:side,warp,1.,layered,slope);
 if(turn>.001&&turn<.999){
   vec3 b=hillAt(p,px,py,bedded,hd,up,turn>.5?side:side+1&7,warp,1.,layered,other);
   float w=turn>.5?1.-turn:turn;
   m=mix(m,b,w);slope=mix(slope,other,w);
 }
#if LOW_TERRAIN != 1
 // 细冲沟只采一次。靠近八方位投影的分界时把细节交还给已经混合好的大冲沟，
 // 否则坡向只差十分之一度，细节法线也会瞬间旋转四十五度。
 // 长焦依旧能分辨数公里外的细沟。按单像素占地退场，不随相机距离硬切。
 float footprint=min(length(px),length(py));
 float near=smoothstep(.0,.29,abs(turn-.5))*(1.-smoothstep(3.,7.,footprint))*(1.-smoothstep(.43,.92,edge));
 if(near>.01){
   vec2 fine;
   vec3 f=hillAt(p,px,py,bedded,hd,up,turn>.5?side+1&7:side,warp.yx+vec2(seam.a*.063,seam.r*.18)*sculpt,4.7,max(layered*.6,sculpt),fine);
   slope+=fine*(.55+.43*sculpt)*near;
   m.x=clamp(m.x+f.x*.45*near*(.35+m.x),0.,1.);
   m.y+=(f.y-.62)*.6*near;
 }
#endif
 float rough=sculpt*smoothstep(-.21,.19,seam.x+seam.w*.33);
 slope*=1.-.58*sculpt-.28*rough;
 slope+=(vec2(seam.r,seam.a)*.56+vec2(seam.g,seam.b)*.37)*sculpt;
 m.y=mix(m.y,.62+seam.a*.12+seam.r*.25+seam.g*.24,.49*sculpt+.32*rough);
#if LOW_TERRAIN == 1
 // 低档复用已经读过的剖面，保持采样数。
 slope=mix(slope,seam.ga*.52,edge*.59);
 m.y=mix(m.y,.62+.25*seam.r,edge*.46);
#else
 // 辉长岩的碎石扇在正视时也保留横向裂面，避免底色只剩沿沟的宽条带。
 float fracture=max(edge,.88*igneous*cone*sculpt*(1.-smoothstep(3200.,5600.,dist)));
 if(fracture>.008){
   // 用独立倾角的碎屑接替细沟。在同一斜面上算纹理坐标和梯度，避免连续多排深槽。
   mat2 axes=mat2(.59,.807,-.807,.59);
   vec2 rise=vec2(-.32,.46);
   vec2 sx=(axes*px+rise*hd.x)*.0043,sy=(axes*py+rise*hd.y)*.0043;
   vec4 rock=textureGrad(field,(axes*p+rise*height)*.0043+.09*seam.ar*sculpt,sx,sy)-.5;
   vec2 chips=vec2(.55*rock.g+.39*rock.b+.12*rock.r,.52*rock.a-.26*rock.g+.44*rock.b);
   slope=slope*(1.-(.75+.10*province.x)*edge)+chips*1.17*fracture;
   m.y=mix(m.y,.62+.35*rock.a+.18*rock.g+.12*rock.b,fracture*.64);
   hill.debris=mix(hill.debris,rock+.5,fracture*.72);
 }
#endif
 // 冰脊只借用冲沟的走向。把岩坡整幅度的凹凸压在冰面上，会在顺流方向出现长黑条。
 hill.slope=slope*hill.amount*(1.-.26*altered)*min(1.,.25+steep)*(1.-.60*ice)*(1.-.56*filled);
 // 缓坡上不成崖，岩阶只是草里的一道坎
 hill.rock=m.x*(1.-.40*altered)*smoothstep(.24,.62,steep)*smoothstep(12.,40.,dist);
 hill.hollow=mix(.62,clamp(m.y,0.,1.),hill.amount*(1.-.52*ice)*(1.-.48*filled));
 hill.layered=layered;
 return hill;
}
vec3 hillNormal(vec3 n,Hillside hill){
 vec2 g=vec2(-n.x,n.z)/max(.2,n.y)+hill.slope;
 return normalize(vec3(-g.x,1.,g.y));
}
// 岩阶露黑岩，崖脚是灰褐碎石，低处的坡积和阶面长草。
// 整座山体的底色按实拍校亮：原先受光面只有照片的六七成，再叠上蓝色的大气就成了深蓝剪影。
vec3 massifTone(float height,float steep,float dist){
 float far=max(smoothstep(.08,.30,steep),smoothstep(70.,240.,height))*smoothstep(120.,900.,dist);
 // 流纹岩本来就亮，埃亚菲亚德拉南坡实拍偏深。
 // 斯奈山半岛的苔绿再亮些，东部原有的底色已经够。辉长岩是冷灰的。
 vec3 gain=vec3(1.57,1.52,1.42)*(1.-.17*smoothstep(600000.,660000.,xy.x));
 gain*=mix(vec3(1.),vec3(1.14,1.18,1.52),1.-smoothstep(9000.,16000.,length(xy-vec2(297000.,500000.))));
 gain=mix(gain,vec3(1.28,1.29,1.30),intrusive(xy));
 gain=mix(gain,vec3(1.04,1.04,1.02),volcanicProvinces(xy).x);
 gain=mix(gain,vec3(1.22,1.20,1.12),1.-smoothstep(12000.,18000.,length(xy-vec2(469000.,343500.))));
 return mix(vec3(1.),gain,far);
}
float layeredNoise(vec2 q){return .62*texture(field,q).r+.38*texture(field,q*2.7+.41).a;}
// 冲沟顺坡向往下切：按坡向分八个扇区取条纹，相邻两区过渡。
float aspectGully(vec2 p,vec2 grade,float height){
 float s=atan(grade.y,grade.x)*1.27323954,k=floor(s),t=smoothstep(.3,.7,s-k),sum=0.;
 for(int i=0;i<2;i++){
   float a=(k+float(i))*.785398163;
   vec2 q=vec2(dot(p,vec2(-sin(a),cos(a)))*.0041,height*.0011+dot(p,vec2(cos(a),sin(a)))*.00125)+(k+float(i))*.137;
   float n=texture(field,q).r+.45*(texture(field,q*2.3).a-.5);
   sum+=(1.-smoothstep(.0,.11,abs(n-.5)))*(i==0?1.-t:t);
 }
 return sum;
}
void rhyolite(inout vec3 color,inout vec3 normal,Hillside hill,float height,float steep,float rhy,vec4 broad,vec4 grain){
 // 流纹岩山是大块的赭黄、粉红、青灰分区，山脊到沟底换色。
 vec2 p=(origin-vec2(497000.,387500.))+vec2(local.x,-local.z);
 // 以谷底海拔为相位基准。坡降抵消平面纹理时，过大的海拔偏移会把整条山脊拉成平行线。
 float rise=height-600.;
 // 河谷两侧的风化面沿斜交裂隙崩落，截断平行于河道的长色带。
 // 纵剖面随坡高变化，横剖面与行车方向无关。用这次采样代替第二套细沟。
 vec2 zone=mat2(.865,.501,-.501,.865)*p;
 vec4 joint=texture(field,zone*vec2(.0031,.0014)+vec2(-.0022,.0016)*rise);
 vec4 a=texture(field,p*.00037+vec2(.58,-.11)+vec2(.000093,-.000067)*rise+.041*(joint.ra-.5));
 vec4 b=texture(field,p.yx*.00085+(a.ra-.5)*.14+vec2(-.54,.84)+vec2(-.00018,.00022)*rise+.076*(joint.ar-.5));
 vec3 tint=mix(vec3(.560,.420,.215),vec3(.700,.590,.390),smoothstep(.40,.60,a.r+.3*(b.a-.5)));
 tint=mix(tint,vec3(.610,.390,.300),smoothstep(.49,.65,b.r+.25*(a.a-.5)+.06*(grain.a-.5)));
 tint=mix(tint,vec3(.520,.270,.150),smoothstep(.57,.72,a.a+.3*(b.r-.5)+.07*(grain.r-.5)));
 tint=mix(tint,vec3(.385,.400,.370),smoothstep(.50,.66,b.a+.25*(a.r-.5)+.06*(grain.r-.5)));
 tint*=vec3(1.14,1.12,1.06)+.30*(grain.r-.5)+.20*(broad.a-.5);
 vec2 grade=vec2(-normal.x,normal.z)/max(.25,normal.y);
 float slope=smoothstep(.10,.32,steep);
 // 大沟随岩性偏折，坡脚浅沟的支流分向两侧。
 vec2 drain=p+vec2(17.,13.)*(b.ar-.5)+vec2(7.,-6.)*(a.ra-.5)+vec2(8.,-7.)*(joint.ar-.5);
 float gully=aspectGully(drain,grade,height)*slope;
 float texel=fwidth(p.x)+fwidth(p.y),close=(1.-smoothstep(.6,3.5,texel))*slope;
 vec4 chips=hill.debris-.5;
 float broken=smoothstep(.29,.72,.49*joint.a+.51*joint.r+.26*chips.g);
 gully*=1.-.68*broken;
 float rill=1.-smoothstep(.02,.17,abs(.62*joint.r+.38*joint.a+.25*chips.r-.5));
 tint*=1.-.31*gully-.105*rill*close+.042*slope+.55*chips.a*close;
 normal=normalize(normal+vec3(chips.r+.37*(joint.r-.5),0.,chips.g-.48*(joint.a-.5))*(.54*rhy*close));
 tint=mix(tint,vec3(.700,.640,.500),smoothstep(.45,.9,gully)*smoothstep(.55,.66,b.g)*.45);
 float winterless=1.-winter;
 float moss=smoothstep(.54,.68,.5*b.r+.5*a.a+.30*(1.-hill.hollow-.45))*(1.-smoothstep(.35,.75,steep))*(1.-smoothstep(700.,900.,height))*winterless;
 tint=mix(tint,mix(vec3(.170,.225,.060),vec3(.340,.380,.090),grain.r),moss*.8);
 color=mix(color,tint,rhy*slope);
 // 谷底是灰色的碎石滩，几股浅水在上面分汊。
 float flats=(1.-smoothstep(.04,.11,steep))*(1.-smoothstep(640.,700.,height))*(1.-smoothstep(1700.,2600.,length(p)));
 if(flats>.01){
   vec3 gravel=mix(vec3(.420,.405,.370),vec3(.600,.565,.490),smoothstep(.35,.66,b.r+.5*(grain.a-.5)))*(.85+.6*(grain.r-.5)+.3*grain.a);
   gravel=mix(gravel,vec3(.250,.330,.085),smoothstep(.56,.64,a.a+.5*(b.g-.5)+.2*(grain.r-.5)+.45*(texture(field,p*.011).r-.5))*.9*winterless);
   vec2 q=vec2(dot(p,vec2(.8,.6)),dot(p,vec2(-.6,.8)));
   float bed=1.-smoothstep(120.,380.,abs(q.y+130.+90.*sin(q.x*.0031)+40.*sin(q.x*.0097)));
   float n=layeredNoise(vec2(q.x*.0016,q.y*.0075)+(a.ra-.5)*.12);
   float line=abs(n-.5),edge=max(.012,fwidth(n));
   float water=(1.-smoothstep(.018,.018+edge,line))*bed*winterless;
   gravel=mix(gravel,gravel*.55,(1.-smoothstep(.03,.06,line))*bed);
   gravel=mix(gravel,vec3(.420,.540,.620),water);
   color=mix(color,gravel,flats*rhy);
 }
 // 夏天沟里还挂着残雪。
 float snowPatch=smoothstep(.71,.75,.55*layeredNoise(p*.0031+.7)+.25*a.r+.45*gully+.2*smoothstep(700.,950.,height))*smoothstep(700.,780.,height)*(1.-smoothstep(.7,1.,steep))*winterless;
 color=mix(color,vec3(.80,.83,.87),snowPatch*rhy);
 // Laugahraun 黑曜岩熔岩舌：从西南的火山口流到营地边上，边缘成舌状，表面是棱角分明的黑色乱块。
 // 边界的起伏和 lava.js 摆熔岩块用同一个式子。
 vec2 w=p+vec2(90.*sin(p.y*.0093)+55.*sin(p.y*.031+p.x*.013),90.*sin(p.x*.0081+1.7)+55.*sin(p.x*.027-p.y*.017));
 float d=min(length((w-vec2(-1100.,-900.))/vec2(760.,520.)),min(length((w-vec2(-560.,-520.))/vec2(560.,260.)),length((w-vec2(-190.,-270.))/vec2(300.,150.))));
 float lava=(1.-smoothstep(.90,1.08,d+.10*(grain.a-.5)))*(1.-smoothstep(.22,.42,steep));
 if(lava>.01){
   vec4 rubble=texture(field,p*.012),lump=texture(field,p.yx*.0036+.19),block=texture(field,p*.047+.6);
   // 熔岩流的弧形压力脊：灰黑乱石里夹着灰白苔。
   float ridge=abs(fract(d*7.5+(lump.g-.5)*1.3)-.5)*2.;
   vec3 rock=mix(vec3(.098,.092,.088),vec3(.270,.245,.215),smoothstep(.30,.74,rubble.r+.5*(lump.a-.5)+.5*(block.g-.5)));
   rock*=.72+.56*smoothstep(.15,.85,ridge);
   rock=mix(rock,vec3(.300,.305,.205),smoothstep(.58,.72,lump.r+.4*(rubble.a-.5)+.2*ridge)*.75*winterless);
   color=mix(color,rock,lava);
   float rough=1.-smoothstep(6.,30.,texel);
   normal=normalize(normal+(vec3(rubble.g-.5,0.,rubble.a-.5)*1.1+vec3(block.a-.5,0.,block.g-.5)*2.2*rough)*lava);
 }
}
// 冬天和深秋的玄武岩山：雪只留得住岩阶平台，陡坎露出黑岩，远看一道道水平条纹。
void snowLedges(inout vec3 color,Hillside hill,float height,float steep,float cover,float dist,vec4 broad,vec4 grain){
 float k=hill.layered*smoothstep(.20,.46,steep)*smoothstep(.08,.40,cover)*smoothstep(80.,300.,dist);
 if(k<.01)return;
 vec2 p=xy-vec2(500000.,400000.);
 float bedded=height+dot(p,vec2(-.021,.013))+4.*(broad.r-.5)+1.5*(grain.r-.5),px=fwidth(height)+.02*fwidth(xy.x);
 vec4 run=texture(field,vec2(p.x+p.y*.6,p.y-p.x*.6)*.0021+vec2(bedded*.0011,0.));
 vec3 thin=lavaBeds(bedded,31.,px/31.*.65,run),thick=lavaBeds(bedded+37.,88.,px/88.*.8,run.gbar);
 float broken=smoothstep(.52,.74,texture(field,p*.0047+vec2(bedded*.0019,.31)).r+.3*(1.-hill.hollow-.5));
 // 薄层会被风积雪截断。以沟谷、裂面和岩石本色调节明暗，避免硬切成整条黑白带。
 float face=max(thin.x,thick.x)*(1.-.7*broken)+.23*(grain.a-.5)+.31*(hill.rock-.35);
 vec3 white=vec3(.74,.795,.84)*(.86+.16*grain.a+.16*(hill.hollow-.45));
 vec3 exposed=mix(vec3(.115,.113,.11),vec3(.235,.222,.20),.62*grain.r+.38*broad.a);
 color=mix(color,mix(white,exposed,smoothstep(.13,.9,face)),k*(.51+.16*cover));
}
void hillsideCover(inout vec3 color,Hillside hill,inout vec3 normal,float height,float steep,float bare,float dist,vec4 broad,vec4 grain){
 float amount=hill.amount*bare;
 if(amount<.004&&intrusive(xy)+freshAsh(xy)+volcanicProvinces(xy).x<=0.&&length(xy-vec2(469000.,343500.))>20000.)return;
 // 近处小砾石的纹理每 32 米就重复一次，铺到数公里高山上会变成规则斑阵。
 // 远景改用切过山体的裂隙与沉积区。沿用生成支沟时的样本，保留局部碎石。
 vec4 chip=hill.debris;
 vec4 strata=mix(chip.argb,chip.rgba,.51);
 grain=mix(grain,strata,.93*smoothstep(310.,1420.,dist)*smoothstep(.002,.18,hill.amount));
 float value=dot(color,vec3(.25,.61,.14));
 float tone=.80+.42*(grain.r-.5)+.30*(grain.a-.5);
 vec3 basalt=mix(vec3(.168,.160,.152),vec3(.262,.240,.212),smoothstep(.3,.75,broad.r+.3*(grain.r-.5)))*tone*1.12;
 vec3 scree=mix(vec3(.300,.280,.250),vec3(.392,.372,.335),grain.r)*tone*1.1;
 // 沟床和高处留不住土。
 float barren=smoothstep(330.,760.,height+260.*(broad.r-.5));
 float gully=1.-smoothstep(.30,.60,hill.hollow);
 float loose=smoothstep(.46,.72,.42*gully+.30*smoothstep(.45,.85,steep)+.52*barren+.35*(grain.a-.5)+.20*(broad.a-.5));
 color=mix(color,scree*mix(1.,.62+1.05*value,.6),amount*loose*(.50+.35*barren));
 float bedding=hill.layered*smoothstep(.34,.72,steep)*smoothstep(12.,40.,dist)*bare;
 float wall=smoothstep(.10,.55,hill.rock+.34*(grain.r-.5)*step(.02,hill.rock))*bare*(1.-.85*bedding);
#if LOW_TERRAIN != 1
 // 走近了要看得出节理和裂面，远处一两个像素用平均色就够
 if(wall>.02&&dist<900.){
   vec3 face=basaltFace(local,normalize(normal*vec3(1.,.35,1.)),origin);
   basalt=mix(face*vec3(.86,.83,.80),basalt,smoothstep(350.,900.,dist)*.8);
 }
#endif
 color=mix(color,basalt,wall*.92);
 // 岩阶之间的草坡比平地更绿
 float ledge=(1.-loose)*(1.-barren)*smoothstep(.15,.5,steep)*(1.-hill.rock);
 color=mix(color,color*vec3(.95,1.02,.86),ledge*amount*.5*(1.-autumn*.7));
 if(bedding>.01){
   vec2 p=xy-vec2(500000.,400000.);
   // 层面微倾，沿走向再起伏几米；崖线被冲沟切断。
   vec4 sag=texture(field,vec2(p.x+p.y*.3,p.y-p.x*.3)*.0016+.53);
   float bedded=height+dot(p,vec2(-.021,.013))+4.*(broad.r-.5)+1.5*(grain.r-.5)+26.*(sag.r-.5)+12.*(sag.a-.5);
   float px=fwidth(height)+.02*fwidth(xy.x);
   vec4 run=texture(field,vec2(p.x+p.y*.6,p.y-p.x*.6)*.0021+vec2(bedded*.0011,0.));
   // 一道崖走一两百米就尖灭，隔一段在别的高度接上。
   float reach=smoothstep(.36,.60,texture(field,vec2(p.x+p.y*.7,p.y-p.x*.4)*.0047+vec2(floor(bedded/53.)*.371,bedded*.0006)).a);
   // 东部峡湾和教会山的熔岩台阶本来就连贯。
   reach=mix(reach,1.,max(.7*smoothstep(600000.,660000.,xy.x),.8*(1.-smoothstep(1500.,3500.,length(xy-vec2(296520.,500170.))))));
   vec3 thin=lavaBeds(bedded,31.,px/31.*.65,run),thick=lavaBeds(bedded+37.,88.,px/88.*.8,run.gbar);
   float gully=1.-smoothstep(.28,.62,hill.hollow);
   float broken=smoothstep(.50,.72,texture(field,p*.0047+vec2(bedded*.0019,.31)).r+.25*gully);
   float face=mix(thin.x*reach,max(thin.x*reach,thick.x*(.35+.65*reach)),.45)*(1.-.75*broken);
   vec3 rockTone=mix(vec3(.142,.126,.112),vec3(.290,.240,.194),mix(thin.z,thick.z,.5))*(.90+.5*(grain.a-.5)+.3*(grain.r-.5));
   float damp=(1.-smoothstep(220.,720.,height+240.*(broad.a-.5)))*(1.-.75*autumn);
   vec3 moss=mix(vec3(.245,.262,.128),vec3(.390,.392,.215),grain.r);
   vec3 rubble=mix(vec3(.270,.245,.212),vec3(.400,.362,.305),grain.a)*(.9+.3*(broad.r-.5));
   vec3 ledgeTone=mix(rubble,moss,damp*smoothstep(.18,.56,broad.r+.45*(grain.r-.5)-.20*gully+.28*(1.-smoothstep(.4,.95,steep))));
   vec3 beds=mix(ledgeTone,rockTone,face);
   beds*=1.-.26*thin.y*reach-.20*thick.y*(.35+.65*reach);
   // 坡积锥盖住下部崖线。
   float talus=smoothstep(.56,.74,.5*gully+.5*broad.a+.25*(1.-smoothstep(.5,.8,steep)))*(1.-smoothstep(.75,1.05,steep));
   beds=mix(beds,rubble*(.95+.5*(grain.r-.5)),talus*.7);
   color=mix(color,beds,bedding*.86);
   vec2 out2=normal.xz/max(.05,length(normal.xz));
   normal=normalize(normal+vec3(out2.x,0.,out2.y)*(face-.4)*.30*bedding*(1.-talus)*(1.-smoothstep(.3,.8,px/31.)));
 }
 float dull=smoothstep(.10,.40,steep)*smoothstep(30.,200.,dist)*bare*(1.-winter)*(1.-intrusive(xy));
 float tuff=(1.-smoothstep(9000.,14000.,length((xy-vec2(469000.,343500.))*vec2(.72,1.))))*bare;
 vec4 fissure=texture(field,xy*.0017+vec2(height*.0021,.6)+tuff*(vec2(-.0014,.00034)*(height-165.)+.042*(broad.ra-.5)));
 float grey=dot(color,vec3(.30,.60,.10)),patch_=fissure.r;
 color=mix(color,grey*mix(vec3(1.04,1.0,.90),vec3(1.12,.99,.80),smoothstep(.42,.62,patch_)),dull*(.22+.30*smoothstep(.35,.68,patch_+.3*(broad.a-.5))));
#if LOW_TERRAIN != 1
 // 沿倾斜地层的裂隙露黑岩，较低的阶面长苔。复用上面的湿度和裂缝距离，不再采一层坡面图。
 float cap=dull*hill.amount*(1.-barren)*smoothstep(80.,360.,dist)*(1.-smoothstep(2300.,4800.,dist));
 if(cap>.003){
  float seam=.61*fissure.a+.39*fissure.g+.21*(hill.hollow-.58);
  float stone=(1.-smoothstep(.22,.44,seam-.14*hill.rock))*smoothstep(.28,.57,steep);
  float turf=smoothstep(.48,.74,seam+.14*broad.r-.12*hill.rock)*(1.-loose);
  vec3 mossy=color*mix(vec3(1.),vec3(1.18,1.24,1.07),turf*(1.-.75*autumn));
  color=mix(color,mix(mossy,mix(mossy*.54,basalt,.24),stone),cap);
 }
#endif
 // 西峡湾：平顶玄武岩山偏紫褐，草少；夏天高处的沟里还挂着细雪条。
 float west=smoothstep(560000.,590000.,xy.y)*(1.-smoothstep(370000.,400000.,xy.x))*bare*(1.-winter);
 if(west>.01){
   float stone=dot(color,vec3(.30,.60,.10));
   color=mix(color,stone*vec3(1.09,.99,.95),west*smoothstep(.18,.55,steep)*(.45+.25*smoothstep(150.,500.,height)));
   vec2 grade=vec2(-normal.x,normal.z)/max(.25,normal.y);
   float line=aspectGully(xy*.8+31.,grade,height*.8)*smoothstep(380.,620.,height+150.*(broad.a-.5))*smoothstep(.25,.5,steep)*(1.-smoothstep(1.1,1.5,steep));
   color=mix(color,vec3(.72,.76,.80),west*smoothstep(.45,.85,line)*smoothstep(.47,.60,texture(field,xy*.0009+.27).r));
 }
 float massif=intrusive(xy)*bare;
 if(massif>.01){
   // 辉长岩的尖峰是深灰褐的裸岩，峰下一层层碎石锥灰里带粉，草只爬到坡脚。
   float crag=smoothstep(.92,1.30,steep+.42*(grain.r-.5)+.25*(broad.r-.5)+.40*smoothstep(300.,640.,height+200.*(broad.a-.5)));
   float high=smoothstep(14.,70.,height+60.*(broad.a-.5)+35.*(grain.r-.5));
   vec3 gabbro=mix(vec3(.128,.126,.118),vec3(.248,.236,.208),smoothstep(.3,.72,broad.r+.6*(grain.a-.5)))*(.80+.8*(grain.r-.5)+.4*grain.a);
   // 碎石顺坡流下，冲沟里颜色浅、脊上深。
   float deposit=.55*broad.a+.45*(1.-hill.hollow)+.35*(broad.r-.5)+.44*(chip.r-.5)+.31*(chip.g-.5);
   vec3 fan=mix(vec3(.335,.312,.290),vec3(.515,.474,.440),smoothstep(.30,.72,deposit))*(.90+.45*(grain.r-.5));
   color=mix(color,mix(fan,gabbro,crag),massif*high);
 }
 float rhy=volcanicProvinces(xy).x*max(bare,.6);
 if(rhy>.01) rhyolite(color,normal,hill,height,steep,rhy,broad,grain);
 // 埃亚菲亚德拉南坡是凝灰角砾岩：绿坡上东一块西一块露出深褐色的岩壁和滚石。
 if(tuff>.01){
   // 露头沿走向延伸，跨过裂隙后错层。
   vec4 knob=texture(field,vec2((xy.x+.6*xy.y)*.0018,height*.0029+(xy.y-.6*xy.x)*.0011)
                         +vec2(.57,.23)+.078*(fissure.ga-.5)+.036*(chip.ar-.5));
   float outcrop=smoothstep(.62,.80,.6*knob.r+.4*broad.a+.34*(grain.a-.5)+.30*(steep-.55)+.27*(chip.g-.5)+.12*(1.-hill.hollow))*smoothstep(.28,.55,steep);
   vec3 palagonite=mix(vec3(.130,.112,.085),vec3(.250,.200,.130),smoothstep(.35,.68,knob.a+.5*(grain.r-.5)));
   color=mix(color*mix(vec3(1.),vec3(.90,.87,.80),tuff*.7),palagonite,outcrop*tuff*.55);
 }
 float ash=freshAsh(xy)*bare;
 if(ash>.01){
   vec3 cinder=mix(vec3(.052,.047,.045),vec3(.150,.100,.074),smoothstep(.52,.74,broad.r+.35*(grain.a-.5)));
   cinder=mix(cinder,vec3(.135,.128,.112),smoothstep(.55,.75,broad.a+.3*(grain.r-.5))*.7)*(.8+.6*grain.r);
   color=mix(color,cinder,ash*(.55+.4*smoothstep(150.,450.,height+200.*(broad.r-.5))));
 }
 // 赫克拉夏天的残雪顺着沟从山顶一条条垂下来：按绕山顶的方位取条纹，越高越连成片。
 float hekla=freshAsh(xy)*smoothstep(520.,760.,height+200.*(broad.r-.5));
 if(hekla>.01&&winter<.5){
   vec2 d=(xy-vec2(467390.,387819.))*mat2(.8,.6,-.6,.8)*vec2(.6,1.);
   float turn=atan(d.y,d.x)*.15915494+.5,r=length(d);
   float bend=(grain.r-.5)*.012+(broad.a-.5)*.03;
   float n=.62*textureLod(field,vec2((turn+bend)*11.,r*.00011),0.).r+.38*textureLod(field,vec2((turn+bend)*27.+.3,r*.0006),0.).a;
   float cover=smoothstep(560.,1640.,height+140.*(broad.r-.5)+70.*(grain.a-.5));
   float limit=mix(.69,.40,cover);
   float streak=smoothstep(limit-.025,limit+.025,(n-.5)*1.5+.5+.12*(grain.r-.5));
   color=mix(color,vec3(.80,.83,.87),hekla*streak);
 }
}

// 平缓草地在一二百米外只剩大色块。补上草丘和排水沟的明暗，沟网借用冲沟坡那张图。
void plainRelief(inout vec3 color,inout vec3 normal,vec2 point,float slope,float cover,float dist,vec4 mounds){
 float amount=cover*(1.-smoothstep(.02,.07,slope))*smoothstep(45.,160.,dist)*(1.-smoothstep(2500.,7000.,dist));
 if(amount<.01)return;
 vec2 p=mat2(.88,.47,-.47,.88)*(point-vec2(500000.,400000.));
 vec4 swale=texture(photoResponse,vec3(p*vec2(.00090,.00078)+(mounds.ra-.5)*.012,12.));
 float wet=1.-smoothstep(.34,.66,2.*swale.a-1.);
 // 草丘图 32 米一循环，再远就看得出格子
 float mound=(.55*(mounds.r-.5)+.60*(mounds.g-.55)+.30*(mounds.a-.5))*(1.-smoothstep(160.,620.,dist));
 color*=1.+amount*(.50*mound-.09*wet);
 color=mix(color,color*vec3(.86,1.0,.84),amount*wet*.55);
 vec2 g=(swale.rg-.502)*vec2(.34,.24)*amount;
 g=transpose(mat2(.88,.47,-.47,.88))*g;
 normal=normalize(normal+vec3(-g.x,0.,g.y)*.6);
}
// 倾斜地层中的局部露头；覆盖由坡度、地表植被与几组断裂共同决定。
void rockOutcrops(inout vec3 color,inout vec3 normal,vec2 point,float height,float bend,float slope,
                 float cover,float plants,float dist,vec4 regional){
 float reach=smoothstep(28.,95.,dist)*(1.-smoothstep(2600.,6200.,dist));
 float terrain=smoothstep(.018,.095,slope)*cover*reach;
 float sward=smoothstep(.006,.055,slope)*cover*plants*reach;
 const mat2 strike=mat2(.847,-.532,.532,.847);
 vec2 face=strike*(point-vec2(500000.,400000.));
 vec2 sx=dFdx(face),sy=dFdy(face);
 vec2 bedDx=vec2(sx.x*.0024,(dFdx(height)+.27*sx.y)*.0062);
 vec2 bedDy=vec2(sy.x*.0024,(dFdy(height)+.27*sy.y)*.0062);
 if(max(terrain,sward)<.002)return;
 vec2 bedUV=vec2(face.x*.0024,(height+.27*face.y)*.0062)+(regional.ra-.5)*.17;
 vec4 rockBed=textureGrad(field,bedUV,bedDx,bedDy);
 float shoulder=smoothstep(.008,.17,bend),hollow=smoothstep(.008,.17,-bend);
 float band=rockBed.r+.18*(regional.a-.5)+.115*shoulder-.055*hollow;
 vec2 seamScale=vec2(.018,.036);
 vec2 jointsUV=face*seamScale+(rockBed.ar-.5)*.23;
 vec2 dx=sx*seamScale,dy=sy*seamScale;
 float lod=clamp(log2(max(1.,256.*max(length(dx),length(dy)))),0.,6.);
 float texel=exp2(lod)/256.;
 vec4 block=textureLod(field,jointsUV,lod);
 vec4 rubble=textureLod(field,jointsUV*2.19+rockBed.ra*.39,min(7.,lod+1.13));
 float broken=smoothstep(.475,.67,band+.18*(block.r-.5));
 float bareRock=smoothstep(.30,.68,.59*block.r+.41*rubble.r+.12*(rockBed.a-.5));
 float stone=terrain*broken*bareRock*(.91-.12*plants);
 float grain=dot(color,vec3(.25,.61,.14));
 // 草皮在数米尺度上断续露出干梗与泥炭；与岩体共用取样尺度，远处自然并入平均色。
 float turfPatch=.31*rockBed.r+.17*regional.r+.30*block.r+.22*rubble.a;
 float straw=smoothstep(.22,.78,turfPatch+.12*shoulder-.10*hollow);
 vec3 heath=mix(vec3(.248,.296,.158),vec3(.661,.604,.318),straw);
 heath*=1.+.31*(rubble.r-.5)+.15*(block.a-.5);
 color=mix(color,heath*(.68+.76*grain),sward*(.60+.14*shoulder));
 vec2 west=textureLod(field,jointsUV-vec2(texel,0.),lod).rg;
 vec2 south=textureLod(field,jointsUV-vec2(0.,texel),lod).rg;
 vec2 along=(block.rg-west)*vec2(.58*sward,.88*stone);
 vec2 across=(block.rg-south)*vec2(.58*sward,.88*stone);
 vec2 gradient=transpose(strike)*(vec2(along.x+along.y,across.x+across.y)*seamScale/texel);
 normal=normalize(normal+clamp(vec3(-gradient.x,0.,gradient.y),vec3(-.36),vec3(.36))*(1.-smoothstep(650.,2350.,dist)));
 if(stone<.002)return;
 float joint=smoothstep(.11,.53,block.g+.25*(rubble.r-.5));
 float plane=clamp(.50*block.r+.26*rockBed.a+.24*rubble.r+.19*(rubble.g-.5),0.,1.);
 vec3 basalt=mix(vec3(.254,.266,.262),vec3(.52,.513,.469),plane);
 basalt*=.86+.22*joint+.16*(rubble.r-.5);
 float moss=smoothstep(.45,.78,.64*block.a+.36*rockBed.r+.14*shoulder)*joint;
 color=mix(color,mix(basalt,heath*(.74+.34*plane),moss*.65),stone);
}
float mountainShadow(float dist,float height){
 float visibility=ridgeLight;
#if LOW_TERRAIN != 1
 float blend=smoothstep(450.,1050.,dist);
 if(blend>.001 && (sun.y<.49 || ridgeLight<.98) && daylight>.05){
   vec2 ray=vec2(sun.x,-sun.z)/max(.1,length(sun.xz));
   float tangent=sun.y/max(.1,length(sun.xz)),horizon=-2.;
   const float steps[4]=float[4](360.,1140.,3250.,8100.);
   height=max(height,baseHeight((xy-gridOrigin)/200.));
   for(int i=0;i<4;i++){
     float stepM=steps[i];
     float h=baseHeight((xy+ray*stepM-gridOrigin)/200.);
     horizon=max(horizon,(h-height)/stepM);
   }
   visibility=mix(visibility,1.-smoothstep(-.023,.065,horizon-tangent),blend);
 }
#endif
 return visibility;
}
vec3 mountainLight(vec3 color,float diffuse,float visibility,float openSky){
 vec3 ambient=illuminate(color,0.,visibility);
 // 远山背光面还有地面和天空的反光，只靠天空项会沉成一块深蓝。
 float range=distance(local,cameraPosition);
 float far=smoothstep(700.,3500.,range)*smoothstep(.02,.20,1.-normalize(landNormal).y);
 // 冬雪已有独立的月光响应。无雪暗坡按天空可见度留出一层漫反射。
 float dusk=(1.-smoothstep(.02,.42,daylight))*smoothstep(250.,1400.,range)*(1.-.82*winter);
 vec3 airFill=dusk*(.28+.72*far)*(.34+.66*openSky)*(vec3(.013,.022,.033)+.28*ambient);
 return illuminate(color,diffuse,visibility)+ambient*(openSky-1.)
   +ambient*vec3(1.18,1.04,.82)*(.55*far*(1.-visibility*diffuse))+airFill;
}
`;
