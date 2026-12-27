// 名路十场：A 级六场、S 级四场的高级赛。这里是阵容、两种新规则和进度，不碰画面；画面在 elite-ui.js。
// 路线和奖牌在 events.js（tools/m3-content.mjs --elite 生成），带 elite 标记，不算印记，也不进每周活动。
// 规则 out（逐段淘汰）：每过一道线，最后一名出局。规则 catch（追车）：对手先走，自己最后发车。
// 存档：成绩在 p.finishes；收尾奖励记在 p.career.elite，1 是 A 级六场齐了，2 是十场都齐了。
import { advice } from '../world/advice.js';
import { addCar, eliteCar, reward } from './progress.js';
import { addLivery } from './prizes.js';

// ===== 数字都在这里 =====
/** 收尾奖励：A 级六场齐了一笔，十场都齐了加一台车、一套涂装。 */
export const prizes = { A: 300000, all: 800000, livery: 'e-tenroads', car: eliteCar };
/** 淘汰赛最后几台一起跑到终点。 */
export const LAST = { A: 3, S: 2 };
/** 追车：第几台大约在全程几成的地方追上（照金牌的跑法）。 */
export const MEET = { 4: [0.4, 0.52, 0.68, 0.74], 6: [0.26, 0.38, 0.5, 0.6, 0.7, 0.8] };
/** 赛前页停着的时候，对手在离自己出发还有这么多秒的位置。 */
export const COUNT = 3.4;

