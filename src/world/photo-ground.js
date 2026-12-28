import layout from './imagery-layout.json';

// 三角网格角点只平移纹理，保留风纹和岩层方向。显式导数避免过渡边界取错 mip。
export const islandGLSL = `
uniform sampler2D islandPhoto;
vec3 islandColor(vec2 p,out vec2 detailUV){
 detailUV=vec2(-1.);
 vec2 worldUV=(p-vec2(${layout.island[0]}.,${layout.island[1]}.))/vec2(${layout.island[2]-layout.island[0]}.,${layout.island[3]-layout.island[1]}.);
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
// 在相机附近对局部米数求导。全岛坐标在车前会被舍入到同一个格点，
// 退化的取样椭圆在部分各向异性过滤器上会返回无效颜色。
export const footprintGLSL = `
struct Footprint {vec2 uv;vec2 dx;vec2 dy;};
Footprint footprint(vec2 uv){return Footprint(uv,dFdx(uv),dFdy(uv));}
void tileFootprints(vec2 meters,vec2 tileOrigin,mat2 rot,vec4 macro,vec4 basin,float dist,
                    out Footprint broadUV,out Footprint toneUV){
 vec2 startUV=rot*tileOrigin*.011;
 vec2 macroUV=rot*meters*.011+(macro.ar-.5)*.9+(basin.ra-.5)*2.;
 vec2 wanderUV=macroUV*.041+fract(startUV*.041);
 vec2 wanderDx=dFdx(wanderUV),wanderDy=dFdy(wanderUV);
 vec2 wander=vec2(0.);
 if(dist<155. && detailLevel>=.5)
   wander=textureGrad(field,wanderUV,wanderDx,wanderDy).ra*(1.-smoothstep(80.,155.,dist));
 broadUV=footprint(macroUV+wander*2.8+fract(startUV));
 toneUV=footprint(macroUV*.126+wander+fract(startUV*.126));
}
vec3 macroLayer(Footprint f,int layer){
 return textureGrad(photoGround,vec3(f.uv,float(layer)),f.dx,f.dy).rgb;
}
`;
export const photoGLSL = `
uniform highp sampler2DArray photoResponse;
${footprintGLSL}
${islandGLSL}
${surveyGLSL}float lakeBoundary(vec2 point,vec2 base,ivec4 ids,float water,vec2 surveyUV,vec3 color,float distanceToEye){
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
vec2 jitter(vec2 p){
 vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
 q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);
}
struct Sample {vec3 color;vec4 response;float height;};
// 三个角点各平移一次。按权重和高度取胜，不做平均，石子和草茎不会糊；权重小的角点不取图。
Sample scan(int layer,vec2 uv,vec2 gradientsX,vec2 gradientsY,Footprint broadUV,Footprint toneUV,float dist){
 Sample s=Sample(vec3(0.),vec4(.50,.50,.76,.92),0.);
 if(dist>=155. || detailLevel<.5){
   vec4 c=textureGrad(photoGround,vec3(uv,float(layer)),gradientsX,gradientsY);
   s.color=mix(c.rgb,macroLayer(broadUV,layer),.40);
   s.height=(c.a-.50)*2.;
 }else{
 vec2 grid=vec2(xy.x-xy.y*.57735,xy.y*1.1547)*(.29*.68);
 vec2 base=floor(grid),f=fract(grid);
 float flip=step(1.,f.x+f.y);
 vec2 d=vec2(1.-2.*flip);
 f=mix(f,1.-f,flip);
 vec2 a=base+flip;
 vec3 weights=vec3(1.-f.x-f.y,f.x,f.y);
 float top=max(weights.x,max(weights.y,weights.z));
 vec4 c=vec4(0),r=vec4(0);float total=0.;
 // 沙、碎石和雪的取景放大一倍，近处才有颗粒；草和苔的原图已是实地大小。
 float zoom=(layer==1||layer==2||layer==7)?2.:1.;
 for(int i=0;i<3;i++){
   if(weights[i]<top-.24)continue;
   // ANGLE 的 D3D11 编译器会把动态索引的局部角点数组编译成无效字节码。
   vec2 corner=i==0?a:i==1?a+vec2(d.x,0.):a+vec2(0.,d.y);
   vec3 st=vec3(uv*zoom+jitter(corner),float(layer));
   vec4 q=textureGrad(photoGround,st,gradientsX*zoom,gradientsY*zoom);
   float k=max(0.,weights[i]-top+.24*(.35+.65*q.a));
   k*=k;
   c+=k*q;total+=k;
   r+=k*textureGrad(photoResponse,st,gradientsX*zoom,gradientsY*zoom);
 }
 c/=total;r/=total;
 // 苔和草近看还要有绒毛和茎叶的粗细：同一层缩小四倍，只取高度
 if(zoom<1.5&&dist<34.){
   float fuzz=textureGrad(photoGround,vec3(uv*4.,float(layer)),gradientsX*4.,gradientsY*4.).a*2.-1.5;
   c.rgb*=1.+.62*fuzz*(1.-smoothstep(9.,34.,dist));
 }
 vec3 broadColor=macroLayer(broadUV,layer);
 vec3 landscapeTone=macroLayer(toneUV,layer);
 vec3 macro=mix(broadColor,landscapeTone,.32+.36*smoothstep(600.,4000.,dist));
 float broad=.06+.58*smoothstep(23.,490.,dist);
 // 缝隙压暗一点，正午没有影子时颗粒也立得起来
 c.rgb*=mix(1.,.80+.40*c.a,1.-smoothstep(8.,60.,dist));
 s.color=mix(c.rgb,macro,broad);s.response=r;s.height=(c.a-.50)*2.;
 if(dist>80.){
   vec4 wide=textureGrad(photoGround,vec3(uv,float(layer)),gradientsX,gradientsY);
   float fade=smoothstep(80.,155.,dist);
   s.color=mix(s.color,mix(wide.rgb,broadColor,.40),fade);
   s.response=mix(s.response,vec4(.50,.50,.76,.92),fade);
   s.height=mix(s.height,(wide.a-.5)*2.,fade);
 }
 }
 return s;
}
`;
