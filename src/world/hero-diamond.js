// 只在冰川出海口的缓坡上延长冲程，和外海共用破浪周期、退水相位。
export const iceSwash = `
 if(coastalPixel&&abs(fringe)<17.&&surfZone>0.&&altitude<1.8){
   vec2 delta=xy-vec2(637822.,396391.);
   float zone=(1.-smoothstep(137.,330.,length(delta)))*(1.-smoothstep(.76,1.65,altitude));
   if(zone>0.){
     float flow=surf.reach*.72+3.1+2.1*middle.r+1.5*stones.a-fringe;
     float lace=texture(photoGround,vec3(delta*.23+vec2(.017,-.061)*seconds+stones.ra*.076,10.)).g;
     float wash=flow+.63*(lace-.5)+.36*(clods.r-.5);
     float wet=1.-smoothstep(7.,12.,fringe+.71*clods.a);
     vec3 glint=horizonColor(reflect(-V,normalize(vec3(.046*(clods.r-.5),1.,.054*(stones.r-.5)))));
     vec3 sand=mix(col*vec3(.43,.46,.49),glint,.036+.45*waterFresnel(V.y,.02));
     vec3 glass=mix(sand,glint,.19+.32*waterFresnel(V.y,.04));
     float cap=1.-smoothstep(.38,2.42,abs(wash-.31));
     float foam=smoothstep(.35,.81,lace+.43*cap+.21*stones.a)*(.81*cap+.09);
     glass=mix(glass,illuminate(vec3(.81,.85,.86)*(.64+.53*lace),.74,visibility),foam);
     vec3 beach=mix(mix(col,sand,wet),glass,smoothstep(-.18,.19,wash));
     col=mix(col,beach,zone*smoothstep(-4.,1.,fringe)*(1.-snowCover));
   }
 }`;