// 对手。top 直道，bend 弯里，dirt 砂石上再乘一次，late 越往后越快（负数是越往后越慢）。都是对平均水平的倍数。
const who = {
  svenn: { name: '斯文', line: '弯里最快，直道歇着', top: 0.96, bend: 1.05 },
  vala: { name: '瓦拉', line: '前半程陪跑，后半程算账', late: 0.05 },
  isa: { name: '伊萨', line: '起步第一，电费也第一', top: 1.03, late: -0.05 },
  runa: { name: '鲁娜', line: '不爱踩刹车', bend: 1.04, top: 0.98 },
  grim: { name: '格里姆', line: '砂石上从不松脚', bend: 0.97, dirt: 1.07 },
  halla: { name: '哈拉', line: '22B 改到第三回了', bend: 1.02, dirt: 1.03 },
  kari: { name: '卡里', line: '老车，稳得像钟', top: 0.98 },
  frida: { name: '弗里达', line: '听见风声才算快', top: 1.02 },
  orri: { name: '奥里', line: '头一回开电车', top: 0.98, bend: 0.98 },
  tinna: { name: '廷娜', line: '跟得紧，不超车', bend: 1.01 },
  dagur: { name: '达古尔', line: '直道上没服过谁', top: 1.05, bend: 0.96 },
  brynja: { name: '布林娅', line: '碎石路上长大', bend: 1.05, dirt: 1.05, top: 0.97 },
  ulfur: { name: '乌尔夫', line: '雨天才出门', bend: 1.03 },
  sindri: { name: '辛德里', line: '最后一公里才认真', late: 0.06 },
};
const row = (id, model, more) => ({ id, model, ...who[id], ...more });
// 每场：big、small 是赛前页的两行字；line 是一句话说它特别在哪；crew 从慢到快，排在前面的先发车。
const book = {
  'elite-01': { big: '管道尽头', small: '公路赛', road: '内斯亚山路', line: '先是七公里快路，再是一路急弯，前面攒的全在后面还',
    crew: [row('kari', 'coupe'), row('halla', 'awd'), row('grim', 'buggy'), row('isa', 'ev'), row('vala', 'testa'), row('svenn', 'p959')] },
  'elite-02': { big: '湖之路', small: '追车', road: '瓦特纳山口', line: '四台车先走，你最后。翻过湖边的山口，一台一台追回来',
    crew: [row('kari', 'civic', { pace: 0.7 }), row('grim', 'buggy', { pace: 0.8 }), row('isa', 'ev', { pace: 0.86 }), row('svenn', 'gt', { pace: 0.92 })] },
  'elite-03': { big: '静音海岸', small: '同款赛', road: '赫瓦尔内斯碎石坡', line: '对手全开电车，一点声音都没有，只剩海浪和你自己的引擎',
    crew: [row('orri', 'ev'), row('tinna', 'ev'), row('frida', 'ev'), row('runa', 'ev'), row('isa', 'ev')] },
  'elite-04': { big: '云下教堂', small: '下山对决', road: '峡谷荒原', line: '从云里出发，往下掉六百米，云底一开就是峡湾和蓝教堂',
    crew: [row('svenn', 'gt', { line: '这条路，闭着眼也下得来' })] },
  'elite-05': { big: '午夜悬崖', small: '淘汰赛', road: '锡格吕菲厄泽老路', line: '午夜的太阳照着北冰洋，每过一道线，最后一名就回家',
    crew: [row('kari', 'civic'), row('orri', 'ev'), row('grim', 'm3'), row('halla', 'awd'), row('vala', 'testa'), row('runa', 'r8')] },
  'elite-06': { big: '寒谷', small: '砂石混战', road: '卡尔迪达吕尔', line: '冰川之间一条砂石路，四台车挤着走，谁落后谁吃灰',
    crew: [row('kari', 'pickup', { line: '拉货的，今天空车' }), row('halla', 'awd'), row('tinna', 'buggy'), row('grim', 'baja')] },
  'elite-07': { big: '雨夜首都', small: '淘汰赛', road: '海滨大道', line: '湿透的大街跑两圈。出发时天还亮着，第二圈全靠车灯',
    crew: [row('tinna', 'raid'), row('brynja', 'classic'), row('sindri', 'r8'), row('dagur', 'turbo'), row('ulfur', 'super')] },
  'elite-08': { big: '南岸直线', small: '极速赛', road: '米达尔沙原', line: '十五公里几乎没有弯，迎着日出开。油门踩到底，看谁先松脚',
    crew: [row('svenn', 'gt', { line: '直道不歇了，今天' }), row('brynja', 'classic'), row('vala', 'p959'), row('sindri', 'r8'), row('ulfur', 'turbo'), row('dagur', 'super')] },
  'elite-09': { big: '海利斯荒原', small: '登山', road: '海利斯荒原', line: '碎石路折来折去爬上五百多米，没有对手，山就是对手', crew: [] },
  'elite-10': { big: '冰川脚下', small: '最后发车', road: '厄赖维', line: '从 Hiace 到 Huracán，全岛的车都比你先走。冰川底下，全部追回来',
    crew: [row('orri', 'camper', { pace: 0.46, line: '车上还有客人' }), row('grim', 'pickup', { pace: 0.58, line: '皮卡，后斗装着轮胎' }), row('kari', 'coupe', { pace: 0.68 }), row('halla', 'awd', { pace: 0.75 }), row('svenn', 'gt', { pace: 0.84 }), row('dagur', 'super', { pace: 0.92, line: '等你追上来，才肯踩到底' })] },
};
/** 云雾压在山上：event.cloud 是云底和进云的高度，车往下开就散。 */
export const cloudMist = ([low, high], h) => { const k = Math.max(0, Math.min(1, (h - low) / (high - low))); return 0.00008 + 0.0052 * k * k * (3 - 2 * k); };
export const isElite = (e) => !!e?.elite;
export const pageOf = (e) => book[e.id];
export const crewOf = (e) => book[e.id].crew;

// ===== 开赛 =====
/** 安上名字和脾气。 */
export function crew(race) {
  const { event: e } = race, list = crewOf(e), n = list.length;
  race.ai.forEach((d, i) => {
    const c = list[i];
    // 排在前面的慢一点点，自己从后面往前赶。
    Object.assign(d, { name: c.name, line: c.line, top: (c.top || 1) * (c.pace || 1), bend: (c.bend || 1) * (c.pace ? 0.55 + 0.45 * c.pace : 1), dirt: c.dirt || 1, late: c.late || 0 });
    if (!c.pace) d.factor *= 0.985 + (0.03 * i) / Math.max(1, n - 1);
  });
  if (e.rule === 'out') {
    const steps = race.fieldSize - LAST[e.class];
    race.cuts = Array.from({ length: steps }, (_, i) => (race.course.length * (i + 1.4)) / (steps + 1.4)); // 头一段长一点，先让车流散开
    race.cut = 0;
  }
}
/** 对手想开多快：直道看车，弯道照这条路的建议车速，提前刹得下来。 */
export function wish(d, race) {
  const { event: e, course } = race, k = race.strength * d.factor, far = d.meters / course.length;
  const mood = 1 + (d.late || 0) * (far * 2 - 1);
  const rough = course.parts[d.q.index]?.s.edge.attr[2] ? d.dirt || 1 : 1;
  return Math.min(e.pace * k * (d.top || 1), advice(course, d.meters + d.speed * 0.12) * e.bend * Math.sqrt(k) * (d.bend || 1) * rough) * mood;
}
/** 油门：越接近想开的车速劲越小。 */
export const push = (d, want) => 1.2 + 7.2 * Math.max(0, 1 - d.speed / Math.max(1, want));

