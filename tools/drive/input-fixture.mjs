// 设备事件的最小宿主。回归脚本共用同一个 controls 实现。
import { controls } from '../../src/input/drive-input.js';
import { PAD } from '../../src/core/kit/gamepad.js';

class Element {
  constructor(key, left) {
    this.dataset = { key };
    this.rect = { left, right: left + 80, top: 270, bottom: 400, height: 130 };
    this.style = { setProperty() {} };
    this.classList = { remove() {}, toggle() {} };
    this.events = {};
  }
  addEventListener(k, f) { (this.events[k] ||= []).push(f); }
  emit(k, args) {
    const event = { target: this, currentTarget: this, preventDefault() {}, ...args };
    for (const f of this.events[k] || []) f(event);
  }
  getBoundingClientRect() { this.reads = (this.reads || 0) + 1; return this.rect; }
  setPointerCapture() {}
}

export function deviceFixture({ now, settings, act, driving, engage }) {
  const hud = new Element(), steer = new Element(), knob = new Element(), deck = new Element();
  const undo = new Element(), canvas = new Element(), win = new Element(), doc = new Element();
  const pedals = ['brake', 'gas', 'hand'].map((key, i) => new Element(key, 620 + i * 100));
  const shifts = [new Element(), new Element()];
  shifts[0].dataset.shift = '1'; shifts[1].dataset.shift = '-1';
  doc.getElementById = (id) => ({ hud, pedals: deck, 'rewind-button': undo })[id];
  doc.querySelector = () => ({ children: shifts });
  hud.querySelector = () => steer; steer.querySelector = () => knob; deck.querySelectorAll = () => pedals;
  globalThis.innerWidth = 1000;
  globalThis.addEventListener = win.addEventListener.bind(win);
  globalThis.document = doc;
  const pads = [];
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads } });
  Object.defineProperty(globalThis, 'performance', { value: { now } });
  const input = controls(canvas, { settings: () => settings, act, driving, engage });
  const press = (code) => win.emit('keydown', { code }), release = (code) => win.emit('keyup', { code });
  const touch = (el, type, id, x, y) => el.emit('pointer' + type, { pointerId: id, clientX: x, clientY: y, pointerType: 'touch' });
  const pad = { index: 0, connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })) };
  const button = (key, v) => { pad.buttons[PAD[key]] = { pressed: v > .5, value: v }; };
  const classes = new Set();
  doc.body = { classList: { add: k => classes.add(k), remove: k => classes.delete(k) } };
  return { input, win, doc, classes, steer, canvas, deck, undo, pedals, shifts, pads, pad, button, press, release, touch };
}
