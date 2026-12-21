import { project } from '../world/projection.js';
const centers = [
  [64.115, -21.8],
  [63.938, -21.004],
  [63.419, -19.005],
  [63.79, -18.037],
  [64.045, -16.18],
  [64.277, -15.21],
  [64.655, -14.29],
  [65.26, -14.4],
  [65.64, -16.91],
  [65.68, -18.09],
  [65.52, -19.37],
  [65.66, -20.28],
  [64.54, -21.91],
];
export const points = centers.map((v) => project(...v));
export function ringStep(p, car, km, dt, now) {
  if (p.certificate || !car.hit || car.hit.s.edge.attr[0] !== '1' || km <= 0) return;
  if (!p.ring)
    p.ring = { x: car.x, y: car.y, started: now, km: 0, seconds: 0, mask: 0, last: null, dir: 0 };
  const r = p.ring;
  r.seconds += dt;
  r.km += km;
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i];
    if (Math.abs(car.x - x) > 10500 || Math.hypot(car.x - x, car.y - y) > 10500 || r.last === i) continue;
    if (r.last !== null) {
      const delta = (i - r.last + points.length) % points.length;
      if (!r.dir) r.dir = delta === 1 ? 1 : delta === points.length - 1 ? -1 : 0;
      if ((delta + points.length) % points.length !== (r.dir + points.length) % points.length) {
        r.mask = 0;
        r.dir = 0;
      }
    }
    r.mask |= 1 << i;
    r.last = i;
  }
  if (r.mask === (1 << points.length) - 1 && r.km > 1150 && Math.hypot(car.x - r.x, car.y - r.y) < 120) {
    p.certificate = {
      km: r.km,
      seconds: Math.round(r.seconds),
      days: 1 + Math.floor((now - r.started) / 86400000),
      date: new Date(now).toLocaleDateString(),
    };
    p.ring = null;
  }
}
