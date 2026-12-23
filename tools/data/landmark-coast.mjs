import { writeFile } from 'node:fs/promises';
import { scan } from './osm.mjs';
import { project } from '../../src/world/projection.js';

const areas = [
  [63.4, -19.06, 8500],
  [64.04, -16.18, 2900],
  [64.766, -23.62, 1500],
  [65.072, -14.018, 1100],
  [66.0455, -17.3444, 1000],
  [64.1504, -21.9328, 850],
].map(([lat, lon, r]) => [...project(lat, lon), r]);
const ways = [],
  nodes = new Map();
await scan((o) => {
  if (o.type !== 'way' || o.tags.natural !== 'coastline') return;
  ways.push(o.refs);
  for (const id of o.refs) nodes.set(id, null);
});
await scan((o) => {
  if (o.type === 'node' && nodes.has(o.id)) nodes.set(o.id, project(o.lat, o.lon));
});
const lines = [];
for (const refs of ways) {
  let line = [];
  for (const id of refs) {
    const p = nodes.get(id);
    if (p && areas.some(([x, y, r]) => Math.abs(x - p[0]) < r && Math.abs(y - p[1]) < r)) line.push(p);
    else {
      if (line.length > 1) lines.push(line);
      line = [];
    }
  }
  if (line.length > 1) lines.push(line);
}
await writeFile('data-raw/m2b-coast.json', JSON.stringify(lines));
console.log(lines.length);
