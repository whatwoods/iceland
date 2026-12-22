import { panelImpulseFraction, panelShearArm } from './panel-response.js';

// Stroke includes both the bumper and the obstacle's give. Heights are above the road.
export const surfaces = {
  concrete: { seconds: .014, travel: .19, height: .42, grip: 1, bounce: 1 },
  rail: { seconds: .026, travel: .27, height: .36, grip: .72, bounce: .8 },
  tires: { seconds: .055, travel: .48, height: .44, grip: 1.7, bounce: .48 },
  post: { seconds: .018, travel: .24, height: .43, grip: 1.25, bounce: .52 },
  car: { seconds: .026, travel: .32, height: .42, grip: .9, bounce: .7 },
};

const clamp = (x, limit) => Math.max(-limit, Math.min(limit, x));

// Use the same torque arm for velocity, effective mass and angular impulse.
function axis(car, box, x, z, arm, height) {
  const b = car.body;
  const tx = height*z, ty = arm, tz = -height*x;
  const dx = box.xx*tx + box.ix*ty + box.xz*tz;
  const dy = box.ix*tx + box.iy*ty + box.iz*tz;
  const dz = box.xz*tx + box.iz*ty + box.zz*tz;
  return {
    inverse: box.im + tx*dx + ty*dy + tz*dz,
    speed: () => b.vx*x + b.vz*z + b.wx*tx + b.wy*ty + b.wz*tz,
    push(j) {
      b.vx += x*j*box.im; b.vz += z*j*box.im;
      b.wx += dx*j; b.wy += dy*j; b.wz += dz*j;
    },
  };
}

function record(car, box, e, other) {
  const t = car.tel;
  const x = e.x-car.body.x, z = e.z-car.body.z;
  e.left = x*box.lx+z*box.lz;
  e.forward = x*box.fx+z*box.fz;
  e.delta = e.impulse * box.im;
  t.contacts.push(e);
  const source = other ? 'car' : 'world';
  const knock = other ? e.delta : e.first ? e.closing : 0;
  t[source+'Hit'] = Math.max(t[source+'Hit'],knock);
  t[source+'ImpulseX'] += e.nx*e.impulse;
  t[source+'ImpulseZ'] += e.nz*e.impulse;
  t.hit = Math.max(t.hit,knock);
  t.scrape = Math.max(t.scrape,Math.abs(e.slip));
}

