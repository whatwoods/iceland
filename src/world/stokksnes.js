// 西角山前的黑沙滩退潮后铺着一层薄水，映出天和整座山。高档映的是平面倒影，中低档按几座主峰的方位和仰角画山影。
export const tideFlat = (x, y) => Math.hypot(x - 695263, y - 423172) < 2100;
export const stokksnesGLSL = `
float ridgeTan(vec2 from,vec2 peak,float high,float wide,vec2 ray){
 vec2 d=peak-from;float len=length(d);
 float off=acos(clamp(dot(ray,d/len),-1.,1.))/atan(wide,len);
 return high/len*max(0.,1.-.55*off-.45*off*off);
}
float stokksnesArea(vec2 p,float fringe,float altitude){
 return (1.-smoothstep(1800.,2800.,length(p-vec2(695263.,423172.))))*(1.-smoothstep(5.,9.,altitude))*smoothstep(-45.,-12.,fringe);
}
// 浪从右手边漫上来：x 是越过浪线进了浅水多少米，y 是沿浪线的米数。
vec2 stokksnesTide(vec2 q){
 vec2 r=q-vec2(-568.,109.);
 float along=dot(r,vec2(.50,.866));
 return vec2(dot(r,vec2(.866,-.50))-26.-13.*sin(along*.031)-5.*sin(along*.093+1.3)-1.5*sin(seconds*.45+along*.02),along);
}
// 水膜顺着岸线连成长条，中间露出沙脊和几块干沙洲；浪线以外整片是浅水。
float stokksnesPool(vec2 q){
 vec2 s=vec2(q.x+.55*q.y,q.y-.55*q.x);
 float pool=texture(field,s*vec2(.0011,.0068)).r+.14*(texture(field,q*.019).a-.5);
 float bar=texture(field,s*vec2(.0024,.0125)+.71).a+.10*(texture(field,q*.031+.2).r-.5);
 float water=smoothstep(.31,.41,pool)*(1.-smoothstep(.60,.70,bar));
 return max(water,smoothstep(-1.,2.,stokksnesTide(q).x));
}
// 两道白沫，断断续续。
float stokksnesFoam(vec2 q){
 vec2 t=stokksnesTide(q);
 float torn=texture(field,q*.043+.4).r,soft=fwidth(t.x);
 float a=1.-smoothstep(.2,1.5+soft,abs(t.x-.8*sin(t.y*.31)));
 float b=1.-smoothstep(.1,.8+soft,abs(t.x-19.-6.*sin(t.y*.047+2.)));
 float ends=smoothstep(-40.,0.,t.y)*(1.-smoothstep(420.,700.,t.y));
 return max(a*(.45+.55*smoothstep(.28,.60,torn)),b*smoothstep(.40,.66,torn)*.7)*ends;
}
// 山影的粗轮廓：ray 打在几座主峰上返回 1。平面倒影没开时（中、低档）靠它，水面才不会整片映成天边的亮青色。
float stokksnesHill(vec2 p,vec3 ray,float soft){
 vec2 flat2=vec2(ray.x,-ray.z);float run=length(flat2);flat2/=max(.001,run);
 // 主峰的位置、高度和半宽取自高程格。
 float top=max(max(ridgeTan(p,vec2(693700.,425350.),815.,1000.,flat2),ridgeTan(p,vec2(694200.,424250.),420.,560.,flat2)),
   max(ridgeTan(p,vec2(694400.,424800.),594.,800.,flat2),ridgeTan(p,vec2(696000.,425100.),660.,760.,flat2)));
 top=max(top,max(ridgeTan(p,vec2(695300.,424800.),440.,800.,flat2),ridgeTan(p,vec2(696200.,426500.),600.,900.,flat2)));
 top*=1.+.20*(texture(field,vec2(atan(flat2.y,flat2.x)*2.3,.37)).r-.5);
 // 山脚之外是草滩和低丘，掠到底的反射线总落在陆地上；只有朝海那一侧是空的。
 top=max(top,.022*smoothstep(-.35,.15,dot(flat2,normalize(vec2(694900.,424900.)-p))));
 return 1.-smoothstep(top-soft,top+soft,ray.y/max(.001,run));
}
vec3 stokksnesFilm(vec3 color,vec2 p,vec3 V,float sand,float visibility,float fringe,float altitude,float dist){
 float area=stokksnesArea(p,fringe,altitude)*sand;
 if(area<.01)return color;
 vec2 q=p-vec2(695000.,423000.);
 float water=stokksnesPool(q)*area;
 // 薄水几乎是平的，只有一层细皱；风吹过的几片皱得明显些。
 vec2 at=vec2(local.x,-local.z);
 float ruffle=smoothstep(.45,.68,texture(field,q*.0083+.63).a)*smoothstep(.10,.45,wind);
 Waves waves=waterWaves(at,origin-vec2(500000.,400000.),dFdx(at),dFdy(at),vec3(0.,.03+.10*ruffle,.07+.25*ruffle),seconds);
 float rough=waves.rough+.0003;
 vec3 ray=waveMirror(V,waveNormal(waves.tilt),rough),mirror;
#if LOW_TERRAIN == 1
 mirror=horizonColor(ray);
#else
 skyBlur=min(5.,log2(1.+sqrt(rough)*.32*float(textureSize(cloudPhoto,0).x)));mirror=skyColor(ray,visibility);skyBlur=0.;
#endif
 mirror=mix(mirror,illuminate(vec3(.215,.205,.195),.45,visibility),stokksnesHill(p,ray,.012+.5*sqrt(rough))*.85);
#if LOW_TERRAIN != 1
 mirror=shoreMirror(mirror,V,waves.tilt,rough,dist,1.);
#endif
 float fres=waterFresnel(max(.02,V.y),rough);
 // 浸透的沙本身也更黑更亮；露出来的沙脊淡淡映一层。
 color*=1.-.22*area*(1.-water);
 color=mix(color,color*.6,water);
 color=sqrt(mix(color*color,mirror*mirror,water*fres+.30*area*(1.-water)*fres));
 color+=glitterTone()*visibility*sunGlitter(V,sun,waves.tilt,rough+.0008)*water;
 return mix(color,illuminate(vec3(.80,.83,.83),.6,visibility),stokksnesFoam(q)*area*.8*(1.-smoothstep(120.,360.,dist)));
}
`;
