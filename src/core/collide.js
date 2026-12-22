// What a car can run into: walls, posts and other cars.
//
// On the ground plane a car uses its registered outline or its width and length.
// Walls are thick segments and posts are circles. Height intervals let a car
// in the air clear an obstacle. A contact
// pushes the car out. Panels spread the normal impulse and scrub speed along
// the surface. Posts take the blow at a single point.
//
// A fixed wall may give its horizontal impulse a vertical moment arm relative
// to the centre of mass. Contacts are tested at each physics step.

import { impact, surfaces } from './impact.js';
import { releaseBreakaway } from './breakaway.js';
import { applyPanelMoment, panelApproachStep } from './panel-response.js';
import { polygon, footprintPolygon, placeFootprint, obstacleFootprint, footprintContact, contactOnNormal } from './footprint.js';

const CELL = 16; // m, the grid walls and posts are filed in
const SLOP = 0.005; // m of overlap left alone
const MAX_PANEL_LEAD = 0.15; // m, maximum approach distance on either wall face
const MATERIAL = {
  friction: 0.2, restitution: 0.15, maxBounce: 3.5,
  impactSpread: 0.88, scrapeSpeed: 1, scrapeMultiplier: 10, panelSpeed: 20,
};
const key = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768);

const box = () => ({ cx: 0, cz: 0, fx: 0, fz: 1, lx: 1, lz: 0, hw: 0, hl: 0, y0: 0, y1: 0, im: 0, W: 0, ix: 0, iy: 0, iz: 0,
  local: null, outline: polygon(), placed: false });
const A = box(), B = box();
const cachedOutlines = new WeakMap(), obstacleShape = polygon(2);
const hit = { px: 0, pz: 0, nx: 0, nz: 0, depth: 0, span: 0 };

function verticesChanged(points, local) {
  if(points.length!==local.count)return true;
  for(let i=0;i<points.length;i++) {
    if(points[i][0]!==local.x[i] || points[i][1]!==local.z[i])return true;
  }
  return false;
}

/** The car's box on the plan, and what an impulse about the vertical does to its spin. */
function boxOf(car, o) {
  const b = car.body, spec = car.spec, g = car.geometry;
  const { qx, qy, qz, qw } = b;
  const Xx = 1 - 2 * (qy * qy + qz * qz), Xy = 2 * (qx * qy + qw * qz), Xz = 2 * (qx * qz - qw * qy);
  const Yx = 2 * (qx * qy - qw * qz), Yy = 1 - 2 * (qx * qx + qz * qz), Yz = 2 * (qy * qz + qw * qx);
  const Zx = 2 * (qx * qz + qw * qy), Zy = 2 * (qy * qz - qw * qx), Zz = 1 - 2 * (qx * qx + qy * qy);
  const l = Math.hypot(Zx, Zz) || 1;
  o.fx = Zx / l; o.fz = Zz / l;
  o.lx = o.fz; o.lz = -o.fx;
  const bodyShape = spec.footprint;
  const centre = g.mid + (bodyShape ? bodyShape.offsetZ : 0);
  o.cx = b.x + o.fx * centre; o.cz = b.z + o.fz * centre;
  o.hw = (bodyShape ? bodyShape.width : spec.size[0]) / 2;
  o.hl = (bodyShape ? bodyShape.length : spec.size[2]) / 2;
  o.placed = false;
  o.local = null;
  if (bodyShape) {
    let cached = cachedOutlines.get(bodyShape);
    if (!cached || cached.width !== bodyShape.width || cached.length !== bodyShape.length ||
        cached.frontRadius !== bodyShape.frontRadius || cached.rearRadius !== bodyShape.rearRadius ||
        cached.offsetZ !== bodyShape.offsetZ || cached.vertices!==bodyShape.vertices ||
        (bodyShape.vertices && !cached.fixed && verticesChanged(bodyShape.vertices,cached.polygon))) {
      const local=footprintPolygon(bodyShape);
      let hw=o.hw,hl=o.hl;
      if(bodyShape.vertices)for(let i=0;i<local.count;i++) {
        hw=Math.max(hw,Math.abs(local.x[i]));hl=Math.max(hl,Math.abs(local.z[i]));
      }
      const fixed=!!bodyShape.vertices && Object.isFrozen(bodyShape.vertices) && bodyShape.vertices.every(Object.isFrozen);
      cached = { ...bodyShape, polygon:local, hw, hl, fixed };
      cachedOutlines.set(bodyShape, cached);
    }
    o.local = cached.polygon;o.hw=cached.hw;o.hl=cached.hl;
  }
  o.y0 = b.y - spec.cgHeight + spec.clearance;
  o.y1 = b.y - spec.cgHeight + spec.size[1];
  o.im = 1 / spec.mass;
  // the inverse inertia, in the world, applied to the vertical axis
  const ax = Xy / g.inertia[0], ay = Yy / g.inertia[1], az = Zy / g.inertia[2];
  o.ix = Xx * ax + Yx * ay + Zx * az;
  o.iy = Xy * ax + Yy * ay + Zy * az;
  o.iz = Xz * ax + Yz * ay + Zz * az;
  o.W = o.iy;
  // Remaining entries of the symmetric world inverse inertia for pitch and roll.
  const [i,j,k] = g.inertia;
  o.xx = Xx*Xx/i + Yx*Yx/j + Zx*Zx/k;
  o.xz = Xx*Xz/i + Yx*Yz/j + Zx*Zz/k;
  o.zz = Xz*Xz/i + Yz*Yz/j + Zz*Zz/k;
  return o;
}

