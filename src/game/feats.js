// 成就：一张表、一个记录器、一次结账。
// 达成与否全由存档推算；存档里原来没有的（一串里漂了几次、倒着开了多远）记在 p.feats.n。
// p.feats：got { 编号: 拿到第几档 }；n 记录器的数；last 最近拿到的（新的在前）；fresh 还没在成就页看过的；
//          wait 还没在路上说的；late 老存档补上了几枚（说过就删）；title 戴着哪枚的称号。
// 每秒结一次账，只在自由驾驶时；每步只记车上的几个数，不碰存档里的表。
import locations from '../../docs/data/landmarks.json' with { type: 'json' };
import content from '../generated/events.js';
import { cars, isTwoWheel } from '../drivetrain.js';
import { entryGrade, PARTS } from '../drive/parts.js';
import { project } from '../world/projection.js';
import { on, tell } from './bus.js';
import { arrived } from './arrive.js';
import { regions, second, stampCount, won } from './career.js';
import { rows as eliteRows, taken } from './elite.js';
import { lead } from './locals.js';
import { addLivery } from './prizes.js';
import { reward } from './progress.js';
import { points as ringPoints } from './ring.js';
import { trips } from './trips.js';
import { place, scoreOf } from './week.js';

// ===== 数字都在这里 =====
/** 三档各给多少 [克朗, 经验]；单枚的分 easy、hard。有称号或涂装的少给钱。 */
export const PAY = { tier: [[1000, 80], [3000, 200], [8000, 500]], easy: [2000, 150], hard: [5000, 400] };
/** 限速（公里/时）、碰一下多重才算、侧滑多大算打滑。路程都是公里。 */
const LIMIT = 90, TOUCH = 0.12, SLIDE = 0.2;
const HOTDOG = project(64.1484, -21.9382);

export const groups = [['road', '上路'], ['race', '竞速'], ['skill', '车技'], ['view', '风景'], ['car', '车库'], ['folk', '岛民'], ['lore', '传说']];
const sights = locations.filter((s) => s.kind === 'sight'), springs = locations.filter((s) => s.kind === 'hotspring').map((s) => ({ id: s.id, at: project(s.lat, s.lon) }));
const shotSpots = sights.map((s) => ({ id: s.id, at: project(s.lat, s.lon), from: project(s.camera.lat, s.camera.lon), reach: Math.max(400, Math.min(1500, s.size.width_m)) }));
const falls = ['seljalandsfoss', 'skogafoss', 'gullfoss', 'svartifoss', 'hengifoss', 'dettifoss', 'godafoss', 'kirkjufellsfoss'];
const relics = locations.filter((s) => s.kind === 'relic').map((s) => s.id);
const shows = content.events.filter((e) => e.special && 'DCB'.includes(e.class)).map((e) => e.id);
const elite = eliteRows(content.events);
/** 拥有半数、全部；赢过八分之三、四分之三。扩充车单后，老档已拿到的档次照旧。 */
const fleet = Object.keys(cars).length;
const garage = [5, Math.ceil(fleet / 2), fleet];
const winners = [3, Math.ceil(fleet * 3 / 8), Math.ceil(fleet * 3 / 4)];

const sum = (list) => list.reduce((a, b) => a + b, 0);
const seen = (ids) => (p) => ids.filter((id) => p.discoveries.includes(id)).length;
const flag = (key) => (p) => +!!p.feats.n[key];
const count = (key) => (p) => p.feats.n[key] || 0;
const size = (key) => (p) => (p.feats.n[key] || []).length;
const stars = (p) => sum(Object.values(p.best).map((b) => b.stars || 0));
const farthest = (p) => Math.max(0, ...Object.entries(p.best).filter(([id]) => id.startsWith('jump-')).map(([, b]) => b.score || 0));
const golds = (p) => Object.values(p.finishes).filter((f) => f.medal === 3).length;
const oldest = (p) => Math.max(0, ...Object.values(p.feats.n.cars || {}));
const lit = (p) => sum(Object.values(p.mastery).map((b) => b.got?.length || 0));
const beaten = (p) => regions.filter((r) => p.career.duels?.[r.id]?.w > 0).length;
const fitted = (setup, key) => !!setup[key] || (setup.parts?.[key] || []).some((v) => v > 0);
const kitted = (p) => Math.max(0, ...p.owned.map((id) => Object.keys(PARTS).filter((k) => fitted(p.setup[id] || {}, k)).length));
const raised = (p) => +p.owned.some((id) => cars[id] && 'DCBAS'.indexOf(entryGrade(id, p.setup[id])) > 'DCBAS'.indexOf(cars[id].grade));
const bits = (m = 0) => { let n = 0; while (m) { n += m & 1; m >>= 1; } return n; };
const trip = (medal) => (p) => trips.filter((t) => p.trips[t.id] && p.trips[t.id].medal >= medal).length;
const season = (p) => Object.values(p.feats.n.season || {}).filter((km) => km >= 10).length;

