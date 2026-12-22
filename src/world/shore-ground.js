const fjords = [693000, 445000, 766000, 567000];
export const onFjordCoast = (x,y) => x>fjords[0] && y>fjords[1] && x<fjords[2] && y<fjords[3];

export const seaTrainGLSL = `
vec2 swellDirection(vec2 p){return p.x>600000.?vec2(-.866,.5):vec2(-.19,.982);}
vec3 seaTrain(vec2 xy,float shore,float t){
 vec2 d=swellDirection(xy),p=xy-vec2(500000.,400000.);
 float along=dot(p,d),side=dot(p,vec2(-d.y,d.x));
 float bend=1.18*sin(side*.013+t*.045)+.62*sin(side*.033-along*.011-t*.078);
 float origin=along*.060+bend-t*.81;
 float phase=origin+shore*.093;
 float packet=.50+.29*sin(side*.021+shore*.069+along*.014-t*.19)+.21*sin(side*.008+along*.022-shore*.035+t*.24);
 return vec3(phase,packet,origin);
}
`;
// 格网取的是有符号岸距。沿外海来浪反查海面，岬角后的水即使同样贴岸也有较短的风区。
export const coastalWavesGLSL = `
${seaTrainGLSL}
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
float swashReach(float phase,float packet,float fetch){
 float pulse=.5+.5*cos(phase+1.35-.55*sin(phase+1.35));
 return -1.5+(3.3+8.*fetch)*(.46+.67*packet)*pulse;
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
// 峰顶破碎、背面残沫及上冲薄边分开随浪组移动；远处用像素足迹平均细泡。
float coastalFoam(vec3 train,float coast,float reach,float fetch,float lace,float fleck,float wind){
 float crest=.5+.5*cos(train.x+.42*sin(train.x+.7));
 float packet=smoothstep(.38,.82,train.y+.25*(fleck-.5));
 float zone=smoothstep(-18.-84.*fetch,-10.-47.*fetch,coast)*(1.-smoothstep(-4.,5.,coast));
 float aa=min(.22,.14*fwidth(train.x));
 float lip=smoothstep(.72-aa,.97+aa,crest+.24*(lace-.48));
 float cap=lip*packet*(.37+.76*lace);
 float tail=smoothstep(.41,.78,lace+.19*sin(train.x))*(1.-lip)*(.5+.5*sin(train.x))*(.18+.82*packet);
 float distance=coast-reach;
 float backwash=exp(-abs(distance+1.)/(1.4+.72*fleck))*smoothstep(.24,.74,lace+.16*packet);
 float laceEdge=1.-smoothstep(.035,.13,abs(lace+.17*fleck-.59));
 float remnants=exp(-abs(distance+3.5)*.17)*laceEdge*smoothstep(.25,.65,fleck)*(.22+.78*packet);
 return clamp(zone*(cap+.35*tail)*(.17+.83*fetch)*(.72+.27*wind)+(backwash+.65*remnants)*(.20+.50*fetch),0.,.95);
}
float volcanicSand(inout vec3 albedo,inout vec4 response,vec2 metric,vec2 origin,
 float coast,float altitude,float damp,float amount,float dist,vec4 broad,vec4 clods){
 if(amount<.015)return 0.;
 vec2 footprint=vec2(length(dFdx(metric)),length(dFdy(metric)));
 float close=1.-smoothstep(32.,145.,dist);
 // 海滩上细沙随水线起伏，内陆沙原改随风向起伏。两组波纹由不同尺度的沉积斑块接续。
 vec2 axis=vec2(.744,.668);
 float wind=dot(metric,axis)*1.86+fract(dot(origin,axis)*1.86);
 float tide=coast*2.60;
 float beach=(1.-smoothstep(23.,70.,abs(coast)))*(1.-smoothstep(3.,14.,altitude));
 float warp=broad.r*1.15+clods.a*.31;
 float phase=mix(wind,tide,beach)+warp;
 float cycle=fract(phase),ridge=1.-abs(2.*cycle-1.);
 float supported=1.-smoothstep(.21,.53,fwidth(phase));
 float reef=ridge*ridge*(2.-ridge);
 float ripple=(reef-.4167)*supported*close*smoothstep(.18,.74,clods.r)*(1.-.64*damp);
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
float filteredWave(float phase){
 return cos(phase)*(1.-smoothstep(.82,3.1,fwidth(phase)));
}
// 各波段的法线斜率随风向或河流方向变化，远处按像素足迹压低细波，避免地平线闪烁。
vec2 waterSlope(vec2 p,vec2 flow,float river,float sea,float t,vec4 broad,vec2 random,float dist){
 vec2 crossFlow=vec2(-flow.y,flow.x);
 float along=dot(p,flow),side=dot(p,crossFlow);
 float bend=sin(along*.082-side*.129+broad.r*6.-t*.12)
           +.68*sin(side*.151+along*.027+broad.a*4.+t*.083);
 float gust=smoothstep(.19,.80,broad.r+.25*random.x);
 float longWave=filteredWave(along*mix(.31,.73,river)+side*.12-t*.97+1.65*bend+broad.a*5.);
 float crossing=filteredWave(side*.73+along*.43+t*.59+.94*bend+3.8*random.y);
 float fetch=(.57+.59*wind)*(.58+.65*gust);
 vec2 tilt=flow*(.022*longWave+.088*random.x)+crossFlow*(.021*crossing+.095*random.y);
#if LOW_TERRAIN != 1
 if(dist<320.){
   vec2 coord=vec2(along,side)*vec2(.082,.047)+.16*vec2(bend,random.x)-t*vec2(.024,.007);
   vec2 fine=texture(field,coord).ar-.5;
   float chop=filteredWave(along*2.25-side*.97-t*2.36+3.5*fine.x+3.1*bend);
   tilt+=(flow*(.091*fine.x+.016*chop)+crossFlow*.115*fine.y)*(1.-smoothstep(80.,320.,dist));
 }
#endif
 return tilt*fetch*(1.+.46*sea+.29*river)*(1.-.79*smoothstep(110.,2300.,dist));
}
`;
