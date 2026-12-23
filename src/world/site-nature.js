import { fbm, trail } from './falls.js';
import { finish as f, noise } from './site-mesh.js';

export function pools(m, s, fine) {
  const large = s.id === 'svartsengi-geothermal-lagoon',
    jet = s.id === 'strokkur';
  const r = large ? 82 : Math.max(1.7, Math.min(19, s.size.width_m * 0.46));
  m.rings(
    0,
    -0.5,
    0,
    [
      [0, r * 1.36, r * 0.99],
      [0.72, r * 1.15, r * 0.85],
      [0.6, r, r * 0.72],
    ],
    fine ? 40 : 14,
    large ? 0x4f5049 : 0xb4a182,
    large ? f.rock : 0,
    1,
  );
  m.ellipsoid(0, 0.07, 0, r * 1.04, 0.37, r * 0.76, large ? 0x9dc5c5 : 0x5e9e9d, f.pool);
  if (jet)
    m.rings(
      0,
      0.1,
      0,
      [
        [0, 1.7, 1.6],
        [8, 1.2, 1.4],
        [17, 1.4, 1.3],
        [24, 0.92, 1.1],
        [26, 0, 0.1],
      ],
      18,
      0xe3eeea,
      f.jet,
      1,
    );
  for (let i = 0; i < (fine ? 24 : 8); i++) {
    const a = i * 2.4,
      r0 = (0.04 + 0.12 * noise(i)) * r;
    m.ellipsoid(
      Math.cos(a) * r * 1.19,
      0.22,
      Math.sin(a) * r * 0.87,
      r0,
      r0 * 0.57,
      r0 * 0.84,
      0x777262,
      f.rock,
      6,
    );
  }
}
export function gorge(m, s, groundAt, fine) {
  const rift = s.type === 'rift',
    n = fine ? 80 : 32,
    span = rift ? 520 : 460;
  for (const side of [-1, 1]) {
    const rim = (u, v) => {
      const z = (u - 0.5) * span,
        meander = rift ? 3 * Math.sin(z * 0.035) : 18 * Math.sin(z * 0.026) + 11 * Math.sin(z * 0.049);
      const width = rift ? 10 : 26,
        step = rift ? 6 : 12;
      const d = meander + side * (width + step * v + 2.3 * Math.sin(z * 0.19) + 1.2 * Math.cos(z * 0.58));
      const foot = groundAt(meander, z);
      const top =
        groundAt(meander + side * (width + step * 2), z) +
        (rift ? (side > 0 ? 11 : 5) : 14) +
        3 * Math.sin(z * 0.105);
      const gap = rift ? 0 : Math.max(0, 1 - Math.hypot(d - 31, z + 97) / 59);
      return [d, foot - 2 + (Math.max(foot + 3, top) - foot + 2) * v * (1 - gap), z];
    };
    m.grid(n, 6, rim, rift ? 0x504a41 : 0x57534a, f.rock);
    m.grid(
      n,
      4,
      (u, v) => {
        const [x, h, z] = rim(u, 1),
          tx = x + side * v * (rift ? 10 : 23);
        return [tx, h * (1 - v) + (groundAt(tx, z) - 0.5) * v, z];
      },
      rift ? 0x65663f : 0x778344,
      f.grass,
    );
  }
}
export function breakers(m, profile, fine, southern) {
  if (southern) {
    for (let i = 1; i < profile.length; i++) {
      const a = profile[i - 1], b = profile[i];
      if (a == null || b == null || Math.abs(a - b) > 27) continue;
      m.grid(fine ? 5 : 2, fine ? 76 : 38, (u, v) => [
        -810 + 30 * (i - 1 + u), v, a + (b - a) * u - 4 + v * 136,
      ], 0xb6c4c5, 44);
    }
    return;
  }
  for (let k = 0; k < 5; k++) {
    for (let i = 1; i < profile.length; i++) {
      const a = profile[i - 1],
        b = profile[i];
      if (a == null || b == null || Math.abs(a - b) > 27) continue;
      m.grid(
        fine ? 5 : 2,
        5,
        (u, v) => {
          const x = -810 + 30 * (i - 1 + u),
            z = a + (b - a) * u;
          return [x, v, z + 8 + k * 21 + v * (8 + 3 * Math.sin(x * 0.028 + k))];
        },
        0x9eacac,
        12,
      );
    }
  }
}
