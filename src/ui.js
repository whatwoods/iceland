import { screen as device } from './ui/screen.js';
import { speedUnit } from './settings.js';
import { settingsPage } from './shell/settings.js';
import { reliefMap } from './ui/relief-map.js';
import { nextBend } from './world/advice.js';
import { decodeLine } from './world/line-codec.js';
import { snapRoad } from './world/navigation.js';
import { townSigns } from './world/towns.js';
import { region } from './world/itineraries.js';
import { createAtlas } from './ui/atlas.js';
import { createMinimap } from './ui/minimap.js';
import { theme } from './ui/theme.js';
const $ = (s) => document.querySelector(s);
const icons = {
  pause: 'M8 5v14M16 5v14',
  camera: 'M3 7h5l2-3h4l2 3h5v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  hand: 'M12 4v10m-4-4 4 4 4-4M6 20h12',
  brake: 'M6 8h12v8H6z',
  gas: 'm6 15 6-6 6 6',
  back: 'm15 5-7 7 7 7',
  drive: 'm7 4 13 8-13 8z',
  map: 'm3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14m6-12v14',
  garage: 'm4 16 2-5h12l2 5v3H4zM7 11l2-4h6l2 4',
  album: 'M4 4h16v16H4zM4 17l6-6 4 4 3-3 3 3',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  rewind: 'M11 6 3 12l8 6zM21 6l-8 6 8 6z',
  home: 'M3 11 12 4l9 7M6 9v11h12V9',
  recover: 'M5 20V9a5 5 0 0 1 5-5h9M15 8l4-4-4-4',
  restart: 'M4 12a8 8 0 1 0 3-6.3M4 3v6h6',
  leave: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 3',
  book: 'M4 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-5a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h5z',
};
function icon(k) {
  return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[k] + '"/></svg>';
}
// 踏板、按键和驾驶读数。车内切换成一行，给仪表台及中控导航留出空间。
export function driveDial() {
  for (const [sel, key] of [
    ['#pause-button', 'pause'],
    ['#camera-button', 'camera'],
    ['#rewind-button', 'rewind'],
  ])
    $(sel).innerHTML = icon(key) + '<span>' + { pause: '暂停', camera: '镜头', rewind: '倒带' }[key] + '</span><kbd>' + { pause: 'Esc', camera: 'C', rewind: 'R' }[key] + '</kbd>';
  // 踏板：油门一个大箭头，刹车反过来，手刹用仪表盘的 (P)。
  $('.gas').innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M8 26 20 14l12 12"/></svg>';
  $('[data-key=brake]').innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M8 14 20 26l12-12"/></svg>';
  $('.hb').innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M10 16V8h3a2.2 2.2 0 0 1 0 4.500h-3"/></svg>';
  const el = $('.dial'), speed = $('#speed'), gear = $('.gear'), rev = $('.rev');
  let lastSpeed, lastGear, lastHot, lastRev, cabin;
  return function update(c, settings) {
    if (cabin !== !!c.inside) el.classList.toggle('cabin', cabin = !!c.inside);
    const { tel: t, spec: { engine } } = c.core;
    const v = Math.round(Math.abs(c.speed) * speedUnit(settings)[0]);
    const g = c.speed < -.5 ? 'R' : engine.electric ? 'D' : Math.max(1, t.gear);
    const u = Math.min(1, Math.max(0, engine.electric ? t.throttle || 0 : (t.rpm / engine.redline - .12) / .88));
    const fill = Math.round(100*u), hot = !engine.electric && u > .9;
    if (v !== lastSpeed) speed.textContent = lastSpeed = v;
    if (g !== lastGear) gear.textContent = lastGear = g;
    if (fill !== lastRev) {
      lastRev = fill;
      rev.style.transform = 'scaleX(' + fill / 100 + ')';
    }
    if (hot !== lastHot) el.classList.toggle('hot', lastHot = hot);
  };
}

