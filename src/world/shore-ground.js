const fjords = [693000, 445000, 766000, 567000];
export const onFjordCoast = (x,y) => x>fjords[0] && y>fjords[1] && x<fjords[2] && y<fjords[3];

// 近岸浪。每道浪有自己的序号 n：什么时候到、有多高、在哪里破，都是岸距、时间和 n 的函数，没有逐帧状态。
//   到达时刻：浅水波速 sqrt(g·h) 沿 1:17 的滩面积分，越近岸越慢，浪距自然收窄。
//   破碎：浪高超过水深的 0.78 倍（McCowan）。高的那段先破，白浪从那里往两边铺开，所以不成整条线。
//   冲刷：水舌按抛物线上冲再退回，用时比浪的周期长，前后两道会叠在一起。
// 顶点和片元共用，要求前面已声明 field、wind。
export const surfGLSL = `
const float swellT=9.2;
#ifdef LOW_TERRAIN
const bool softSurf=LOW_TERRAIN==1;
#else
const bool softSurf=false;
#endif
struct Surf{float age,height,last,next,ahead,broken,brokenLast,brokenNext,offshore,reach,wetEdge,ebb;};
float surfHeight(vec2 q,float n){
 vec4 a=textureLod(field,q*.0021+vec2(n*.3819,n*.2361),2.);
 return clamp(.55+1.9*(a.r-.5)+.7*(a.a-.5),.10,1.2);
}
Surf surfAt(vec2 xy,float coast,float fetch,float t){
 Surf w;vec2 q=xy-vec2(500000.,400000.);
 float s=max(0.,-coast);w.offshore=s;
 float travel=s<300.?3.333*(sqrt(.6*s+1.)-1.):41.5+(s-300.)/13.4;
 vec4 bend=textureLod(field,q*.0009+.37,2.);
 // 岸距带来的弧形长锋上，较短的峰段先冲出去，两侧随后合拢。
 float curl=textureLod(field,q*.0051,softSurf?3.:1.).a-.5;
 float F=(t+travel)/swellT+1.5*(bend.a-.5)+.5*(bend.r-.5)+.19*curl,n=floor(F),f=F-n;
 w.age=f*swellT;w.ahead=(1.-f)*swellT;
 float top=(.06+3.*fetch*sqrt(fetch))*(.80+.34*wind),depth=s*.058;
 w.height=surfHeight(q,n);w.last=surfHeight(q,n-1.);w.next=surfHeight(q,n+1.);
 vec3 H=vec3(w.height,w.last,w.next)*top,b=1.-smoothstep(vec3(.95),vec3(1.5),depth/max(H,.05));
 w.broken=b.x;w.brokenLast=b.y;w.brokenNext=b.z;
 w.height=H.x;w.last=H.y;w.next=H.z;
 // 水舌：前后两道的抛物线取高的。lobe 让前缘是一段段弧。
 float lod=softSurf?3.:0.;
 float lobe=.62+.76*textureLod(field,q*.017+vec2(n*.31,n*.17),lod).a,lobeLast=.62+.76*textureLod(field,q*.017+vec2(n-1.,n-1.)*vec2(.31,.17),lod).a;
 float up=(1.2+3.2*H.x)*lobe,upLast=(1.2+3.2*H.y)*lobeLast;
 float v=w.age/(1.35*swellT),vLast=(w.age+swellT)/(1.35*swellT);
 float now=up*4.*v*(1.-v),before=upLast*4.*vLast*max(0.,1.-vLast);
 w.reach=max(now,before)-1.2;
 // 两道浪在滩上相遇时连续交接。旧水迹退尽的时刻正好是下一次换浪。
 float takeover=smoothstep(.38,.62,now/max(.001,now+before));
 w.ebb=mix(1.,smoothstep(.42,.62,v),takeover);
 w.wetEdge=max(v>.5?up:now,upLast*(1.-smoothstep(0.,1.,f)))-1.2;
 return w;
}
// 只在浪头后方的几米内拉长泡沫。把退浪系数乘到全岛坐标上会让网眼每帧跳动。
vec2 swashUV(mat2 axes,vec2 p,vec2 anchor,float inside,Surf w,out vec2 phase){
 phase=(axes*anchor)*vec2(.50,1.);
 vec2 q=(axes*p)*vec2(.50,1.);
 q.y+=.32*w.ebb*clamp(inside,0.,3.)-.21*w.reach;
 return q;
}
// 一道浪在横截面上的样子：前坡陡、后坡缓；破了以后是矮一截、拖着长尾巴的水墙。x 是离浪峰的米数，朝岸为负。
float surfCrest(float x,float height,float broken,float s,float grain){
 float H=min(height,.72*(.058*s)+.22)*(1.-.30*broken);
 float steep=smoothstep(.16,.68,height)*smoothstep(4.,16.,s);
 float w=x<0.?mix(1.35,6.5,smoothstep(20.,120.,s)):mix(13.,8.,broken);
 // 粗网格会把浪尖摊宽。越过峰顶时宽度连续，水面反光才不会跳一帧。
 if(softSurf)w=mix(mix(2.5,6.5,smoothstep(20.,120.,s)),mix(13.,8.,broken),smoothstep(-2.,2.,x));
 // 卷起的唇部向前探，下面留一道窄而暗的浪槽。像素盖过浪唇时合回主浪。
 float roll=steep*(1.-smoothstep(1.,3.,grain))*(.24+.76*broken);
 float lip=(x+.52)/.71,trough=(x+1.96)/1.20;
 float mainWave=x/max(w,grain);
 return H*(w/max(w,grain)*exp(-mainWave*mainWave)+roll*(.34*exp(-lip*lip)-.21*exp(-trough*trough)));
}
float surfLift(Surf w,float grain){
 float c=sqrt(.6*w.offshore+1.),edge=smoothstep(0.,7.,w.offshore)*(1.-smoothstep(110.,190.,w.offshore));
 return edge*(surfCrest(w.age*c,w.height,w.broken,w.offshore,grain)+surfCrest(-w.ahead*c,w.next,w.brokenNext,w.offshore,grain));
}
#ifdef WATER_PASS
// 泡沫的覆盖率：浪前沿翻滚的白，浪过去以后按秒消散；上一道留下的残沫还在。
// 破浪打进水里的气泡；半米以下的小浪不翻白，也没有气泡。
float surfBubbles(Surf w){
#if LOW_TERRAIN == 1
 // 峰顶前半秒就开始裹气，换浪序号时不会突然亮起一整条浪脊。
 float now=w.broken*smoothstep(.12,.70,w.height),next=w.brokenNext*smoothstep(.12,.70,w.next);
 float old=w.brokenLast*smoothstep(.12,.70,w.last);
 return (now+old*exp(-swellT/6.)*(1.-smoothstep(.0,swellT,w.age)))*exp(-w.age/6.)+
   next*(1.-smoothstep(0.,.5,w.ahead));
#else
 return w.broken*exp(-w.age/6.)*smoothstep(.12,.70,w.height)+.7*w.brokenLast*exp(-(w.age+swellT)/6.)*smoothstep(.12,.70,w.last);
#endif
}
float surfFoam(Surf w){
 float c=sqrt(.6*w.offshore+1.);
 // 三列浪各自按浪高碎成白沫。相邻浪头的破碎程度交叉时也不截断整段浪脊。
 vec3 spill=vec3(w.brokenNext,w.broken,w.brokenLast)*smoothstep(vec3(.12),vec3(.70),vec3(w.next,w.height,w.last));
 float lip=w.ahead*c;
#if LOW_TERRAIN == 1
 // 低档远处一个像素盖过浪唇，展开前缘并保留前一列浪尾的泡沫。
 float front=spill.x*.96*exp(-lip*lip*.32);
 float trail=spill.y*(.60*exp(-w.age/.83)+.36*exp(-w.age/4.6));
 float remnant=spill.z*.36*exp(-(w.age+swellT)/4.6)*(1.-smoothstep(.0,swellT,w.age));
 return min(1.,front+trail+remnant)*smoothstep(0.,1.5,w.offshore)*(1.-smoothstep(120.,190.,w.offshore));
#else
 float front=spill.x*(.84*exp(-lip*lip*.63)+.32*exp(-1.8*(lip-.79)*(lip-.79)));
 float trail=spill.y*(.60*exp(-w.age/.83)+.36*exp(-w.age/4.6))+spill.z*.36*exp(-(w.age+swellT)/4.6);
 return min(1.,max(front,trail))*smoothstep(0.,1.5,w.offshore)*(1.-smoothstep(120.,190.,w.offshore));
#endif
}
#endif
// 外海涌浪：两列斜交的长浪，返回 (高度, 坡度)。
vec3 openSwell(vec2 xy,float t){
 vec2 q=xy-vec2(500000.,400000.),k1=vec2(-.0113,.0587),k2=vec2(.0402,.0934);
 vec4 m=textureLod(field,q*.00043,2.);
 float a=dot(q,k1)-t*.766+4.*m.r,b=dot(q,k2)-t*.999+5.*m.a,A=.30+.75*wind,B=.12+.40*wind;
 return vec3(A*sin(a)+B*sin(b),A*cos(a)*k1+B*cos(b)*k2);
}
`;
// 格网取的是有符号岸距。沿外海来浪反查海面，岬角后的水即使同样贴岸也有较短的风区。
export const coastalWavesGLSL = `
// 涌浪朝岸：以岛心为准，处处连续，四面海岸都有来浪方向。
vec2 swellDirection(vec2 p){return normalize(vec2(515000.,455000.)-p);}
float coastRegion(vec2 p){
 vec4 box=p.x>600000.?vec4(${fjords.map(n=>n+'.').join(',')}):vec4(464000.,303000.,528000.,334000.);
 vec2 margin=min(p-box.xy,box.zw-p);
 return smoothstep(0.,3000.,min(margin.x,margin.y));
}
float openWater(vec2 p){return 1.-smoothstep(.26,.65,coastGrid((p-gridOrigin)/200.));}
float coastalFetch(vec2 p){
 vec2 d=swellDirection(p),side=vec2(-d.y,d.x);
 float near=openWater(p-480.*d),mid=openWater(p-1670.*d);
 float outer=.5*(openWater(p-4300.*d+1050.*side)+openWater(p-4300.*d-1050.*side));
 return .09+.91*near*(.28+.72*mid*(.23+.77*outer));
}
`;

