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
    turf=mix(vec3(.138,.195,.071),vec3(.384,.446,.183),patchMap.r)*(.34+1.70*moss);
    if(st.z>81.){
      // 草皮沿陡坡断开，风干的草缘在落石带上方形成土黄色斑块。
      vec4 tuft=texture(field,q*vec2(.068,.114)+patchMap.ar*.24);
      vec4 rock=texture(photoGround,vec3(q*.105,18.));
      float wear=.82*(1.-N.y)+.75*(patchMap.a-.5)+.48*(tuft.r-.5)+.39*(rock.a-.75);
      float bare=smoothstep(.34,.56,wear);
      float dry=smoothstep(.49,.78,.54*tuft.a+.46*patchMap.g+.34*wear);
      turf=mix(turf,vec3(.408,.37,.186)*(.47+1.49*moss),dry*.61);
      turf*=.81+.33*tuft.r;
      vec3 outcrop=vec3(.247,.242,.218)*(.18+2.17*rock.g+.42*rock.a);
      N=tilted(N,mix(.21*moss,.81*rock.a,bare));
      return mix(turf,outcrop,bare)*(1.-.36*smoothstep(.38,.91,st.y));
    }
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

export const shingleGLSL = `
vec3 wetShore(inout vec3 N,vec3 view,bool beach){
  vec2 q=local.xz;
  vec4 bar=texture(field,q*vec2(.027,.051));
  vec4 pool=texture(field,q*vec2(.071,.18)+bar.ar*.19);
  vec4 grit=texture(photoGround,vec3(mat2(.22,.18,-.18,.22)*q*(beach?1.:1.94),2.));
  float g,relief;
  if(beach){
    float stone=texture(photoGround,vec3(q*.113+bar.ar*.049,17.)).g;
    g=mix(grit.g,stone,smoothstep(.18,.67,bar.a));
    relief=g*.042;
  }else{
    // 扫描图的 alpha 以 .75 为基面。沿局部视线偏移，限制掠射时的位移，保持原始像素足迹。
    vec2 uv=q*.236+bar.ar*.012;
    vec2 dx=dFdx(uv),dy=dFdy(uv);
    vec2 ray=vec2(dot(view,axisX),dot(view.xz,vec2(-axisX.z,axisX.x)));
    ray*=.032/max(.26,abs(view.y));
    float height=texture(photoGround,vec3(uv,17.)).a-.75;
    vec4 stone=textureGrad(photoGround,vec3(uv-ray*height,17.),dx,dy);
    float cover=.36+.57*smoothstep(.18,.71,bar.a);
    g=mix(grit.g,stone.g,cover);
    relief=mix(grit.g*.036,(stone.a-.65)*.115,cover);
    g*=.94+.49*(stone.a-.75);
  }
  float level=beach?(q.y-40.)*.009+.40*(bar.a-.5):
    .154-.014*abs(q.x+13.-q.y*.165)+.40*(bar.r-.5);
  float h=level+.39*(pool.r-.5)+.31*(pool.a-.5)-.34*(g-.31);
  float wet=smoothstep(-.24,.19,h);
  float water=smoothstep(.065,.24,h);
  N=tilted(N,relief*(1.-water));
  vec3 gravel=(beach?vec3(.183,.184,.187):vec3(.386,.39,.394))*max(.32,3.3*g-.15);
  vec3 colour=gravel*(1.-.29*wet);
  vec2 ripple=texture(field,q*vec2(.64,1.4)+vec2(.05,-.25)*seconds).ra-.5;
  vec3 sky=horizonColor(view);
  float glint=clamp(.21+.85*ripple.x+.4*ripple.y,0.,1.);
  vec3 shallow=mix(vec3(.115,.181,.185),sky,.31+.32*glint);
  return mix(colour+sky*(wet*.085*glint),shallow,water*(beach?.41:.77));
}
`;

export function blackShore(m, grade) {
  m.grid(108, 36, (u, v) => {
    const x = 180 * (u - .5), z = 6 + v * 49;
    const edge = Math.min(1, 14 * Math.min(u, v, 1 - u, 1 - v));
    return [x, grade(x, z) + .26 * edge - .15, z];
  }, 0xffffff, 89);
}

export const hexagonsGLSL = shingleGLSL + `
vec3 relief(inout vec3 N,vec3 view){
  if(st.z==89.)return wetShore(N,view,true);
  vec2 q=abs(objectNormal.y)>.7?local.xz:vec2(local.x+.57*local.z,local.y);
  vec4 weather=texture(field,q*vec2(.116,.032));
  if(c.g>1.55*c.b){
    float grass=texture(photoGround,vec3(q*.24,3.)).g;
    return mix(vec3(.163,.212,.104),vec3(.34,.36,.184),weather.a)*(.54+1.46*grass);
  }
  float grain=texture(photoGround,vec3(q*.27,2.)).g;
  float crack=fract(local.y*.43+.49*weather.r+1.63*floor(local.x*1.2));
  float joint=1.-smoothstep(.0,.029,min(crack,1.-crack));
  N=tilted(N,.034*grain-.009*joint);
  float damp=smoothstep(-7.,-1.,local.y+2.*weather.a);
  vec3 colour=mix(vec3(.46,.5,.55),vec3(.91,.92,.95),damp)*c;
  // 洞口的背衬接收滩面的散射光，柱缝在洞底仍然可辨。
  float cave=(1.-smoothstep(7.3,10.8,abs(local.x+34.)))*(1.-smoothstep(1.6,3.8,local.y));
  float flute=fract(1.26*local.x+.14*weather.a);
  vec3 inside=vec3(.092,.105,.118)*(.59+.64*flute)*(.52+.48*smoothstep(.0,.08,flute));
  colour=mix(colour,inside,cave);
  return colour*(.63+1.08*grain)*(.64+.63*weather.r)*(1.-.23*joint);
}
`;
