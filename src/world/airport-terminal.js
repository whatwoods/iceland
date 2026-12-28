// KEF 航站楼。所有触地构件由这一份占地表驱动，尺寸按实长，单位为米。
// 玻璃上层、雨棚和登机廊桥下面需要留给车和镜头通行。
const hall = [0, -11, 260, 48], lobby = [-23, 14.2, 196, 5.4];
const doors = [-83, -23, 37].map(x => [x, 18.54, 8.3, 3.4]);
const piers = Array.from({ length: 16 }, (_, i) => [-23 + (i - 7.5) * 12, 22.1, .66, .66, 0, true]);
const bridges = Array.from({ length: 5 }, (_, i) => [i * 45 - 95, -62, 1.25, 2.3, 0, true]);
const lamps = Array.from({ length: 9 }, (_, i) => [(i - 4) * 29, 34, .32, .32, 0, true]);
const shelters = [-72.5, 48].map(x => [x, 34, 14, .8, 0, true]);
const service = [86, 97, 108, 119].map(x => [x, 13.16, 7.72, .55]);
export const terminalBoxes = [hall, lobby, ...doors, ...piers, ...bridges, ...lamps, ...shelters, ...service];

const glass = 51.18, brick = 54, light = 78;
const metal = 0x858d8c, trim = 0xc8cac1, fascia = 0x41515b, slate = 0x2a3339;
const wood = 0x986441, pane = 0x425e69, blue = 0x133044, amber = 0xffbf38, white = 0xfff4d7;

// 招牌的每一笔都是正面四边形，随建筑一起打包和遮挡。A 代表格点高度 10。
const letters = {
  A: '003A6A90 2575', B: '000A7A98977505 7593927000', E: '9A0A0090 0575',
  F: '000A9A 0575', I: '404A', Í: '404A 4B7D', K: '000A 049A 3690',
  L: '0A0090', M: '000A459A90', O: '2002082A7A98927020', R: '000A7A98977505 4590',
  S: '987A2A080725759392702002', T: '0A9A 4A40', U: '0A022070929A', V: '0A409A',
  X: '0A90 009A', '1': '174A40 1070', '2': '082A7A98960090', '3': '0A9A45759392702002',
};
function stroke(m, x1, y1, x2, y2, z, w, color, finish = 0) {
  const dx = x2 - x1, dy = y2 - y1, k = .5 * w / Math.hypot(dx, dy);
  m.grid(1, 1, (u, v) => [x1 + dx * u + k * (dx * (2 * u - 1) - dy * (2 * v - 1)),
    y1 + dy * u + k * (dy * (2 * u - 1) + dx * (2 * v - 1)), z], color, finish);
}
function text(m, word, center, y, z, h, color = white) {
  const a = .069 * h, b = .1 * h;
  let x = center - (word.length * .912 - .291) * .5 * h;
  for (const letter of word) {
    for (const path of letters[letter].split(' ')) {
      const p = Array.from(path, s => parseInt(s, 16));
      for (let i = 2; i < p.length; i += 2)
        stroke(m, x + a * p[i - 2], y + b * p[i - 1], x + a * p[i], y + b * p[i + 1], z, h * .122, color, light);
    }
    x += .912 * h;
  }
}
function soffit(m, x, y, z, w, d, tint, finish) {
  m.grid(1, 1, (u, v) => [x + w * (u - .5), y, z + d * (v - .5)], tint, finish);
}
function front(m, x, y, z, w, h, tint, finish) {
  m.grid(1, 1, (u, v) => [x + w * (u - .5), y + h * v, z], tint, finish);
}

