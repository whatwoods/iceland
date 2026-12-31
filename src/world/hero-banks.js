export const ravineGLSL = `
vec3 ravine(inout vec3 N,vec3 view){
  vec2 q=local.xz;
  vec4 patchMap=texture(field,q*.019);
  if(st.z==80.25){
    // 两支水流在弯道分合，湿沙线随砾洲一起变化。
    float across=34.*(st.x-.5);
    vec4 bend=texture(field,vec2(0.,q.y*.009));
    float centre=5.4*sin(.057*q.y+3.*bend.r)+6.*(patchMap.a-.5);
    float fork=-5.*sin(q.y*.093+2.5)+2.*bend.r;
    float d=min(abs(across-centre)-1.8-4.*bend.a,abs(across-fork)-2.9*patchMap.r);
    float grain=texture(photoGround,vec3(q*.15,17.)).g;
    float bank=d+.92*(texture(field,q*.079).r-.5)+.69*(grain-.31);
    float toe=smoothstep(8.,17.,abs(across)+6.*(patchMap.r-.5));
    vec3 ash=mix(vec3(.47,.459,.421),vec3(.19,.192,.153),toe);
    ash*=(.49+1.3*grain)*(.81+.19*smoothstep(.0,1.6,bank))*(.7+.6*patchMap.r);
    float wave=texture(field,q*vec2(.41,.21)-vec2(0.,seconds*.27)).a;
    vec3 river=vec3(.137,.222,.227)*(.52+.81*wave)+.12*horizonColor(view);
    return mix(river,ash,smoothstep(-.33,.41,bank));
  }
  vec2 uv=vec2(q.y+.32*q.x,-local.y);
  vec4 groove=texture(field,uv*vec2(.067,.014));
  float mat=st.z>81.?1.:smoothstep(.80,.97,st.y+.31*(patchMap.a-.5)+.16*(groove.r-.5));
  vec3 turf=vec3(0.);
  if(mat>0.){
    vec2 t=st.z>81.?q:uv;
    float moss=rockTap(3.,t*.041).g;
    float cut=smoothstep(.33,.8,1.-N.y+.69*(patchMap.a-.5))*step(81.,st.z);
    turf=mix(vec3(.138,.195,.071),vec3(.384,.446,.183),patchMap.r)*(.34+1.70*moss);
    turf=mix(turf,vec3(.205,.188,.158)*(.18+1.97*moss),cut*.82);
    turf*=1.-.36*smoothstep(.38,.91,st.y)*step(81.,st.z);
    if(mat>=1.)return turf;
  }
  float side=smoothstep(.23,.77,abs(objectNormal.x));
  float grain=mix(rockTap(0.,vec2(q.x,-local.y)*.058).g,rockTap(0.,vec2(q.y,-local.y)*.058).g,side);
  float joint=smoothstep(.33,.57,groove.a+.17*grain);
  float seam=fract(local.y*.137+.81*patchMap.a+.36*groove.r);
  N=tilted(N,.64*grain+.24*joint);
  vec3 stone=mix(vec3(.205,.201,.197),vec3(.39,.345,.294),patchMap.a);
  stone*=(.31+2.38*grain)*(.61+.39*joint)*(.79+.21*smoothstep(.01,.19,seam));
  return mix(stone,turf,mat)*(.43+.57*smoothstep(.0,.67,st.y));
}
`;
