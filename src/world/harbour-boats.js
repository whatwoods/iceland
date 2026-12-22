// 港里的小渔船：几种船形各做细模和远模，按实例摆在浮码头两侧。
import * as T from 'three';
import { SiteMesh, finish as f } from './site-mesh.js';
import { harbours } from './harbours.js';

// 顶点色写成品红的面吃实例色（腰线或整个彩色船身），见 landmarks.js 的顶点着色器。
const paint = 0xff00ff;
const hullWhite = 0xe8e7df, deck = 0x9a9c94, glass = 0x26333a, steel = 0xb9bebd, rubber = 0x1e2021, orange = 0xd9601f;
const stripes = [0xb3362b, 0x24507e, 0x2c6a4c, 0xd59a22, 0x26292c, 0x2f86a8, 0x8a2a3a];

// 船长 9 米、船首朝 +x，水线在 y=0。
const styles = [
  { hull: hullWhite, band: paint, house: [1.0, 2.6, 1.9, 1.35], mast: 3.6 },
  { hull: paint, band: hullWhite, house: [-1.9, 2.2, 1.8, 1.45], mast: 3.0 },
  { hull: hullWhite, band: paint, house: [-1.0, 3.0, 2.1, 1.15], mast: 2.6 },
  { hull: hullWhite, band: paint, house: [-.4, 1.0, 1.0, .7], mast: 0 },
];

function boatGeometry(style, fine) {
  const m = new SiteMesh(), { hull, band, house: [hx, long, wide, tall], mast } = style;
  const L = 9, B = 3;
  const beam = (t) => (B / 2) * (t > .5 ? Math.max(.02, 1 - ((t - .5) / .5) ** 2) : 1 - .12 * ((.5 - t) / .5) ** 2);
  const sheer = (t) => .5 * t * t * t;
  const n = fine ? 12 : 5;
  const strake = (y0, y1, in0, in1, color) => {
    for (const side of [-1, 1])
      m.grid(n, 1, (t, v) => [(t - .5) * L, y0 + v * (y1 - y0) + sheer(t) * (v ? 1 : .6), side * beam(t) * (in0 + v * (in1 - in0))], color);
    m.grid(1, 1, (u, v) => [-L / 2, y0 + v * (y1 - y0), (u * 2 - 1) * beam(0) * (in0 + v * (in1 - in0))], color);
  };
  strake(-.25, .34, .7, .94, hull);
  strake(.34, .56, .94, .98, band);
  strake(.56, .96, .98, 1.03, hull);
  m.grid(n, 1, (t, v) => [(t - .5) * L, .8 + sheer(t), (v * 2 - 1) * beam(t) * .98], deck);
  // 驾驶舱：白墙、一圈窗、出檐顶。
  const top = .8 + sheer(.5 + hx / L);
  m.box(hx, top, 0, long, tall * .45, wide, hullWhite);
  m.box(hx, top + tall * .45, 0, long * .97, tall * .4, wide * .97, glass, f.glass);
  m.box(hx, top + tall * .85, 0, long, tall * .15, wide, hullWhite);
  m.box(hx + .12, top + tall, 0, long + .45, .09, wide + .2, band === paint ? paint : hull);
  if (fine) {
    for (const dx of [-.48, 0, .48]) for (const side of [-1, 1])
      m.box(hx + dx * long, top + tall * .45, side * wide * .49, .09, tall * .4, .06, hullWhite);
    for (const side of [-1, 1]) m.box(hx + long * .49, top + tall * .45, side * wide * .17, .06, tall * .4, .09, hullWhite);
    // 护舷。
    for (const t of [.2, .42, .64])
      for (const side of [-1, 1])
        m.rings((t - .5) * L, .12, side * (beam(t) + .1), [[0, .04, .04], [.1, .17, .17], [.55, .17, .17], [.66, .04, .04]], 6,
          t > .5 ? orange : rubber);
    // 船首栏杆。
    for (const side of [-1, 1]) {
      for (const t of [.68, .8, .91]) m.box((t - .5) * L, .8 + sheer(t), side * beam(t) * .92, .04, .55, .04, steel, f.metal);
      m.grid(3, 1, (u, v) => {
        const t = .68 + u * .3;
        return [(t - .5) * L, 1.33 + sheer(t) + v * .05, side * beam(t) * .92];
      }, steel, f.metal);
    }
    // 鱼箱、绞缆桩、救生圈。
    m.box(-3.6, .8, .7, .7, .34, .55, 0x2f66a8);
    m.box(-3.5, .8, -.65, .7, .34, .55, orange);
    m.box(3.3, .8 + sheer(.87), 0, .14, .24, .14, rubber);
    m.box(hx - long * .52, top + tall * .3, wide * .28, .09, .42, .42, orange);
  }
  if (mast) {
    const foot = top + tall;
    m.box(hx - .2, foot, 0, .09, mast, .09, steel, f.metal);
    m.box(hx - .2, foot + mast * .62, 0, .06, .06, 1.3, steel, f.metal);
    if (fine) {
      m.box(hx + .2, foot + .09, 0, .5, .16, .5, hullWhite);
      for (const side of [-1, 1]) m.box(hx - long * .3, foot, side * wide * .36, .025, 1.7 + side * .35, .025, 0xd9dcda);
      m.box(hx - .2, foot + mast, 0, .14, .12, .14, orange);
      // 尾部的吊杆和缆绳。
      m.box(-3.9, .8, 0, .08, 1.9, .08, steel, f.metal);
      m.grid(1, 1, (u, v) => [-3.9 + u * (hx - .2 + 3.9), 2.7 + u * (foot + mast * .9 - 2.7) + v * .025, 0], rubber);
    }
  }
  return m.geometry();
}

