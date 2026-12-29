import { noise } from './site-mesh.js';

// 游动轨迹与岸线分开采样。海豹和鲸在海里，天鹅只在水面足够宽的内陆水域。
export function waterAnimals(ground) {
  const { geo } = ground, list = [];
  let cells = new Map(), stamp;
  function spawn(i,j,summer) {
    const seed = noise(i,j), x = (i+.26+.48*seed)*240, y = (j+.26+.48*noise(j,i))*240;
    const type = geo.type(x,y);
    if (type>1 || type===1 && !summer) return [];
    const d = geo.coastDistance(x,y);
    const kind = type===1 ? 'swan' : d < -104 && d > -390 && seed<.39 ? 'whale'
      : d<0 && d>-148 ? 'seal' : null;
    if (!kind) return [];
    const whale = kind==='whale', radius = whale ? 36 : 9, flock = [];
    for (let k=0; k<12; k++) {
      const px = x+Math.cos(k*Math.PI/6)*(radius+6), py = y+Math.sin(k*Math.PI/6)*(radius+6);
      if (geo.type(px,py)!==type || geo.waterDepth(px,py)<.25 || ground.roads.nearest(px,py,16)) return [];
    }
    for (let k=0; k<(whale ? 1 : 2); k++) {
      flock.push({kind, swim:true, seed, x,y, x0:x,y0:y, time:0, radius:radius-k*3,
        phase:seed*6.28+k*.55, size:(whale ? 3.1 : 1)*(.92+.15*seed), bank:0, pitch:0, dive:0});
    }
    return flock;
  }
  function update(car,season,dt) {
    if (!geo.coastDistance) return;
    const ix = Math.floor(car.x/240), iy = Math.floor(car.y/240);
    const key = ix+','+iy+','+season;
    if (key!==stamp) {
      const old = cells;
      cells = new Map();
      list.length = 0;
      for (let i=ix-2; i<=ix+2; i++) for (let j=iy-2; j<=iy+2; j++) {
        const id = i+j*8192+season;
        const group = old.get(id) || spawn(i,j,season==='summer');
        cells.set(id,group);
        list.push(...group);
      }
      stamp = key;
    }
    for (const a of list) {
      const whale = a.kind==='whale', swan = a.kind==='swan';
      const near = Math.hypot(a.x-car.x,a.y-car.y)<(car.horn>0 ? 68 : 28);
      a.time += dt;
      a.phase += dt*(whale ? .085 : swan ? .071 : .19)*(near ? 2 : 1);
      a.x = a.x0+a.radius*Math.cos(a.phase);
      a.y = a.y0+a.radius*Math.sin(a.phase);
      a.angle = -a.phase;
      const t = a.time*(whale ? .31 : .59)+a.seed*7;
      const target = near || (!swan && Math.sin(t)<(whale ? -.12 : -.72));
      a.dive += (Number(target)-a.dive)*Math.min(1,dt*(near ? 9 : 2));
      a.pitch = swan ? 0 : (whale ? .16 : .065)*Math.cos(t)+.32*a.dive;
      const freeboard = swan ? .012 : whale ? .035 : -.12;
      a.h = ground.height(a.x,a.y)+a.size*(.025*Math.sin(2*t)+freeboard-a.dive*(swan ? 0 : .78));
    }
  }
  return { list, update };
}
