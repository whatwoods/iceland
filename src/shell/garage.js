// 车库：转台上的实车、性能条、车漆、改装、选用或购买
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { applyCarAppearance, wheelFinish } from '../car-appearance.js';
import { carGeometry } from '../fleet.js';
import { cars, colors, finishes, tune } from '../drivetrain.js';
import { h, svg, num, grade, iconButton, kr } from './kit.js';

// 0–100 km/h、极速、柏油和松软路面的侧向加速度（g）。台架写出：node tools/drive/bench.mjs --sheet
const sheet = {
  D: [10.6, 179, 1.05, 0.68],
  C: [6.3, 226, 1.1, 0.75],
  box: [11, 154, 0.98, 0.68],
  open: [6.1, 209, 1.2, 0.76],
  pickup: [8.4, 192, 1.01, 0.70],
  camper: [21, 129, 1, 0.61],
  awd: [4.2, 232, 1.09, 0.79],
  B: [7.6, 174, 0.98, 0.72],
  coupe: [5.3, 231, 1.15, 0.73],
  gt: [3.4, 291, 1.33, 0.85],
  buggy: [4, 251, 1.09, 0.85],
  ev: [3.5, 274, 1.35, 0.85],
  classic: [3.2, 270, 1.17, 0.89],
  super: [2.6, 336, 1.47, 0.93],
};
const order = Object.keys(cars);
const relicOnly = ['box', 'camper', 'coupe', 'classic'];
const clamp = (v) => Math.max(0.04, Math.min(1, v));

function ratings(id, setup = {}) {
  const [acc, top, grip, rough] = sheet[id], power = 1 + 0.12 * (setup.power || 0), tyres = setup.tyres || 0;
  const t = acc / power, v = Math.round(top * Math.cbrt(power)), g = grip * [1, 0.95, 0.92][tyres], off = rough * (tyres === 1 ? 1.1 : 1);
  const { wade } = tune(id, setup);
  return [
    ['speed', clamp(v / 340), v + ''],
    ['bolt', clamp(1 - Math.log(t / 2.4) / Math.log(23 / 2.4)), t.toFixed(1)],
    ['curve', clamp((g - 0.8) / 0.7), g.toFixed(2)],
    ['rough', clamp((off - 0.45) / 0.5), off.toFixed(2)],
    ['water', clamp(wade / 1.3), Math.round(wade * 100) + ''],
  ];
}

