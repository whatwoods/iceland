// 开场：三台车三个地方，各约四十秒，玩家自己开；最后回到机场，交车、出片名。随时能跳过。
import { trip, snapRoad } from '../world/navigation.js';
import { project } from '../world/projection.js';
import { loadCar } from '../fleet.js';
import content from '../generated/events.js';
import { buildCourse, coursePoint } from './course.js';
import { around } from '../view/director.js';

// tips：按当前用的是触屏、键盘还是手柄来说。
const rewindTip = { touch: '开砸了　按住右上角倒带', key: '开砸了　按住 {rewind} 倒带', pad: '开砸了　按住 LB 倒带' };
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
    tips: [rewindTip],
  },
];

function startPoint(nav, scene) {
  const q = coursePoint(nav, scene.from), side = q.half > 2.4 ? 1.2 : 0;
  nav.index = q.index;
  nav.progress = scene.from;
  return [q.x + q.uy * side, q.y - q.ux * side, Math.atan2(q.ux, q.uy)];
}

// 新玩家直接为首场借车和赛道加载。回放、读档、直达保留原有的出生点。
export function firstOpening(stored, params) {
  if (!stored.firstVisit || ['home', 'opening', 'car', 'auto', 'event', 'at', 'drive', 'debug'].some(k => params.has(k))) return null;
  const scene = scenes[0], event = content.events.find(e => e.id === scene.event);
  if (!event?.start) return null;
  return { car: scene.car, focus: event.start, point: roads => startPoint(buildCourse(roads, event), scene) };
}

const MOST = 40;
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));

/** api：roads、events、car()、switchCar、put、ready、setNav、auto、climate、film、title、curtain、caption、input()、home()、finish()。 */
export function opening(api) {
  let live = true, tick = null, wake = null, switching = null, skipTitle = false, airport = false;
  let lesson = null;
  function land() {
    if (!airport) return;
    airport = false;
    api.title('');
    api.release();
    api.done();
  }
  function route(s) {
    if (s.event) return buildCourse(api.roads, api.events.find((e) => e.id === s.event));
    return trip(api.roads, s.points.map((p) => snapRoad(api.roads, ...project(...p))));
  }
  // 初次开局在机场提车。重看开场后还给玩家原车，最后一段就开始准备它。
  const cars = [...scenes.map((s) => s.car), api.returnCar || 'D'];
  async function scene(s, i) {
    api.curtain(s.name);
    await wait(i ? 0.35 : 0);
    if (!live) return;
    switching = api.switchCar(s.car);
    await switching;
    switching = null;
    if (!live) return;
    const nav = route(s);
    api.climate(...s.climate);
    api.put(...startPoint(nav, s));
    if (!i) lesson = nav;
    api.setNav(nav);
    await api.ready();
    if (!live) return;
    // 下一台车趁这一段先下载好。
    loadCar(cars[i + 1]).catch(() => {});
    const c = api.car();
    c.settle(c.x, c.y, c.heading, s.speed);
    // 车先自己开着，玩家一碰油门或方向就交给他。
    let mine = false, touched = false;
    const release = () => {
      if (mine || !live) return;
      mine = true;
      api.title('');
      api.release();
    };
    api.auto(true);
    api.title(s.name);
    api.film.play([around(api.car, { opening: true, bearing: s.bearing, near: 6.2, height: .95, fov: 46, seconds: 2.6 })], { hold: false, then: release });
    api.uncover();
    let time = 0, said = null, nextTip = 3.4;
    let hint = s.tips[0], until = 12, outside = 0;
    await new Promise((resolve) => {
      wake = resolve;
      tick = (dt, user) => {
        time += dt;
        // 已在踩油门、刹车或打方向，立刻收镜。没接管时继续由代驾带路。
        if (!touched && api.touched(user)) {
          touched = true;
          release();
          api.auto(false);
        }
        // 接管后四轮持续离路才提前提示倒带。短暂压到路肩不打断教学，回到路上即收起。
        if (touched && hint !== rewindTip) {
          outside = c.hit === null ? outside + dt : 0;
          if (outside >= 1.5 && time > 5) {
            hint = rewindTip;
            until = time + 4;
          }
        } else if (hint !== s.tips[0] && c.hit) until = Math.min(until, time + .4);
        if (time > nextTip) {
          // 教学中换手柄、键盘或触屏时，正在显示的提示也跟着切换。
          nextTip = time + .2;
          const text = time < until ? api.words(hint) : '';
          if (text !== said) api.caption(said = text);
        }
        if (nav.progress >= s.from + s.run || time >= MOST - 1e-8) {
          tick = null;
          resolve();
        }
      };
    });
    tick = null;
    wake = lesson = null;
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
    tick = null;
    api.caption('');
    api.curtain(api.returnCar ? '返回旅途' : '凯夫拉维克');
    api.film.stop();
    api.title('');
    api.auto(false);
    await wait(0.35);
    // 跳过时若上一台车还在加载，等它结束，避免交车后又换回借车。
    if (switching) await switching.catch(() => {});
    await api.switchCar(cars.at(-1));
    api.finish();
    await api.ready();
    airport = true;
    if (skipTitle) land();
    else {
      api.title('冰岛环线');
      api.film.play([around(api.car, { opening: true, bearing: 129, near: 5.6, height: .9, fov: 44, seconds: 7 })], { hold: false, then: land });
    }
    api.uncover();
  }
  return {
    start: () => run().catch((error) => { console.error(error); if (live) return end(); }),
    // 只随驾驶的固定步推进。机场片名期间第一次操作立即交车，没操作时车留在原地。
    step(dt, user) {
      if (airport) {
        if (api.touched(user)) land();
      } else tick?.(dt, user);
    },
    get driving() { return !!tick; },
    get lesson() { return tick && lesson; },
    skip() {
      skipTitle = true;
      if (!live) return land();
      end().catch(console.error);
      wake?.();
    },
    get live() { return live; },
  };
}
