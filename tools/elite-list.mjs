// 名路十场的路线：经过哪些点、取哪一段（米）。node tools/m3-content.mjs --elite 照这份划路线、定奖牌，追加进赛事表。
// at：[纬度, 经度, 路号]，或 [纬度, 经度, 街名, 朝向]（双向分开的街按朝向挑哪一侧）。cut：从哪到哪。
// pace：对手直道车速，m/s；bend：过弯比建议车速快几成。两个数照物理驾驶员（tools/drive/race.mjs）的用时定。
export const list = [
  { id: 'elite-01', type: 'road', name: '管道尽头公路赛', region: 'golden', class: 'A', season: 'summer', weather: 'clear', hour: 21.2,
    at: [[64.13, -21.75, '435'], [64.108, -21.255, '435']], cut: [10300, 21830], pace: 59, bend: 1.07 },
  { id: 'elite-02', type: 'duel', name: '湖之路追车', region: 'snaefellsnes', class: 'A', season: 'autumn', weather: 'clear', hour: 17.4, rule: 'catch',
    at: [[64.86, -22.85, '56'], [64.99, -22.85, '56']], cut: [200, 11300], pace: 52, bend: 1.0 },
  { id: 'elite-03', type: 'road', name: '静音海岸同款赛', region: 'southeast', class: 'A', season: 'spring', weather: 'clear', hour: 7.1,
    at: [[64.38, -14.75, '1'], [64.41, -14.52, '1'], [64.55, -14.45, '1']], cut: [13500, 24600], pace: 55, bend: 1.04 },
  { id: 'elite-04', type: 'duel', name: '云下教堂下山对决', region: 'eastfjords', class: 'A', season: 'summer', weather: 'cloudy', hour: 9, cloud: [390, 500],
    at: [[65.27, -14.36, '93'], [65.262, -14.02, '93']], cut: [12300, 24000], pace: 54, bend: 1.05 },
  { id: 'elite-05', type: 'road', name: '午夜悬崖淘汰赛', region: 'north', class: 'A', season: 'summer', weather: 'clear', hour: 23, rule: 'out',
    at: [[65.99, -19.30, '76'], [66.14, -18.96, '76']], cut: [28200, 40400], pace: 54, bend: 1.02 },
  { id: 'elite-06', type: 'expedition', name: '寒谷砂石混战', region: 'highlands', class: 'A', season: 'summer', weather: 'clear', hour: 14.5,
    at: [[64.35, -21.02, '550'], [64.62, -20.86, '550']], cut: [10000, 17900], pace: 37, bend: 0.93 },
  { id: 'elite-07', type: 'circuit', name: '雨夜首都淘汰赛', region: 'capital', class: 'S', season: 'autumn', weather: 'rain', hour: 18.7, rule: 'out', laps: 2,
    at: [[64.1473, -21.9230, 'Sæbraut', 129], [64.1471, -21.9004, 'Sæbraut', 88], [64.1446, -21.8925, 'Kringlumýrarbraut', 183], [64.1391, -21.8935, 'Kringlumýrarbraut', 194], [64.1340, -21.9038, 'Miklabraut', 291], [64.1359, -21.9159, 'Miklabraut', 287], [64.1359, -21.9298, 'Hringbraut', 278], [64.1410, -21.9388, 'Sóleyjargata', 343], [64.1471, -21.9364, 'Lækjargata', 38], [64.1473, -21.9230, 'Sæbraut', 129]], pace: 51, bend: 0.98 },
  { id: 'elite-08', type: 'road', name: '南岸直线极速赛', region: 'south', class: 'S', season: 'summer', weather: 'wind', hour: 4.2,
    at: [[63.43, -18.95, '1'], [63.53, -18.45, '1']], cut: [3800, 19400], pace: 60, bend: 1.08 },
  { id: 'elite-09', type: 'rally', name: '海利斯荒原登山', region: 'eastfjords', class: 'S', season: 'autumn', weather: 'cloudy', hour: 13,
    at: [[65.62, -14.40, '917'], [65.76, -14.62, '917']], cut: [9900, 16500], pace: 40, bend: 1.1 },
  { id: 'elite-10', type: 'duel', name: '冰川脚下最后发车', region: 'southeast', class: 'S', season: 'summer', weather: 'clear', hour: 21.3, rule: 'catch',
    at: [[63.98, -16.92, '1'], [63.90, -16.60, '1'], [64.045, -16.18, '1']], cut: [9800, 25800], pace: 59, bend: 1.08 },
];
