import { convergence, project } from './projection.js';

// OSM 108335182 和 232223769，米制坐标与 Harpa 模型同向。广场南缘紧邻水池。
export const harpaWall = [
  [-59,-22], [-3,-43], [0,-35], [43,-39], [53,17], [49,18], [48,35],
  [3,44], [4,26], [-45,26], [-50,24], [-50,9],
];
export const harpaPlaza = [
  [-38,103], [-60,64], [-77,32], [-95,1], [-84,-4], [-63,29], [-45,26], [4,26],
  [3,44], [48,35], [49,18], [53,17], [61,65], [61,70], [53,72], [6,83], [6,88],
  [-25,95], [-32,99],
];

// 东侧的接送车道（OSM service）从墙脚折返。按外沿和中央岛分开铺石，
// 让车道从头到尾露出自己的路面。近岸和涉水判定仍取整座码头。
// 广场中央两道坡折各留一条共边，避免三角形跨过高处，露出成片三角地皮。
const west = [-63.984375, 56.5], east = [10.3, 56.5], middle = [-12.9, 56.5];
const front = [-12.9, 26], back = [-12.9, 88 + 7 * 18.9 / 31];
export const harpaWalk = [
  [west, ...harpaPlaza.slice(2, 7), front, middle],
  [west, middle, back, ...harpaPlaza.slice(17), ...harpaPlaza.slice(0, 2)],
  [
    front, ...harpaPlaza.slice(7, 12),
    [56,36.7], [37.8,40.3], [25.9,42.75], [18.6,45], [14.4,48], [11.6,52], east, middle,
  ],
  [
    middle, east, [10.25,61], [10.85,65.4], [12.4,69], [15.7,72], [19.1,73.5],
    [23,74.25], [26,74.35], [31,73.9], [60.8,69.6], ...harpaPlaza.slice(14, 17), back,
  ],
];
export const harpaIsland = [
  [57.3,44.15], [39.4,47.8], [28,50.2], [22,51.95], [19.4,54.1], [17.95,57.5],
  [17.95,61], [18.7,64], [20,65.7], [23,66.65], [26.5,66.65], [47.1,62.7], [59.8,62],
];

export const harpaLamps = [-1, 1].flatMap(side => [40, 58, 76].map(z => [-18.5 + 15.5 * side, z, side]));
const [cx,cy] = project(64.1504,-21.9328);
const angle = Math.PI - (177-convergence(-21.9328))*Math.PI/180;
const cs = Math.cos(angle), sn = Math.sin(angle);

function inside(x, z, ring) {
  let hits = false;
  for (let i=0, j=ring.length-1; i<ring.length; j=i++) {
    const [a,b] = ring[i], [c,d] = ring[j];
    if ((b>z)!==(d>z) && x < a + (c-a)*(z-b)/(d-b)) hits = !hits;
  }
  return hits;
}
export function onHarpaQuay(x,y) {
  if (x<cx-122 || x>cx+122 || y<cy-122 || y>cy+122) return false;
  const dx=x-cx,dy=y-cy,u=dx*cs+dy*sn,v=dx*sn-dy*cs;
  return inside(u,v,harpaPlaza) || inside(u,v,harpaWall);
}
