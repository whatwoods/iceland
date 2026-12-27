import { canSave, canNote, saveImage, postNote } from './host.js';

import { at, coast, line, trace } from './ring-chart.js';
import { duration } from './game/ring-road.js';

export function certificateCanvas(record) {
  const image = document.createElement('canvas');
  image.width = 1680;
  image.height = 960;
  const g = image.getContext('2d');
  const white='#f4f5ed', muted='#a6b4bd', accent='#ffcd36', ink='#10191d';
  const rectangle=(x,y,w,h,c)=>{g.fillStyle=c; g.fillRect(x,y,w,h);};
  const text=(s,x,y,size,c=white,width=1500,font='Gale, sans-serif')=>{
    g.font=size+'px '+font;
    g.fillStyle=c; g.fillText(s,x,y,width);
  };
  const bg=g.createLinearGradient(100,900,1460,0);
  bg.addColorStop(0,'#0e1519'); bg.addColorStop(.54,'#16242e'); bg.addColorStop(1,'#264153');
  rectangle(0,0,1680,960,bg);
  g.save();
  g.translate(630,68); g.scale(1.45,1.45);
  g.lineWidth=.65;
  g.strokeStyle='#daeaf314';
  for(let n=-1;n<14;n++) {
    g.beginPath(); g.moveTo(n*60,20); g.lineTo(n*60,539); g.stroke();
    g.beginPath(); g.moveTo(40,n*60); g.lineTo(717,n*60); g.stroke();
  }
  g.lineJoin='round';
  trace(g,coast);
  g.fillStyle='#355360'; g.fill(); g.lineWidth=1.5; g.strokeStyle='#608293'; g.stroke();
  trace(g,line); g.strokeStyle=accent; g.lineWidth=3.6; g.stroke();
  for (const [x,y] of at) {
    g.beginPath(); g.arc(x,y,6.4,0,2*Math.PI);
    g.fillStyle=ink; g.fill(); g.lineWidth=2.5; g.strokeStyle=white; g.stroke();
  }
  g.restore();
  const flag=(x,y,w,h,c)=>{
    g.save(); g.translate(x,y); g.transform(1,0,-.25,1,0,0);
    rectangle(0,0,w,h,c); g.restore();
  };
  flag(101,79,90,70,accent); text('1',124,136,60,ink);
  text('冰岛环线',213,135,50);
  text('绕岛证书',76,320,125);
  text('H R I N G V E G U R     /     I C E L A N D',88,383,27,muted);
  rectangle(86,455,566,2,'#56717d');
  text('一号公路行驶里程',88,525,36,muted);
  const number=record.km.toFixed(1);
  text(number,76,672,150,accent,495);
  text('公里',592,666,43);
  text('13  /  13  站',89,764,45);
  text(duration(record.seconds),391,764,45);
  flag(84,835,1535,4,white); flag(84,835,312,4,accent);
  text('完成日期     '+record.date,85,902,31);
  g.textAlign='right';
  text('全程    '+record.days+' 天',1599,902,31);
  text('© OpenStreetMap contributors',1599,809,17,muted,440,'sans-serif');
  return image;
}
/** 存图或发笔记，成功回 true。 */
export async function sendImage(url, { name = '绕岛证书', action = 'save' } = {}) {
  try {
    if (action === 'note' && canNote()) await postNote(url, '冰岛环线', name);
    else if (canSave()) await saveImage(url);
    else {
      const a = document.createElement('a');
      a.download = name + '.jpg';
      a.href = url;
      a.click();
    }
    return true;
  } catch (error) {
    console.warn(error);
    return false;
  }
}
export { canNote };