function push(b, o, jx, jz, torque) {
  b.vx += jx * o.im; b.vz += jz * o.im;
  b.wx += o.ix * torque; b.wy += o.iy * torque; b.wz += o.iz * torque;
}

function outline(o) {
  if (!o.placed) { placeFootprint(o.outline,o,o.local); o.placed = true; }
  return o.outline;
}

function profileHit(o, item, grid) {
  if (item.post) obstacleFootprint(obstacleShape,item.x,item.z,item.x,item.z,item.radius);
  else obstacleFootprint(obstacleShape,item.x0,item.z0,item.x1,item.z1,item.radius);
  const body = outline(o);
  if (!footprintContact(body,obstacleShape,hit)) return false;
  if (!item.post) {
    const along = hit.nx*item.dx + hit.nz*item.dz;
    if (Math.abs(along)>1e-8 && coveredEnd(o,item,along,grid)) {
      const side = (o.cz-item.z0)*item.dx - (o.cx-item.x0)*item.dz;
      const sign = side >= 0 ? 1 : -1;
      const nx = -sign*item.dz, nz = sign*item.dx;
      const projection = nx*hit.nx + nz*hit.nz;
      const limit = projection > 0 ? hit.depth/projection : Infinity;
      contactOnNormal(body,obstacleShape,nx,nz,hit);
      hit.depth = Math.min(hit.depth,limit);
      if (hit.depth <= 0) return false;
    }
  }
  return true;
}

function overlap(o, ux, uz, lo, hi) {
  const c = o.cx * ux + o.cz * uz;
  const r = o.hw * Math.abs(o.lx * ux + o.lz * uz) + o.hl * Math.abs(o.fx * ux + o.fz * uz);
  const up = hi - (c - r), down = c + r - lo;
  if (up <= 0 || down <= 0) return false;
  if (up < hit.depth) { hit.depth = up; hit.nx = ux; hit.nz = uz; }
  if (down < hit.depth) { hit.depth = down; hit.nx = -ux; hit.nz = -uz; }
  return true;
}

// An endpoint can support a normal only if the next segment does not extend
// beyond it along that normal. Check the original parts even for a merged face.
function coveredEnd(o, w, along, grid) {
  const end = along > 0;
  const x = end ? w.x1 : w.x0, z = end ? w.z1 : w.z0;
  const parts = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  for (const p of parts) {
    if (p.post || p === w || Math.max(o.y0, w.y0, p.y0) > Math.min(o.y1, w.y1, p.y1)) continue;
    let sign;
    if (p.x0 === x && p.z0 === z) sign = 1;
    else if (p.x1 === x && p.z1 === z) sign = -1;
    else continue;
    const dx = sign * p.dx, dz = sign * p.dz;
    if ((end ? 1 : -1) * (w.dx * dx + w.dz * dz) > 1e-8 && hit.nx * dx + hit.nz * dz > 1e-8) return true;
  }
  return false;
}

