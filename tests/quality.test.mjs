import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3, Vector4 } from 'three';
import { groundFrustum } from '../src/world/terrain-grid.js';
import { scenePixels, adaptiveTier } from '../src/quality.js';

test('单次长帧保留画质，持续低帧率才降档', () => {
  const auto = adaptiveTier();
  for (let i = 0; i < 15; i++) assert.equal(auto.sample('high', .017), 'high');
  assert.equal(auto.sample('high', .25), 'high');
  for (let i = 0; i < 12; i++) assert.equal(auto.sample('high', .04), 'high');
  assert.equal(auto.sample('high', .04), 'mid');
  assert.equal(auto.sample('mid', .25), 'mid');
  assert.equal(auto.sample('mid', .25), 'low');
});

test('长帧打断升档计时，连续顺畅后才恢复', () => {
  const auto = adaptiveTier();
  let quality = 'mid';
  const frames = n => {
    for (let i = 0; i < n; i++) quality = auto.sample(quality, 1 / 60);
  };
  frames(630);
  quality = auto.sample(quality, .25);
  frames(180);
  assert.equal(quality, 'mid');
  frames(600);
  assert.equal(quality, 'high');
});

test('精致档限制基础款 M3 的场景采样量，更清楚仍按输出尺寸渲染', () => {
  const gpu = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)';
  assert(scenePixels(gpu, 'low') < scenePixels(gpu, 'normal'));
  assert(scenePixels(gpu, 'normal') < 2205 * 1434);
  assert.equal(scenePixels(gpu, 'high'), Infinity);
  for (const other of ['Apple M3 Pro', 'Apple M3 Max', 'NVIDIA GeForce RTX 5070 Ti'])
    assert.equal(scenePixels(other, 'normal'), Infinity);
});

test('地形裁剪保留镜头内所有方向，切到俯视时清掉上个视角的裁面', () => {
  const camera = new PerspectiveCamera(), cone = new Vector4(), point = new Vector3();
  for (const [pitch, roll, fov, aspect] of [[0,0,61,16/9],[-.28,.2,78,2],[.12,0,23,4.8],[-Math.PI/2,0,60,1]]) {
    camera.rotation.set(pitch, 1.73, roll, 'YXZ');
    camera.fov = fov;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    groundFrustum(camera, cone);
    if (pitch === -Math.PI/2) assert.equal(cone.lengthSq(), 0);
    else assert(cone.lengthSq() > 1.99);
    for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) {
      const p = point.set(x/5, y/5, .9).unproject(camera);
      assert(p.x * cone.x + p.z * cone.y >= -1e-8);
      assert(p.x * cone.z + p.z * cone.w >= -1e-8);
    }
  }
});
