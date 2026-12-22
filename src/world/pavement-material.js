import { fordGLSL } from './ford.js';
import { localSunlightGLSL } from './sunlight.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { roadStateGLSL, snowGLSL } from './road-state.js';
import { roadCarsGLSL } from './road-cars.js';

// 路面片元。roadData = 横向（半幅为 1）、里程米、材料号：
// 0 柏油，.3 无标线，-.25 街道，1 砂石，1.25 高地 F 路，4.55–4.93 路基边坡；负两档以下是带横断面的同号路面。
export const pavementGLSL = airGLSL +
localSunlightGLSL +
shadowGLSL +
roadStateGLSL + snowGLSL +
fordGLSL +
roadCarsGLSL +
`uniform vec3 keyDir;uniform highp sampler2DArray photoResponse;varying vec3 roadData;varying vec3 local;uniform vec3 car;uniform vec2 driveWater;uniform sampler2D carHorizon;uniform vec2 forward,origin,axle;uniform float routeAt,routeSpeed,lapLength,carVisible;
uniform sampler2D roadMirror;uniform mat4 roadMatrix;uniform vec4 roadPlane;uniform float roadMirrorOn;
float soft(vec2 q){return texture2D(field,q/32.).a;}
vec2 rippleTilt(vec2 pos,float t){
  vec2 sum=vec2(0.);
  for(int layer=0;layer<2;layer++){
    vec2 q=pos*(layer==0?3.3:4.4)+float(layer)*7.31,c=floor(q),f=q-c;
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
vec4 cobbles(vec2 p,float share,float reach){
  vec2 g=p*2.6+mod(origin*2.6,4096.),cell=floor(g),f=fract(g);
  float a=hash(cell),b=hash(cell+71.3);
  if(a>share)return vec4(0.);
  float r=(.07+.17*b*b);
  vec2 d=f-(r+(1.-2.*r)*vec2(fract(a*91.7),fract(b*57.1)));
  float turn_=b*6.283;d=mat2(cos(turn_),-sin(turn_),sin(turn_),cos(turn_))*d*vec2(1.,1.25+.5*fract(a*13.));
  float m=max(abs(d.x)+.42*abs(d.y),abs(d.y)+.3*abs(d.x))/r;
  return vec4(d/r*.9,(1.-smoothstep(.86,1.06,m))*reach,b);
}
void main(){
  vec3 v=roadData;
  bool graded=v.z< -1.5, earth=v.z>4.5 && v.z<=5.;
  if(graded)v.z=max(0.,-2.-v.z);
  bool junctionCenter=v.z>=-.391 && v.z<=-.309;
  bool junction=junctionCenter || (v.z>=-.181 && v.z<=-.099);
  float looseJunction=junction?clamp((v.z+(junctionCenter?.39:.18))/.08,0.,1.):0.;
  float lat=junction?min(.88,abs(v.x)):abs(v.x),dist=length(cameraPosition-local);
  vec2 xy=vec2(local.x,-local.z)+origin;vec2 p=vec2(local.x,-local.z);
  vec4 aggregate=texture2D(field,p*.51+fract(origin*.51));
  float grain=aggregate.b-.5;
  vec2 gx=dFdx(p),gy=dFdy(p);float pixel=max(length(gx),length(gy)),close=1.-smoothstep(.010,.045,pixel);
  float chips=texture2D(field,p*.125+fract(origin*.125)+aggregate.ra*.014).g;
  float repair=texture2D(field,xy*.008).r;
  float shoulder=texture2D(field,p*.034+fract(origin*.034)).r;
  float verge=1.141+.13*(shoulder-.5)+.065*(chips-.5);
  if(!graded && v.z>=0. && v.z<1.5 && lat>verge+.095*(aggregate.a-.48))discard;
  float tracks=1.-smoothstep(.048,.171,min(abs(lat-.29),abs(lat-.73)));
  bool drivable=v.z>=-.4 && v.z<1.5;
  vec2 q=vec2(v.x*3.3,v.y);
  vec2 wetUV=vec2(v.x*3.3,v.y);
  float downpour=smoothstep(.08,.62,rain);
  float hollow=.45;
  if(wetness>.001)hollow=.45*soft(wetUV*vec2(.53,.10))+.31*soft(wetUV*vec2(.25,.037)+11.)+.24*soft(wetUV*vec2(1.85,.42)+3.);
  hollow+=.066*(smoothstep(.08,.98,lat)-.5)+.05*tracks-.04*tracks*downpour;
  vec3 V=normalize(cameraPosition-local),N=cross(dFdx(local),dFdy(local)),across=vec3(0.);
  // 退化的细三角没有法线；立着的路缘石朝向镜头一侧，不能按上下翻
  N=dot(N,N)>1e-18?normalize(N):vec3(0.,1.,0.);
  if(drivable){
    across=cross(dFdy(local),N)*dFdx(v.x)+cross(N,dFdx(local))*dFdy(v.x);
    across/=max(length(across),.000001);
  }
  if(abs(N.y)<.3?dot(N,V)<0.:N.y<0.)N=-N;
  // 积水随实际向外的横坡流向低侧。路冠和排水通畅的斜砾面仍保留干燥骨料。
  if(graded && wetness>.001){
    float runoff=smoothstep(.002,.052,-across.y*sign(v.x));
    hollow+=mix(-.052,.115,runoff)*smoothstep(.34,.94,lat)-.055*(1.-smoothstep(.06,.35,lat));
  }
  float poolAA=min(.13,.52*fwidth(hollow)),dry=.17*(1.-wetness);
  hollow+=.022*(chips-.5);
  float pools=smoothstep(.687-.141*downpour+dry-poolAA,.801-.135*downpour+dry+poolAA,hollow)*step(.001,wetness);
  float film=smoothstep(.42-.09*downpour,.73-.12*downpour,hollow)*mix(.5,1.,downpour);
  bool tunnelFloor=v.z>.42 && v.z<.46;
  bool tunnelWall=v.z>2.9 && v.z<3.1;
  bool tunnel=tunnelFloor||tunnelWall;
  float cover=tunnel?smoothstep(0.,1.,1.-100.*(v.z-(tunnelFloor?.44:3.))):0.;
  float exposed=tunnelFloor?0.:1.;
  float damp=exposed*wetness*max(pools,mix(.08+.67*film,.48+.52*film,downpour));
  vec3 c=vec3(.30),Nd=N;
  float relief=.5,cavity=1.,rough=.85,seal=0.;
  if(v.z<1.5){
    vec2 uvA=p*.62+fract(origin*.62),uvB=p*.46+fract(origin*.46);
    float ballast=v.z>.5?1.:lat+.050*(shoulder-.5)+.022*(chips-.5);
    float gravelMix=v.z>.5?1.:0.;
    if(junction)gravelMix=looseJunction+.09*(shoulder-.5);
    vec4 tar=vec4(.33,.33,.33,.75),answer=vec4(.5,.5,.8,1.);
    if(v.z<=.5 && ballast<1.09){
      tar=textureGrad(photoGround,vec3(uvA,11.),gx*.62,gy*.62);
      answer=textureGrad(photoResponse,vec3(uvA,4.),gx*.62,gy*.62);
    }
    float h=tar.a*2.-1.;
    // 轮迹里的骨料被磨平、泛出沥青，两轮之间滴油；轮迹外还留着松散的浅色石屑。
    float polish=tracks*(.45+.55*smoothstep(.30,.62,repair+.2*(shoulder-.5)));
    float drip=(1.-smoothstep(.03,.15,abs(lat-.51)))*smoothstep(.35,.7,.5*repair+.5*soft(vec2(q.x*2.,q.y*.35)));
    vec3 asphalt=tar.rgb*(.95+.24*repair+.10*(shoulder-.5))+.10*(h-.5)*close;
    // 两条车道分两次摊铺，深浅略有不同
    float lane=hash(vec2(floor(q.y/170.+.05*shoulder),step(.17,q.x)));
    asphalt*=(1.-.24*polish-.11*drip)*(.95+.10*lane);
    asphalt=mix(asphalt,vec3(dot(asphalt,vec3(.333)))*vec3(1.02,1.,.97),.4);
    cavity=mix(answer.a,1.,.35*polish);
    float flatten_=1.-.45*polish;
    // 摊铺缝、横向温度裂缝和灌缝的沥青带
    float aaq=max(.004,.7*pixel);
    float bend=.5*(shoulder-.5)+.16*(chips-.5);
    float line=abs(q.x-.17-.16*(shoulder-.5)-.02*(chips-.5));
    float joint=(1.-smoothstep(.003,.009+aaq,line))*min(1.,.013/aaq)*smoothstep(.42,.56,.5*shoulder+.5*repair);
    float slab=floor(q.y/19.+.8*bend/19.),pick=hash(vec2(slab,5.));
    float across_=abs(q.y+1.1*bend+.10*sin(q.x*2.3+pick*40.)-(slab+.3+.4*pick)*19.);
    float crack=step(pick,.42)*(1.-smoothstep(.006,.014+aaq,across_))*min(1.,.02/aaq);
    float band=step(pick,.09)*(1.-smoothstep(.045,.060+aaq,across_+.03*(h-.5)));
    // 轮迹里的龟裂借用熔岩块的缝图
    float crazed=(1.-smoothstep(.03,.17,chips))*smoothstep(.60,.76,repair+.22*tracks-.1*lat)*close;
    vec3 fix=patchwork(q);
    float fd=fix.x+.05*(chips-.5);
    float inside=fix.z*(1.-smoothstep(-aaq,aaq+.01,fd)),rim=fix.z*(1.-smoothstep(.025,.04+aaq,abs(fd)))*min(1.,.05/aaq);
    asphalt*=1.+inside*(fix.y>0.?.10:-.16);
    joint*=1.-inside;crack*=1.-inside;crazed*=1.-inside;band*=1.-inside;
    asphalt*=1.-.55*max(joint,max(crack,.62*crazed));
    seal=max(band,.8*rim);
    asphalt=mix(asphalt,vec3(.150,.150,.152)+.03*(h-.5),seal*.80);
    flatten_*=1.-.7*seal;
    Nd=normalize(N+vec3(answer.r-.5,0.,.5-answer.g)*2.*flatten_);
    rough=mix(answer.b-.10*polish,.42,seal);
    relief=h;
    // 标线涂在骨料顶上：磨损从石子尖开始，车轮压过的地方先露底。
    if((v.z>=0. && v.z<.5)||junctionCenter){
      float aa=max(.001,fwidth(v.x)*.55);
      float ragged=(aggregate.b-.5)*.006+(h-.5)*.010*close;
      float center=1.-smoothstep(.015-aa,.015+aa,lat+ragged);
      float dy=max(.03,fwidth(v.y));
      float dash=1.-smoothstep(1.55-dy,1.55+dy,abs(mod(v.y+4.5,9.)-4.5)+.08*(h-.5)*close);
      float edge=1.-smoothstep(.014-aa,.014+aa,abs(lat-.93)+ragged);
      float worn=.16+.34*smoothstep(.35,.85,repair)+.20*smoothstep(.45,.75,aggregate.r)+.25*tracks;
      float coat=mix(1.-.55*worn,1.-smoothstep(1.02-worn,1.30-worn,h),close);
      coat*=(1.-.75*max(crack,joint))*(1.-inside*.9)*(1.-.20*damp);
      float paint=max(center*dash*float(v.z<.2),edge*float(!junction)*.94)*coat;
      asphalt=mix(asphalt,vec3(.80,.80,.77)*(.88+.18*h-.10*aggregate.a),paint*.93);
      Nd=normalize(mix(Nd,N,.6*paint));rough=mix(rough,.55,paint);
    }
    c=asphalt;
    // 碎石层：路缘外的砾肩，或整条砂石路。按高度咬合，石子先压上柏油边。
    if(ballast>.90 || gravelMix>.03){
      float track=v.z>1.2?1.:0.;
      float drift=(repair-.5)*.16+(shoulder-.5)*.13;
      float wd=abs(abs(v.x+drift)-.30),wd2=abs(abs(v.x+.63*drift)-.72);
      if(track>.5){wd=abs(abs(v.x+.5*drift)-.42);wd2=9.;}
      float wheelDist=min(wd,wd2);
      float wheel=(1.-smoothstep(.04,.17+.08*shoulder,wheelDist))*(.35+.65*smoothstep(.28,.62,.45*repair+.36*shoulder+.19*chips));
      if(junction)wheel*=.35*looseJunction;
      if(v.z<=.5)wheel=0.;
      float loose=v.z<=.5?.9:clamp(.62*smoothstep(.02,.24,wheelDist)+.55*(shoulder-.42)+.30*(repair-.5)+.25*track+.12,0.,1.);
      vec4 fineC=textureGrad(photoGround,vec3(uvB,13.),gx*.46,gy*.46),fineR=textureGrad(photoResponse,vec3(uvB,9.),gx*.46,gy*.46);
      vec2 uvC=mat2(.8,.6,-.6,.8)*p*.52+fract(mat2(.8,.6,-.6,.8)*origin*.52);
      mat2 back=mat2(.8,-.6,.6,.8);
      vec4 bigC=textureGrad(photoGround,vec3(uvC,14.),mat2(.8,.6,-.6,.8)*gx*.52,mat2(.8,.6,-.6,.8)*gy*.52),
        bigR=textureGrad(photoResponse,vec3(uvC,10.),mat2(.8,.6,-.6,.8)*gx*.52,mat2(.8,.6,-.6,.8)*gy*.52);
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
      vec3 flow=cross(dFdy(local),N)*dFdx(v.y)+cross(N,dFdx(local))*dFdy(v.y);flow/=max(length(flow),.000001);
      if(v.z>.5){
        // 搓板：半米多一道，只在颠出来的路段；车辙压出浅槽
        float phase=v.y*10.6+aggregate.r*1.7+v.x*(1.+1.6*repair);
        float ripple=(1.-smoothstep(.5,2.2,fwidth(phase)))*smoothstep(.46,.68,repair+.18*(shoulder-.5))*(.30+.70*wheel)*(1.-.6*track);
        
        tilt-=vec2(flow.x,-flow.z)*.20*ripple*cos(phase);
        stone*=1.+.10*ripple*sin(phase);
        float berm=(smoothstep(.05,.13,wheelDist)-smoothstep(.13,.26,wheelDist));
        stone*=1.+.07*berm-.10*track*wheel;
        hs+=.12*berm-.35*wheel;
        hollow+=.20*wheel*track+.06*wheel;
      }
      vec4 rubble=pixel<.05?cobbles(p,(v.z>.5?.10+.22*loose+.10*track:.16)*(1.-.8*wheel),1.-smoothstep(.02,.05,pixel)):vec4(0.);
      stone=mix(stone,vec3(.30,.285,.262)*(.72+.75*rubble.w)*(.86+.28*hf),rubble.z*.9);
      tilt=mix(tilt,rubble.xy+.3*tilt,rubble.z);
      hs=max(hs,rubble.z*1.1);
      float over=v.z>.5?1.:junction?smoothstep(.25,.75,gravelMix+.6*(hs-.5)*close):smoothstep(-.018,.018,ballast-1.012+.10*(hs-.55)*close);
      c=mix(c,stone,over);
      cavity=mix(cavity,sr.a,over);
      rough=mix(rough,.92,over);relief=mix(relief,hs,over);seal*=1.-over;
      Nd=normalize(mix(Nd,normalize(N+vec3(tilt.x,0.,-tilt.y)*1.1),over));
      damp=max(damp,exposed*wetness*wheel*over*smoothstep(.38,.71,shoulder)*.82);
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
    float exposure=.30+.30*shoulder+.23*repair+.17*channel+.27*(1.-smoothstep(.82,.985,N.y));
    float reach=detailLevel<.5?460.:detailLevel<1.5?620.:800.;
    exposure*=1.-smoothstep(reach*.56,reach,dist);
    if(dist>=reach)discard;
    vec2 uv=p*.46+fract(origin*.46)+vec2(.073,-.049)*local.y;
    vec4 gravel=textureGrad(photoGround,vec3(uv,14.),gx*.46,gy*.46),gr=textureGrad(photoResponse,vec3(uv,10.),gx*.46,gy*.46);
    float h=gravel.a*2.-1.;
    vec4 rubble=pixel<.05?cobbles(p,.10+.22*lat,1.-smoothstep(.02,.05,pixel)):vec4(0.);
    if(lat>exposure+.21*(chips-.5)+.34*(h-.5)*close+.09*(aggregate.a-.5)+.16*rubble.z)discard;
    float quarry=texture2D(field,xy*.00039).a;
    vec3 warm=mix(mix(vec3(.96,.965,.98),vec3(1.04,1.01,.95),smoothstep(.25,.55,quarry)),vec3(1.05,.985,.935),smoothstep(.64,.82,quarry));
    c=gravel.rgb*warm*(.86+.24*repair+.16*(shoulder-.5)+.12*lat);
    c=mix(c,vec3(.30,.285,.262)*(.72+.75*rubble.w)*(.86+.28*h),rubble.z*.9);
    vec2 tilt=mix((gr.rg-.5)*2.,rubble.xy,rubble.z);
    Nd=normalize(N+vec3(tilt.x,0.,-tilt.y)*(1.-smoothstep(.04,.30,pixel)));
    cavity=mix(gr.a,1.,rubble.z);rough=.93;relief=max(h,rubble.z);
    pools=channel*smoothstep(.35,.68,.55*repair+.45*shoulder)*smoothstep(.79,.98,N.y);
    damp=wetness*(.16+.80*pools);
    c*=(1.-.13*channel-.46*damp)*mix(1.,cavity,.8*(1.-smoothstep(.03,.2,pixel)));
  }
  vec2 anchor=origin-vec2(500000.,400000.);
  bool loose_=v.z>.5&&v.z<1.5;
  vec4 rs=roadState(p,anchor,local.y,earth?1.1+lat*.2:lat,earth?.0:loose_?.45:1.,0.,1.-exposed);
  // 雪先填骨料之间的缝，再盖住顶；冰让柏油变深、发亮。
      vec4 crust=vec4(.5);if(roadWx.y>0.)crust=texture2D(field,vec2(v.y*.117,v.x*5.2)+fract(anchor.x*.01));
  // 雪的边缘被轮胎压碎：石子尖先露出来，结块的地方留着
  float broken=(.5-mix(.5,relief,close))*.42+.34*(crust.r-.5)+.22*(aggregate.a-.5);
  float cover_=smoothstep(.20,.52,rs.x+broken*(1.-.8*rs.x));
  vec3 packed=mix(vec3(.66,.725,.78),vec3(.875,.895,.905),.35+.45*crust.a+.20*shoulder);
  packed=mix(packed,vec3(.50,.52,.535),clamp(rs.w,0.,1.)*(earth?0.:.55)*(.6+.8*crust.r));
  packed*=1.+.10*grain;
  c=mix(c,c*.50+vec3(.030,.044,.054),rs.y*.85);
  c=mix(c,packed,cover_);
  float blown=exposed*groundDrift(p,anchor,dist);
  c=mix(c,vec3(.83,.865,.885),blown*.72);cover_=max(cover_,blown*.72);Nd=normalize(mix(Nd,N,cover_*.8));
  if(v.z>1.5 && v.z<4.5){
    float alongWall=dot(xy,vec2(.69,.72));
    vec2 wall=vec2(alongWall,local.y);
    vec4 form=texture2D(field,wall*vec2(.15,.043));
    float seam=1.-smoothstep(.0,.018+fwidth(alongWall)*.18,abs(fract(alongWall*.31)-.5));
    c=mix(vec3(.37,.375,.352),vec3(.53,.52,.476),form.r)*(.87+.22*form.a-.15*seam);
  }
  if(v.z>2.5 && v.z<4.5)c=vec3(.16,.17,.18)+grain*.06;
  if(v.z>3.5&&v.z<4.5)c=mix(vec3(.24,.255,.155),vec3(.415,.41,.28),repair)*(.78+.32*chips);
  if(v.z<-.5 || (v.z>-.4 && v.z<0. && lat>1.)){
    // 路缘石一米一块，步道是错缝的混凝土板
    bool face=N.y<.5;
    vec2 slab_=face?vec2(v.y,.5):vec2(v.y*.95+.5*mod(floor(lat*7.),2.),lat*7.);
    vec2 cut=(.5-abs(fract(slab_)-.5))/max(fwidth(slab_),vec2(.0005));
    float seam=face?1.-.28*(1.-smoothstep(.4,1.2,cut.x)):1.-.17*(1.-smoothstep(.4,1.3,min(cut.x,cut.y)));
    float cast_=hash(floor(slab_)+7.);
    vec3 pit=textureGrad(photoGround,vec3(face?vec2(v.y,local.y)*.9:p*.9+fract(origin*.9),11.),gx*.9,gy*.9).rgb;
    c=mix(vec3(.47,.465,.45),vec3(.57,.56,.53),.5*chips+.5*cast_)*(.72+.80*pit.g)*seam;
    Nd=N;
  }
  if(abs(v.z)>5.){
    float ahead=v.y-routeAt;
    if(lapLength>0.)ahead=mod(ahead,lapLength);
    float vehicleDistance=length(local.xz-car.xz);
    if(ahead<0. || ahead>110. || vehicleDistance<15.)discard;
    float scale=clamp(.54+dist*.009,.55,1.40);
    float x=abs(v.x)/scale;
    float stripe=mod(v.y+x*.95*scale,8.)/scale;
    float fade=smoothstep(15.,26.,vehicleDistance);
    if(x>.98 || stripe>1.25 || fade<fract(dot(gl_FragCoord.xy,vec2(.7548777,.5698403))))discard;
    // 小数部分是这里的建议车速（百米每秒），超过 1 m/s 起变橙，7 m/s 全红。
    float over=routeSpeed-fract(abs(v.z))*100.;
    vec3 tint=mix(mix(vec3(.16,.49,.93),vec3(.96,.55,.10),smoothstep(1.,3.5,over)),vec3(.86,.09,.05),smoothstep(3.5,7.,over));
    gl_FragColor=vec4(emitColor(tint),1.);return;
  }
  vec2 rel=vec2(local.x-car.x,car.z-local.z);
  float along=dot(rel,forward),side=dot(rel,vec2(forward.y,-forward.x));
  float contactShadow=1.-carContact(local);
  c*=1.-contactShadow;
  float visibility=castVisibility(local+N*(N.y<.5?.16:.03))*localSunlight(local);
  vec3 lampBase=c;moonDiffuse=max(0.,dot(N,moon.xyz));
  vec3 outdoor=illuminate(c,mix(max(.05,dot(Nd,sun)),max(0.,(dot(N,sun)+.30)/1.30),cover_),visibility);
  if(tunnel){
    // 顶灯按实际里程每 24 米一盏。洞口越远，外光越弱，灯池的照度仍然保留。
    float lampDistance=mod(v.y+12.,24.)-12.;
    float pool=exp(-lampDistance*lampDistance*.039);
    vec3 fixedLight=vec3(.065,.073,.09)+vec3(.26,.216,.162)*pool;
    c=mix(outdoor,c*fixedLight,cover);
  }else{
    c=outdoor;
    // 干柏油掠射时也反光：天边的亮度，加太阳在粗糙面上拉开的一片。
    if((drivable||earth)&&daylight>.01){
      float nv=clamp(dot(Nd,V),0.,1.),g=1.-nv,g5=g*g;g5*=g5*g;
      vec3 H=normalize(V+sun);float nh=max(0.,dot(Nd,H)),vh=1.-max(0.,dot(V,H)),f5=vh*vh;f5*=f5*vh;
      float a2=rough*rough;a2*=a2;float k=nh*nh*(a2-1.)+1.;
      float lobe=.08*a2/(k*k)*(.04+.96*f5)/max(.25,nv+.35*max(0.,sun.y))*step(0.,sun.y);
      float gloss_=(1.-damp)*(1.-cover_)*(1.-.55*smoothstep(.86,.92,rough))*cavity;
      c=mix(c,horizonColor(reflect(-V,N))*.80,.17*g5*gloss_);
      c+=mix(vec3(1.02,.98,.86),vec3(1.23,.87,.53),gold)*(1.-.85*cloud)*visibility*daylight*min(lobe,.55)*gloss_*(1.-contactShadow);
    }
  }
  vec3 extra=vec3(0.);float glaze=rs.y*(1.-cover_);damp=max(damp*(1.-winter)*(1.-cover_),glaze*.95);
  if(((v.z>=-.4 && v.z<1.5) || (earth && pools>.12)) && damp>.001){
    vec3 camber=graded||earth?vec3(0.):.024*clamp(v.x,-1.,1.)*across;
    vec3 wetN=normalize(N+(1.-pools)*(camber+vec3(aggregate.r-.5,0.,aggregate.a-.5)*(.10-.06*film)+(Nd-N)*(.24-.14*film)));
    float near=(1.-smoothstep(10.,26.,dist))*(1.-smoothstep(.006,.02,fwidth(local.x)+fwidth(local.z)));
    if(rain>.02&&near>.01){
      vec2 tilt=rippleTilt(p+mod(origin,4096.),seconds)*near*smoothstep(0.,.5,rain)*mix(.22,1.,pools);
      wetN=normalize(wetN+vec3(tilt.x,0.,-tilt.y));
    }
    vec3 R=reflect(-V,wetN);
    float grazing=1.-clamp(dot(V,wetN),0.,1.),fres=.04+.96*grazing*grazing*grazing*grazing*grazing;
    float ridge=texture2D(carHorizon,vec2(atan(R.z,R.x)/6.2831853+.5,.5)).r;
    float skyVisible=smoothstep(ridge-.016,ridge+.032,asin(clamp(R.y,-1.,1.)));
    vec3 reflected=mix(vec3(.16,.18,.15)*(.14+.86*daylight),skyColor(R,visibility),skyVisible);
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
        vec4 seen=mix(soft,clear,pools);if(linearOutput>.5)seen.rgb=toDisplay(seen.rgb);seen*=fit;
        reflected=reflected*(1.-seen.a)+seen.rgb;
      }
    }
    float gloss=mix(mix(.018+.11*film,.245+.51*film,downpour),mix(.68,.92,downpour),pools)*wetness*exposed;
    gloss=max(gloss*(1.-winter)*(1.-cover_),glaze*.46);
    c=mix(c,reflected,gloss*min(1.,fres*(1.+.45*downpour))*(1.-contactShadow));
    if(wetLamp[0].w>0.){
      float alpha=mix(.30-.10*film,.085+.05*downpour,pools);
      vec3 lampN=normalize(N+(wetN-N)*.45);
      extra+=lampGlint(local,lampN,V,alpha)*gloss*(.62+.9*chips*(1.-pools));
    }
  }
  vec3 lampN=normalize(Nd+vec3(aggregate.r-.5,0.,aggregate.a-.5)*.06);
  extra+=toScene(lampBase*(.8+.5*chips))*headLight(local,lampN,exposed*winter*.18)*mix(1.,.8,cover)*(1.-.58*damp);
  if(cover_>.2){vec3 HL=normalize(headP-local);extra+=cover_*(vec3(1.,.93,.80)*iceSparkle(local,V,N,HL,dist)*min(1.,beamLobe(-HL)*2.)*step(.01,headK.x)+(daylight+moon.w*.5)*iceSparkle(local,V,N,keyDir,dist))*.8;}
  if(abs(v.z)<1.5 || earth)c=fordWater(c,local,V);
  c=haze(c,-V,dist*(1.-cover),local.y);
  gl_FragColor=vec4(finishColor(c,extra*airTransmit),1.);
}`;