// how：条件，{n} 换成这一档的数。say：拿到以后才看得到的一句。steps：每档的数；now(p, 第几档) 现在是多少。
// title 称号、coat 涂装，给最后一档。hint：隐藏的，没拿到时只给这一句。when：数据里有才显示。
const row = (group, id, name, how, say, steps, now, more = {}) => ({ id: group + '-' + id, group, name, how, say, steps, now, ...more });
export const feats = [
  row('road', 'km', '上路', '累计开 {n} 公里', '一号公路绕一圈大约一千三百公里。', [50, 800, 3000], (p) => p.km, { unit: '公里', title: '长路' }),
  row('road', 'book', '道路志', '把 {n} 条有名字的路走完', '每条路都有名字，名字多半念不出来。', [1, 12, 60], (p) => p.roads.length, { unit: '条', coat: 'f-basalt' }),
  row('road', 'off', '离开柏油', '在路外开 {n} 公里', '游戏里才行。真去了，请留在路上。', [10, 60, 250], (p) => p.offKm, { unit: '公里' }),
  row('road', 'ford', '过河', '涉水 {n} 次', '下水前先看看有多宽。', [3, 25, 100], (p) => p.water, { unit: '次' }),
  row('road', 'high', '往里走', '在高地公路上开 {n} 公里', '里头没有加油站。', [5, 60, 200], count('high'), { unit: '公里' }),
  row('road', 'trip', '慢慢开', ['跑完 1 条公路之旅', '八条公路之旅都跑完', '八条公路之旅都拿金牌'], '目的地还是那个目的地，路上多了点事。', [1, 8, 8], (p, i) => trip(i === 2 ? 3 : 0)(p), { unit: '条', title: '领路的' }),
  row('road', 'ring', '绕回来了', '沿一号公路绕岛一圈，回到出发的地方', '走了一千多公里，还在原地。', [ringPoints.length], (p) => (p.certificate ? ringPoints.length : Math.min(ringPoints.length - 1, bits(p.ring?.mask))), { unit: '站', hard: true, title: '绕过一圈', coat: 'f-ring' }),
  row('road', 'legal', '守法公民', '在柏油公路上攒 10 公里，中间一次也不超过 90', '冰岛公路限速九十。没人信你在开赛车游戏。', [10], count('legal'), { unit: '公里', hard: true, title: '守法公民' }),
  row('road', 'snow', '冬天别去', '冬天在高地公路上开 5 公里', '每年冬天，高地的路都是关的。', [5], count('snow'), { unit: '公里', hard: true }),
  row('road', 'back', '倒着也行', '不停地倒着开 500 米', '后视镜里的冰岛一样好看。', [500], count('back'), { unit: '米', title: '倒着开的' }),

  row('race', 'win', '冠军', '赢下 {n} 场', '领奖台不用排队。', [1, 15, 60], (p) => p.won, { unit: '场' }),
  row('race', 'runs', '老车手', '跑完 {n} 场', '跑到后来，弯都认识你。', [5, 48, 150], (p) => p.races, { unit: '场' }),
  row('race', 'gold', '金牌', '{n} 场不同的赛事拿金牌', '家里快没地方挂了。', [3, 20, 48], golds, { unit: '块', title: '金牌大户', coat: 'f-flag' }),
  row('race', 'run', '连胜', '连着赢 {n} 场', '见好就收？没听说过。', [3, 6, 12], count('streak'), { unit: '场' }),
  row('race', 'hard', '不用让', '困难难度下赢 {n} 场有对手的赛事', '他们没让，你也没客气。', [1, 10, 30], count('hard'), { unit: '场', title: '不用让' }),
  row('race', 'show', '奇景', '跑完 {n} 场奇景赛', '飞机、熔岩、落日、马、沙尘、极光。', [1, 3, 6], (p) => shows.filter((id) => p.finishes[id]).length, { unit: '场' }),
  row('race', 'elite', '快车道', '拿下 {n} 场名路赛事', '贵有贵的道理。', [1, Math.max(2, Math.ceil(elite.length / 2)), Math.max(3, elite.length)], (p) => elite.filter((e) => taken(p, e)).length, { unit: '场', when: () => elite.length > 2, title: '快车道' }),
  row('race', 'clean', '一漆不掉', '困难难度下全程什么都没碰，拿第一', '还车的时候，押金全退。', [1], flag('clean'), { hard: true, title: '一漆不掉', coat: 'f-lava' }),
  row('race', 'small', '小个子', '开 Jimny 赢一场 B 级以上的赛事', '它自己也没想到。', [1], flag('small'), { hard: true, title: '小个子' }),
  row('race', 'van', '货到付款', '开 Hiace 赢一场 C 级以上的赛事', '后面还装着货。', [1], flag('van'), { hard: true, title: '送货的' }),
  row('race', 'last', '倒数第一', '半程还垫底，最后拿第一', '前半程看风景，后半程办正事。', [1], flag('last'), { hard: true, title: '后来居上' }),
  row('race', 'nose', '半个车头', '领先不到半秒拿第一', '再来一次你也未必敢。', [1], flag('nose'), { hard: true }),
  row('race', 'rain', '雨战', '下雨时赢一场', '雨是横着下的，伞没有用。', [1], flag('rain')),

  row('skill', 'chain', '一口气', '一串连段到 {n} 分', '中间一口气都没换。', [800, 4000, 12000], (p) => p.topChain, { unit: '分', title: '停不下来' }),
  row('skill', 'star', '满天星', '路边挑战攒 {n} 颗星', '星星大多在路边，不在天上。', [10, 90, 360], stars, { unit: '颗', title: '满天星' }),
  row('skill', 'jump', '四轮离地', '飞起来 {n} 次，离地半秒才算', '落地的时候，记得吸口气。', [5, 40, 150], (p) => p.jumps, { unit: '次' }),
  row('skill', 'far', '飞远一点', '在飞跃点飞出 {n} 米', '海鹦看了看你，没说话。', [9, 20, 45], farthest, { unit: '米' }),
  row('skill', 'top', '踩到底', '开到 {n} 公里时速', '羊在你后面，已经是一个点了。', [130, 190, 260], count('top'), { unit: '公里/时' }),
  row('skill', 'drift', '横着走', '一串里漂移 {n} 次', '车头朝着山，人朝着海。', [5, 12, 25], count('drift'), { unit: '次' }),
  row('skill', 'mix', '样样都来', '一串里凑齐 {n} 种动作', '漂移、飞跃、擦身、贴尾，一勺烩。', [3, 5, 7], count('mix'), { unit: '种' }),
  row('skill', 'near', '擦肩而过', '贴着车擦过去 {n} 次', '对面的司机记住你了。', [10, 100, 400], (p) => p.near, { unit: '次' }),
  row('skill', 'ice', '冰上芭蕾', '冬天一串里漂移 8 次', '四个轮子，一个都不听话。', [8], count('ice'), { unit: '次', hard: true }),

  row('view', 'sight', '明信片', '收 {n} 张明信片', '寄给谁好呢。', [5, 20, 40], seen(sights.map((s) => s.id)), { unit: '张', title: '寄信的人' }),
  row('view', 'spring', '泡汤', '找到 {n} 处温泉', '先冲澡，再下水。这是规矩。', [3, 10, 20], seen(springs.map((s) => s.id)), { unit: '处' }),
  row('view', 'shot', '停车拍照', '给 {n} 处景点和车合影', '后备厢里全是照片。', [1, 10, 30], size('shots'), { unit: '处' }),
  row('view', 'aurora', '极光之下', '在极光下开 {n} 公里', '关了大灯看，更好看。你别真关。', [5, 40, 150], (p) => p.auroraKm, { unit: '公里', title: '追光的人', coat: 'f-aurora' }),
  row('view', 'dance', '绿灯行', '冲线时，天上有极光', '满天都是绿灯，没理由减速。', [1], flag('dance')),
  row('view', 'sun', '日出日落', '同一天里，在路上看到日出和日落', '冬天最容易，太阳四个小时就下班。', [1], flag('sun'), { hard: true }),
  row('view', 'night', '不睡觉的太阳', '夏天开过零点，太阳还没落', '窗帘在这儿是个大生意。', [1], flag('night')),
  row('view', 'four', '四季', '春夏秋冬各开 10 公里', '有时候一天就能过完四季。', [4], season, { unit: '季', hard: true }),
  row('view', 'falls', '八道水', '把八座瀑布看全', '衣服到现在还没干。', [8], seen(falls), { unit: '座', hard: true }),
  row('view', 'bath', '雪中汤', '冬天把车停在温泉边，坐一会儿', '头发结冰了，水里的你不想起来。', [1], flag('bath')),
  row('view', 'sand', '眯着眼', '沙尘里开 3 公里', '车洗了，又没完全洗。', [3], count('sand'), { unit: '公里' }),

  row('car', 'own', '钥匙', '车库里有 {n} 台车', '哪把开哪台来着。', garage, (p) => p.owned.length, { unit: '台', title: '全套钥匙' }),
  row('car', 'relic', '荒原遗车', '找到 {n} 处遗车', '有的还能开，有的只剩车漆。', [1, Math.ceil(relics.length / 2), relics.length], seen(relics), { unit: '处' }),
  row('car', 'old', '老伙计', '一台车陪你开 {n} 公里', '座椅已经是你的形状了。', [100, 400, 1200], oldest, { unit: '公里', title: '念旧的' }),
  row('car', 'all', '谁都能赢', '用 {n} 台不同的车赢过比赛', '不是车的问题。也不是你的问题。', winners, size('winners'), { unit: '台' }),
  row('car', 'lit', '熟能生巧', '点亮 {n} 格天赋', '它现在知道你要干什么。', [1, 12, 40], lit, { unit: '格' }),
  row('car', 'coat', '衣柜', '攒 {n} 套独有涂装', '车比人会穿。', [2, 8, 20], (p) => p.prizes?.liveries?.length || 0, { unit: '套' }),
  row('car', 'rich', '克朗', '一共挣到 {n} 克朗', '够买不少热狗。', [100000, 1000000, 4000000], (p) => p.earned, { unit: '克朗' }),
  row('car', 'kit', '从头到脚', '一台车六样都改过', '原厂的只剩钥匙扣。', [6], kitted, { unit: '样', hard: true }),
  row('car', 'up', '跨级', '把一台车改到高一级', '名片得重印了。', [1], raised),
  row('car', 'broke', '花光了', '买完车，兜里不到 5,000 克朗', '油还是满的，先开着。', [1], flag('broke')),

  row('folk', 'camp', '八方营火', '开张 {n} 个营地', '到哪儿都有人给你留灯。', [1, 4, 8], (p) => p.camps.length, { unit: '个' }),
  row('folk', 'stamp', '护照', '盖 {n} 枚章', '边检看了都羡慕。', [1, 4, 8], stampCount, { unit: '枚' }),
  row('folk', 'last', '终章', '跑完环岛终章', '八个区，一口气。', [1], (p) => +p.stamps.includes('finale'), { hard: true, title: '环岛的人' }),
  row('folk', 'cold', '第二圈', '盖 {n} 枚冬天的章', '同一条路，雪底下又是一条。', [1, 4, 8], (p) => second(p).length, { unit: '枚', title: '过冬的人' }),
  row('folk', 'duel', '都认识', '赢过 {n} 位当地人', '整座岛也没多少人，迟早都认识。', [1, 4, 8], beaten, { unit: '位', title: '岛上的人', coat: 'f-knit' }),
  row('folk', 'day', '天天见', '每天的小事，连着做 {n} 天', '比闹钟准。', [3, 7, 30], count('days'), { unit: '天', title: '天天见' }),
  row('folk', 'week', '这一周', '一周里拿到 {n} 分', '周四晚上八点，又是新的一周。', [50, 80, 100], count('week'), { unit: '分' }),
  row('folk', 'cup', '周冠军', '本周三场连赛，总分第一', '奖杯放一周，下周还得再来。', [1], flag('cup'), { hard: true }),
  row('folk', 'roam', '路上的事', '做成 {n} 次路遇', '本来是要去哪儿来着？', [1, 10, 40], count('roam'), { unit: '次', when: (p) => count('roam')(p) > 0, title: '爱管闲事' }),
  row('folk', 'kinds', '什么都遇上', '做成 {n} 种不同的路遇', '一条路，每次都不一样。', [2, 4, 5], size('kinds'), { unit: '种', when: (p) => count('roam')(p) > 0 }),

  row('lore', 'forest', '站起来', '在树林里停下', '在冰岛的森林里迷路了怎么办？站起来。', [1], flag('forest'), { hint: '在冰岛的森林里迷了路，怎么办？', title: '站起来的人' }),
  row('lore', 'cat', '圣诞猫', '冬天给车换身新漆', '传说有只大猫，专找圣诞前没添新衣服的人。', [1], flag('cat'), { hint: '下雪了。没添新衣服的，小心一只猫。' }),
  row('lore', 'elf', '借过', '在熔岩地上开 2 公里，一块石头都没碰', '有人信石头里住着精灵。修路都绕着走。', [2], count('elf'), { hint: '有些石头里住着人家，路过轻一点。', hard: true, title: '精灵的朋友' }),
  row('lore', 'pane', '窗景天气', '坐在车里看出去，坏天气里开 3 公里', '冰岛话里真有这个词：隔着窗好看，出门不行的天气。', [3], count('pane'), { hint: '有一种天气，只适合隔着玻璃看。' }),
  row('lore', 'five', '再等五分钟', '八分钟里碰上四种天气', '不喜欢现在的天气？再等五分钟。', [1], flag('five'), { hint: '不喜欢现在的天气？' }),
  row('lore', 'rent', '押金没了', '开两驱车上 F 路', 'F 路只准四驱车走。租车公司正在找你。', [1], flag('rent'), { hint: '租车合同上，有一条你没看。', title: '押金没了' }),
  row('lore', 'fine', '总会有办法', '比赛里翻了车或者被拖回路上，还是拿了第一', '冰岛人的口头禅，翻过来就是这句。', [1], flag('fine'), { hint: '出了岔子别慌，岛上的人有句口头禅。', hard: true, title: '总会有办法' }),
  row('lore', 'dog', '全都加', '在雷克雅未克老港口的热狗摊边停下', '1937 年就在这儿了。点单只要三个字：全都加。', [1], flag('dog'), { hint: '首都老港口边上，有个小摊总在排队。' }),
  row('lore', 'tolt', '一滴不洒', '砂石路上 50 公里时速以上，连着 3 公里不打滑、不离地、不磕碰', '冰岛马有种步子叫托特，骑手端着满杯也不洒。', [3], count('tolt'), { hint: '有匹马走得稳，端着满杯也不洒。', hard: true, title: '一滴不洒' }),
];
export const featOf = Object.fromEntries(feats.map((f) => [f.id, f]));
/** 旧徽章按名字换算：[成就, 至少算第几档]。大多数本来就能从存档算出来，这里保证拿过的不会没了。 */
const legacy = {
  上路: ['road-km', 1], 百公里: ['road-km', 1], 长途旅人: ['road-km', 2], 横贯全岛: ['road-km', 3], 初次涉水: ['road-ford', 1], 河床常客: ['road-ford', 1],
  极光之下: ['view-aurora', 1], 荒原车辙: ['road-off', 1], 远离柏油: ['road-off', 2], 四轮离地: ['skill-jump', 1], 飞跃山脊: ['skill-jump', 1],
  擦肩而过: ['skill-near', 1], 连续漂移: ['skill-chain', 1], 掌控节奏: ['skill-chain', 2], 冲线: ['race-win', 1], 十场胜利: ['race-win', 1], 老车手: ['race-runs', 2],
  第一桶金: ['car-rich', 1], 百万克朗: ['car-rich', 2], 三日路书: ['folk-day', 1], 出营: ['folk-camp', 1], 八方营火: ['folk-camp', 3], 收藏家: ['car-own', 2], 全车库: ['car-own', 3],
  筑路人: ['road-book', 1], 道路志: ['road-book', 3], 环岛一周: ['road-ring', 1], 满天星: ['skill-star', 2], 南岸风景: ['view-sight', 1], 四十封明信片: ['view-sight', 3],
};