// ===== 追车 =====
/** 对手从 −heads[i] 秒起步，开到 to 秒（负数，离自己出发还有多久）。 */
export function lead(race, to, advance) {
  const STEP = 1 / 30, { heads } = race.event;
  if (race.rolled === undefined) race.rolled = -Math.max(...heads);
  while (race.rolled < to - 1e-6) {
    const dt = Math.min(STEP, to - race.rolled);
    race.rolled += dt;
    // 各走各的，路上谁也不让谁。
    race.ai.forEach((d, i) => race.rolled > -heads[i] && advance(d, dt));
  }
}

// ===== 淘汰 =====
export const alive = (race) => race.ai.filter((d) => !d.out);
/** 每步看一次：只剩一台没过线时它出局。轮到自己返回 true。 */
export function cutLine(race, progress) {
  const at = race.cuts[race.cut];
  if (at === undefined) return false;
  const late = alive(race).filter((d) => !d.finish && d.meters < at), me = progress < at;
  if (late.length + me > 1) return false;
  race.cut++;
  if (me) return true;
  // 两台同一步过线时，算里程少的那台。
  const d = late[0] || alive(race).reduce((a, b) => (b.meters < a.meters ? b : a));
  d.out = true;
  race.dropped = d;
  return false;
}

/** 离道线不远了还挂在最后一名。 */
const ALARM = 1200;
export const last = (race) => race.phase === 'running' && race.cuts?.[race.cut] - race.course.progress < ALARM && race.rank === alive(race).length + 1;

// ===== 互相超过 =====
/** 和谁换了前后：高级赛的对手都有名字，谁都喊。刚起步和倒带回来只记位置。 */
export function passed(race) {
  const at = race.course.progress, back = race.elapsed < (race.seen || 0) || race.elapsed < 3;
  race.seen = race.elapsed;
  let said = null;
  for (const d of race.ai) {
    const gap = d.meters - at, was = d.ahead0;
    if (back || was === undefined) d.ahead0 = gap > 0;
    else if (!d.finish && !d.out && gap > 5 !== was && Math.abs(gap) >= 5) {
      d.ahead0 = !was;
      said = { name: d.name, past: was };
    }
  }
  return said;
}

// ===== 进度 =====
export const rows = (events) => events.filter(isElite);
/** 拿下：有对手的要第一，独自爬山的要银牌。 */
export function taken(p, e) {
  const f = p.finishes[e.id];
  return !!f && (e.rivals.length ? f.place === 1 : f.medal >= 2);
}
export const count = (p, events, grade) => rows(events).filter((e) => (!grade || e.class === grade) && taken(p, e)).length;
/** 结算后对一次：A 级六场、全部十场各发一次。返回这次发了什么。 */
export function settle(p, events) {
  const had = p.career.elite || 0, all = rows(events), a = all.filter((e) => e.class === 'A');
  // 不让空列表、单场入口或重复赛程被当成「全拿下」。
  if (all.length !== Object.keys(book).length || new Set(all.map((e) => e.id)).size !== all.length || !all.every(pageOf)) return null;
  const now = all.every((e) => taken(p, e)) ? 2 : a.every((e) => taken(p, e)) ? 1 : 0;
  if (now <= had) return null;
  p.career.elite = now;
  const money = (now === 2 ? prizes.all : 0) + (had < 1 ? prizes.A : 0);
  reward(p, money, (now === 2 ? 1500 : 0) + (had < 1 ? 600 : 0));
  const prize = { step: now, money, livery: now === 2 ? prizes.livery : null };
  if (now === 2) {
    addLivery(p, prizes.livery);
    if (addCar(p, prizes.car)) prize.car = prizes.car;
  }
  return prize;
}
