import { MathUtils, Vector3, Vector4 } from 'three';
import { lightSlots } from './light-slots.js';
import garage from '../generated/garage.js';
import { tyreContact } from '../gt/tyre-contact.js';

// 路面和地形共用：附近四辆车的接触暗部，六盏灯在湿面上的拉长反光。
export const carContactGLSL = `
uniform vec4 nearCar[4],nearWay[4];
uniform vec4 treadAt[4],treadAxes[4],underCar;
uniform float bellyHeight;
float carContact(vec3 pos){
 float light=1.;
 for(int i=0;i<4;i++){
  vec4 at=nearCar[i],way=nearWay[i];
  vec2 r=vec2(pos.x-at.x,at.z-pos.z);
  if(at.w<.01||dot(r,r)>30.)continue;
  float along=abs(dot(r,way.xy)),side=abs(dot(r,vec2(way.y,-way.x)));
  vec2 b=vec2(side,along)-way.zw+.42;
  float d=length(max(b,vec2(0.)))+min(max(b.x,b.y),0.)-.42;
  if(i==0){
   // 玩家车身跟随轮下坡面。轮胎暗部只贴承重轮，按各自胎宽、滚动半径和转向旋转。
   float level=at.y+underCar.z+dot(pos.xz-at.xz,underCar.xy);
   float lift=smoothstep(.09,.46,bellyHeight);
   float spread=.17*lift+.14*(1.-smoothstep(.04,.68,sun.y));
   float body=(.94-.17*lift)*(1.-smoothstep(-.30-spread,.46+spread,d));
   body*=1.-.16*smoothstep(.67,1.12,max(side/way.z,along/way.w));
   float shade=body*(.12+.72*underCar.w)*(1.-smoothstep(.10,.78,abs(pos.y-level)));
   for(int j=0;j<4;j++){
    vec4 foot=treadAt[j],axes=treadAxes[j];
    if(foot.w<=0.)continue;
    vec3 gap=pos-foot.xyz;
    vec2 q=vec2(dot(gap.xz,axes.xy),dot(gap.xz,vec2(-axes.y,axes.x)))*axes.zw;
    float r2=dot(q,q);
    float footSoft=(1.-smoothstep(.045,.25,abs(gap.y)))*
      (1.-.64*smoothstep(.10,1.26,r2)-.36*smoothstep(.18,3.7,r2));
    shade+=foot.w*footSoft*(1.-shade);
   }
   light*=1.-at.w*shade;
   continue;
  }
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
export function roadCars(u) {
  const vec = () => new Vector4(0, 0, 0, 0);
  const at = Array.from({ length: 4 }, vec), way = at.map(vec);
  const feet = at.map(vec), axes = at.map(vec), plane = vec(), foot = {};
  const lamp = Array.from({ length: 6 }, vec), tint = lamp.map(() => new Vector3());
  Object.assign(u, { nearCar: { value: at }, nearWay: { value: way }, wetLamp: { value: lamp }, wetTint: { value: tint } });
  Object.assign(u, { treadAt: { value: feet }, treadAxes: { value: axes }, underCar: { value: plane }, bellyHeight: { value: .15 } });
  const shadows = lightSlots(3, 120), pairs = lightSlots(4, 120);
  return (car, others, ox, oy, eye, visible) => {
    const night = 1 - .93 * u.daylight.value, on = u.daylight.value < .6 || u.wetness.value > .04;
    at[0].set(car.x - ox, car.h, oy - car.y, +visible);
    u.bellyHeight.value = car.spec?.clearance ?? .15;
    const body = garage[car.id];
    way[0].set(Math.sin(car.heading), Math.cos(car.heading), body ? body.width * .46 : .87, body ? body.length * .5 : 1.98);
    let gx = 0, gz = 0, height = 0, loaded = 0;
    for (let i = 0; i < 4; i++) {
      if (!visible || !tyreContact(car, i, ox, oy, foot)) { feet[i].w = 0; continue; }
      const f = Math.min(1, Math.sqrt(foot.load));
      feet[i].set(foot.x, foot.y, foot.z, (.81 + .17 * f) * Math.min(1, 4 * f));
      axes[i].set(foot.fx, foot.fz, 1 / (.10 + .68 * foot.radius), 1 / (.072 + .63 * foot.width));
      const dx = -foot.nx / Math.max(.5, foot.ny), dz = -foot.nz / Math.max(.5, foot.ny);
      gx += dx; gz += dz; loaded++;
      height += foot.y - car.h - dx * (foot.x - at[0].x) - dz * (foot.z - at[0].z);
    }
    const nFoot = loaded || 1;
    plane.set(gx / nFoot, gz / nFoot, height / nFoot, loaded * .25);
    shadows.clear();
    for (const v of others) {
      const d = Math.hypot(v.x - car.x, v.y - car.y), cover = v.cover ?? v.fade ?? 1;
      if (d >= 120 || !cover) continue;
      const slot = shadows.insert(d + (1 - cover) * 120);
      if (slot) slot.car = v;
    }
    for (let i = 1; i < 4; i++) {
      const slot = shadows.list[i - 1];
      if (slot.d >= 120) { at[i].w = 0; continue; }
      const v = slot.car;
      at[i].set(v.x - ox, v.h, oy - v.y, (v.cover ?? v.fade ?? 1) * shadows.weight(i - 1));
      const yaw = v.viewYaw;
      way[i].set(yaw != null ? Math.sin(yaw) : v.ux ?? Math.sin(v.heading),
        yaw != null ? Math.cos(yaw) : v.uy ?? Math.cos(v.heading), v.width / 2, v.length / 2);
    }
    let n = 0;
    function add(k, head, power, white = false) {
      const a = at[k], f = way[k], s = head ? 1 : -1;
      const cx = a.x + f.x * f.w * s, cz = a.z - f.y * f.w * s;
      const dx = eye.x - cx, dz = eye.z - cz, len = Math.hypot(dx, dz) || 1;
      const facing = Math.max(0, Math.min(1, ((dx * f.x - dz * f.y) * s / len + .12) * 1.6));
      if (facing <= 0) return;
      // 玩家和其他车辆都按当前镜头取正面或背面，转动镜头时掠射角的灯先让出位置。
      const score = (k ? shadows.list[k - 1].d : 0) + 120 * (1 - facing);
      const slot = pairs.insert(score);
      if (slot) Object.assign(slot, { k, cx, cz, head, white, power: power * facing * night });
    }
    if (on) {
      pairs.clear();
      if (visible) add(0, false, 2.4 + 6.5 * car.finish.brakeLamp.value);
      if (visible && car.core?.controls?.reverse) add(0,false,3.7,true);
      if (visible) add(0, true, 5);
      for (let k = 1; k < 4; k++) if (at[k].w) {
        add(k, true, 6 * at[k].w);
        add(k, false, (2.4 + 6.5 * (shadows.list[k - 1].car.brake || 0)) * at[k].w);
      }
      // 仍只写六束。第三、四组评分接近时，先把双灯收成一个同车的光斑，
      // 然后空出的一束分给另一台车。等距时各留一束，避免反光跨道或同时熄灭。
      for (let i = 0; i < 4 && pairs.list[i].d < 120; i++) {
        const { k, cx, cz, head, white, power } = pairs.list[i], a = at[k], f = way[k];
        const gap = pairs.list[3].d - pairs.list[Math.min(i, 2)].d;
        const split = MathUtils.smoothstep(gap, 3, 6), spots = split > 0 ? 2 : 1;
        const share = MathUtils.smoothstep(gap, 0, 3);
        const gain = power * pairs.weight(i) * (i === 3 ? 1 - share : 1 + share) / spots;
        if (!gain) continue;
        for (let j = 0; j < spots; j++) {
          const side = j ? split : -split;
          lamp[n].set(cx + f.y * f.z * .78 * side, a.y + (head ? .64 : .74), cz + f.x * f.z * .78 * side, gain);
          if (white) tint[n++].set(.93,.96,1);
          else if (head) tint[n++].set(1,.90,.70);
          else tint[n++].set(1,.055,.028);
        }
      }
    }
    for (; n < 6; n++) lamp[n].w = 0;
  };
}
