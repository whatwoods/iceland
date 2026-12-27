// 旅途中解锁的是相同机位的实景。只加载已有发现记录的照片；小图和全图分开，
// 浏览相册不必同时把 40 张原图都解码到内存。
import { albumImage, postcardURL } from '../game/album.js';
import { regions, byId } from '../game/career.js';
import { sendImage } from '../share.js';
import { h, iconButton } from './kit.js';
import './album.css';

const order = regions.map(r => r.id);
export function album({ progress, sites, back, navigate, actions }) {
  const root = h('section.overlay.shell#album', { hidden:true });
  const slab = h('aside.pp-slab'), wall=h('div.al-wall');
  const viewer = h('figure.viewer', { hidden:true, role:'dialog', 'aria-label':'明信片' });
  root.append(slab,iconButton('back','返回',()=>close(),'.al-back'),wall,viewer);
  document.body.append(root);
  let picked=null, seen=[], sequence=0, previous=null, oldURL=null;
  const cells=new Map();
  const has=s=>progress().discoveries.includes(s.id);
  const focus=e=>e?.focus({preventScroll:true});
  function render() {
    const list=sites().filter(s=>s.kind==='sight').sort((a,b)=>order.indexOf(a.region)-order.indexOf(b.region));
    const ids=progress().discoveries;
    seen=list.filter(has);
    cells.clear();
    wall.replaceChildren();
    for (const id of order) {
      const mine=list.filter(s=>s.region===id);
      wall.append(h('h3',null,byId[id].name,h('span.num',null,mine.filter(has).length+'/'+mine.length)));
      const row=h('div.al-row');
      for(const s of mine) {
        const unlocked=has(s);
        const cell=h('button.al-card'+(unlocked?'':'.empty'),{onclick:()=>pick(s,true),'aria-label':s.name_zh},
          unlocked?h('img',{src:postcardURL(s.id,true),loading:'lazy',alt:''}):null,h('b',null,s.name_zh));
        cells.set(s.id,cell);
        row.append(cell);
      }
      wall.append(row);
    }
    const last=seen.reduce((best,s)=>!best||ids.indexOf(s.id)>ids.indexOf(best.id)?s:best,null);
    pick(last||list[0]);
    wall.scrollTop=0;
    if (last) cells.get(last.id).scrollIntoView({block:'nearest'});
  }
  function clearFile() {
    sequence++;
    if(oldURL) URL.revokeObjectURL(oldURL);
    oldURL=null;
  }
  function pick(s,tapped=false) {
    if (tapped && picked===s && has(s)) return enlarge(s);
    picked=s;
    for (const [id,el] of cells) {
      el.classList.toggle('pick',id===s.id);
      el.setAttribute('aria-pressed',String(id===s.id));
    }
    const got=has(s);
    const details=h('p.host',null,byId[s.region].name);
    const preview=got?h('button.al-shot',{'aria-label':'放大',onclick:()=>enlarge(s)},
      h('img',{src:postcardURL(s.id,true),alt:s.name_zh})):h('div.al-shot.none',null,'还没拍到');
    const button=h('button'+(got?'':'.go'),{disabled:actions?.racing?.(),onclick:e=>navigate(s.start,e.currentTarget)},'导航');
    const save=h('button.go',{onclick:()=>saveImage(s,save,details)},'保存');
    slab.replaceChildren(
      h('div.pp-count',null,h('strong.num',null,String(seen.length)),h('span',null,'/'+cells.size+' 张')),
      preview,h('h2',null,s.name_zh),details,
      h('footer',null,got?save:null,button));
  }
  async function saveImage(s,button,info) {
    if(button.disabled)return;
    button.disabled=true;
    try {
      const blob=await albumImage(s.id);
      const data=await new Promise((ok,no)=>{
        const reader=new FileReader();
        reader.onload=()=>ok(reader.result);
        reader.onerror=()=>no(reader.error);
        reader.readAsDataURL(blob);
      });
      info.textContent=await sendImage(data,{name:'冰岛环线 '+s.name_zh})?'已请求保存':'未保存';
    } catch { info.textContent='照片未载入，点保存重试'; }
    finally {button.disabled=false;}
  }
  function dismiss() {
    if(viewer.hidden)return false;
    clearFile();
    viewer.hidden=true;
    viewer.replaceChildren();
    const cell=cells.get(picked.id);
    cell?.scrollIntoView({block:'nearest'});
    focus(previous?.isConnected?previous:cell);
    previous=null;
    return true;
  }
  function enlarge(s) {
    if(!has(s))return;
    if (viewer.hidden) previous=document.activeElement;
    clearFile();
    const mine=sequence;
    const img=h('img',{src:postcardURL(s.id,true),alt:s.name_zh});
    const note=h('span',{role:'status'});
    const exit=iconButton('close','回到相册',dismiss);
    const save=iconButton('share','保存明信片',()=>saveImage(s,save,note));
    const i=seen.indexOf(s);
    viewer.replaceChildren(img,
      h('figcaption',null,s.name_zh, h('small',null,(i+1)+' / '+seen.length)),
      h('div.v-btns',null,exit,
        seen.length>1?iconButton('back','上一张',()=>page(-1)):null,
        seen.length>1?iconButton('next','下一张',()=>page(1)):null,save,note));
    viewer.hidden=false;
    focus(exit);
    albumImage(s.id).then(async blob=>{
      if(mine!==sequence)return;
      const full=new Image();
      full.src=oldURL=URL.createObjectURL(blob);
      await full.decode();
      if(mine===sequence)img.src=full.src;
    }).catch(()=>{if(mine===sequence)note.textContent='原图暂未载入';});
  }
  function page(d) {
    if(viewer.hidden||seen.length<2)return false;
    const i=(seen.indexOf(picked)+d+seen.length)%seen.length;
    pick(seen[i]); enlarge(seen[i]);
    return true;
  }
  let origin;
  viewer.onpointerdown=e=>{origin=e.target.tagName==='IMG'?[e.clientX,e.clientY]:null;};
  viewer.onpointercancel=()=>{origin=null;};
  viewer.onpointerup=e=>{
    if(!origin)return;
    const dx=e.clientX-origin[0],dy=e.clientY-origin[1];
    if(Math.abs(dx)>55&&Math.abs(dx)>1.5*Math.abs(dy))page(dx<0?1:-1);
    origin=null;
  };
  addEventListener('keydown',e=>{
    if(root.hidden||viewer.hidden||e.repeat)return;
    const d=['ArrowLeft','PageUp'].includes(e.code)?-1:['ArrowRight','PageDown'].includes(e.code)?1:0;
    if(d){e.preventDefault();page(d);}
  });
  function open() {
    root.hidden=false;
    viewer.hidden=true;
    render();
  }
  function close(silent) {
    if(root.hidden)return;
    clearFile();
    root.hidden=true;
    viewer.hidden=true;
    viewer.replaceChildren();
    wall.replaceChildren();
    slab.replaceChildren();
    cells.clear();
    seen=[];
    previous=picked=null;
    if(silent!==true) back();
  }
  return {root,open,close,dismiss,page};
}
