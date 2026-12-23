import { theme } from './theme.js';
// 小地图：北朝上的底图离屏分帧画好，每帧只转一次贴上去，跟得上车头。
const SIDE = 1500, BASE = 112;
export function createMinimap({ canvas, geo, roads, jobs, car, route, journey, selected, settings }) {
  const dpr = Math.min(2, devicePixelRatio || 1), ctx = canvas.getContext('2d');
  let base = null, spare = null, pending = false, scale = 0.15, CSS = 0, size = 0, seenAt = 0;
  // 手机小、电脑大，跟着样式走。
  function measure(now) {
    if (now < seenAt) return;
    seenAt = now + 1000;
    const w = canvas.clientWidth || BASE;
    if (Math.abs(w - CSS) < 1) return;
    CSS = w;
    size = canvas.width = canvas.height = Math.round(CSS * dpr);
  }
  const level = (v) => (scale = v > 26 ? 0.1 : v > 13 && scale !== 0.1 || v > 22 ? 0.125 : v < 11 ? 0.16 : scale);
  function contour(g, field, n, step, h) {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = field[i + j * (n + 1)], b = field[i + 1 + j * (n + 1)], c = field[i + 1 + (j + 1) * (n + 1)], d = field[i + (j + 1) * (n + 1)], pts = [];
      const cut = (p, q, x0, y0, x1, y1) => {
        if (p < h === q < h) return;
        const t = (h - p) / (q - p);
        pts.push((x0 + (x1 - x0) * t) * step, (y0 + (y1 - y0) * t) * step);
      };
      cut(a, b, i, j, i + 1, j); cut(b, c, i + 1, j, i + 1, j + 1); cut(c, d, i + 1, j + 1, i, j + 1); cut(d, a, i, j + 1, i, j);
      for (let k = 0; k + 3 < pts.length; k += 4) { g.moveTo(pts[k], pts[k + 1]); g.lineTo(pts[k + 2], pts[k + 3]); }
    }
  }
  function* paint(x, y, k) {
    const px = Math.ceil(SIDE * k * dpr), el = spare || document.createElement('canvas'), g = el.getContext('2d'), m = k * dpr;
    spare = null;
    el.width = el.height = px;
    g.fillStyle = '#1b1a16';
    g.fillRect(0, 0, px, px);
    const n = 48, cell = SIDE / n, height = new Float32Array((n + 1) ** 2), sea = new Float32Array((n + 1) ** 2);
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const wx = x - SIDE / 2 + i * cell, wy = y + SIDE / 2 - j * cell, o = i + j * (n + 1);
        height[o] = geo.base(wx, wy);
        sea[o] = geo.type(wx, wy);
        lo = Math.min(lo, height[o]); hi = Math.max(hi, height[o]);
      }
      if (j % 6 === 5) yield;
    }
    // 水面：0 海、1 河湖
    g.fillStyle = '#27343a';
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (sea[i + j * (n + 1)] < 2) g.fillRect(i * cell * m - .5, j * cell * m - .5, cell * m + 1, cell * m + 1);
    yield;
    const step = hi - lo > 420 ? 100 : hi - lo > 120 ? 40 : 20;
    for (let h = Math.ceil(lo / step) * step; h < hi; h += step) {
      g.beginPath();
      contour(g, height, n, cell * m, h + .01);
      g.strokeStyle = h % (step * 5) === 0 ? 'rgba(238,243,245,.3)' : 'rgba(238,243,245,.14)';
      g.lineWidth = dpr * .8;
      g.stroke();
      yield;
    }
    const at = (wx, wy) => [(wx - x + SIDE / 2) * m, (y + SIDE / 2 - wy) * m], segs = roads.nearby(x, y, SIDE * .72), seen = journey()?.surveyed;
    for (const bright of [false, true]) {
      g.beginPath();
      for (const s of segs) if ((selected(s.edge) && !!seen?.({ s, t: .5 })) === bright) {
        g.moveTo(...at(s.x, s.y));
        g.lineTo(...at(s.x + s.dx, s.y + s.dy));
      }
      g.strokeStyle = bright ? '#eef3f5' : '#8d897d';
      g.lineWidth = (bright ? 2.8 : 2) * dpr;
      g.lineCap = 'round';
      g.stroke();
      yield;
    }
    spare = base?.el || null;
    base = { el, x, y, k, n: geo.version, at: performance.now() };
    pending = false;
  }
  return function draw(others) {
    const c = car(), now = performance.now();
    measure(now);
    const k = (level(Math.abs(c.speed)) * CSS) / BASE;
    if (!pending && (!base || base.k !== k || Math.hypot(c.x - base.x, c.y - base.y) > 170 || geo.version !== base.n && now - base.at > 4000 || now - base.at > 9000)) {
      pending = true;
      jobs.add(paint(c.x, c.y, k), 0, 'minimap');
    }
    const mid = size / 2, m = k * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#1b1a16';
    ctx.fillRect(0, 0, size, size);
    ctx.translate(mid, mid);
    const north = settings().mapTurn === 'north';
    if (!north) ctx.rotate(-c.heading);
    if (base) {
      const w = SIDE * m;
      ctx.drawImage(base.el, (base.x - c.x) * m - w / 2, (c.y - base.y) * m - w / 2, w, w);
    }
    ctx.scale(m, m);
    ctx.translate(-c.x, c.y);
    const nav = route(), r = CSS / k;
    if (nav) {
      ctx.beginPath();
      for (let i = Math.max(0, (nav.index || 0) - 40); i < nav.parts.length; i++) {
        const p = nav.parts[i];
        if (p.start > (nav.progress || 0) + 2 * r) break;
        ctx.moveTo(p.s.x + p.s.dx * p.a, -p.s.y - p.s.dy * p.a);
        ctx.lineTo(p.s.x + p.s.dx * p.b, -p.s.y - p.s.dy * p.b);
      }
      ctx.strokeStyle = theme.y;
      ctx.lineWidth = 5 / k;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.fillStyle = '#eef3f5';
    for (const o of others) {
      if (Math.abs(o.x - c.x) > r || Math.abs(o.y - c.y) > r) continue;
      ctx.beginPath();
      ctx.arc(o.x, -o.y, 2.6 / k, 0, 7);
      ctx.fill();
    }
    journey()?.markers(ctx, k, c.x, c.y, r);
    ctx.setTransform(dpr, 0, 0, dpr, mid, mid);
    if (north) ctx.rotate(c.heading);
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(6, 7); ctx.lineTo(0, 4); ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.k;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fill();
  };
}
