// 从仓库根目录运行 node tools/data/lagoon.mjs | python tools/data/lagoon.py
import { scan } from './osm.mjs';
import { project } from '../../src/world/projection.js';

const nodes = new Map(), ways = {}, relations = [];
await scan(o => {
  if (o.type === 'node' && Math.abs(o.lat - 63.88) < .016 && Math.abs(o.lon + 22.45) < .035)
    nodes.set(o.id, project(o.lat, o.lon));
  if (o.type === 'way' && o.refs.every(i => nodes.has(i)))
    ways[o.id] = o.refs.map(i => nodes.get(i));
  if (o.type === 'relation' && o.tags.natural === 'water' && [6402507, 17214399].includes(o.id))
    relations.push(o.members);
});
process.stdout.write(JSON.stringify({ ways, relations }));