// All four SAT axes reject separated boxes, including at an internal seam.
// Only an exposed feature may supply the impulse and depenetration normal.
function wallHit(o, w, grid) {
  hit.depth = Infinity;
  for (let i = 0; i < 4; i++) {
    const ux = i === 0 ? o.lx : i === 1 ? o.fx : i === 2 ? -w.dz : w.dx;
    const uz = i === 0 ? o.lz : i === 1 ? o.fz : i === 2 ? w.dx : w.dz;
    const pa = w.x0 * ux + w.z0 * uz, pb = w.x1 * ux + w.z1 * uz;
    if (!overlap(o, ux, uz, Math.min(pa, pb) - w.radius, Math.max(pa, pb) + w.radius)) return false;
  }
  const along = hit.nx * w.dx + hit.nz * w.dz;
  if (Math.abs(along) > 1e-8 && coveredEnd(o, w, along, grid)) {
    const nx = -w.dz, nz = w.dx;
    const side = (o.cx - w.x0) * nx + (o.cz - w.z0) * nz;
    const sign = side >= 0 ? 1 : -1;
    const extent = o.hw * Math.abs(o.lx * nx + o.lz * nz) + o.hl * Math.abs(o.fx * nx + o.fz * nz);
    // Stop pushing once either the original separating plane or the side clears.
    // Extending the whole side plane beyond a convex joint would lift the car off the rail.
    const projection = sign * (nx * hit.nx + nz * hit.nz);
    hit.depth = Math.min(projection > 0 ? hit.depth / projection : Infinity, extent + w.radius - Math.abs(side));
    hit.nx = sign * nx; hit.nz = sign * nz;
  }
  const ua = (w.x0 - o.cx) * o.lx + (w.z0 - o.cz) * o.lz, va = (w.x0 - o.cx) * o.fx + (w.z0 - o.cz) * o.fz;
  const du = (w.x1 - w.x0) * o.lx + (w.z1 - w.z0) * o.lz, dv = (w.x1 - w.x0) * o.fx + (w.z1 - w.z0) * o.fz;
  let t0 = 0, t1 = 1;
  const eu = o.hw + w.radius, ev = o.hl + w.radius;
  for (let i = 0; i < 4; i++) {
    const p = i === 0 ? -du : i === 1 ? du : i === 2 ? -dv : dv;
    const q = i === 0 ? ua + eu : i === 1 ? eu - ua : i === 2 ? va + ev : ev - va;
    if (p === 0) { if (q < 0) t0 = 2; continue; }
    const t = q / p;
    if (p < 0) { if (t > t0) t0 = t; } else if (t < t1) t1 = t;
  }
  let t = (t0 + t1) / 2;
  if (t0 > t1) {
    // only the thickness reaches the box: take the point of the wall nearest its centre
    t = ((o.cx - w.x0) * w.dx + (o.cz - w.z0) * w.dz) / w.length;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
  }
  // The clipped face can support load anywhere between its ends.
  hit.span = Math.max(0, t1 - t0) * w.length * 0.5 * Math.abs(w.dz * hit.nx - w.dx * hit.nz);
  hit.px = w.x0 + (w.x1 - w.x0) * t;
  hit.pz = w.z0 + (w.z1 - w.z0) * t;
  return true;
}

function postHit(o, p) {
  const u = (p.x - o.cx) * o.lx + (p.z - o.cz) * o.lz, v = (p.x - o.cx) * o.fx + (p.z - o.cz) * o.fz;
  const cu = u < -o.hw ? -o.hw : u > o.hw ? o.hw : u, cv = v < -o.hl ? -o.hl : v > o.hl ? o.hl : v;
  const du = cu - u, dv = cv - v;
  const d = Math.hypot(du, dv);
  if (d >= p.radius) return false;
  if (d > 1e-6) {
    // the post is outside the box: push the box along the line from the post to its nearest point
    hit.nx = (o.lx * du + o.fx * dv) / d;
    hit.nz = (o.lz * du + o.fz * dv) / d;
    hit.depth = p.radius - d;
    hit.px = o.cx + o.lx * cu + o.fx * cv;
    hit.pz = o.cz + o.lz * cu + o.fz * cv;
  } else {
    // the post's centre is inside: out through the nearest side
    const su = o.hw - Math.abs(u), sv = o.hl - Math.abs(v);
    const side = su < sv;
    const s = side ? (u > 0 ? -1 : 1) : v > 0 ? -1 : 1;
    hit.nx = (side ? o.lx : o.fx) * s;
    hit.nz = (side ? o.lz : o.fz) * s;
    hit.depth = (side ? su : sv) + p.radius;
    hit.px = p.x;
    hit.pz = p.z;
  }
  return true;
}