export function loadingScreen(manifest) {
  const points = decodeLine(manifest.outline),
    d = points.map(([x, y], i) => (i ? 'L' : 'M') + x + ' ' + y).join('') + 'Z';
  const outline = $('#outline');
  outline.setAttribute('d', d);
  const progress = outline.cloneNode();
  progress.removeAttribute('id');
  progress.style.stroke = 'var(--k)';
  $('#loading use').replaceWith(progress);
  const length = outline.getTotalLength(),
    pen = $('#loading circle');
  progress.style.strokeDasharray = length;
  let last;
  const draw = (p) => {
    if (p === last) return;
    last = p;
    progress.style.strokeDashoffset = length * (1 - p);
    const pt = outline.getPointAtLength(p * length);
    pen.setAttribute('cx', pt.x);
    pen.setAttribute('cy', pt.y);
  };
  draw(0.01);
  return draw;
}
export function drivingUI({
  roads,
  geo,
  jobs,
  getCar,
  visited,
  settings,
  changeSetting,
  route,
  selectNav,
  travel,
  changeScreen,
  shellUI,
  journey,
  photo,
  startEvent,
  takeCar,
  startTrip,
  startFinale,
  replayOpening,
  trackTitle, skipTrack,
  resetSettings,
  wipeSave,
  navTo,
  runActions,
  others,
}) {
  let screen = 'drive',
    selection = null,
    refresh = true,
    baseScale = 1,
    zoom = 1,
    cx,
    cy,
    mapParent = 'drive',
    settingsParent = 'pause',
    shellParent = 'pause',
    toastKey = '',
    toastTimer = 0,
    lastHud = -1000,
    signRequest = 0;
  const car = () => getCar(),
    chart = $('#chart'),
    times = new Map();
  const signDistances = townSigns(roads),
    bits = () => visited();
  const selected = (e) => Boolean(bits()[e.id >> 3] & (1 << e.id % 8));
  const atlas = createAtlas({
    parent: $('#map'), jobs, roads, journey, selected,
    refresh: () => { refresh = true; },
    move(id) {
      if (id === 'fit') allRoads();
      else if (id === 'locate') {
        const {x,y} = car();
        zoom = Math.max(25, Math.min(150, zoom));
        cx = x - mapShift() / (zoom * baseScale);
        cy = y;
      } else {
        const center = cx + mapShift() / (zoom * baseScale);
        zoom = Math.max(.8, Math.min(900, zoom * (id === 'in' ? 2 : .5)));
        cx = center - mapShift() / (zoom * baseScale);
      }
      card(null);
      shell?.map.card(null);
      refresh = true;
    },
  });
  function mapShift() {
    return device.pc ? 215 * device.unit : 0;
  }
  function islandScale() {
    return .95*Math.min((innerWidth-mapShift()*2)/(geo.w*200),innerHeight/(geo.h*200));
  }
  function allRoads() {
    baseScale = islandScale();
    zoom = 1;
    cx = geo.x + geo.w*100 - mapShift()/baseScale;
    cy = geo.y + geo.h*100;
  }
  // 底图第一次打开地图时画。
  let bg = null;
  function drawRelief() {
    if (bg !== null) return;
    bg = false;
    const draw = () => jobs.add(reliefMap(geo, (canvas) => {
      bg = canvas;
      refresh = true;
    }), 4, 'map');
    if (geo.base800) draw();
    geo.complete().then(draw).catch(console.error);
  }
  const arrow = (ctx, x, y, angle) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6.5, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6.5, 7);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = theme.k;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  };
  function routeLine(ctx, filter) {
    const nav = route();
    if (!nav) return;
    ctx.beginPath();
    for (const p of nav.parts) {
      if (filter && !filter(p.s)) continue;
      ctx.moveTo(p.s.x + p.s.dx * p.a, -p.s.y - p.s.dy * p.a);
      ctx.lineTo(p.s.x + p.s.dx * p.b, -p.s.y - p.s.dy * p.b);
    }
    const width=ctx.lineWidth;
    ctx.lineWidth=width*1.7;
    ctx.strokeStyle=theme.k;
    ctx.stroke();
    ctx.lineWidth=width;
    ctx.strokeStyle=theme.y;
    ctx.stroke();
  }
  /** 地图移到这里，放大到能看清一个区。 */
  function look(x, y) {
    zoom = 4;
    cx = x - (device.pc ? 210 * device.unit : 0) / (zoom * baseScale);
    cy = y;
    card(null);
    refresh = true;
  }
  function map() {
    refresh = false;
    const w = innerWidth, h = innerHeight, dense = Math.min(2, devicePixelRatio || 1),
      ctx = chart.getContext('2d'),
      k = zoom * baseScale,
      o = car();
    if (chart.width !== Math.round(w*dense)) chart.width = Math.round(w*dense);
    if (chart.height !== Math.round(h*dense)) chart.height = Math.round(h*dense);
    ctx.setTransform(dense, 0, 0, dense, 0, 0);
    ctx.fillStyle = '#0b1217';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(k, k);
    ctx.translate(-cx, cy);
    if (bg) ctx.drawImage(bg, geo.x, -geo.y - geo.h * 200, geo.w * 200, geo.h * 200);
    atlas.draw(ctx,k,zoom,cx,cy,w,h);
    atlas.scale(k,zoom,settings().unit === 'mile');
    ctx.lineWidth = 4 / k;
    routeLine(ctx);
    if (shell) shell.map.draw(ctx, k, zoom);
    else journey()?.markers(ctx, k, cx, cy, Infinity);
    if (selection) {
      ctx.beginPath();
      ctx.arc(selection.x, -selection.y, 8 / k, 0, Math.PI * 2);
      ctx.lineWidth = 2 / k;
      ctx.strokeStyle = theme.y;
      ctx.stroke();
    }
    ctx.restore();
    atlas.labels(ctx,k,zoom,cx,cy,w,h,route());
    arrow(ctx, w / 2 + (o.x - cx) * k, h / 2 - (o.y - cy) * k, o.heading);
  }
  const mapCanvas = $('#mini');
  const minimap = createMinimap({ canvas: mapCanvas, geo, roads, jobs, car, route, journey, selected, settings });
  function fillSign(el, c) {
    const hit = roads.nearest(c.x, c.y, 14);
    el.querySelector('.shield').textContent = hit?.s.edge.attr[0] || '';
    el.querySelector('.name').textContent = hit?.s.edge.attr[1] || region(c.x, c.y);
    return hit;
  }
  // 前面的弯：路牌上一个箭头、距离、建议车速。箭头的弯度跟半径走。
  let ticks = 0;
  const arrows = ['M32 54V26a9 9 0 0 1 18 0V42M41 33L50 42L59 33', 'M22 54V29H47M36 18L47 29L36 40', 'M22 54V37Q22 26 45 23M35 12L47 22L36 34', 'M24 54V40Q24 28 42 18M28 14L44 16L41 32', 'M27 54V40Q27 28 39 16M25 18L40 14L44 29'];
  function bend(c) {
    const nav = route(), run = journey()?.race, el = $('#bend');
    const n = settings().showBend && nav && Math.abs(c.speed) > 8 && (!run || (run.phase === 'running' && !run.missed)) ? nextBend(nav, nav.progress || 0, Math.abs(c.speed), c) : null;
    el.hidden = !n;
    document.body.classList.toggle('bending', !!n);
    if (!n) return;
    const shape = [20, 35, 60, 100].filter((r) => n.radius > r).length, path = el.querySelector('path');
    path.setAttribute('d', arrows[shape]);
    path.setAttribute('transform', n.dir < 0 ? 'translate(64 0) scale(-1 1)' : '');
    el.children[1].textContent = Math.round((n.speed * speedUnit(settings())[0]) / 5) * 5;
    el.children[2].textContent = Math.ceil(n.at / 10) * 10 + ' 米';
    el.classList.toggle('late', Math.abs(c.speed) ** 2 > n.speed ** 2 + 2 * (n.brake ?? 6) * n.at);
  }
  function clearSign() {
    signRequest++;
    clearTimeout(toastTimer);
    $('#toast').hidden = true;
    toastKey = '';
  }
  function toast(c, now) {
    const hit = roads.nearest(c.x, c.y, 12);
    if (!hit || hit.d > hit.s.half + 0.9) return;
    const ref = hit.s.edge.attr[0],
      area = region(c.x, c.y),
      key = (ref || area) + '/' + area;
    if (key === toastKey) return;
    clearSign();
    toastKey = key;
    if (now - (times.get(key) ?? -Infinity) < 300000) return;
    times.set(key, now);
    const id = signRequest,
      el = $('#toast');
    fillSign(el, c);
    el.hidden = true;
    const dir = Math.sin(c.heading) * hit.s.dx + Math.cos(c.heading) * hit.s.dy >= 0 ? 1 : -1;
    jobs.add(signDistances(hit, dir), -1, 'sign').then((result) => {
      if (id !== signRequest || screen !== 'drive') return;
      el.querySelector('.dist').textContent = result
        .map(([name, d]) => name + ' ' + Math.round(d / 1000) + ' 公里')
        .join('　');
      el.classList.remove('exit');
      el.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        el.classList.add('exit');
        toastTimer = setTimeout(() => (el.hidden = true), 200);
      }, 2000);
    });
  }
  function card(hit) {
    selection = hit;
    const sheet = $('.sheet');
    sheet.hidden = !hit;
    if (hit) {
      sheet.querySelector('.shield').textContent = hit.s.edge.attr[0];
      sheet.querySelector('h3').textContent = hit.s.edge.attr[1] || region(hit.x, hit.y);
    }
    $('#navigate').disabled=!hit || !!journey()?.race;
    $('#travel').disabled=!hit || !journey()?.availableRoad(hit);
    refresh = true;
  }
  function show(name) {
    if (!['drive', 'map', 'settings', 'pause', 'shell', 'home'].includes(name)) throw Error('未知界面 ' + name);
    if (name !== 'shell') shell?.closeAll();
    if (name === 'map' && screen !== 'map') mapParent = screen;
    if (name === 'settings' && screen !== 'settings') settingsParent = screen === 'home' ? 'home' : 'pause';
    if (name === 'shell' && screen !== 'shell') shellParent = screen === 'home' ? 'home' : 'pause';
    screen = name;
    if (name === 'home') homeUI?.open();
    else homeUI?.close();
    for (const key of ['drive', 'map', 'pause', 'settings'])
      $(key === 'drive' ? '#hud' : '#' + key).hidden = key !== name;
    if (name === 'map') {
      fingers.clear();
      tap = false;
      drawRelief();
      allRoads();
      atlas.open();
      card(null);
      shell?.map.card(null);
      shell?.map.chrome(() => (refresh = true), look);
      map();
    }
    if (name === 'pause') {
      sync.pause(car(), fillSign);
      sync.tiles(runActions());
      $('.tiles .go')?.focus({ preventScroll: true });
    }
    if (name === 'settings') options.render();
    else options.close();
    changeScreen(name);
    return name;
  }
  const updateDial = driveDial();
  for (const b of document.querySelectorAll('.back')) {
    b.innerHTML = icon('back');
    b.onclick = () => show(screen === 'map' ? mapParent : 'pause');
  }
  $('#camera-button').onclick = () => {
    const modes = ['chase', 'near', 'hood', 'cockpit'];
    changeSetting('camera', modes[(modes.indexOf(settings().camera) + 1) % 4]);
  };
  $('#open-map').onclick = () => show('map');
  $('#pause-button').onclick = () => show('pause');
  $('#navigate').onclick = () => {
    try {
      selectNav(selection);
      show('drive');
    } catch (err) {
      $('.sheet h3').textContent = err.message;
    }
  };
  $('#travel').onclick = () => {
    travel(selection);
    show('drive');
  };
  const shell = shellUI.createShell({
    journey,
    getCar: car,
    roads,
    selectNav,
    startEvent,
    startFinale,
    startTrip,
    travelRoad: (hit) => {
      travel(hit);
      show('drive');
    },
    show,
    camera: photo,
  });
  shell.map.mount($('#map'));
  const homeUI = shellUI.home({
    geo,
    journey,
    roads,
    getCar: car,
    show,
    fillSign,
    openShell: (name) => shell.open(name, 'home'),
    startEvent,
    takeCar,
    startTrip,
    inRun: () => !!runActions().restart,
    navTo: (xy) => {
      try {
        selectNav(snapRoad(roads, ...xy));
        show('drive');
        return true;
      } catch (err) {
        console.warn(err.message);
        return false;
      }
    },
  });
  const sync = shellUI.driveMenus({ $, icon, settings, show, journey, shell });
  const options = settingsPage({
    root: $('#settings'), settings, change: changeSetting, reset: resetSettings, wipe: wipeSave, replay: replayOpening,
    trackTitle, skipTrack, racing: () => !!journey()?.race, back: () => show(settingsParent),
  });
  const fingers = new Map();
  let tap = false;
  function at(x, y) {
    const k = zoom * baseScale;
    return [cx + (x - innerWidth / 2) / k, cy - (y - innerHeight / 2) / k];
  }
  function gesture() {
    const a = [...fingers.values()],
      b = a[1] || a[0];
    return [(a[0].x + b.x) / 2, (a[0].y + b.y) / 2, Math.hypot(a[0].x - b.x, a[0].y - b.y)];
  }
  chart.onpointerdown = (e) => {
    chart.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    tap = fingers.size === 1;
  };
  chart.onpointermove = (e) => {
    const p = fingers.get(e.pointerId);
    if (!p) return;
    const [x, y, sep] = gesture(),
      old = at(x, y);
    p.x = e.clientX;
    p.y = e.clientY;
    if (Math.hypot(p.x - p.sx, p.y - p.sy) > 5) tap = false;
    const [nx, ny, ns] = gesture();
    if (sep > 1) zoom = Math.max(0.8, Math.min(900, (zoom * ns) / sep));
    const next = at(nx, ny);
    cx += old[0] - next[0];
    cy += old[1] - next[1];
    refresh = true;
  };
  chart.onpointerup = (e) => {
    if (tap) {
      const spot = shell?.map.pick(at, baseScale * zoom, e.clientX, e.clientY);
      shell?.map.card(spot);
      if (spot) card(null);
      else {
        const [x, y] = at(e.clientX, e.clientY);
        const hit = snapRoad(roads, x, y);
        card(hit.d * baseScale * zoom < 20 ? hit : null);
      }
      refresh = true;
    }
    tap = false;
    fingers.delete(e.pointerId);
  };
  chart.onpointercancel = (e) => {
    tap = false;
    fingers.delete(e.pointerId);
  };
  chart.onwheel = (e) => {
    e.preventDefault();
    const p = at(e.clientX, e.clientY);
    zoom = Math.max(0.8, Math.min(900, zoom * Math.exp(-e.deltaY * 0.0018)));
    const n = at(e.clientX, e.clientY);
    cx += p[0] - n[0];
    cy += p[1] - n[1];
    refresh = true;
  };
  addEventListener('resize', () => {
    refresh = true;
    if (screen === 'map') {
      if (zoom === 1) allRoads();
      else baseScale = islandScale();
    }
    if (innerHeight > innerWidth && screen === 'drive') show('pause');
  });
  document.body.classList.add('landscape');
  window.screen.orientation?.lock?.('landscape').catch(() => {});
  sync();
  function back() {
    if (screen === 'home') homeUI.back();
    else if (screen === 'settings') show(settingsParent);
    else if (screen === 'shell') { if (!shell.back?.()) show(shellParent); }
    else if (screen === 'map') show(mapParent);
    else show(screen === 'drive' ? 'pause' : 'drive');
  }
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape') back();
    if (screen === 'settings' && !e.repeat && (e.code === 'KeyQ' || e.code === 'KeyE')) options.page(e.code === 'KeyE' ? 1 : -1);
  });
  return {
    show,
    page: (dir) => screen === 'settings' ? options.page(dir) : screen === 'shell' && shell.page?.(dir),
    sync,
    back,
    clearSign,
    openPhoto: () => shell.open('photo'),
    openShell: (name, from, tab) => shell.open(name, from, tab),
    get screen() {
      return screen;
    },
    tick(now, visible = true) {
      if (screen === 'settings') options.updateTrack();
      if (screen === 'map') {
        if (refresh) map();
        return;
      }
      if (screen !== 'drive') return;
      $('#hud').hidden = !visible;
      if (!visible) return;
      const c = car();
      if (++ticks % 6 === 0) bend(c);
      updateDial(c, settings());
      minimap(others());
      if (c.inside) c.cockpit?.navigate?.(mapCanvas, c, now, settings().showMap, settings().unit === 'mile');
      if (now - lastHud < 95) return;
      lastHud = now;
      if (!journey()?.race) toast(c, now);
    },
  };
}
