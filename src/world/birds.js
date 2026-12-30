import { noise } from './site-mesh.js';
import { raced, solidRocks } from './rocks.js';
import { builtUp } from './settlement-data.js';
import { meadowPatch } from './meadow-ground.js';

const tau = Math.PI*2;
const sat = v => Math.max(0,Math.min(1,v));
const ease = t => sat(t)**2*(3-2*sat(t));
const beat = { gull:3.35, puffin:6.7, plover:5.25 };

// 以落脚点为椭圆的一端，离巢和归巢共用切线，落地前减速。沿途预采高度，避免绕崖时穿山。
function arc(a, phase, p) {
  const u = phase*tau, sn = Math.sin(u), cs = Math.cos(u);
  const x = a.radius*sn+a.offset*(1-ease(phase/.19)), y = a.span*(1-cs);
  p.x = a.x0+x*a.cs-y*a.sn;
  p.y = a.y0+x*a.sn+y*a.cs;
  if (p!==a) return; // 预采净空只用位置。
  const dx = a.radius*cs, dy = a.span*sn;
  p.angle = Math.atan2(dx*a.cs-dy*a.sn,dx*a.sn+dy*a.cs);
  p.tangent = Math.hypot(dx,dy);
}
function nest(ground, kind, x, y, heading, seed, soaring) {
  const gull = kind === 'gull', plover = kind === 'plover';
  const radius = (gull ? 27 : plover ? 13 : 21)*(1+seed*.36), span = radius*(.6+seed*.31);
  const base = ground.height(x,y);
  const a = {
    bird:kind, x0:x, y0:y, h0:base, x,y,h:base, size:.935+.12*seed, seed, radius, span,
    cs:Math.cos(heading), sn:Math.sin(heading), angle:Math.PI/2-heading, pitch:0, bank:0,
    fly:0, fold:soaring ? 0 : 1, cycle:seed, time:0, graze:0, look:0, stride:0, walk:0, offset:0, call:0, phase:soaring ? seed : 0,
    soaring, launching:!soaring, airborne:soaring, wait:6+seed*23, lap:tau*radius/(gull ? 10 : plover ? 8.1 : 14.8),
    altitude:(gull ? 9 : plover ? 3.8 : 6)+seed*3, clear:0, groundZ:base, tangent:0, approach:false, glide:soaring ? 1 : 0, brake:0,
  };
  const p = {};
  for (let i=0; i<16; i++) {
    arc(a,i/16,p);
    const diff = ground.height(p.x,p.y)-base;
    a.clear = Math.max(a.clear,diff);
    if (!soaring && diff > 2.8+Math.sin(Math.PI*i/16)*a.altitude) return null;
  }
  if (a.clear>24) return null;
  return a;
}

// 短跑停顿后探头啄食。把离开栖点的距离带入起飞曲线，第一步不会跳回原点。
function forage(a, ground, dt, dx, dy, pass) {
  const compact = a.bird==='puffin', plover = a.bird==='plover';
  const t = (a.time+a.seed*6.7)%6.7;
  const pace = t<1.3 && a.offset<.67 && pass>17 ? ease(t/.22)*ease((1.3-t)/.34) : 0;
  a.walk += (pace-a.walk)*Math.min(1,dt*12);
  const step = a.walk*dt*(plover ? .52 : compact ? .23 : .32);
  if (step>.00001) {
    a.offset += step;
    a.stride += step/(a.bird==='gull' ? .19 : .156);
    a.x = a.x0+a.cs*a.offset;
    a.y = a.y0+a.sn*a.offset;
  }
  if (step>.00001 || a.time===0) a.h = ground.height(a.x,a.y);
  const peck = Math.pow(Math.max(0,Math.sin(3.36*a.time+a.seed*13)),4);
  a.graze = (compact ? .32 : plover ? 1 : .54)*peck*(1-a.walk)*ease((pass-9)/9);
  const look = .54*ease((26-pass)/10)*Math.sin(a.angle-Math.atan2(dx,dy));
  a.look += (look-a.look)*Math.min(1,dt*6);
}

