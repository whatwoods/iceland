import { clearVehicle } from '../world/animal-contact.js';
import { coursePoint } from './course.js';

const clamp = x => Math.max(0,Math.min(1,x));

// 把折线顶点两侧的切向变化平滑摊开。积分得到中心，法线连续，平行于道路的蹄迹不会在接缝横跳。
export function animalPath(course, at, side, span, out = {}) {
  const q = coursePoint(course, at, out), parts = course.parts;
  const beyond = at - Math.min(course.length, Math.max(0,at));
  q.x += beyond*q.ux;
  q.y += beyond*q.uy;
  let first = q.index;
  while (first > 0 && parts[first].start > at-span) first--;
  for (let i=first+1; i<parts.length && parts[i].start < at+span; i++) {
    const a = parts[i-1], b = parts[i], delta = at-b.start;
    const du = b.dir*b.s.dx/b.s.len - a.dir*a.s.dx/a.s.len;
    const dv = b.dir*b.s.dy/b.s.len - a.dir*a.s.dy/a.s.len;
    const t = .5*(1+delta/span), turn = t*t*(3-2*t) - Number(delta>=0);
    const move = span*t*t*t*(2-t) - Math.max(0,delta);
    q.x += du*move;
    q.y += dv*move;
    q.ux += du*turn;
    q.uy += dv*turn;
  }
  const length = Math.hypot(q.ux,q.uy);
  q.ux /= length;
  q.uy /= length;
  q.x += side*q.uy;
  q.y -= side*q.ux;
  return q;
}

// 发令前一秒从后方加速，发令时领头马恰好到达原先的 23 米标记。
export const horseStartSpeed = 12.4;
const gap = [0,6.9,9.1,11.4,2.85,4.84,15.86];
export function raceHorse(race, i, car, a) {
  const coast = race.coastTime || 0;
  const time = race.elapsed + coast;
  const seed = (i*.61803+.317)%1;
  const gait = race.horseSpeed;
  const pre = race.phase === 'grid' || race.phase === 'countdown' ? clamp(race.count) : 0;
  const advance = gait*coast - horseStartSpeed*pre*(1-pre*.5);
  const lag = i ? gap[i]+.68*Math.sin(.78*time+7*seed) : 0;
  const lane = 21+(i%3)*2.75+.241*Math.sin(time*.59+i*2.71);
  const q = animalPath(race.course,race.rival+advance-lag,lane,24,a);
  const dx = car.x-q.x, dy = car.y-q.y;
  const side = dx*q.uy-dy*q.ux, lead = dx*q.ux+dy*q.uy;
  // 车驶入草地时向道路外侧让出一条通道，不改变比赛进度。
  const dodge = 3.8*clamp(1-Math.abs(lead-2)/17)**2*clamp(1-Math.abs(side)/9);
  q.x += dodge*q.uy;
  q.y -= dodge*q.ux;
  const offset = race.horseOffsets?.[i];
  if (offset) {
    a.x += offset.x;
    a.y += offset.y;
    a.jump = offset.jump;
  }
  a.angle = Math.atan2(q.ux,q.uy)+.023*Math.sin(i+time*.98);
  a.time = time - (pre ? race.count : 0);
  a.seed = seed;
  a.size = .945+.096*seed;
  a.tone = i;
  a.horse = true;
  a.gait = gait;
  a.cycle = (race.gallop+coast*race.horseFrequency)*(1+.043*(.5-seed)) + seed;
  a.graze = 0;
  a.watch = .85-.39*clamp(gait/horseStartSpeed);
  a.look = .19*Math.sin(i+time*.78) - .53*clamp(1-Math.hypot(dx,dy)/29)*Math.tanh(side/4);
  return a;
}

// 受惊的横移单独保存，避车不改赛程和名次。倒带还原偏移后继续朝队形收拢。
export function horseContacts(race,car,ground,dt) {
  const offsets = race.horseOffsets ||= gap.map(()=>({x:0,y:0,jump:0}));
  const runners = race.runners ||= gap.map(()=>({}));
  const height = (x,y)=>ground.height(x,y);
  for (let i=0; i<gap.length; i++) {
    const o = offsets[i], a = runners[i];
    o.jump = Math.max(0,o.jump-dt);
    a.contact = o.jump;
    if (!o.jump) {
      o.x *= 1-dt*2;
      o.y *= 1-dt*2;
    }
    a.previousX = a.x;
    a.previousY = a.y;
    raceHorse(race,i,car,a);
    const x = a.x, y = a.y;
    if (Math.hypot(a.previousX-x,a.previousY-y)>4) {
      a.previousX = x;
      a.previousY = y;
    }
    clearVehicle(a,car,car.last,height);
    o.x += a.x-x;
    o.y += a.y-y;
    o.jump = a.jump;
  }
}
