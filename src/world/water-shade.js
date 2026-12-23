import { project } from './projection.js';

// 冰川湖、泥水湖的位置：[中心, 内半径, 外半径]。水质见 docs/水体.md 的系数表。
const at = (lat, lon) => project(lat, lon).map((v) => v.toFixed(0) + '.').join(',');
const disc = ([lat, lon, near, far]) => `(1.-smoothstep(${near}.,${far}.,length(xy-vec2(${at(lat, lon)}))))`;
const lagoon = [64.05, -16.18, 1600, 4800];
const milky = [[64.0184, -16.392, 900, 1500], [64.0274, -16.8886, 1700, 2600]].map(disc);
const myvatn = [65.60, -17.0, 5200, 7000], silica = [63.8796, -22.4481, 260, 420];

// 用在地形着色器里。要求前面已有 airGLSL、fordGLSL、surfGLSL、waterSurfaceGLSL、frozenWater。
export const waterShadeGLSL = `
float reflectedShare=0.;
vec3 waterGlow=vec3(.02);
struct Water{float inland,sea,fringe,fetch,calm,channel,silt,steep;vec2 flow;float shallow;};
// 河面细波：三角格上每个顶点各按自己那一格的流向旋转、推移，再按重心坐标混合。
// 流向逐格不同，直接拿它转全局坐标会把导数撑爆。
int riverCode(vec2 at){return int(mapByte(ivec2(floor((at-gridOrigin)/400.)),hydroSize,0)*255.+.5);}
// 流向格 400 米一格，直接取会在河心切出方块：四格按远近合起来，返回 (是河, 泥沙)。空格子跟着邻居走。
vec2 riverNature(vec2 at,vec4 grain){
 vec2 g=(at-gridOrigin)/400.-.5+(grain.ra-.5)*.7,f=fract(g);ivec2 i=ivec2(floor(g));
 vec4 w=vec4((1.-f.x)*(1.-f.y),f.x*(1.-f.y),(1.-f.x)*f.y,f.x*f.y)+.04;
 vec4 c=255.*vec4(mapByte(i,hydroSize,0),mapByte(i+ivec2(1,0),hydroSize,0),mapByte(i+ivec2(0,1),hydroSize,0),mapByte(i+1,hydroSize,0));
 float river=dot(w,step(.5,c)),silt=dot(w,step(127.5,c));
 return vec2(smoothstep(.12,.45,river),smoothstep(.12,.45,silt/max(.01,river))*smoothstep(.04,.16,river));
}
vec2 riverFlow(int code,vec2 other){
 if(code<1)return other;
 float a=(float(code%128)-1.)*6.283185/126.-3.14159;return vec2(cos(a),sin(a));
}
vec4 riverWaves(vec2 p,vec2 anchor,vec2 dx,vec2 dy,vec2 flow,float t,out float streak){
 const float size=34.;
 vec2 home=mod(anchor,8704.),q=(p+home)/size,s=q+(q.x+q.y)*.36602540,i=floor(s),f=s-i;
 vec2 mid=f.x>f.y?vec2(1.,0.):vec2(0.,1.);
 vec3 w=vec3(1.-max(f.x,f.y),abs(f.x-f.y),min(f.x,f.y));
 w=w*w*w;w/=w.x+w.y+w.z;
 vec4 sum=vec4(0.);streak=0.;
 for(int k=0;k<3;k++){
  float share=k==0?w.x:k==1?w.y:w.z;
  if(share<.02)continue;
  vec2 c=i+(k==0?vec2(0.):k==1?mid:vec2(1.)),corner=(c-(c.x+c.y)*.21132487)*size;
  vec2 run=riverFlow(riverCode(corner-home+anchor+vec2(500000.,400000.)),flow),side=vec2(-run.y,run.x);
  vec2 r=p+home-corner,shift=fract(c*vec2(.618,.381)+c.yx*.27);
  mat2 M=mat2(run.x,side.x,run.y,side.y);
  // 顺流拉长一倍半：急水面的波纹是一绺一绺的。
  vec2 st=(M*r)/vec2(8.2,5.3);
  vec4 a=waveTile(st+shift-vec2(fract(t*.24),0.),M*dx/vec2(8.2,5.3),M*dy/vec2(8.2,5.3));
  sum+=share*vec4(a.xy*M,a.zw);
  streak+=share*textureGrad(photoGround,vec3((M*r)/vec2(19.,4.6)+shift-vec2(fract(t*.105),0.),10.),M*dx/vec2(19.,4.6),M*dy/vec2(19.,4.6)).r;
 }
 return sum;
}
// 露出水面的砾石滩（0 到 1）。水道是噪声的等值线，分了又合，南北向拉长（冰岛的冰川河大多顺南北走）。
// 冰川河摊得宽，滩大；小溪在百米格里也占一格宽，靠细一级的石滩把它收成几股浅水。
float barRise=0.;
float riverBars(Water w,vec2 p,float dist,float height,float cover){
 float wide=w.silt*(1.-smoothstep(60.,130.,height)),narrow=w.channel*(1.-smoothstep(.93,1.,cover))*(1.-wide);
 if(wide+narrow<.01)return 0.;
 vec2 q=p*vec2(1.,.20);
 vec2 bend=(textureLod(field,q*.0013,0.).ra-.5)*vec2(1.,.35);
 float soft=clamp(dist*.00004,.015,.12),dry=0.;
 float b=abs(textureLod(field,q*.0067+bend*.36+.31,1.5).a-.5);
 if(wide>.01){
  // 水道的宽窄沿河变，心滩越往中间越高越干。
  float a=abs(textureLod(field,q*.0027+bend*.30,1.).r-.5),swell=.6+.9*textureLod(field,p*vec2(.0051,.0034)+.17,1.).a,trim=.02*(textureLod(field,p*.031,0.).r-.5);
  a+=trim;b+=trim;
  dry=wide*smoothstep(.058*swell,(.085+soft)*swell,a)*smoothstep(.034*swell,(.075+soft)*swell,b);
  barRise=smoothstep(.05,.20,a)*smoothstep(.04,.17,b);
 }
 if(narrow>.01)dry=max(dry,narrow*smoothstep(.03,.07+soft,b)*(1.-smoothstep(.80,.93,cover)));
 return dry*(1.-smoothstep(2500.,7000.,dist)*.55);
}
vec3 squared(vec3 c){return c*c;}
/** 任何天然水面的颜色。under 是水底已经打好光的颜色（岸边用）；foamy 传入浪花覆盖率。 */
vec3 shadeWater(vec3 under,Water w,vec2 xy,vec3 V,float dist,float visibility,float foamy,float bubbles,vec2 lean,vec4 macro){
 vec2 p=vec2(local.x,-local.z),anchor=origin-vec2(500000.,400000.),dx=dFdx(p),dy=dFdy(p);
 float px=max(length(dx),length(dy));
 vec2 glacierAt=vec2(${disc(lagoon)},max(${milky.join(',')}));
 // 冰河湖有自己的水质，出湖河段的泥沙和流纹不往湖里漫。
 w.silt*=1.-glacierAt.x;w.channel*=1.-glacierAt.x;
 float open=w.sea*(1.-w.inland)*(1.-w.calm),river=w.channel*w.inland,lake=w.inland*(1.-w.channel);
 // 阵风：成片的皱面和镜面。湖和峡湾靠它有大小，外海只让浪轻重不一。
 vec2 drift=vec2(.0009,.0005)*seconds;
 float gust=textureGrad(field,p*.0017+fract(anchor*.0017)-drift,dx*.0017,dy*.0017).r*.62+textureGrad(field,p.yx*.0071+fract(anchor.yx*.0071)-drift*3.1,dx.yx*.0071,dy.yx*.0071).a*.38;
 float ruffle=smoothstep(.34,.66,gust+.42*(wind-.28));
 float exposed=max(open*w.fetch,.0);
 vec3 strength=mix(vec3(.03,.20,.46)*(.16+1.02*ruffle)*(.55+1.5*wind),vec3(.86,.78,.72)*(.42+.85*wind)*(.72+.42*ruffle)*mix(.45,1.,w.fetch),open);
 float glacial=w.inland*max(glacierAt.x,glacierAt.y);
 strength*=1.-.45*glacial;
 float streak=.5;
 Waves waves;
#if LOW_TERRAIN != 1
 if(river>.4&&px<2.2){
   vec4 a=riverWaves(p,anchor,dx,dy,w.flow,seconds,streak);
   float k=(.42+3.6*smoothstep(.004,.05,w.steep))*(.75+.5*macro.r);
   waves=Waves(a.xy*k,a.z*k*k+.002,a.w);
 }else
#endif
 {
   strength=mix(strength,vec3(.1,.5,.9)*(.6+2.*smoothstep(.004,.05,w.steep)),river);
   waves=waterWaves(p,anchor,dx,dy,strength,seconds);
 }
 vec2 tilt=waves.tilt+lean;
 if(open>.01)tilt+=open*w.fetch*openSwell(xy,seconds).yz*(1.-smoothstep(6.,22.,px));
 float shower=rain*(1.-smoothstep(14.,46.,dist));
 if(shower>.02)tilt+=rainRings(p+fract(anchor),seconds)*.17*shower;
 vec3 wake=dist<60.?carWake(local.xz):vec3(0.);tilt+=vec2(wake.x,-wake.y);
 float rough=waves.rough+.0006+.010*rain;
 vec3 wn=waveNormal(tilt),R=waveMirror(V,wn,rough);

 // 水体：每米吸收和后向散射（红、绿、蓝）。
 vec3 a=vec3(.30,.080,.070),b=vec3(.0040,.0058,.0070);
 float shallowLake=lake*${disc(myvatn)};
 a=mix(a,vec3(.30,.085,.060),lake);b=mix(b,vec3(.0030,.0042,.0048),lake);
 a=mix(a,vec3(.42,.20,.44),shallowLake);b=mix(b,vec3(.015,.017,.015),shallowLake);
 a=mix(a,vec3(.33,.125,.15),river);b=mix(b,vec3(.006,.007,.007),river);
 a=mix(a,vec3(.31,.100,.092),w.inland*glacierAt.x);b=mix(b,vec3(.050),w.inland*glacierAt.x);
 a=mix(a,vec3(.43,.50,.78),w.inland*glacierAt.y);b=mix(b,vec3(.60),w.inland*glacierAt.y);
 a=mix(a,vec3(.74,.82,1.30),sqrt(w.silt));b=mix(b,vec3(1.60),w.silt);
 float pool=w.inland*${disc(silica)};
 a=mix(a,vec3(.95,.105,.030),pool);b=mix(b,vec3(2.),pool);
 // 破浪打进水里的气泡只散射不吸收，加进海水就是浪后那片青绿；离岸近的再混进翻起的黑沙。
 float stir=open*exp(-max(0.,-w.fringe)*.055);
 b+=vec3(.22)*bubbles+vec3(.030,.028,.024)*stir;a+=vec3(.06,.075,.11)*stir;
 vec3 k,deep=deepWater(a,b,k);
 // 车灯照进清水里几乎不回来，只有浑水会亮。
 waterGlow=deep*.6;
 float depth=open>.5||w.sea>.5?max(0.,-w.fringe)*.058:river>.5?mix(.05,.9,smoothstep(.1,1.,w.shallow)):max(0.,w.shallow)*3.4+pow(max(0.,w.shallow),3.)*7.;
 float up=max(0.,dot(V,wn));
 vec3 through=exp(-k*depth*(1.15+1./sqrt(1.-.56*(1.-V.y*V.y))));
 float light=.30+.62*max(0.,sun.y);
 moonDiffuse=max(0.,moon.y);
 vec3 body=illuminate(sqrt(deep),light,visibility);
 float bedSeen=max(through.r,max(through.g,through.b));
 if(bedSeen>.03){
   vec3 bed=under;
   if(w.sea<.5){
     // 湖底、河底的卵石按水深偏折；浪尖把光聚成晃动的亮网。
     vec3 stone=vec3(.300,.285,.235);
     if(px<.9){
       vec2 st=(p+tilt*depth*.9)*.47+fract(anchor*.47);
       stone=mix(textureGrad(photoGround,vec3(st,9.),dx*.47,dy*.47).rgb*vec3(.74,.70,.56),stone,smoothstep(.12,.9,px));
     }
     stone*=1.+(waves.crest-.5)*1.5*smoothstep(.02,.4,depth)*visibility*(1.-cloud)*(1.-smoothstep(.1,.6,px));
     bed=illuminate(stone,light,visibility);
   }else bed*=.86;
   body=sqrt(mix(squared(body),squared(bed),through*(1.-pool)));
 }

 // 反射：天空按粗糙度抹匀，岸上的东西来自平面倒影。
 vec3 env;
#if LOW_TERRAIN == 1
 env=horizonColor(R);
#else
 if(px>9.)env=mix(horizonColor(R),skyColor(R,visibility),1.-smoothstep(9.,16.,px));
 else{skyBlur=min(5.6,log2(1.+sqrt(rough)*.32*float(textureSize(cloudPhoto,0).x)));env=skyColor(R,visibility);skyBlur=0.;
  // 外海的一个像素里有朝各个方向的浪面，映的是一大片天的平均，不会照出一朵一朵的云。
  env=mix(env,horizonColor(R),.62*open);}
 float level=max(w.inland,max(w.calm,w.sea*(1.-smoothstep(.25,.55,w.fetch))));
 if(mirrorValid>.5&&level>.05&&abs(local.y-mirrorHeight)<8.&&dist<2600.){
   // 反射线打到一两百米外的景物上再投进倒影图：掠视时自然竖着拉长。取两点当作竖向的抹开。
   vec3 seen=vec3(0.);float share=0.;
   for(int i=0;i<2;i++){
     vec3 Q=reflect(-V,waveNormal(tilt*.8+(i==0?-1.:1.)*.5*sqrt(rough)*normalize(vec2(V.x,-V.z)+1e-4)));Q.y=max(.014,Q.y);
     vec4 uv=mirrorMatrix*vec4(vec3(local.x,mirrorHeight,local.z)+Q*min(240.,40.+dist),1.);
     vec2 st=uv.xy/max(uv.w,.01)*.5+.5;
     vec2 border=smoothstep(vec2(-.10,0.),vec2(0.,.05),st)*(1.-smoothstep(vec2(1.,.95),vec2(1.10,1.),st));
     vec4 m=textureLod(lakeMirror,clamp(st,.002,.998),0.);if(linearOutput>.5)m.rgb=toDisplay(m.rgb);
     float keep=border.x*step(0.,uv.w)*mix(1.,border.y,step(st.y,.5));
     seen+=m.rgb*keep;share+=m.a*keep;
   }
   env=env*(1.-.5*share*level)+.5*seen*level;
   reflectedShare=.5*share*level;
 }
#endif
 float cosine=max(.02,mix(V.y,dot(V,wn),.72)),F=waterFresnel(cosine,rough);
 vec3 c=sqrt(mix(squared(body),squared(env),F));
 c+=glitterTone()*visibility*sunGlitter(V,sun,tilt,rough)*(1.-reflectedShare);
 if(daylight<.6&&moon.w>.01)c+=vec3(.62,.72,.88)*moon.w*(1.-daylight)*(1.-cloud*.9)*.55*sunGlitter(V,moon.xyz,tilt,rough);

 // 白水：外海白帽按风速的覆盖率（Monahan 1980），河里看坡降，岸边是一线细沫。
 float U=2.+15.*wind,caps=3.84e-6*pow(U,3.41),amount=max(foamy,wake.z);
 if(open>.01){
   float worn=smoothstep(3.,30.,px),top=1.02-.62*sqrt(caps*2.);
   amount=max(amount,open*w.fetch*mix(smoothstep(top-.05,top+.08,waves.crest+.10*(gust-.5))*.85,caps,worn));
 }
#if LOW_TERRAIN != 1
 if(river>.4){
   float rapid=smoothstep(.010,.085,w.steep),rim=.10*(1.-smoothstep(.0,.22,w.shallow));
   amount=max(amount,river*clamp(smoothstep(.60-.26*rapid,.98-.22*rapid,.62*streak+.38*waves.crest)*(.10+.95*rapid)+rim*streak,0.,mix(.95,.42,smoothstep(1.,6.,px))));
 }
#endif
 if(amount>.015){
   float grain,lace=foamLace(p,anchor,dx,dy,amount,grain);
   if(river>.4&&px<2.2)lace=mix(lace,amount,.55);
   c=mix(c,illuminate(vec3(.90,.925,.92)*(.80+.24*grain),max(.28,.35+.6*sun.y),visibility),min(1.,lace));
 }
 return c;
}
// 冲上滩又退回去的一层薄水：上冲时前沿一道厚沫，退下时沫被拉成丝，水退尽的湿沙短时间像镜子。
vec3 shadeSwash(vec3 sand,vec3 dryLit,Surf s,vec2 xy,float coast,vec3 V,float visibility,float amount){
 float inside=s.reach-coast;
 if(inside<-26.||amount<.01)return sand;
 vec2 p=vec2(local.x,-local.z),anchor=origin-vec2(500000.,400000.),dx=dFdx(p),dy=dFdy(p);
 float film=smoothstep(-.05,.12,inside)*amount;
 float exposed=smoothstep(s.wetEdge+1.,s.reach-.5,coast)*(1.-film)*amount;
 float up=clamp(V.y,0.,1.);
 vec2 rip=textureGrad(field,p*.17+fract(anchor*.17)+vec2(0.,seconds*.03),dx*.17,dy*.17).ra-.5;
 vec3 ray=reflect(-V,normalize(vec3(rip.x*.10*film,1.,rip.y*.10*film)));ray.y=max(.02,ray.y);
 vec3 sky=LOW_TERRAIN==1?horizonColor(ray):skyColor(normalize(ray),visibility);
 float F=.02+.98*pow(1.-up,5.);
 // 水膜先把沙浸黑，再映天。
 vec3 c=mix(sand,sand*.72,film);
 c=sqrt(mix(squared(c),squared(sky),clamp(film*F+exposed*(.012+.70*pow(1.-up,4.5)),0.,1.)));
 if(film>.01){
   vec2 toShore=swellDirection(xy),along=vec2(-toShore.y,toShore.x);
   float pull=s.ebb*.72;
   vec2 stretch=vec2(1.,1.-pull);
   mat2 M=mat2(along.x,toShore.x,along.y,toShore.y);
   vec2 q=(M*p)*stretch,o=(M*anchor)*stretch;
   q.y-=s.reach*(.35+.4*s.ebb);
   float rim=exp(-inside*mix(1.6,1.1,s.ebb)),sheet=exp(-inside*mix(.085,.16,s.ebb));
   float cover=clamp(rim*mix(.95,.42,s.ebb)+sheet*mix(.56,.34,s.ebb),0.,1.)*film,grain;
   float lace=foamLace(q,o,(M*dx)*stretch,(M*dy)*stretch,cover,grain);
   c=mix(c,illuminate(vec3(.90,.92,.915)*(.80+.24*grain),max(.28,.35+.6*sun.y),visibility),lace*smoothstep(0.,.06,cover));
 }
 return c;
}
`;