function fly(a, car, ground, dt, wind, day) {
  const dx = car.x-a.x0, dy = car.y-a.y0;
  const vx = car.vx || 0, vy = car.vy || 0;
  const ahead = Math.max(0,Math.min(1.55,-(dx*vx+dy*vy)/(vx*vx+vy*vy+1)));
  const pass = Math.hypot(dx+ahead*vx,dy+ahead*vy);
  const danger = (car.horn>0 && pass<72) || pass < (a.bird==='plover' ? 9 : 7)+a.seed*5;
  a.time += dt;
  if (!a.airborne && dt>0 && (danger || ((a.wait -= dt)<0 && day>.22))) {
    a.airborne = a.launching = true;
    a.approach = false;
  }
  if (!a.airborne) {
    forage(a,ground,dt,dx,dy,pass);
    return;
  }
  const pace = flightPace(a,wind);
  // 已经快落地也要允许复飞，抬高、展翅、解除减速各有自己的时间，不能跳到巡航高度。
  if (dt>0 && a.approach && danger) a.approach = false;
  let phase = a.phase+dt*pace/a.lap;
  if (phase>=1) {
    phase -= 1;
    a.launching = false;
    a.offset = 0;
    if (a.approach) {
      a.x = a.x0;
      a.y = a.y0;
      a.h = a.h0 = ground.height(a.x,a.y);
      a.angle = Math.PI/2-Math.atan2(a.sn,a.cs);
      a.pitch = a.bank = a.fly = a.phase = a.look = a.graze = 0;
      a.fold = 1;
      a.glide = a.brake = a.walk = 0;
      a.airborne = false;
      a.wait = 13+21*a.seed;
      return;
    }
  }
  // 车还停在原来的位置时再盘旋一圈，不能在车旁突然消失。
  if (dt>0 && !a.soaring && phase>.55 && phase<.7) a.approach = !danger && pass>17;
  a.phase = phase;
  const up = a.launching ? ease(phase/.23) : 1;
  const down = a.approach ? ease((1-phase)/.19) : 1;
  const glide = a.glide = Math.min(up,down,a.glide+dt*3.8/a.lap);
  a.brake = a.approach ? 1 : Math.max(0,a.brake-dt*1.54);
  a.walk = Math.max(0,a.walk-dt*5);
  let along = phase;
  if (a.launching && phase<.11) along *= 1-(1-phase/.11)**2;
  if (phase>.89) along += a.brake*(1-phase)*(1-(1-phase)/.11)**2;
  arc(a,along,a);
  a.cycle += beat[a.bird]*dt*(.94+.14*a.seed+.16*(1-glide));
  const spread = Math.min(a.launching ? ease(phase/.032) : 1,a.approach ? ease((1-phase)/.032) : 1);
  a.fold = Math.max(1-spread,a.fold-dt*4.6);
  a.graze *= Math.max(0,1-dt*9);
  a.look *= Math.max(0,1-dt*5);
  const speed = Math.hypot(vx,vy);
  const lift = speed>6 && danger ? 3*ease((1.2-Math.hypot(car.x-a.x,car.y-a.y)/speed)/.94) : 0;
  const last = a.evade || 0;
  a.evade = Math.max(last-3*dt,Math.min(last+10*dt,lift));
  a.groundZ = ground.height(a.x,a.y);
  flightPose(a,pace,wind,dt);
}

function flightPace(a,wind) {
  return 1+wind*.12*Math.cos(a.angle+.38);
}

// 渲染时风速和朝向可能已变。只重算姿态与离地高度，不再推进航迹。
function flightPose(a,pace,wind,dt) {
  const plover = a.bird==='plover', puffin = a.bird==='puffin';
  const glide = a.glide, phase = a.phase, z = a.groundZ;
  const flap = puffin ? .97 : plover ? .78 : ease(.46+.82*Math.sin(1.47*a.time+a.seed*tau)-wind*.48);
  a.fly = Math.max(1-glide,flap);
  // 椭圆沿逆时针绕行，内翼下压。按实际向心加速度侧倾，降落前减小俯角、抬头展翼。
  const inward = (tau*pace/a.lap)**2*a.radius*a.span/a.tangent;
  a.bank = -glide*(Math.atan(inward/9.81)+.063*wind*Math.sin(a.time*2.31));
  const flare = a.approach ? .16*(1-ease(glide/.27)) : 0;
  const pitch = ((a.approach ? .165 : -.28)*Math.sin(Math.PI*glide) - .065*a.fly - flare)*(1-a.fold);
  a.pitch += (pitch-a.pitch)*Math.min(1,dt*9);
  const height = a.altitude+a.clear+1.15*Math.sin(phase*tau*2+a.seed)+wind*.73*Math.cos(a.time*1.74);
  const rise = 1-a.fold;
  const base = a.h0+(z-a.h0)*(1-ease(glide/.17));
  a.h = Math.max(z+a.evade,z+1.7*glide,base+height*glide+(plover || puffin ? .22 : .44)*rise*(1-glide));
}

