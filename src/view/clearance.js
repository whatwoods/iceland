/** 从车到机位的线段先碰到哪里：0..1，1 表示没挡住。房屋是转过的盒子，地标是圆柱。 */
export function boom(ax, ay, bx, by, solids, marks, pad = 0.35) {
  const dx = bx - ax, dy = by - ay;
  let t = 1;
  for (const [cx, cy, w, h, angle] of solids) {
    if (Math.abs(ax - cx) > w + h + 12 || Math.abs(ay - cy) > w + h + 12) continue;
    const c = Math.cos(angle), s = Math.sin(angle);
    let lo = 0, hi = 1;
    for (const [p, d, e] of [
      [(ax - cx) * c + (ay - cy) * s, dx * c + dy * s, w * 0.46 + pad],
      [-(ax - cx) * s + (ay - cy) * c, -dx * s + dy * c, h * 0.46 + pad],
    ]) {
      if (Math.abs(d) < 1e-6) {
        if (Math.abs(p) > e) hi = -1;
        continue;
      }
      const a = (-e - p) / d, b = (e - p) / d;
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
    }
    if (lo < hi && lo < t) t = lo;
  }
  const q = dx * dx + dy * dy || 1;
  for (const [mx, my, r] of marks) {
    const px = ax - mx, py = ay - my, b = (px * dx + py * dy) / q;
    const d = b * b - (px * px + py * py - (r + pad) ** 2) / q;
    const h = -b - Math.sqrt(Math.max(0, d));
    if (d > 0 && h > 0 && h < t) t = h;
  }
  return t;
}

// 拱顶与 pavement.js 的内衬共用断面。u 是从中线到侧墙的比例，纵向留给近裁面一段余量。
const arch = [[0, 4.92], [.45, 4.72], [.75, 4.15], [.93, 3.35], [1, 2.3]];
function roof(u) {
  for (let i = 1; i < arch.length; i++) {
    const [a, h] = arch[i - 1], [b, k] = arch[i];
    if (u <= b) return h + (k - h) * ((u - a) / (b - a));
  }
  return 2.3;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const refreshDistance = 48;
const widths = (s) => s.half + (s.edge.street || s.edge.access ? 0 : .85);
const across = (s, x, y) => ((x - s.x) * s.dy - (y - s.y) * s.dx) / s.len;
const along = (s, x, y) => clamp(((x - s.x) * s.dx + (y - s.y) * s.dy) / (s.len * s.len), 0, 1);
const samples = [.35, .65, 1];

/**
 * 演出、追车都从车向外试探。机位落在墙外就立刻收到墙前，离开遮挡时才慢慢拉开。
 * eye 用平面坐标 x、y 和离海高度 z。隧道只认路面和拱顶，不能把山顶当下限。
 */
export function clearance(ground, near) {
  let keep = 1, lift = 0, qx = Infinity, qy = 0, houses = [], marks = [];
  const nearest = {};
  return (c, eye, dt, snap = false, halfView = .2) => {
    if (near && Math.hypot(c.x - qx, c.y - qy) > refreshDistance) {
      qx = c.x;
      qy = c.y;
      [houses, marks] = near(qx, qy);
      // 下一次取候选前，车最多再走 refreshDistance。保留 boom 的 12 米机位余量。
      houses = houses.filter(([x,y,w,h]) =>
        Math.abs(x - qx) <= w + h + 12 + refreshDistance && Math.abs(y - qy) <= w + h + 12 + refreshDistance);
    }
    const dx = eye.x - c.x, dy = eye.y - c.y, length = Math.hypot(dx, dy);
    if (length < .01) return;
    const hit = boom(c.x, c.y, eye.x, eye.y, houses, marks);
    let free = hit < 1 ? Math.max(0, hit - .12 / length) : 1;
    const own = c.hit?.s, bore = own?.edge.attr[5], height = ground.height(eye.x, eye.y);
    // 出洞时车已在阳光下，机位还在洞内。反之，山顶上方的路不能受洞内道路影响。
    let tube = null;
    if (bore || height > eye.z - .6) {
      const s = ground.roadHit?.(eye.x, eye.y, 15, nearest)?.s;
      if (s?.edge.attr[5] && (bore || Math.abs(ground.roadHeight(s, along(s, eye.x, eye.y)) - c.h) < 5)) tube = s;
      else if (bore) tube = own;
    }
    // 镜头中心在拱顶下仍可能有一角越过内衬。宽屏和大视野给近裁面多留出半宽。
    const margin = Math.max(.4, halfView + .18);
    if (tube) {
      const side = across(tube, eye.x, eye.y), start = across(tube, c.x, c.y), bound = widths(tube) - margin;
      if (Math.abs(side) > bound && Math.abs(side - start) > .01)
        free = Math.min(free, clamp((Math.sign(side) * bound - start) / (side - start), 0, 1));
    }
    keep = snap || free < keep ? free : keep + (free - keep) * (1 - Math.exp(-dt * 3.7));
    eye.x = c.x + dx * keep;
    eye.y = c.y + dy * keep;
    eye.z += Math.max(0, Math.min(length, 3) - length * keep) * .84;
    if (tube) {
      // 收镜后可能已跨过弯道分段，再用实际机位下的隧道断面限高。
      if (keep < .999) {
        const actual = ground.roadHit?.(eye.x, eye.y, 15, nearest)?.s;
        if (actual?.edge.attr[5]) tube = actual;
      }
      const side = across(tube, eye.x, eye.y), width = widths(tube);
      const shift = clamp(side, margin - width, width - margin) - side;
      eye.x += shift * tube.dy / tube.len;
      eye.y -= shift * tube.dx / tube.len;
      const floor = ground.roadHeight(tube, along(tube, eye.x, eye.y));
      eye.z = clamp(eye.z, floor + .6, floor + roof((Math.abs(side + shift) + halfView) / width) - .38);
      lift = 0;
    } else {
      // 过坡顶后慢慢落下，避免取样点移过陡坎时在两帧间猛栽头。
      let rise = 0;
      for (const s of samples) {
        const h = keep === 1 && s === 1 ? height : ground.height(c.x + dx * keep * s, c.y + dy * keep * s);
        rise = Math.max(rise, (h + .55 - (c.h + 1.1 + (eye.z - c.h - 1.1) * s)) / s);
      }
      lift = Math.max(Math.min(6, rise), snap ? 0 : lift * Math.exp(-dt * 6));
      eye.z += lift;
    }
  };
}