export const shoreGroundGLSL = `
// 冰水沙原：辫状的旧河道从冰川流向海，淤泥和细砾比黑沙浅，心滩上长着零星苔草。
void braidedPlain(inout vec3 color,vec2 point,float height,float slope,float amount,vec4 middle){
 amount*=(1.-smoothstep(.02,.07,slope))*smoothstep(3.,9.,height);
 if(amount<.01)return;
 vec2 p=point-vec2(500000.,400000.);
 vec4 broad=textureLod(field,p*.00011,2.);
 // 冲沟坡的沟网分了又合，放平拉长就是辫状河道；大小两级，一级主槽，一级岔流。
 vec2 uv=p*vec2(.00058,.00031)+(broad.ra-.5)*vec2(.55,.2);
 float wide=2.*texture(photoResponse,vec3(uv,12.)).a-1.;
 float fine=2.*texture(photoResponse,vec3(uv*3.7+.41,12.)).a-1.;
 float bed=1.-smoothstep(.36,.62,wide);
 float rill=(1.-smoothstep(.34,.56,fine))*(.30+.70*bed);
 float value=.66+1.1*dot(color,vec3(.25,.61,.14));
 vec3 silt=mix(vec3(.300,.292,.276),vec3(.455,.438,.400),clamp(middle.r+.5*(fine-.5),0.,1.))*value;
 color=mix(color,silt,amount*clamp(.60*bed+.46*rill+.12*broad.r,0.,1.));
 color*=1.-amount*.34*bed*(1.-smoothstep(.20,.36,fine));
 float sward=smoothstep(.58,.80,wide)*smoothstep(.46,.66,.6*broad.a+.4*middle.a);
 color=mix(color,vec3(.285,.292,.196)*value,amount*sward*.4);
}
// 近岸距离来自海岸数据。相同的回流水位决定黑沙颜色、表面粗糙度和浪退后的薄水膜。
float beachMoisture(float coast,float altitude,float runup,float grain){
 float saturated=1.-smoothstep(runup-1.,runup+5.5,coast);
 float damp=(1.-smoothstep(runup+2.,runup+25.+8.*grain,coast))*.64;
 return max(saturated,damp)*(1.-smoothstep(2.2,8.5,altitude));
}
float sandRipple(float phase){
 float ridge=1.-abs(2.*fract(phase)-1.);
 return (ridge*ridge*(2.-ridge)-.4167)*(1.-smoothstep(.21,.53,fwidth(phase)));
}
float volcanicSand(inout vec3 albedo,inout vec4 response,vec2 metric,vec2 origin,
 float coast,float altitude,float damp,float amount,float dist,vec4 broad,vec4 clods){
 if(amount<.015)return 0.;
 vec2 footprint=vec2(length(dFdx(metric)),length(dFdy(metric)));
 float close=1.-smoothstep(32.,145.,dist);
 // 海滩上细沙随水线起伏，内陆沙原改随风向起伏。两组波纹由不同尺度的沉积斑块接续。
 vec2 axis=vec2(.744,.668);
 // 两轴每 12500 米各走整数个周期，先折回可保留风纹的小数部分。
 float wind=dot(metric,axis)*1.86+fract(dot(mod(origin,12500.),axis)*1.86);
 float tide=coast*2.60;
 float beach=(1.-smoothstep(23.,70.,abs(coast)))*(1.-smoothstep(3.,14.,altitude));
 float warp=broad.r*1.15+clods.a*.31;
 // 原点平移会令风纹相位相差整数圈，先分别取周期纹再混合。
 float ripple=mix(sandRipple(wind+warp),sandRipple(tide+warp),beach)*close*smoothstep(.18,.74,clods.r)*(1.-.64*damp);
 float stoneMix=smoothstep(.54,.81,broad.a*.64+clods.a*.36);
 float value=dot(albedo,vec3(.24,.60,.16));
 vec3 ash=mix(vec3(.133,.138,.148),vec3(.237,.226,.206),.58*broad.r+.42*clods.a);
 // 海滩上的黑沙干处是深灰褐色，不是纯黑。
 vec3 sand=ash*(.72+1.26*clamp(value,.0,.54))*(1.-.31*damp)*mix(vec3(1.),vec3(1.26,1.21,1.15),beach);
 float chips=0.;
 if(close>.003){
   vec2 uv=metric*.68+fract(origin*.68);
   vec4 grain=textureGrad(field,uv,dFdx(metric)*.68,dFdy(metric)*.68);
   float px=max(footprint.x,footprint.y);
   float center=smoothstep(.47,.83,grain.g);
   chips=stoneMix*center*(1.-smoothstep(.08,.38,px));
   sand+=vec3(.067,.065,.060)*chips+(.014+.026*(1.-damp))*(grain.b-.5)*close;
 }
 sand+=ripple*vec3(.07,.066,.061);
 albedo=mix(albedo,sand,amount*(.90-.34*smoothstep(160.,1400.,dist)));
 response.b=mix(response.b,mix(.87,.28,damp)+.055*chips,amount);
 response.rg=mix(response.rg,vec2(.5),amount*damp*.58);
 return amount*(.015*ripple+.003*chips);
}
`;
