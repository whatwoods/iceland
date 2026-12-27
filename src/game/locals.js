// 八位当地人：平时上场开什么车、赛后说什么、和你的交手记录。名字和行当在 career.js 的 regions。
// 记录在 p.career.duels[区]：w 你赢几回，l 输几回，run 连胜（负数是连输），said 每种话说过几次。
// 台词一句不超过二十个字；{w}、{l} 换成交手记录。
import { bounds } from './race.js';
import { cars } from '../drivetrain.js';
import { on } from './bus.js';
import { byId, capitalOf, stamped, won } from './career.js';

// ===== 数字都在这里 =====
/** 当地人没输给过你，就紧挨着你前面发车，照那一位的配速开（和普通玩家差不多）；输过一回以后排头位，比同场最快的再快这么多。 */
export const EDGE = 0.01;
/** 差几秒以内算险胜，几秒以上算大胜。拿金牌那样的速度，一场大约能领先三四十秒。 */
export const CLOSE = 2, FAR = 20;

// 平时开的车：一台通吃，或者按赛事级别换。
export const drives = {
  capital: 'C',
  golden: 'open',
  south: 'pickup',
  southeast: { D: 'box', C: 'B', B: 'B' },
  eastfjords: 'awd',
  north: { D: 'camper', C: 'box', B: 'box' },
  snaefellsnes: 'coupe',
  highlands: 'box',
};
// 越野穿越只有四台车。玩家正好开同一款时，当地人换固定的备用车。
const reserves = { capital: 'delta', south: 'duster', southeast: 'duster', eastfjords: 'a45', north: 'duster', snaefellsnes: 'duster', highlands: 'duster' };
export function driveOf(id, grade, avoid) {
  // 斯奈山的 240Z 跑公路，穿越赛另开砂石胎的 Stratos。
  const usual = avoid && id === 'snaefellsnes' ? 'stratos' : typeof drives[id] === 'string' ? drives[id] : drives[id][grade];
  return avoid && avoid === usual && reserves[id] ? reserves[id] : usual;
}

