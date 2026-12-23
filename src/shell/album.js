// 相册：四十张景点明信片。左边写选中的那张，右边是墙；没去过的只有名字，点了能导航过去。
import { albumImage } from '../game/album.js';
import { regions, byId } from '../game/career.js';
import { sendImage } from '../share.js';
import { h, iconButton } from './kit.js';
import './album.css';

const order = regions.map((r) => r.id);

export function album({ progress, sites, back, navigate }) {
  const root = h('section.overlay.shell#album', { hidden: true });
  const slab = h('aside.pp-slab'), wall = h('div.al-wall'), viewer = h('figure.viewer', { hidden: true });
  root.append(slab, iconButton('back', '返回', () => close(), '.al-back'), wall, viewer);
  document.body.append(root);
  const urls = [], pictures = new Map();
  let picked = null, cells = new Map();

  function render() {
    const p = progress(), have = (s) => p.discoveries.includes(s.id);
    const list = sites().filter((s) => s.kind === 'sight').sort((a, b) => order.indexOf(a.region) - order.indexOf(b.region));
    const got = list.filter(have);
    cells = new Map();
    wall.replaceChildren();
    for (const id of order) {
      const mine = list.filter((s) => s.region === id);
      wall.append(h('h3', null, byId[id].name, h('span.num', null, mine.filter(have).length + '/' + mine.length)));
      const row = h('div.al-row');
      for (const s of mine) {
        const cell = h('button.al-card' + (have(s) ? '' : '.empty'), { onclick: () => pick(s, true) }, have(s) ? h('img', { alt: '' }) : null, h('b', null, s.name_zh));
        cells.set(s.id, cell);
        row.append(cell);
        if (have(s))
          albumImage(s.id).then((blob) => {
            if (root.hidden) return;
            if (!blob) return cell.classList.add('empty'); // 在别的设备上拍的，也不摆空框
            const url = URL.createObjectURL(blob);
            urls.push(url);
            pictures.set(s.id, { url, blob });
            cell.firstChild.src = url;
            if (picked === s) pick(s);
          }).catch(() => {});
      }
      wall.append(row);
    }
    const first = got.at(-1) || list[0];
    slab.dataset.count = got.length;
    pick(first);
  }
  function pick(s, tapped) {
    const again = tapped && picked === s, shot = pictures.get(s.id), got = progress().discoveries.includes(s.id);
    picked = s;
    for (const [id, el] of cells) el.classList.toggle('pick', id === s.id);
    if (again && shot) return enlarge(s, shot);
    slab.replaceChildren(
      h('div.pp-count', null, h('strong.num', null, slab.dataset.count), h('span', null, '/' + cells.size + ' 张')),
      shot ? h('button.al-shot', { 'aria-label': '放大', onclick: () => enlarge(s, shot) }, h('img', { src: shot.url, alt: '' })) : h('div.al-shot.none', null, got ? '照片不在这台设备上' : '还没拍到'),
      h('h2', null, s.name_zh),
      h('p.host', null, byId[s.region].name),
      h('footer', null,
        shot ? h('button.go', { onclick: () => save(shot.blob) }, '保存') : null,
        h('button' + (shot ? '' : '.go'), { onclick: () => { close(true); navigate(s.start); } }, '导航')),
    );
    for (const el of [...slab.querySelector('footer').childNodes]) if (el.nodeType === 3) el.remove();
  }
  function save(blob) {
    const r = new FileReader();
    r.onload = () => sendImage(r.result);
    r.readAsDataURL(blob);
  }
  function enlarge(s, shot) {
    viewer.replaceChildren(
      h('img', { src: shot.url, alt: '' }),
      h('figcaption', null, s.name_zh),
      h('div.v-btns', null, iconButton('close', '关闭', () => (viewer.hidden = true)), iconButton('share', '保存', () => save(shot.blob))),
    );
    viewer.hidden = false;
  }
  function open() {
    root.hidden = false;
    viewer.hidden = true;
    render();
    wall.scrollTop = 0;
  }
  function close(silent) {
    if (root.hidden) return;
    root.hidden = true;
    for (const u of urls.splice(0)) URL.revokeObjectURL(u);
    pictures.clear();
    wall.replaceChildren();
    if (silent !== true) back();
  }
  return { root, open, close };
}
