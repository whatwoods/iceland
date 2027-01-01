import { lakeIslands } from './hero-myvatn.js';
import layout from './imagery-layout.json';

// 全岛真彩色和重点区域的高分辨率影像共用一张图。
export const islandUVGLSL = `
vec2 islandUV(vec2 p){
 return (p-vec2(${layout.island[0]}.,${layout.island[1]}.))/vec2(${layout.island[2]-layout.island[0]}.,${layout.island[3]-layout.island[1]}.);
}
`;
export const islandGLSL = `
uniform sampler2D islandPhoto;
${islandUVGLSL}
vec3 islandColor(vec2 p,out vec2 detailUV){
 detailUV=vec2(-1.);
 vec2 worldUV=islandUV(p);
 vec2 uv=vec2(worldUV.x,(1.-worldUV.y)*.5);
 vec2 texel=1./vec2(textureSize(islandPhoto,0));
 vec3 wide=texture(islandPhoto,clamp(uv,texel,vec2(1.,.5)-texel)).rgb;
 const vec2 centers[${layout.centers.length}]=vec2[${layout.centers.length}](${layout.centers.map(([x,y]) => 'vec2('+x+'.,'+y+'.)').join(',')});
 vec2 span=vec2(${layout.width}.,${layout.height}.);
 vec2 dx=dFdx(p)/span*vec2(1./3.,-.25),dy=dFdy(p)/span*vec2(1./3.,-.25);
 for(int i=0;i<${layout.centers.length};i++){
   vec2 local=(p-centers[i])/span+.5;
   vec2 edge=min(local,1.-local);
   if(min(edge.x,edge.y)>0.){
     vec2 st=vec2((float(i%3)+local.x)/3.,.5+(float(i/3)+1.-local.y)*.25);
     if(min(edge.x,edge.y)>.07)detailUV=st;
     return mix(wide,textureGrad(islandPhoto,st,dx,dy).rgb,smoothstep(0.,.06,min(edge.x,edge.y)));
   }
 }
 return wide;
}
vec3 islandColor(vec2 p){vec2 unused;return islandColor(p,unused);}
`;
// 卫星图负责地块颜色，路面的细节来自近景采样。
export const surveyGLSL = `
vec3 surveyColor(vec3 ground,vec3 aerial,float strength){
 float luma=dot(aerial,vec3(.24,.63,.13));
 float grain=dot(ground,vec3(.24,.63,.13));
 vec3 tone=aerial*(1.10+.18*(1.-luma))+vec3(.018,.023,.016);
 return mix(ground,tone*(.77+.81*grain),strength*smoothstep(.016,.07,luma));
}
`;
export const lakeGLSL = `
float lakeBoundary(vec2 point,vec2 base,ivec4 ids,float water,vec2 surveyUV,vec3 color,float distanceToEye){
 ${lakeIslands}
 if(surveyUV.x<0.||distanceToEye<420.||water<=.005||water>=.995)return water;
 vec4 wet=vec4(equal(ids,ivec4(1)));
 float count=dot(wet,vec4(1.));
 vec2 wetCorner=vec2(wet.y+wet.w,wet.z+wet.w);
 vec2 wetCenter=wetCorner/count,landCenter=(vec2(2.)-wetCorner)/(4.-count);
 vec2 toward=wetCenter-landCenter;
 // 100 米水域格只指示哪一面是岸；在已有卫星图上比较两面的实测颜色，保留湾汊。
 vec2 scale=vec2(1./(3.*${layout.width}.),-1./(4.*${layout.height}.));
 vec2 anchor=surveyUV+(base-point)*scale;
 vec3 lake=textureLod(islandPhoto,anchor+(wetCenter+.34*toward)*100.*scale,.75).rgb;
 vec3 bank=textureLod(islandPhoto,anchor+(landCenter-.34*toward)*100.*scale,.75).rgb;
 vec3 delta=lake-bank;
 float contrast=dot(delta,delta);
 float match=clamp(.5+dot(color-(lake+bank)*.5,delta)/max(.0001,contrast),0.,1.);
 float strength=smoothstep(.002,.018,contrast)*smoothstep(420.,1150.,distanceToEye);
 return mix(water,match,strength*3.8*water*(1.-water));
}
`;
// 只对局部坐标求导。原点按1024 米跳动，两种频率的相位都在跳动前折回。
export const footprintGLSL = `
struct Footprint {vec2 uv;vec2 dx;vec2 dy;};
Footprint footprint(vec2 uv){return Footprint(uv,dFdx(uv),dFdy(uv));}
void tileFootprints(vec2 meters,vec2 anchor,mat2 turn,vec4 macro,vec4 basin,float dist,
                    out Footprint a,out Footprint b){
 a=footprint(meters/13.);
 b=footprint(turn*meters/72.);
 a.uv+=fract(mod(anchor,13.)/13.);
 b.uv+=fract(turn*mod(anchor,360.)/72.);
}
vec4 scanFootprint(Footprint f,int layer){
 return textureGrad(photoGround,vec3(f.uv,float(layer)),f.dx,f.dy);
}
vec3 macroLayer(Footprint f,int layer){return scanFootprint(f,layer).rgb;}
`;
export const photoGLSL = `
uniform highp sampler2DArray photoResponse;
${footprintGLSL}
${surveyGLSL}
// 苔垫的高度和亮度来自同一块扫描，细碎石用另一组方向和尺度。
vec3 slopeScan(vec2 p,vec2 dx,vec2 dy,out vec2 tilt){
 vec3 st=vec3(p*.16,16.);
 vec4 pad=textureGrad(photoGround,st,dx*.16,dy*.16);
 vec4 nap=textureGrad(photoResponse,st,dx*.16,dy*.16);
 mat2 turn=mat2(.24,.18,-.18,.24);
 vec4 chips=textureGrad(photoGround,vec3(turn*p,17.),turn*dx,turn*dy);
 tilt=nap.rg-.5;
 return vec3(pad.g-.42,pad.a-.75,dot(chips.rgb,vec3(.28,.58,.14))-.29+.45*(chips.a-.75));
}
#if LOW_TERRAIN == 1
${islandGLSL}
#endif
vec2 jitter(vec2 p){
 vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
 q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);
}
`;
