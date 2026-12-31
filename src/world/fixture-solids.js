import * as T from 'three';
import { OX, OY } from '../drive/terrain.js';

// 生成器可能被取消。实例编号只在本批有效，已折断的实物按位置跨批保存。
export function fixtureSolids(batches, clock, fallen, bx, by) {
  const walls = [], posts = [], props = [], moving = [];
  function prop(kind, index, x, y, z, shape) {
    const key = kind + (Math.round(x*16)*2**24 + Math.round(y*16));
    props.push({ key, kind, index, x, y, z, ...shape });
  }
  function topple(f, hit) {
    const parts = [];
    function part(mesh, index, wire = 0) {
      const matrix = new T.Matrix4();
      mesh.getMatrixAt(index, matrix);
      parts.push({ mesh, index, matrix, wire });
    }
    part(batches[f.kind], f.index);
    if (f.pole !== undefined) part(batches.box, f.pole);
    if (f.wire) for (const [i, h] of [.42, .72, 1].entries()) part(batches.fence, f.index+1+i, h);
    const origin = new T.Vector3(f.x-bx, f.z, by-f.y);
    moving.push({ origin, parts, hit });
  }
  const transform = new T.Matrix4(), result = new T.Matrix4(), offset = new T.Vector3();
  function update() {
    const changed = moving.length > 0;
    for (let i=moving.length-1; i>=0; i--) {
      const { origin, parts, hit } = moving[i];
      const t = clock ? T.MathUtils.clamp((clock.value-hit.start)/hit.duration, 0, 1) : 1;
      const angle = Math.PI/2 * t * (2-t);
      transform.makeRotationAxis(hit.axis, angle);
      offset.copy(origin).applyMatrix4(transform).negate().add(origin);
      offset.y += .06 * t;
      transform.setPosition(offset);
      for (const { mesh, index, matrix, wire } of parts) {
        if (wire) {
          // 两端随木桩倒下，仍贴合围栏两端不同的地势。
          const d = wire * Math.sin(angle);
          result.makeTranslation(-hit.axis.z*d, wire*(Math.cos(angle)-1)+.06*t, hit.axis.x*d);
          result.multiply(matrix);
        } else result.multiplyMatrices(transform, matrix);
        mesh.setMatrixAt(index, result);
        const attr = mesh.instanceMatrix;
        if (attr.updateRanges[0]?.count !== mesh.count*16) attr.addUpdateRange(index*16, 16);
        attr.needsUpdate = true;
      }
      if (t === 1) moving.splice(i, 1);
    }
    return changed;
  }
  function release(items) {
    for (const p of items) {
      const f = p.fixture;
      if (!p.released || !f || fallen.has(f.key) || !(p.vx || p.vz)) continue;
      const axis = new T.Vector3(p.vz, 0, -p.vx).normalize();
      // 牌面绕横边倒，铁丝绕围栏方向倒，避免侧撞时一头翘到空中。
      if (f.yaw !== undefined) {
        const a = f.yaw + (f.wire ? Math.PI/2 : 0);
        const side = Math.sign(axis.x*Math.cos(a)-axis.z*Math.sin(a)) || 1;
        axis.set(side*Math.cos(a), 0, -side*Math.sin(a));
      }
      const duration = T.MathUtils.clamp(2 / Math.hypot(p.vx,p.vz), .12, .44);
      const hit = { x:f.x, y:f.y, axis, start:clock?.value, duration };
      fallen.set(f.key, hit);
      topple(f, hit);
    }
  }
  function wires(x, y, r, visit) {
    for (const f of props) {
      if (f.wire && Math.abs(f.x-x) < r && Math.abs(f.y-y) < r)
        visit(f.x, f.y, f.wire[0], f.wire[1], () => fallen.has(f.key));
    }
  }
  function add(o, x, y, r) {
    for (const { ax, ay, bx, by, bottom, top, radius, material } of walls) {
      if (Math.min(ax,bx) > x+r || Math.max(ax,bx) < x-r || Math.min(ay,by) > y+r || Math.max(ay,by) < y-r) continue;
      o.wall(ax-OX, OY-ay, bx-OX, OY-by, { y0:bottom, y1:top, material, radius });
    }
    for (const f of posts) {
      if (Math.abs(f.x-x)>r || Math.abs(f.y-y)>r) continue;
      o.post(f.x-OX, OY-f.y, f.radius, { y0:f.z, y1:f.top, material:'rail' });
    }
    for (const f of props) {
      if (Math.abs(f.x-x)>r+4 || Math.abs(f.y-y)>r+4 || fallen.has(f.key)) continue;
      const px = f.x-OX, pz = OY-f.y;
      const opts = { propMaterial:f.material, y0:f.z, y1:f.top, yaw:f.yaw };
      if (f.wire) {
        const [qx,qy,qz] = f.wire;
        opts.y0 = Math.min(qz,f.z)-.06;
        opts.y1 = Math.max(qz,f.z)+1.06;
        o.breakawayBox((f.x+qx)*.5-OX, OY-(f.y+qy)*.5, .1, 4.1, f.mass, opts).fixture = f;
      } else {
        const pole = o.breakaway(px, pz, f.radius, f.mass, opts);
        pole.fixture = f;
        if (f.pole !== undefined) {
          opts.y0 = f.plateBottom;
          opts.y1 = f.plateTop;
          const panel = o.breakawayBox(f.cx-OX, OY-f.cy, f.width, .04, f.mass, opts);
          panel.fixture = f;
          // 两处接触同属一块牌，同一步撞到牌面和杆也只施加一次冲量。
          Object.defineProperty(panel, 'released', {
            get() { return pole.released; }, set(value) { pole.released = value; },
          });
        }
      }
    }
  }
  return {
    walls, posts, prop,
    onRail(x, y, z) {
      for (const w of walls) {
        if (w.material !== 'rail' || z > w.top || z+1.24 < w.bottom) continue;
        if (x < Math.min(w.ax,w.bx)-.22 || x > Math.max(w.ax,w.bx)+.22 ||
            y < Math.min(w.ay,w.by)-.22 || y > Math.max(w.ay,w.by)+.22) continue;
        const dx = w.bx-w.ax, dy = w.by-w.ay;
        const t = T.MathUtils.clamp(((x-w.ax)*dx + (y-w.ay)*dy)/(dx*dx + dy*dy), 0, 1);
        if (Math.hypot(x-w.ax-t*dx, y-w.ay-t*dy) < .22) return true;
      }
      return false;
    },
    commit() {
      for (const [key, hit] of fallen)
        if (Math.abs(hit.x-bx)>1600 || Math.abs(hit.y-by)>1600) fallen.delete(key);
      if (fallen.size) {
        for (const f of props) if (fallen.has(f.key)) topple(f, fallen.get(f.key));
        update();
      }
      return { add, release, update, wires, markers: () => props.filter(f => f.kind === 'marker'), standing: f => !fallen.has(f.key) };
    },
  };
}
