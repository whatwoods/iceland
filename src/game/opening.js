// 开场：三台车三个地方，各约四十秒，玩家自己开；最后回到机场，交车、出片名。随时能跳过。
import { trip, snapRoad } from '../world/navigation.js';
import { project } from '../world/projection.js';
import { loadCar } from '../fleet.js';
import { buildCourse, coursePoint } from './course.js';
import { around } from '../view/director.js';

// tips：按当前用的是触屏、键盘还是手柄来说。
const scenes = [
  {
    car: 'super', name: '斯卡塔菲尔', event: 'sunset', from: 40, run: 1750, speed: 27,
    climate: ['autumn', 'clear', 18.5], bearing: 160,
    tips: [{ touch: '右手踩油门　左手按住滑动转向', lefty: '左手踩油门　右手按住滑动转向', key: '{gas} 油门　{left} {right} 转向', pad: 'RT 油门　左摇杆转向' }],
  },
  {
    car: 'awd', name: '黛提瀑布', event: 'rally-07', from: 3740, run: 1000, speed: 15,
    climate: ['winter', 'clear', 12.6], bearing: 145,
    tips: [{ touch: '入弯点一下手刹　车尾甩过去', key: '入弯点{hand}　车尾甩过去', pad: '入弯点 A　车尾甩过去' }],
  },
  {
    car: 'box', name: '索斯莫克', points: [[63.6783, -19.7985], [63.6852, -19.6777]], from: 0, run: 800, speed: 9,
    climate: ['summer', 'cloudy', 17.5], bearing: 140,
    tips: [{ touch: '开砸了　按住右上角倒带', key: '开砸了　按住 {rewind} 倒带', pad: '开砸了　按住 LB 倒带' }],
  },
];
const MOST = 52;
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));

/** api：roads、events、car()、switchCar、put、ready、setNav、auto、climate、film、title、curtain、caption、input()、home()、finish()。 */
export function opening(api) {
  let live = true, tick = () => {}, wake = null;
  function route(s) {
    if (s.event) return buildCourse(api.roads, api.events.find((e) => e.id === s.event));
    return trip(api.roads, s.points.map((p) => snapRoad(api.roads, ...project(...p))));
  }
  const cars = [...scenes.map((s) => s.car), 'D'];
  async function scene(s, i) {
    api.curtain(s.name);
    await wait(i ? 0.35 : 0);
    await api.switchCar(s.car);
    if (!live) return;
    const nav = route(s), q = coursePoint(nav, s.from), side = q.half > 2.4 ? 1.2 : 0;
    api.climate(...s.climate);
    api.put(q.x + q.uy * side, q.y - q.ux * side, Math.atan2(q.ux, q.uy));
    nav.index = q.index;
    nav.progress = s.from;
    api.setNav(nav);
    await api.ready();
    if (!live) return;
    // 下一台车趁这一段先下载好。
    loadCar(cars[i + 1]).catch(() => {});
    const c = api.car();
    c.settle(c.x, c.y, c.heading, s.speed);
    // 车先自己开着，玩家一碰油门或方向就交给他。
    let mine = false;
    api.auto(true);
    api.title(s.name);
    api.film.play([around(api.car, { bearing: s.bearing, sweep: 26, near: 6.2, height: 0.95, fov: 46, seconds: 2.6 })], { hold: false, then: () => { api.title(''); api.release(); mine = true; } });
    api.uncover();
    let time = 0, said = false;
    await new Promise((resolve) => {
      wake = resolve;
      tick = (dt) => {
        time += dt;
        if (mine && api.touched()) {
          mine = false;
          api.auto(false);
        }
        if (!said && time > 3.4) { said = true; api.caption(api.words(s.tips[0])); }
        if (time > 12) api.caption('');
        if (nav.progress >= s.from + s.run || time > MOST) resolve();
      };
    });
    tick = () => {};
    api.caption('');
  }
  async function run() {
    for (const [i, s] of scenes.entries()) {
      await scene(s, i);
      if (!live) return;
    }
    await end();
  }
  async function end() {
    live = false;
    tick = () => {};
    api.caption('');
    api.curtain('凯夫拉维克');
    api.film.stop();
    api.title('');
    api.auto(false);
    await wait(0.35);
    await api.switchCar('D');
    api.finish();
    await api.ready();
    api.title('冰岛环线');
    api.film.play([around(api.car, { bearing: 32, sweep: 34, near: 5.6, height: 0.9, fov: 44, seconds: 7 })], { hold: false, then: () => { api.title(''); api.release(); api.done(); } });
    api.uncover();
  }
  return {
    start: () => run().catch((error) => { console.error(error); if (live) return end(); }),
    step: (dt) => tick(dt),
    skip() {
      if (!live) return;
      end().catch(console.error);
      wake?.();
    },
    get live() { return live; },
  };
}
