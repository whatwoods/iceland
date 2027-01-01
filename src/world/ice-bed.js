// DEM 仍留有旧冰面，顺着实测岸线压回湖面。冰崖网格和车轮在这层底面上取较高者。
export const iceBedGLSL = `
uniform bool iceBed;
float lakeCut(vec2 p){
 vec2 q=p-vec2(632800.,403200.);
 vec2 uv=(mat2(.8,.6,.6,-.8)*q+vec2(2560.,1600.))*.1;
 if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(511.))))return 0.;
 return textureLod(geoMaps,vec3((uv+vec2(1024.5,.5))/vec2(textureSize(geoMaps,0).xy),4.),0.).r;
}`;

export const calvingReflectionGLSL = `
float frontAt(float u,float row){
 vec2 uv=vec2(1024.5+clamp((u+2250.)/7.5,0.,600.),512.5+row);
 return textureLod(geoMaps,vec3(uv/vec2(textureSize(geoMaps,0).xy),4.),0.).r*255.;
}
vec3 glacierEcho(vec3 liquid,vec2 p,vec3 eye,float light){
 mat2 axis=mat2(.8,.6,.6,-.8);
 vec2 q=axis*(p-vec2(632800.,403200.));
 vec2 look=axis*vec2(eye.x,-eye.z);
 if(look.y<=.05||abs(q.x)>2900.||q.y>1850.||q.y< -720.||eye.y>.52)return liquid;
 vec2 swell=textureLod(field,q*vec2(.006,.026)+seconds*.001,0.).ra-.5;
 vec2 ripple=textureLod(field,q*vec2(.027,.15)-seconds*.003,1.).ra-.5;
 float d=(q.y+720.-4.*frontAt(q.x,0.))/look.y;
 float u=q.x-d*look.x;
 d=max(0.,(q.y+720.-4.*frontAt(u,0.))/look.y);
 u=q.x-d*look.x+(swell.x*.18+ripple.y*.075)*d;
 float h=frontAt(u,1.)/1.5;
 float y=d*(eye.y+swell.y*.038+ripple.x*.041);
 float coverage=(1.-smoothstep(1230.,1620.,abs(u)))*(1.-smoothstep(1040.,1870.,d));
 coverage*=smoothstep(.05,.42,look.y)*(1.-smoothstep(.24,.52,eye.y));
 float shade=frontAt(u,2.)/255.;
 float wall=1.-smoothstep(.66,1.42,y/max(6.,h));
 vec3 reflected=mix(vec3(.21,.37,.43),vec3(.55,.65,.68),smoothstep(.04,.98,y/max(h,6.)));
 reflected*=.54+.64*shade+.37*swell.x+.19*ripple.x;
 vec3 tint=mix(vec3(.11,.206,.245),reflected,wall*.78);
 return mix(liquid,illuminate(tint,.55,light),coverage*(.88+.08*wall));
}`;
