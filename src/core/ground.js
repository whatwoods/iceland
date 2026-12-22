// What the car drives on. A game supplies one function:
//
//   sample(x, z, out)  ->  out.h (height), out.nx/ny/nz (unit normal), out.surface (index into the surface table)
//
// A ground with water also writes out.water (the water's surface; -Infinity where there is
// none) and out.flowX/flowZ (the current, m/s) on every call: see waterGround.
//
// Where two surfaces are mixed under a tyre (patchy snow on tarmac) it may write out.other, the
// second one's index, and out.mix, its share 0..0.5 of the contact, on every call: the grip is
// then the two in proportion; everything else (curve, sound, spray) stays out.surface's.
// Not read with spec.wheelContact 'arc'.
//
// The car calls it once per wheel per physics substep, plus a few times for the
// body when it is close to the ground.

/** @typedef {{ h: number, nx: number, ny: number, nz: number, surface: number, water: number, flowX: number, flowZ: number, mix: number, other: number }} GroundSample */
/** @typedef {{ sample: (x: number, z: number, out: GroundSample) => void }} Ground */

export const groundSample = () => ({ h: 0, nx: 0, ny: 1, nz: 0, surface: 0, water: -Infinity, flowX: 0, flowZ: 0, mix: 0, other: 0 });

/** @returns {Ground} */
export function flatGround(height = 0, surface = 0) {
  return {
    sample(x, z, out) {
      out.h = height;
      out.nx = 0;
      out.ny = 1;
      out.nz = 0;
      out.surface = surface;
    },
  };
}

/**
 * A tilted plane through (0, height, 0). gradeZ is the rise per metre along +z,
 * gradeX along +x.
 * @returns {Ground}
 */
export function planeGround(gradeX = 0, gradeZ = 0, height = 0, surface = 0) {
  const l = Math.hypot(gradeX, 1, gradeZ);
  const nx = -gradeX / l;
  const ny = 1 / l;
  const nz = -gradeZ / l;
  return {
    sample(x, z, out) {
      out.h = height + gradeX * x + gradeZ * z;
      out.nx = nx;
      out.ny = ny;
      out.nz = nz;
      out.surface = surface;
    },
  };
}

/**
 * Ground from a height function, for terrain made in code. The normal comes from
 * the heights a step either side.
 * @param {(x: number, z: number) => number} height
 * @param {(x: number, z: number) => number} [surface]
 * @param {number} [step] m
 * @returns {Ground}
 */
export function heightGround(height, surface, step = 0.3) {
  return {
    sample(x, z, out) {
      const gx = (height(x + step, z) - height(x - step, z)) / (2 * step);
      const gz = (height(x, z + step) - height(x, z - step)) / (2 * step);
      const l = Math.hypot(gx, 1, gz);
      out.h = height(x, z);
      out.nx = -gx / l;
      out.ny = 1 / l;
      out.nz = -gz / l;
      out.surface = surface ? surface(x, z) : 0;
    },
  };
}

/**
 * Ground from a grid of heights, for terrain baked ahead of time. data is row by
 * row along z: data[iz * cols + ix] is the height at (x0 + ix * cell, z0 + iz * cell).
 * Outside the grid the edge carries on. surfaces, when given, has one index per
 * grid point and the nearest one is used.
 * @param {{ data: ArrayLike<number>, cols: number, rows: number, cell: number, x0?: number, z0?: number, surfaces?: ArrayLike<number>, surface?: number }} grid
 * @returns {Ground}
 */
export function gridGround(grid) {
  const { data, cols, rows, cell, surfaces } = grid;
  const x0 = grid.x0 || 0, z0 = grid.z0 || 0, flat = grid.surface || 0;
  return {
    sample(x, z, out) {
      let u = (x - x0) / cell, v = (z - z0) / cell;
      u = u < 0 ? 0 : u > cols - 1 ? cols - 1 : u;
      v = v < 0 ? 0 : v > rows - 1 ? rows - 1 : v;
      const ix = Math.min(cols - 2, Math.floor(u)), iz = Math.min(rows - 2, Math.floor(v));
      const fu = u - ix, fv = v - iz;
      const i = iz * cols + ix;
      const h00 = data[i], h10 = data[i + 1], h01 = data[i + cols], h11 = data[i + cols + 1];
      const gx = ((h10 - h00) * (1 - fv) + (h11 - h01) * fv) / cell;
      const gz = ((h01 - h00) * (1 - fu) + (h11 - h10) * fu) / cell;
      const l = Math.hypot(gx, 1, gz);
      out.h = h00 + (h10 - h00) * fu + (h01 - h00) * fv + (h00 - h10 - h01 + h11) * fu * fv;
      out.nx = -gx / l;
      out.ny = 1 / l;
      out.nz = -gz / l;
      out.surface = surfaces ? surfaces[Math.round(v) * cols + Math.round(u)] : flat;
    },
  };
}

/**
 * Ground from a grid of heights drawn as triangles: the height is that of the triangle the
 * point is in, so wheels stand exactly on the faces a low-poly terrain shows. Same grid as
 * gridGround. Each cell is cut along one diagonal: split 'main' joins its corners
 * (ix, iz) and (ix + 1, iz + 1); 'anti' joins (ix + 1, iz) and (ix, iz + 1) (three.js's PlaneGeometry).
 * @param {{ data: ArrayLike<number>, cols: number, rows: number, cell: number, x0?: number, z0?: number, surfaces?: ArrayLike<number>, surface?: number, split?: 'main' | 'anti' }} grid
 * @returns {Ground}
 */
