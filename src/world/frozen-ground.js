export const frozenGroundGLSL = `
float snowRetention(float amount,vec3 N,float bend,float basinNoise,float driftNoise){
  float ledge=smoothstep(.035,.45,1.-N.y);
  float windward=max(0.,dot(N.xz,vec2(-.69,-.72)));
  float crest=smoothstep(.015,.19,bend);
  float scour=(.48+.35*windward)*ledge+.31*crest+.20*smoothstep(.51,.82,driftNoise);
  float pocket=.16*smoothstep(.015,.17,-bend)+.10*(basinNoise-.5);
  return clamp(amount*(1.-scour+pocket)-(1.-amount)*.18*scour,0.,1.);
}
// 地类和海拔只说明哪里可能有雪。夏天留不留得住看八月的卫星底色，留下的也只在沟里，边缘清楚。
float snowField(float mapped,float crest,vec3 august,vec3 N,float bend,Hillside hill,float basinNoise,float driftNoise){
  float kept=smoothstep(.40,.66,dot(august,vec3(.25,.61,.14)));
  float high=max(mapped,crest);
  float amount=max(winter,max(high*mix(.34,1.,kept),crest*autumn));
  float bare=smoothstep(.10,.45,hill.rock);
  float cover=snowRetention(amount,N,bend+.5*(hill.hollow-.62),basinNoise,driftNoise);
  float drifts=cover+.62*high*hill.amount*(.56-hill.hollow);
  float summer=smoothstep(.30,.56,drifts+.16*(driftNoise-.5));
  // 冬天缓坡和半山连成一片白，只有陡崖和迎风脊露黑。
  return mix(summer,smoothstep(.02,.64,cover),winter)*(1.-.9*bare);
}

vec2 glacierFissure(vec2 metres,vec2 anchor,vec2 warp,float footprint){
  vec2 size=vec2(34.,79.),grid=anchor/size;
  vec2 uv=metres/size+fract(grid)+warp;
  // 相邻列的断点错开，冰缝不会每隔 79 米一起消失。列号按世界坐标取整。
  uv.y+=fract(mod(floor(uv.x)+floor(grid.x),251.)*.618034);
  vec2 seed=jitter(mod(floor(uv)+floor(grid),251.));
  vec2 f=fract(uv)-.5;
  float lengthFade=1.-smoothstep(.12+.11*seed.x,.32+.13*seed.y,abs(f.y));
  float bend=(seed.y-.5)*f.y*.53+.043*sin(8.*f.y+seed.x*5.)+.021*sin(21.*f.y+seed.y*8.);
  float signedWidth=(f.x-.46*(seed.x-.5)-bend)*size.x;
  float width=(.21+.94*seed.y)*lengthFade;
  float core=(1.-smoothstep(.12*width,width+.25+footprint,abs(signedWidth)))*lengthFade;
  // 随主缝劈出一条较浅的枝缝，分叉在局部止住。
  float split=signedWidth+(f.y+.12)*(7.+seed.y*15.);
  core=max(core,.56*(1.-smoothstep(.04,.26+.36*width+footprint,abs(split)))*
    smoothstep(-.12,-.02,f.y)*lengthFade*smoothstep(.28,.72,seed.x));
  float rim=1.-smoothstep(.12,.71+footprint,abs(signedWidth-1.18*width));
  float fade=1.-smoothstep(.85,4.1,footprint);
  return vec2(core,rim*lengthFade)*fade*(1.-smoothstep(.42,.5,abs(f.x)));
}

void frozenLand(inout vec3 col,inout vec3 N,vec2 xy,float snow,float ice,float dist,vec4 chip){
  // 雪盖不住的地方是枯草黄和石头灰，不是夏天的绿。
  col=mix(col,dot(col,vec3(.26,.56,.18))*vec3(1.07,.96,.78),.85*winter*(1.-ice));
  if(max(snow,ice)<.015)return;
  // 固定基底而后混合两个方向，坡向发生变化时，冰川流纹不会在世界坐标上跳位。
  mat2 turn=mat2(.78,-.626,.626,.78);
  vec2 metres=vec2(local.x,-local.z);
  vec2 anchor=turn*(origin-vec2(500000.,400000.));
  vec2 q=turn*metres;
  vec2 qx=dFdx(q),qy=dFdy(q);
  vec2 broad=vec2(.00069,.00024);
  vec4 drift=textureGrad(field,q*broad+fract(anchor*broad),qx*broad,qy*broad);
  float relief=0.;
  if(ice>.015){
    vec3 groundN=normalize(landNormal);
    vec2 downhill=turn*vec2(groundN.x,-groundN.z);
    float xFlow=smoothstep(-.11,.14,abs(downhill.x)-abs(downhill.y)+.17*(drift.r-.44));
    vec2 scale=vec2(.0034,.00064),warp=(drift.ra-.5)*vec2(.18,.11);
    vec4 a=textureGrad(field,q*scale+fract(anchor*scale)+warp,qx*scale,qy*scale);
    vec4 b=textureGrad(field,q.yx*scale+fract(anchor.yx*scale)+warp+.38,qx.yx*scale,qy.yx*scale);
    float strain=smoothstep(.39,.67,.57*drift.r+.43*mix(b.a,a.a,xFlow)+min(.14,1.-groundN.y));
    float pixelWidth=.38*max(length(qx),length(qy));
    vec2 fissure=mix(glacierFissure(q.yx,anchor.yx,warp.yx,pixelWidth),glacierFissure(q,anchor,warp,pixelWidth),xFlow);
    float ablation=1.-smoothstep(480.,1210.,altitude);
    float exposed=.37+.29*ablation+.34*strain;
    float cut=fissure.x*exposed,lip=fissure.y*exposed;
    float firn=clamp(.27+.45*drift.r+.23*snow+.13*winter-.29*strain-.18*ablation,0.,1.);
    float scanTone=clamp((dot(col,vec3(.26,.56,.18))-.63)*.25,-.08,.07);
    // 消融区底色是发灰的白。
    vec3 surface=mix(vec3(.70,.78,.81),vec3(.94,.955,.95),firn)+scanTone*.4;
    surface=mix(surface,vec3(.18,.34,.42),cut*(.57-.25*winter));
    surface+=vec3(.08,.09,.095)*lip;
    // 横向裂隙：冰往下淌被拉开的口子，大致顺着等高线，细密、断续、弯曲。
    vec4 rag=textureGrad(field,q*.011+fract(anchor*.011),qx*.011,qy*.011);
    // 用长波冰流决定弯曲方向。短波只咬破裂缝边缘，防止每个噪声斑都变成一圈等高线。
    vec2 flow=mix(b.ra,a.ra,xFlow);
    float level=(altitude+.48*(rag.r-.5)+.18*(rag.a-.5)+15.*(drift.a-.5)+3.4*(flow.r-.5))/4.6;
    float wide=fwidth(level);
    float torn=smoothstep(.41,.67,.48*flow.y+.32*rag.r+.20*rag.a+.16*(strain-.5));
    float crease=smoothstep(.69-wide,.97+wide,abs(fract(level)-.5)*2.)*torn;
    crease=mix(crease,.14*torn,smoothstep(.13,.44,wide));
    float level2=level*2.17+.062*rag.a;
    float hair=smoothstep(.82,.985,abs(fract(level2)-.5)*2.)*(1.-smoothstep(.16,.42,fwidth(level2)));
    float open=ablation*(1.-.55*winter)*(1.-.6*snow);
    surface=mix(surface,vec3(.34,.47,.54),crease*open*.85);
    surface*=1.-.15*hair*open*smoothstep(.44,.69,rag.a)+.13*(rag.r-.5)+.12*(flow.y-.5);
    // 布雷达梅尔克冰川：几道顺流的中碛黑带，末端一段裹着灰。
    float moraine=0.;
    vec2 from=xy-vec2(636300.,398600.);
    float reach=length(from);
    if(reach<16000.){
      float across=dot(from,vec2(.80,.60))+260.*(drift.r-.5)+110.*(drift.a-.5);
      float band=max(1.-smoothstep(130.,240.,abs(across+1500.)),max(1.-smoothstep(220.,420.,abs(across-350.)),1.-smoothstep(60.,130.,abs(across-1900.))));
      float near=1.-smoothstep(2500.,9000.,reach-4000.*(drift.r-.5));
      moraine=max(band*.9,near*.45*smoothstep(.35,.65,drift.a));
    }
    // 斯卡夫塔山冰舌的中碛：顺流的几道细黑线。
    from=xy-vec2(604377.,396973.);
    if(length(from-vec2(-900.,-1900.))<4200.){
      float across=dot(from,vec2(.903,-.429))+110.*(drift.r-.5)+40.*(rag.a-.5);
      float band=max(1.-smoothstep(14.,34.,abs(across+260.)),max(1.-smoothstep(30.,70.,abs(across-90.)),1.-smoothstep(8.,22.,abs(across-430.))));
      float load=.28+.69*smoothstep(.26,.72,.64*rag.r+.36*flow.x+.26*(drift.a-.5));
      moraine=max(moraine,band*load);
    }
    // 火山灰集中在冰舌下缘：灰黑成片，裂隙的脊上还露着白。
    float low=1.-smoothstep(125.,265.,altitude+130.*(drift.r-.5)+55.*(rag.a-.5));
    float blot=smoothstep(.30,.68,rag.r*.6+b.r*.4+.4*(low-.5));
    float soot=max(moraine,low*(.25+.75*blot))*(1.-winter*.85);
    vec3 cinder=mix(vec3(.085,.078,.072),vec3(.24,.215,.19),smoothstep(.3,.7,a.r))*(.8+.45*rag.a);
    surface=mix(surface,cinder,soot*(.93-.55*crease*(1.-moraine)-.25*hair));
    // 复用地形已读的两档碎屑，近看有碎冰、夹灰和细裂面，缩远后合到冰脊的平均色。
    float nearIce=1.-smoothstep(65.,395.,dist);
    float grain=dot(chip,vec4(.34,.29,.17,.20));
    float silt=smoothstep(.59,.79,grain+.12*(rag.a-.5)+.08*(strain-.5));
    float pits=nearIce*ablation*(1.-.8*winter)*silt;
    surface=mix(surface,cinder,pits*(.27+.36*soot));
    surface*=1.+nearIce*(.21*(chip.y-.5)+.13*(chip.w-.5));
    // 冰缘接着棕色的冰碛和碎石。
    float margin=(1.-smoothstep(.45,.92,ice+.3*(rag.a-.5)))*(1.-smoothstep(380.,620.,altitude))*(1.-winter*.7);
    vec3 rubble=mix(vec3(.17,.125,.092),vec3(.34,.27,.20),smoothstep(.35,.68,rag.g+.5*(a.a-.5)))*(.75+.5*rag.a);
    surface=mix(surface,rubble,margin*.92);
    col=mix(col,surface,ice);
    // 裂口明暗由槽底与朝一侧突起的冰唇塑造，避免对抗锯齿宽度再次求导。
    relief+=ice*.64*mix(b.a,a.a,xFlow);
  }
  float cover=snow*(1.-ice*.86);
  if(cover>.015){
    // 减少顺风方向的拉伸。细雪壳、积雪层和大尺度风积各有自己的尺度。
    vec2 freq=vec2(.017,.0085);
    vec2 st=q*freq+fract(anchor*freq)+(drift.ar-.5)*.155;
    vec4 pack=textureGrad(field,st,qx*freq,qy*freq);
    float dune=smoothstep(.28,.76,pack.a);
    // 冬天底色暗（城镇、山体）不再把雪粉一起拖灰。
    float grain=clamp((dot(col,vec3(.26,.56,.18))-.60)*.52,mix(-.17,-.05,winter),.14);
    vec3 powder=mix(vec3(.61,.68,.72),vec3(.83,.86,.85),.33+.40*drift.r+.25*dune)+grain;
    col=mix(col,powder,cover*mix(.77,.93,winter));
    // 风纹的坡：隔 1.6 个纹素取差分。8 位纹理放大后逐像素求导，每个纹素一块，雪面会出砖纹。
    // 低档只算横风坡。中心和偏移必须同频，不能把几百米的积雪量当成风纹中心。
    if(dist<900.){
      float ax=textureGrad(field,st+vec2(1.6/256.,0.),qx*freq,qy*freq).a;
      float ay=pack.a;
#if LOW_TERRAIN != 1
      ay=textureGrad(field,st+vec2(0.,1.6/256.),qx*freq,qy*freq).a;
#endif
      vec2 g=.37*vec2(ax-pack.a,ay-pack.a)*freq*(256./1.6);
      g=transpose(turn)*clamp(g,vec2(-.20),vec2(.20))*cover*(1.-smoothstep(260.,900.,dist));
      g*=1.-.50*smoothstep(.03,.36,1.-landNormal.y);
      N=normalize(N-vec3(g.x,0.,-g.y));
    }
#if LOW_TERRAIN != 1
    if(detailLevel>1.5 && dist<130.){
      vec2 fine=vec2(.067,.028);
      vec4 crust=textureGrad(field,q*fine+fract(anchor*fine)+.32*pack.ra,qx*fine,qy*fine);
      float shell=smoothstep(.32,.78,crust.a)*(1.-smoothstep(45.,130.,dist));
      col*=1.+cover*.068*(shell-.4)*(1.-smoothstep(45.,130.,dist));
    }
#endif
  }
  vec2 dx=dFdx(local.xz),dy=dFdy(local.xz);
  float area=dx.x*dy.y-dx.y*dy.x;
  vec2 grad=(vec2(dy.y,-dy.x)*dFdx(relief)+vec2(-dx.y,dx.x)*dFdy(relief))*sign(area)/max(.00001,abs(area));
  N=normalize(N-vec3(clamp(grad.x,-.30,.30),0.,clamp(grad.y,-.30,.30)));
}

// 夏季冰舌的受光面没有经过雪光处理。高光慢慢接近白点，保留冰脊和积灰的亮度差。
vec3 glacierLight(vec3 lit,float ice,float snow){
  vec3 bright=max(vec3(0.),lit-.75);
  return lit-ice*(1.-winter*snow)*bright*bright/(.22+bright);
}

vec3 waterAlbedo=vec3(.02);float waterIsIce=0.;
vec3 frozenWater(vec3 liquid,vec2 xy,vec3 V,vec2 flow,float inland,float channel,float dist,float visibility){
  if(winter*inland<.01)return liquid;
  vec2 q=vec2(local.x,-local.z);
  vec2 anchor=origin-vec2(500000.,400000.);
  vec2 dx=dFdx(q),dy=dFdy(q);
  vec2 scale=vec2(.00072,.00113);
  vec4 weathering=textureGrad(field,q*scale+fract(anchor*scale),dx*scale,dy*scale);
  vec2 deformation=(weathering.ra-.5)*.098;
  vec4 plate=textureGrad(field,q*.0025+fract(anchor*.0025)+deformation,dx*.0025,dy*.0025);
  float sheltered=1.-smoothstep(.52,.89,inland);
  float drift=smoothstep(.28,.64,.48*weathering.r+.37*plate.a+.15*sheltered);
  // 潮水从冰河湖出口进入，快速河段和潟湖保留与积冰交错的开水面。
  float tidal=1.-smoothstep(900.,3600.,length(xy-vec2(637702.,397165.)));
  float current=max(channel*(.65+.16*abs(flow.x)),tidal*.87);
  float grip=clamp(sheltered*.57+drift*.83+.36*weathering.a,0.,1.);
  float sheet=1.-smoothstep(.03,.44,current-.65*grip);
  float joint=plate.g;
#if LOW_TERRAIN != 1
  if(dist<270.) {
    vec4 splinter=textureGrad(field,q*.011+fract(anchor*.011)+deformation+.39,dx*.011,dy*.011);
    joint=min(joint,splinter.g+.21*(1.-plate.a)+.23*smoothstep(90.,270.,dist));
  }
#endif
  float margin=1.-smoothstep(.045,.23+fwidth(joint),joint);
  float fissure=margin*(.28+.72*smoothstep(.22,.72,weathering.a))*(1.-.63*drift)*(1.-.58*smoothstep(380.,1750.,dist));
  // 黑冰露在雪斑之间：暗、透、反天；裂缝发白；雪斑按风向拉长，盖住一半多。
  float cloudIce=.55*plate.r+.45*weathering.r;
  vec3 clear=mix(vec3(.055,.120,.150),vec3(.19,.31,.35),smoothstep(.25,.80,cloudIce));
  clear=mix(clear,vec3(.60,.73,.77),fissure*(.75+.2*plate.a));
  float powder=smoothstep(.46,.60,.62*weathering.a+.30*plate.a+.16*sheltered+.10*(plate.r-.5));
  if(dist<95.){
    vec2 grains=vec2(.059,.036);
    vec4 rind=textureGrad(field,q*grains+fract(anchor*grains)+.18*plate.ra,dx*grains,dy*grains);
    float closeIce=1.-smoothstep(29.,95.,dist);
    clear+=closeIce*.10*smoothstep(.55,.80,rind.a);
    float hair=(1.-smoothstep(.02,.12+fwidth(rind.g),rind.g))*closeIce*smoothstep(.35,.70,rind.a);
    clear=mix(clear,vec3(.62,.75,.79),hair*.55);
    powder=clamp(powder+closeIce*.35*(rind.a-.5)*(1.-abs(2.*powder-1.)),0.,1.);
  }
  vec3 IN=normalize(vec3((plate.a-.5)*.030,1.,(weathering.r-.5)*.030));
  vec3 R=reflect(-V,IN);R.y=abs(R.y);
  float fres=.035+.90*pow(1.-clamp(dot(V,IN),0.,1.),5.);
  moonDiffuse=max(0.,moon.y);
  vec3 iceLit=mix(illuminate(clear,.35+.65*max(0.,sun.y),visibility),skyColor(R,visibility),fres);
  iceLit+=vec3(1.,.80,.55)*pow(max(0.,dot(R,sun)),220.)*daylight*visibility*(1.-.85*cloud);
  vec3 snowBase=mix(vec3(.74,.80,.84),vec3(.88,.90,.90),plate.r);
  vec3 lit=mix(iceLit,illuminate(snowBase,max(0.,(sun.y+.30)/1.30),visibility),powder);
  waterAlbedo=mix(clear*.7,snowBase,powder);waterIsIce=winter*inland*sheet;
  return mix(liquid,lit,winter*inland*sheet);
}
`;

