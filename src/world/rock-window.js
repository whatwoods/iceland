// 固定世界格，任务始终先补离车最近的缺口。行驶时只换待办清单，
// 已经交给绘制的块留到整个块走出渐隐带后才回收。传送也复用同一条队列。
const span = 128 * 30;
// 地表瓦片的装卸都会改变 geo.version。山另一侧的瓦片到达不应让近景重建。
// 余量覆盖岩性查询、坡面和双线性地形采样；一块至多交叠四张瓦片。
export function surface(geo, x, y, size) {
  if (!geo.loaded || !geo.fine?.slots) return geo.version;
  const patch = geo.relief.active;
  let key = patch && x + size >= patch.x && y + size >= patch.y
    && Math.max(x-patch.x,y-patch.y) < patch.size * (patch.step ?? 10) ? patch.name : '';
  for (let i = Math.floor((x - 80) / span); i <= (x + size + 80) / span; ++i)
    for (let j = Math.floor((y - 80) / span); j <= (y + size + 80) / span; ++j) {
      const id = i + j * 1024;
      key += Number(geo.loaded.has(id)) + 2 * Number(geo.fine.slots[geo.fine.slot(id)] === id);
    }
  return geo.localPlace?.runways ? 'runway'+key : key;
}

export function rockWindow(spacing, block, label, priority, place, finish) {
  const size = spacing * block, half = size * .5;
  const tiles = new Map(), visible = [], pending = [];
  let cx, cy, reach, version, building, busy = false;
  // 急弯和倒车都按实际位移估算即将驶入的格，不依赖车头角度。
  let lastX, lastY, time = 0, first = true, secondsOff = true, walked = 0, aheadX = 0, aheadY = 0;
  function trace(x,y,now) {
    const dx = x-lastX, dy = y-lastY, d = Math.hypot(dx,dy);
    if (lastX === undefined || d > Math.max(32,reach)) {
      first = true;
      aheadX = aheadY = 0;
    } else if (d > 0) {
      first = false;
      walked += d;
      const m = Math.min(1,d/7);
      aheadX += (dx/d - aheadX)*m;
      aheadY += (dy/d - aheadY)*m;
    }
    secondsOff = now === undefined;
    time = now ?? 0;
    lastX = x;
    lastY = y;
  }
  // 只在生成跟不上时启用。落后到可见带里的新块从零开始，随距离和时间逐渐到齐。
  // 用生成中心的双精度世界坐标计距，切浮动原点和转动相机不重新计时。
  function opening(tile) {
    if (first || tile.entered < 0 || secondsOff) { tile.entered = -1; return Infinity; }
    if (tile.entered === undefined) { tile.entered = time; tile.at = walked; }
    const amount = Math.max(0, time - tile.entered)*34 + (walked - tile.at)*.92;
    if (amount >= reach) tile.entered = -1;
    return amount;
  }
  function* fill() {
    let slice = performance.now();
    nextTile: while (pending.length) {
      const tile = building = pending.pop(), items = [];
      if (tile.ready) { building = null; continue; }
      const revision = tile.want;
      let n = 0;
      for (let j = tile.j; j < tile.j + block; ++j) {
        for (let i = tile.i; i < tile.i + block; ++i) {
          const s = place(i, j, tile, items);
          if (s) items.push(s);
          if (++n % 16 === 0 && performance.now() - slice > .38) {
            yield;
            slice = performance.now();
            // 切片之间可能换了贴片又切回。恢复时就丢弃旧采样，避免两种高度混入同一块。
            const current = !tile.ready && tiles.get(tile.key) === tile;
            if (!current || revision !== tile.want) {
              if (current) pending.push(tile);
              building = null;
              continue nextTile;
            }
          }
        }
      }
      if (!tile.items.length && items.length) {
        const edge = Math.hypot(tile.x-lastX,tile.y-lastY) - tile.halfDiagonal;
        tile.entered = first || edge >= reach || secondsOff ? -1 : undefined;
      }
      tile.items = finish && items.length ? finish(tile,items,size) : items;
      tile.ready = true;
      building = null;
    }
    // 空块留在地图缓存里，换地形时仍要复查。只从每帧的显示列表中移除。
    let n = 0;
    for (const tile of visible) if (!tile.ready || tile.items.length) visible[n++] = tile;
    visible.length = n;
    busy = false;
  }
  function update(x, y, outer, geo, jobs, seconds) {
    trace(x,y,seconds);
    const a = Math.floor(x / size), b = Math.floor(y / size);
    if (cx === a && cy === b && outer === reach && version === geo.version) return;
    cx = a; cy = b;
    reach = outer;
    const check = version !== geo.version;
    version = geo.version;
    const pad = Math.max(30, size);
    const radius = outer + pad + Math.SQRT2 * half;
    const limit = radius * radius;
    const keep = (radius + 2 * size) ** 2;
    const n = Math.ceil(radius / size);
    visible.length = pending.length = 0;
    for (const tile of tiles.values()) {
      const dx = Math.max(0, Math.abs((a - tile.a) * size) - half);
      const dy = Math.max(0, Math.abs((b - tile.b) * size) - half);
      if (dx*dx + dy*dy > keep) tiles.delete(tile.key);
      else if (check) {
        const want = surface(geo, tile.a * size, tile.b * size, size);
        if (tile.want !== want) { tile.want = want; tile.reduced = tile.ready = false; }
      }
    }
    for (let u = a - n; u <= a + n; u++)
      for (let v = b - n; v <= b + n; v++) {
        const dx = Math.max(0, Math.abs(u - a) * size - half);
        const dy = Math.max(0, Math.abs(v - b) * size - half);
        const d = dx*dx + dy*dy;
        if (d > limit) continue;
        const key = u * 131072 + v;
        let t = tiles.get(key);
        if (!t) {
          t = { a: u, b: v, x: (u+.5)*size, y: (v+.5)*size, half, halfDiagonal: size*Math.SQRT1_2, i: u*block, j: v*block, key, items: [], want: surface(geo, u*size, v*size, size) };
          tiles.set(key, t);
        }
        const look = Math.min(outer*.38,48);
        const tx = t.x-x, ty = t.y-y;
        // 最近的一圈始终优先，再按预计行进方向，最后才是车后方的远块。
        t.d = d < 32*32 ? d : 32*32 + (tx-look*aheadX)**2 + (ty-look*aheadY)**2;
        if (d <= (outer + Math.SQRT2 * half) ** 2) {
          if (!t.ready || t.items.length) visible.push(t);
        } else if (t.reduced) {
          t.reduced = t.ready = false;
          t.items = [];
        }
        if (!t.ready && t !== building) pending.push(t);
      }
    if (!pending.length) return;
    pending.sort((l,r) => r.d - l.d);
    if (!busy) { busy = true; jobs.add(fill(), priority, label, pending); }
  }
  return { update, visible, opening, get moving() { return !first; } };
}

// 路床可比地块晚一两帧平移。三角采样覆盖的四个网点都进入精细路床才固定落脚点。
export function overRoadbed(ground, x, y) {
  const bed = ground.beds?.[0];
  if (!bed) return true;
  const dx = x - bed.x, dy = y - bed.y;
  return Math.min(dx,dy) >= 2 && Math.max(dx,dy) < (bed.size - 1)*bed.step - 2;
}
