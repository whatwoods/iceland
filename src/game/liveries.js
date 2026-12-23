// 独有涂装：每周 80 分那份和转盘里出。配色、漆面、条纹都用车库那套下标。
import { ART } from '../coat-art.js';
import { freeColors } from '../drivetrain.js';

// color 见 drivetrain.js 的 colors；finish 0 金属 1 珠光 2 哑光；stripe 0 没有，1、2 居中双条（窄、宽），3 居中单条，4–6 同样三种、偏在一侧，7 往后是整车的图案（coat-art.js）。
const row = (id, name, color, finish, stripe) => ({ id, name, color, finish, stripe });
export const liveries = [
  // 每周的：四季各四套，十六周轮一遍。
  row('w-midnight', '午夜太阳', 17, 1, 2),
  row('w-lupin', '鲁冰花', 15, 1, 1),
  row('w-moss', '苔原', 21, 2, 2),
  row('w-puffin', '海鹦', 14, 0, 5),
  row('w-sunset', '落日', 14, 1, 1),
  row('w-frost', '初霜', 13, 2, 1),
  row('w-herd', '赶羊人', 21, 0, 4),
  row('w-berry', '野莓', 18, 1, 2),
  row('w-aurora', '极光', 12, 1, 2),
  row('w-blueice', '蓝冰', 13, 1, 5),
  row('w-blizzard', '暴雪', 20, 2, 4),
  row('w-longnight', '长夜', 16, 1, 1),
  row('w-thaw', '融雪', 20, 1, 1),
  row('w-lagoon', '冰河湖', 13, 0, 2),
  row('w-lighthouse', '灯塔', 19, 0, 1),
  row('w-newgrass', '新草', 12, 0, 1),
  // 转盘的。
  row('s-lava', '熔岩', 14, 2, 1),
  row('s-sulphur', '硫磺', 17, 2, 1),
  row('s-geyser', '间歇泉', 20, 0, 2),
  row('s-ferry', '渡轮', 16, 0, 4),
  row('s-redroof', '红屋顶', 18, 0, 1),
  row('s-trawler', '拖网船', 16, 2, 5),
  row('s-rescue', '山地救援', 14, 0, 2),
  row('s-spring', '温泉', 19, 1, 2),
  row('s-sweater', '羊毛衫', 21, 1, 1),
  row('s-tongue', '冰舌', 13, 2, 4),
  row('s-storm', '风暴', 15, 2, 2),
  row('s-post', '老邮差', 18, 2, 4),
  row('s-north', '北风', 12, 2, 4),
  row('s-ring', '环线', 17, 0, 1),
  // 名路十场全拿下的（elite.js）。
  row('e-tenroads', '十条名路', 16, 1, 3),
  // 成就给的（feats.js 的 coat）：整车一幅画，图案在 coat-art.js。color 只管界面的强调色。
  row('f-ring', '一号公路', 23, 2, ART.road),
  row('f-aurora', '追光', 12, 1, ART.aurora),
  row('f-lava', '裂隙', 14, 2, ART.rift),
  row('f-basalt', '玄武岩', 22, 2, ART.basalt),
  row('f-knit', '毛衣花', 24, 2, ART.knit),
  row('f-flag', '冲线', 25, 1, ART.flag),
];
export const liveryOf = (id) => liveries.find((l) => l.id === id);
/** 第 i 周挂的那套；season 是 0–3。 */
export const weekLivery = (i) => liveries[(((i % 4) + 4) % 4) * 4 + (((Math.floor(i / 4) % 4) + 4) % 4)];
export const wheelLiveries = liveries.filter((l) => l.id.startsWith('s-'));
export const wearing = (setup, l) => !!setup && setup.color === l.color && (setup.finish || 0) === l.finish && (setup.stripe || 0) === l.stripe;
