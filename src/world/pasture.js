import { buildingHit, nearBuildings } from './objects.js';
import { builtUp, nearbyFarms } from './settlement-data.js';
import { raced, solidRocks } from './rocks.js';
import { junctionClearance } from './road-junction.js';
import { noise } from './site-mesh.js';
import { clearVehicle, escape } from './animal-contact.js';
import { strideLength } from './animal-pose.js';

const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const fieldOffsets = [[0,0],[2,1],[1,-2],[4,3],[3,-4],[9,5],[9,-5],[17,11],[17,-11]];
const penOffsets = [[0,0],[0,4],[0,-4],[-4,0]];
const tau = Math.PI * 2;
const step = 1 / 60;

function animal(group, x, y, i, angle, seed) {
  const horse = group.horse, lamb = !horse && i === 2 && seed < .71;
  const tone = horse ? Math.floor(7 * seed) : lamb ? 5 : seed < .46 ? 0 : seed < .74 ? 2 : seed < .85 ? 3 : seed < .94 ? 1 : 4;
  return {
    x, y, homeX: x, homeY: y, horse, lamb, tone, seed, angle, gait: 0, time: 0, cycle: seed,
    size: (lamb ? .69 : 1) * (.94 + .119 * noise(x,y)),
    horns: lamb ? 0 : i === 0 ? 1 : seed < .58 ? 0 : .73,
    graze: seed < .74 ? 1 : 0, watch: 0, look: 0, fear: 0, alert: 0, calm: 0, call: 0,
    targetX: x, targetY: y, next: 1.7 + 6.6 * seed, choice: 0,
  };
}

// 只在附近建一次短围栏、树干的平面投影。围网被撞开后再靠近时可以从缺口穿过。
function obstructions(group, ground) {
  if (group.fixtures === ground.fixtures && group.trees === ground.treeSolids && group.blocks) return;
  group.fixtures = ground.fixtures;
  group.trees = ground.treeSolids;
  const blocks = group.blocks = [];
  ground.treeSolids?.(group.x, group.y, 45, (x,y,r) => blocks.push({ x,y,r,dx:0,dy:0 }));
  ground.fixtures?.wires(group.x, group.y, 48, (x,y,bx,by,fallen) => {
    blocks.push({ x,y,r:.09,dx:bx-x,dy:by-y,fallen });
  });
}

function blocked(group, x, y, radius) {
  if (buildingHit(x,y,group.buildings)) return true;
  if (group.blocks) for (const b of group.blocks) {
    const dx = x-b.x, dy = y-b.y;
    if (Math.abs(dx)>6 || Math.abs(dy)>6) continue;
    const t = b.fallen ? clamp((dx*b.dx+dy*b.dy)/(b.dx*b.dx+b.dy*b.dy),0,1) : 0;
    if ((dx-b.dx*t)**2+(dy-b.dy*t)**2 < (radius+b.r)**2 && !b.fallen?.()) return true;
  }
  return solidRocks(x,y,radius).length > 0;
}