// 地面、路面、屋顶和草尖共用同一雪面曝光；受光面淡金，背阴留住天光的蓝。
export const snowLightGLSL = `
// 斜岩面只在凹处留雪。使用坡向和表面起伏，地形、凝灰岩石拱、玄武岩共用。
float rockSnow(float up,float weathering){
  float weatherPatch=smoothstep(.22,.78,weathering)-.5;
  return smoothstep(.29,.895,up+.31*weatherPatch*(1.-smoothstep(.81,.96,up)));
}
float snowWeight(){return winter*smoothstep(.12,.70,daylight);}
vec3 snowDay(vec3 albedo,vec3 N,float visibility,float open){
 float overcast=smoothstep(.36,.90,cloud);
 vec3 fill=mix(vec3(.78,.84,.925),vec3(.945,.975,1.),overcast)*open*mix(.86,1.,smoothstep(-.03,.04,sun.y));
 float facing=smoothstep(-.22,.42,dot(N,sun));
 float energy=dot(beamTint,vec3(.2126,.7152,.0722));
 vec3 beam=mix(vec3(energy),beamTint,.72)*.53*facing*(.08+.92*visibility)*(1.-overcast);
 vec3 bright=albedo*(fill+beam);
 // 雪脊高光渐近白点，在曝光前保留坡面细节。
 vec3 over=max(bright-.83,vec3(0.));
 return bright-over*over/(.17+over);
}
vec3 snowLight(vec3 albedo,vec3 lit,vec3 N,float visibility,float open){
 float k=snowWeight();
 if(k<=0.)return lit;
 return mix(lit,snowDay(albedo,N,visibility,open),k);
}`;
