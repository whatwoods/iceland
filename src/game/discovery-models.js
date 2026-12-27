import records from '../../docs/data/landmarks.json' with { type: 'json' };
import { project, convergence } from '../world/projection.js';
import { addCar } from './progress.js';

// 资料里的地名坐标保留。桑德维克挪到能导航的沙丘，三处放到附近干地，韦斯图尔谷离开路肩。
// 米，向东、向北。搜寻圈、发现判定和遗车模型共用同一个点。
const clearings = {
  'relic-sandvik': [455, 230],
  'relic-mulagljufur': [154, -58],
  'relic-saenautasel': [74, -138],
  'relic-kalfshamarsvik': [204, 68],
  'relic-vesturdalur': [-12, -85],
};
export function landmarkPosition(s) {
  const at = project(s.lat, s.lon), move = clearings[s.id];
  return move ? [at[0] + move[0], at[1] + move[1]] : at;
}

// 键和涂装配色都沿用老存档，地标表调序也不能串车。六处能捡到整车，另外六处只送涂装。
export const relicRewards = new Map([
  ['relic-selatangar', { car: 'box' }],
  ['relic-sandvik', { car: 'camper' }],
  ['relic-botnsdalur', { car: 'coupe' }],
  ['relic-hjorleifshofdi', { car: 'classic' }],
  ['relic-hvalnes', { car: 'giulia', livery: 'D', shade: 4 }],
  ['relic-mulagljufur', { car: 'duster', livery: 'C', shade: 5 }],
  ['relic-saenautasel', { livery: 'pickup', shade: 0 }],
  ['relic-kalfshamarsvik', { livery: 'open', shade: 1 }],
  ['relic-vesturdalur', { livery: 'awd', shade: 2 }],
  ['relic-ytri-tunga', { livery: 'B', shade: 3 }],
  ['relic-djupalonssandur', { livery: 'gt', shade: 4 }],
  ['relic-thjorsardalur', { livery: 'buggy', shade: 5 }],
]);
export const relicModels = new Map(Array.from(relicRewards, ([id, r]) => [id, r.car || r.livery]));
const vintage = new Map();
for (const { livery, shade } of relicRewards.values())
  if (livery) vintage.set(livery, { finish: 2, stripe: 1 + shade, color: 4 + shade });
export const vintagePaint = (id) => vintage.get(id);
export function claimRelic(p, site) {
  const gift = relicRewards.get(site);
  if (!gift) return;
  const { car, livery } = gift;
  if (car) addCar(p, car);
  if (livery && !p.liveries.includes(livery)) {
    p.liveries.push(livery);
    // 老档和新发现都保留玩家已喷的漆、调校和改件。
    const setup = p.setup[livery] || {};
    if (p.owned.includes(livery) && setup.color == null && !setup.finish && !setup.stripe && setup.vintage == null)
      p.setup[livery] = { ...setup, ...vintagePaint(livery), vintage: 1 };
  }
  return gift;
}
export const springs = records
  .filter((s) => s.kind === 'hotspring')
  .map((s) => {
    const [x, y] = project(s.lat, s.lon);
    const angle = Math.PI - ((s.facing_deg - convergence(s.lon)) * Math.PI) / 180;
    return { x, y, r: Math.max(2, s.size.width_m * 0.5), cs: Math.cos(angle), sn: Math.sin(angle) };
  });
