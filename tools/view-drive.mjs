// 同一条真实驾驶轨迹依次喂给两套镜头。node tools/view-drive.mjs road-01,cross-02 [旧版 chase.js]
// 过弯取前方 1.5 秒的道路中心为视线参照，统计相机水平偏角、单帧角速度和车辆在画面内的位置。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { drive, events, coursePoint, STEP } from './play-lib.mjs';
import { OX, OY } from '../src/drive/terrain.js';
import { chaseView } from '../src/view/chase.js';

const [names = 'road-01,cross-02', old] = process.argv.slice(2);
const tests = [[chaseView, '追车', 1], [chaseView, '低晃动', 0]];
if (old) tests.unshift([(await import(pathToFileURL(resolve(old)))).chaseView, '旧版', 1]);
const wrap = (v) => Math.atan2(Math.sin(v), Math.cos(v));
const deg = 180 / Math.PI;
const mean = (rows) => rows.reduce((t, x) => t + x, 0) / rows.length;
const p99 = (rows) => rows.slice().sort((a, b) => a - b)[Math.floor(rows.length * .99)];
const format = (v) => Number.isFinite(v) ? v.toFixed(2) : '—';
const empty = [[], []];
function reader(create, name, shake) {
  const camera = new PerspectiveCamera(58, 16 / 9, .15, 2000), prev = new Quaternion(), v = new Vector3(), q = {};
  const opt = { mode: 'chase', shake, snap: true }, errors = [], speeds = [];
  let chase, body, outside = 0;
  return {
    sample(m, race) {
      if (!chase) {
        chase = create(m.ground, () => empty);
        body = Object.create(m);
        body.body = { quaternion: new Quaternion() };
        opt.high = !!race.ai.length;
        opt.route = race.course;
      }
      const { qx, qy, qz, qw } = m.core.body;
      body.body.quaternion.set(qx, qy, qz, qw);
      chase.step(m.core);
      camera.fov = chase.update(camera, body, OX, OY, STEP, opt);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      if (!opt.snap) speeds.push(camera.quaternion.angleTo(prev) * deg / STEP);
      prev.copy(camera.quaternion);
      opt.snap = false;
      v.set(m.x - OX, m.h + m.core.spec.size[1] * .5, OY - m.y).project(camera);
      if (Math.abs(v.x) >= 1 || Math.abs(v.y) >= 1 || Math.abs(v.z) >= 1) outside++;
      assert(Number.isFinite(v.x + v.y + v.z + camera.fov), '机位无效');
      if (m.speed < 15 || race.course.length - race.course.progress < m.speed * 1.5) return;
      coursePoint(race.course, race.course.progress + m.speed * 1.5, q);
      const bearing = Math.atan2(q.x - m.x, q.y - m.y), corner = Math.abs(wrap(bearing - m.heading)) * deg;
      if (corner < 4 || corner > 85) return;
      camera.getWorldDirection(v);
      errors.push(Math.abs(wrap(bearing - Math.atan2(v.x, -v.z))) * deg);
    },
    report() {
      console.log(name, '车心出框 ' + outside + ' 帧，', errors.length + ' 帧弯中平均偏角 ' + format(mean(errors)) + '°，角速度 P99 ' + format(p99(speeds)) + '°/秒');
      assert.equal(outside, 0);
    },
  };
}
for (const id of names.split(',')) {
  const event = events.events.find((e) => e.id === id);
  assert(event, id);
  const readers = tests.map((opts) => reader(...opts));
  const result = await drive(event, { skill: .6, met: 0, watch: (_, m, race) => { for (const r of readers) r.sample(m, race); } });
  console.log(id, result.car, result.km + ' 公里，' + result.time + ' 秒，放回 ' + result.put.length + ' 次');
  assert(result.done);
  for (const r of readers) r.report();
}
process.exit(0);
