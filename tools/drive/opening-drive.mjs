// 实岛的三段开场、交车、倒带和湿地长坡。只取镜头位置、朝向和投影，不推断 GPU 帧率。
// node tools/drive/opening-drive.mjs [--opening | --slopes] [--lesson] [--assists]
import assert from 'node:assert/strict';
import { Group, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { world, motion, STEP, events, nav, objects, pilot, project } from './island.mjs';
import { airport } from '../../src/world/itineraries.js';
import { rewinder } from '../../src/game/rewind.js';
import { buildCourse, coursePoint } from '../../src/game/course.js';
import { chaseView } from '../../src/view/chase.js';
import { director } from '../../src/view/director.js';
import garage from '../../src/generated/garage.js';
const { entryRadius, entrySpeed, firstRaceHint } = await import('../../src/game/guide.js');
const { opening } = await import('../../src/game/opening.js');
const { roadLife } = await import('../../src/world/road-life.js');

const island = await world(), { ground, roads } = island;
const near = (x, y) => [objects.nearBuildings(x, y), []];
const deg = 180 / Math.PI, n = v => +v.toFixed(3), empty = () => {}, combo = { restore: empty };
function vehicle(id, climate) {
  const c = motion(ground, id, { climate });
  c.body = new Group();
  c.eye = garage[id].eye;
  c.eyeLift = garage[id].lift;
  return c;
}
function view(mode, film) {
  const chase = chaseView(ground, near), camera = new PerspectiveCamera(61, 16 / 9, .22, 62000);
  const center = new Vector3(), direction = new Vector3(), previous = new Quaternion(), relative = new Vector3();
  let ox = 0, oy = 0, lastPitch = 0, lastFov = 0, first = true;
  let stats;
  function reset() {
    first = true;
    stats = { frames: 0, outside: 0, angle: 0, pitch: 0, fov: 0, meters: 0 };
  }
  reset();
  return {
    camera, chase, reset, get stats() { return stats; },
    frame(car, route, back, snap = false) {
      const nx = Math.round(car.x / 1024) * 1024, ny = Math.round(car.y / 1024) * 1024;
      if (ox !== nx || oy !== ny) {
        camera.position.x += ox - nx;
        camera.position.z += ny - oy;
        film?.shift(ox - nx, ny - oy);
        ox = nx; oy = ny;
      }
      car.body.rotation.set(-car.pitch, Math.PI - car.heading, car.roll, 'YXZ');
      const shot = film?.frame(camera, ox, oy, STEP);
      let fov = shot;
      if (!shot) {
        fov = chase.update(camera, car, ox, oy, STEP, { mode, route, snap: first || snap, shake: 1, rewind: back, far: 1 });
        if (film) fov = film.blend(camera, fov, STEP);
      } else if (film.cut) assert(first, '开场意外切镜');
      if (Math.abs(camera.fov - fov) > .1) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
      const x = car.x - ox, z = oy - car.y;
      const pitch = Math.asin(camera.getWorldDirection(direction).y) * deg;
      assert(Number.isFinite(camera.fov + pitch + camera.position.lengthSq() + car.speed));
      if (mode === 'chase' || mode === 'near') {
        center.set(x, car.h + car.core.spec.size[1] * .5, z).project(camera);
        if (Math.max(Math.abs(center.x), Math.abs(center.y), Math.abs(center.z)) >= 1) stats.outside++;
      }
      center.set(camera.position.x - x, camera.position.y - car.h, camera.position.z - z);
      if (!first) {
        stats.angle = Math.max(stats.angle, camera.quaternion.angleTo(previous) * deg);
        stats.meters = Math.max(stats.meters, center.distanceTo(relative));
        stats.fov = Math.max(stats.fov, Math.abs(camera.fov - lastFov));
        stats.pitch = Math.max(stats.pitch, Math.abs(pitch - lastPitch));
      }
      previous.copy(camera.quaternion);
      relative.copy(center);
      lastPitch = pitch;
      lastFov = camera.fov;
      stats.frames++;
      first = false;
    },
  };
}
const compact = data => Object.fromEntries(Object.entries(data).map(([k, value]) => [k, n(value)]));

async function openingDrive(assist) {
  const life = roadLife(new Group(), ground, { u: {} }, null);
  const film = director(ground, near), driver = view('chase', film), rewind = rewinder();
  let car, route, auto, season, landed = false, covered = false, fx, fy, released, elapsed;
  let ready = Promise.withResolvers();
  const captions = [], cars = [];
  function put(x, y, heading) {
    fx = x; fy = y;
    car.reset(x, y, heading);
    driver.reset();
    life.clear();
    life.reset();
    rewind.clear();
  }
  const story = opening({
    roads, events: events.events, film, car: () => car, put,
    async switchCar(id) {
      car = vehicle(id, { wet: () => 0, winter: () => season === 'winter' });
      car.settings.assist = assist;
      car.weather();
      cars.push(id);
    },
    setNav(r) { route = r; }, auto(v) { auto = v; }, climate(s) { season = s; },
    async ready() { await island.focus(fx, fy); car.reset(fx, fy, car.heading); },
    curtain() { covered = true; },
    uncover() { covered = false; ready.resolve(); ready = Promise.withResolvers(); },
    finish() {
      route = null;
      const h = nav.snapRoad(roads, ...project(...airport));
      const [x, y] = roads.ahead(h, 1, 10);
      put(h.x, h.y, Math.atan2(x - h.x, y - h.y));
    },
    done() { landed = true; },
    title: empty, words: t => t.key, caption(text) { if (text) captions.push(text); },
    touched: u => !!u.gas,
    release() { film.release(driver.camera, .8); released = elapsed; },
  });
  const start = story.start();
  let driving = 0;
  for (let i = 0; i < 4; i++) {
    await ready.promise;
    const from = route?.progress || 0;
    let rewound = false, backing = 0;
    elapsed = released = 0;
    assert(!rewind.ready, '上一段借车的倒带记录仍在');
    for (let f = 0; f < 3000 && !covered && !landed; f++) {
      let snap = false;
      if (i === 2 && !rewound && elapsed > 39.5) {
        assert(rewind.start(car, null, combo, route), '第三段末尾可倒带');
        rewound = true;
      }
      if (rewind.on) {
        if (rewind.play(STEP, ++backing < 67, car, null)) {
          rewind.finish(car, null, combo);
          snap = true;
        }
        car.mark();
      } else {
        const user = { gas: +(i === 3 && f >= 42), brake: 0, hand: 0, steer: 0 };
        const active = story.driving;
        story.step(STEP, user);
        elapsed += STEP;
        if (active || landed) {
          if (active) {
            assert(auto, '没接管却取消了代驾');
            driving++;
          }
          car.mark();
          car.step(STEP, auto ? life.assist(car, pilot(car, route)) : user);
          driver.chase.step(car.core);
          assert.equal(!!story.lesson, i === 0 && story.driving, '只有首段教学限制同向近车生成');
          life.step(car, STEP, 1, story.lesson);
          if (!film.on) rewind.record(STEP, car, null, combo, route);
        } else assert(Math.abs(car.speed) < .01, '机场交接前车辆不应移动');
      }
      if (route) nav.follow(route, car.x, car.y);
      if (Math.hypot(fx - car.x, fy - car.y) > 195) {
        fx = car.x; fy = car.y;
        await island.focus(fx, fy);
      }
      car.beginView(0);
      driver.frame(car, route, rewind.on, snap);
      car.endView();
      if (!story.driving && i < 3) { await Promise.resolve(); await Promise.resolve(); }
    }
    const stats = driver.stats;
    console.log(car.id, JSON.stringify({ seconds: n(elapsed), released: n(released), metersDriven: n((route?.progress || 0) - from), ...compact(stats) }));
    assert(!stats.outside && stats.angle < 1.5 && stats.fov < .5 && stats.meters < .18, '交接镜头突变');
    assert(!life.metrics.collisions && !car.collisions && !car.recoveries, '代驾中途碰撞或复位');
    if (i < 3) assert(elapsed <= 40.001 && elapsed >= 35 && Math.abs(released - 2.6) < .025);
    if (i === 2) assert(car.splashes && rewound && backing >= 67, '第三段须过河、完整倒带、恢复驾驶');
  }
  await start;
  assert(landed && !film.on && !auto && released < .75 && car.core.controls.throttle > 0, '片名下踩油门未及时交车');
  assert.deepEqual(cars, ['super', 'awd', 'box', 'D']);
  assert.equal(captions.length, 3);
  assert(Math.abs(driving * STEP - 120) < .1, '代驾时间不符');
  if (process.argv.includes('--lesson')) await firstEntry(car, life);
}

// 接回自己的 Jimny。台架用代驾模拟循迹，出现首场减速提示后按 3 m/s² 规划停车。
// 统计到低速进场前的驾驶时间，地图加载、倒带和菜单耗时另计。
async function firstEntry(car, life) {
  const goal = events.events[0];
  const start = nav.snapRoad(roads, car.x, car.y), end = nav.snapRoad(roads, ...goal.start);
  const route = nav.trip(roads, [start, end]), cruise = firstRaceHint(route.length, 0, false, 'km');
  let fx = car.x, fy = car.y, prompt = 0, arrival = 0, offset = 0, outside = 0;
  car.settings.brakeAssist = true;
  for (let i = 1; i <= 180 * 60; i++) {
    const d = Math.hypot(car.x - goal.start[0], car.y - goal.start[1]);
    if (d < entryRadius && Math.abs(car.speed) < entrySpeed) { arrival = i * STEP; break; }
    const command = life.assist(car, pilot(car, route));
    if (car.speed >= entrySpeed && firstRaceHint(d, car.speed, false, 'km') !== cruise) prompt ||= i * STEP;
    if (prompt) {
      const target = Math.sqrt(6 ** 2 + 2 * 3 * Math.max(0, d - 30));
      if (car.speed > target) {
        command.gas = 0;
        command.brake = Math.max(command.brake, Math.min(1, .5 * (car.speed - target)));
      }
    }
    car.mark();
    car.step(STEP, command);
    life.step(car, STEP, 1);
    offset = Math.max(offset, nav.follow(route, car.x, car.y));
    if (!car.hit) outside++;
    if (Math.hypot(fx - car.x, fy - car.y) > 195) {
      fx = car.x; fy = car.y;
      await island.focus(fx, fy);
    }
  }
  console.log('机场至首场', compact({ meters: route.length, prompt, arrival, kmh: car.speed * 3.6, offset, outside }));
  assert(prompt && arrival > prompt && !outside && !car.recoveries && !car.collisions && !life.metrics.collisions);
}

// 用雨夜的全湿抓地，在三个上下坡各行驶 1 km。倒带前后查恢复，车内镜头只查转角和位移。
// 这里看不到灯光与雨滴的最终颜色，另由浏览器画面验收。
async function slopes() {
  for (const [event, start, id] of [['road-03', 4800, 'C'], ['road-09', 3050, 'D'], ['elite-02', 6700, 'super']]) {
    const route = buildCourse(roads, events.events.find(e => e.id === event));
    const q = coursePoint(route, start), rewind = rewinder();
    route.index = q.index; route.progress = start;
    let fx = q.x, fy = q.y;
    await island.focus(fx, fy);
    const car = vehicle(id, { wet: () => 1, winter: () => false, cold: () => false });
    car.night = { value: 0 };
    car.reset(q.x + 1.3 * q.uy, q.y - 1.3 * q.ux, Math.atan2(q.ux, q.uy));
    car.settle(car.x, car.y, car.heading, 17);
    const modes = ['chase', 'near', 'hood', 'cockpit'], views = modes.map(m => view(m));
    const h = car.h;
    let at = -1, distance = 0, firstBack = 0;
    for (let i = 0; i < 4500 && route.progress < start + 1000; i++) {
      let snap = false;
      if (at < 0 && route.progress >= start + 609) {
        assert(rewind.start(car, null, combo, route));
        at = i;
      }
      if (rewind.on) {
        const x = car.x, y = car.y, speed = car.speed, progress = route.progress;
        if (rewind.play(STEP, i - at < 75, car, null)) {
          rewind.finish(car, null, combo);
          snap = true;
        }
        if (i === at) {
          firstBack = Math.hypot(car.x - x, car.y - y);
          assert(firstBack < speed * STEP * 2.1, '第一帧倒退超出慢放速度');
        }
        distance += progress - route.progress;
        car.mark();
      } else {
        car.mark();
        car.step(STEP, pilot(car, route));
        for (const v of views) v.chase.step(car.core);
        rewind.record(STEP, car, null, combo, route);
      }
      nav.follow(route, car.x, car.y);
      if (Math.hypot(car.x - fx, car.y - fy) > 195) {
        fx = car.x; fy = car.y;
        await island.focus(fx, fy);
      }
      car.beginView(0);
      for (const v of views) v.frame(car, route, rewind.on, snap);
      car.endView();
    }
    assert(route.progress >= start + 1000 && distance > 40 && Math.abs(car.h - h) > 50);
    assert(!car.collisions && !car.recoveries);
    console.log(event, JSON.stringify({ height: n(car.h - h), firstBack: n(firstBack), rewound: n(distance),
      ...Object.fromEntries(views.map((v, i) => [modes[i], compact(v.stats)])) }));
    for (let i = 0; i < views.length; i++) {
      const s = views[i].stats;
      assert(!s.outside && s.fov < .3 && s.angle < 1.6 && s.meters < .1, event + ' ' + modes[i] + ' 镜头跳动');
      if (i < 2) assert(s.pitch < .35, event + ' ' + modes[i] + ' 追车俯仰突变');
    }
  }
}
// 片头借来的第一辆车，按提示踩油门，留给驾驶员学习转向和制动的反应时间。
// 台架不代替玩家打方向。只检查直道教学时段，不要求全油门通过后续弯道。
async function lessonTraffic() {
  const course = buildCourse(roads, events.events.find(e => e.id === 'sunset'));
  const start = 40, q = coursePoint(course, start);
  const life = roadLife(new Group(), ground, { u: {} }, null);
  const car = vehicle('super');
  car.settings.brakeAssist = true;
  await island.focus(q.x, q.y);
  const rows = [];
  for (const tier of [0, 1, 2]) {
    for (const [time, gas, analog] of [[0, 1, true], [3.5, 1, true], [3.5, .25, true], [3.5, 1, false]]) {
      course.index = q.index;
      course.progress = start;
      life.clear();
      life.reset();
      car.reset(q.x + 1.2 * q.uy, q.y - 1.2 * q.ux, Math.atan2(q.ux, q.uy));
      car.settle(car.x, car.y, car.heading, 27);
      let off = 0;
      for (let i = 0; i < (time ? 600 : 450); i++) {
        const command = i * STEP < time ? life.assist(car, pilot(car, course))
          : { gas, brake: 0, steer: 0, analog, analogPedals: analog };
        car.mark();
        car.step(STEP, command);
        life.step(car, STEP, tier, course);
        nav.follow(course, car.x, car.y);
        if (!car.hit) off++;
      }
      rows.push({ tier, time, gas, analog, meters: n(course.progress - start), traffic: life.metrics.spawned, hits: life.metrics.collisions, off });
      assert(!life.metrics.collisions && !car.collisions && !off && life.metrics.spawned, JSON.stringify(rows.at(-1)));
    }
  }
  console.log('开场按教学踩油门', rows.length, '种组合，均无追尾和离路');
}

if (process.argv.includes('--lesson')) await lessonTraffic();
if (!process.argv.includes('--slopes')) {
  const levels = process.argv.includes('--assists') ? ['easy', 'normal', 'sport', 'raw'] : ['easy'];
  for (const level of levels) {
    console.log('开场辅助', level);
    await openingDrive(level);
  }
}
if (!process.argv.includes('--opening')) await slopes();
