import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptiveTier } from '../src/quality.js';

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
