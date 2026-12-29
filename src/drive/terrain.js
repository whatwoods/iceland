// 冰岛的 ground.contact → 内核的 ground.sample。x 东 = kx + OX，y 北 = OY − kz。
import { laneCount } from '../world/road-markings.js';
import { wheelGap } from '../world/road-state.js';

export const OX = 500000, OY = 492000;
const lim = (g) => (g > 1.6 ? 1.6 : g < -1.6 ? -1.6 : g);
const minmod = (a, b) => (a * b <= 0 ? 0 : Math.abs(a) < Math.abs(b) ? a : b);
export function createTerrain(ground, landSurface, climate, roadAt) {
  const state = {};
  const b = { nearest: {} }, planes = [], last = [], shift = [0, 0, 0, 0];
  let used = 0, top = Infinity, dt = 1 / 60, had = 0, fx = 0, fz = 1;
  // 离开有上下层关系的车道后，仍需检查悬在地表上方的桥缘。
  function height(x, y, out) {
    const c = ground.contact(x, y, top, out); 
    c.deck = null;
    if (c.hit?.s.edge.attr[5] && c.h < top - 1) {
      // 车在隧道顶上：最近的路是脚下的隧道，换成上面那条路，没有路就用地形
      let best = null;
      for (const s of t.over) {
        const u = ((x - s.x) * s.dx + (y - s.y) * s.dy) / (s.len * s.len);
        if (u > -.02 && u < 1.02 && Math.abs((x - s.x) * s.dy - (y - s.y) * s.dx) / s.len < s.half + .85) { best = [s, u]; break; }
      }
      const h = best ? ground.roadHeight(best[0], Math.max(0, Math.min(1, best[1]))) : ground.height(x, y);
      if (h > c.h && h < top + 1.4) { c.h = h; c.hit = null; c.deck = best?.[0] ?? null; }
    }
    // 跨线桥及引道已按车高选层，相邻的另一幅桥不能再把车轮托起。
    if (c.hit?.s.edge.lift) return c;
    for (const s of t.decks) {
      const u = ((x - s.x) * s.dx + (y - s.y) * s.dy) / (s.len * s.len);
      if (u < -.02 || u > 1.02 || Math.abs((x - s.x) * s.dy - (y - s.y) * s.dx) / s.len > s.half + .85) continue;
      const h = ground.roadHeight(s, Math.max(0, Math.min(1, u)));
      if (h > c.h + .3 && h < top + 1.4) { c.h = h; c.deck = s; break; }
    }
    return c;
  }
  const at = (x, y) => height(x, y, b).h;
  const t = {
    decks: [], over: [], water: 0,
    // heading：车头方向（罗盘角），取坡的十字跟着车身转，路缘只影响横坡
    begin(bodyHeight, step = 1 / 60, heading = 0) {
      top = bodyHeight; dt = step; had = Math.min(4, used); fx = Math.sin(heading); fz = -Math.cos(heading);
      for (let i = 0; i < had; i++) { const p = planes[i], q = (last[i] ||= {}); q.x = p.x; q.z = p.z; q.raw = p.raw; q.gx = p.gx; q.gz = p.gz; }
      used = 0;
    },
    frozen: (x, y) => climate?.winter() && ground.geo.type(x, y) === 1,
    /** 四个轮子里压在路上的那一个，没有就是在野外。 */
    hit() { for (let i = 0; i < Math.min(4, used); i++) if (planes[i].contact.hit) return planes[i].contact.hit; return null; },
    // 前四个接触平面与内核的轮序一致，车身碰撞采样排在后面。
    wheelContact(i) { return i < used ? planes[i].contact : null; },
    floor() { const n = Math.min(4, used); let h = 0; for (let i = 0; i < n; i++) h += planes[i].h; return n ? h / n : -Infinity; },
    forget() { used = had = 0; shift.fill(0); },
    sample(kx, kz, out) {
      for (let i = 0; i < used; i++) {
        const p = planes[i], dx = kx - p.x, dz = kz - p.z;
        if (dx * dx + dz * dz < 1) return put(out, p, p.h + p.gx * dx + p.gz * dz);
      }
      const slot = used, p = (planes[slot] ||= {}), x = kx + OX, y = OY - kz, e = .35;
      if (used < 11) used++;
      p.contact ||= { nearest: {} };
      const c = height(x, y, p.contact), h = c.h;
      p.x = kx; p.z = kz; p.raw = h;
      cover(p, c, x, y);
      const ex = fx * e, ey = -fz * e; // 前；左 = (fz, −fx)（内核坐标）
      const f = minmod(at(x + ex, y + ey) - h, h - at(x - ex, y - ey)) / e, l = minmod(at(x - ey, y + ex) - h, h - at(x + ey, y - ex)) / e;
      p.gx = lim(f * fx + l * fz); p.gz = lim(f * fz - l * fx);
      if (slot < 4) {
        // 断阶滤波：前后两步接不上的高差先记账再慢慢还，不让弹簧一步里吃 20 cm
        let s = shift[slot];
        if (slot < had) {
          const q = last[slot], dx = kx - q.x, dz = kz - q.z, d = Math.hypot(dx, dz), jump = h - (q.raw + (q.gx + p.gx) * .5 * dx + (q.gz + p.gz) * .5 * dz);
          if (d > 4) s = 0; else if (Math.abs(jump) > .04 + .05 * d && jump > -.6) s -= jump;
        }
        const pay = Math.max(.5, 5 * Math.abs(s)) * dt;
        shift[slot] = s > pay ? s - pay : s < -pay ? s + pay : 0;
      }
      p.h = h + (slot < 4 ? shift[slot] : (shift[0] + shift[1] + shift[2] + shift[3]) / 4);
      put(out, p, p.h);
    },
  };
  // 路面按冰雪占的份额掺第二种表面，内核只收 0..0.5，占一半以上时两种对调。
  function cover(p, c, x, y) {
    const road = c.deck || c.hit?.s;
    p.mix = p.other = 0;
    if (!road) {
      const type = ground.geo.type(x, y), cold = climate?.winter();
      p.surface = cold ? (type === 1 ? 6 : type === 0 ? 2 : 5) : landSurface[type] ?? 3;
      return;
    }
    p.surface = (c.deck ? road.edge.attr[2] : c.gravelFraction > .5) ? 1 : 0;
    if (!roadAt || !climate.cold()) return;
    const { edge, half } = road;
    const lat = c.deck
      ? Math.abs((x - road.x) * road.dy - (y - road.y) * road.dx) / (road.len * half)
      : c.hit.d / half;
    roadAt(state, x, y, c.h, lat, edge.attr[2] ? .45 : 1, edge.attr[4] ? 1 : 0,
      edge.attr[5] ? 1 : 0, wheelGap(lat, half, laneCount(edge)));
    const share = Math.min(1, state.snow + state.ice);
    if (share < .02) return;
    p.other = state.snow >= state.ice ? 5 : 6;
    p.mix = share;
    if (share > .5) { p.mix = 1 - share; [p.surface, p.other] = [p.other, p.surface]; }
  }
  function put(out, p, h) {
    const n = 1 / Math.sqrt(1 + p.gx * p.gx + p.gz * p.gz);
    out.h = h; out.nx = -p.gx * n; out.ny = n; out.nz = -p.gz * n; out.surface = p.surface; out.mix = p.mix; out.other = p.other;
    out.water = t.water > 0 ? h + t.water : -Infinity;
  }
  return t;
}