// first 头一回见 [赢了, 输了]；close 险胜；win 赢；big 大胜；lose 输；streak 连输；rewind 倒带赢；
// stamped 盖过章以后赢；miss 计时的压轴没过；winter 第二圈压轴赛前、finale 终章路上：lead 你领先，trail 你落后，even 平手。
export const lines = {
  capital: {
    first: ['跑得不赖。我平时开拖车的。', '头一趟嘛。车坏了找我，输了别找。'],
    close: ['再长半个车身，就是我先到了。', '差这么点，拖车绳都量不出来。'],
    win: ['行，你先到，我认。', '今天这趟，油钱算我的。'],
    big: ['我还以为你抄了近道。', '等我到的时候，你引擎都凉了。'],
    lose: ['开拖车的也会踩油门。', '没事，车还能走就不用叫我。'],
    streak: ['又是我先到，不收你拖车费。', '今天没活儿，再陪你跑一趟。', '连着几回了，歇会儿再来？'],
    rewind: ['刚才那一下，我就当没看见。', '那段你跑了两遍，我只跑一遍。'],
    stamped: ['章都盖了，还来陪我练车。', '有空常来，机场这边我熟。'],
    miss: ['熔岩不等人，换条线再来。', '人没事就行，车我来拖。'],
    winter: { lead: '{w} 比 {l} 你领先，雪天我来追。', trail: '{w} 比 {l} 你落后，雪天我也不让。', even: '打平了，今天雪地里分个高下。' },
    finale: { lead: '{w} 比 {l}，最后一段我不会让。', trail: '前面输我 {l} 回，这段扳回来？', even: '平手，到大教堂见分晓。' },
  },
  golden: {
    first: ['种番茄的输你一回，记住我了。', '没想到吧，种番茄的也跑得快。'],
    close: ['就差一片番茄叶子。', '再给我五十米，结果两说。'],
    win: ['你赢。回头来温室挑两个番茄。', '输了，我回去浇水。'],
    big: ['你都到了，我这边还没熟呢。', '跑这么快，番茄要被你吹歪。'],
    lose: ['番茄要慢慢长，车不用。', '顶篷一开，人就想踩到底。'],
    streak: ['又是我。番茄都替你着急。', '再输下去，我得送你一筐。'],
    rewind: ['重来的那一下，番茄可做不到。', '倒回去再赢，也算你会种。'],
    stamped: ['番茄卖得好，我又买了台 MX-5。', '湖边那趟之后，我天天练。'],
    winter: { lead: '你 {w} 比 {l} 领先，雪天我可不怕。', trail: '我 {l} 比 {w}，温室都没这么暖。', even: '一人一半，今天雪里挑个大的。' },
    finale: { lead: '你赢过我 {w} 回，回礼来了。', trail: '我赢过你 {l} 回，今天也想赢。', even: '咱俩打平，今天总得熟一个。' },
  },
  south: {
    first: ['头回在地上输，感觉挺新鲜。', '今天没开飞机，让你看清楚点。'],
    close: ['就差半个翼展。', '你再晚一口气，先落地的是我。'],
    win: ['你先落地，我认。', '收到，这趟你快。'],
    big: ['你那叫开车？我管那叫起飞。', '我还在进近，你都停好了。'],
    lose: ['先落地了，你慢慢来。', '从天上看，弯都是直的。'],
    streak: ['又是我先落地，跑道留给你。', '连着几趟了，要不换我带你飞？'],
    rewind: ['复飞一次再落地，也算到了。', '我要是能这么倒，省多少油。'],
    stamped: ['那回你在地上追上我，我还记着。', '皮卡给了你，这台是新提的。'],
    winter: { lead: '你 {w} 比 {l} 领先，雪天我照飞。', trail: '我 {l} 比 {w} 领先，雪天也不返航。', even: '平手。雪天能见度低，看好了。' },
    finale: { lead: '{w} 比 {l} 你领先，这段我先走。', trail: '你输我 {l} 回了，这段追上来。', even: '打平了，这段当最后一趟航班。' },
  },
  southeast: {
    first: ['头回一起走，你比冰快多了。', '带路的，习惯走前头。'],
    close: ['差一步。冰上差一步就够了。', '就一步，绳子都没绷紧。'],
    win: ['你先到，那我跟着你的脚印。', '行，今天你带路。'],
    big: ['你走太快，我的绳子放完了。', '等等后头的人，向导都这么说。'],
    lose: ['不急，冰也是慢慢走到海边的。', '跟着我的车辙走，丢不了。'],
    streak: ['又走我后头，那就当跟团吧。', '再来，我今天不带别的团。'],
    rewind: ['冰上踩空一回，可退不回来。', '退一步再走，向导也这么干。'],
    stamped: ['章盖过了，还肯来陪我走。', '那天的太阳，你赶上了。'],
    miss: ['慢了一点，海边的光不等人。', '今天光不够，明天再赶。'],
    winter: { lead: '{w} 比 {l} 你领先，雪上你也先走。', trail: '你 {w} 比 {l} 落后，雪上跟紧点。', even: '平手。雪把脚印盖了，重新走。' },
    finale: { lead: '你赢过我 {w} 回，今天我带路。', trail: '你跟过我 {l} 回，这回试试超过。', even: '走成平手了，冰都没这么准。' },
  },
  eastfjords: {
    first: ['船上可没人超过我，记住你了。', '船没开，人先到了。记住这台车。'],
    close: ['就差一个缆绳头。', '差点就是我先靠岸。'],
    win: ['你先靠岸，我替你系缆。', '行，这趟你掌舵。'],
    big: ['你都靠岸了，我还没出港。', '隔这么远，得拉汽笛喊你。'],
    lose: ['船等人，我不等。', '慢点好，慢点不晕船。'],
    streak: ['又晚一班，下一班还是我。', '你再晚，我就收跳板了。'],
    rewind: ['船可倒不回去，你这车行。', '退潮再进港，也算进港。'],
    stamped: ['22B 又攒了一台，专门等你。', '山口那趟，我写进航海日志了。'],
    winter: { lead: '{w} 比 {l} 你领先，雪天山口见。', trail: '我 {l} 比 {w} 领先，雪天照常发船。', even: '平手，今天雪里定谁掌舵。' },
    finale: { lead: '你 {w} 比 {l}，我特地早开一班。', trail: '你误过 {l} 班了，这班赶上。', even: '不分先后，这一班定输赢。' },
  },
  north: {
    first: ['我还没睡醒，你就赢了。', '闭着眼也认得路，别见怪。'],
    close: ['一眨眼的事。', '就差那么一闪。'],
    win: ['你比光走得早。', '你先。我看会儿天。'],
    big: ['太快了，快门都没按上。', '我刚支好三脚架，你早到了。'],
    lose: ['我赶时间，天上有约。', '夜路走多了，手熟。'],
    streak: ['又是我。你也睡会儿再来。', '不说话了，再跑一趟。'],
    rewind: ['光过去了可叫不回来，你能。', '那一段，我当曝光废了。'],
    stamped: ['那晚的光，我洗成照片了。', '跟你跑过，晚上更睡不着。'],
    miss: ['光还没攒够，再等等。', '今晚不算，明晚还有。'],
    winter: { lead: '你赢过 {w} 回，雪夜再来。', trail: '我赢过 {l} 回，雪夜更熟。', even: '平手。雪夜里没人看见，跑吧。' },
    finale: { lead: '{w} 比 {l} 你领先，我特地没睡。', trail: '我赢过你 {l} 回，今天还醒着。', even: '平手。白天也能比一次。' },
  },
  snaefellsnes: {
    first: ['头一回来？门开着，你先进。', '看门的也会赶路，头回见吧。'],
    close: ['就差一道门槛。', '手都搭上门了，还是晚半步。'],
    win: ['你先到，蜡烛归你点。', '好，门给你留着。'],
    big: ['你到得早，椅子随便坐。', '我还在半路，就听见你停车了。'],
    lose: ['我先进门了，你把门带上。', '年纪大的车，认得路。'],
    streak: ['又是我先到，灯给你留着。', '坐下歇歇，长椅空着。'],
    rewind: ['回头再来，门里不问。', '刚才那下，我替你保密。'],
    stamped: ['送你的那台，别放着落灰。', '章盖了也常来，门没锁。'],
    winter: { lead: '你 {w} 比 {l}，雪天我给你开门。', trail: '我 {l} 比 {w}，雪天门还是我先进。', even: '平手。雪地上的车辙会作证。' },
    finale: { lead: '你赢我 {w} 回，我都记在本子上。', trail: '你输我 {l} 回，本子上还有空页。', even: '本子上打平，今天添一笔。' },
  },
  highlands: {
    first: ['头回见你。最好别在出警时见。', '救援队的，到得早，别往心里去。'],
    close: ['差几秒。几秒有时候挺要紧。', '再晚几秒，就是我先报到。'],
    win: ['你先到，我报平安。', '收到，你在前，我断后。'],
    big: ['跑这么远，对讲机都没声了。', '看不见你，我差点出动去找。'],
    lose: ['出警习惯了，停不下来。', '我先到，先把热茶倒上。'],
    streak: ['又是我等你，茶都续两回了。', '人到了就好，不催你。'],
    rewind: ['能重来的路，我见得不多。', '刚才那一下，我没写进报告。'],
    stamped: ['那场沙暴之后，我放心你了。', '你出门，我不用守着电台了。'],
    miss: ['人回来就行，沙子拍一拍。', '沙暴还会有，车先洗洗。'],
    winter: { lead: '你 {w} 比 {l}，雪天不用我去救吧。', trail: '我 {l} 比 {w}，雪天我更熟。', even: '平手。雪天出门，先报个到。' },
    finale: { lead: '你 {w} 比 {l} 领先，这回我不断后。', trail: '你 {w} 比 {l} 落后，我在前头等。', even: '平手，这趟不算出警，放开跑。' },
  },
};

