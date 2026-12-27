// 41 号公路机场两处分幅口，按实岛路网过车。把玩家放在 400 米外，不额外生成随机车。
import './hooks.mjs';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import fleet from '../../src/generated/traffic.js';
import graph from '../../src/generated/roads.js';
import { Roads } from '../../src/world/roads.js';
import { roadDirection } from '../../src/world/directions.js';
const { roadLife } = await import('../../src/world/road-life.js');

const roads = new Roads();
for (const _ of roads.build(graph));
roads.nearest = () => null;
const ground = { roads, roadSurface: () => 0, geo: { type: () => 0 } };
const life = roadLife(new Scene(), ground, { u: {} }, null);
let runs = 0, worst = 0;
for (const [id, dir, exit, direction] of [[13510, 1, 20962, 1], [20958, -1, 18360, 1], [20961, 1, 13510, -1], [20963, 1, 20958, 1]]) {
  const edge = roads.edges[id], d = Math.min(20, edge.length * .8), station = dir > 0 ? edge.length - d : d;
  const s = edge.segs.find(s => s.along + s.len >= station), t = (station - s.along) / s.len;
  const x = s.x + s.dx * t, y = s.y + s.dy * t;
  const car = { id: 'D', x: x + 400, y: y + 400, h: 0, speed: 0, heading: 0, vx: 0, vy: 0 };
  for (const [type, model] of fleet.entries()) {
    const { width, length } = model, label = id + ' → ' + exit + ' ' + model.id;
    const v = { id: 1, type, width, length, heavy: model.kind === 'heavy', dir, s, t,
      ux: dir * s.dx / s.len, uy: dir * s.dy / s.len, x, y, h: 0, speed: 12, target: 12, yieldOffset: 0, pullOver: 0, fade: 1 };
    life.clear();
    life.step(car, 1 / 60, 1);
    life.list().push(v);
    let next = null, max = 0;
    for (let i = 0; i < 240; i++) {
      const px = v.x, py = v.y;
      life.step(car, 1 / 60, 1);
      if (i) max = Math.max(max, Math.hypot(v.x - px, v.y - py));
      if (v.s.edge !== edge) next ||= [v.s.edge.id, v.dir];
      const sign = roadDirection(v.s.edge.id);
      assert(!sign || sign === v.dir, label + ' 逆行');
    }
    assert.deepEqual(next, [exit, direction], label + ' 错过分幅口');
    assert(!v.finished && v.speed > 2 && max < .65, label + ' 异常停车或横跳 ' + max);
    worst = Math.max(worst, max);
    runs++;
  }
}
console.log({ runs, maxMetersPerFrame: +worst.toFixed(4) });