export function meshGround(grid) {
  const { data, cols, rows, cell, surfaces } = grid;
  const x0 = grid.x0 || 0, z0 = grid.z0 || 0, flat = grid.surface || 0, anti = grid.split === 'anti';
  return {
    sample(x, z, out) {
      let u = (x - x0) / cell, v = (z - z0) / cell;
      u = u < 0 ? 0 : u > cols - 1 ? cols - 1 : u;
      v = v < 0 ? 0 : v > rows - 1 ? rows - 1 : v;
      const ix = Math.min(cols - 2, Math.floor(u)), iz = Math.min(rows - 2, Math.floor(v));
      const fu = u - ix, fv = v - iz;
      const i = iz * cols + ix;
      const h00 = data[i], h10 = data[i + 1], h01 = data[i + cols], h11 = data[i + cols + 1];
      let gx, gz;
      if (!anti) {
        if (fu >= fv) { gx = h10 - h00; gz = h11 - h10; } else { gx = h11 - h01; gz = h01 - h00; }
        out.h = h00 + gx * fu + gz * fv;
      } else if (fu + fv <= 1) {
        gx = h10 - h00; gz = h01 - h00;
        out.h = h00 + gx * fu + gz * fv;
      } else {
        gx = h11 - h01; gz = h11 - h10;
        out.h = h11 - gx * (1 - fu) - gz * (1 - fv);
      }
      gx /= cell; gz /= cell;
      const l = Math.hypot(gx, 1, gz);
      out.nx = -gx / l;
      out.ny = 1 / l;
      out.nz = -gz / l;
      out.surface = surfaces ? surfaces[Math.round(v) * cols + Math.round(u)] : flat;
    },
  };
}

/**
 * A ground with water on it. level(x, z) is the water's surface there (-Infinity where there
 * is none); flow(x, z, out), when given, writes the current into out.flowX/flowZ (m/s).
 * @param {Ground} ground
 * @param {(x: number, z: number) => number} level
 * @param {(x: number, z: number, out: GroundSample) => void} [flow]
 * @returns {Ground}
 */
export function waterGround(ground, level, flow) {
  return {
    sample(x, z, out) {
      ground.sample(x, z, out);
      out.water = level(x, z);
      if (flow) flow(x, z, out);
      else out.flowX = out.flowZ = 0;
    },
  };
}

/**
 * A convex stone from its mesh: world-space vertices [x, y, z][] and triangles [i, j, k][]
 * (either winding). Gives what stonesGround needs: the face planes (n . p <= d inside) and a
 * circle round it on the ground plan.
 * @param {number[][]} vertices
 * @param {number[][]} faces
 * @param {number} [surface]
 */
export function stoneFromFaces(vertices, faces, surface = 0) {
  const planes = [];
  let mx = 0, my = 0, mz = 0;
  for (const p of vertices) { mx += p[0]; my += p[1]; mz += p[2]; }
  mx /= vertices.length; my /= vertices.length; mz /= vertices.length;
  for (const [i, j, k] of faces) {
    const [ax, ay, az] = vertices[i], [bx, by, bz] = vertices[j], [cx, cy, cz] = vertices[k];
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) continue;
    nx /= l; ny /= l; nz /= l;
    if (nx * (mx - ax) + ny * (my - ay) + nz * (mz - az) > 0) { nx = -nx; ny = -ny; nz = -nz; } // facing out
    planes.push([nx, ny, nz, nx * ax + ny * ay + nz * az]);
  }
  let x = 0, z = 0;
  for (const p of vertices) { x += p[0]; z += p[2]; }
  x /= vertices.length; z /= vertices.length;
  let r = 0;
  for (const p of vertices) r = Math.max(r, Math.hypot(p[0] - x, p[2] - z));
  return { x, z, r, planes, surface };
}

/**
 * A ground with convex stones on it: where a stone is, its top face is the ground.
 * @param {Ground} ground
 * @param {{ x: number, z: number, r: number, planes: number[][], surface: number }[]} stones  (stoneFromFaces)
 * @param {number} [cell] m, the size of the lookup grid
 * @returns {Ground}
 */
export function stonesGround(ground, stones, cell = 4) {
  const buckets = new Map();
  const key = (i, j) => i * 65536 + j;
  for (const s of stones) {
    for (let i = Math.floor((s.x - s.r) / cell); i <= Math.floor((s.x + s.r) / cell); i++) {
      for (let j = Math.floor((s.z - s.r) / cell); j <= Math.floor((s.z + s.r) / cell); j++) {
        const k = key(i, j);
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(s);
      }
    }
  }
  return {
    sample(x, z, out) {
      ground.sample(x, z, out);
      const list = buckets.get(key(Math.floor(x / cell), Math.floor(z / cell)));
      if (!list) return;
      for (let n = 0; n < list.length; n++) {
        const s = list[n];
        const dx = x - s.x, dz = z - s.z;
        if (dx * dx + dz * dz > s.r * s.r) continue;
        // The upright line through (x, z) cuts the stone between lo and hi.
        let lo = -Infinity, hi = Infinity, top = null;
        for (const p of s.planes) {
          const [nx, ny, nz, d] = p;
          const rest = d - nx * x - nz * z;
          if (ny > 1e-6) { const y = rest / ny; if (y < hi) { hi = y; top = p; } }
          else if (ny < -1e-6) { const y = rest / ny; if (y > lo) lo = y; }
          else if (rest < 0) { hi = -Infinity; break; }
        }
        if (top && hi >= lo && hi > out.h) {
          out.h = hi;
          out.nx = top[0]; out.ny = top[1]; out.nz = top[2];
          out.surface = s.surface;
        }
      }
    },
  };
}
