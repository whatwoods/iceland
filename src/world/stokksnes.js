// 西角山前的黑沙滩退潮后铺着一层薄水，映出天和整座山。没有平面反射，山影按几座主峰的方位和仰角画。
export const stokksnesGLSL = `
float ridgeTan(vec2 from,vec2 peak,float high,float wide,vec2 ray){
 vec2 d=peak-from;float len=length(d);
 float off=acos(clamp(dot(ray,d/len),-1.,1.))/atan(wide,len);
 return high/len*max(0.,1.-.55*off-.45*off*off);
}
vec3 stokksnesMirror(vec3 color,vec2 p,vec3 V,float sand,float visibility,float fringe,float altitude){
 float area=(1.-smoothstep(1800.,2800.,length(p-vec2(695263.,423172.))))*sand*(1.-smoothstep(5.,9.,altitude))*smoothstep(-1.,4.,fringe);
 if(area<.01)return color;
 vec2 q=p-vec2(695000.,423000.);
 // 水膜顺着岸线连成长条，中间露出几道沙脊。
 float pool=texture(field,vec2(q.x+.35*q.y,q.y-.35*q.x)*vec2(.0021,.0064)).r+.35*(texture(field,q*.019).a-.5);
 float water=smoothstep(.47,.57,pool)*area;
 vec2 rip=texture(field,q*.11+seconds*vec2(.011,.007)).ra-.5;
 vec3 ray=reflect(-V,normalize(vec3(rip.x*.035,1.,rip.y*.035)));ray.y=max(.004,ray.y);ray=normalize(ray);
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
 return mix(color,mirror,water*clamp(fres,0.,.82));
}
`;
