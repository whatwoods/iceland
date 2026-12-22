// 地标建筑的碰撞盒，并进房屋占地：车和镜头都撞得到。
// 局部坐标同模型：x 沿正面，z 朝向；[x, z, 宽, 进深]。
import { sites } from './landmarks.js';

const sheds = [-2, -1, 0, 1, 2].map((i) => [i * 19 + Math.sin(i * 5.1) * 3, Math.sin(i * 2.8) * 7 - 14, 11 + (i & 1) * 4, 11]);
const boxes = {
  hallgrimskirkja: [[0, -20, 19, 46], [0, 1.5, 55, 7], [0, 7, 36, 6], [0, 11, 14, 4], [-5, 44, 5, 3]],
  akureyrarkirkja: [[0, -6, 19, 28], [0, 10, 20.8, 6]],
  budakirkja: [[0, -1.3, 6.2, 12.6]],
  seydisfjardarkirkja: [[0, -2.5, 9.2, 17.6], [0, 7.4, 4, 2.6]],
  vikurkirkja: [[0, -2.7, 9.6, 18], [0, 7.6, 4, 2.6]],
  'solheimasandur-dc3': [[0, -0.5, 18, 4.4]],
  reykjanesviti: [[0, 0, 9.4, 9.4]],
  harpa: [[-3, -2, 98, 46], [26, 30, 44, 18], [20, -32, 44, 14], [-20, 23, 50, 5]],
  'keflavik-airport': [[0, -11, 260, 48], [-23, 15.5, 202, 6]],
  'eskifjordur-harbour': sheds.map(([x, z, w, d]) => [x, z - 5, w, d]),
  'husavik-harbour': sheds,
  glaumbaer: [[0, -7.5, 39, 15], [-29, -2, 8.5, 6.5], [31, -9, 8, 13], [31, -1.2, 2.6, 2.6]],
  stykkisholmskirkja: [[0, -1, 22, 28], [0, -21, 20, 12], [0, 19, 22, 12]],
  husavikurkirkja: [[0, -2, 9.8, 21], [0, -3, 17, 8], [0, 9.6, 5, 5]],
};

export const siteRows = sites.filter((s) => boxes[s.id]).flatMap((s) =>
  boxes[s.id].map(([u, v, w, d]) => [
    s.x + s.cs * u + s.sn * v, s.y + s.sn * u - s.cs * v, w / 0.92, d / 0.92, Math.atan2(s.sn, s.cs), s.id,
  ]));

export const siteBoxes = (x, y, r) => siteRows.filter((b) => Math.abs(b[0] - x) < r && Math.abs(b[1] - y) < r);
