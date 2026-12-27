// 收藏册实拍机位。相机和取景点为相对景点的 ISN93 米数，东、北、离地高；
// 拍摄时先反投影，再把真北与网格北的收敛角加回去。保留地图原坐标和发现半径。
import { project, unproject, convergence } from '../src/world/projection.js';
export const compositions = {
  // 西南 · 清晨到黄昏
  'keflavik-airport': { from: [-152,161,6], aim: [-56,3], mm: 32, pitch: 1.4, time: 20.1 },
  hallgrimskirkja: { time: 19.6, mm:22 },
  reykjanesviti: { gps:[63.8144,-22.7067,37.4,11], time: 17.65, season:'autumn', mm:60 },
  harpa: { gps:[64.14957029,-21.9333382,17.45,4.8], mm:20, pitch:10.35, time:.5, season:'winter' },
  // 从西南岸越过低雾，避开背后两层木屋的屋檐，右侧留给远山。
  'svartsengi-geothermal-lagoon': { from: [-64,-48,9], aim: [36,10], mm: 30, pitch: -5.4, time: 14.1, season:'winter' },
  almannagja: { season: 'autumn', time: 10.3 },
  // 大间歇泉休眠中，向南拍相隔约 126 米的 Strokkur，离地高按硅华台地计。
  geysir: { from: [-109,-154,3.8], aim: [-57,-110], mm: 24, pitch: 13.1, time: 10.7, seconds:25.12 },
  // 从观景步道上方越过护栏，让两级瀑唇都露出来。
  gullfoss: { from:[-81,79.5,5.6], aim:[23,4], mm:23, pitch:-11.2, time:16.5 },
  // 沿北缘偏西取景，绕开近处草坡，让两侧火山壁完整围住湖水。
  kerid: { from:[-59,100,12], aim:[4,10], mm:22, pitch:-15, time:16.8 },
  // 南岸
  seljalandsfoss: { time: 21.5 },
  skogafoss: { time: 13.9, mm:55 },
  reynisfjara: { from:[257,-201,3.8], aim:[328,-119], mm:26, pitch:2.8, time:14.5, weather:'wind' },
  reynisdrangar: { from:[-485,210,8], aim:[-309,124], mm:28, pitch:6, time:19.1, season:'autumn' },
  // 岬角内侧斜看拱门时，外海高礁会堵住拱腹。稍向西偏，留出拱内水道。
  dyrholaey: { from:[-198,212,72], aim:[-5,-4], mm:40, pitch:-8.5, time:20.65 },
  'solheimasandur-dc3': { from:[-20,20,1.45], aim:[0,0], mm:40, pitch:1.6, time:17, weather:'cloudy', season:'autumn' },
  vikurfjara: { gps:[63.4130519,-19.0113937,221,3.8], mm:34, pitch:-4.2, time:20.4 },
  jokulsarlon: { time:12.7, season:'spring', mm:38 },
  'diamond-beach': { time: 7.25, season:'spring', mm:26 },
  skaftafell: { from:[-1463,-2670,231], aim:[325,130], mm:47, time:9.7, pitch:-4.4 },
  svartifoss: { time: 13.6 },
  // 在上游崖沿朝东南看，近岸从左下角入画，避开下游山脊对河道的遮挡。
  fjadrargljufur: { from:[-102.5,231.7,52.7], aim:[-26.8,71.1], mm:25, pitch:-24, time:17.75 },
  vestrahorn: { time: 10.7 },
  hvannadalshnukur: { time: 18.45, mm:96 },
  // 东岸 · 米湖 · 北部
  'eskifjordur-harbour': { from:[-99,-148,9.7], aim:[-24,-53], mm:36, pitch:-1.25, time:19.6 },
  'oxi-pass': { from:[-113,182,54], aim:[-12,-67], mm:27, pitch:-12, time:18.1, season:'autumn' },
  seydisfjardarkirkja: { from:[29,-19.9,2.1], aim:[-1,1], mm:30, pitch:8.7, time: 10.15 },
  hengifoss: { from:[115,-205,14], aim:[-6,3], time:13.9, mm:32, pitch:9.7 },
  dettifoss: { from:[-113,147,13], aim:[10,20], mm:32, pitch:-4, time:17.45 },
  // 以两股主瀑之间的石墩为中轴，潭里两组礁石落在画面下方两侧。
  godafoss: { from:[42,17,10], aim:[-8.4,-7.1], mm:24, pitch:-6, time:9.1 },
  akureyrarkirkja: { gps:[65.68052494,-18.09010205,206.3,2.7], mm:25, pitch:10.1, time:12.8, season:'winter' },
  skutustadagigar: { from:[-326,-142,172], aim:[-114,33], mm:26, pitch:-27, time: 18.65 },
  // 近景是东 600746、北 573408 的泥池。让山脚三道白汽沿斜坡向右排开。
  hverir: { from:[-85,162,6], aim:[-154,241], mm:25, pitch:-3, time:9.8 },
  'husavik-harbour': { time: 19.7, season:'summer' },
  // 西部 · 内陆
  kirkjufell: { from:[632,-1508,9], aim:[0,0], mm:38, time: 9.1, pitch: 6.2 },
  kirkjufellsfoss: { from:[-3,-25,2.05], aim:[0,1], mm:22, pitch:-2, time: 20.65 },
  budakirkja: { time:15, season:'winter' },
  gatklettur: { from:[-24,24,3.5], aim:[-.7,-.2], mm:23, time:18.6, pitch:-8.5 },
  // 越过营地，从 Laugahraun 黑曜岩带向西南留出整段彩色山脊。
  landmannalaugar: { from:[1120,660,54], aim:[-115,86], mm:47, pitch:2, time:10.3 },
  'kjalvegur-ford': { from:[-38,6,3.4], aim:[3,1], mm:32, time:12.3, pitch:-2.3, weather:'wind' },
  herdubreid: { mm:49, time: 8.5, season:'spring' },
};

export function compose(s, preset=compositions[s.id]) {
  const c={...s.camera};
  const {from,aim,time,pitch,mm,season,weather,seconds}=preset;
  const [x,y]=project(s.lat,s.lon);
  if(from) {
    [c.lat,c.lon]=unproject(x+from[0],y+from[1]);
    c.height_m=from[2];
    c.heading_deg=(Math.atan2(aim[0]-from[0],aim[1]-from[1])*180/Math.PI+convergence(c.lon)+360)%360;
  }
  if(preset.gps) [c.lat,c.lon,c.heading_deg,c.height_m]=preset.gps;
  if(mm!=null)c.focal_mm=mm;
  if(time!=null)c.hour=time;
  if(pitch!=null)c.pitch_deg=pitch;
  return {camera:c, season:season??'summer',weather:weather??'clear',seconds:seconds??48};
}