// ===== 查 =====
export const tierOf = (p, f) => p.feats?.got?.[f.id] || 0;
export const done = (p, f) => tierOf(p, f) >= f.steps.length;
/** 单枚的算金的；分档的一二三是铜银金。 */
export const metal = (f, tier) => (f.steps.length === 1 ? 3 : tier);
export const visible = (p, f) => !f.when || tierOf(p, f) > 0 || f.when(p);
/** 没拿到的隐藏成就，除了那句暗示什么都不能给界面。 */
export const secret = (p, f) => !!f.hint && !tierOf(p, f);
const num = (n) => Math.round(n).toLocaleString('en-US').replace(/,/g, '\u00a0');
export const howOf = (f, i) => (Array.isArray(f.how) ? f.how[i] : f.how.replace('{n}', num(f.steps[i])));
/** 下一档走到哪了：{ i 第几档, have, want, k 0–1 }。全拿到时停在最后一档。 */
export function toward(p, f) {
  const i = Math.min(tierOf(p, f), f.steps.length - 1), want = f.steps[i], raw = f.now(p, i) || 0;
  const have = done(p, f) ? Math.max(want, raw) : Math.min(want, raw);
  return { i, have, want, k: want ? Math.min(1, have / want) : 0 };
}
/** 快拿到的：看得见、动了一半以上的，按差多少排。 */
export const close = (p, n = 6, from = 0.4) =>
  feats.filter((f) => visible(p, f) && !done(p, f) && !secret(p, f)).map((f) => ({ f, k: toward(p, f).k })).filter((v) => v.k >= from && v.k < 1).sort((a, b) => b.k - a.k).slice(0, n).map((v) => v.f);
