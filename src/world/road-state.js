// 路况：轮胎和画面读同一个式子。噪声都取共享的 field 纹理第 0 级，
// GPU 双线性、CPU 照样双线性，不用两边精度不同的 hash。
// 返回 x 雪 y 冰 z 湿 w 辙，各 0–1。
// 冰晶闪点和贴地吹雪，雪地、路面共用；要求前面已有 airGLSL（field、seconds、wind、keyDir）。
export const snowGLSL = `
float iceSparkle(vec3 P,vec3 V,vec3 N,vec3 L,float dist){
 if(dist>60.)return 0.;
 float g=exp2(floor(log2(clamp(420./max(dist,1.),8.,128.))));
 vec2 c=mod(floor(P.xz*g),1024.);
 vec3 h=fract(vec3(c.xyx)*vec3(.1031,.1030,.0973));h+=dot(h,h.yzx+33.33);h=fract((h.xxy+h.yzz)*h.zyx);
 if(h.x<.962)return 0.;
 vec3 r=fract(h.yzx*vec3(91.7,57.3,73.1))-.5;
 float s=max(0.,dot(normalize(N+r*1.7),normalize(L+V)));
 s*=s;s*=s;s*=s;s*=s;s*=s;
 return s*s*exp(-dist*.045);
}
float groundDrift(vec2 q,vec2 anchor,float dist){
 if(roadWx.w<.03||dist>170.)return 0.;
 mat2 along=mat2(.898,-.440,.440,.898);
 // 细雪贴着陆地移动，水面和浅滩保留原来的冰面吹雪。
#ifndef WATER_PASS
 if(winter>.5)along=mat2(.912,.410,-.410,.912);
#endif
 vec2 k=along*q,A=along*anchor;
 float t=seconds*(6.+9.*wind);
 vec2 s=vec2(.0055,.041),f=vec2(.013,.11);
 float a=texture(field,k*s+fract(A*s)-vec2(fract(t*s.x),0.)).a;
 float b=texture(field,k*f+fract(A*f)-vec2(fract(t*1.4*f.x),0.)).a;
#ifndef WATER_PASS
 if(winter>.5){
   vec2 wisps=vec2(.023,.237);
   vec4 plume=texture(field,k*wisps+fract(A*wisps)-vec2(fract(t*wisps.x),.064*b));
   float veil=smoothstep(.51,.83,.52*a+.28*b+.20*plume.r);
   return min(1.,roadWx.w*2.2)*veil*(.13+.50*plume.a)*(1.-smoothstep(48.,153.,dist));
 }
#endif
 return min(1.,roadWx.w*2.2)*smoothstep(.46,.78,a*.60+b*.44)*(1.-smoothstep(70.,170.,dist));
}`;
export const roadStateGLSL = `
uniform vec4 roadWx;   // 海平面气温 ℃、积雪量、水量、吹雪
vec4 roadState(vec2 q,vec2 anchor,float altitude,float lat,float tended,float deck,float shelter,float wheelGap){
 float u=wheelGap*11.,rut=exp(-u*u);
 // 局地温差不超过 0.8 度。即使取最湿的纹理值也达不到水膜阈值时可跳过两次读取。
 float temp=roadWx.x-.0065*altitude-1.5*deck;
 if(temp>2. && roadWx.z*1.17+roadWx.y*.77<.34)return vec4(0.,0.,0.,rut);
 vec4 a=textureLod(field,q*.00048828125+fract(anchor*.00048828125),0.);
 vec4 b=textureLod(field,q*.0078125+fract(anchor*.0078125),0.);
 float broad=a.a,fine=b.a;
 float T=temp+(broad-.5)*1.6;
 float cold=1.-smoothstep(-1.2,1.2,T);
 float edge=smoothstep(.84,1.04,lat);
 float s=cold*(roadWx.y*1.22+(broad-.5)*.62+(fine-.5)*.34+edge*.40+roadWx.w*.16)-tended*.30-rut*(.40-.22*roadWx.y);
 float snow=smoothstep(.34,.66,s)*(1.-shelter);
 float i=cold*(roadWx.z*(.34+.85*broad)+roadWx.y*(.10+.34*broad)+.16*rut+.30*deck*roadWx.z)+.05*fine-.06;
 float ice=smoothstep(.40,.60,i)*(1.-.8*edge)*(1.-shelter);
 float w=roadWx.z*(.62+.55*fine)+(1.-cold)*roadWx.y*.55*(.6+.8*broad);
 float wet=smoothstep(.34,.76,w)*(1.-.85*cold)*(1.-shelter);
 return vec4(snow,ice*(1.-snow),wet*(1.-snow),rut);
}`;

const smooth = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
// 和铺装着色器共用同一套车道中心、轮距与肩宽。以米算轮印，换算到标准半幅计算压雪量。
export function wheelGap(lat, half, lanes) {
  const lane = Math.min(lanes - 1, Math.floor((lat + 1) * .5 * lanes));
  const center = (lane * 2 + 1) / lanes - 1;
  return Math.abs(Math.abs(lat - center) * half - .76) / 3.3;
}

export function roadStateReader(texture, wx) {
  const { data, width: n } = texture.image;
  const alpha = (u, v) => {
    u = (u - Math.floor(u)) * n - .5; v = (v - Math.floor(v)) * n - .5;
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, m = n - 1;
    const at = (x, y) => data[((y & m) * n + (x & m)) * 4 + 3];
    return ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b) / 255;
  };
  return (out, x, y, altitude, lat, tended, deck, shelter, gap) => {
    x -= 500000; y -= 400000;
    const broad = alpha(x * .00048828125, y * .00048828125), fine = alpha(x * .0078125, y * .0078125);
    const cold = 1 - smooth(-1.2, 1.2, wx.x - .0065 * altitude - 1.5 * deck + (broad - .5) * 1.6);
    const rut = Math.exp(-((gap * 11) ** 2)), edge = smooth(.84, 1.04, lat), open = 1 - shelter;
    const snow = smooth(.34, .66, cold * (wx.y * 1.22 + (broad - .5) * .62 + (fine - .5) * .34 + edge * .40 + wx.w * .16) - tended * .30 - rut * (.40 - .22 * wx.y)) * open;
    const ice = smooth(.40, .60, cold * (wx.z * (.34 + .85 * broad) + wx.y * (.10 + .34 * broad) + .16 * rut + .30 * deck * wx.z) + .05 * fine - .06) * (1 - .8 * edge) * open;
    const wet = smooth(.34, .76, wx.z * (.62 + .55 * fine) + (1 - cold) * wx.y * .55 * (.6 + .8 * broad)) * (1 - .85 * cold) * open;
    out.snow = snow; out.ice = ice * (1 - snow); out.wet = wet * (1 - snow); out.rut = rut;
    return out;
  };
}
