import { finish } from './site-mesh.js';

// Kerið 坑底湖。湖面标高不随离心距离变化，岸线由实地高程裁出。
// 顶点蓝通道固定为水深，避免在片元里再次采样高程图。
export function craterLake(m, groundAt, fine) {
  const n = fine ? 20 : 10, level = 3.37;
  const point = (u, v) => [-12 + (u - .5) * 124, level, -20 + (v - .5) * 124];
  m.grid(n, n, point, (u, v) => {
    const [x, , z] = point(u, v);
    return [0, 0, Math.min(1, Math.max(0, (level - groundAt(x, z)) / 3.8))];
  }, finish.pool);
}

export const poolWaterGLSL = `
// 坑湖是微风荡起的短波，瀑脚的水向下游移动。水体和天空分别着色，倒影保留自身的亮度。
vec3 poolWater(vec2 q,vec3 V,float sunshine,float dist,vec3 tint,bool river){
  vec2 current=river?vec2(.08*sin(q.x*.17+q.y*.09),1.):vec2(1.,.45);
  float t=seconds*(river?.19:.018+.035*wind);
  vec2 warp=texture2D(field,q*.037-current*(t*.27)).ra-.5;
  vec4 a=texture2D(field,q*vec2(.24,.136)+warp*.36-current*t);
  vec4 b=texture2D(field,mat2(.84,.54,-.54,.84)*q*vec2(.41,.29)+warp.yx*.32-vec2(.14,1.43)*t);
  vec2 lean=((a.ra-.5)+.58*(b.ar-.5))*(river?.44:.14+.22*wind);
  lean*=1.-.68*smoothstep(40.,215.,dist);
  vec3 N=normalize(vec3(lean.x,1.,lean.y)),R=reflect(-V,N); R.y=abs(R.y);
  float incidence=clamp(mix(V.y,dot(N,V),.62),0.,1.);
  float fres=.045+.56*pow(1.-incidence,4.);
  float depth=smoothstep(.02,.86,tint.b+warp.x*.19);
  vec3 body=river?mix(vec3(.37,.36,.275),vec3(.135,.342,.36),depth)
                 :mix(vec3(.34,.305,.215),vec3(.076,.342,.37),depth);
  vec3 lit=illuminate(body*(1.+.18*warp.y+.22*(a.r-b.r)),.65,sunshine);
  vec3 reflected=mix(horizonColor(R),skyColor(R,sunshine),.5);
  lit=mix(lit,reflected,fres);
  lit+=vec3(1.,.88,.69)*daylight*sunshine*(1.-.84*cloud)*pow(max(0.,dot(R,sun)),165.)*.52;
  if(river){
    // 主瀑翻白，礁石后侧拖出断续的两股浅泡沫。
    float lace=.56*a.r+.44*b.a;
    float churn=max(tint.g,tint.r*.57);
    float specks=smoothstep(.73,.99,lace+.74*churn)*smoothstep(.045,.29,churn);
    float foam=max(specks,smoothstep(.50,.99,tint.g));
    lit=mix(lit,illuminate(vec3(.91,.91,.87)*(.88+.21*lace),.63,sunshine),foam*.9);
  }
  return lit;
}
`;
