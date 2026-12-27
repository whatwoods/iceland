// node tools/road-guide-check.mjs [--all]。实路检查环岛出入口、环赛重复路段和冲线前 75 米。
import assert from 'node:assert/strict';
import { world, events, buildCourse, coursePoint } from './drive/island.mjs';
import { roadMesh } from './drive/road-mesh.mjs';
import { roundabouts } from '../src/world/directions.js';
const { ground, roads, focus } = await world();
const all = process.argv.includes('--all');
const sample = ['road-01', 'rally-05', 'circuit-04', 'circuit-05', 'circuit-06', 'circuit-08', 'duel-01'];
const sites = [];
for (const event of events.events) {
  if (event.points || (!all && !sample.includes(event.id))) continue;
  const course = buildCourse(roads, event);
  function add(a, b, finish) {
    const lo = Math.max(0, a - 50), hi = Math.min(course.length, b + 60);
    sites.push({ id: event.id, course, lo, hi, finish, q: coursePoint(course, (a + b) * .5) });
  }
  let entry = -1, exit = -1;
  for (const p of course.parts) {
    if (course.lapLength && p.start > course.lapLength - .0001) break;
    if (roundabouts.has(p.s.edge.id)) {
      if (entry < 0) entry = p.start;
      exit = p.start + p.len;
    } else if (entry >= 0) {
      add(entry, exit, false);
      entry = -1;
    }
  }
  if (entry >= 0) add(entry, exit, false);
  add(course.length - 25, course.length, true);
}
sites.sort((a, b) => Math.floor(a.q.x / 16000) - Math.floor(b.q.x / 16000) || a.q.y - b.q.y);
const stats = { rings: 0, finishes: 0, points: 0, missing: 0, covered: 0, min: Infinity, max: -Infinity };
const errors = [];
for (const { id, course, lo, hi, finish, q } of sites) {
  stats[finish ? 'finishes' : 'rings']++;
  await focus(q.x, q.y);
  for (const detail of [0, 1]) {
    const sample = roadMesh(ground, course, lo, hi, detail);
    for (let at = lo + .15; at < hi; at += .5) {
      const p = coursePoint(course, at);
      const { line, deck } = sample(p, at);
      const clearance = line - deck;
      if (!Number.isFinite(clearance)) stats.missing++;
      else {
        stats.min = Math.min(stats.min, clearance);
        stats.max = Math.max(stats.max, clearance);
        if (clearance < .005) stats.covered++;
      }
      stats.points++;
      if (!(clearance >= .005 && clearance < .25) && errors.length < 12) {
        errors.push([id, course.parts[p.index].s.edge.id, detail, +at.toFixed(2), line - deck]);
      }
    }
  }
}
console.log(stats);
if (errors.length) console.error(errors);
assert.equal(errors.length, 0, '导向带断开、悬空或被路面遮挡');
assert(stats.rings >= (all ? 18 : 6) && stats.finishes >= (all ? 54 : 7), '环岛或冲线样本不足');