export function birds(ground,climate) {
  const { geo,roads } = ground;
  const list = [];
  let cellX, cellY, lastSeason, flocks = new Map(), summer = false;
  let terrain, bed, spring, focusX, focusY;
  function spawn(x,y,seed,summer) {
    const coast = geo.coastDistance(x,y), type = geo.type(x,y);
    const shore = Math.abs(coast)<310 && (type===0 || type===4 || type===6 || type===7);
    const town = builtUp(x,y);
    const cliff = shore && !town && summer && coast>0 && ground.height(x,y)>16;
    const meadow = summer && !shore && (type===5 || type===6 || type===7) && noise(seed,3)<.24;
    if (!shore && (!meadow || town)) return [];
    const heading = shore ? Math.atan2(geo.coastDistance(x+40,y)-geo.coastDistance(x-40,y),
      geo.coastDistance(x,y-40)-geo.coastDistance(x,y+40)) : tau*noise(seed);
    if (meadow) {
      // 金斑鸻在低草甸觅食，沿用草地渲染的同一张长势图，避开高草穗。
      let best = meadowPatch(x,y), bx = x, by = y;
      for (let n=0; n<8 && best>.34; n++) {
        const px = x+21*Math.sin(n*tau/8), py = y+21*Math.cos(n*tau/8);
        const patch = meadowPatch(px,py), t = geo.type(px,py);
        if (patch<best && t>=5 && t<=7 && !builtUp(px,py)) { best=patch; bx=px; by=py; }
      }
      x=bx; y=by;
    }
    const flock = [];
    const colony = shore && !town && (cliff || noise(seed,22)<.34);
    const count = colony ? 24 : shore ? 6 : 2;
    for (let i=0; i<count; i++) {
      const width = i<4 ? 11 : 38;
      const px = x+(noise(seed,i+12)-.5)*width, py = y+(noise(seed,i+16)-.5)*width;
      const soaring = shore && (town || i===0 || geo.type(px,py)===0 || geo.waterDepth(px,py)>.025);
      if (!soaring) {
        const hit = roads.nearest(px,py,14);
        if (hit && hit.d<hit.s.half+2.6 || raced(px,py,.7) || geo.waterDepth(px,py)>.025 ||
          solidRocks(px,py,.38).length || Math.abs(ground.height(px-1,py)-ground.height(px+1,py))>.48 ||
          Math.abs(ground.height(px,py-1)-ground.height(px,py+1))>.48) continue;
      }
      if (flock.some(b=>Math.hypot(b.x0-px,b.y0-py)<1.5)) continue;
      const kind = meadow ? 'plover' : cliff && i>0 ? 'puffin' : 'gull';
      const bearing = heading+.14*(i%5);
      if (!soaring) {
        const x1 = px+.8*Math.cos(bearing), y1 = py+.8*Math.sin(bearing);
        if (geo.waterDepth(x1,y1)>.025 || solidRocks(x1,y1,.38).length ||
            Math.abs(ground.height(x1,y1)-ground.height(px,py))>.19) continue;
      }
      const a = nest(ground,kind,px,py,bearing,noise(seed,i+5),soaring);
      if (a) {
        if (town) a.altitude += 15;
        a.colony = colony;
        flock.push(a);
      }
    }
    return flock;
  }
  function update(car,season,dt) {
    if (!geo.coastDistance) return;
    const ix = Math.floor(car.x/188), iy = Math.floor(car.y/188);
    const changed = cellX!==ix || cellY!==iy || lastSeason!==season;
    if (changed) {
      cellX=ix;
      cellY=iy;
      lastSeason=season;
      const previous = flocks;
      if (summer !== (season==='summer')) previous.clear();
      summer = season==='summer';
      flocks = new Map();
      list.length = 0;
      for (let i=ix-1; i<=ix+1; i++) for (let j=iy-1; j<=iy+1; j++) {
        const id = i+j*8192, seed = i*61+j*377;
        const group = previous.get(id) || spawn((i+.21+.58*noise(seed,1))*188,
          (j+.21+.58*noise(seed,2))*188,seed,season==='summer');
        flocks.set(id,group);
        list.push(...group);
      }
    }
    // 物理步与随后的零时长绘制共用飞行采样。切格、换地标或路床更新均重新取高。
    const reuse = dt===0 && !changed && terrain===geo.version && bed===ground.bedTexture.version &&
      spring===ground.spring && focusX===geo.focusX && focusY===geo.focusY;
    terrain=geo.version;
    bed=ground.bedTexture.version;
    spring=ground.spring;
    focusX=geo.focusX;
    focusY=geo.focusY;
    const wind = climate.u.wind?.value ?? .22, day = climate.u.daylight?.value ?? 1;
    for (const group of flocks.values()) {
      let flush = false;
      for (const a of group) {
        if (!a.airborne && a.colony && Math.hypot(a.x-car.x,a.y-car.y)<23) flush = true;
      }
      for (const a of group) {
        if (flush && !a.airborne && day>.22) a.wait = Math.min(a.wait,.03+.36*a.seed);
        if (reuse && a.airborne) flightPose(a,flightPace(a,wind),wind,0);
        else fly(a,car,ground,Math.min(dt,.25),wind,day);
      }
    }
  }
  return { list, update };
}