/** 一共几档、拿了几档；隐藏的也算在内。 */
export function tally(p, group = null) {
  const list = feats.filter((f) => (!group || f.group === group) && visible(p, f));
  return { got: list.filter((f) => tierOf(p, f)).length, all: list.length, full: list.filter((f) => done(p, f)).length };
}
/** 第 i 档给什么。 */
export function prizeOf(f, i) {
  const last = i === f.steps.length - 1, [money, xp] = f.steps.length > 1 ? PAY.tier[i] : PAY[f.hard ? 'hard' : 'easy'];
  return { money: money, xp, title: last ? f.title || '' : '', coat: last ? f.coat || '' : '' };
}
/** 隆重的那种：给称号或涂装的。 */
export const grand = (f, tier) => { const v = prizeOf(f, tier - 1); return !!(v.title || v.coat); };
export const titles = feats.filter((f) => f.title);
export const hasTitle = (p, f) => !!f?.title && done(p, f);
export const titleOf = (p) => (hasTitle(p, featOf[p.feats?.title]) ? featOf[p.feats.title].title : '');
export function wearTitle(p, id) {
  if (id && !hasTitle(p, featOf[id])) return false;
  p.feats.title = id || '';
  return true;
}
export const coatFrom = (id) => feats.find((f) => f.coat === id);

