import { geyser } from './geyser.js';
import { hverir } from './hverir.js';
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
float ventRange(vec2 xy){
 float nearest=1.e5;
 ${vents.map(([x, y, r]) => `nearest=min(nearest,length((xy-vec2(${x}.,${y}.))*vec2(.78,1.13))/${r.toFixed(1)});`).join('\n')}
 return nearest;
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
