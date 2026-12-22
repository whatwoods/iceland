/**
 * A car made from another with only what differs written out: nested objects are
 * merged key by key, anything else (numbers, arrays such as a torque curve) replaced.
 * The base is copied, never changed.
 *
 *   const myCar = varyCar(cars.gt, { name: 'GT-R', mass: 1450, engine: { power: 360 } });
 */
export function varyCar(base, changes) {
  const out = JSON.parse(JSON.stringify(base));
  const merge = (to, from) => {
    for (const k of Object.keys(from)) {
      if (from[k] && typeof from[k] === 'object' && !Array.isArray(from[k])) merge(to[k] || (to[k] = {}), from[k]);
      else to[k] = from[k];
    }
  };
  merge(out, changes);
  return out;
}
