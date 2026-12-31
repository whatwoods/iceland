import { dashPeriod } from './road-markings.js';
import { apronGLSL, apronPaintGLSL } from './airport-apron.js';
import { fordGLSL } from './ford.js';
import { snowLightGLSL } from './frozen-ground.js';
import { localSunlightGLSL } from './sunlight.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { roadStateGLSL, snowGLSL } from './road-state.js';
import { roadCarsGLSL } from './road-cars.js';
import { reflectionEdgeGLSL } from '../render/scene-color.js';

// 路面片元。roadData = 横向（半幅为 1）、里程米、材料号、路肩裸地比例。
// 0 柏油，.06–.16 院落尽头，.22 分流，.3 路口白边，.5 无标线，-.25 街道，1 砂石，1.25 高地，.44/1.44 洞内柏油/砂石，1.85 让行，4.55–4.93 路基边坡。
// 带横坡的材料号为 -2 减原值。laneData 依次为半宽（米）、车道数、分隔线样式和边线/桥面/朝向标志。
export const pavementGLSL = airGLSL +
apronGLSL +
reflectionEdgeGLSL +
localSunlightGLSL +
shadowGLSL +
roadStateGLSL + snowGLSL + snowLightGLSL +
fordGLSL +
roadCarsGLSL +
`uniform vec3 keyDir;uniform highp sampler2DArray photoResponse,roadDetail;uniform float roadHD;varying vec4 roadData;varying vec3 local;uniform vec3 car;uniform vec2 driveWater;uniform sampler2D carHorizon;uniform vec2 origin;uniform float routeAt,routeLength,routeSpeed,routeScale,lapLength;
flat in vec4 laneData;
uniform sampler2D roadMirror;uniform mat4 roadMatrix;uniform vec4 roadPlane;uniform float roadMirrorOn;
${apronPaintGLSL}
// 像素与涂料的重叠长度。画面远处两条边缘会落在同一像素内，不能各自平滑后取大。
float stripeCoverage(float distance_,float radius,float width){
  float aa=max(.002,width);
  return clamp((radius+.5*aa-distance_)/aa,0.,min(1.,2.*radius/aa));
}
float soft(vec2 q){return texture2D(field,q/32.).a;}
vec2 rippleTilt(vec2 pos,float t){
  vec2 sum=vec2(0.);
  for(int layer=0;layer<2;layer++){
    float freq=layer==0?3.3:4.4;
    vec2 q=pos*freq+float(layer)*7.31,c=mod(floor(q),1000.*freq),f=fract(q);
    vec3 h=fract(vec3(c.xyx)*vec3(.1031,.1030,.0973));
    h+=dot(h,h.yzx+33.33);h=fract((h.xxy+h.yzz)*h.zyx);
    float age=fract(t*(.9+.4*h.z)+h.z*7.);
    vec2 d=f-(.28+.44*h.xy);float r=length(d),x=r-age*.3;
    sum+=d/max(r,.001)*(sin(x*70.)*exp(-x*x*1600.)*(1.-age)*(1.-age));
  }
  return sum*.9;
}
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
// 路面坐标 q（横向米、里程米）里的一处补丁：返回带号距离和深浅。
vec3 patchwork(vec2 q){
  float slab=floor(q.y/31.),lane=step(0.,q.x);
  float a=hash(vec2(slab,lane+3.)),b=hash(vec2(slab+.5,lane+9.));
  if(a>.13)return vec3(9.,0.,0.);
  vec2 half_=vec2(.45+.95*b,.8+4.6*fract(b*7.3)*fract(a*31.));
  vec2 at=vec2((lane*2.-1.)*(.35+half_.x+.5*fract(a*53.)),(slab+.5)*31.+(fract(b*17.)-.5)*18.);
  vec2 d=abs(q-at)-half_;
  return vec3(max(d.x,d.y),fract(a*97.)>.45?-1.:.7,1.);
}
// 路肩和砂石路上散落的大石子，一格最多一块。返回法线的水平倾斜、覆盖率、深浅。
// 原点先按整千米取余，再缩放局部坐标。采样点和哈希格都在同一边界回绕。
vec4 cobbles(vec2 p,float scale,float share,float reach){
  vec2 g=p*scale,cell=mod(floor(g),1000.*scale),f=fract(g);
  float a=hash(cell),b=hash(cell+71.3);
  if(a>share)return vec4(0.);
  float r=(.07+.17*b*b);
  vec2 d=f-(r+(1.-2.*r)*vec2(fract(a*91.7),fract(b*57.1)));
  float turn_=b*6.283;d=mat2(cos(turn_),-sin(turn_),sin(turn_),cos(turn_))*d*vec2(1.,1.25+.5*fract(a*13.));
  float m=max(abs(d.x)+.42*abs(d.y),abs(d.y)+.3*abs(d.x))/r;
  return vec4(d/r*.9,(1.-smoothstep(.86,1.06,m))*reach,b);
}
void gravel_(vec2 uv,vec2 dx,vec2 dy,out vec4 color,out vec4 answer){
  if(roadHD>.5){color=textureGrad(roadDetail,vec3(uv,2.),dx,dy);answer=textureGrad(roadDetail,vec3(uv,3.),dx,dy);}
  else{color=textureGrad(photoGround,vec3(uv,14.),dx,dy);answer=textureGrad(photoResponse,vec3(uv,10.),dx,dy);}
}
// 涉水口两侧的卵石滩和浅水面。横坐标是河滩高出路面的米数，高过水位太多的地方不画。
void riverbed(){
  vec2 rel=local.xz-fordCenter,p=vec2(local.x,-local.z)+mod(origin,1000.);
  float stream=dot(rel,fordAxis),crossing=dot(rel,vec2(-fordAxis.y,fordAxis.x));
  vec2 shape=fordShape(stream,crossing);float edge=shape.x-shape.y+3.;
  vec4 n=texture2D(field,p*.043),fine=texture2D(field,p*.51);
  // 在地形和路面共用的湿卵石层内收边。砂砾和薄水膜越过网格边界，岸坡不会显出叠层的一圈直边。
  float rim=.39+.21*(n.r-.5)+.09*(fine.a-.5);
  if(roadData.x>rim||edge>4.05+1.3*n.a+.55*(fine.a-.5)||abs(stream)>33.+9.*n.b)discard;
  vec3 N=normalize(cross(dFdx(local),dFdy(local)));if(N.y<0.)N=-N;
  vec2 gx=dFdx(p),gy=dFdy(p);
  vec4 color,answer;gravel_(p*.34,gx*.34,gy*.34,color,answer);
  float pixel=max(length(gx),length(gy));
  vec4 big=pixel<.09?cobbles(p,1.43,.75,1.-smoothstep(.04,.09,pixel)):vec4(0.),small=pixel<.05?cobbles(p,2.6,.5,1.-smoothstep(.02,.05,pixel)):vec4(0.);
  vec3 c=color.rgb*vec3(.98,.95,.9)*(.8+.4*n.r);
  c=mix(c,vec3(.33,.32,.30)*(.65+.8*small.w),small.z);
  c=mix(c,vec3(.34,.32,.29)*(.6+.9*big.w),big.z);
  vec2 tilt=mix(mix((answer.rg-.5)*2.,small.xy,small.z),big.xy,big.z);
  vec3 Nd=normalize(N+vec3(tilt.x,0.,-tilt.y));
  float visibility=castVisibility(local+N*.05)*localSunlight(local);
  c*=mix(.75,1.,smoothstep(4.,7.5,edge));
  vec3 lit=illuminate(c,max(.05,dot(Nd,sun)),visibility);
  vec3 V=normalize(cameraPosition-local);
  lit=fordWater(lit,local,V);
  lit+=toScene(c)*headLight(local,Nd,0.);
  lit=haze(lit,-V,length(cameraPosition-local),local.y);
  gl_FragColor=vec4(finishColor(lit,vec3(0.)),1.);
}
void main(){
  if(roadData.z>1.6&&roadData.z<1.8){riverbed();return;}
  vec3 v=roadData.xyz;
  if(v.z>5.){
    float ahead=v.y-routeAt;
    if(lapLength>0.)ahead=mod(ahead,lapLength);
    float vehicleDistance=length(local.xz-car.xz);
    // 环岛低速时，出口前几米也要能看见方向。高速把预瞄延长到约三秒。
    float pace=smoothstep(9.,34.,routeSpeed);
    float start=mix(6.5,15.,pace),reach=110.+66.*smoothstep(31.,63.,routeSpeed);
    float scale=clamp(.77+length(cameraPosition-local)*.009,.82,1.40);
    float x=abs(v.x)/scale;
    float stripe=mod(v.y+abs(v.x)*1.45,8.)/scale;
    // 屏幕上每像素覆盖数米时，离散箭头会在路面上闪烁。远处改画连续的细线。
    float distant=smoothstep(1.2,5.,fwidth(v.y));
    if(ahead<0.||ahead>reach||ahead>routeLength-routeAt||vehicleDistance<start)discard;
    float fade=smoothstep(start,start+mix(4.,11.,pace),vehicleDistance)*(1.-smoothstep(reach-10.,reach,ahead));
    if(x>.98-.46*distant || (stripe>1.54 && x>.52*distant) || fade<fract(dot(gl_FragCoord.xy,vec2(.7548777,.5698403))))discard;
    // 小数部分是这里的建议车速（百米每秒），超过 1 m/s 起变橙，7 m/s 全红。
    float over=routeSpeed-fract(v.z)*100.*routeScale;
    vec3 tint=mix(mix(vec3(.13,.64,.99),vec3(.99,.60,.13),smoothstep(1.,3.5,over)),vec3(.98,.15,.065),smoothstep(3.5,7.,over));
    gl_FragColor=vec4(emitColor(tint),1.);return;
  }
  bool giveWay=v.z>1.8&&v.z<1.9;
  if(giveWay)v.z=0.;
  bool graded=v.z< -1.5, earth=v.z>4.5 && v.z<=5.;
  if(graded)v.z=max(0.,-2.-v.z);
  float apron=v.z>.059&&v.z<.161?clamp((v.z-.06)*10.,0.,1.):0.;
  float approach=v.z>=-.251&&v.z<-.219?v.z+.25:v.z>=0.&&v.z<.031?v.z:0.;
  v.z-=approach;
  bool junctionCenter=v.z>=-.391 && v.z<=-.309;
  bool junction=junctionCenter || (v.z>=-.181 && v.z<=-.099);
  float looseJunction=junction?clamp((v.z+(junctionCenter?.39:.18))/.08,0.,1.):0.;
  float lat=junction?min(.88,abs(v.x)):abs(v.x),dist=length(cameraPosition-local);
  // 沟坡用本地地表着色，碎土只在靠路一端露出。上界包含陡坡、沟底和石屑。
  if(earth && lat>.23)discard;
  vec2 xy=vec2(local.x,-local.z)+origin;vec2 p=vec2(local.x,-local.z);
  vec2 tile=p+mod(origin,1000.);
  vec4 aggregate=texture2D(field,tile*.51);
  float grain=aggregate.b-.5;
  vec2 gx=dFdx(p),gy=dFdy(p);float pixel=max(length(gx),length(gy)),close=1.-smoothstep(.010,.045,pixel);
  float chips=texture2D(field,tile*.125+aggregate.ra*.014).g;
  float repair=texture2D(field,tile*.008).r;
  float shoulder=texture2D(field,tile*.034).r;
  float terminal=smoothstep(.20,.85,apron+min(1.,apron*3.)*(.18*(chips-.5)+.22*(shoulder-.5)));
  if(apron>.54 && apron+.18*lat*lat+.095*(chips-.5)+.075*(aggregate.a-.5)>.94)discard;
  float verge=1.141+.13*(shoulder-.5)+.065*(chips-.5);
  float deck=mod(floor(laneData.w*.5),2.);
  bool tunnelFloor=(v.z>.42 && v.z<.46)||(v.z>1.42 && v.z<1.46);
  if(!graded && !tunnelFloor && deck<.5 && v.z>=0. && v.z<1.5 && lat>verge+.095*(aggregate.a-.48))discard;
  bool drivable=v.z>=-.4 && v.z<1.5;
  float halfRoad=max(1.,laneData.x),lanes=max(1.,laneData.y);
  float sideSign=laneData.w>=4.?-1.:1.;
  vec2 q=vec2(v.x*halfRoad*sideSign,v.y);
  float laneWidth=2.*halfRoad/lanes;
  float channel=clamp(floor(q.x/laneWidth+.5*lanes),0.,lanes-1.);
  float laneCenter=(channel+.5-.5*lanes)*laneWidth;
  float fromLane=abs(q.x-laneCenter);
  float wheelGap=abs(fromLane-.76)/3.3;
  // 没有贯通车道的交叉口被各方向的车轮均匀碾过，不要沿三角形对角线拉出折返的轮迹。
  float wear=(junction&&!junctionCenter)||(!tunnelFloor&&v.z>.28&&v.z<=.5)?0.:1.-smoothstep(0.,.03,approach);
  wear*=1.-terminal;
  // 轮胎的抛光带有窄亮芯，前后车走线略有偏移。雪、冰仍按接触模型的原轮距计算。
  vec4 streak=texture2D(field,q*vec2(.19,.013));
  float pathGap=abs(abs(q.x-laneCenter+.13*(shoulder-.5))-.76)+.075*(streak.a-.5);
  float tracks=wear*(1.-smoothstep(.02,.53,pathGap));
  vec2 wetUV=q;
  float downpour=smoothstep(.08,.62,rain);
  float hollow=.45;
  if(wetness>.001)hollow=.45*soft(wetUV*vec2(.53,.10))+.31*soft(wetUV*vec2(.25,.037)+11.)+.24*soft(wetUV*vec2(1.85,.42)+3.);
  hollow+=.066*(smoothstep(.08,.98,lat)-.5)+tracks*(.10+.055*downpour)-.045*wear;
  vec3 V=normalize(cameraPosition-local),N=cross(dFdx(local),dFdy(local)),across=vec3(0.);
  // 退化的细三角没有法线；立着的路缘石朝向镜头一侧，不能按上下翻
  N=dot(N,N)>1e-18?normalize(N):vec3(0.,1.,0.);
  bool soffit=N.y<-.3 && (deck>.5 || (v.z>1.9 && v.z<2.4));
  if(soffit){v.z=2.;drivable=false;}
  if(drivable){
    across=cross(dFdy(local),N)*dFdx(v.x)+cross(N,dFdx(local))*dFdy(v.x);
    across/=max(length(across),.000001);
  }
  if(!soffit && (abs(N.y)<.3?dot(N,V)<0.:N.y<0.))N=-N;
  // 积水随实际向外的横坡流向低侧。路冠和排水通畅的斜砾面仍保留干燥骨料。
  if(graded && wetness>.001){
    float runoff=smoothstep(.002,.052,-across.y*sign(v.x));
    hollow+=mix(-.052,.115,runoff)*smoothstep(.34,.94,lat)-.055*(1.-smoothstep(.06,.35,lat));
  }
  float poolAA=min(.13,.52*fwidth(hollow)),dry=.17*(1.-wetness);
  hollow+=.022*(chips-.5);
  float pools=smoothstep(.687-.141*downpour+dry-poolAA,.801-.135*downpour+dry+poolAA,hollow)*step(.001,wetness);
  float film=smoothstep(.42-.09*downpour,.73-.12*downpour,hollow)*mix(.5,1.,downpour);
  bool tunnelWall=v.z>2.9 && v.z<3.1;
  bool tunnel=tunnelFloor||tunnelWall;
  float cover=tunnel?smoothstep(0.,1.,1.-100.*(v.z-(tunnelFloor?(v.z>1.?1.44:.44):3.))):0.;
  float exposed=tunnelFloor||soffit?0.:1.;
  float damp=exposed*wetness*max(pools,mix(.08+.67*film,.48+.52*film,downpour));
  vec3 c=vec3(.30),Nd=N;
  float relief=.5,cavity=1.,rough=.85,seal=0.,retro=0.,sward=0.,porous=0.;
  // 路肩与边坡共享同一块地上的草根和碎土。离开柏油后才露出植被，不挪动车道线。
  float earthMix=.51*shoulder+.28*repair+.21*aggregate.r;
  float roadWidth=fwidth(v.x);
  bool terminalLot=apronEdge(xy)<0.;
  float grows=terminalLot?0.:(1.-roadData.w)*(1.-winter)*(1.-smoothstep(370.,580.,local.y))*(1.-.38*autumn);
  // 场内无标线的接驳路沿用广场的铺装和车位漆线，路床仍在原有高度承接车轮。
  vec3 apronLight=vec3(0.);
  if(terminalLot && drivable && !giveWay && !tunnelFloor && laneData.z<.5 && mod(laneData.w,4.)<.5){
    c=apronAsphalt(p,apronLight)*.94;
    rough=.95;
  }else if(v.z<1.5){
    vec2 uvA=tile*.76,uvB=tile*.46;
    float wornEdge=clamp(.19*(shoulder-.5)+.08*(repair-.5)+.066*(chips-.5)+.030*(aggregate.a-.5),-.068,.052);
    float ballast=v.z>.5?1.:terminalLot?min(.88,lat):lat+(graded?wornEdge:.050*(shoulder-.5)+.022*(chips-.5));
    float gravelMix=v.z>.5?1.:0.;
    if(junction)gravelMix=looseJunction+.09*(shoulder-.5);
    // 砂石覆盖整个断面时只需石料层，隧道地面还要计算标线反射。
    if(v.z<=.5 || tunnelFloor){
      vec4 tar=vec4(.33,.33,.33,.75),answer=vec4(.5,.5,.8,1.);
      if(v.z<=.5 && ballast<1.09){
        if(roadHD>.5){
          tar=textureGrad(roadDetail,vec3(uvA,0.),gx*.76,gy*.76);
          answer=textureGrad(roadDetail,vec3(uvA,1.),gx*.76,gy*.76);
        }else{
          tar=textureGrad(photoGround,vec3(uvA,11.),gx*.76,gy*.76);
          answer=textureGrad(photoResponse,vec3(uvA,4.),gx*.76,gy*.76);
        }
      }
      float h=tar.a*2.-1.;
      // 按贯通里程分施工段，新沥青的深色胶结料会逐渐露出浅灰骨料。
      float batch=hash(vec2(floor((q.y+.07*(chips-.5))/217.),13.));
      float fresh=wear*(1.-smoothstep(.16,.39,batch));
      float polish=tracks*(.66+.40*streak.r+.22*(repair-.5));
      float drip=wear*(1.-smoothstep(.04,.50,fromLane))*(.5+.65*streak.a);
      vec3 asphalt=mix(vec3(.343),tar.rgb,.87-.18*fresh)+.073*(h-.5)*close;
      asphalt*=vec3(1.078,1.02,.951)*(1.026+.18*(repair-.5)+.12*(shoulder-.5)-.20*fresh);
      asphalt*=1.+wear*(.105*(streak.r-.5)+.052*(streak.a-.5))+.105*polish-.105*drip;
      cavity=mix(answer.a,1.,.48*polish);
      float flatten_=1.-.53*polish-.16*fresh;
      // 摊铺缝、横向温度裂缝和灌缝的沥青带
      float aaq=max(.004,.7*pixel);
      float bend=.5*(shoulder-.5)+.16*(chips-.5);
      float boundary=clamp(floor(q.x/laneWidth+.5*lanes+.5),1.,max(1.,lanes-1.));
      float divider=q.x-(boundary-.5*lanes)*laneWidth;
      float split_=divider-.16-.14*(shoulder-.5)-.017*(aggregate.a-.5);
      float joint=lanes>1.?stripeCoverage(abs(split_),.009,aaq)*smoothstep(.45,.66,earthMix):0.;
      // 较长的细裂从轮迹内侧向外游移，窄于像素时按覆盖率衰减。
      float splitLane=abs(q.x-laneCenter+.47+.41*(repair-.5)+.34*(shoulder-.5)+.08*(aggregate.r-.5)+.024*(chips-.5));
      joint=max(joint,stripeCoverage(splitLane,.006,aaq)*smoothstep(.45,.67,repair+.24*(shoulder-.5)))*wear*(1.-fresh);
      float slab=floor(q.y/19.+.8*bend/19.),pick=hash(vec2(slab,5.));
      float across_=abs(q.y+1.1*bend+.10*sin(q.x*2.3+pick*40.)-(slab+.3+.4*pick)*19.);
      float crack=wear*step(pick,.42)*(1.-smoothstep(.006,.014+aaq,across_))*min(1.,.02/aaq);
      float band=wear*step(pick,.09)*(1.-smoothstep(.045,.060+aaq,across_+.03*(h-.5)));
      // 轮迹里的龟裂借用熔岩块的缝图
      float crazed=(1.-smoothstep(.03,.17,chips))*smoothstep(.60,.76,repair+.22*tracks-.1*lat)*close;
      vec3 fix=patchwork(q);fix.z*=wear*(1.-smoothstep(.78,.94,lat));
      float fd=fix.x+.05*(chips-.5);
      float inside=fix.z*(1.-smoothstep(-aaq,aaq+.01,fd)),rim=fix.z*(1.-smoothstep(.025,.04+aaq,abs(fd)))*min(1.,.05/aaq);
      asphalt*=1.+inside*(fix.y>0.?.10:-.16);
      joint*=1.-inside;crack*=1.-inside;crazed*=1.-inside;band*=1.-inside;
      asphalt*=1.-.50*max(joint,max(crack,.36*crazed));
      seal=max(band,.8*rim);
      asphalt=mix(asphalt,vec3(.170,.168,.166)+.04*(h-.5),seal*.55);
      flatten_*=1.-.7*seal;
      vec3 crown=across*sign(v.x)*(.012*(lat-.48)+.18*smoothstep(.95,1.022,ballast)) * wear;
      vec3 ripple=vec3(shoulder-.5,0.,streak.r-.5)*.054;
      Nd=normalize(N+crown+ripple+vec3(answer.r-.5,0.,.5-answer.g)*1.34*flatten_);
      rough=mix(answer.b-.25*polish-.063*fresh+.09*(streak.a-.5),.44,seal);
      relief=h;
      // 标线涂在骨料顶上：磨损从石子尖开始，车轮压过的地方先露底。
      bool edgeStrip=v.z>.29 && v.z<.31;
      bool marked=v.z<.28 && (!junction || junctionCenter) && v.z>-.40;
      if(marked||edgeStrip||tunnelFloor){
        float aa=max(.002,roadWidth*halfRoad);
        float ragged=.013*(aggregate.b-.5)+.023*(h-.5)*close+.011*(aggregate.a-.5);
        float center=stripeCoverage(abs(divider)+ragged,.060,aa);
        float dy=max(.035,fwidth(v.y));
        float style=laneData.z;
        float period=${dashPeriod.toFixed(1)};
        float run=abs(mod(v.y+.5*period,period)-.5*period);
        // 弯道在同一周期内补一段警示线。远处按占空比收敛，避免高速时虚线跳闪。
        float warning=float(style==2.);
        float dash=stripeCoverage(mix(run,min(run,.5*period-run),warning),1.5,dy);
        dash=mix(dash,.25+.25*warning,smoothstep(1.5,6.,dy));
        if(style<.5 || edgeStrip || (tunnelFloor && v.z>1.))dash=0.;
        if(style>2.5)dash=1.;
        float inset=min(.25,halfRoad*.11);
        float edging=stripeCoverage(abs((1.-lat)*halfRoad-inset)+ragged,.055,aa);
        if(!edgeStrip && (junction || mod(laneData.w,2.)<.5))edging=0.;
        float stripe=giveWay?1.:max(center*dash,edging);
        if(stripe>0.){
          float rimDist=edging>center*dash?(lat-1.)*halfRoad+inset:divider;
          float rimSign=edging>center*dash?sign(v.x):sideSign;
          float bevel=sign(rimDist)*rimSign*smoothstep(.038,.055,abs(rimDist)+ragged)*close;
          float erosion=.44*(h-.5)+.52*(aggregate.a-.5)+.37*(aggregate.b-.5)+.15*(chips-.5);
          float lost=smoothstep(.105,.214,erosion+.18*tracks+.11*(repair-.5)+.065*abs(bevel));
          float coat=mix(.84-.28*tracks,1.-lost,close)*(1.-.90*max(inside,max(crack,joint)));
          float paint=stripe*coat*(1.-.08*damp);
          retro=paint;
          asphalt=mix(asphalt,vec3(.88,.856,.792)*(.87+.15*h-.08*aggregate.r),paint);
          Nd=normalize(mix(Nd,N+across*bevel*.29,.68*paint));rough=mix(rough,.62,paint);
        }
      }
      c=asphalt;
    }
    // 碎石层：路缘外的砾肩，或整条砂石路。按高度咬合，石子先压上柏油边。
    if(ballast>.90 || gravelMix>.03 || terminal>.001){
      float track=v.z>1.2 && v.z<1.4?1.:0.;
      float drift=(repair-.5)*.32+(shoulder-.5)*.23;
      float wheelDist=abs(abs(q.x-laneCenter+drift)-.76)/3.3;
      float wheel=(1.-smoothstep(.04,.17+.08*shoulder,wheelDist))*(.35+.65*smoothstep(.28,.62,.45*repair+.36*shoulder+.19*chips));
      if(junction)wheel*=.35*looseJunction;
      if(v.z<=.5)wheel=0.;
      float loose=v.z<=.5?.9:clamp(.62*smoothstep(.02,.24,wheelDist)+.55*(shoulder-.42)+.30*(repair-.5)+.25*track+.12,0.,1.);
      vec4 fineC=textureGrad(photoGround,vec3(uvB,13.),gx*.46,gy*.46),fineR=textureGrad(photoResponse,vec3(uvB,9.),gx*.46,gy*.46);
      vec2 uvC=mat2(.8,.6,-.6,.8)*tile*.52;
      mat2 back=mat2(.8,-.6,.6,.8);
      vec4 bigC,bigR;gravel_(uvC,mat2(.8,.6,-.6,.8)*gx*.52,mat2(.8,.6,-.6,.8)*gy*.52,bigC,bigR);
      float hf=fineC.a*2.-1.,hb=bigC.a*2.-1.;
      float mixB=smoothstep(.30,.70,loose+.75*(hb-hf)*close);
      vec3 stone=mix(fineC.rgb*(1.12+.20*wheel),bigC.rgb*1.05,mixB);
      vec4 sr=mix(fineR,bigR,mixB);
      float hs=mix(hf,hb,mixB);
      vec2 tilt=(vec2(sr.r-.5,sr.g-.5)*2.)*(1.-.45*wheel);
      tilt=mix(tilt,back*tilt,mixB);
      // 各地的料不同：玄武岩灰、氧化的红褐、夹细土的黄褐
      float quarry=texture2D(field,xy*.00039).a;
      stone*=mix(mix(vec3(.96,.965,.98),vec3(1.04,1.01,.95),smoothstep(.25,.55,quarry)),vec3(1.05,.985,.935),smoothstep(.64,.82,quarry));
      stone*=(.90+.22*repair)*mix(1.,.95,track)+.05*(shoulder-.5);
      if(v.z<=.5)stone*=vec3(1.2,1.15,1.06);
      else{
        // 碎石路：两道车辙压实发暗，中间和两边是翻出来的浅色石子。
        float rut=1.-smoothstep(.04,.23,wheelDist);
        stone=mix(stone,vec3(dot(stone,vec3(.333))),.35)*vec3(1.32,1.28,1.2)*mix(1.08,.86,rut*(1.-.4*shoulder));
      }
      vec3 flow=cross(dFdy(local),N)*dFdx(v.y)+cross(N,dFdx(local))*dFdy(v.y);flow/=max(length(flow),.000001);
      if(v.z>.5){
        // 搓板：半米多一道，只在颠出来的路段；车辙压出浅槽
        float phase=v.y*10.6+5.8*shoulder+2.1*chips+aggregate.r*1.7+v.x*(1.+1.6*repair);
        float ripple=(1.-smoothstep(.36,1.8,fwidth(phase)))*smoothstep(.48,.69,repair+.20*(shoulder-.5))*(.14+.65*wheel)*(1.-.6*track);
        
        tilt-=vec2(flow.x,-flow.z)*.20*ripple*cos(phase);
        stone*=1.+.10*ripple*sin(phase);
        float berm=(smoothstep(.05,.13,wheelDist)-smoothstep(.13,.26,wheelDist));
        stone*=1.+.07*berm-.10*track*wheel;
        hs+=.12*berm-.35*wheel;
        hollow+=.20*wheel*track+.06*wheel;
      }
      vec4 rubble=pixel<.05?cobbles(tile,2.6,(v.z>.5?.10+.22*loose+.10*track:.16)*(1.-.8*wheel),1.-smoothstep(.02,.05,pixel)):vec4(0.);
      stone=mix(stone,vec3(.30,.285,.262)*(.72+.75*rubble.w)*(.86+.28*hf),rubble.z*.9);
      tilt=mix(tilt,rubble.xy+.3*tilt,rubble.z);
      hs=max(hs,rubble.z*1.1);
      float over=v.z>.5?1.:junction?smoothstep(.25,.75,gravelMix+.6*(hs-.5)*close):smoothstep(-.018,.018,ballast-1.012+.10*(hs-.55)*close);
      if(graded&&v.z<=.5){
        // 风化边主要由几米长的破损和较小的石屑组成。随距离预滤，避免开车时碎边闪烁。
        float aa=clamp(.5*roadWidth,.008,.04);
        float broken=ballast-1.012+.105*(hs-.55)*close+.024*(aggregate.a-.5);
        over=smoothstep(-.031-aa,.035+aa,broken)*smoothstep(.949,.977,lat);
      }
      if(graded && lat>.91){
        // 车道、碎石肩和沟旁泥土按同一片地表的湿度和粒度渐变。
        float tuft=smoothstep(.035,.68,(lat-1.)*halfRoad+.42*(chips-.5)+.55*(earthMix-.45)+.16*(hs-.5)+.30*(repair-.5));
        vec3 soil=mix(vec3(.287,.278,.202),vec3(.282,.356,.181),smoothstep(.32,.64,earthMix));
        sward=tuft*over*grows;
        stone*=1.-.27*tuft*roadData.w;
        stone=mix(stone,soil*(.76+.39*hs+.11*aggregate.g),tuft*(.54+.44*aggregate.a)*grows);
      }
      over=max(over,smoothstep(.03,.95,terminal+.18*(chips-.5)+.14*(hs-.5)*close)*step(.001,terminal));
      c=mix(c,stone,over);
      porous=over;
      cavity=mix(cavity,sr.a,over);
      rough=mix(rough,.92,over);relief=mix(relief,hs,over);seal*=1.-over;
      Nd=normalize(mix(Nd,normalize(N+vec3(tilt.x,0.,-tilt.y)*1.1),over));
      damp=max(damp,exposed*wetness*wheel*over*smoothstep(.38,.71,shoulder)*.82);
    }
    // 桥面铺满至外墙。两侧封闭的混凝土边带截住砾肩，桥下不透光。
    if(deck>.5 && lat>.95){
      float d=(lat-1.)*halfRoad,aa=clamp(roadWidth*halfRoad,.01,.1);
      float border=smoothstep(.03-aa,.03+aa,d);
      float slot=1.-smoothstep(.016,.026+aa,abs(d-.065));
      vec3 side=vec3(.434,.424,.393)*(.89+.15*repair+.08*aggregate.g+.26*grain);
      c=mix(c,side*(1.-.46*slot),border);
      rough=mix(rough,.87,border);
      Nd=normalize(mix(Nd,N,.75*border));
    }
    // 水先灌满骨料的缝，石子尖最后没；补丁和灌缝带不吸水
    if(wetness>.001){
      float sink=.045*(.55-relief)*close;
      pools=smoothstep(.687-.141*downpour+dry-poolAA,.801-.135*downpour+dry+poolAA,hollow+sink);
      damp=max(damp,exposed*wetness*pools);
      damp*=1.-.35*seal;
    }
    c*=mix(1.,.56,damp)*mix(1.,.76,pools*exposed);
    c*=mix(1.,cavity,(.85-.6*pools)*(1.-smoothstep(.03,.2,pixel)));
    Nd=normalize(mix(Nd,N,max(pools,smoothstep(.04,.30,pixel))));
  }
  if(earth){
    // 外缘的碎石散进原地表：高的石子先露头，轮廓跟着石子走。
    float channel=clamp((v.z-4.55)/.38,0.,1.);
    float exposure=.036+.085*(shoulder-.5)+.072*(repair-.5)+.018*channel+.058*(1.-smoothstep(.78,.96,N.y));
    float reach=detailLevel<.5?460.:detailLevel<1.5?620.:800.;
    exposure*=1.-smoothstep(reach*.56,reach,dist);
    if(terminalLot || lat>exposure+.045 || dist>=reach)discard;
    vec2 uv=tile*.46+vec2(.073,-.049)*local.y;
    vec4 gravel,gr;gravel_(uv,gx*.46,gy*.46,gravel,gr);
    float h=gravel.a*2.-1.;
    vec4 rubble=pixel<.05?cobbles(tile,2.6,.10+.22*lat,1.-smoothstep(.02,.05,pixel)):vec4(0.);
    float reachSoil=exposure+.026*(chips-.5)+.022*(h-.5)*close+.012*(aggregate.a-.5)+.006*rubble.z;
    // 草尖插进碎土外沿，底下露出的是真实地表。细粒随纹理缩小趋于均值，远处仍保留连续轮廓。
    reachSoil+=.13*min(0.,grain)*grows;
    if(lat>reachSoil)discard;
    float quarry=texture2D(field,xy*.00039).a;
    vec3 warm=mix(mix(vec3(.96,.965,.98),vec3(1.04,1.01,.95),smoothstep(.25,.55,quarry)),vec3(1.05,.985,.935),smoothstep(.64,.82,quarry));
    c=gravel.rgb*warm*vec3(1.2,1.15,1.06)*(.86+.24*repair+.16*(shoulder-.5)+.12*lat);
    c=mix(c,vec3(.30,.285,.262)*(.72+.75*rubble.w)*(.86+.28*h),rubble.z*.9);
    float turf=smoothstep(.33,.65,earthMix+.13*lat+.16*(aggregate.a-.5));
    // 沟底仍是湿土，外沿的草根则逐渐盖过石子的暗隙。按米级噪声定过渡带，避免整段齐边。
    float edge=smoothstep(-.085,-.014,lat-reachSoil+.026*(chips-.5));
    vec3 vergeTone=mix(vec3(.31,.304,.20),vec3(.305,.391,.201),turf);
    // 陡坡外沿露出深色草根，沙地和裸岩则从砾肩渐变到玄武岩碎屑。
    vergeTone*=1.-clamp((.975-N.y)*7.,0.,.28);
    c*=1.-.36*edge*roadData.w;
    sward=mix(.28*(1.-.66*channel),.93,edge)*grows;
    porous=1.;
    c=mix(c,vergeTone*(.77+.25*h+.22*aggregate.g+.13*(chips-.5)),sward);
    vec2 tilt=mix((gr.rg-.5)*2.,rubble.xy,rubble.z);
    Nd=normalize(N+vec3(tilt.x,0.,-tilt.y)*(1.-smoothstep(.04,.30,pixel)));
    cavity=mix(gr.a,1.,rubble.z);rough=.93;relief=max(h,rubble.z);
    pools=channel*smoothstep(.35,.68,.55*repair+.45*shoulder)*smoothstep(.79,.98,N.y);
    damp=wetness*(.16+.80*pools);
    c*=(1.-.13*channel-.46*damp)*mix(1.,cavity,.8*(1.-sward)*(1.-smoothstep(.03,.2,pixel)));
    Nd=normalize(mix(Nd,vec3(0.,1.,0.),.68*sward));
  }
  // 地表温差上限为 0.8℃，超过 2℃ 时无法结冰。已积的雪和吹雪仍然单独保留。
  float cover_=0.,ice=0.;
  if(roadWx.y>0. || roadWx.w>=.03 || roadWx.x-.0065*local.y-1.5*deck<=2.){
    vec2 anchor=origin-vec2(500000.,400000.);
    bool loose_=v.z>.5&&v.z<1.5;
    vec4 rs=roadState(p,anchor,local.y,earth?1.1+lat*.2:lat,earth?.0:loose_?.45:1.,deck,1.-exposed,wheelGap);
    rs.w*=wear;
    ice=rs.y;
    // 雪先填骨料之间的缝，再盖住顶；冰让柏油变深、发亮。
    // 里程和横向坐标已经固定在路段上，浮动原点切换时雪纹不跟着移动。
    vec4 crust=vec4(.5);
    if(roadWx.y>0.)crust=texture2D(field,vec2(v.y*.26,q.x*.88));
    // 雪的边缘被轮胎压碎：石子尖先露出来，结块的地方留着
    float broken=(.5-mix(.5,relief,close))*.42+.34*(crust.r-.5)+.22*(aggregate.a-.5);
    cover_=smoothstep(.20,.52,rs.x+broken*(1.-.8*rs.x));
    vec3 packedSnow=mix(vec3(.66,.725,.78),vec3(.875,.895,.905),.35+.45*crust.a+.20*shoulder);
    packedSnow*=1.+.10*grain;
    c=mix(c,c*.50+vec3(.030,.044,.054),rs.y*.85);
    float side_=earth?1.2+lat*1.6:lat;
    float snowing=smoothstep(.02,.35,roadWx.y)*exposed;
    // 路基土坡也走这一段，否则只剩按气温撒的硬边雪斑，像撕碎的纸。
    if(snowing>0.&&(earth||(v.z<1.5&&v.z>=-.4))){
      if(side_>.9){
        // 铲雪推到路肩的雪垄和风吹的雪条：沿路拉长、起伏有阴影，低处露出碎石和枯草。
        vec2 along=vec2(v.y,side_*halfRoad*sign(q.x));
        vec4 d0=texture2D(field,along*vec2(.027,.13)),d1=texture2D(field,along*vec2(.115,.32)+.37);
        float berm=1.-smoothstep(.02,.2,abs(side_-1.16-.14*(d0.a-.5)));
        float heap=(d0.a-.5)*1.5+(d1.a-.5)*.9+.34*berm+(aggregate.b-.5)*.25*close;
        // 路边连成一片，只有低处零星露出碎石；过渡放宽，边缘不像撕开的纸。
        float snowy=smoothstep(-1.05,-.15,heap+(relief-.5)*.3+(aggregate.a-.5)*.25);
        float grassy=smoothstep(.42,.60,d1.b*.55+d0.g*.45)*smoothstep(1.12,1.4,side_);
        vec3 straw=vec3(.36,.285,.15)*(.55+.9*aggregate.b);
        c=mix(c,straw,grassy*.85*(1.-berm));
        float lip=smoothstep(.90,1.03,side_+.055*(chips-.5));
        // 街道靠路缘石有一道融雪沟，原有积雪够厚时仍能盖住柏油。
        cover_=max(cover_,.95*snowing*(v.z<0.?smoothstep(.90,1.,side_):1.));
        // 雪坡朝路和背路两面明暗不同：高度差当坡度
        float rise=texture2D(field,(along+vec2(0.,.18))*vec2(.115,.32)+.37).a-d1.a;
        vec3 outward=cross(dFdy(local),N)*dFdx(v.x)+cross(N,dFdx(local))*dFdy(v.x);
        Nd=normalize(mix(Nd,N-outward/max(length(outward),.000001)*rise*2.6,snowy*.85*lip));
        packedSnow*=mix(.91,mix(.87,1.06,smoothstep(-.15,.45,heap)),lip);
        packedSnow=mix(packedSnow,packedSnow*vec3(.72,.68,.62),(1.-smoothstep(1.0,1.2,side_))*smoothstep(.31,.69,d1.a)*.77*lip);
        cover_*=mix(1.,snowy,lip);
        // 草尖从雪里戳出来；路基往外雪色略沉，和两边田野接上。
        cover_*=1.-.55*grassy*(1.-berm)*smoothstep(.56,.78,aggregate.a+.3*(d1.g-.5));
        // 路基往外和田野雪色接近，和地表相交处不露出撕纸似的硬边。
        packedSnow*=mix(vec3(1.),vec3(.93,.935,.95)*(.92+.16*d1.g),smoothstep(1.14,1.55,side_+.24*(d1.a-.5)));
      }else{
        // 柏油上顺风向拖出的薄雪条，轮迹里压没了
        vec2 along=vec2(v.y,q.x+.15*(repair-.5)+.08*(shoulder-.5));
        float s0=texture2D(field,along*vec2(.024,.116)).a,s1=texture2D(field,along*vec2(.125,.41)+.61).a;
        float streak=smoothstep(.36,.74,s0*.65+s1*.45);
        float patch_=smoothstep(.3,.7,.60*repair+.40*shoulder);
        // 整条路压着一层白雪和冰，只有轮迹磨出深色，轮迹里还拖着细雪丝。
        float wheels=wear*(1.-smoothstep(.027,.108+.06*s1,wheelGap+.03*(s0-.5)+.038*(chips-.5)));
        float drift=smoothstep(.33,.70,.30*shoulder+.28*s1+.21*s0+.21*patch_+.10*(aggregate.a-.5));
        wheels*=(.86-.40*drift)*(1.-.23*smoothstep(38.,210.,dist));
        float packed_=clamp(.90+.07*streak+.07*patch_+.10*(aggregate.a-.5),0.,1.);
        cover_=max(cover_,mix(packed_,.10+.42*smoothstep(.55,.9,s1*.6+streak*.5),wheels*(.90+.10*patch_))*snowing);
        // 大雪封住柏油后，仍可从压实程度看出车辙。路口的交叉轮迹压低整片雪面的反光。
        float rut=(.38*rs.w+.62*wheels)*(.83-.39*drift+.27*(crust.r-.5));
        packedSnow=mix(packedSnow,vec3(.47,.52,.56),rut);
        packedSnow*=vec3(.875,.906,.947)+.10*(streak-.5)-.09*(1.-wear);
      }
      // 院落尽头没有贯通的车辙。压实的车道逐渐被与田野同色的新雪掩埋。
      if(terminal>0.){
        cover_=max(cover_,terminal*snowing);
        packedSnow=mix(packedSnow,vec3(.79,.835,.86)*(.85+.22*shoulder+.06*chips+.12*grain),terminal);
      }
    }
    c=mix(c,packedSnow,cover_);
    float blown=exposed*groundDrift(p,anchor,dist);
    c=mix(c,vec3(.83,.865,.885),blown*.72);cover_=max(cover_,blown*.72);Nd=normalize(mix(Nd,N,cover_*(side_>1.?.15:.8)));
  }
  if(v.z>1.5 && v.z<2.4){
    float alongWall=soffit?v.y:dot(xy,vec2(.69,.72));
    vec2 wall=soffit?tile:vec2(alongWall,local.y);
    vec4 form=texture2D(field,wall*vec2(.15,.043));
    float seam=1.-smoothstep(.0,.018+fwidth(alongWall)*.18,abs(fract(alongWall*.31)-.5));
    c=mix(vec3(.37,.375,.352),vec3(.53,.52,.476),form.r)*(.87+.22*form.a-.15*seam)*(soffit?.48:1.);
  }
  if(v.z>2.4 && v.z<2.5){
    // 承雪的混凝土翼墙：顺墙长分模板缝，穿墙螺栓孔只画到能分辨时。
    vec2 panel=v.yx;
    vec4 pour=texture2D(field,panel*vec2(.17,.065)+.23);
    vec4 pore=texture2D(field,panel*1.16+.38);
    vec2 uv=mod(panel+.16,vec2(1.8,.88));
    float lip=step(2.45,v.z);
    float scale=max(fwidth(v.y),fwidth(v.x));
    float lines=1.-smoothstep(.006,.018+scale*.68,min(abs(uv.x-.9),abs(uv.y-.44)));
    vec2 tie=abs(mod(panel+.16,vec2(.90,.88))-vec2(.45,.44));
    float pin=1.-smoothstep(.013,.022+scale*.4,length(tie-vec2(.19,.17)));
    float clear_=1.-smoothstep(.04,.17,scale);
    float rainmark=smoothstep(.57,.84,texture2D(field,panel*vec2(.65,.046)).a+.25*(pour.b-.5));
    float gray=.83+.20*pour.r+.14*(pore.g-.5)-.12*rainmark;
    gray-=clear_*(.14*lines+.31*pin)*(1.-lip);
    gray*=1.-.28*(1.-smoothstep(-.25,1.9,v.x))-.08*wetness;
    c=mix(vec3(.44,.45,.44),vec3(.60,.59,.56),lip)*gray;
    float cap_=lip*winter*smoothstep(.02,.35,roadWx.y)*smoothstep(.36,.82,N.y);
    cover_=cap_;c=mix(c,vec3(.78,.82,.85)*(.88+.18*pore.b),cap_);Nd=N;
  }
  if(v.z>2.5 && v.z<4.5)c=vec3(.16,.17,.18)+grain*.06;
  // 喷浆岩壁：细碎的凹凸和竖向渗水痕，墙脚是混凝土台。
  vec3 along_=vec3(0.),round_=N;
  if(tunnelWall){
    vec3 dpx=dFdx(local),dpy=dFdy(local),r1=cross(dpy,N),r2=cross(N,dpx);
    float det=dot(dpx,r1),sg=det<0.?-1.:1.;
    along_=sg*(dFdx(v.y)*r1+dFdy(v.y)*r2);
    along_/=max(length(along_),1e-9);
    // 断面是折线拼的拱，光照按圆顺的法线算，看不出一条条折面。
    float rise=clamp((v.x-2.)/2.92,0.,1.);
    vec2 inward=N.xz/max(length(N.xz),1e-4);
    round_=vec3(inward.x*sqrt(1.-rise*rise),-rise,inward.y*sqrt(1.-rise*rise));
    float cross_=dot(local.xz+fract(origin*.125)*8.,vec2(-along_.z,along_.x));
    vec2 q=vec2(v.y,v.x),top=vec2(v.y,cross_);
    float crown=smoothstep(3.7,4.6,v.x);
    // 喷浆混凝土：灰底上细碎的颗粒，零散的水渍和返白。
    float lumps=mix(texture2D(field,q*.31).a,texture2D(field,top*.31).a,crown);
    float grit=mix(texture2D(field,q*1.7+.37).b,texture2D(field,top*1.7+.37).b,crown);
    float fine_=mix(texture2D(field,q*.93+.11).r,texture2D(field,top*.93+.11).r,crown);
    float relief_=.25*lumps+.45*fine_+.30*grit;
    float damp_=mix(texture2D(field,q*vec2(.071,.13)+.6).r,texture2D(field,top*vec2(.071,.13)+.6).r,crown);
    float wet_=smoothstep(.56,.70,damp_+.22*(fine_-.5));
    float lime=smoothstep(.66,.82,texture2D(field,q*vec2(.19,.11)+.23).a+.3*(fine_-.5))*(1.-crown);
    c=mix(vec3(.325,.33,.33),vec3(.455,.455,.445),smoothstep(.22,.78,relief_))*(.93+.14*chips)*(1.-.24*wet_);
    c=mix(c,vec3(.55,.55,.53),lime*.18);
    vec3 slope=sg*(dFdx(relief_)*r1+dFdy(relief_)*r2);
    Nd=normalize(round_-slope*(.075/max(abs(det),1e-9))*(1.-smoothstep(30.,90.,dist)));
    if(v.x<.37&&abs(N.y)<.9){c=vec3(.40,.39,.36)*(.9+.2*chips);Nd=N;round_=N;}
  }
  if(v.z>3.5&&v.z<4.5){
    // 隧道口上面的草坡，冬天按同一个雪量变白，草尖零星戳出来。
    c=mix(vec3(.24,.255,.155),vec3(.415,.41,.28),repair)*(.78+.32*chips);
    float drift_=smoothstep(.02,.35,roadWx.y)*(1.-.75*smoothstep(.56,.74,aggregate.a+.35*(shoulder-.5)));
    cover_=max(cover_,drift_*winter);c=mix(c,vec3(.76,.80,.84)*(.92+.16*repair),drift_*winter);
  }
  if(v.z<-.5 || (v.z>-.4 && v.z<0. && lat>1.)){
    // 路缘石一米一块，步道是错缝的混凝土板
    bool face=N.y<.5;
    vec2 slab_=face?vec2(v.y,.5):vec2(v.y*.95+.5*mod(floor(lat*7.),2.),lat*7.);
    vec2 cut=(.5-abs(fract(slab_)-.5))/max(fwidth(slab_),vec2(.0005));
    float seam=face?1.-.28*(1.-smoothstep(.4,1.2,cut.x)):1.-.17*(1.-smoothstep(.4,1.3,min(cut.x,cut.y)));
    float cast_=hash(floor(slab_)+7.);
    vec3 pit=textureGrad(photoGround,vec3(face?vec2(v.y,local.y)*.9:tile*.9,11.),gx*.9,gy*.9).rgb;
    c=mix(vec3(.47,.465,.45),vec3(.57,.56,.53),.5*chips+.5*cast_)*(.72+.80*pit.g)*seam;
    Nd=N;
  }
  // 人行道上积雪，踩实处露一点灰；路缘石立面留着。
  if((v.z<-.5 && v.z>-5.) || (v.z>-.4 && v.z<0. && lat>1.)){
    float walk_=N.y<.5?0.:winter*smoothstep(.02,.35,roadWx.y)*(.80+.14*smoothstep(.15,.85,shoulder+.4*(repair-.5)));
    cover_=walk_;c=mix(c,vec3(.74,.78,.83)*(.98+.08*(aggregate.a-.5)+.04*grain),walk_);
  }
  float contactShadow=1.-carContact(local);
  // 持续降雪盖住了柏油，压实轮迹仍比两侧新雪少散射一部分天光和车灯光。
  float pressed=drivable&&!junction?tracks*cover_*flakes:0.;
  c*=(1.-contactShadow)*(1.-.085*pressed);
  float visibility=soffit?0.:castVisibility(local+N*(N.y<.5?.16:.03))*localSunlight(local);
  vec3 lampBase=c;moonDiffuse=max(0.,dot(N,moon.xyz));
  float diffuse=max(.05,dot(Nd,sun));
  diffuse=mix(diffuse,max(diffuse,(sun.y+.34)/1.34),sward);
  vec3 outdoor=illuminate(c,mix(diffuse,max(0.,(dot(N,sun)+.30)/1.30),cover_),visibility)+apronLight;
  // 压实的路面雪比野地的新雪灰一些，按路面本身的朝向打光。
  if(exposed>0. && cover_>0.)outdoor=mix(outdoor,snowLight(c*(.90+.06*terminal),outdoor,normalize(mix(N,Nd,.25)),visibility,1.),cover_);
  if(tunnel){
    // 顶灯按实际里程每 12 米一盏。洞口越远，外光越弱。
    float lampDistance=mod(v.y+6.,12.)-6.;
    vec3 fixedLight=vec3(.22,.224,.224),lit;
    if(tunnelFloor){
      fixedLight=vec3(.14,.14,.142)+vec3(.76,.74,.69)*exp(-lampDistance*lampDistance*.13);
      // 洞里路面照片纹理偏黄，按灰沥青压饱和。
      lit=mix(vec3(dot(c,vec3(.26,.56,.18))),c,.35)*fixedLight;
    }else{
      // 灯在洞顶中线上；洞壁法线朝里，水平分量指向中线。
      for(int i=-1;i<=1;i++){
        float dz=lampDistance+12.*float(i);
        vec3 to=-along_*dz+vec3(round_.x*3.9,4.8-v.x,round_.z*3.9);
        float d2=dot(to,to);
        fixedLight+=vec3(1.12,1.02,.85)*(.18+.82*max(0.,dot(Nd,to*inversesqrt(d2+.01))))/(1.+.085*d2);
      }
      lit=c*fixedLight;
      // 灯罩周围一圈暖光晕。
      lit+=vec3(.40,.34,.23)*exp(-lampDistance*lampDistance*.8-(4.98-v.x)*(4.98-v.x)*40.);
      // 墙上每 8 米一片反光片。
      float tag=(1.-smoothstep(.05,.05+fwidth(v.x),abs(v.x-.92)))*(1.-smoothstep(.09,.09+fwidth(v.y),abs(mod(v.y,8.)-4.)));
      lit=mix(lit,vec3(1.,.86,.52)*(.62+.38*exp(-dist*.02)),tag*(1.-smoothstep(150.,260.,dist)));
    }
    c=mix(outdoor,lit,cover);
  }else{
    c=outdoor;
    // 干柏油掠射时也反光：天边的亮度，加太阳在粗糙面上拉开的一片。
    if((drivable||earth)&&daylight>.01){
      vec3 glossN=normalize(mix(N,Nd,.48));
      float nv=clamp(dot(glossN,V),0.,1.),g=1.-nv,g5=g*g;g5*=g5*g;
      vec3 H=normalize(V+sun);float nh=max(0.,dot(glossN,H)),vh=1.-max(0.,dot(V,H)),f5=vh*vh;f5*=f5*vh;
      float a2=rough*rough;a2*=a2;float k=nh*nh*(a2-1.)+1.;
      float lobe=.08*a2/(k*k)*(.04+.96*f5)/max(.25,nv+.35*max(0.,sun.y))*step(0.,sun.y);
      float gloss_=(1.-damp)*(1.-cover_)*(1.-.55*smoothstep(.86,.92,rough))*cavity;
      float skySheen=(.048+.113*tracks+.055*seal)*g5+.057*g*g*tracks;
      c=mix(c,horizonColor(reflect(-V,N))*.81,skySheen*gloss_*(1.-contactShadow));
      c+=mix(vec3(1.02,.98,.86),vec3(1.23,.87,.53),gold)*(1.-.85*cloud)*visibility*daylight*min(lobe,.38)*gloss_*(1.-contactShadow);
    }
  }
  vec3 extra=vec3(0.);float glaze=ice*(1.-cover_);damp=max(damp*(1.-winter)*(1.-cover_),glaze*.95);
  if(((v.z>=-.4 && v.z<1.5) || (earth && pools>.12)) && damp>.001){
    vec3 camber=graded||earth?vec3(0.):.024*clamp(v.x,-1.,1.)*across;
    vec3 wetN=normalize(N+(1.-pools)*(camber+vec3(aggregate.r-.5,0.,aggregate.a-.5)*(.10-.06*film)+(Nd-N)*(.24-.14*film)));
    float near=(1.-smoothstep(10.,26.,dist))*(1.-smoothstep(.006,.02,fwidth(local.x)+fwidth(local.z)));
    if(rain>.02&&near>.01){
      vec2 tilt=rippleTilt(tile,seconds)*near*smoothstep(0.,.5,rain)*mix(.22,1.,pools);
      wetN=normalize(wetN+vec3(tilt.x,0.,-tilt.y));
    }
    vec3 R=reflect(-V,wetN);
    float grazing=1.-clamp(dot(V,wetN),0.,1.),fres=.04+.96*grazing*grazing*grazing*grazing*grazing;
    float ridge=texture2D(carHorizon,vec2(atan(R.z,R.x)/6.2831853+.5,.5)).r;
    float skyVisible=smoothstep(ridge-.016,ridge+.032,asin(clamp(R.y,-1.,1.)));
    vec3 reflected=vec3(.16,.18,.15)*(.14+.86*daylight);
    if(skyVisible>0. || daylight<.999)reflected=mix(reflected,skyColor(R,visibility),skyVisible);
    if(roadMirrorOn>.5){
      vec4 q=roadMatrix*vec4(local,1.);
      vec2 uv=q.xy/q.w*.5+.5,bend=(viewMatrix*vec4(wetN-N,0.)).xy*(.008+.026*downpour);
      float off=abs(dot(roadPlane,vec4(local,1.)));
      float fit=(1.-smoothstep(.22,1.5,off))*(1.-smoothstep(90.,190.,dist))*step(0.,q.w);
      vec2 border=smoothstep(vec2(0.),vec2(.05),min(uv,1.-uv));
      fit*=border.x*border.y;
      if(fit>.004){
        vec4 clear=textureLod(roadMirror,uv+bend,.7*(1.-pools));
        vec4 soft=vec4(0.);
        if(pools<.98)for(int i=0;i<4;i++)soft+=.25*textureLod(roadMirror,uv+bend+vec2(0.,(float(i)-1.5)*.034),2.6);
        vec4 seen=mix(soft,clear,pools);
        reflected=reflected*(1.-seen.a*fit)+reflectedColor(seen)*fit;
      }
    }
    float gloss=mix(mix(.018+.11*film,.245+.51*film,downpour),mix(.68,.92,downpour),pools)*wetness*exposed;
    // 松散砾肩没有连片的水膜，仅低洼处保留清晰倒影。
    gloss*=1.-porous*(.82-.65*pools);
    gloss=max(gloss*(1.-winter)*(1.-cover_),glaze*.46);
    c=mix(c,reflected,gloss*min(1.,fres*(1.+.45*downpour))*(1.-contactShadow));
    if(wetLamp[0].w>0.){
      float alpha=mix(.30-.10*film,.085+.05*downpour,pools);
      vec3 lampN=normalize(N+(wetN-N)*.45);
      extra+=lampGlint(local,lampN,V,alpha)*gloss*(.62+.9*chips*(1.-pools));
    }
  }
  vec3 lampN=normalize(Nd+vec3(aggregate.r-.5,0.,aggregate.a-.5)*.06);
  // 原石骨料的明暗不会照透积雪。强灯下保留车辙和压实雪纹，避免硬亮的蜂窝斑。
  float scatter=mix(.94+.10*chips+.12*(aggregate.a-.5),.79+.07*(aggregate.a-.5),cover_);
  // 松散的路基有一小部分掠射光经碎石反射到背光坡，与沟外地表的受光相接。
  vec3 incident=headLight(local,lampN,max(earth?.08:0.,exposed*winter*.18));
  extra+=toScene(lampBase*scatter)*incident*mix(1.,.35,cover)*(1.-.58*damp);
  // 标线玻璃微珠将部分前灯光送回驾驶方向。积水削弱回光，雪盖住时只保留雪自身的散射。
  if(retro>.005&&headK.x>.01&&cover_<.95&&dist<115.){
    vec3 delta=local-headP;
    float beam=min(1.,beamLobe(delta*inversesqrt(.01+dot(delta,delta)))*2.7);
    float range=1.-smoothstep(30.,115.,dist);
    extra+=vec3(1.,.945,.845)*retro*beam*range*(.148-.061*damp)*(1.-cover_)*(1.-contactShadow);
  }
  if(cover_>.2){vec3 HL=normalize(headP-local);extra+=cover_*(vec3(1.,.93,.80)*iceSparkle(local,V,N,HL,dist)*min(1.,beamLobe(-HL)*2.)*step(.01,headK.x)+(daylight+moon.w*.5)*iceSparkle(local,V,N,keyDir,dist))*.8;}
  if(abs(v.z)<1.5 || earth)c=fordWater(c,local,V);
  c=haze(c,-V,dist*(1.-cover),local.y);
  gl_FragColor=vec4(finishColor(c,extra*airTransmit),1.);
}`;
