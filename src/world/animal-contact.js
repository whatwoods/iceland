import garage from '../generated/garage.js';

const clamp = (t,low,high) => Math.min(high,Math.max(low,t));

// 在车身坐标系裁剪相对运动线段。用动物长轴在车头和侧面的投影扩张车身，包含头尾。
export function clearVehicle(a, car, from, height, free) {
  const dx = a.x-car.x, dy = a.y-car.y;
  if (Math.abs(dx)>18 || Math.abs(dy)>18) return false;
  const body = garage[car.id];
  const sn = Math.sin(car.heading), cs = Math.cos(car.heading);
  const side = dx*cs-dy*sn, along = dx*sn+dy*cs;
  const long = (a.horse ? 1.56 : a.kind==='fox' ? .6 : .85)*a.size;
  const broad = (a.horse ? .45 : a.kind==='fox' ? .17 : .34)*a.size;
  const angle = a.angle-car.heading;
  const w = (body?.width ?? 1.9)*.5 + Math.hypot(broad*Math.cos(angle),long*Math.sin(angle));
  const l = (body?.length ?? 4.8)*.5 + Math.hypot(broad*Math.sin(angle),long*Math.cos(angle));
  const moving = from && Math.hypot(car.x-from.x,car.y-from.y)<16;
  const x = (a.previousX ?? a.x)-(moving ? from.x : car.x);
  const y = (a.previousY ?? a.y)-(moving ? from.y : car.y);
  const u = x*cs-y*sn, v = x*sn+y*cs;
  let start = 0, end = 1;
  function clip(p,q,r) {
    if (p===q) return Math.abs(p)<r;
    const t = (-r-p)/(q-p), s = (r-p)/(q-p);
    start = Math.max(start,Math.min(t,s));
    end = Math.min(end,Math.max(t,s));
    return start<end;
  }
  if (!clip(u,side,w) || !clip(v,along,l)) return false;
  const z = car.h-height(a.x,a.y);
  if (z>(a.horse ? 1.9 : a.kind==='fox' ? .49 : 1.06)*a.size || z < -(body?.height ?? 1.8)) return false;
  const sign = Math.sign(u+(side-u)*start) || (a.seed>.5 ? 1 : -1);
  let shift = sign*(w+.06)-side;
  if (free) {
    // 不为避开同伴横穿车身。拥挤时先脱离车身，再由群体间距把同伴分开。
    let best = Math.abs(shift)+.9;
    for (const offset of [0,.4,.85]) {
      const candidate = sign*(w+.06+offset)-side;
      if (Math.abs(candidate)>=best) break;
      if (free(a.x+cs*candidate,a.y-sn*candidate)) {
        shift = candidate;
        best = Math.abs(shift);
        break;
      }
    }
  }
  a.x += cs*shift;
  a.y -= sn*shift;
  a.fear = 1;
  if (a.contact>0) return false;
  a.contact = .46;
  if (!a.jump) a.jump = .46;
  if (Math.hypot(car.vx,car.vy)>1.5 && !(car.animalKick>0)) {
    car.vx *= .86;
    car.vy *= .86;
    car.animalKick = .3;
  }
  return true;
}

// 优先在碰撞之前横向撤离，车速越高越早开始。停车和驶离不会继续把动物向外推。
export function escape(a,car) {
  const vx = car.vx || 0, vy = car.vy || 0, speed = Math.hypot(vx,vy);
  if (speed<3) return 0;
  const dx = a.x-car.x, dy = a.y-car.y;
  const lead = (dx*vx+dy*vy)/speed, side = (dx*vy-dy*vx)/speed;
  if (lead<0 || lead>speed*1.52+5 || Math.abs(side)>4) return 0;
  return (Math.sign(side) || (a.seed>.5 ? 1 : -1))*clamp((4-Math.abs(side))*2,0,1);
}
