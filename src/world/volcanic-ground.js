// 盖层权重依次为苔生熔岩、裸岩与碎石、流纹岩、热液蚀变区。
export const volcanicGLSL = `
vec2 volcanicProvinces(vec2 point){
  return 1.-smoothstep(vec2(5000.,430.),vec2(16000.,1800.),
    vec2(length(point-vec2(497063.,387405.)),length(point-vec2(600813.,573100.))));
}
// 长满苔藓的熔岩原：雷克雅内斯、辛格维利尔、拉基熔岩。坐标取熔岩流的大致中心和半径。
float mossyLava(vec2 p){
  float west=(1.-smoothstep(365000.,390000.,p.x))*(1.-smoothstep(412000.,438000.,p.y));
  float thing=1.-smoothstep(.72,1.18,length((p-vec2(400500.,419500.))/vec2(11500.,15000.)));
  float laki=1.-smoothstep(.70,1.20,length((p-vec2(536000.,359000.))/vec2(26000.,15000.)));
  // 首都圈和凯夫拉维克的街区不是熔岩苔藓地。
  float town=max(1.-smoothstep(.85,1.15,length((p-vec2(360000.,404500.))/vec2(9000.,8000.))),
    1.-smoothstep(.85,1.15,length((p-vec2(326000.,392500.))/vec2(4500.,3500.))));
  return max(west*(1.-town),max(thing,laki));
}
void silicaSinter(inout vec3 color,inout float relief,vec2 point,vec4 blocks,vec4 fines,float bare){
  vec2 toGeysir=point-vec2(437133.,424148.),toStrokkur=point-vec2(437072.,424038.);
  if(max(abs(toGeysir.x),abs(toGeysir.y))>170.)return;
  float rG=length(toGeysir),rS=length(toStrokkur);
  float apron=max(1.-smoothstep(32.,100.,rG),1.-smoothstep(16.,55.,rS))*bare;
  if(apron<.002)return;
  float channel=1.-smoothstep(.15,.51,blocks.g+.23*(fines.r-.5));
  float phase=min(rG,rS)*.41+2.8*blocks.a+.42*fines.r;
  float width=clamp(fwidth(phase),.015,.62);
  float rim=(1.-smoothstep(.06,.20+width,abs(fract(phase)-.5)))*(1.-smoothstep(.23,.62,width));
  rim*=smoothstep(.27,.68,blocks.r+.23*channel);
  float dry=smoothstep(.18,.78,blocks.r+.18*(fines.a-.5));
  vec3 sinter=mix(vec3(.59,.478,.359),vec3(.823,.783,.666),dry);
  sinter=mix(sinter,vec3(.444,.403,.334),channel*.57)+vec3(.072,.067,.053)*rim;
  float grain=clamp(.72+.82*dot(color,vec3(.24,.62,.14)),.77,1.24);
  color=mix(color,sinter*grain,apron*.87);
  relief+=apron*(.027*rim-.046*channel);
}
void volcanicSurface(inout vec3 color,inout vec4 response,inout float relief,vec2 point,float height,
                     vec3 normal,float bend,float dist,vec4 cover,vec4 broad,vec4 blocks,vec4 fines){
  if(max(max(cover.x,cover.y),max(cover.z,cover.w))<.002)return;
  float slope=1.-clamp(normal.y,0.,1.);
  float grain=.66+clamp(dot(color,vec3(.27,.60,.13))*1.08,.02,.71);
  float shoulder=smoothstep(.012,.16,bend);
  float detail=1.-smoothstep(48.,580.,dist);
  float regional=1.-max(cover.z,cover.w);
  if(max(cover.x,cover.y)*regional>.002){
    // 熔岩冷却时拱起的小丘、断块和碎屑三级叠加。苔藓盖住高处，低缝和迎风面露出黑岩。
    vec2 strike=mat2(.83,-.56,.56,.83)*point;
    vec4 flows=texture(field,strike*vec2(.0049,.0083)+(broad.ra-.5)*.31+(blocks.ra-.5)*.045);
    float hump=.40*flows.g+.36*blocks.g+.24*fines.g;
    float joint=1.-smoothstep(.10,.42,hump);
    float chips=smoothstep(.18,.77,fines.g);
    vec3 basalt=mix(vec3(.150,.146,.140),vec3(.300,.280,.248),.55*blocks.r+.45*fines.r)*grain;
    float hold=hump+.46*(flows.r-.5)+.30*(blocks.a-.5)+.24*(broad.a-.5)+.10*shoulder-.4*slope;
    float lichen=mix(smoothstep(.33,.55,hold),.66+.7*(flows.r-.5),smoothstep(140.,620.,dist));
    float ash=smoothstep(.25,.74,.40*broad.r+.34*flows.a+.26*blocks.r);
    float fibers=clamp(.40+1.9*dot(color,vec3(.27,.60,.13)),.55,1.40);
    vec3 cushions=mix(vec3(.292,.312,.196),vec3(.500,.486,.342),ash)*fibers*(.66+.52*hump);
    vec3 lava=mix(basalt*(1.-.27*joint),cushions,clamp(lichen,0.,1.));
    float moss=cover.x*regional;
    color=mix(color,lava,moss*(.90-.40*smoothstep(200.,3600.,dist)));
    float talus=smoothstep(.006,.13,slope)*(1.-smoothstep(.25,.47,slope));
    talus=clamp(.20+.52*talus+.27*smoothstep(.01,.17,-bend)+.16*(flows.r-.5),0.,1.);
    vec3 scree=mix(vec3(.255,.238,.205),vec3(.459,.435,.382),.62*chips+.38*blocks.r)*grain;
    float rock=cover.y*regional;
    color=mix(color,mix(basalt*(1.-joint*.20),scree,talus),rock*(.57-.20*smoothstep(200.,3600.,dist)));
    response.a=mix(response.a,.83+.15*lichen-.13*joint,moss*.63);
    response.rg=mix(response.rg,vec2(.5),moss*.15);
    relief+=detail*(moss*(.40*hump+.05*lichen)+rock*(.07*flows.g+.024*chips*talus));
  }
  if(cover.z>.002){
    // 高程和倾斜的地层面相交，形成沿坡展布的蚀变带。层厚和颜色在横向连续变化。
    vec2 local=point-vec2(497063.,387405.);
    vec2 section=vec2(dot(local,vec2(.00037,.00019)),height*.00154+dot(local,vec2(-.000089,.000063)));
    vec4 bed=texture(field,section+(broad.ra-.5)*.23);
    // 蚀变带之间是混着滚下来的碎屑，不是一条清楚的线
    float mingle=.34*(blocks.r-.5)+.26*(fines.r-.5)+.22*(blocks.a-.5);
    float iron=smoothstep(.30,.74,bed.r+mingle);
    float cooled=smoothstep(.40,.92,bed.a+.15*(broad.r-.5)-mingle)*(.52+.34*bed.g);
    vec3 ash=mix(vec3(.680,.592,.436),vec3(.545,.318,.205),iron);
    ash=mix(ash,vec3(.335,.372,.325),cooled);
    float slag=smoothstep(.12,.57,slope)*smoothstep(.36,.71,blocks.r+.17*shoulder)*(1.-smoothstep(.11,.45,bed.g));
    ash=mix(ash,vec3(.229,.218,.209),slag*.71);
    float outcrop=smoothstep(.002,.06,slope);
    // 谷底是灰褐的河砾和黑曜岩屑，彩色留在坡上
    ash=mix(mix(vec3(.300,.282,.255),vec3(.420,.388,.335),blocks.r),ash,.22+.78*outcrop);
    color=mix(color,ash*min(grain,1.12),cover.z*(.62+.24*outcrop));
    relief+=cover.z*detail*(.032*fines.g+.092*bed.g*smoothstep(.02,.27,slope));
  }
  if(cover.w>.002){
    float vent=ventRange(point);
    float halo=1.-smoothstep(1.1,8.5,vent);
    float apron=1.-smoothstep(5.,32.,vent);
    float basin=1.-smoothstep(.61,1.03,vent+(fines.a-.5)*.15);
    float drainage=1.-smoothstep(.14,.55,blocks.g+.21*(broad.a-.5));
    float deposit=smoothstep(.33,.67,.38*broad.a+.30*blocks.a+.13*fines.r+.22*halo+.14*apron+.11*drainage);
    vec3 ochre=mix(vec3(.445,.304,.209),vec3(.678,.496,.311),broad.r);
    vec3 mineral=mix(ochre,vec3(.711,.668,.543),deposit);
    float sulfur=halo*smoothstep(.43,.77,blocks.r+.19*fines.a)*(1.-basin);
    mineral=mix(mineral,vec3(.705,.609,.334),sulfur*.69);
    mineral=mix(mineral,vec3(.397,.383,.354),apron*drainage*.64);
    mineral=mix(mineral,vec3(.296,.315,.323)*(.85+.21*fines.r),basin);
    float grains=clamp(.42+1.64*dot(color,vec3(.27,.60,.13)),.63,1.34);
    color=mix(color,mineral*grains,cover.w*(.56+.39*basin));
    response.b=mix(response.b,mix(.85,.32,basin),cover.w*(.40+.57*basin));
    relief+=detail*cover.w*(.038*deposit+.024*fines.g-.057*drainage*halo)*(1.-basin);
  }
}
void volcanicLow(inout vec3 color,vec2 point,float height,vec3 normal,float dist,int id,float bare,vec4 broad){
  vec2 zones=volcanicProvinces(point);
  vec4 response=vec4(.5,.5,.8,1.);float relief=0.;
  silicaSinter(color,relief,point,broad,broad,bare);
  float rock=float(id==3),west=mossyLava(point)*(1.-smoothstep(.06,.17,1.-normal.y));
  float lichen=clamp(float(id==5)+west*(rock+.65*float(id==6)),0.,1.);
  float cliff=1.-smoothstep(.67,.88,normal.y);
  vec4 cover=vec4(lichen*(1.-cliff),rock*(1.-lichen)*(1.-cliff),zones.x*max(rock,cliff),zones.y)*bare;
  if(max(max(cover.x,cover.y),max(cover.z,cover.w))<.002)return;
  vec4 chips=texture(field,point*.035+(broad.ra-.5)*.20);
  volcanicSurface(color,response,relief,point,height,normal,0.,dist,cover,broad,chips,chips);
}
`;
