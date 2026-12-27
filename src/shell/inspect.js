// 独立赏车可看未拥有的车，不进购买和改装流程。翻页沿用筛选后的车单。
import { printCar } from './car-print.js';
import { sendImage } from '../share.js';
import { testStand } from '../audio/audition.js';
import { makeSpec } from '../drive/specs.js';
import geometry from '../generated/garage.js';
import { cars } from '../drivetrain.js';
import { h, iconButton, grade } from './kit.js';
import './inspect.css';

const fmt = n => String(n).padStart(2, '0');
const focus = e => e.focus({ preventScroll:true });
const glyph = path => h('i', {html:'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>'});

export function inspector(root, stage, actions, step, fitTitle) {
  let item, stand, seated = false, pointer = null;
  const launch = h('button.gr-inspect', { 'data-k':'inspect', onclick:open },
    glyph('M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5'), '赏车');
  const name = h('h2'), number = h('b.num'), plate = h('div.st-plate'), facts = h('div.st-facts');
  const status = h('div.st-note',{role:'status'});
  const outside = h('button', { 'data-k':'outside', onclick:()=>view(false) }, '外观');
  const cabin = h('button', { 'data-k':'cabin', onclick:()=>view(true) }, '驾驶舱');
  const sound = h('button.st-sound', { 'data-k':'rev', 'aria-label':'按住试音' },
    glyph('M3 10v4m4-8v12m5-15v18m5-13v8m4-6v4'), h('span', null, '按住试音'));
  const bar = h('i'), rpm = h('b.num');
  const meter = h('div.st-dial',null,h('div',null,rpm, h('small.num', null,'RPM')),h('span',null,bar));
  const leave = iconButton('back','返回车库',()=>close());
  const shutter = iconButton('photo','拍摄车卡',capture,'.st-shutter');
  const night = h('button.st-night',{'data-k':'night','aria-pressed':'false','aria-label':'展厅夜景',
    title:'展厅夜景',onclick:()=>{
      const on=night.getAttribute('aria-pressed')!=='true';
      night.setAttribute('aria-pressed',String(on));
      stage.lights(on);
    }},glyph('M20 14a8 8 0 0 1-10-10A8.6 8.6 0 1 0 20 14zM17 4v6m-3-3h6'));
  const viewer = h('figure.viewer.st-viewer',{hidden:true, role:'dialog','aria-label':'赏车卡片'});
  const stageUI = h('div.st-controls', null,
    h('header',null,leave,h('div.st-name', null,h('div',null,plate,name),facts)),
    h('nav.st-modes',{'aria-label':'赏车视角'},shutter,night,outside,cabin),
    h('nav.st-cars',{'aria-label':'切换车辆'},iconButton('back','上一台',()=>step(-1)), number, iconButton('next','下一台',()=>step(1))),
    h('div.st-camera',null,
      h('button',{ 'aria-label':'拉远', onclick:()=>stage.zoom(1.14) },glyph('M4 12h16')),
      h('button',{ 'aria-label':'重置视角', onclick:()=>stage.reset() },glyph('M2 10h5V5m0 5a7.5 7.5 0 1 1 .2 7M12 12h.01')),
      h('button',{ 'aria-label':'拉近', onclick:()=>stage.zoom(.88) },glyph('M4 12h16M12 4v16'))),
    h('div.st-audio',null,meter,sound), status);
  const studio = h('div.st-view', {hidden:true},stageUI,viewer);
  root.append(launch,studio);

  function dismiss() {
    if (viewer.hidden) return false;
    viewer.replaceChildren();
    viewer.hidden = true;
    stage.covered(false);
    stageUI.hidden = false;
    focus(shutter);
    return true;
  }
  function capture() {
    const { id, band, index, count } = item;
    const frame = stage.capture(id);
    if (!frame) { status.textContent='车辆载入中'; setTimeout(()=>{status.textContent='';},1300); return; }
    silence();
    const url = printCar(frame, id, facts.textContent, band, root.style.getPropertyValue('--y'), fmt(index+1), fmt(count));
    const back = iconButton('close','继续赏车',dismiss);
    const feedback = h('span',{role:'status'});
    const save = iconButton('share','保存车卡',async () => {
      if (save.disabled) return;
      save.disabled = true;
      const ok = await sendImage(url, {name:'冰岛环线 '+cars[id].name});
      feedback.textContent = ok ? '已请求保存' : '未保存';
      save.disabled = false;
    });
    viewer.replaceChildren(h('img',{src:url,alt:cars[id].name+' 赏车卡片'}),h('div.v-btns',null,back,save,feedback));
    stageUI.hidden = true;
    viewer.hidden = false;
    stage.covered(true);
    focus(back);
  }

  function draw(state) {
    if (stand !== state) return;
    const n = Math.round(state.tel.rpm);
    if (rpm.textContent !== String(n)) {
      rpm.textContent = String(n);
      bar.style.transform = 'scaleX(' + Math.min(1,n/state.spec.engine.redline) + ')';
      meter.classList.toggle('limiting', n>state.spec.engine.redline*.93);
    }
    sound.classList.toggle('held', state.pressed);
  }
  function release() {
    pointer = null;
    stand?.release();
  }
  function silence() {
    release();
    stand?.stop();
  }
  function press(seconds) {
    if (stand) stand.press(seconds);
  }
  sound.oncontextmenu = e => e.preventDefault();
  sound.onpointerdown = e => {
    if (e.button || pointer !== null) return;
    pointer = e.pointerId;
    sound.setPointerCapture(pointer);
    press();
  };
  sound.onpointerup = sound.onpointercancel = sound.onlostpointercapture = e => {
    if (pointer === e.pointerId) release();
  };
  sound.onkeydown = e => {
    if (!['Space','Enter'].includes(e.code)) return;
    e.preventDefault();
    if (!e.repeat) press();
  };
  sound.onkeyup = e => {
    if (['Space','Enter'].includes(e.code)) { e.preventDefault(); release(); }
  };
  sound.onblur = release;
  sound.onclick = e => {
    // 手柄和辅助控制器只派发 click，给一次短促补油。
    if (!e.detail && !e.pointerType) press(1.15);
  };
  addEventListener('blur', silence);
  document.addEventListener('visibilitychange', () => { if (document.hidden) silence(); });

  function update(id, setup, band, index, count) {
    const changed = id !== item?.id;
    item = { id, setup, band, index, count };
    if (stand && changed) present();
  }
  function present() {
    silence();
    rpm.textContent='';
    const { id, setup, band, index, count } = item;
    const spec = makeSpec(id, geometry[id].hubs, setup);
    const { engine:e } = spec;
    const kind = e.electric ? '纯电' : e.rotors ? e.rotors+' 转子' : e.cylinders+' 缸';
    stand = testStand(spec);
    name.textContent = cars[id].name;
    plate.replaceChildren(grade(band.grade),h('b.num',null,band.score));
    number.textContent = fmt(index+1)+' / '+fmt(count);
    facts.textContent = [kind,spec.drive.toUpperCase(),Math.round(e.power)+' kW',Math.round(spec.mass)+' kg'].join('　');
    actions.audition?.(stand);
    draw(stand);
    view(seated);
  }
  function modes() {
    outside.setAttribute('aria-pressed', String(!seated));
    cabin.setAttribute('aria-pressed', String(seated));
    studio.classList.toggle('st-seated', seated);
  }
  function view(inside) {
    seated = inside;
    status.textContent = '';
    modes();
    stage.inspect(stand, seated, draw, () => {
      seated = false;
      modes();
      status.textContent = '座舱未载入，点驾驶舱重试';
    });
  }
  function open() {
    if (!item || stand) return;
    night.setAttribute('aria-pressed','false');
    root.classList.add('inspecting');
    studio.hidden = false;
    seated = false;
    present();
    focus(outside);
  }
  function close(silent) {
    if (!stand) return false;
    if (dismiss() && silent !== true) return true;
    silence();
    actions.audition?.(null);
    stand = null;
    root.classList.remove('inspecting');
    studio.hidden = true;
    stage.inspect(null);
    if (!silent) { fitTitle(); focus(launch); }
    return true;
  }
  function page(dir) { if (stand) { if (viewer.hidden) step(dir); return true; } return false; }
  return {update,close,page,get active(){return !!stand;}};
}
