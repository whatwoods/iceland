import { reflectionEdgeGLSL } from '../render/scene-color.js';

// 小桥两头接碎石路。沿实际桥面断面补路缘和护墙，避开桥头的黑黄标。
export function bridgeEdge(m, site, ground, base) {
  const { x, y, cs, sn } = site;
  const hit = ground.roads.nearest(x - 26 * cs, y - 26 * sn, 8);
  if (!hit?.s.edge.attr[4]) return;
  for (const s of hit.s.edge.segs) for (const sign of [-1, 1]) {
    const at = (u, d, up) => {
      const k = sign * (s.half + .60 + d) / s.len;
      const a = s.x + s.dx * u - s.dy * k - x, b = s.y + s.dy * u + s.dx * k - y;
      return [a * cs + b * sn, ground.roadHeight(s, u) + .04 - base + up, a * sn - b * cs];
    };
    const n = Math.ceil(s.len);
    m.grid(n, 4, (u, v) => {
      const t = Math.round(4 * v);
      return at(u, [-.42, -.25, -.25, .2, .2][t], [-.12, .07, .59, .59, -.78][t]);
    }, 0xb3b0a9, 61);
    for (let i = 0; i < n; i++)
      m.barrier(at(i / n, -.025, 0), at((i + 1) / n, -.025, 0), -.78, .59, 'concrete', .225);
  }
}

// 下游缓流先在三道水帘下面汇成一潭，再缓慢右折。只在出口与原河床等高。
export function fellPool(m, grade) {
  const h = grade(0, 6) + .99;
  m.grid(40, 54, (u, v) => {
    const z = v * 36 - 4, centre = -1 + 22 * v * v * (3 - 2 * v);
    const x = centre + (u - .5) * (34 - v * 18 + 2.9 * Math.sin(z * .41) + 1.08 * Math.sin(z * 1.37));
    const fade = Math.min(1, 10 * Math.min(u, 1 - u), 6 * (1 - v));
    // 右股落水处的浅滩在粗地形上会顶穿潭面。让涌水向下游和两岸平缓退去。
    const swell = Math.max(0, 1 - ((x - 6) / 12) ** 2 - ((z + 1) / 11) ** 2);
    const y = Math.max(h - .009 * z + 1.06 * swell * swell, grade(x, z) + .41);
    return [x, y - (1 - fade) * 1.5, z];
  }, 0xffffff, 82);
}