// ===== 结账 =====
function grant(p, f, tier) {
  p.feats.got[f.id] = tier;
  const v = prizeOf(f, tier - 1);
  reward(p, v.money, v.xp);
  if (v.coat) addLivery(p, v.coat);
  return v;
}
/** 把够了的都发掉，返回 [{ f, tier, money }]。一枚一次跨两档，合成一条。 */
function settle(p) {
  const out = [];
  derive(p);
  for (const f of feats) {
    if (!visible(p, f)) continue;
    let tier = tierOf(p, f), money = 0;
    const from = tier;
    while (tier < f.steps.length && f.now(p, tier) >= f.steps[tier]) money += grant(p, f, ++tier).money;
    if (tier > from) out.push({ f, tier, money });
  }
  return out;
}
/** 别处存档里会变回去的数，记最高的一次。 */
function derive(p) {
  const n = p.feats.n;
  n.days = Math.max(n.days || 0, p.streak || 0);
  if (p.week) n.week = Math.max(n.week || 0, ...[p.week.done, ...Object.values(p.week.log || {}).map((v) => v[0])].map((v) => scoreOf(v || 0)));
  if (!n.cup && p.week?.main?.every(Boolean) && place(p.week) === 1) n.cup = 1;
}
const keep = (p, list) => (p.feats.last = [...new Set([...list.map((v) => v.f.id), ...p.feats.last])].slice(0, 12));
/** 存档进来先走这里：补齐字段；没有成就记录的老存档静静补上，只记个总数。 */
export function open(p) {
  const s = p.feats || (p.feats = {}), old = !s.got;
  s.got ||= {};
  s.n ||= {};
  s.last ||= [];
  s.fresh ||= [];
  s.wait ||= [];
  if (!old) return 0;
  for (const name of p.badges || []) {
    const [id, tier] = legacy[name] || [];
    while (id && tierOf(p, featOf[id]) < tier) grant(p, featOf[id], tierOf(p, featOf[id]) + 1);
  }
  // 奖励会让钱和经验再往上走，查到不再变为止。
  while (settle(p).length);
  const all = Object.keys(s.got);
  s.late = all.length;
  keep(p, all.map((id) => ({ f: featOf[id] })));
  return s.late;
}
/** 每秒一次。新拿到的排进 wait，等路上说。 */
export function check(p) {
  if (!p.feats?.got) return open(p), [];
  const list = settle(p), s = p.feats;
  if (!list.length) return list;
  keep(p, list);
  for (const v of list) {
    if (!s.fresh.includes(v.f.id)) s.fresh.push(v.f.id);
    const had = s.wait.find((w) => w.id === v.f.id);
    if (had) Object.assign(had, { tier: v.tier, money: had.money + v.money });
    else s.wait.push({ id: v.f.id, tier: v.tier, money: v.money });
    tell('feat', { p, id: v.f.id, tier: v.tier, item: v.f });
  }
  return list;
}
/** 取走要说的：{ items: [{ f, tier }], money, big }，隆重的排前面。没有返回空。 */
export function speech(p) {
  const s = p.feats;
  if (!s?.wait?.length) return null;
  const items = s.wait.map((w) => ({ f: featOf[w.id], tier: w.tier })).filter((w) => w.f), money = sum(s.wait.map((w) => w.money));
  s.wait = [];
  items.sort((a, b) => grand(b.f, b.tier) - grand(a.f, a.tier) || metal(b.f, b.tier) - metal(a.f, a.tier));
  return items.length ? { items, money, big: grand(items[0].f, items[0].tier) } : null;
}
export const looked = (p) => (p.feats.fresh = []);

