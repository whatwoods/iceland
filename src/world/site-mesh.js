import * as T from 'three';

// 同一景物的岩壁、金属、水面共用顶点流，材质编号在片元里解释。
export const finish = {
  solid: 0,
  rock: 1,
  fall: 2,
  metal: 3,
  rust: 4,
  pool: 5,
  ice: 6,
  foam: 7,
  glass: 8,
  roof: 9,
  grass: 10,
  jet: 11,
  lime: 12,
};
export class SiteMesh {
  constructor() {
    this.positions = [];
    this.colors = [];
    this.surfaces = [];
    this.indices = [];
  }
  grid(cols, rows, point, tint, surface = 0) {
    for (const _ of this.gridRows(cols, rows, point, tint, surface)) {}
  }
  *gridRows(cols, rows, point, tint, surface = 0, vertex = this.positions.length / 3, index = this.indices.length) {
    const paint = typeof tint === 'function' && tint;
    let red = (tint >> 16) / 255, green = ((tint >> 8) & 255) / 255, blue = (tint & 255) / 255;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++, vertex++) {
        const u = i / cols, v = j / rows, k = vertex * 3;
        const [x, y, z] = point(u, v);
        if (paint) [red, green, blue] = paint(u, v);
        this.positions[k] = x; this.positions[k + 1] = y; this.positions[k + 2] = z;
        this.colors[k] = red; this.colors[k + 1] = green; this.colors[k + 2] = blue;
        this.surfaces[k] = u; this.surfaces[k + 1] = v; this.surfaces[k + 2] = surface;
        if (i && j) {
          this.indices[index++] = vertex - cols - 2;
          this.indices[index++] = vertex - 1;
          this.indices[index++] = vertex;
          this.indices[index++] = vertex - cols - 2;
          this.indices[index++] = vertex;
          this.indices[index++] = vertex - cols - 1;
        }
        if ((vertex & 127) === 127) yield;
      }
    }
  }
  box(x, y, z, w, h, d, color, surface = 0) {
    const X = (u) => x + (u - 0.5) * w,
      Y = (v) => y + v * h,
      Z = (u) => z + (u - 0.5) * d;
    this.grid(1, 1, (u, v) => [X(u), Y(v), Z(1)], color, surface);
    this.grid(1, 1, (u, v) => [X(1 - u), Y(v), Z(0)], color, surface);
    this.grid(1, 1, (u, v) => [X(0), Y(v), Z(u)], color, surface);
    this.grid(1, 1, (u, v) => [X(1), Y(v), Z(1 - u)], color, surface);
    this.grid(1, 1, (u, v) => [X(u), Y(1), Z(1 - v)], color, surface);
  }
  rings(x, y, z, levels, n, color, surface = 0, seed = 0) {
    this.grid(
      n,
      levels.length - 1,
      (u, v) => {
        const [height, rx, rz, dx = 0, dz = 0] = levels[Math.round(v * (levels.length - 1))];
        const a = u * Math.PI * 2;
        const k = 1 + seed * (0.085 * Math.sin(3 * a + v) + 0.055 * Math.cos(5 * a + 2 * v));
        return [x + dx + rx * k * Math.cos(a), y + height, z + dz + rz * k * Math.sin(a)];
      },
      color,
      surface,
    );
  }
  ellipsoid(x, y, z, rx, ry, rz, color, surface = 0, n = 10) {
    this.grid(
      n,
      6,
      (u, v) => {
        const a = u * 2 * Math.PI,
          b = (v - 0.5) * Math.PI;
        return [x + rx * Math.cos(b) * Math.cos(a), y + ry * Math.sin(b), z + rz * Math.cos(b) * Math.sin(a)];
      },
      color,
      surface,
    );
  }
  gable(x, y, z, w, h, d, color) {
    for (const side of [-1, 1]) {
      this.grid(
        1,
        1,
        (u, v) => [x + (side * u * w) / 2, y + h * (1 - u), z + (v - 0.5) * d],
        color,
        finish.roof,
      );
      this.grid(1, 1, (u, v) => [x + (u - 0.5) * w * v, y + h * (1 - v), z + (side * d) / 2], color);
    }
  }
  geometry() {
    const g = new T.BufferGeometry();
    for (const [name, data] of [
      ['position', this.positions],
      ['color', this.colors],
      ['surface', this.surfaces],
    ])
      g.setAttribute(name, new T.Float32BufferAttribute(data, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}
// 地标可包含整片海岸或瀑布，先登记曲面，生成器再逐行展开。
export class LandmarkMesh extends SiteMesh {
  constructor() {
    super();
    this.grids = [];
    this.barriers = [];
  }
  barrier(a, b, bottom, top, material = 'rail', radius = .06) {
    this.barriers.push({ a, b, bottom, top, material, radius });
  }
  pillar(x, y, z, radius, height, material = 'post') {
    const p = [x, y, z];
    this.barrier(p, p, 0, height, material, radius);
  }
  siteFixtures(s, base) {
    const out = [];
    for (const { a, b, bottom, top, material, radius } of this.barriers) {
      // 内核每段只有一个高度范围，斜坡扶手的高度分段跟随踏面。
      const n = Math.max(1, Math.ceil(Math.abs(b[1] - a[1]) / .48));
      let ax = s.x + s.cs * a[0] + s.sn * a[2], ay = s.y + s.sn * a[0] - s.cs * a[2], h = base + a[1];
      for (let i = 1; i <= n; i++) {
        const x = a[0] + (b[0] - a[0]) * i / n, z = a[2] + (b[2] - a[2]) * i / n;
        const bx = s.x + s.cs * x + s.sn * z, by = s.y + s.sn * x - s.cs * z;
        const next = base + a[1] + (b[1] - a[1]) * i / n;
        const part = { x: ax, y: ay, bottom: Math.min(h, next) + bottom, top: Math.max(h, next) + top, material, r: radius };
        if (a !== b) { part.bx = bx; part.by = by; }
        out.push(part);
        ax = bx; ay = by; h = next;
      }
    }
    return out;
  }
  grid(...args) {
    this.grids.push(args);
  }
  *build() {
    let vertex = this.positions.length / 3, index = this.indices.length;
    let vertices = vertex, indicesCount = index;
    for (const [cols, rows] of this.grids) {
      vertices += (cols + 1) * (rows + 1);
      indicesCount += cols * rows * 6;
    }
    for (const key of ['positions', 'colors', 'surfaces']) {
      const data = new Float32Array(vertices * 3);
      data.set(this[key]);
      this[key] = data;
      yield;
    }
    const Index = vertices >= 65536 ? Uint32Array : Uint16Array;
    const indices = new Index(indicesCount);
    indices.set(this.indices);
    this.indices = indices;
    for (const [cols, rows, point, tint, surface] of this.grids) {
      yield* this.gridRows(cols, rows, point, tint, surface, vertex, index);
      vertex += (cols + 1) * (rows + 1);
      index += cols * rows * 6;
    }
    const g = new T.BufferGeometry();
    const pos = new T.BufferAttribute(this.positions, 3);
    g.setAttribute('position', pos);
    g.setAttribute('surface', new T.BufferAttribute(this.surfaces, 3));
    g.setAttribute('color', new T.BufferAttribute(this.colors, 3));
    g.setIndex(new T.BufferAttribute(indices, 1));
    const normals = new T.BufferAttribute(new Float32Array(pos.count * 3), 3);
    const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
    for (let i = 0; i < indices.length; i += 3) {
      a.fromBufferAttribute(pos, indices[i]);
      b.fromBufferAttribute(pos, indices[i + 1]).sub(a);
      c.fromBufferAttribute(pos, indices[i + 2]).sub(a);
      b.cross(c);
      for (let j = i; j < i + 3; j++) {
        const k = indices[j];
        normals.setXYZ(k, normals.getX(k) + b.x, normals.getY(k) + b.y, normals.getZ(k) + b.z);
      }
      if (i % 768 === 0) yield;
    }
    for (let i = 0; i < pos.count; i++) {
      a.fromBufferAttribute(normals, i).normalize();
      normals.setXYZ(i, a.x, a.y, a.z);
      if (i % 512 === 0) yield;
    }
    g.setAttribute('normal', normals);
    return g;
  }
}
export function noise(i, seed = 0) {
  const n = Math.sin(i * 74.731 + seed * 329.431) * 43578.134;
  return n - Math.floor(n);
}
