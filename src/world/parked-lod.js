// 路边停车分两级：眼前用整车，远处用按网格聚点减出来的简模（外形和颜色沿用原车）。
import * as T from 'three';

const NEAR = 50, STEP = 12;

export function decimate(source, cell = .3) {
  const at = source.getAttribute('position'), paint = source.getAttribute('bodyPaint'), color = source.getAttribute('color');
  const seen = new Map(), keep = [], map = new Uint32Array(at.count);
  for (let i = 0; i < at.count; i++) {
    const key = [at.getX(i), at.getY(i), at.getZ(i)].map((v) => Math.round(v / cell)).join() +
      ',' + (paint ? paint.getX(i) : 0) + ',' + (color ? Math.round(color.getX(i) * 4) + Math.round(color.getY(i) * 4) * 8 : 0);
    let j = seen.get(key);
    if (j === undefined) seen.set(key, j = keep.push(i) - 1);
    map[i] = j;
  }
  const index = [], src = source.index.array;
  for (let i = 0; i < src.length; i += 3) {
    const a = map[src[i]], b = map[src[i + 1]], c = map[src[i + 2]];
    if (a !== b && b !== c && c !== a) index.push(a, b, c);
  }
  const g = new T.BufferGeometry();
  for (const [name, attr] of Object.entries(source.attributes)) {
    const size = attr.itemSize, data = new attr.array.constructor(keep.length * size);
    keep.forEach((v, j) => { for (let k = 0; k < size; k++) data[j * size + k] = attr.array[v * size + k]; });
    g.setAttribute(name, new T.BufferAttribute(data, size, attr.normalized));
  }
  g.setIndex(index);
  return g;
}

/** 和树的远近切换同一套接口：put 收原始变换，按车的位置分到 near / lo 两个批次。 */
export function parkedPlacements(batches, ids) {
  const groups = Object.create(null);
  for (const id of ids) {
    const near = batches['parked-' + id], max = near.instanceMatrix.count;
    const buffer = () => ({ count: 0, matrix: new Float32Array(max * 16), color: new Float32Array(max * 3) });
    groups['parked-' + id] = { near, far: batches['parkedlo-' + id], active: buffer(), stage: buffer() };
  }
  let ox = 0, oy = 0, cellX, cellY;
  function refresh(x, y, force) {
    const cx = Math.round(x / STEP) * STEP, cy = Math.round(y / STEP) * STEP;
    if (!force && cx === cellX && cy === cellY) return false;
    cellX = cx;
    cellY = cy;
    for (const { near, far, active } of Object.values(groups)) {
      near.count = far.count = 0;
      for (let i = 0; i < active.count; i++) {
        const k = i * 16 + 12;
        const close = Math.hypot(active.matrix[k] - (cx - ox), active.matrix[k + 2] + (cy - oy)) < NEAR;
        const mesh = close ? near : far, slot = mesh.count++;
        mesh.instanceMatrix.array.set(active.matrix.subarray(i * 16, i * 16 + 16), slot * 16);
        mesh.instanceColor.array.set(active.color.subarray(i * 3, i * 3 + 3), slot * 3);
      }
      for (const mesh of [near, far]) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    }
    return true;
  }
  let eyeX = 0, eyeY = 0;
  return {
    groups,
    begin() { for (const g of Object.values(groups)) g.stage.count = 0; },
    put(group, matrix, color) {
      const slot = group.stage.count;
      if (slot >= group.near.instanceMatrix.count) return;
      matrix.toArray(group.stage.matrix, slot * 16);
      color.toArray(group.stage.color, slot * 3);
      group.stage.count++;
    },
    commit(x, y) {
      ox = x;
      oy = y;
      for (const g of Object.values(groups)) [g.active, g.stage] = [g.stage, g.active];
      refresh(eyeX, eyeY, true);
    },
    update(x, y) {
      eyeX = x;
      eyeY = y;
      return refresh(x, y, false);
    },
  };
}
