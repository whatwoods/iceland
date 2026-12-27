import { geyser } from './geyser.js';
import { hverir, mudPots } from './hverir.js';
import { craters } from './craters.js';
import { rift } from './rift.js';
import { lagoonScene } from './lagoon.js';

const vents = [
  [600737, 573491, 4.2],
  [600689, 573468, 6.2],
  [600610, 573459, 5.1],
  [600771, 573421, 3.8],
  [600818, 573234, 8.4],
  [600843, 573180, 5.1],
  [600713, 573319, 6.4],
];

export const mineralPools = `
// 先比较相对半径的平方，只对最终距离开方。
float mineralRadius2(vec2 p,float radius){return dot(p,p)/(radius*radius);}
float ventRange2(vec2 xy){
 float nearest=1.e7;
 ${vents.map(([x, y, r]) => `nearest=min(nearest,mineralRadius2((xy-vec2(${x}.,${y}.))*vec2(.78,1.13),${r.toFixed(1)}));`).join('\n')}
 return nearest;
}
float ventRange(vec2 xy){
 // 矿带最远到喷口半径的三十倍。
 if(any(greaterThan(abs(xy-vec2(600730.,573350.)),vec2(455.,420.))))return 31.;
 return sqrt(ventRange2(xy));
}
// 赭色矿土的分布可延伸数千米，热量只够化开泥塘、喷口和相邻的湿土。
// 用实际盆地和喷口的位置，两档画质与石锥共用。距离以各自的半径计。
float hverirMelt(vec2 xy,float wobble){
 if(winter<.01||any(greaterThan(abs(xy-vec2(600730.,573350.)),vec2(186.,240.))))return 0.;
 float nearest=ventRange2(xy);
 ${mudPots.map(([x, y, r]) => `nearest=min(nearest,mineralRadius2(xy-vec2(${x}.,${y}.),${(r + 1).toFixed(1)}));`).join('\n')}
 nearest=sqrt(nearest);
 float core=1.-smoothstep(1.06,1.72,nearest);
 float apron=1.-smoothstep(1.50,4.55,nearest+2.8*wobble);
 return winter*max(core,apron*mix(.58,.98,smoothstep(-.28,.18,-wobble)));
}`;

export function geothermal(scene, ground, climate) {
  const spout = geyser(scene, ground, climate), field = hverir(scene, ground, climate, vents);
  const rings = craters(scene, ground, climate), walls = rift(scene, ground, climate);
  const lagoon = lagoonScene(scene, ground, climate);
  return (x, y, ox, oy, on) => {
    spout(x, y, ox, oy, on);
    field(x, y, ox, oy, on);
    rings(x, y, ox, oy, on);
    walls(x, y, ox, oy, on);
    lagoon(x, y, ox, oy, on);
  };
}
