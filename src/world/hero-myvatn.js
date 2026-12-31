// 米湖南岸百米格内的浅湾与步道。陆地和水面通道共用同一条边界。
export const myvatn = `
 vec2 shorePoint=xy-vec2(590974.,565134.);
 float skuta=1.-smoothstep(340.,580.,length(shorePoint));
 if(skuta>0.&&inland>.02&&inland<.99){
   vec2 shoreNoise=textureLod(field,shorePoint*.0024,1.).ar-.5;
   float inlet=textureLod(field,shorePoint*.011+.09*shoreNoise,1.).r-.5;
   inland=clamp(inland+skuta*inland*(1.-inland)*(.53*shoreNoise.x+.32*shoreNoise.y+.18*inlet),0.,1.);
 }
 float stillLake=winter<.01?1.-smoothstep(790.,1420.,length(shorePoint)):0.;`;

export const myvatnBank = `
 if(skuta>0.&&inland<.57){
   vec2 q=shorePoint;
   vec2 broad=texture(field,q*.00175).ar;
   vec2 grass=texture(photoGround,vec3(q*.075+.048*broad,3.)).gr;
   float hummock=.45*grass.r+.55*broad.x;
   vec3 turf=mix(vec3(.272,.325,.151),vec3(.445,.424,.232),smoothstep(.1,.9,hummock));
   turf*=.68+.74*grass.r;
   turf*=mix(vec3(1.),vec3(1.28,.86,.59),autumn);
   float edge=smoothstep(.28,.5,inland);
   turf=mix(turf,vec3(.154,.145,.089)*(.61+grass.g),edge);
   // 西侧登顶路线到湖汊间的环线。
   vec2 r=(q+vec2(135.,-9.))/vec2(102.,136.);
   float trail=abs(length(r)-1.+.053*sin(q.y*.056)+.052*(broad.y-.5))*117.;
   float walked=(1.-smoothstep(.81,1.85,trail))*(1.-smoothstep(.19,.34,inland));
   turf=mix(turf,vec3(.61,.54,.416)*(.75+.51*grass.g),walked);
   col=mix(col,illuminate(turf,diffuse,visibility),skuta*(1.-snowCover)*(.63+.37*walked));
 }`;

// 米湖南岸无海浪和辫流。湖面沿用平面倒影，浅滩保留水底色，冬天仍走结冰分支。
export const lakeReflection = `
 if(stillLake>0.&&inland>.44){
   vec2 wave=(texture(field,shorePoint*.047+vec2(.032,.017)*seconds).ra-.5)*(.018+.049*wind);
   vec3 R=reflect(-V,waveNormal(wave));
   vec3 sky=horizonColor(R);
#if LOW_TERRAIN != 1
   sky=shoreMirror(sky,V,wave,.003,dist,1.);
#endif
   float f=waterFresnel(clamp(V.y+dot(wave,V.xz),.01,1.),.012);
   vec3 shallows=mix(vec3(.228,.287,.235),vec3(.101,.177,.201),smoothstep(.47,.84,inland));
   vec3 body=illuminate(shallows,.55,visibility);
   vec3 lake=sqrt(mix(sky*sky,body*body,(1.-f)*(.995-.26*reflectedShare)));
   lake+=glitterTone()*visibility*sunGlitter(V,sun,wave,.012)*(1.-reflectedShare);
   col=mix(col,lake,stillLake*smoothstep(.478,.522,inland));
 }`;
