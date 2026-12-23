// 西角山前的黑沙滩退潮后铺着一层薄水，映出天和整座山。没有平面反射，山影按几座主峰的方位和仰角画。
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
vec3 stokksnesMirror(vec3 color,vec2 p,vec3 V,float sand,float visibility,float fringe,float altitude){
 float area=stokksnesArea(p,fringe,altitude)*sand;
 if(area<.01)return color;
 vec2 q=p-vec2(695000.,423000.);
 float water=stokksnesPool(q)*area;
 vec2 rip=texture(field,q*.11+seconds*vec2(.011,.007)).ra-.5;
 // 风吹过的水面起细波纹，倒影在那几片上碎开。
 float near=1.-smoothstep(.15,.9,fwidth(q.x)+fwidth(q.y));
 float ruffle=smoothstep(.45,.68,texture(field,q*.0083+.63).a);
 float wave=sin(dot(q,vec2(2.3,3.6))+9.*rip.x+seconds*1.7)*(.020+.085*ruffle)*near;
 vec3 ray=reflect(-V,normalize(vec3(rip.x*(.04+.10*ruffle)+wave*.55,1.,rip.y*(.04+.10*ruffle)+wave)));ray.y=max(.004,ray.y);ray=normalize(ray);
 vec3 mirror=skyColor(ray,visibility);
 vec2 flatRay=vec2(ray.x,-ray.z);float run=length(flatRay);flatRay/=max(.001,run);
 float top=max(max(ridgeTan(p,vec2(696160.,424980.),845.,620.,flatRay),ridgeTan(p,vec2(695770.,424840.),700.,480.,flatRay)),
   max(ridgeTan(p,vec2(695010.,424700.),500.,800.,flatRay),ridgeTan(p,vec2(694770.,426200.),490.,900.,flatRay)));
 top*=1.+.20*(texture(field,vec2(atan(flatRay.y,flatRay.x)*2.3,.37)).r-.5);
 float hill=1.-smoothstep(top-.006,top+.006,ray.y/max(.001,run));
 mirror=mix(mirror,illuminate(vec3(.215,.205,.195),.45,visibility),hill*.92);
 float fres=.09+.91*pow(1.-max(0.,V.y),4.);
 // 浸透的沙本身也更黑更亮。
 color*=1.-.22*area*(1.-water);
 color=mix(color,color*.55,water);
 // 露出来的沙也浸着水，淡淡映一层。
 color=mix(color,mirror,max(water,.38*area)*clamp(fres,0.,.82));
 return mix(color,illuminate(vec3(.80,.83,.83),.6,visibility),stokksnesFoam(q)*area*.8);
}
// 低画质：不算山影和波纹，水洼只反天边的颜色。
vec3 stokksnesCheap(vec3 color,vec2 p,vec3 V,float visibility,float fringe,float altitude){
 float area=stokksnesArea(p,fringe,altitude);
 if(area<.01)return color;
 vec2 q=p-vec2(695000.,423000.);
 float water=stokksnesPool(q)*area;
 color=mix(color,color*.6,water);
 color=mix(color,horizonColor(vec3(-V.x,max(.02,V.y),-V.z)),water*clamp(.09+.91*pow(1.-max(0.,V.y),4.),0.,.7));
 return mix(color,illuminate(vec3(.80,.83,.83),.6,visibility),stokksnesFoam(q)*area*.7);
}
`;