export function garage({ actions, progress, car, nearestCamp, navigate, back }) {
  let index = 0,
    tab = 'stats',
    renderer,
    scene,
    camera,
    group,
    raf = 0,
    spin = -0.6,
    drag = null,
    idle = 0,
    loading = 0,
    message = '',
    preview = null;
  const cache = new Map();
  const root = h('section.overlay.shell.garage#garage', { hidden: true });
  const holder = h('div.stage');
  let stage = null;
  const nameEl = h('div.g-name');
  const panel = h('div.g-panel.panel');
  const top = h('div.g-top', null, iconButton('back', '返回', () => close()), h('div.panel.wallet'));
  const arrows = h(
    'div.carousel',
    null,
    iconButton('back', '上一辆', () => step(-1)),
    iconButton('next', '下一辆', () => step(1)),
  );
  root.append(h('div.floor'), holder, top, nameEl, arrows, panel);
  document.body.append(root);

  holder.onpointerdown = (e) => {
    holder.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, spin, moved: 0 };
  };
  holder.onpointermove = (e) => {
    if (!drag) return;
    drag.moved = Math.max(drag.moved, Math.abs(e.clientX - drag.x));
    spin = drag.spin + (e.clientX - drag.x) * 0.012;
    idle = performance.now();
  };
  holder.onpointerup = holder.onpointercancel = (e) => {
    if (drag && drag.moved < 8 && Math.abs(e.clientY - drag.y) < 8) {
      const w = holder.clientWidth;
      if (e.clientX < w * 0.18) step(-1);
      else if (e.clientX > w * 0.82) step(1);
    }
    drag = null;
  };

  function ensureRenderer() {
    if (renderer) return;
    // 每次打开换一块新画布：上次关闭时已主动丢弃上下文
    stage = document.createElement('canvas');
    holder.replaceChildren(stage);
    renderer = new T.WebGLRenderer({ canvas: stage, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    scene = new T.Scene();
    const pmrem = new T.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    camera = new T.PerspectiveCamera(28, 1, 0.1, 80);
    const key = new T.DirectionalLight(0xfff3e0, 1.6);
    key.position.set(-4, 7, 5);
    scene.add(key, new T.HemisphereLight(0xdfe8f0, 0x2a2622, 0.6));
    // 车下的柔影
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d'),
      grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,.72)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const shadow = new T.Mesh(
      new T.PlaneGeometry(5.6, 7.2),
      new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.005;
    scene.add(shadow);
  }

  async function model(id) {
    if (cache.has(id)) return cache.get(id);
    const it = carGeometry(id);
    let s,
      n = 0;
    do {
      s = it.next();
      if (++n % 40 === 0) await new Promise(requestAnimationFrame);
    } while (!s.done);
    cache.set(id, s.value);
    return s.value;
  }

  function paintMaterial(id, setup) {
    const f = setup.finish || 0;
    return new T.MeshPhysicalMaterial({
      color: colors[setup.color] ?? cars[id].paint,
      vertexColors: true,
      roughness: [0.25, 0.16, 0.83][f],
      metalness: [0.4, 0.62, 0.05][f],
      clearcoat: f === 2 ? 0.04 : 1,
      clearcoatRoughness: f === 1 ? 0.045 : 0.105,
    });
  }

  function disposeGroup() {
    if (!group) return;
    scene.remove(group);
    group.traverse((o) => o.material?.dispose());
    group = null;
  }

  async function show() {
    const id = order[index],
      ticket = ++loading;
    const m = await model(id);
    if (ticket !== loading || root.hidden) return;
    disposeGroup();
    group = new T.Group();
    const setup = preview || progress().setup[id] || {};
    const bodyCoat={value:new T.Color(colors[setup.color] ?? cars[id].paint)};
    for (const [part,g] of Object.entries(m.geo)) {
      const glass=part==='glass';
      const mat=part==='paint' || part==='rear' ? paintMaterial(id,setup) :
        new T.MeshStandardMaterial({color:glass?0x536168:0xffffff,vertexColors:true,
          roughness:glass?.1:.51,metalness:glass?.10:.18,transparent:glass,opacity:glass?cars[id].windowOpacity:1});
      group.add(new T.Mesh(g,applyCarAppearance(mat,id,part,bodyCoat)));
    }
    const finishes=new Map();
    for (const w of m.wheels)
      for (const [part, g] of Object.entries(m.wheelGeo)) {
        if (!finishes.has(part)) finishes.set(part,wheelFinish(part,w.R,['box','B','buggy','pickup'].includes(id)));
        const mesh = new T.Mesh(g,finishes.get(part));
        mesh.position.set(w.x, w.y, w.z);
        mesh.scale.x = Math.sign(w.x);
        group.add(mesh);
      }
    const box = new T.Box3().setFromObject(group),
      size = box.getSize(new T.Vector3());
    group.position.y = -box.min.y;
    group.userData.radius = size.length() / 2;
    group.userData.height = size.y;
    scene.add(group);
    resize();
  }

  function resize() {
    if (!renderer) return;
    const w = stage.clientWidth,
      hgt = stage.clientHeight;
    renderer.setSize(w, hgt, false);
    camera.aspect = w / hgt;
    camera.fov = 26;
    // 按包围球取景：车转到任何角度都完整留在画面里
    const r = group?.userData.radius || 2.4,
      vf = (camera.fov * Math.PI) / 360,
      hf = Math.atan(Math.tan(vf) * camera.aspect),
      d = r / Math.sin(Math.min(vf, hf)) * 0.92,
      y = (group?.userData.height || 1.5) * 0.45;
    camera.position.set(0, y + d * 0.28, d);
    camera.lookAt(0, y, 0);
    camera.updateProjectionMatrix();
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!drag && now - idle > 2500) spin += 0.0035;
    if (group) group.rotation.y = spin;
    renderer.render(scene, camera);
  }

  function step(d) {
    index = (index + d + order.length) % order.length;
    preview = null;
    message = '';
    render();
    show();
  }

  function status(id) {
    const p = progress(),
      c = cars[id];
    if (car().id === id) return 'current';
    if (p.owned.includes(id)) return 'owned';
    if (id === 'C') return 'intro';
    if (relicOnly.includes(id)) return 'relic';
    return p.money >= c.price ? 'buy' : 'poor';
  }

  function attempt(fn) {
    Promise.resolve()
      .then(fn)
      .then(
        () => {
          message = '';
          preview = null;
          render();
          show();
        },
        (e) => {
          message = e.message;
          render();
        },
      );
  }

  function segmented(items, value, pick, disabled) {
    return h(
      'div.seg',
      null,
      items.map(([v, label, extra]) =>
        h(
          'button' + (v === value ? '.on' : ''),
          { onclick: () => pick(v), disabled: disabled || undefined },
          h('b', { html: label }),
          extra ? h('small.num', null, extra) : null,
        ),
      ),
    );
  }

  function render() {
    const p = progress(),
      id = order[index],
      c = cars[id],
      own = p.owned.includes(id),
      at = !!actions.camp(),
      setup = p.setup[id] || {},
      editable = at && car().id === id,
      st = status(id);
    top.querySelector('.wallet').replaceChildren(kr(p.money));
    nameEl.replaceChildren(
      h('h2', null, grade(c.grade), c.name),
      h('div.pi.num', null, index + 1 + ' / ' + order.length, own ? h('span', { html: svg('check') }) : null),
    );
    const tabs = h(
      'div.g-tabs',
      null,
      [
        ['stats', 'gauge'],
        ['paint', 'paint'],
        ['tune', 'wrench'],
      ].map(([k, icon]) =>
        h('button' + (tab === k ? '.on' : ''), { 'aria-label': k, html: svg(icon), onclick: () => ((tab = k), render()) }),
      ),
    );
    let body;
    if (tab === 'stats')
      body = h(
        'div.bars',
        null,
        ratings(id, setup).map(([icon, k, label]) => [
          h('span', { html: svg(icon) }),
          h('div.b', null, h('i', { style: 'width:' + (k * 100).toFixed(0) + '%' })),
          h('span.n.num', null, label),
        ]),
      );
    else if (tab === 'paint') {
      const fit = (key, v) => {
        if (!editable) {
          preview = { ...setup, ...preview, [key]: v };
          render();
          show();
          return;
        }
        attempt(() => actions.fit(key, v));
      };
      const cur = preview || setup;
      body = h(
        'div.paintbox',
        null,
        h(
          'div.swatches',
          null,
          colors.map((col, i) =>
            h('button.sw' + ((cur.color ?? -1) === i || (cur.color == null && col === c.paint) ? '.on' : ''), {
              style: 'background:#' + col.toString(16).padStart(6, '0'),
              'aria-label': 'color ' + i,
              onclick: () => fit('color', i),
            }),
          ),
        ),
        segmented(finishes.map((f, i) => [i, f]), cur.finish || 0, (v) => fit('finish', v)),
        segmented(
          Array.from({ length: 7 }, (_, i) => [i, i ? stripeIcon(i) : svg('close')]),
          cur.stripe || 0,
          (v) => fit('stripe', v),
        ),
        p.liveries.includes(id)
          ? segmented([[0, svg('car')], [1, svg('relic')]], setup.vintage || 0, (v) => fit('vintage', v), !editable)
          : null,
      );
    } else {
      const parts = setup.parts || {};
      const row = (key, icon, labels) =>
        h(
          'div.tune-row',
          null,
          h('span', { html: svg(icon) }),
          segmented(
            labels.map((l, i) => [i, l, i && !(parts[key] || [0]).includes(i) ? num(i * 4000) : '']),
            setup[key] || 0,
            (v) => attempt(() => actions.fit(key, v)),
            !editable,
          ),
        );
      body = h(
        'div.tunebox',
        null,
        row('tyres', 'tyre', ['公路', '全地形', '钉胎']),
        row('lift', 'lift', ['标准', '升高', '高位']),
        row('power', 'engine', ['原厂', 'I', 'II', 'III']),
      );
    }
    let primary;
    if (st === 'current') primary = h('button.btn.ghost', { disabled: true, html: svg('check') });
    else if (!at) {
      const camp = nearestCamp();
      primary = h(
        'button.btn.nav',
        { disabled: !camp || undefined, onclick: () => camp && navigate(camp) },
        h('span', { html: svg('camp') }),
        camp ? camp.name : '',
      );
    } else if (st === 'intro') primary = h('button.btn.ghost', { disabled: true, html: svg('flag') });
    else if (st === 'relic') primary = h('button.btn.ghost', { disabled: true, html: svg('pin') });
    else if (st === 'owned') primary = h('button.btn.primary', { onclick: () => attempt(() => actions.equip(id)) }, '选用');
    else
      primary = h(
        'button.btn.primary' + (st === 'poor' ? '.poor' : ''),
        { disabled: st === 'poor' || undefined, onclick: () => attempt(() => actions.equip(id)) },
        h('span.num', null, num(c.price)),
        h('small', null, 'KR'),
      );
    panel.replaceChildren(
      ...[tabs,
      body,
      message ? h('div.g-msg', null, message) : null,
      h('div.btns', null, primary)].filter(Boolean),
    );
  }

  function stripeIcon(i) {
    const k = [
      'M4 12h16',
      'M4 10h16M4 14h16',
      'M12 4v16',
      'M10 4v16M14 4v16',
      'M4 20 20 4',
      'M4 17h16M4 7h16',
    ][i - 1];
    return '<svg class="ico" viewBox="0 0 24 24"><path d="' + k + '"/></svg>';
  }

  function open() {
    index = Math.max(0, order.indexOf(car().id));
    tab = 'stats';
    preview = null;
    message = '';
    root.hidden = false;
    document.body.classList.add('opaque');
    ensureRenderer();
    render();
    resize();
    show();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
    addEventListener('resize', resize);
  }
  function close(silent) {
    if (root.hidden) return;
    root.hidden = true;
    document.body.classList.remove('opaque');
    cancelAnimationFrame(raf);
    removeEventListener('resize', resize);
    loading++;
    disposeGroup();
    // 关闭时释放几何和上下文，回到驾驶不占显存
    for (const m of cache.values()) {
      for (const g of Object.values(m.geo)) g.dispose();
      for (const g of Object.values(m.wheelGeo)) g.dispose();
    }
    cache.clear();
    if (renderer) {
      scene.traverse((o) => {
        o.geometry?.dispose();
        o.material?.map?.dispose();
        o.material?.dispose();
      });
      scene.environment?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer = null;
    }
    if (silent !== true) back();
  }
  return { root, open, close };
}
