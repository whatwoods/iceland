// 不开 WebGL。载入真岛的路网、高程和画面共用的气候纹理，在固定路段比较轮下材质、引导和震动。
import assert from 'node:assert/strict';
import { DirectionalLight, HemisphereLight, Vector3 } from 'three';
import { world, motion, run, STEP } from './island.mjs';
import { surfaceField } from '../../src/world/surface-field.js';
import { climate } from '../../src/world/climate.js';
import { roadStateReader } from '../../src/world/road-state.js';
import { surfaceShares, hapticSurface } from '../../src/drive/surfaces.js';
import { driverGuide, weatherScale } from '../../src/drive/guide.js';
import { createVehicleHaptics } from '../../src/core/haptics.js';
import { createSkid } from '../../src/gt/skid.js';

const island = await world();
const gen = surfaceField();
let tex;
do tex = gen.next(); while (!tex.done);
const env = climate(tex.value, new Vector3(), new DirectionalLight(), new HemisphereLight());
const { field, roadWx, winter, wetness } = env.u;
const conditions = {
  climate: { winter: () => winter.value > .5, wet: () => wetness.value, cold: () => roadWx.value.x < 7 },
  roadAt: roadStateReader(field.value, roadWx.value),
};
// 264 号路 Rangárvallavegur 由柏油转砂石，F208 Fjallabaksleið nyrðri 过浅滩。
const junction = [443156, 367813, .9975623, -.0697818];
const ford = [508516, 385305, -.9679167, .2512855];
function drive([x, y, dx, dy], season, sky, id = 'stratos') {
  env.setSeason(season);
  env.setWeather(sky);
  env.update(STEP, x, y);
  const m = motion(island.ground, id, conditions), start = [x - 26 * dx, y - 26 * dy, Math.atan2(dx, dy)];
  m.wheels = m.hubs.map(([x, y, z], i) => ({ x, y, z, R: y, front: i < 2 }));
  const skid = createSkid(env.u), trail = skid.marks.geometry, chips = skid.marks.children[0];
  const contact = { nearest: {} };
  m.reset(...start);
  m.settle(...start, 14);
  const h = createVehicleHaptics(hapticSurface), old = createVehicleHaptics(), guide = driverGuide(m);
  const shares = new Float32Array(7);
  let dry = 0, loose = 0, middle = 0, partialSnow = 0, error = 0, snow = 0, ice = 0, feel = 0, scale = 1, drag = 0;
  const along = () => (m.x - x) * dx + (m.y - y) * dy;
  run(m, 6, (t) => {
    if (along() > 26) return null;
    if (!t) return { gas: .16 };
    const { wheels, tel } = m.core, f = h.step(m.core, STEP), prev = old.step(m.core, STEP);
    // 在真岛的坡面检查新铺的胎痕，每条取末端中点。雾尘另测，入水后不应再抛石或留痕。
    const before = trail.drawRange.count, born = chips.geometry.attributes.born.version;
    m.beginView(1);
    skid.update(m, x, y, STEP, true, 2, false);
    m.endView();
    if (m.water > .018) {
      assert.equal(trail.drawRange.count, before, '水下出现胎痕');
      assert.equal(chips.geometry.attributes.born.version, born, '涉水时仍在抛石');
    }
    const pos = trail.attributes.position;
    for (let i = before / 6 * 4 + 2; i < trail.drawRange.count / 6 * 4; i += 4) {
      const wx = x + .5 * (pos.getX(i) + pos.getX(i + 1)), wy = y - .5 * (pos.getZ(i) + pos.getZ(i + 1));
      const h = island.ground.contact(wx, wy, m.h, contact).h;
      assert.ok(Math.abs(.5 * (pos.getY(i) + pos.getY(i + 1)) - h - .006) < .002, '胎痕离地');
    }
    assert(Object.values(f).every((v) => v >= 0 && v <= 1), '四路震动越界');
    surfaceShares(wheels, shares);
    const loaded = wheels.filter((w) => w.contact && w.load > 0);
    assert(Math.abs(shares.reduce((a, v) => a + v, 0) - .25 * loaded.length) < 1e-6, '接地份额不守恒');
    if (shares[0] === 1) dry++;
    if (shares[1] === 1) {
      loose++;
      feel = Math.max(feel, f.strong + f.weak - prev.strong - prev.weak);
    }
    if (shares[0] && shares[1]) middle++;
    if (shares[5] > 0 && shares[5] < 1) partialSnow++;
    const binary = .25 * loaded.filter((w) => w.surface === 5).length;
    error = Math.max(error, Math.abs(shares[5] - binary));
    snow = Math.max(snow, shares[5]);
    ice = Math.max(ice, shares[6]);
    drag = Math.max(drag, tel.waterDragAccel);
    assert(Math.abs(tel.wade - m.water) < 1e-6, '车轮涉水深度和游戏水位不同步');
    const factor = weatherScale(m, guide);
    assert(factor > 0 && factor <= 1, '引导带速度倍率越界');
    scale = Math.min(scale, factor);
    return { gas: .16 };
  });
  assert(along() > 26 && m.recoveries === 0 && !m.water, '没能平稳驶出路段');
  return { dry, loose, middle, partialSnow, snow, ice, error, feel, scale, drag, depth: m.depthMax, splashes: m.splashes, marks: trail.drawRange.count / 6 };
}
await island.focus(...junction.slice(0, 2));
const clear = drive(junction, 'summer', 'clear');
assert(clear.dry && clear.loose && clear.middle && !clear.splashes, '前后轮未分次进入砂石');
assert(clear.feel > 0 && clear.scale === 1, '晴天砂石震动或引导错误');
const wet = drive(junction, 'summer', 'rain'), frost = drive(junction, 'winter', 'clear');
assert(wet.scale < 1 && frost.scale < wet.scale && !wet.splashes, '雨天、冰雪的建议速度应降低，雨天不误报涉水');
assert(frost.partialSnow > 10 && frost.snow > .5 && frost.error > .05, '斑驳积雪应计入非主材质');
console.log('264 号公路，前后轮跨界', clear.middle, '步，斑驳积雪', frost.partialSnow, '步，只读主材质会漏算或多算', (100 * frost.error).toFixed(1), '个百分点');
await island.focus(...ford.slice(0, 2));
const low = drive(ford, 'summer', 'clear', 'turbo'), high = drive(ford, 'summer', 'clear', 'baja');
assert([low, high].every((r) => r.splashes === 1 && r.depth > .13 && r.depth <= .14), '每辆车过浅滩都应只溅水一次');
assert(low.drag > high.drag && high.drag < .1, '高底盘未触水，不应施加车身水阻');
console.log('F208 涉水 14 厘米，911 Turbo S、Desert Racer 最大水阻减速度分别为', [low, high].map((r) => r.drag.toFixed(2)).join('、'), 'm/s²');
const ice = drive(ford, 'winter', 'rain');
assert(ice.ice > 0 && ice.snow > 0 && ice.splashes === 1 && ice.scale < frost.scale, '高地冰雪覆盖不应遮掉涉水反馈');
console.log('Stratos HF 在湿路、斑驳积雪、高地结冰时的引导带速度倍率下限分别为', [wet, frost, ice].map((r) => r.scale.toFixed(2)).join('、'));
const samples = [clear, wet, frost, low, high, ice];
assert.ok(samples.every((r) => r.marks > 20));
console.log('实路核对', samples.reduce((a, r) => a + r.marks, 0), '段胎痕高度，涉水时停止留痕和抛石');
