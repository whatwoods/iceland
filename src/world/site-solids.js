// 地标建筑的碰撞盒，并进房屋占地：车和镜头都撞得到。
// 局部坐标同模型：x 沿正面，z 朝向；[x, z, 宽, 进深, 可选转角, 随模型提交的构件]。
import { terminalBoxes } from './airport-terminal.js';
import { harpaWall, harpaLamps } from './harpa-quay.js';
import { sites } from './landmarks.js';

import { storeBoxes } from './harbours.js';
// 哈帕伸向接送车道的东翼随幕墙折转。带角度的窄盒向内收，给车道让出空间。
const harpaFaces = [5, 6, 7].map(i => {
  const [x, z] = harpaWall[i], [u, v] = harpaWall[i + 1];
  const dx = u - x, dz = v - z, w = Math.hypot(dx, dz);
  return [(x + u) / 2 - .38 * dz / w, (z + v) / 2 + .38 * dx / w, w, .76, -Math.atan2(dz, dx)];
});
const boxes = {
  hallgrimskirkja: [
    [0, -20, 19.5, 45], [0, 1.5, 55.6, 7], [0, 6, 48.6, 2.2], [0, 7.5, 38.8, 2],
    [0, 9.3, 29.4, 2.4], [0, 11, 19.2, 2], [0, 13.5, 10, 3.2], [-5, 42, 4.6, 4],
  ],
  akureyrarkirkja: [
    [0, -6, 19, 28], [0, 7.2, 20.5, .9], [0, 10.2, 18.7, 5.7],
    [0, 32, 9.6, 38], [.52, 60.25, 8.46, 18.5],
    // 阶边花圃的石砌端面，西侧那段在长屋之前收口。
    [-5.18, 53.92, 1.95, .26, 0, true], [6.07, 69.67, 1.95, .26, 0, true],
  ],
  budakirkja: [[0, -1.3, 6.2, 12.6]],
  seydisfjardarkirkja: [[0, -2.5, 9.2, 17.6], [0, 7.4, 4, 2.6]],
  vikurkirkja: [[0, -2.7, 9.6, 18], [0, 7.6, 4, 2.6]],
  'solheimasandur-dc3': [[0, -0.5, 18, 4.4]],
  reykjanesviti: [[0, 0, 9.4, 9.4]],
  harpa: [
    [-3, -2, 98, 46], [26, 27.5, 44, 13], [20, -32, 44, 14], [-20, 23.5, 50, 5],
    [-18, 26.65, 26.5, 2.1], ...harpaFaces,
    ...harpaLamps.flatMap(([x, z, side]) => [[x, z, .26, .21, 0, true], [x + side * 1.41, z, .83, 3.76, 0, true]]),
  ],
  'keflavik-airport': terminalBoxes,
  'eskifjordur-harbour': storeBoxes('eskifjordur-harbour'),
  'husavik-harbour': storeBoxes('husavik-harbour'),
  glaumbaer: [[0, -7.5, 39, 15], [-29, -2, 8.5, 6.5], [31, -9, 8, 13], [31, -1.2, 2.6, 2.6]],
  stykkisholmskirkja: [[0, -1, 22, 28], [0, -21, 20, 12], [0, 19, 22, 12]],
  husavikurkirkja: [[0, -2, 9.8, 21], [0, -3, 17, 8], [0, 9.6, 5, 5]],
};

export const siteRows = sites.filter((s) => boxes[s.id]).flatMap((s) =>
  boxes[s.id].map(([u, v, w, d, angle = 0, fixture]) => [
    s.x + s.cs * u + s.sn * v, s.y + s.sn * u - s.cs * v, w / 0.92, d / 0.92, Math.atan2(s.sn, s.cs) + angle, s.id, fixture,
  ]));

export const siteBoxes = (x, y, r) => siteRows.filter((b) => Math.abs(b[0] - x) < r && Math.abs(b[1] - y) < r);