// ===== 记录 =====
/**
 * world 是记录器看外面的窗口，测试里换成假的：
 *   car()、season()、weather()、hour()、sun() 太阳高度、curtain() 极光、rain()、sand()、wind()、flakes()、
 *   view() 镜头、forest(x, y)、sites 旅程使用的景点和温泉停车圈。
 */
export function recorder(world) {
  let p = null, last = null, clock = 0, race = null, touches = [], half = 0, saved = 0, day = null, skies = [], purse = null, still = 0;
  const peak = { slip: 0, air: false, hit: false, back: 0 };
  // 地理坐标与原摄影机位仍然有效，导航带去的路肩、干岸也与发现判定一致。
  const parking = new Map(world.sites?.filter((s) => s.rings).map((s) => [s.id, s]));
  const atStop = (id, x, y) => {
    const s = parking.get(id);
    return !!s && arrived(s, x, y);
  };
  let was = null;
  const best = (key, v) => { const n = p.feats.n; if (v > (n[key] || 0)) n[key] = v; };
  const mark = (key) => { p.feats.n[key] = 1; };
  const wipe = () => { peak.slip = 0; peak.air = peak.hit = false; };

  /** 每个物理步：只看车上的几个数。 */
  function step(dt, progress, r = null) {
    if (p !== progress) enter(progress);
    const car = world.car(), hit = car.impact > TOUCH;
    peak.slip = Math.max(peak.slip, car.slip || 0);
    peak.air ||= !!car.air;
    peak.hit ||= hit;
    if (r !== race) { race = r; touches = []; half = saved = 0; was = null; }
    if (r?.phase === 'running') racing(car, r, hit);
    // 倒车：一停、一往前就从头算。
    if (car.speed < -0.5) { peak.back -= car.speed * dt; if (peak.back > (p.feats.n.back || 0)) p.feats.n.back = Math.min(500, peak.back); } else peak.back = 0;
    if ((clock += dt) < 1) return false;
    second(car, clock);
    clock = 0;
    wipe();
    return true;
  }
  /** 比赛里：碰过没有、半程第几、有没有被拖回来。倒带倒回去的不算。 */
  function racing(car, r, hit) {
    while (touches.length && touches[touches.length - 1] > r.elapsed) touches.pop();
    if (saved > r.elapsed) saved = 0;
    if (hit && !was?.hit) touches.push(r.elapsed);
    const progress = r.course.progress, mid = r.course.length / 2;
    if (progress < mid) half = 0;
    else if (!half) half = r.rank;
    if (was && r.elapsed >= was.t && (car.righted > was.righted || Math.hypot(car.x - was.x, car.y - was.y) > 12)) saved = r.elapsed;
    was ||= {};
    was.t = r.elapsed; was.hit = hit; was.righted = car.righted || 0; was.x = car.x; was.y = car.y;
  }
  // 传送不继承上一段倒车里程、停车时长或瞬时车速。不清比赛中已记录的碰撞。
  function resetPosition() {
    wipe();
    clock = still = peak.back = 0;
    last = null;
  }
  function enter(progress) {
    p = progress;
    open(p);
    resetPosition();
    race = was = day = null;
    touches = []; skies = []; half = saved = 0;
    purse = { cars: p.owned.length, money: p.money };
  }
  const zero = (key) => { const f = featOf[key], n = p.feats.n, name = key.split('-')[1]; if (!done(p, f)) n[name] = 0; };
  /** 每秒一次。 */
  function second(car, dt) {
    const n = p.feats.n, season = world.season(), v = Math.abs(car.speed) * 3.6, same = last && last.id === car.id && car.km >= last.km, km = same ? Math.min(0.12, car.km - last.km) : 0;
    const edge = car.hit?.s.edge, attr = edge?.attr, live = !race || race.phase === 'running';
    const add = (key, by = km) => { n[key] = Math.round(((n[key] || 0) + by) * 1e4) / 1e4; };
    if (live && km) {
      (n.cars ||= {})[car.id] = Math.round(((n.cars[car.id] || 0) + km) * 1e4) / 1e4;
      (n.season ||= {})[season] = Math.min(10, Math.round(((n.season[season] || 0) + km) * 1e4) / 1e4);
      // 两秒都这么快才算，落地弹一下的不算。
      if (same) best('top', Math.floor(Math.min(v, last.v)));
      if (edge?.highland) { add('high'); if (season === 'winter') add('snow'); }
      if (/^F/.test(attr?.[0] || '') && isTwoWheel(car.id)) mark('rent');
      if (world.sand() > 0.5) add('sand');
      if (world.view() === 'cockpit' && (world.wind() > 0.8 || world.sand() > 0.5 || world.flakes() > 0.5 || world.rain() > 0.6)) add('pane');
      // 守法：有编号的柏油路，超过就从头来；停车、等羊都不算违章。
      if (!done(p, featOf['road-legal'])) {
        if (v > LIMIT + 1 && !race) zero('road-legal');
        else if (!race && attr?.[0] && !attr[2] && v > 30) add('legal');
      }
      if (!done(p, featOf['lore-elf'])) {
        if (peak.hit) zero('lore-elf');
        else if (!car.hit && car.surface === 4) add('elf');
      }
      if (!done(p, featOf['lore-tolt'])) {
        if (peak.hit || peak.air || (attr?.[2] && peak.slip > SLIDE)) zero('lore-tolt');
        else if (attr?.[2] && v >= 50) add('tolt');
      }
    }
    // 停着的时候。
    still = !race && v < 1 ? still + dt : 0;
    if (!race && still >= 3 && still < 3 + dt * 1.5) {
      const near = ([x, y], r) => Math.hypot(car.x - x, car.y - y) < r;
      if (season === 'winter' && springs.some((s) => near(s.at, 60) || atStop(s.id, car.x, car.y))) mark('bath');
      if (near(HOTDOG, 90)) mark('dog');
      if (world.forest(car.x, car.y)) mark('forest');
    }
    if (!race) {
      sky(dt, season, v);
      shop(car, season);
    }
    last = { id: car.id, km: car.km, v };
  }
  /** 天色：日出日落、零点、换天气。拨过时间就从头看。 */
  function sky(dt, season, v) {
    const hour = world.hour(), up = world.sun() > 0, step = day ? (hour - day.hour + 24) % 24 : 0;
    if (!day || step > 0.2 || day.season !== season) day = { hour, up, season, at: 0, rise: -99, set: -99 };
    else {
      day.at += step;
      if (up && !day.up) day.rise = day.at;
      if (!up && day.up) day.set = day.at;
      if (Math.abs(day.rise - day.set) < 24 && day.rise >= 0 && day.set >= 0) mark('sun');
      if (season === 'summer' && up && hour < day.hour && v > 20) mark('night');
      day.hour = hour;
      day.up = up;
    }
    const now = world.weather();
    for (const s of skies) s.age += dt;
    skies = skies.filter((s) => s.age < 480 && s.name !== now);
    skies.push({ name: now, age: 0 });
    if (skies.length >= 4) mark('five');
  }
  /** 回到路上时，看看在车库里做了什么。 */
  function shop(car, season) {
    const s = p.setup[car.id] || {}, coat = [s.color ?? '', s.finish || 0, s.stripe || 0].join(), coats = (p.feats.n.coats ||= {});
    if (season === 'winter' && coats[car.id] !== undefined && coats[car.id] !== coat) mark('cat');
    coats[car.id] = coat;
    if (p.owned.length > purse.cars && purse.money - p.money > 9000 && p.money < 5000) mark('broke');
    purse.cars = p.owned.length;
    purse.money = p.money;
  }

  const offs = [
    on('race', ({ p: q, race: r, car }) => {
      if (q !== p) enter(q);
      const n = p.feats.n, win = won(r), first = r.success && r.rank === 1 && r.ai.length > 0;
      // 没有对手的计时赛跑完了、没到银牌，不算赢也不算断。
      if (win) n.run = (n.run || 0) + 1;
      else if (!r.success || r.ai.length) n.run = 0;
      best('streak', n.run || 0);
      if (r.success && world.curtain() > 0.2) mark('dance');
      if (!win) return;
      const own = r === race, at = 'DCBAS'.indexOf(r.event.class);
      if (r.hard) n.hard = (n.hard || 0) + 1;
      if (!(n.winners ||= []).includes(car)) n.winners.push(car);
      if (car === 'D' && at >= 2) mark('small');
      if (car === 'camper' && at >= 1) mark('van');
      if (world.rain() > 0.3) mark('rain');
      if (own && saved) mark('fine');
      if (!first) return;
      if (own && r.hard && !touches.length) mark('clean');
      if (own && r.ai.length >= 3 && half === r.fieldSize) mark('last');
      if (Math.min(...r.ai.map((d) => lead(r, d))) < 0.5) mark('nose');
    }),
    on('chain', ({ p: q, kinds }) => {
      if (q !== p) enter(q);
      best('drift', kinds.漂移 || 0);
      best('mix', Object.keys(kinds).length);
      if (world.season() === 'winter') best('ice', Math.min(8, kinds.漂移 || 0));
    }),
    on('photo', ({ p: q, x, y }) => {
      if (q !== p) enter(q);
      const n = p.feats.n;
      for (const s of shotSpots) {
        if (n.shots?.includes(s.id)) continue;
        const near = [s.at, s.from].some(([a, b]) => Math.hypot(a - x, b - y) < s.reach);
        if (near || atStop(s.id, x, y)) (n.shots ||= []).push(s.id);
      }
    }),
    on('roam', ({ p: q, kind, success }) => {
      if (q !== p) enter(q);
      const n = p.feats.n;
      if (!success) return;
      n.roam = (n.roam || 0) + 1;
      if (kind && !(n.kinds ||= []).includes(kind)) n.kinds.push(kind);
    }),
  ];
  return { step, enter, resetPosition, stop: () => offs.forEach((off) => off()) };
}
