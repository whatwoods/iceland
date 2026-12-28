import { cars } from './drivetrain.js';
import { convoyVehicles } from './convoy-vehicles.js';
import styles from './convoy.css?inline';

const errors = {
  code:'请输入 6 位房间码', full:'车队已满', expired:'房间不存在或已过期',
  state:'车辆还未就绪', retry:'请重新创建房间'
};
async function request(data) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch('/api/convoy', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),
      signal:controller.signal, keepalive:data.action === 'leave'
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  } finally { clearTimeout(timer); }
}

export function createConvoy({ scene, jobs, env, car, ui, allowed, meet, invitation }) {
  const style = document.createElement('style');
  style.textContent = styles;
  document.head.append(style);
  const fleet = convoyVehicles(scene,jobs,env);
  const menu = document.createElement('dialog');
  menu.id = 'convoy';
  menu.setAttribute('aria-labelledby','convoy-name');
  menu.innerHTML = `
    <header><h2 id="convoy-name">联机车队</h2><b>自由驾驶 · 4 人</b><button data-close aria-label="关闭">×</button></header>
    <form>
      <button type="button" class="primary" data-create>创建车队</button>
      <div><input name="code" aria-label="房间码" placeholder="6 位房间码" maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false" required><button>加入车队</button></div>
    </form>
    <section hidden>
      <div class="share"><strong></strong><button data-copy>复制邀请</button></div>
      <input data-link readonly hidden aria-label="邀请链接">
      <ol></ol>
      <footer><button data-leave>离队</button><button data-meet>会合</button><button data-close class="primary">继续驾驶</button></footer>
    </section>
    <p role="status"></p>`;
  document.body.append(menu);
  const find = s => menu.querySelector(s);
  const form = find('form'), code = form.elements.code, message = find('[role=status]');
  const entry = document.createElement('button');
  entry.className = 'icon-btn convoy-entry';
  entry.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19a11 11 0 0 1 0-14m16 0a11 11 0 0 1 0 14M8 16a6 6 0 0 1 0-8m8 0a6 6 0 0 1 0 8"/><circle cx="12" cy="12" r="1.5"/></svg><b>联机</b>';
  const hud = entry.cloneNode(true);
  document.querySelector('.home-front').append(entry);
  document.querySelector('.hud-keys').prepend(hud);
  let session, timer, returning, pending = false, failures = 0, notice = '';
  const state = () => {
    const v = car();
    return {model:v.id, paint:v.bodyCoat.value.getHex(), x:v.x, y:v.y, h:v.h+v.lift,
      heading:v.heading, pitch:v.pitch, roll:v.roll, brake:v.finish.brakeLamp.value,
      speed:ui.screen === 'drive' ? v.speed : 0, active:allowed()};
  };
  const partner = () => fleet.peers.find(p => p.target.active && performance.now()-p.since < 4000)?.target;
  function refresh() {
    const label = session ? (failures ? '重连中' : (1+fleet.peers.length)+'/4') : notice && !menu.open ? '已掉线' : '联机';
    for (const b of [entry,hud]) {
      b.querySelector('b').textContent = label;
      b.classList.toggle('online',!!session && !failures);
      b.setAttribute('aria-label', '联机车队 ' + label);
    }
    if (!menu.open) return;
    form.hidden = !!session;
    find('section').hidden = !session;
    message.textContent = notice;
    if (!session) return;
    find('strong').textContent = session.room;
    find('[data-meet]').disabled = !partner() || !allowed() || !!failures;
    const rows = [...fleet.peers.map(p=>p.target), {...state(),slot:session.slot}].sort((a,b)=>a.slot-b.slot);
    find('ol').replaceChildren(...rows.map(p => {
      const li = document.createElement('li'), tag = document.createElement('b');
      const meters = Math.hypot(p.x-car().x,p.y-car().y);
      tag.textContent = p.slot === session.slot ? '我' : !p.active ? '忙碌' :
        meters < 1000 ? Math.round(meters)+' 米' : (meters/1000).toFixed(1)+' 公里';
      li.append('0'+p.slot+'　'+cars[p.model].name,tag);
      return li;
    }));
  }
  function open() {
    if (menu.open) return;
    returning = ui.screen;
    if (returning === 'drive') ui.show('pause');
    menu.showModal();
    refresh();
    if (!session && code.value) code.focus();
  }
  entry.onclick = hud.onclick = open;
  for (const b of menu.querySelectorAll('[data-close]')) b.onclick = () => menu.close();
  menu.onclose = () => {
    if (returning === 'drive' && (ui.screen === 'pause' || ui.screen === 'home')) ui.show('drive');
    if (session && !failures) notice = '';
    if (!session && !pending) notice = '';
    refresh();
  };
  addEventListener('keydown', e => { if (menu.open) e.stopImmediatePropagation(); },true);
  const invite = () => location.origin + location.pathname + '?room=' + session.room;
  find('[data-copy]').onclick = async () => {
    const link = invite();
    try {
      await navigator.clipboard.writeText(link);
      notice = '邀请链接已复制';
      refresh();
    } catch {
      const el = find('[data-link]');
      el.value = link;
      el.hidden = false;
      el.select();
    }
  };
  function end(text = '') {
    clearTimeout(timer);
    session = null;
    failures = 0;
    notice = text;
    fleet.update([]);
    find('[data-link]').hidden = true;
    refresh();
  }
  function leave() {
    if (session) request({action:'leave',...session}).catch(()=>{});
    end();
  }
  find('[data-leave]').onclick = leave;
  addEventListener('pagehide',leave);
  async function sync() {
    const current = session;
    const start = performance.now();
    try {
      const result = await request({action:'sync',...current,state:state()});
      if (current !== session) return;
      fleet.update(result.peers);
      if (failures) notice = '';
      failures = 0;
    } catch (err) {
      if (current !== session) return;
      if (err.message === 'expired') return end('已断开，请重新加入车队');
      failures++;
      notice = '连接中断，正在重试';
    }
    refresh();
    const delay = failures ? Math.min(4000,500*failures) :
      document.hidden ? 1800 : Math.abs(car().speed) > 1 || fleet.peers.some(p => Math.abs(p.speed)>1) ? 240 : 550;
    timer = setTimeout(sync, Math.max(30, delay - (performance.now()-start)));
  }
  function rendezvous() {
    const peer = partner();
    if (peer && allowed() && meet(peer,session.slot)) return true;
    notice = peer ? '队友附近没有合适的公路，请稍后会合' : '队友暂时无法会合';
    refresh();
    return false;
  }
  find('[data-meet]').onclick = () => { if (rendezvous()) menu.close(); };
  async function enter(action) {
    if (pending || session || !allowed()) return;
    pending = true;
    for (const b of form.querySelectorAll('button')) b.disabled = true;
    notice = '正在连接…';
    refresh();
    try {
      const result = await request({action,room:code.value.trim().toUpperCase(),state:state()});
      if (!menu.open || !allowed()) {
        request({action:'leave',room:result.room,token:result.token}).catch(()=>{});
        return;
      }
      session = {room:result.room,token:result.token,slot:result.slot};
      notice = '';
      code.value = session.room;
      fleet.update(result.peers);
      returning = 'drive';
      if (action === 'join' && rendezvous()) menu.close();
      timer = setTimeout(sync,250);
    } catch (err) {
      notice = menu.open ? errors[err.message] || '连接失败，请重试' : '';
    } finally {
      pending = false;
      for (const b of form.querySelectorAll('button')) b.disabled = false;
      refresh();
    }
  }
  find('[data-create]').onclick = () => enter('create');
  form.onsubmit = e => { e.preventDefault(); enter('join'); };
  if (/^[A-HJ-NP-Z2-9]{6}$/.test(invitation) && allowed()) {
    code.value = invitation;
    open();
  }
  return {
    peers:fleet.peers,
    visibleCars:fleet.visibleCars,
    draw(ox,oy,dt,tier) {
      const available = allowed();
      const hidden = !available && !session;
      if (entry.hidden !== hidden) hud.hidden = entry.hidden = hidden;
      if (session) fleet.draw(ox,oy,car(),available && ui.screen === 'drive',dt,tier);
    }
  };
}