export function pasture(ground) {
  const roads = ground.roads, hit = {};
  let groups = new Map(), key = '', pens = [], remainder = 0;
  const herd = [];
  const height = (x,y) => ground.height(x,y);
  const dry = (x,y) => !raced(x,y,1.25) && ground.geo.waterDepth(x,y) <= .03;

  function room(group,x,y) {
    if (group.rows && Math.max(Math.abs(x-group.x), Math.abs(y-group.y)) > 16.38) return false;
    const type = ground.geo.type(x,y);
    if ((group.rows ? type < 2 : type < 5 || type > 7) || !dry(x,y)) return false;
    const q = roads.nearest(x,y,22,hit);
    if (q && Math.min(q.d-q.s.half-2, junctionClearance(roads,q.s,x,y)) < 1.8) return false;
    return !blocked(group,x,y,group.horse ? 1 : .54);
  }

  function clearOfOthers(a, group, x, y) {
    for (const b of group.members) {
      if (a === b) continue;
      const r = (a.size+b.size)*(a.horse ? 1.24 : .697);
      if ((x-b.x)**2 + (y-b.y)**2 < r*r) return false;
    }
    return true;
  }

  function place(group,x,y,i,angle,seed) {
    const { nx,ny } = group;
    const a = animal(group,x,y,i,angle,seed);
    a.pen = !!group.rows;
    if (group.kind==='deer' || group.kind==='fox') {
      a.kind = group.kind;
      a.lamb = false;
      a.size = (.91+.15*seed)*(a.horse ? .86 : .79);
    }
    for (const [away,along] of group.rows ? penOffsets : fieldOffsets) {
      const px = x+nx*away-ny*along, py = y+ny*away+nx*along;
      if (!clearOfOthers(a,group,px,py) || !room(group,px,py)) continue;
      a.x = a.targetX = a.homeX = px;
      a.y = a.targetY = a.homeY = py;
      group.members.push(a);
      return;
    }
  }

  function fields(car, season) {
    const gx = Math.floor(car.x/300), gy = Math.floor(car.y/300);
    const stamp = [gx,gy,season].join(',');
    if (stamp === key) return;
    key = stamp;
    const previous = groups;
    groups = new Map();
    pens = [];
    herd.length = 0;
    // 画质与网格切换只改变视距内的精度。两次查询重叠的田块保留原来的群体和受惊状态。
    for (const [x,y] of nearbyFarms((gx+.5)*300,(gy+.5)*300,650)) {
      const id = 'pen'+x+','+y;
      let group = previous.get(id);
      if (!group) {
        const q = roads.nearest(x,y,75);
        const dx = q ? x-q.x : 1, dy = q ? y-q.y : 0, d = Math.hypot(dx,dy) || 1;
        const fx = x+dx/d*49, fy = y+dy/d*49;
        if (ground.geo.type(fx,fy)<2 || roads.nearest(fx,fy,31) || !dry(fx,fy)) continue;
        if (Math.max(Math.abs(fx-car.x),Math.abs(fy-car.y)) < 22) continue;
        let free = true;
        for (let i=-3; i<=3 && free; i++) for (const s of [-18,18])
          if (!dry(fx+s,fy+i*6) || !dry(fx+i*6,fy+s)) free = false;
        if (!free) continue;
        group = { x:fx,y:fy,nx:dx/d,ny:dy/d,horse:true,members:[],rows:[],buildings:nearBuildings(fx,fy) };
        for (const side of [-18,18]) {
          const across = [], along = [];
          for (let i=-18; i<=18; i+=6) {
            across.push({ x:fx+i,y:fy+side });
            along.push({ x:fx+side,y:fy+i });
          }
          group.rows.push(across,along);
        }
        for (let i=0; i<3; i++)
          place(group,fx+noise(i,x)*18-9,fy+noise(i,y)*14-7,i,Math.PI-i*2.3,noise(x+i,y));
      }
      groups.set(id,group);
      pens.push(...group.rows);
      herd.push(...group.members);
      if (pens.length >= 12) break;
    }
    const grazing = season==='summer' || season==='autumn';
    for (let j=gy-1; j<=gy+1; j++) for (let i=gx-1; i<=gx+1; i++) {
      const id = i+j*8192, seed = i*71+j*349;
      let group = previous.get(id);
      if (!grazing && group?.kind==='sheep') continue;
      if (!group) {
        const q = roads.nearest((i+.5)*300,(j+.5)*300,145);
        if (!q || q.s.edge.attr[4] || q.s.edge.attr[5] || q.s.edge.highland) continue;
        const side = noise(seed)>.5 ? 1 : -1, off = q.s.half+7+noise(seed,1)*31;
        const nx = side*q.s.dy/q.s.len, ny = -side*q.s.dx/q.s.len;
        const x = q.x+nx*off, y = q.y+ny*off;
        if (![5,6,7].includes(ground.geo.type(x,y))) continue;
        if (builtUp(x,y)) continue;
        const east = x>660000 && y>380000;
        const low = height(x,y)<250 && Math.abs(height(x+10,y)-height(x-10,y))<3 &&
          Math.abs(height(x,y+10)-height(x,y-10))<3;
        const valley = (x>355000 && x<520000 && y<432000) || (y>500000 && x>415000 && x<605000);
        const roll = noise(seed,42);
        const kind = east && roll<.17 ? 'deer' : low && roll<(valley ? .36 : east ? .26 : .17) ? 'horse'
          : roll>.94 ? 'fox' : 'sheep';
        if (kind==='sheep' && (!grazing || noise(seed,46)<.23)) continue;
        const horse = kind==='horse' || kind==='deer';
        const count = kind==='fox' ? 1 : horse ? 3+Math.floor(noise(seed,47)*10)
          : noise(seed,50)<.1 ? 1 : 4+Math.floor(noise(seed,49)*7);
        group = { x,y,nx,ny,horse,members:[],buildings:nearBuildings(x,y),kind };
        for (let a=0; a<count; a++) {
          const edge = !a && !horse && noise(seed,9)>.92;
          const spread = horse ? 19 : 9;
          const px = edge ? q.x+nx*(q.s.half+4.5) : x+(noise(seed,a+2)-.35)*spread;
          const py = edge ? q.y+ny*(q.s.half+4.5) : y+(noise(seed,a+15)-.35)*spread;
          place(group,px,py,a,Math.PI-noise(seed,a)*6,noise(seed,a+28));
        }
        if (horse && group.members.length<3) continue;
        if (kind==='sheep' && count===1 && !q.s.edge.street && q.s.half<4.6 && noise(seed,51)<.55) {
          const a = group.members[0], across = q.s.half+6;
          if (a && room(group,q.x-nx*across,q.y-ny*across)) {
            a.cross = {x:q.x,y:q.y,dx:nx*across,dy:ny*across,wait:4+seed%13,side:1};
          }
        }
      }
      groups.set(id,group);
      herd.push(...group.members);
    }
  }

  function react(group,car,dt,from,traffic) {
    const speed = Math.abs(car.speed || 0);
    let alarm = 0;
    for (const a of group.members) {
      const dx = a.x-car.x, dy = a.y-car.y;
      const vx = car.vx || 0, vy = car.vy || 0;
      const away = Math.hypot(dx,dy);
      const ahead = clamp((dx*vx+dy*vy)/(vx*vx+vy*vy+1),0,1.04);
      const pass = Math.hypot(dx-ahead*vx,dy-ahead*vy);
      const zone = a.horse ? 5.4 : 8.3;
      a.previousX = a.x;
      a.previousY = a.y;
      a.jump = Math.max(0,(a.jump || 0)-dt);
      a.contact = Math.max(0,(a.contact || 0)-dt);
      const risk = clamp((zone+Math.min(9,speed*.48)-pass)/zone,0,1);
      // 靠近时先警觉，车安静停住后逐渐习惯，紧贴车身时仍会躲避。
      a.calm = speed < .65 && away < 38 ? Math.min(1,a.calm+dt/(5.2+3.7*a.seed)) : 0;
      a.alert = clamp((36+speed*.63-away)/18,0,1)*(1-.88*a.calm);
      a.fear = Math.max(0,a.fear-dt*(a.lamb ? .29 : .38),risk,car.horn>0 && away<59 ? .92 : 0);
      const toward = wrap(a.angle-Math.atan2(-dx,-dy));
      a.look += (clamp(toward,-.82,.82)*a.alert-a.look)*dt*5;
      alarm = Math.max(alarm,a.fear);
    }
    for (const a of group.members) {
      const fright = Math.max(a.fear,alarm*(a.lamb ? .93 : .63));
      const leader = group.members[0];
      a.time += dt;
      let tx = a.targetX, ty = a.targetY;
      if (fright > .14) {
        const dx = a.x-car.x, dy = a.y-car.y, r = Math.hypot(dx,dy) || 1;
        tx = a.x+dx/r*7+group.nx*5;
        ty = a.y+dy/r*7+group.ny*5;
        const flee = escape(a,car);
        if (flee) {
          tx = a.x+car.vy*flee;
          ty = a.y-car.vx*flee;
        }
        if (group.rows) {
          tx = clamp(tx,group.x-14,group.x+14);
          ty = clamp(ty,group.y-14,group.y+14);
        }
        a.next = a.time+1.3+a.seed*2;
        a.targetX = a.x; a.targetY = a.y;
      } else if (a.time >= a.next) {
        const dir = tau*noise(++a.choice,a.homeX), dist = (.56+noise(a.choice,a.homeY))*(a.horse ? 4.47 : 2.9);
        tx = a.targetX = a.homeX+Math.sin(dir)*dist;
        ty = a.targetY = a.homeY+Math.cos(dir)*dist;
        a.next = a.time+9.2+7.8*noise(a.choice,a.seed);
      }
      const crossing = a.cross;
      if (crossing && from) {
        const c = crossing;
        const clear = v => {
          const x = v.x-c.x, y = v.y-c.y;
          return Math.hypot(x,y)>Math.max(42,Math.abs(v.speed || 0)*8);
        };
        if (!c.go && (c.wait-=dt)<=0 && clear(car) && traffic.every(clear) && fright<.1) {
          c.side *= -1;
          c.go = true;
        }
        if (c.go) {
          if (fright>.14) c.side = Math.sign((a.x-c.x)*c.dx+(a.y-c.y)*c.dy) || c.side;
          tx = c.x+c.side*c.dx;
          ty = c.y+c.side*c.dy;
          if (Math.hypot(tx-a.x,ty-a.y)<.64) {
            c.go = false;
            c.wait = 45;
            a.homeX = a.targetX = tx;
            a.homeY = a.targetY = ty;
          }
        }
      }
      const fromLeader = Math.hypot(leader.x-a.x,leader.y-a.y);
      if (a.lamb && fromLeader > 4.3 && a.fear<.38) {
        tx = .72*leader.x+.28*tx;
        ty = .72*leader.y+.28*ty;
      }
      let dx = tx-a.x, dy = ty-a.y;
      const gap = Math.hypot(dx,dy);
      const walking = gap > (a.lamb ? .63 : .42) && (crossing?.go || fright > .14 || a.alert < .6 || fromLeader > 12);
      if (walking) {
        dx /= gap; dy /= gap;
        for (const b of group.members) {
          if (a === b) continue;
          const bx = a.x-b.x, by = a.y-b.y, r = Math.hypot(bx,by);
          const force = clamp((a.horse ? 4 : 2.67)-r,0,1.45)/Math.max(.2,r);
          dx += bx*force; dy += by*force;
        }
      }
      const turn = walking ? wrap(Math.atan2(dx,dy)-a.angle) : 0;
      const rate = (a.horse ? 1.32 : 2.14)+fright*3.2;
      a.angle += clamp(turn,-rate*dt,rate*dt);
      const pace = crossing?.go ? 3.8 : fright > .14 ? 1.16+fright*(a.horse ? 4.36 : 4.71)
        : a.lamb && fromLeader>5 ? 2.27 : (a.horse ? 1.24 : .81)*(.86+.23*a.seed);
      const desired = walking ? Math.min(pace,gap*1.3)*clamp(1.43-Math.abs(turn),0,1) : 0;
      a.gait += clamp(desired-a.gait,-dt*7.6,dt*(2.63+fright*6.9));
      if (a.gait > .01) {
        const travel = dt*a.gait, x = a.x+Math.sin(a.angle)*travel, y = a.y+Math.cos(a.angle)*travel;
        if (clearOfOthers(a,group,x,y) && (crossing?.go ? dry(x,y) && !blocked(group,x,y,.54) : room(group,x,y))) {
          a.x = x;
          a.y = y;
          a.cycle += travel / (a.size*strideLength(a.horse,a.gait/a.size));
        } else {
          a.gait = 0;
          a.next = a.time + .3;
          a.targetX = a.x; a.targetY = a.y;
        }
      }
      if (from) {
        const free = (x,y)=>room(group,x,y) && clearOfOthers(a,group,x,y);
        // 转身来不及时先向安全侧跨步，给最后的车身分离留余量。
        const flee = escape(a,car);
        if (flee && speed>12 && !crossing?.go) {
          const dx = car.vy/speed, dy = -car.vx/speed;
          const left = (a.x-car.x)*dx+(a.y-car.y)*dy;
          const lead = dx*(a.y-car.y)-dy*(a.x-car.x);
          if (lead<speed*.95+5 && Math.abs(left)<(a.horse ? 3.4 : 2.6)) {
            const side = Math.sign(flee);
            const shift = dt*(a.horse ? 5.2 : 4);
            for (const forward of [0,-.8,.8]) {
              const step = shift/Math.hypot(1,forward);
              const x = a.x+(dx*side-dy*forward)*step, y = a.y+(dy*side+dx*forward)*step;
              if (!free(x,y)) continue;
              a.x = x; a.y = y;
              a.cycle += shift/(a.size*strideLength(a.horse,4));
              if (lead<speed*.36+4 && !a.jump) a.jump = .46;
              break;
            }
          }
        }
        clearVehicle(a,car,from,height,free);
      }
      const watch = Math.max(fright,a.alert);
      a.watch += (watch-a.watch)*dt*5.7;
      const feeding = !walking && a.gait<.09 && watch < .38 && Math.sin(a.time*.79+a.seed*tau)<.56;
      a.graze += clamp(Number(feeding)-a.graze,-dt*(fright>.14 ? 4.6 : 2),dt*.86);
    }
  }

  function update(car,season,dt,from,traffic=[]) {
    fields(car,season);
    remainder += Math.min(.25,dt);
    while (remainder >= step) {
      for (const group of groups.values()) {
        if (Math.abs(group.x-car.x)>135 || Math.abs(group.y-car.y)>135 || !group.members.length) continue;
        obstructions(group,ground);
        react(group,car,step,from,traffic);
      }
      remainder -= step;
    }
    return pens;
  }
  function clear() {
    key = '';
    groups.clear();
    herd.length = remainder = 0;
  }
  return { update, clear, herd };
}