function resolve(car, o, item, dt, solve, heightMoment) {
  const b = car.body, nx = hit.nx, nz = hit.nz;
  const count = car.tel.contacts.length;
  const stroke = solve ? impact(car,o,item,hit,dt) : item.response?.travel ?? surfaces[item.material].travel;
  const event = car.tel.contacts[count];
  if (event && item.contactHeight) {
    heightMoment.x += item.contactHeight * (event.impulse*nz + event.shear*nx);
    heightMoment.z -= item.contactHeight * (event.impulse*nx - event.shear*nz);
  }
  const out = hit.depth - stroke;
  if (out > 0) { b.x += nx * out; b.z += nz * out; o.cx += nx * out; o.cz += nz * out; o.placed = false; }
  return event?.closing || 0;
}

function faceGap(o,w,nx,nz,cx,cz,fx,fz) {
  const localX=fz*nx-fx*nz, localZ=fx*nx+fz*nz;
  let support=-(Math.abs(localX)*o.hw+Math.abs(localZ)*o.hl);
  if (o.local) {
    support=Infinity;
    for(let i=0;i<o.local.count;i++)
      support=Math.min(support,o.local.x[i]*localX+o.local.z[i]*localZ);
  }
  return (cx-w.x0)*nx+(cz-w.z0)*nz+support-w.radius;
}

function initialGap(car,o,w,nx,nz,gap,previous,dt) {
  const b=car.body;
  if (!previous) return gap-(b.vx*nx+b.vz*nz)*dt;
  const x=2*(previous.qx*previous.qz+previous.qw*previous.qy);
  const z=1-2*(previous.qx*previous.qx+previous.qy*previous.qy);
  const length=Math.hypot(x,z)||1, fx=x/length, fz=z/length;
  const offset=car.geometry.mid+(car.spec.footprint?.offsetZ??0);
  return faceGap(o,w,nx,nz,previous.x+fx*offset,previous.z+fz*offset,fx,fz);
}

const approachStep={share:0,correctionTime:0};

function fixedWallHit(o,w,grid) {
  return o.local?profileHit(o,w,grid):wallHit(o,w,grid);
}

/** Compute the full finite face response, then apply just this step's share of its changes. */
function approachWall(car,o,w,dt,previous,grid,heightMoment) {
  const b=car.body;
  const side=(o.cz-w.z0)*w.dx-(o.cx-w.x0)*w.dz>=0?1:-1;
  const nx=-side*w.dz,nz=side*w.dx;
  const along=-(b.vx*nx+b.vz*nz);
  if (!(along>0 && dt>0)) return false;
  const lead=Math.min(MAX_PANEL_LEAD,along*w.approachDuration*.5);
  const gap=faceGap(o,w,nx,nz,o.cx,o.cz,o.fx,o.fz);
  if (gap>=lead) return false;
  const start=initialGap(car,o,w,nx,nz,gap,previous,dt);
  const x=b.x,z=b.z,cx=o.cx,cz=o.cz;
  // Translating the car towards the wall is equivalent to bringing the finite face out by lead.
  b.x-=nx*lead; b.z-=nz*lead; o.cx-=nx*lead; o.cz-=nz*lead; o.placed=false;
  const vx=b.vx,vz=b.vz,wx=b.wx,wy=b.wy,wz=b.wz;
  const mx=heightMoment.x,mz=heightMoment.z,jx=car.tel.worldImpulseX??0,jz=car.tel.worldImpulseZ??0;
  let closing=0;
  if (fixedWallHit(o,w,grid) && hit.nx*nx+hit.nz*nz>1-1e-7) {
    closing=resolve(car,o,w,dt,true,heightMoment);
  }
  b.x=x;b.z=z;o.cx=cx;o.cz=cz;o.placed=false;
  if (!closing) return false;
  panelApproachStep(start,gap,lead,closing,dt,approachStep);
  const {share,correctionTime}=approachStep, dvx=(b.vx-vx)*share,dvz=(b.vz-vz)*share;
  b.vx=vx+dvx;b.vz=vz+dvz;
  b.wx=wx+(b.wx-wx)*share;b.wy=wy+(b.wy-wy)*share;b.wz=wz+(b.wz-wz)*share;
  car.tel.worldImpulseX=jx+(car.tel.worldImpulseX-jx)*share;
  car.tel.worldImpulseZ=jz+(car.tel.worldImpulseZ-jz)*share;
  heightMoment.x=mx+(heightMoment.x-mx)*share;
  heightMoment.z=mz+(heightMoment.z-mz)*share;
  const dx=dvx*correctionTime,dz=dvz*correctionTime;
  const out=Math.max(0,-gap-dx*nx-dz*nz-SLOP);
  const e = car.tel.contacts[car.tel.contacts.length-1];
  e.impulse *= share; e.shear *= share; e.delta *= share;
  e.energy *= share*(2-share); e.frictionWork *= share*(2-share);
  e.x += nx*lead; e.z += nz*lead;
  b.x+=dx+out*nx;b.z+=dz+out*nz;o.cx+=dx+out*nx;o.cz+=dz+out*nz;
  return true;
}

