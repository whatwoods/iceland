// 改装和调校的全部数字。物理改动只有这里的 refit，由 specs.js 的 makeSpec 调用；不装件、不调就一个字段也不动。
// 手感数字待用户真机定。改完重跑 node tools/drive/parts-sheet.mjs，车库的数字从那里来。

/** 每一档：n 名字，s 性能分（按车折算），k 价格倍数，其余是物理。档位 0 永远是原厂。 */
export const PARTS = {
  power: {
    name: '动力', icon: 'engine', line: ['', '踩下去更有劲', '再推一把', '压着红线跑'],
    levels: [{ n: '原厂' }, { n: '一段', s: 26, k: 1 }, { n: '二段', s: 52, k: 1.6 }, { n: '三段', s: 78, k: 2.3 }],
  },
  tyres: {
    name: '轮胎', icon: 'tyre', order: [0, 3, 1, 2], line: ['', '砂石、苔藓都抓得住', '冰雪上才站得稳', '柏油上咬得更死'],
    levels: [{ n: '公路胎' }, { n: '全地形', s: 0, k: .8 }, { n: '钉胎', s: 0, k: .8 }, { n: '运动胎', s: 24, k: 1.2, road: 1.08, loose: .94 }],
  },
  lift: {
    name: '悬挂', icon: 'lift', order: [3, 0, 1, 2], line: ['', '底盘高，水深一点也过', '最高，涉水最深', '贴地，侧倾小'],
    levels: [{ n: '标准' }, { n: '升高', s: 0, k: .7 }, { n: '高位', s: 0, k: 1.1 }, { n: '低趴', s: 14, k: 1, up: -.02, freq: 1.14, arb: 1.3, sens: .7 }],
  },
  brakes: {
    name: '刹车', icon: 'stop', line: ['', '晚一点再踩', '弯前多顶十米', '一脚就站住'],
    levels: [{ n: '原厂' }, { n: '街道', s: 8, k: .6, bite: 1 }, { n: '运动', s: 16, k: 1, bite: 2 }, { n: '竞技', s: 24, k: 1.5, bite: 3 }],
  },
  light: {
    name: '减重', icon: 'light', line: ['', '拆掉用不着的', '换轻质件', '只剩该有的'],
    levels: [{ n: '原厂' }, { n: '一段', s: 18, k: .9, mass: .94 }, { n: '二段', s: 36, k: 1.5, mass: .88 }, { n: '三段', s: 54, k: 2.2, mass: .82 }],
  },
  gearbox: {
    name: '变速箱', icon: 'gears', line: ['', '换挡快一拍', '几乎不断劲', '换挡听不出来'],
    levels: [{ n: '原厂' }, { n: '快换', s: 12, k: .8, shift: .7, loss: .7 }, { n: '密齿', s: 24, k: 1.3, shift: .45, loss: .45 }, { n: '竞技', s: 36, k: 2, shift: .25, loss: .25 }],
  },
};
const BITE = { maxG: .14, rest: .05, fast: .2, at: 55 };

/** 滑块 −5 到 5，0 是原厂。part：装过这一件才开放；ends 是两头的话。 */
export const SLIDES = {
  psi: { name: '胎压', part: 'tyres', ends: ['松软路更抓', '柏油更利落'] },
  stiff: { name: '软硬', part: 'lift', ends: ['颠簸更稳', '转向更快'] },
  tail: { name: '车尾', part: 'lift', ends: ['更稳', '更活'] },
  bias: { name: '刹车前后', part: 'brakes', ends: ['带刹更好转', '刹车更直'] },
  ratio: { name: '齿比', part: 'gearbox', ends: ['起步更冲', '尾速更高'] },
  lock: { name: '出弯', part: 'gearbox', ends: ['转弯更顺', '给油更有劲'] },
};
const SLIDE = { loose: .022, road: .005, relax: .07, peak: .018, freq: .05, arb: .08, swing: .06, rear: .005, bias: .024, ratio: .032, lock: .17, hold: .05, sway: .03 };

const TIP = .92;

export const SETS = {
  road: { name: '公路' },
  gravel: { name: '砂石', tyres: 1, lift: 1, tune: { psi: -3, stiff: -2, lock: 2 } },
  snow: { name: '雪地', tyres: 2, lift: 0, tune: { psi: -2, tail: -2, ratio: 1 } },
};

