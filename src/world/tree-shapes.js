import * as T from 'three';

export const species = ['foliage', 'birch', 'spruce'];
// 每行四格。前 14 格为枝叶、树皮和整棵树，后十格是五支桦树分冠的夏冬投影。
export const atlasRows = 6;
const TAU = Math.PI * 2;
export function seeded(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function mix3(a, b, t) {
  return a.map((v, i) => v + (b[i] - v) * t);
}

export function treeModel(kind) {
  const tree = species.indexOf(kind),
    random = seeded(41977 + tree * 17492),
    stems = [], crowns = [],
    sprays = [];
  const point = (p, az, reach, rise) => [
    p[0] + Math.cos(az) * reach,
    p[1] + rise,
    p[2] + Math.sin(az) * reach,
  ];
  function spray(root, az, reach, rise, width, roll = 0) {
    sprays.push({
      root,
      az,
      reach,
      rise,
      width,
      roll,
      patch: (tree === 2 ? 2 : 0) + (random() < 0.5 ? 0 : 1),
      sag: tree === 2 ? 0.014 + random() * 0.021 : 0.025 + random() * 0.023,
      light: 0.78 + random() * 0.30,
    });
  }
  function stem(points, radii, sides) {
    stems.push({ points, radii, sides });
  }
  // 一团树冠：叶簇朝外长在起伏的壳上，团心只有枝。下半壳稀，免得树底成球。
  function lobe(center, rx, ry, count, reach, width, limb) {
    for (let i = 0; i < count; i++) {
      const h = 1 - (2 * (i + 0.5)) / count, az = i * 2.39996 + random() * 0.7;
      if (h < -0.55 && random() < 0.6) continue;
      const ring = Math.sqrt(1 - h * h), lump = 0.72 + 0.34 * random() + 0.1 * Math.sin(az * 3 + center[1] * 9);
      const d = [Math.cos(az) * ring, h, Math.sin(az) * ring], long = reach * (0.8 + 0.45 * random());
      const root = [0, 1, 2].map((k) => center[k] + d[k] * (k === 1 ? ry : rx) * lump - d[k] * long * 0.55);
      const turn = az + (random() - 0.5) * 1.1;
      const end = point(root, turn, long * (0.25 + 0.45 * ring), long * (0.45 * h + 0.62 + 0.3 * random()));
      // 保持原来不规则的冠缘，把小枝的根部接回木质枝，落叶后细枝也不悬空。
      const start = limb ? mix3(limb, center, .62 + .38 * ((i * .618) % 1)) : root;
      const dx = end[0] - start[0], dz = end[2] - start[2];
      spray(start, Math.atan2(dz, dx), Math.hypot(dx, dz), end[1] - start[1],
        width * (0.85 + 0.4 * random()), (random() - 0.5) * 1.9);
    }
  }
  if (tree === 0) {
    const trunk = [
      [0, -0.5, 0],
      [0.006, -0.24, -0.012],
      [-0.018, -0.035, 0],
      [0.014, 0.21, 0.018],
      [0.03, 0.42, 0.012],
    ];
    stem(trunk, [0.0155, 0.0115, 0.0085, 0.0048, 0.001], 6);
    for (let i = 0; i < 15; i++) {
      const t = i / 14, az = 2.4 * i + random() * 0.47;
      const j = t < 0.4 ? 1 : t < 0.8 ? 2 : 3, u = j === 1 ? t / 0.4 : j === 2 ? (t - 0.4) / 0.4 : (t - 0.8) / 0.2;
      const root = mix3(trunk[j], trunk[j + 1], Math.min(0.9, u));
      const reach = (0.21 + 0.07 * random()) * (1 - 0.72 * t);
      const elbow = point(root, az, reach * 0.6, 0.05 + 0.04 * random()), tip = point(elbow, az + 0.21, reach * 0.5, 0.075);
      const r = 0.0068 * (1 - 0.6 * t);
      stem([root, elbow, tip], [r, r * 0.6, 0.001], 3);
      lobe(tip, 0.12 - 0.035 * t, 0.10, 9, 0.15, 0.088, elbow);
    }
    lobe([0.012, 0.1, 0.01], 0.2, 0.33, 34, 0.17, 0.10);
  } else if (tree === 1) {
    for (let j = 0; j < 5; j++) {
      const firstStem = stems.length, firstSpray = sprays.length;
      const az = j * 2.51 + 0.17, tall = j === 0 ? 0.8 : 0.46 + random() * 0.27, out = j === 0 ? 0.45 : 1;
      const root = point([0, -0.5, 0], az, 0.018 + random() * 0.03, 0);
      const knee = point(root, az, (0.07 + random() * 0.05) * out, tall * 0.28);
      const shoulder = point(knee, az + 0.4, (0.09 + random() * 0.06) * out, tall * 0.3);
      const end = point(shoulder, az - 0.3, 0.05, tall * 0.36);
      stem([root, knee, shoulder, end], [0.0115, 0.0088, 0.0052, 0.0008], 5);
      for (let i = 0; i < 5; i++) {
        const t = i / 4, start = t < 0.5 ? mix3(knee, shoulder, t * 2) : mix3(shoulder, end, (t - 0.5) * 1.7);
        const dir = az + (i % 2 ? 1 : -1) * (0.7 + random() * 1.3), joint = point(start, dir, 0.115 * (1 - 0.45 * t), 0.055);
        stem([start, joint], [0.0042 * (1 - 0.47 * t), 0.0008], 3);
        lobe(joint, 0.105, 0.085, 6, 0.135, 0.082, start);
      }
      lobe(end, 0.13, 0.115, 13, 0.145, 0.09, shoulder);
      const trunk = stems[firstStem];
      // 林中景保留五支主干，侧枝分冠单独烘制，能看见枝间的天空。
      const branches = stems.slice(firstStem + 1);
      crowns.push(crownProfile(trunk, branches, sprays.slice(firstSpray), -az));
    }
  } else {
    const trunk = [
      [0, -0.5, 0],
      [-0.009, -0.17, 0.003],
      [0.004, 0.17, -0.007],
      [0.012, 0.5, -0.005],
    ];
    stem(trunk, [0.019, 0.013, 0.0073, 0.0012], 5);
    // 主枝疏密交错地绕主轴伸展。下枝微垂，梢头回翘，针叶沿实体枝的两侧分生。
    for (let i = 0; i < 43; i++) {
      const t = i / 42,
        season = i % 5;
      const az = i * 2.397 + 0.44 * Math.sin(i * 0.71) + random() * 0.41;
      const y = -0.31 + 0.78 * t + (random() - 0.5) * 0.028;
      const root = [0.012 * t, y, -0.006 * t];
      const extent = (0.041 + 0.37 * (1 - t) ** 0.77) * (0.7 + 0.37 * random()) * (season === 3 ? 0.78 : 1);
      const droop = extent * (0.025 + 0.125 * (1 - t) * random()),
        lift = extent * (0.023 + 0.12 * t);
      const bend = point(root, az, extent * 0.54, -droop);
      const end = point(bend, az + 0.16 * (random() - 0.5), extent * 0.46, lift);
      if (t < 0.78) {
        const base = 0.0086 * (1 - 0.78 * t);
        if (t < 0.38 && i % 2 === 0) stem([root, bend, end], [base, base * 0.44, 0.0012], 3);
        else stem([root, end], [base, 0.0011], 3);
      }
      const fans = t > 0.87 ? 2 : 3 + (i % 3 === 1 ? 1 : 0);
      for (let j = 0; j < fans; j++) {
        const along = (j + 0.55) / fans;
        const start = along < 0.54 ? mix3(root, bend, along / 0.54) : mix3(bend, end, (along - 0.54) / 0.46);
        const side = (j + i) % 2 ? 1 : -1;
        const reach = extent * (0.69 - 0.24 * along) * (0.86 + 0.28 * random());
        const rake = az + side * (0.48 + random() * 0.64);
        const slope = (i + j) % 3 === 0 ? 0.2 + 0.32 * random() : -0.08 - 0.30 * random();
        spray(
          start,
          rake,
          reach,
          reach * slope + 0.028 * t,
          reach * (0.49 + 0.19 * random()),
          side * (0.33 + random() * 0.96),
        );
      }
      const terminal = extent * (0.37 + 0.19 * random());
      spray(
        mix3(bend, end, 0.51),
        az + (random() - 0.5) * 0.38,
        terminal,
        terminal * (0.08 + 0.32 * t),
        terminal * (0.43 + 0.16 * random()),
        (random() - 0.5) * 1.08,
      );
    }
    for (let i = 0; i < 5; i++)
      spray(
        [0.012, 0.432, -0.004],
        i * 1.5,
        0.023 + 0.014 * random(),
        0.044 + 0.022 * random(),
        0.013 + 0.009 * random(),
        (random() - 0.5) * 0.6,
      );
  }
  // 统一树根和冠幅，对应布局给的实际高度、宽度。远景烘制也使用同一套坐标。
  const model = { tree, stems, sprays, crowns };
  model.scale = bounds(model);
  return model;
}

function crownProfile(trunk, stems, sprays, angle) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  function extend(p) {
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], p[i]);
      hi[i] = Math.max(hi[i], p[i]);
    }
  }
  for (const s of stems) for (const p of s.points) extend(p);
  for (const f of sprays) for (const t of [0, .5, 1]) for (const side of [-1, 0, 1]) extend(frondPoint(f, side, t));
  const origin = [(lo[0] + hi[0]) * .5, lo[1], (lo[2] + hi[2]) * .5];
  const width = Math.max(hi[0] - lo[0], hi[2] - lo[2]);
  return { tree: 1, stems, sprays, angle, origin, scale: { w: 1 / width, h: 1 / (hi[1] - lo[1]) },
    base: { ...trunk, sides: 3 } };
}

