// 程序生成的地标建筑的碰撞盒，并进房屋占地：车和镜头都撞得到。
// 局部坐标同模型：x 沿正面，z 朝向；[x, z, 宽, 进深]。
import { sites } from './landmarks.js';

const boxes = {
  glaumbaer: [[0, -7.5, 39, 15], [-29, -2, 8.5, 6.5], [31, -9, 8, 13], [31, -1.2, 2.6, 2.6]],
  stykkisholmskirkja: [[0, -1, 22, 28], [0, -21, 20, 12], [0, 19, 22, 12]],
  husavikurkirkja: [[0, -2, 9.8, 21], [0, -3, 17, 8], [0, 9.6, 5, 5]],
  'husavik-harbour': [-2, -1, 0, 1, 2].map((i) => [i * 19 + Math.sin(i * 5.1) * 3, Math.sin(i * 2.8) * 7 - 14, 11 + (i & 1) * 4, 11]),
};

const rows = sites.filter((s) => boxes[s.id]).flatMap((s) =>
  boxes[s.id].map(([u, v, w, d]) => [
    s.x + s.cs * u + s.sn * v, s.y + s.sn * u - s.cs * v, w / 0.92, d / 0.92, Math.atan2(s.sn, s.cs),
  ]));

export const siteBoxes = (x, y, r) => rows.filter((b) => Math.abs(b[0] - x) < r && Math.abs(b[1] - y) < r);
