// 玩法里发生的事从这里广播：生涯、车辆熟练、每周活动各听各的，互不引用。
// race      { p, race, reward, car, first }   比赛结算后（success 为假也发）
// challenge { p, item, stars, old, value, car } 路边挑战出成绩
// chain     { p, points, car, kinds }          一串连段入账
// find      { p, item, kind }                  景点、温泉、遗车、道路调查
// camp      { p, id }                          营地开张
// road      { p, item }                        走完一条命名道路
// trip      { p, trip, seconds, medal, car, money } 公路之旅到终点
// level     { p, level }                       旅人升级，每升一级发一次
// stamp     { p, id }                          护照盖章
// bump      { car, closing, left }              碰到交通车、路遇车辆或比赛对手
// photo     { p, car, x, y }                   拍照模式按下快门
// daily     { p, date, streak, fresh }         今天的小事做完（fresh：不是拨钟回来补的）
// week      { p, name, points, money }         本周活动做成一件（week.js 发，驾驶画面提示用）
// roam      { p, kind, id, region, success, best, car, data } 路遇结束（roam.js 发；没理会的不发）
// feat      { p, id, tier, item }              成就达成一档（feats.js 发）
const heard = new Map();
export function on(kind, fn) {
  if (!heard.has(kind)) heard.set(kind, new Set());
  heard.get(kind).add(fn);
  return () => heard.get(kind).delete(fn);
}
export function tell(kind, data) {
  for (const fn of heard.get(kind) || []) {
    try {
      fn(data);
    } catch (error) {
      console.error(error);
    }
  }
}