// ===== 上场 =====
/** 压轴（夏天和冬天）、终章的一段：对手本来就是当地人，只补名字。 */
const hosted = (e) => !!(e.leg || e.winter || capitalOf(e));
/** 给对手安上名字。普通赛事里换进当地人，本周连赛不来。 */
export function seat(race, p, plan = null) {
  const e = race.event, id = e.region, host = byId[id], n = race.ai.length;
  if (!n || !host || plan?.tag || e.elite) return null;
  if (hosted(e)) {
    race.ai[0].name = host.host;
    return race.ai[0];
  }
  const model = driveOf(id, e.class, e.type === 'cross' ? race.auto.model : null);
  // 第一场只给原来就开这台车的对手安名字，别的都不动。
  const beaten = !!p.career?.duels?.[id]?.w;
  const at = e.intro ? race.ai.findIndex((d) => d.model === model) : beaten ? 0 : race.ai.reduce((best, d, i) => (d.meters > race.auto.meters ? i : best), 0);
  const d = race.ai[at];
  if (!d) return null;
  d.name = host.host;
  if (e.intro) return d;
  // 同场已经有这台车，就和它对调，免得两台一样。
  const twin = race.ai.find((o) => o !== d && o.model === model);
  // 当地人越级来跑时，尽量让同级车留在场上。比如索拉开 GTI 来，别把同级的 MINI 挤掉。
  const swap = twin || (cars[d.model].grade === e.class && cars[model].grade !== e.class &&
    race.ai.find((o) => cars[o.model].grade === cars[model].grade));
  if (swap) paint(swap, d.model);
  paint(d, model);
  if (beaten) d.factor = race.ai.at(-1).factor * (1 + EDGE);
  return d;
}
function paint(d, model) {
  d.model = model;
  d.pose.bounds = bounds[model];
}
/** 每步看一次：有名字的对手和你换了前后，返回 { name, past }（past：是你超过去）。 */
export function passing(race) {
  const d = race.ai.find((o) => o.name), at = race.course.progress;
  if (!d || d.finish) return null;
  const gap = d.meters - at, back = race.elapsed < (d.seen || 0), was = d.ahead0;
  d.seen = race.elapsed;
  // 刚起步和倒带回来只记位置，不喊。
  if (race.elapsed < 3 || back || was === undefined) {
    d.ahead0 = gap > 0;
    return null;
  }
  if (gap > 5 === was || Math.abs(gap) < 5) return null;
  d.ahead0 = !was;
  return { name: d.name, past: was };
}