/**
 * A set of walls and posts. Pass it to createVehicle as options.obstacles and the
 * car is checked against it at the end of every step. maxBounce caps the normal
 * return in m/s. impactSpread (0..1) shares a hard hit across the panel.
 * scrapeSpeed is the closing speed for loaded contact; panelSpeed is the speed
 * for full scrape gain (both m/s, positive). scrapeMultiplier
 * scales friction on a fast sliding panel under load.
 * @param {{ friction?: number, restitution?: number, maxBounce?: number, impactSpread?: number,
 *   scrapeSpeed?: number, panelSpeed?: number, scrapeMultiplier?: number }} [defaults]
 */
export function createObstacles(defaults = {}) {
  const material = Object.assign({}, MATERIAL);
  for (const name of Object.keys(MATERIAL)) {
    if (defaults[name] !== undefined) material[name] = defaults[name];
  }
  const grid = new Map();
  const walls = [], posts = [], props = [];
  let stamp = 0;
  const faces = new Map();
  const heightMoment = { x: 0, z: 0 };

  // Only a shared endpoint with the same thickness, material and vertical extent
  // can disappear. The grid and renderer keep the original short segments.
  function adjoining(w, x, z, direction) {
    const cell = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!cell) return null;
    for (const item of cell) {
      const p = faces.get(item) || item;
      if (p.post || p.material !== w.material || p.radius !== w.radius || p.y0 !== w.y0 || p.y1 !== w.y1 ||
          p.friction !== w.friction || p.restitution !== w.restitution || p.maxBounce !== w.maxBounce ||
          p.capture !== w.capture || p.shearArm !== w.shearArm ||
          p.supportShare !== w.supportShare || p.edgeShearArm!==w.edgeShearArm || p.contactHeight !== w.contactHeight ||
          p.approachDuration !== w.approachDuration ||
          p.response?.seconds !== w.response?.seconds || p.response?.travel !== w.response?.travel) continue;
      const dot = direction * (w.dx * p.dx + w.dz * p.dz);
      if ((p.x0 === x && p.z0 === z && dot > 1 - 1e-12) ||
          (p.x1 === x && p.z1 === z && dot < -1 + 1e-12)) return p;
    }
    return null;
  }
  function joinFace(w) {
    const a = adjoining(w, w.x0, w.z0, -1), b = adjoining(w, w.x1, w.z1, 1);
    if (!a && !b) return;
    const fromStart = a && a.x0 === w.x0 && a.z0 === w.z0;
    const toStart = b && b.x0 === w.x1 && b.z0 === w.z1;
    const x0 = a ? (fromStart ? a.x1 : a.x0) : w.x0;
    const z0 = a ? (fromStart ? a.z1 : a.z0) : w.z0;
    const x1 = b ? (toStart ? b.x1 : b.x0) : w.x1;
    const z1 = b ? (toStart ? b.z1 : b.z0) : w.z1;
    // Extending either end of a long fence updates one face, regardless of its length.
    let face = a && a.parts ? a : null;
    if (b && b.parts && (!face || face.parts.length < b.parts.length)) face = b;
    if (!face) face = Object.assign({}, w, { parts: [] });
    for (const group of [a, w, b]) {
      if (!group || group === face) continue;
      for (const part of group.parts || [group]) {
        faces.set(part, face);
        face.parts.push(part);
      }
    }
    const length = Math.hypot(x1 - x0, z1 - z0);
    Object.assign(face, { x0, z0, x1, z1, length, dx: (x1 - x0) / length, dz: (z1 - z0) / length });
  }

  function file(item, xa, za, xb, zb) {
    for (let ix = Math.floor(xa / CELL); ix <= Math.floor(xb / CELL); ix++) {
      for (let iz = Math.floor(za / CELL); iz <= Math.floor(zb / CELL); iz++) {
        const k = key(ix, iz);
        const list = grid.get(k);
        if (list) list.push(item); else grid.set(k, [item]);
      }
    }
  }
  const common = (o, fallback = 'concrete') => {
    if (o.material !== undefined && !Object.prototype.hasOwnProperty.call(surfaces,o.material)) throw new RangeError('Unknown impact material');
    return {
      material: o.material ?? fallback,
      y0: o.y0 === undefined ? -Infinity : o.y0,
      y1: o.y1 === undefined ? Infinity : o.y1,
      friction: o.friction === undefined ? material.friction : o.friction,
      restitution: o.restitution === undefined ? material.restitution : o.restitution,
      maxBounce: material.maxBounce,
      impactSpread: material.impactSpread, scrapeSpeed: material.scrapeSpeed,
      panelSpeed: material.panelSpeed, scrapeMultiplier: material.scrapeMultiplier,
      stamp: 0,
    };
  };

  return {
    walls,
    posts,
    props,
    /** Stand one knocked-over prop back up at its spawn. */
    resetProp(p) {
      p.released = false; p.vx = p.vz = 0;
      if (p.yawInertia !== undefined) p.wy = 0;
    },
    resetProps() {
      for (const p of props) {
        p.released = false; p.vx = p.vz = 0;
        if (p.yawInertia !== undefined) p.wy = 0;
      }
    },
    /** Use this world's material for a pair that has finished stepping. */
    collideCars(carA, carB) { return pair(carA, carB, material); },
    /**
     * A wall from (x0, z0) to (x1, z1).
     * @param {{ material?: 'concrete' | 'rail' | 'tires', y0?: number, y1?: number, radius?: number, friction?: number, restitution?: number, maxBounce?: number,
     *   capture?: number, shearArm?: number, edgeShearArm?:number, supportShare?: number, contactHeight?: number, approachDuration?: number, response?: import('./panel-response.js').PanelResponse }} [o]
     *   y0, y1: bottom and top (endless when absent); radius: half its thickness
     *   contactHeight: additional signed vertical moment arm in metres (default 0)
     *   approachDuration: seconds for speed-dependent response before a broad wall face (default 0)
     */
    wall(x0, z0, x1, z1, o = {}) {
      if (o.maxBounce !== undefined && !(Number.isFinite(o.maxBounce) && o.maxBounce >= 0)) throw new RangeError('Wall rebound limit must be finite and nonnegative');
      const length = Math.hypot(x1 - x0, z1 - z0) || 1e-6;
      const capture = o.capture ?? 0, shearArm = o.shearArm ?? 0, supportShare=o.supportShare??0;
      const contactHeight = o.contactHeight ?? 0;
      if (!Number.isFinite(contactHeight)) throw new RangeError('Wall contact height must be finite');
      const approachDuration = o.approachDuration ?? 0;
      if (!Number.isFinite(approachDuration) || approachDuration<0) throw new RangeError('Wall approach duration must be finite and nonnegative');
      if (![capture,shearArm,o.edgeShearArm??shearArm,supportShare].every(v=>Number.isFinite(v) && v>=0 && v<=1)) throw new RangeError('Panel impulse shares must be in [0, 1]');
      const response = o.response;
      if (response && ![response.seconds,response.travel].every(v=>Number.isFinite(v) && v>0)) throw new RangeError('Panel response requires positive duration and travel');
      const w = Object.assign(common(o), { post: false, x0, z0, x1, z1, dx: (x1 - x0) / length, dz: (z1 - z0) / length, length, capture, shearArm, edgeShearArm:o.edgeShearArm,supportShare, contactHeight, approachDuration, response, radius: o.radius === undefined ? 0.1 : o.radius });
      if (o.maxBounce !== undefined) w.maxBounce = o.maxBounce;
      joinFace(w);
      walls.push(w);
      const margin=w.radius+MAX_PANEL_LEAD;
      file(w, Math.min(x0, x1) - margin, Math.min(z0, z1) - margin, Math.max(x0, x1) + margin, Math.max(z0, z1) + margin);
      return w;
    },
    /** Walls joining the points [[x, z], ...] in turn; closed joins the last to the first. */
    fence(points, o = {}, closed = false) {
      const n = points.length;
      for (let i = 0; i < (closed ? n : n - 1); i++) this.wall(points[i][0], points[i][1], points[(i + 1) % n][0], points[(i + 1) % n][1], o);
    },
    /** A post, tree or rock: a circle of the given radius. */
    post(x, z, radius, o = {}) {
      const p = Object.assign(common(o,'post'), { post: true, x, z, radius });
      posts.push(p);
      file(p, x - radius, z - radius, x + radius, z + radius);
      return p;
    },
    /** One-shot circular prop. Position stays at its spawn. vx/vz are its launch velocity in m/s. */
    breakaway(x, z, radius, mass, o = {}) {
      if (!(Number.isFinite(radius) && radius > 0 && Number.isFinite(mass) && mass > 0)) {
        throw new RangeError('Breakaway radius and mass must be finite and positive');
      }
      const p = Object.assign(common(o), { propMaterial:o.propMaterial ?? 'prop', post: true, x, z, radius, mass, released: false, vx: 0, vz: 0 });
      props.push(p);
      file(p, x - radius, z - radius, x + radius, z + radius);
      return p;
    },
    /** One-shot rectangular prop. Width/length are full local +x/+z dimensions in metres.
     * yaw rotates +z toward +x in radians. wy records launch yaw rate in rad/s.
     * @param {{yaw?:number, yawInertia?:number, propMaterial?:string, y0?:number, y1?:number}} [o]
     */
    breakawayBox(x, z, width, length, mass, o = {}) {
      const yaw = o.yaw ?? 0;
      const yawInertia = o.yawInertia ?? mass * (width * width + length * length) / 12;
      if (![x,z,yaw].every(Number.isFinite) ||
          ![width,length,mass,yawInertia].every(v => Number.isFinite(v) && v > 0)) {
        throw new RangeError('Breakaway box requires a finite pose and positive dimensions, mass and inertia');
      }
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const propOutline = polygon(4);
      placeFootprint(propOutline,{cx:x,cz:z,lx:fz,lz:-fx,fx,fz,hw:width/2,hl:length/2});
      const p = Object.assign(common(o), {propMaterial:o.propMaterial ?? 'prop', post:true, x, z, width, length, yaw, yawInertia, mass,
        propOutline, released:false, vx:0, vz:0, wy:0});
      props.push(p);
      file(p, Math.min(...propOutline.x), Math.min(...propOutline.z),
        Math.max(...propOutline.x), Math.max(...propOutline.z));
      return p;
    },
    collide(car, dt=1/60, previous) {
      const o = boxOf(car, A);
      heightMoment.x = heightMoment.z = 0;
      let touched = false;
      const callStamp = stamp + 1;
      // twice, so a car in a corner is clear of both walls
      for (let pass = 0; pass < 2; pass++) {
        stamp++;
        const reach = Math.abs(o.lx) * o.hw + Math.abs(o.fx) * o.hl, reachZ = Math.abs(o.lz) * o.hw + Math.abs(o.fz) * o.hl;
        let any = false;
        for (let ix = Math.floor((o.cx - reach) / CELL); ix <= Math.floor((o.cx + reach) / CELL); ix++) {
          for (let iz = Math.floor((o.cz - reachZ) / CELL); iz <= Math.floor((o.cz + reachZ) / CELL); iz++) {
            const list = grid.get(key(ix, iz));
            if (!list) continue;
            for (let i = 0; i < list.length; i++) {
              const it = faces.get(list[i]) || list[i];
              if (it.stamp === stamp || it.released) continue;
              it.stamp = stamp;
              if (o.y0 > it.y1 || o.y1 < it.y0) continue;
              if (it.approachDuration>0) {
                if (it.approachStamp===callStamp) {
                  if (fixedWallHit(o,it,grid)) resolve(car,o,it,dt,false,heightMoment);
                  continue;
                }
                if (approachWall(car,o,it,dt,previous,grid,heightMoment)) {
                  it.approachStamp=callStamp;
                  touched=any=true;
                  continue;
                }
              }
              const touches = it.propOutline ? footprintContact(outline(o),it.propOutline,hit) :
                o.local ? profileHit(o,it,grid) : it.post ? postHit(o,it) : wallHit(o,it,grid);
              if (touches) {
                if (it.mass !== undefined) {
                  if (releaseBreakaway(car, o, it, hit, push)) touched = true;
                  continue;
                }
                // The corner cleanup pass may visit the same face again. A compliant
                // face gets only one timed impulse per outer step.
                resolve(car, o, it, dt, it.responseStamp !== callStamp, heightMoment);
                it.responseStamp = callStamp;
                touched = any = true;
              }
            }
          }
        }
        if (!any) break;
      }
      // Finish both geometry passes before the height correction can affect another contact's shear.
      if (heightMoment.x || heightMoment.z) applyPanelMoment(car.body, car.geometry.inertia, heightMoment.x, heightMoment.z);
      if (touched) car.sync();
    },
  };
}

