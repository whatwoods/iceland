export const airfieldGLSL = `
uniform bool atAirport;
float pavingDepth(vec2 p){
 vec2 uv=(p-vec2(320400.,389200.))*.4;
 if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1663.))))return -8.;
 vec2 st=(uv+vec2(1024.5,.5))/vec2(textureSize(geoMaps,0).xy);
 return textureLod(geoMaps,vec3(st,4.),0.).r*(255./16.)-8.;
}`;

export const runwayGLSL = `
// 两端采用同一组米制坐标。纵向从入口往跑道中间量，横向右正左负。
vec2 stripFrame(vec2 v,vec2 axis){
 return vec2(dot(v,vec2(axis.y,-axis.x)),dot(v,axis));
}
float paintBox(vec2 p,vec2 size,vec2 aa){
 vec2 edge=clamp(.5+(size-abs(p))/aa,0.,1.)*min(vec2(1.),2.*size/aa);
 return edge.x*edge.y;
}
float runwayNumber(vec2 p,int digit,vec2 aa){
 p.y-=60.;
 if(digit==1){
   float flag=paintBox(p-vec2(-1.9,11.8),vec2(1.6,1.7),aa);
   return max(flag,paintBox(p,vec2(1.05,15.),aa));
 }
 float outer=paintBox(p,vec2(3.,15.),aa);
 vec2 q=abs(p);
 outer*=1.-smoothstep(16.3-aa.x,16.3+aa.x,q.x+q.y);
 if(digit==0)return outer*(1.-paintBox(p,vec2(1.,12.),aa));
 if(digit==2){
   float cut=paintBox(vec2(p.x-(p.y>0.?-1.:1.),q.y-6.75),vec2(2.,5.25),aa);
   return outer*(1.-cut);
 }
 float hole=paintBox(vec2(p.x,q.y-6.75),vec2(1.,5.25),aa);
 if(digit==9)hole=max(hole,paintBox(p+vec2(1.,6.75),vec2(2.,5.25),aa));
 return outer*(1.-hole);
}
vec3 airfieldSurface(vec3 grass,vec2 meters,float snow,inout vec3 normal){
 float depth=pavingDepth(xy);
 vec2 aa=max(fwidth(meters),vec2(.018));
 float span=max(aa.x,aa.y);
 float edge=clamp(span*.38,.06,5.);
 if(depth<=-edge)return grass;
 vec2 a=stripFrame(meters+(origin-vec2(323432.94,389600.32)),vec2(.058164,.998307));
 vec2 b=stripFrame(meters+(origin-vec2(321143.88,392024.)),vec2(.998356,-.057331));
 bool ns=abs(a.x)<30.&&a.y> -144.&&a.y<3079.;
 vec2 p=ns?a:b;
 float len=ns?3055.81:3063.71;
 bool reverseEnd=p.y>len*.5;
 if(reverseEnd)p=vec2(-p.x,len-p.y);
 float x=abs(p.x),y=p.y;
 vec2 w=max(fwidth(p),vec2(.018));
 // 微表面只用浮动原点内的米数。绝对坐标在此处已经量化到 3.125 厘米。
 vec2 tile=meters*.76+fract(mod(origin,100.)*.76);
 vec2 dx=dFdx(meters),dy=dFdy(meters);
 vec4 grit=textureGrad(photoGround,vec3(tile,11.),dx*.76,dy*.76);
 float grain=dot(grit.rgb,vec3(.28,.58,.14))-.35;
 float close=1.-smoothstep(.012,.10,span);
 float slab=smoothstep(6.,7.7,depth);
 mat2 turn=mat2(.8,.6,-.6,.8);
 vec4 wear=texture(field,a*vec2(.043,.019));
 vec4 stain=texture(field,turn*a*.012+wear.rr*.013);
 vec4 speck=textureGrad(photoGround,vec3(turn*(meters*.47+mod(origin,500.)*.47),11.),turn*dx*.47,turn*dy*.47);
 float fleck=dot(speck.rgb,vec3(.27,.6,.13))-.34;
 vec2 soil=texture(field,turn*a*.083+stain.ra*.06).ra;
 float grime=smoothstep(.55,.86,.39*stain.r+.34*soil.r+.27*soil.y+.28*fleck);
 vec2 joint=abs(mod(a+(.005*soil.y+.013*wear.r),6.)-3.);
 vec2 width=max(fwidth(a),vec2(.003));
 vec2 line=clamp(.5+(.014-joint)/width,0.,1.)*min(vec2(1.),.028/width);
 float crack=max(line.x,line.y);
 float rim=(1.-smoothstep(.01,.14,min(joint.x,joint.y)))*close;
 vec3 road=mix(vec3(.326,.326,.316),vec3(.535,.523,.495),slab);
 road*=1.+(1.37-.52*slab)*grain+(.24+.46*slab)*fleck+.09*(stain.r-.5)+.18*(soil.r-.5)-.28*grime-.25*wetness;
 road*=1.-(.13+.5*slab)*crack-rim*(.06+.18*wear.a);
 road+=close*.088*(grit.a*2.-1.5);
 if(close>0.){
   vec2 bump=textureGrad(photoResponse,vec3(tile,4.),dx*.76,dy*.76).rg-.5;
   normal=normalize(normal+vec3(bump.x,0.,-bump.y)*close);
 }
 float paint=0.,black=0.,yellow=0.;
 if(x<30.&&y> -150.){
   if(y>=0.){
     paint=paintBox(vec2(x-29.55,0.),vec2(.45,100.),w);
     if(y<100.){
       float bars=paintBox(vec2(mod(x,3.6)-2.7,y-21.),vec2(.9,15.),w);
       if(x<28.8)paint=max(paint,bars);
       int number=ns?(reverseEnd?19:1):(reverseEnd?28:10);
       int digit=p.x<0.?number/10:number%10;
       if(x<10.)paint=max(paint,runwayNumber(p-vec2(p.x<0.?-5.:5.,0.),digit,w));
     }
     if(y>=87.)paint=max(paint,paintBox(vec2(x,mod(y-87.,60.)-15.),vec2(.45,15.),w));
     // 入口后每 150 米一组，瞄准点附近省去一组。
     float station=floor((y+55.)/150.);
     if(station>=1.&&station<=6.&&station!=3.){
       float count=station<3.?3.:station==4.?2.:1.;
       if(x>=9.&&x<9.+3.3*count)
         paint=max(paint,paintBox(vec2(mod(x-9.,3.3)-.9,y-150.*station-11.25),vec2(.9,11.25),w));
     }
     paint=max(paint,paintBox(vec2(x-13.,y-425.),vec2(4.,25.),w));
     float touch=smoothstep(80.,350.,y)*(1.-smoothstep(480.,1260.,y));
     float streak=texture(field,vec2(p.x*.39,p.y*.009)).r;
     black=touch*(.16+.74*streak)*(.25+.75*wear.g)*(1.-smoothstep(1.,7.,abs(x-5.1)+wear.a));
   }else{
     yellow=paintBox(vec2(mod(y-x*.65,30.)-15.,0.),vec2(.65,100.),w.yx);
   }
 }else if(abs(depth-.2)<1.)yellow=1.-smoothstep(.07,.22+min(.3,span),abs(depth-.2));
 road=mix(road,vec3(.91,.898,.83),paint*clamp(.73+.38*(wear.b-.5)+grain*.74,.24,.98));
 road=mix(road,vec3(.94,.65,.21),yellow*(.65+.25*wear.g+.6*grain)*(1.-smoothstep(.3,2.,span)));
 road*=1.-black;
 float coverage=smoothstep(-edge,edge,depth)*(1.-snow);
 normal=normalize(mix(normal,landNormal,coverage*.85));
 return mix(grass,road,coverage);
}`;