export function impact(car,a,surface,hit,dt,other,b) {
  const kind = other ? 'car' : surface.material;
  const profile = surfaces[kind];
  const { nx, nz, px, pz, depth } = hit;
  const key = other || surface;
  let state = car.contacts.get(key) || car.previousContacts.get(key);
  if (other && state !== (other.contacts.get(car) || other.previousContacts.get(car))) state = null;
  if (!state) {
    state = { age: 0, rebound: 0, released: false, energy: 0 };
  }
  car.contacts.set(key,state);
  if (other) other.contacts.set(car,state);
  const first = state.age === 0;
  const width = surface.post ? 0 : Math.max(0,hit.span*2);
  const travel = surface.response?.travel ?? profile.travel;
  const compression = Math.min(1,depth/travel);
  const normalSpeed = -((car.body.vx-(other?.body.vx||0))*nx+(car.body.vz-(other?.body.vz||0))*nz);
  const capture = surface.capture || 0;
  const panel = !other && !surface.post;
  const stroke = surface.response?.travel ?? (kind === 'concrete' ? .005 : travel);
  const recovery = Math.max(.005,Math.min(stroke,depth-2*dt));
  // Broad, sliding faces distribute load. An isolated post retains the full lever.
  const load = Math.min(1,Math.max(0,normalSpeed-surface.scrapeSpeed)/surface.scrapeSpeed);
  let spread = surface.post ? 0 : other ? Math.min(.91,.68+width*.13+compression*.12)*Math.min(1,Math.max(0,normalSpeed)/3) :
    Math.max(surface.supportShare, capture, Math.min(.91,surface.impactSpread+.075*Math.min(1,Math.abs(car.body.vx*nz-car.body.vz*nx)/20)+width*.01+compression*.01)*load);
  if (panel && !state.released) {
    state.spread = Math.max(state.spread || 0,spread);
    spread = state.spread;
  }
  const y = capture ? car.body.y : other ? Math.min(a.y0-car.spec.clearance,b.y0-other.spec.clearance)+profile.height :
    Math.min(surface.y1,Math.max(surface.y0,a.y0-car.spec.clearance+profile.height));
  let shearArm = surface.post ? 1 : other ? .42 : surface.shearArm;
  if (surface.edgeShearArm !== undefined && a.fx*nx+a.fz*nz < 0)
    shearArm = panelShearArm(shearArm,surface.edgeShearArm,a.lx*nx+a.lz*nz);
  function contact(c,box) {
    const dx=px-c.body.x, dz=pz-c.body.z;
    const h=clamp(y-c.body.y,.22) * (panel ? Math.min(1,Math.max(0,normalSpeed)/5) : 1);
    const arm=dz*nx-dx*nz;
    // A loaded face can support the torque needed to cancel spin within its clipped span.
    const pivot = normalSpeed > 0 && normalSpeed < surface.scrapeSpeed ?
      -c.body.wy*box.im/(normalSpeed*box.W) : 0;
    const support = other ? arm : arm + clamp(pivot-arm,width*.5);
    return {
      h,
      n: axis(c,box,nx,nz,support*(1-spread*(other ? .78 : 1)),h),
      t: axis(c,box,-nz,nx,-(dx*nx+dz*nz)*shearArm,h),
    };
  }
  const A=contact(car,a), B=other && contact(other,b);
  const centerClosure = (B ? B.n.speed() : 0)-A.n.speed();
  const arm = (pz-car.body.z)*nx-(px-car.body.x)*nz;
  const cornerClosure = normalSpeed-car.body.wy*arm;
  const closing = panel && !capture && normalSpeed > surface.scrapeSpeed ?
    Math.min(centerClosure,cornerClosure) : centerClosure;
  if (closing <= 0) {
    state.released = true;
    return recovery;
  }
  const seconds = surface.response?.seconds ?? profile.seconds;
  state.age += dt;
  const duration = state.age;
  const inv = A.n.inverse+(B ? B.n.inverse : 0)+(panel ? a.W*arm*arm*spread*(1-spread) : 0);
  const limit = surface.maxBounce ?? 3.5;
  if (first) {
    const tangent = A.t.speed()-(B ? B.t.speed() : 0);
    const incidence = surface.post ? 1 : closing**2/(closing**2+tangent**2);
    const speed = Math.min(limit,Math.max(0,closing-1)*surface.restitution*profile.bounce)*incidence;
    state.rebound = speed*speed/(2*inv);
  }
  const finish = capture || (panel && normalSpeed < surface.scrapeSpeed) || duration >= 2*seconds || closing < surface.scrapeSpeed || state.released;
  const remaining = Math.max(0,travel-depth);
  // Retain a short compression phase even when the first discrete sample is deep.
  // The position solver clips any excess travel independently.
  const residual = surface.response ? closing*(1-panelImpulseFraction(surface.response,depth,closing,dt)) : finish ? 0 : Math.min(closing*Math.exp(-dt/seconds),Math.max(remaining,.18*travel)/dt);
  // The effective mass may change as a corner becomes a full face. Return only stored work.
  const rebound = finish && !state.released ? Math.min(limit,Math.sqrt(2*inv*state.rebound)) : 0;
  if (finish) state.released=true;
  const j = (closing-residual+rebound)/inv;
  A.n.push(j); if (B) B.n.push(-j);
  const slip = A.t.speed()-(B ? B.t.speed() : 0);
  const drag = 1+Math.max(0,1-closing/surface.scrapeSpeed)*Math.min(1,Math.abs(slip)/surface.panelSpeed)**2*(panel ? surface.scrapeMultiplier-1 : 7);
  const shearShare = panel ? .25+.75*capture : 1;
  const tangentMass = panel && !shearArm ? a.im : A.t.inverse+(B ? B.t.inverse : 0);
  const shear = clamp(-shearShare*slip/tangentMass,j*surface.friction*profile.grip*drag);
  A.t.push(shear); if (B) B.t.push(-shear);
  const frictionWork = Math.abs(shear*(slip+A.t.speed()-(B ? B.t.speed() : 0))*.5);
  const energy = Math.max(0,(closing**2-residual**2)/(2*inv)-(first ? state.rebound : 0));
  const share = other ? other.spec.mass/(car.spec.mass+other.spec.mass) : 1;
  const event = { priorEnergy:state.energy*share, width, material:kind, first, duration, closing, compression, x:px,y:car.body.y+A.h+(surface.contactHeight||0),z:pz,nx,nz,
    impulse:j, shear, slip, frictionWork:frictionWork*share, energy:energy*share };
  record(car,a,event,other);
  if (other) record(other,b,{ ...event,y:other.body.y+B.h,nx:-nx,nz:-nz,priorEnergy:state.energy*(1-share),energy:energy*(1-share),frictionWork:frictionWork*(1-share) },car);
  state.energy += energy;
  return state.released ? recovery : stroke;
}
