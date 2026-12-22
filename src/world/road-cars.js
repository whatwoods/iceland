import { Vector2, Vector3, Vector4 } from 'three';

// 路面和地形共用：附近四辆车的接触暗部，六盏灯在湿面上的拉长反光。
export const carContactGLSL = `
uniform vec4 nearCar[4],nearWay[4];
float carContact(vec3 pos){
 float light=1.;
 for(int i=0;i<4;i++){
  vec4 at=nearCar[i],way=nearWay[i];
  vec2 r=vec2(pos.x-at.x,at.z-pos.z);
  if(at.w<.01||dot(r,r)>30.)continue;
  float along=abs(dot(r,way.xy)),side=abs(dot(r,vec2(way.y,-way.x)));
  vec2 b=vec2(side,along)-way.zw+.42;
  float d=length(max(b,vec2(0.)))+min(max(b.x,b.y),0.)-.42;
  float body=.80*(1.-smoothstep(-.34,.40,d));
  vec2 t=(vec2(side,along)-vec2(way.z-.10,way.w*.63))/vec2(.24,.36);
  float tyre=.80*(1.-smoothstep(.12,1.7,dot(t,t)));
  light*=1.-at.w*(1.-smoothstep(.16,.95,abs(at.y-pos.y)))*max(body,tyre);
 }
 return light;
}`;
export const roadCarsGLSL = carContactGLSL + `
uniform vec4 wetLamp[6];uniform vec3 wetTint[6];
vec3 lampGlint(vec3 pos,vec3 wn,vec3 V,float a){
 vec3 sum=vec3(0.);
 float a2=a*a,nv=max(dot(wn,V),.015);
 for(int i=0;i<6;i++){
  if(wetLamp[i].w<=0.)break;
  vec3 L=wetLamp[i].xyz-pos;float d2=dot(L,L);L*=inversesqrt(d2);
  float nl=dot(wn,L);
  if(nl<=0.)continue;
  vec3 H=normalize(L+V);
  float nh=max(dot(wn,H),0.),vh=1.-max(dot(V,H),0.);
  float k=nh*nh*(a2-1.)+1.,v2=vh*vh;
  float D=a2/(3.1416*k*k),F=.02+.98*v2*v2*vh;
  float G=.25/((nl*(1.-a*.5)+a*.5)*(nv*(1.-a*.5)+a*.5));
  sum+=wetTint[i]*(wetLamp[i].w*min(D*F*G*nl,60.)/(1.+.012*d2));
 }
 return sum;
}`;
const sizes = [[.86, 2.05], [1.01, 2.95], [1.2, 4.2], [1.21, 5.2], [.95, 2.25]];
export function roadCars(u) {
  const at = Array.from({ length: 4 }, () => new Vector4()), way = at.map(() => new Vector4());
  const lamp = Array.from({ length: 6 }, () => new Vector4()), tint = lamp.map(() => new Vector3());
  Object.assign(u, { nearCar: { value: at }, nearWay: { value: way }, wetLamp: { value: lamp }, wetTint: { value: tint } });
  const list = [];
  return (car, others, ox, oy, eye, visible) => {
    const night = 1 - .93 * u.daylight.value, on = u.daylight.value < .6 || u.wetness.value > .04;
    at[0].set(car.x - ox, car.h, oy - car.y, +visible);
    way[0].set(Math.sin(car.heading), Math.cos(car.heading), .87, 1.98);
    list.length = 0;
    for (const v of others) {
      const d = Math.hypot(v.x - car.x, v.y - car.y);
      if (d < 120) { v.away = d; list.push(v); }
    }
    list.sort((a, b) => a.away - b.away);
    for (let i = 1; i < 4; i++) {
      const v = list[i - 1];
      if (!v) { at[i].w = 0; continue; }
      const [w, l] = sizes[v.type] || sizes[0];
      at[i].set(v.x - ox, v.h, oy - v.y, 1);
      way[i].set(v.ux ?? Math.sin(v.heading), v.uy ?? Math.cos(v.heading), w, l);
    }
    let n = 0;
    function add(k, head, power) {
      const a = at[k], f = way[k], s = head ? 1 : -1;
      const cx = a.x + f.x * f.w * s, cz = a.z - f.y * f.w * s;
      const dx = eye.x - cx, dz = eye.z - cz, len = Math.hypot(dx, dz) || 1;
      const facing = Math.max(0, Math.min(1, ((dx * f.x - dz * f.y) * s / len + .12) * 1.6));
      if (facing <= 0) return;
      for (const side of [-1, 1]) {
        if (n > 5) return;
        lamp[n].set(cx + f.y * f.z * .78 * side, a.y + (head ? .64 : .74), cz + f.x * f.z * .78 * side, power * facing * night);
        tint[n++].set(...(head ? [1, .90, .70] : [1, .055, .028]));
      }
    }
    if (on) {
      if (visible) add(0, false, 2.4 + 6.5 * car.finish.brakeLamp.value);
      if (visible) add(0, true, 5);
      for (let k = 1; k < 4 && n < 6; k++) if (at[k].w) { add(k, true, 6); add(k, false, 2.4); }
    }
    for (; n < 6; n++) lamp[n].w = 0;
  };
}