export const fellGLSL = `
uniform sampler2D lakeMirror;
uniform mat4 mirrorMatrix;
uniform float mirrorValid,mirrorHeight;
uniform bool reflecting;
${reflectionEdgeGLSL}
vec3 tarn(vec3 view){
  if(reflecting)discard;
  vec2 q=local.xz;
  float rapids=1.-smoothstep(1.,5.,abs(q.y));
  vec2 a=texture(field,q*vec2(.32,.64)-vec2(.036,.22)*seconds).ra-.5;
  vec2 b=texture(field,q*.112+.23*a-vec2(.0,.062)*seconds).ra-.5;
  vec2 slope=(a*.47+b)*(.062+.135*rapids);
  vec3 ray=reflect(view,normalize(vec3(slope.x,1.,slope.y)));
  vec3 sky=skyColor(ray);
  if(mirrorValid>.5){
    vec4 clip=mirrorMatrix*vec4(p.x,mirrorHeight,p.z,1.);
    vec2 uv=clip.xy/max(clip.w,.001)*.5+.5+slope;
    vec4 sampleColor=textureLod(lakeMirror,clamp(uv,.001,.999),.8+rapids);
    vec2 edge=smoothstep(vec2(0.),vec2(.044),min(uv,1.-uv));
    sky+=edge.x*edge.y*(reflectedColor(sampleColor)-sampleColor.a*sky);
  }
  vec3 bed=vec3(.19,.247,.231)*(.93+.47*b.r);
  // 三道水帘的泡沫在同一个水面上展开，入水点附近最密。
  vec3 delta=(q.x+vec3(7.6,.8,-6.4))/vec3(3.,4.,3.4);
  float hit=min(min(abs(delta.x),abs(delta.y)),abs(delta.z));
  vec2 stream=q*vec2(.176,.193)+.25*b-vec2(.014,.26)*seconds;
  float lace=sampleCell(waterAtlas,vec2(1,0),stream).g;
  float reach=length(vec2(hit,(q.y+1.7)*.31));
  float head=1.-smoothstep(.24,1.48,reach-.47*a.r-.91*b.r);
  float foam=smoothstep(.21,1.12,.39*head+.59*lace+.45*a.y+.13*rapids);
  foam*=max(head,.57*rapids);
  float reflection=mix(.72-.32*abs(view.y),.26,smoothstep(1.,5.,-q.y));
  vec3 water=mix(mix(bed,sky,reflection+.16*a.y),vec3(.83,.855,.85),foam);
  float edge=smoothstep(.01,.17,min(st.x,1.-st.x)+.073*b.r);
  return mix(rockTap(2.,q*.29).rgb*.84,water,edge);
}
vec3 relief(inout vec3 N,vec3 view){
  if(abs(st.z-82.)<.1)return tarn(view);
  if(st.z==61.){
    float concrete=texture(photoGround,vec3((local.xz+local.y)*.41,11.)).r;
    return c*(.64+.65*concrete);
  }
  if(st.z<79.)return c*.61;
  vec4 weather=texture(field,local.xz*.112);
  vec2 rockUV=vec2(abs(objectNormal.x)>.7?local.z:local.x,-local.y);
  vec2 q=rockUV*.27;
  float block=rockTap(0.,q).g;
  float fine=rockTap(2.,q*2.6).g;
  float layer=fract(local.y*.86+.64*weather.r+.21*block);
  float seam=1.-smoothstep(.0,.15,layer);
  vec3 rock=mix(vec3(.215,.211,.21),vec3(.345,.297,.246),weather.a);
  rock*=(.36+1.71*block+fine)*(1.-.31*seam);
  float ledge=st.z==81.?1.:.34*smoothstep(.40,.84,N.y+.43*(weather.a-.48)+.26*(block-.32));
  float mat=texture(photoGround,vec3(local.xz*.23,20.)).g;
  vec3 turf=mix(vec3(.171,.196,.099),vec3(.388,.382,.217),weather.r)*(.28+1.93*mat);
  N=tilted(N,(block+.43*fine)*.17);
  return mix(rock,turf,ledge)*1.18;
}
`;

// 保留教会山的实测轮廓。岩阶顺熔岩流缓倾，冲沟里露出碎石，向外接回半岛的底色。
export const fellSlope = `
   vec2 bridge=xy-vec2(296163.45,498720.77);
   if(dot(bridge,bridge)<3025.){
     vec2 localRoad=mat2(.96152,-.27472,.27472,.96152)*bridge;
     float apron=abs(localRoad.x)-2.7;
     float verge=(1.-smoothstep(.24,2.36,apron+1.18*cut))*(1.-smoothstep(12.,29.,abs(localRoad.y)));
     col=mix(col,vec3(.265,.253,.228)*(.87+1.65*grit+cut),verge*bare);
   }
   vec2 fell=(xy-vec2(296510.,500235.))/vec2(690.,800.);
   float radius2=dot(fell,fell);
   if(radius2<1.&&altitude>19.){
     float amount=hillside*(1.-smoothstep(.52,1.,radius2))*smoothstep(19.,88.,altitude);
     vec2 uv=vec2(q.x+.44*q.y,altitude);
     vec2 dx=vec2(px.x+.44*px.y,dh.x),dy=vec2(py.x+.44*py.y,dh.y);
     vec4 faceMap=textureGrad(photoGround,vec3(uv*.025,4.),dx*.025,dy*.025);
     float grain2=faceMap.g-.32;
     float fold=altitude-.038*q.x+.019*q.y+8.*pocket+6.*grain2;
     float ledges=sin(fold*.226)+.52*sin(fold*.126)+.21*sin(fold*.63);
     float hard=smoothstep(.30,1.21,ledges+3.*slope+.27*grain2-.46);
     float moss=smoothstep(.32,.86,landNormal.y-.37*hard+1.1*cut-.24*smoothstep(260.,427.,altitude));
     vec3 stone=vec3(.227,.211,.202)*(.74+.98*grain2+.91*grain);
     float streak=textureGrad(photoGround,vec3(uv*vec2(.036,.021),18.),dx*vec2(.036,.021),dy*vec2(.036,.021)).a;
     vec3 turf=mix(vec3(.19,.214,.127),vec3(.41,.413,.234),clamp(.45+2.1*grit+1.4*cut,0.,1.));
     col=mix(col,mix(stone,turf,moss)*(.99+.63*grain2-.22*hard+1.28*(streak-.75)),amount*.76);
   }
`;