export function* terminal(m, fine, grade) {
  const base = ([x, z, w, d, , fixture], top, tint, finish) => {
    const y = Math.min(-.12, grade(x, z) - .13);
    if (fixture) {
      const dx = Math.max(0, w - d) / 2, dz = Math.max(0, d - w) / 2;
      if (w === d) m.pillar(x, y, z, w / 2, top - y, 'concrete');
      else m.barrier([x - dx, y, z - dz], [x + dx, y, z + dz], 0, top - y, 'concrete', Math.min(w, d) / 2);
    }
    m.box(x, y, z, w, top - y, d, tint, finish);
  };
  base(hall, 12.65, 0x925c43, brick);
  m.box(0, 12.6, -11, 261.1, .58, 49.1, metal);
  base(lobby, 5.45, pane, glass);
  m.box(-23, 6.26, 15.3, 202, 5.9, 4.55, pane, glass);
  m.box(-23, 5.38, 18.8, 204, .86, 9.6, fascia);
  m.box(-23, 6.13, 18.9, 204.5, .22, 9.9, trim);
  m.box(-23, 11.98, 15.45, 202.6, .62, 5.22, metal);
  soffit(m, -23, 5.38, 18.8, 204, 9.6, wood);
  for (const post of piers) {
    const [x, z] = post;
    base(post, 5.42, trim);
    m.box(x, 6.34, 17.76, .32, 5.63, .42, fascia);
    if (fine) {
      front(m, x, .35, z + .34, .31, 4.9, wood);
      front(m, x, .15, z + .35, .66, .51, slate);
      for (const sign of [-1, 1]) stroke(m, x, 4, x + sign * 1.5, 5.36, z + .24, .25, trim);
      soffit(m, x, 5.34, 19.3, 8.5, .27, 0xffdaa7, light);
      m.box(x, 5.05, 20.3, .34, .36, 6.19, fascia);
    }
    yield;
  }
  for (const [i, entry] of doors.entries()) {
    const [x] = entry;
    base(entry, 4.13, fascia);
    front(m, x, .02, 20.25, 7.85, 3.71, pane, glass);
    m.box(x, 3.71, 20.13, 8.69, .49, 1.4, wood);
    front(m, x, 3.74, 20.84, 7.92, .077, white, light);
    m.box(x, 4.99, 23.73, 14.33, 1.29, .34, blue);
    front(m, x - 6.30, 5, 23.92, 1.66, 1.26, amber, light);
    text(m, String(i + 1), x - 6.30, 5.21, 23.96, .83, blue);
    text(m, ['KOMUR', 'BUS', 'BROTTFARIR'][i], x + .73, 5.23, 23.95, .79);
    if (fine) {
      for (const dx of [-2.18, 0, 2.18]) m.box(x + dx, 0, 20.28, .118, 3.7, .13, trim);
      for (const dy of [1.14, 1.37]) front(m, x, dy, 20.36, 7.83, .103, amber);
    }
    yield;
  }

  // 高过近侧雨棚，从接机车道上也能看全字形。
  m.box(-23, 8.39, 18.09, 32.2, 4.55, .66, blue);
  front(m, -23, 8.40, 18.45, 32.16, .144, amber, light);
  text(m, 'KEFLAVÍK', -20.75, 9.10, 18.49, 2.73);
  for (const [u, v, s, t, width] of [[0,0,2.48,2.36,.48],[.3,1.69,1.62,1.51,.44],
    [1.62,1.51,1.88,.14,.44],[0,0,.03,.65,.32],[0,0,.65,0,.32]])
    stroke(m, u - 36.55, v + 9.37, s - 36.55, t + 9.37, 18.49, width, amber, light);

  for (let i = 0; i < 5; i++) {
    const x = i * 32 - 87;
    m.gable(x, 13.03, -10, 32, 5.9, 45.9, 0x778281);
    m.grid(1, 1, (u, v) => [x + (u - .5) * 30.6 * (1 - v), 13.08 + v * 5.33, 13.02], pane, glass);
    m.box(x, 13.06, 13.16, .34, 5.2, .26, metal);
    m.box(x, 12.89, 13.36, 31.98, .28, .58, fascia);
    for (const dir of [-1, 1]) {
      stroke(m, x, 18.71, x + dir * 15.7, 13.08, 13.18, .41, trim);
      if (fine) for (let j = 1; j < 5; j++) front(m, x + dir * j * 3, 13.09, 13.19, .20, 5.38 - j * 1.03, fascia);
    }
    const bridge = bridges[i], [u] = bridge;
    base(bridge, 6.82, slate);
    m.box(u, 5.85, -46, 6, 3.96, 28, 0x9b9e97);
    soffit(m, u, 5.85, -46, 6, 28, fascia);
    m.box(u, 6.65, -63, 5.1, 2.85, 9.0, 0x76838a);
    m.box(u, 6.84, -68, 5.8, 3.05, 2.85, fascia);
    yield;
  }
  for (const row of service) {
    const [x] = row;
    base(row, 4.46, fascia);
    m.box(x, 4.52, 13.20, 8.6, .46, 1.46, metal);
    m.box(x, 7.6, 13.18, 7.9, 2.12, .42, pane, glass);
    if (fine) for (let i = 1; i < 9; i++) front(m, x, i * .5, 13.46, 7.66, .047, 0x70796e);
  }
  yield;
  for (const pole of lamps) {
    const [x, z] = pole, y = grade(x, z);
    m.pillar(x, y - .18, z, pole[2] / 2, 9.44, 'rail');
    m.box(x, y - .18, z, pole[2], 9.44, pole[3], slate);
    m.box(x + .64, y + 9.1, z, 1.57, .19, .48, metal);
    soffit(m, x + .83, y + 9.09, z, 1.06, .44, white, light);
    front(m, x + .83, y + 9.10, z + .25, 1.06, .11, white, light);
  }
  yield;
  for (const stop of shelters) {
    const [x, z] = stop;
    base(stop, 3.38, fascia);
    front(m, x, .22, z + .418, 13.6, 2.83, pane, glass);
    m.box(x, 3.19, z + .54, 14.53, .23, 3.76, metal);
    soffit(m, x, 3.19, z + .54, 14.53, 3.76, wood);
    m.box(x, 2.88, z + 2.4, 6.45, .91, .22, blue);
    text(m, x < 0 ? 'BUS' : 'TAXI', x, 3.06, z + 2.54, .56, amber);
    if (fine) for (const i of [-2, -1, 0, 1, 2]) front(m, x + i * 3.29, .04, z + .43, .14, 3.17, trim);
    yield;
  }
}