export function frondPoint(f, s, t) {
  const dx = Math.cos(f.az),
    dz = Math.sin(f.az),
    across = f.width * s;
  return [
    f.root[0] + dx * f.reach * t - dz * across,
    f.root[1] + f.rise * t + 4 * t * (1 - t) * f.sag + across * f.roll - f.width * 0.26 * s * s * t,
    f.root[2] + dz * f.reach * t + dx * across,
  ];
}

function bounds(model) {
  let top = -0.5,
    radius = 0;
  function sample(p) {
    top = Math.max(top, p[1]);
    radius = Math.max(radius, Math.abs(p[0]), Math.abs(p[2]));
  }
  for (const s of model.stems) for (const p of s.points) sample(p);
  for (const f of model.sprays)
    for (const t of [0, 0.5, 1]) for (const s of [-1, 0, 1]) sample(frondPoint(f, s, t));
  return { w: 0.5 / radius, h: 1 / (top + 0.5) };
}

export function treeGeometry(model, far) {
  const grove = far === 'grove';
  const pos = [],
    uv = [],
    color = [],
    features = [],
    normals = [],
    idx = [];
  const { w, h } = model.scale;
  function put(p, patch, u, v, light, feature, normal) {
    pos.push(p[0], p[1], p[2]);
    normals.push(...normal);
    features.push(feature);
    uv.push(((patch % 4) + 0.008 + u * 0.984) / 4, 1 - (Math.floor(patch / 4) + 0.992 - v * 0.984) / atlasRows);
    color.push(light, light, light);
  }
  const trunkPatch = model.tree === 2 ? 7 : 6,
    feature = model.tree === 2 ? 2 : 1;
  const n = new T.Vector3(),
    tangent = new T.Vector3(),
    u = new T.Vector3(),
    v = new T.Vector3();
  if (!far || grove) {
    for (const { points, radii, sides } of grove ? model.crowns.map((c) => c.base) : model.stems) {
      const base = pos.length / 3;
      for (let j = 0; j < points.length; j++) {
        const p = points[j],
          prev = points[Math.max(0, j - 1)],
          next = points[Math.min(points.length - 1, j + 1)];
        tangent.set(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]).normalize();
        u.set(tangent.y, -tangent.x, 0).normalize();
        v.crossVectors(tangent, u);
        for (let i = 0; i <= sides; i++) {
          const a = (TAU * i) / sides;
          n.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
          put(
            [
              (p[0] + n.x * radii[j]) * w,
              (p[1] + n.y * radii[j] + 0.5) * h - 0.5,
              (p[2] + n.z * radii[j]) * w,
            ],
            trunkPatch,
            i / sides,
            j / (points.length - 1),
            (model.tree === 0 ? 0.57 : 0.76) + (0.2 * j) / (points.length - 1),
            0,
            [n.x, n.y, n.z],
          );
        }
      }
      for (let j = 0; j < points.length - 1; j++)
        for (let i = 0; i < sides; i++) {
          const a = base + j * (sides + 1) + i,
            b = a + sides + 1;
          idx.push(a, a + 1, b, b, a + 1, b + 1);
        }
    }
    if (!grove) for (const f of model.sprays) {
      const start = pos.length / 3;
      const needle = model.tree === 2;
      const corners = needle
        ? [
            [-1, 0],
            [1, 0],
            [-1, 1],
            [1, 1],
          ]
        : [
            [-1, 0],
            [1, 0],
            [0, 0.5],
            [-1, 1],
            [1, 1],
          ];
      for (const [s, t] of corners) {
        const p = frondPoint(f, s, t);
        const x = p[0] * w,
          y = (p[1] + 0.5) * h - 0.5,
          z = p[2] * w;
        // 冠面朝外，再按枝簇各自偏一点，明暗才分得出团。
        n.set(
          x + 0.17 * Math.cos(f.az) - 0.13 * f.roll * Math.sin(f.az),
          0.15 + 0.46 * y + 0.9 * (f.light - 0.93),
          z + 0.17 * Math.sin(f.az) + 0.13 * f.roll * Math.cos(f.az),
        ).normalize();
        put([x, y, z], f.patch, (s + 1) * 0.5, t, f.light * (needle ? 0.66 + 0.31 * t + 0.19 * (0.5 + y) : 0.40 + 0.52 * t + 0.27 * (0.5 + y)), feature, [
          n.x,
          n.y,
          n.z,
        ]);
      }
      if (needle) {
        idx.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
        continue;
      }
      idx.push(
        start,
        start + 2,
        start + 1,
        start,
        start + 3,
        start + 2,
        start + 2,
        start + 3,
        start + 4,
        start + 1,
        start + 2,
        start + 4,
      );
    }
  }
  if (far) for (let j = 0; j < (grove ? model.crowns.length : 1); j++) {
    // 分冠有两片折面，整冠有三片。卡片中心与尺寸来自同一投影坐标。
    const crown = grove && model.crowns[j];
    const x = grove ? crown.origin[0] * w : 0, z = grove ? crown.origin[2] * w : 0;
    const foot = grove ? (crown.origin[1] + .5) * h - .5 : -.5;
    const width = grove ? w / crown.scale.w : 1, height = grove ? h / crown.scale.h : 1;
    const panels = grove ? 2 : 3;
    for (let k = 0; k < panels; k++) {
      const angle = (k * Math.PI) / panels + (grove ? crown.angle : .33),
        cs = Math.cos(angle),
        sn = Math.sin(angle),
        start = pos.length / 3;
      const patch = grove ? 14 + j * 2 : model.tree === 2 && k === 1 ? 11 : 8 + model.tree;
      for (const t of [0, 1])
        for (const side of [-1, 0, 1]) {
          const across = side * 0.55,
            curl = (1 - Math.abs(side)) * 0.063;
          const flip = k === 2 || (grove && k === 1) ? -1 : 1;
          put(
            [x + (cs * across + sn * curl) * width, foot + (t * 1.04 - .02) * height, z + (-sn * across + cs * curl) * width],
            patch,
            (side * flip + 1) * 0.5,
            t,
            0.96,
            grove ? 5 : feature + 2,
            [sn, 0, cs],
          );
        }
      idx.push(
        start,
        start + 3,
        start + 1,
        start + 1,
        start + 3,
        start + 4,
        start + 1,
        start + 4,
        start + 2,
        start + 2,
        start + 4,
        start + 5,
      );
    }
  }
  const g = new T.BufferGeometry();
  if (!far) {
    // 只取落地的主干。保留第一节的外缘，在保险杠高度合并一丛桦树的五支主干。
    const trunks = model.crowns.length ? model.crowns.map((c) => c.base) : [model.stems[0]];
    g.userData.trunks = trunks.map(({ points, radii }) => ({
      base: (Math.hypot(points[0][0], points[0][2]) + radii[0]) * w,
      bend: (Math.hypot(points[1][0], points[1][2]) + radii[1]) * w,
      rise: (points[1][1] + .5) * h,
      top: (points[points.length - 1][1] + .5) * h,
    }));
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3));
  g.setAttribute('treeSurface', new T.Float32BufferAttribute(features, 1));
  g.setIndex(idx);
  return g;
}
