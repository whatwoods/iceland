// 路边停车分两级：眼前用整车，远处用按网格聚点减出来的简模（外形和颜色沿用原车）。
import * as T from 'three';

// 2 米路床半径 192 m，随车每 64 m 平移。细路床外收起车身，避免轮胎悬浮。
const NEAR = 33, FAR = 48, RANGE = 150;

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

/** 和树的远近切换同一套接口。完成一整批、或车模就绪时，才把同一批车发布给场景和碰撞。 */
export function parkedPlacements(batches, ids, ground, clock) {
  const groups = Object.create(null);
  for (const id of ids) {
    const near = batches['parked-' + id], max = near.instanceMatrix.count;
    near.visible = batches['parkedlo-' + id].visible = false;
    const buffer = () => ({ cars: [], matrix: new Float32Array(max * 16), color: new Float32Array(max * 3) });
    groups['parked-' + id] = { near, far: batches['parkedlo-' + id], active: buffer(), stage: buffer() };
  }
  const all = Object.values(groups);
  let eyeX = 0, eyeY = 0, lastX = 0, lastY = 0, now = 0, dt = 0, easing = false;
  let live = new Map();
  // 共用车流的覆盖率。相同位置的远近车各画一部分像素，合起来仍恰好是一台车。
  function draw(mesh, active, i, cover) {
    const slot = mesh.count++;
    mesh.instanceMatrix.array.set(active.matrix.subarray(i * 16, i * 16 + 16), slot * 16);
    mesh.instanceColor.array.set(active.color.subarray(i * 3, i * 3 + 3), slot * 3);
    mesh.geometry.attributes.roadSignal.setY(slot, cover);
  }
  function refresh(force) {
    if (!force && !easing && (eyeX - lastX) ** 2 + (eyeY - lastY) ** 2 < .8 ** 2) return;
    lastX = eyeX;
    lastY = eyeY;
    easing = false;
    let changed = force;
    for (const { near, far, active } of all) {
      let dirty = force;
      for (const v of active.cars) {
        if (!v.admitted) continue;
        const d = Math.hypot(v.x - eyeX, v.y - eyeY), end = Math.min(RANGE, v.reach ?? RANGE);
        const fade = Math.max(0, Math.min(1, (end - d) / Math.min(34, Math.max(12, end - FAR))));
        const alpha = v.since == null || now < v.since ? fade : Math.min(fade, .04 + (now - v.since) * 3.6);
        if (alpha < fade) easing = true;
        else v.since = null;
        // 同时只有两档覆盖。大延迟可能在入场期间跨过换档带，先画完远车再补轮廓。
        const target = alpha < 1 ? 0 : Math.max(0, Math.min(1, (FAR - d) / (FAR - NEAR)));
        const detail = Math.min(target, (v.detail ?? target) + (dt ? Math.min(.2, dt * 5) : 1));
        if (detail < target) easing = true;
        if (v.cover !== alpha || v.detail !== detail) {
          if (!!v.cover !== !!alpha) changed = true;
          v.cover = alpha;
          v.detail = detail;
          dirty = true;
        }
      }
      if (!dirty) continue;
      near.count = far.count = 0;
      for (let i = 0; i < active.cars.length; i++) {
        const v = active.cars[i];
        if (!v.cover) continue;
        if (v.detail === 0 || v.detail === 1) draw(v.detail ? near : far, active, i, v.cover);
        else {
          draw(far, active, i, 1 - v.detail);
          draw(near, active, i, v.detail - 1);
        }
      }
      for (const mesh of [near, far]) {
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        mesh.computeBoundingSphere();
        for (const attr of [mesh.instanceMatrix, mesh.instanceColor, mesh.geometry.attributes.roadSignal]) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(0, attr.itemSize * mesh.count);
          attr.needsUpdate = true;
        }
      }
    }
    if (changed) {
      // 只在车位增减时发布碰撞，换模和渐隐期间不重复构建。
      // 距离裁剪只发生在 50 米外，车辆每走 32 米就会重建近处障碍。复用名单避免为远车重建。
      const visible = (!force && ground.parked) || [];
      visible.length = 0;
      for (const v of live.values()) if (v.cover) visible.push(v);
      ground.parked = visible.length ? visible : null;
    }
  }
  function publish(jump = false) {
    const next = new Map();
    for (const group of all) for (const v of group.active.cars) {
      // 新生成、迟到的模型和落点附近的停车位留空，已经停好的车允许靠近。
      const key = v.x + ',' + v.y, previous = !jump && live.get(key);
      const free = (v.x - eyeX) ** 2 + (v.y - eyeY) ** 2 > (dt > 0 ? 38 : 14) ** 2;
      v.admitted = !!group.height && (free || !!previous);
      if (!v.admitted) { v.cover = 0; continue; }
      v.height = group.height;
      v.since = previous ? previous.since : dt > 0 ? now : null;
      v.detail = previous ? previous.detail : undefined;
      next.set(key, v);
    }
    live = next;
    refresh(true);
  }
  return {
    groups,
    begin() { for (const g of all) g.stage.cars.length = 0; },
    put(group, matrix, color, car) {
      const slot = group.stage.cars.length;
      if (slot >= group.near.instanceMatrix.count) return;
      matrix.toArray(group.stage.matrix, slot * 16);
      color.toArray(group.stage.color, slot * 3);
      group.stage.cars.push(car);
    },
    ready(id) {
      const g = groups['parked-' + id], geo = g.near.geometry;
      if (!geo.getAttribute('position')?.count) return;
      geo.computeBoundingBox();
      g.height = geo.boundingBox.max.y;
      for (const mesh of [g.near, g.far]) {
        mesh.layers.enable(6);
        mesh.frustumCulled = true;
        const data = new Float32Array(mesh.instanceMatrix.count * 4);
        mesh.geometry.setAttribute('roadSignal', new T.InstancedBufferAttribute(data, 4));
      }
      if (g.active.cars.length) publish();
    },
    commit() {
      for (const g of all) [g.active, g.stage] = [g.stage, g.active];
      publish();
    },
    update(x, y) {
      const jump = (x - eyeX) ** 2 + (y - eyeY) ** 2 > 32 ** 2;
      eyeX = x;
      eyeY = y;
      const time = clock?.value ?? 0;
      dt = jump || time < now ? 0 : time - now;
      now = time;
      if (jump && live.size) publish(true);
      else if (live.size) refresh(false);
    },
  };
}