const inside = (o, x, z) => Math.abs((x - o.cx) * o.lx + (z - o.cz) * o.lz) <= o.hw + 0.01 && Math.abs((x - o.cx) * o.fx + (z - o.cz) * o.fz) <= o.hl + 0.01;

/**
 * Two cars against each other. Call once per pair after both have stepped.
 * @returns {boolean} whether they touched
 */
export function collideCars(carA, carB, friction = MATERIAL.friction, restitution = MATERIAL.restitution) {
  const mat = friction === MATERIAL.friction && restitution === MATERIAL.restitution
    ? MATERIAL : Object.assign({}, MATERIAL, { friction, restitution });
  return pair(carA, carB, mat);
}

function pair(carA, carB, mat) {
  const a = boxOf(carA, A), b = boxOf(carB, B);
  if (a.y0 > b.y1 || b.y0 > a.y1) return false;
  const far = a.hw + a.hl + b.hw + b.hl;
  if (Math.abs(a.cx - b.cx) > far || Math.abs(a.cz - b.cz) > far) return false;
  if (a.local || b.local) {
    if (!footprintContact(outline(a),outline(b),hit)) return false;
  } else if (!boxPair(a,b)) return false;
  const ba = carA.body, bb = carB.body, nx = hit.nx, nz = hit.nz;
  const stroke = impact(carA,a,mat,hit,carA.contactStep ?? 1/60,carB,b);
  const out = hit.depth - stroke;
  if (out > 0) {
    const sa = a.im / (a.im + b.im), sb = 1 - sa;
    ba.x += nx * out * sa; ba.z += nz * out * sa;
    bb.x -= nx * out * sb; bb.z -= nz * out * sb;
  }
  carA.sync(); carB.sync();
  return true;
}

