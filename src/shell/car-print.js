// 在写字前单独绘制一次当前展厅视角，原画面没有 DOM，窄屏不会带上控件。
import credits from '../generated/credits.js';
import { cars } from '../drivetrain.js';

export function printCar(frame, id, facts, score, accent, current, count) {
  const sheet = document.createElement('canvas'), W = sheet.width = frame.width, h = frame.height;
  const ribbon = Math.round(W*.128), H = sheet.height = h+ribbon;
  const g = sheet.getContext('2d');
  g.drawImage(frame,0,0);
  const rect = (color,x,y,width,height) => { g.fillStyle=color; g.fillRect(x,y,width,height); };
  const text = (value,x,y,size,color,max,face='Gale, sans-serif') => {
    g.fillStyle=color; g.font = size+'px '+face;
    g.fillText(value,x,y,max);
  };
  const ink='#111318', white='#fff', light='#c3c8d1';
  const fade=g.createLinearGradient(0,0,0,Math.min(h*.25,W*.11));
  fade.addColorStop(0,'#07090bd9');fade.addColorStop(1,'#07090b00');
  rect(fade,0,0,W,W*.12);
  rect(ink,0,h,W,ribbon);
  const slab=(x,y,w,t,col)=>{
    const slant=t*.32;
    g.beginPath();g.moveTo(x+slant,y);g.lineTo(x+w,y);g.lineTo(x+w-slant,y+t);g.lineTo(x,y+t);
    g.fillStyle=col;g.fill();
  };
  slab(.033*W,.022*W,.062*W,.034*W,accent);
  text('01',W*.048,W*.049,.027*W,ink,W*.04);
  text('冰岛环线',W*.102,W*.048,W*.022,white,.21*W);
  g.textAlign='right';
  text('HRINGVEGUR    /    '+current+' — '+count,W*.966,W*.048,W*.014,white,.42*W);
  g.textAlign='left';
  text(cars[id].name,.034*W,h+.064*W,W*.048,white,W*.52);
  text(facts,.035*W,h+.1*W,W*.021,light,.56*W);
  slab(W*.787,h+.021*W,W*.18,W*.054,accent);
  g.textAlign='center';
  text(score.grade+'   '+score.score,.878*W,h+.06*W,W*.034,ink,.15*W);
  g.textAlign='right';
  const src=credits.find(row=>row[0]===id);
  const label = src ? '3D  '+src[3]+'  ·  Sketchfab  ·  CC BY 4.0  ·  改制' : 'ICELAND    /    1';
  text(label,.96*W,h+.106*W,.013*W,light,.40*W,'sans-serif');
  return sheet.toDataURL('image/jpeg',.95);
}