/** 原厂性能分。车级就是分段：D 300 以下，C 450，B 600，A 800，再往上 S。 */
export const SCORE = {
  camper: 148, D: 236, giulia: 256, mini: 282, delta: 295,
  box: 326, pickup: 352, duster: 370, C: 392, open: 404, s14: 410, rx7: 425, stratos: 445,
  B: 476, wrangler: 484, f150: 501, coupe: 522, civic: 544, awd: 562, a45: 570, m3: 594,
  buggy: 664, baja: 672, testa: 690, gt: 708, ev: 724, r8: 774, p959: 780,
  raid: 825, classic: 846, super: 902, turbo: 918,
};
export const GRADES = 'DCBAS';
const BANDS = [300, 450, 600, 800, 1000];
export const gradeAt = (score) => GRADES[BANDS.findIndex((v) => score < v)] || 'S';
/** 离下一级还差几分。 */
export const nextBand = (score) => BANDS.slice(0, 4).find((v) => score < v) ?? null;
// 越快的车，同一件涨得越少。
const room = (id) => Math.min(1.12, (1010 - SCORE[id]) / 770);
export function scoreOf(id, setup = {}) {
  let gain = 0;
  for (const [key, part] of Object.entries(PARTS)) gain += part.levels[setup[key] || 0]?.s || 0;
  return Math.min(999, Math.round(SCORE[id] + gain * room(id)));
}
/** 现在这身装备算哪一级：对手按它来。不会低于出厂。 */
export const gradeOf = (id, setup) => gradeAt(Math.max(SCORE[id], scoreOf(id, setup)));
/** 能报哪一级：按买过的最好的件算，换回钉胎、装回原厂都不会报不了名。 */
export function entryGrade(id, setup = {}) {
  const best = {};
  for (const [key, part] of Object.entries(PARTS))
    best[key] = [setup[key] || 0, ...(setup.parts?.[key] || [])].reduce((a, b) => ((part.levels[b]?.s || 0) > (part.levels[a]?.s || 0) ? b : a), 0);
  return gradeOf(id, best);
}
const STRENGTH = { D: .73, C: .88, B: 1, A: 1.12, S: 1.2 }, CATCH = .55;
/** 对手强度：出厂车级照旧；靠改装跨上去的，对手只跟上一半多，多花的钱要赢得回来。 */
export function rivalStrength(id, setup) {
  const from = STRENGTH[gradeAt(SCORE[id])], to = STRENGTH[gradeOf(id, setup)];
  return from + (to - from) * CATCH;
}

/** 一件的价：跟车价走，便宜车几千，超跑几万。 */
export const partPrice = (carPrice, key, level) => Math.round((8 * carPrice ** .6 * (PARTS[key].levels[level].k || 0)) / 100) * 100;

export const liftBy = (lift = 0) => (PARTS.lift.levels[lift]?.up ?? .055 * lift);

/** 老三样（动力、升高、全地形和钉胎）还在 makeSpec、surfaces.js 里按原来的算法走，这里只加新的。 */
export function refit(s, setup) {
  const at = (key) => PARTS[key].levels[setup[key] || 0], t = setup.tune || {};
  const { mass } = at('light'), { bite } = at('brakes'), box = at('gearbox'), tyre = at('tyres'), lift = at('lift');
  const axles = [s.front, s.rear];
  if (mass) s.mass *= mass;
  if (bite) {
    s.brakes.maxG *= 1 + BITE.maxG * bite;
    s.tire.tarmacBraking = { restGain: 1 + BITE.rest * bite, referenceGain: 1 + BITE.fast * bite, referenceSpeed: BITE.at };
  }
  if (box.shift) {
    s.gearbox.shiftTime *= box.shift;
    s.gearbox.efficiency = 1 - (1 - (s.gearbox.efficiency ?? .9)) * box.loss;
  }
  if (lift.freq) {
    for (const ax of axles) { ax.freq *= lift.freq; ax.arb *= lift.arb; }
    s.tire.loadSens *= lift.sens;
  }
  let road = tyre.road || 1, loose = tyre.loose || 1;
  if (t.psi) {
    loose *= 1 - SLIDE.loose * t.psi;
    road *= 1 + SLIDE.road * t.psi;
    s.tire.relax *= 1 - SLIDE.relax * t.psi;
    s.tire.peakAngle *= 1 - SLIDE.peak * t.psi;
  }
  if (road !== 1 || loose !== 1) {
    const was = s.adapt || {};
    s.adapt = { 0: (was[0] ?? 1) * road };
    for (let i = 1; i < 6; i++) s.adapt[i] = (was[i] ?? 1) * loose;
  }
  // 高车换了抓地更好的胎或升高底盘，转死方向会侧翻：侧倾压回到翻不过去为止。
  if (setup.lift || road > 1 || t.stiff < 0) {
    const tip = (s.front.track / 2 / s.cgHeight) * TIP * (1 + Math.min(0, t.stiff || 0) * SLIDE.sway), pull = s.tire.mu * road;
    if (pull * (s.rollInfluence ?? 1) > tip) s.rollInfluence = tip / pull;
  }
  if (t.stiff) for (const ax of axles) { ax.freq *= 1 + SLIDE.freq * t.stiff; ax.arb *= 1 + SLIDE.arb * t.stiff; }
  if (t.tail) {
    s.front.arb *= 1 - SLIDE.swing * t.tail;
    s.rear.arb *= 1 + SLIDE.swing * t.tail;
    s.rear.grip = (s.rear.grip ?? 1) * (1 - SLIDE.rear * t.tail);
  }
  if (t.bias) s.brakes.bias = Math.min(.82, s.brakes.bias + SLIDE.bias * t.bias);
  if (t.ratio) s.gearbox.final *= 1 - SLIDE.ratio * t.ratio;
  if (t.lock) {
    const k = 1 + SLIDE.lock * t.lock;
    s.diff.lock *= k;
    s.diff.preload *= k;
    s.diff.ratio = Math.max(.04, s.diff.ratio + SLIDE.hold * t.lock);
  }
}