// ===== 记录和说话 =====
export const duel = (p, id) => {
  const d = p.career?.duels?.[id];
  return d && d.w + d.l ? d : null;
};
export const score = (p, id) => {
  const d = duel(p, id);
  return d ? '你 ' + d.w + ' : ' + d.l + ' ' + byId[id].host : '';
};
export const fill = (text, d) => text.replaceAll('{w}', d.w).replaceAll('{l}', d.l);
/** 第二圈压轴、终章的一段：提一句以前的胜负。没交过手返回空。 */
export function recall(p, event) {
  const kind = event.leg ? 'finale' : event.winter ? 'winter' : '', d = kind && duel(p, event.region);
  return d ? fill(lines[event.region][kind][d.w > d.l ? 'lead' : d.w < d.l ? 'trail' : 'even'], d) : '';
}
/** 冲线时你比当地人早几秒，晚了是负数。 */
export function lead(race, d) {
  return (d.finish || race.elapsed + (race.course.length - d.meters) / Math.max(8, d.speed)) - race.elapsed;
}
/** 记一回合，返回该说的那句；盖章页自己会说话，那时返回空。 */
export function settle(p, race) {
  const e = race.event, id = e.region, big = hosted(e), d = race.ai.find((o) => o.name);
  if (e.leg || e.elite || (!big && !d)) return '';
  const gap = d ? lead(race, d) : null, win = big ? won(race) : gap > 0;
  const all = p.career.duels || (p.career.duels = {}), had = duel(p, id);
  const book = all[id] || (all[id] = { w: 0, l: 0, run: 0, said: {} });
  const timed = big && race.fieldSize < 2;
  // 计时的压轴场上没有当地人，没过不算输给谁。
  if (win || !timed) {
    book[win ? 'w' : 'l']++;
    book.run = win ? Math.max(0, book.run) + 1 : Math.min(0, book.run) - 1;
  }
  if (race.stamp) return '';
  const say = lines[id], done = stamped(p, id);
  if (!had && !big && !done) return say.first[win ? 0 : 1];
  const kind = !win ? (timed ? 'miss' : book.run < -1 ? 'streak' : 'lose')
    : race.rewound ? 'rewind'
    : done && (timed || book.w % 2) ? 'stamped'
    : gap !== null && gap < CLOSE ? 'close' : gap > FAR ? 'big' : 'win';
  const n = book.said[kind] || 0;
  book.said[kind] = n + 1;
  return say[kind][n % say[kind].length];
}
on('race', ({ p, race }) => {
  const say = settle(p, race);
  if (say) race.say = byId[race.event.region].host + '：' + say;
});
