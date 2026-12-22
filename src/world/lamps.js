import * as T from 'three';

// 车灯、月光和近处灯的公共片段。所有材质引用同一组 uniform，不占采样器。
export const lampGLSL = `
#ifndef LAMP_GLSL
#define LAMP_GLSL
uniform vec3 headP,headF,headR,headU;uniform vec4 headK,moon;
uniform vec4 lampP[4],lampC[4];uniform float lampN;
float moonDiffuse=.35;
float sq(float x){return x*x;}
float beamLobe(vec3 d){
 float f=dot(d,headF);if(f<.05)return 0.;
 float x=dot(d,headR)/f,y=dot(d,headU)/f;
 float cut=-.010+.268*clamp(x,0.,.18);
 float low=.42*exp(-sq(x/.62))*exp(-sq((y+.075)/.105))+1.6*exp(-sq((x-.03)/.16))*exp(-sq((y+.022)/.028));
 low*=1.-smoothstep(cut-.006,cut+.012,y);
 float high=1.9*exp(-sq(x/.17))*exp(-sq((y-.004)/.070));
 float spill=.05*exp(-sq(x/1.15))*exp(-sq((y-.06)/.42));
 return (low*headK.x+high*headK.y+spill*headK.x)*smoothstep(.05,.35,f);
}
float headAtt(float r2){return pow(max(r2,64.)*.015625,.42)/max(r2,9.);}
// 返回线性照度；wrap 给雪和草（光绕过法线），0 给硬表面。
vec3 headLight(vec3 P,vec3 N,float wrap){
 if(headK.x<.002&&lampN<.5)return vec3(0.);
 vec3 sum=vec3(0.),to=headP-P;float r2=dot(to,to);
 if(headK.x>.002&&r2<40000.){
  vec3 L=to*inversesqrt(r2),s=headR*headK.z;
  float b=r2<625.?.5*(beamLobe(-normalize(to+s))+beamLobe(-normalize(to-s))):beamLobe(-L);
  float nl=max(0.,(dot(N,L)+wrap)/(1.+wrap));
  // 照亮的地面再反到背光的侧面：半个反射源放在车前 11 米的地上。
  vec3 q=headP+headF*11.-headU*.6-P;float q2=dot(q,q);
  float fill=headK.w*max(0.,.55+.45*dot(N,q)*inversesqrt(q2+.01))/(q2+30.);
  float e=b*headAtt(r2)*nl*4200.+fill;
  sum=vec3(1.,.915,.765)*(e/(1.+.6*e));
 }
 for(int i=0;i<4;i++){
  if(float(i)>=lampN)break;
  vec3 t=lampP[i].xyz-P;float d2=dot(t,t),k=clamp(1.-d2*lampP[i].w,0.,1.);
  if(k<=0.)continue;
  sum+=lampC[i].rgb*k*k*max(0.,(dot(N,t)*inversesqrt(d2)+wrap)/(1.+wrap))/(d2+1.5);
 }
 return sum;
}
// 沿视线穿过光锥的散射量（雾、雪、吹雪时才有）
vec3 lampShaft(vec3 V,float dist,float air){
 if(headK.x<.002||air<.02)return vec3(0.);
 float sum=0.,far=min(dist,70.);
 for(int i=0;i<4;i++){
  float t=far*(float(i)+.5)*.25;
  vec3 d=cameraPosition+V*t-headP;float r2=dot(d,d);
  sum+=beamLobe(d*inversesqrt(r2+.01))*headAtt(r2+9.);
 }
 return vec3(1.,.93,.80)*sum*far*air;
}
#endif
`;

const M = new T.Matrix4();
export function lampUniforms() {
  const v = () => ({ value: new T.Vector3(0, 0, -1) });
  const vecs = (n) => ({ value: Array.from({ length: n }, () => new T.Vector4()) });
  return { headP: v(), headF: v(), headR: v(), headU: v(), headK: { value: new T.Vector4() },
    moon: { value: new T.Vector4(0, 1, 0, 0) }, lampP: vecs(4), lampC: vecs(4), lampN: { value: 0 } };
}
export function updateLamps(u, car, high = false) {
  const e = car.body.matrixWorld.elements, front = Math.max(...car.wheels.map((w) => w.z)) + .62;
  const h = car.wheels[0].R + .33;
  u.headR.value.set(-e[0], -e[1], -e[2]);
  u.headU.value.set(e[4], e[5], e[6]);
  u.headF.value.set(e[8], e[9], e[10]).addScaledVector(u.headU.value, -.012).normalize();
  u.headP.value.set(e[12] + e[4] * h + e[8] * front, e[13] + e[5] * h + e[9] * front, e[14] + e[6] * h + e[10] * front);
  const on = 1 - T.MathUtils.smoothstep(u.daylight.value, .30, .85);
  const fog = Math.max(u.mist.value * 260, u.flakes.value);
  u.headK.value.set(Math.max(on, Math.min(1, fog) * (.5 - .43 * u.daylight.value)) , high ? on : 0, .62, on * (2.2 + 4.8 * u.winter.value));
}