function boxPair(a,b) {
  // The least push along one of the four box axes, as the push on A away from B.
  hit.depth = Infinity;
  for (let i = 0; i < 4; i++) {
    const ux = i === 0 ? a.lx : i === 1 ? a.fx : i === 2 ? b.lx : b.fx;
    const uz = i === 0 ? a.lz : i === 1 ? a.fz : i === 2 ? b.lz : b.fz;
    const c = b.cx * ux + b.cz * uz;
    const r = b.hw * Math.abs(b.lx * ux + b.lz * uz) + b.hl * Math.abs(b.fx * ux + b.fz * uz);
    if (!overlap(a, ux, uz, c - r, c + r)) return false;
  }
  // The contact: the middle of each box's corners that are inside the other.
  const nx = hit.nx, nz = hit.nz;
  let px = 0, pz = 0, n = 0, lo = Infinity, hi = -Infinity;
  for (let k = 0; k < 2; k++) {
    const p = k ? b : a, q = k ? a : b;
    for (let i = 0; i < 4; i++) {
      const x = p.cx + p.lx * p.hw * (i & 1 ? 1 : -1) + p.fx * p.hl * (i & 2 ? 1 : -1);
      const z = p.cz + p.lz * p.hw * (i & 1 ? 1 : -1) + p.fz * p.hl * (i & 2 ? 1 : -1);
      if (inside(q, x, z)) {
        px += x; pz += z; n++;
        const along = z * nx - x * nz;
        lo = Math.min(lo, along); hi = Math.max(hi, along);
      }
    }
  }
  if (n) { px /= n; pz /= n; } else { px = (a.cx + b.cx) / 2; pz = (a.cz + b.cz) / 2; }

  hit.px = px; hit.pz = pz;
  const mid = pz * nx - px * nz;
  hit.span = n ? Math.min(mid - lo, hi - mid) : 0;
  return true;
}