// 船头朝码头，一条挨一条。返回相对港中心的 [东, 北]、朝向、船形、长度比例、颜色。
function berthed(h) {
  const out = [];
  let k = 0;
  const line = ([a, b], inner, gap) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ue = (b[0] - a[0]) / len, un = (b[1] - a[1]) / len;
    for (let d = 2.5; d < len - 1.5; d += gap)
      for (const side of [-1, 1]) {
        k++;
        const r = Math.abs(Math.sin(k * 127.1) * 43758.5) % 1, r2 = Math.abs(Math.sin(k * 311.7) * 15731.3) % 1;
        if (r2 < .12) continue;
        const scale = .72 + .42 * r, reach = inner + 4.5 * scale + r2 * .5;
        const e = a[0] + ue * d - un * side * reach, n = a[1] + un * d + ue * side * reach;
        if (h.schooner && n > h.schooner[0][1] - 11 && n < h.schooner[0][1] + 6 &&
          e > h.schooner[1][0] - 9 && e < h.schooner[0][0] + 9) continue;
        // 船首指回码头。
        out.push({ e, n, yaw: Math.atan2(-ue * side, un * side) + (r - .5) * .09, scale,
          style: [0, 1, 2, 0, 3, 1, 2, 3][k % 8], color: stripes[(k * 3 + (k >> 2)) % stripes.length] });
      }
  };
  for (const pier of h.piers) line(pier, 1.7, 3.7);
  for (const berth of h.berths) line(berth, 5.5, 4.1);
  return out;
}

let shapes = null;
/** 一个港的船队；材质用地标的材质。update(x, y) 按车的位置分细模和远模。 */
export function fleetAt(id, material) {
  const h = harbours[id];
  shapes ||= styles.map((style) => [boatGeometry(style, true), boatGeometry(style, false)]);
  const boats = berthed(h), group = new T.Group(), dummy = new T.Object3D(), color = new T.Color();
  const meshes = styles.map((_, s) => [0, 1].map((level) => {
    const count = boats.filter((b) => b.style === s).length;
    const mesh = new T.InstancedMesh(shapes[s][level], material, Math.max(1, count));
    mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 3), 3);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.layers.enable(1);
    mesh.layers.enable(3);
    group.add(mesh);
    return mesh;
  }));
  return {
    group,
    update(x, y) {
      for (const pair of meshes) for (const mesh of pair) mesh.count = 0;
      for (const b of boats) {
        const px = h.x + b.e, py = h.y + b.n;
        const mesh = meshes[b.style][Math.hypot(px - x, py - y) < 150 ? 0 : 1];
        dummy.position.set(px, .3, -py);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.setScalar(b.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(mesh.count, dummy.matrix);
        mesh.setColorAt(mesh.count, color.setHex(b.color));
        mesh.count++;
      }
      for (const pair of meshes)
        for (const mesh of pair) {
          mesh.visible = mesh.count > 0;
          mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
        }
    },
    dispose() {
      for (const pair of meshes) for (const mesh of pair) mesh.dispose();
    },
  };
}
