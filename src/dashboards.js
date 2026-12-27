// 在保留原车内饰的型号上，按方向盘枢轴到表圈的毫米数放置仪表。
// 坐标为左、上、前；最后两个数为半径和表盘沿竖向每米向前倾斜多少米。
const rpm = 'rpm', speed = 'speed', gas = 'gas', gear = 'gear';
export const originalDials = {
  D: [[rpm,88,27,210,41,.41],[speed,-93,27,210,41,.41]],
  C: [[rpm,56,23,269,51,.44],[speed,-68,23,269,51,.44]],
  box: [[rpm,111,24,208,52,.36],[speed,-114,19,208,52,.35],[gas,-4,46,223,31,.38]],
  open: [[gas,101,32,256,44,.19],[rpm,-6,51,258,48,.18],[speed,-112,32,257,44,.19]],
  pickup: [[rpm,65,38,234,54,.1],[gear,-9,38,233,20,.1],[speed,-80,48,234,53,.1]],
  awd: [[gear,76,29,276,31,.3],[rpm,-13,29,276,45,.3],[speed,-106,22,274,41,.3]],
  coupe: [[rpm,81,29,181,58,-.1],[speed,-82,39,181,58,-.1]],
  gt: [[gear,85,56,219,30,.18],[rpm,2,61,221,48,.18],[speed,-80,56,217,32,.18]],
  buggy: [[rpm,73,-26,214,50,.2],[gear,-5,-26,213,26,.2],[speed,-78,-10,214,49,.2]],
  ev: [[speed,-303,52,62,45,.22],[gear,-303,-24,45,24,.22]],
  classic: [[speed,223,58,242,41,.18],[rpm,6,53,249,37,.12],[gas,137,2,252,26,.18]],
  super: [[gear,76,62,204,27,.36],[rpm,0,58,203,43,.37],[speed,-84,51,202,30,.37]],
};

// 数字仪表外框。遮住烘在底图上的驻车挡和静态指针，留出实体表罩与方向盘。
export const binnacles = {
  pickup: [-9,38,236,142,54,.1],
  buggy: [-6,-26,217,141,55,.2],
  super: [0,56,206,114,43,.36],
  gt: [2,58,223,120,41,.18],
};

// 显示屏中心和半宽、半高为毫米，最后一项为玻璃的倾斜率。
const dashboards = {
  D: [-336,67,224,93,43,.32], open: [-390,73,169,75,45,.08],
  pickup: [-377,36,237,154,57,.098], gt: [-374,69,211,88,48,.3],
  buggy: [-463,-12,93,121,72,.135], ev: [-469,18,60,94,99,.221],
};

// 同一块屏至多每秒传六张小图。行驶时复用 HUD 的实况路网、目标、导航路线和车流，
// 不另取地形或请求地图瓦片。屏幕随驾驶舱销毁，车外和菜单不刷新。
import * as T from 'three';
const compass = ['N','NE','E','SE','S','SW','W','NW'];
export function navigation(id, pivot, parent, style, offset) {
  const [x,y,z] = pivot;
  const generic = !originalDials[id] && (style === 'sport' || style === 'gt');
  const shape = dashboards[id] || (generic ? [-x*1000,40,offset*1000-247,105,43,.077] : null);
  if (!shape) return;
  const [a,b,c,w,h,slope] = shape;
  const cv = document.createElement('canvas');
  cv.width = w > h ? 320 : 176;
  cv.height = Math.round(cv.width*h/w);
  const ctx = cv.getContext('2d');
  const map = new T.CanvasTexture(cv);
  map.colorSpace = T.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = map.magFilter = T.LinearFilter;
  const mat = new T.MeshBasicMaterial({ map, toneMapped:false, side:T.DoubleSide });
  const geo = new T.PlaneGeometry(w/500,h/500);
  const display = new T.Mesh(geo,mat);
  // 从驾驶员朝 +z 看，+x 在屏幕左侧。
  display.rotation.order = 'XYZ';
  display.rotation.set(Math.atan(slope), Math.PI, 0);
  display.position.set(x+a*.001,y+b*.001,z+c*.001);
  display.name = 'navigator';
  display.visible = false;
  parent.add(display);
  let next = 0, lastMap;
  const W = cv.width, H = cv.height;
  return {
    draw(road, car, now, showMap, miles) {
      if (now < next && showMap === lastMap) return;
      next = now + 1000/6;
      lastMap = showMap;
      const vel = Math.round(Math.abs(car.speed)*(miles ? 2.236936 : 3.6));
      const heading = Math.round(car.heading*180/Math.PI % 360 + 360) % 360;
      const wide = W > H;
      const side = wide ? Math.min(Math.floor(W*.53),H) : W;
      ctx.fillStyle = '#08131b';
      ctx.fillRect(0,0,W,H);
      if (showMap && road.width > 0) ctx.drawImage(road,0,0,side,side);
      if (!wide && showMap) {
        ctx.fillStyle = '#182126';
        ctx.fillRect(0,side,W,H-side);
      } else {
        const l = showMap ? side : 0, m = (W-l)*.5+l;
        const size = Math.round(Math.min(H*.44, (W-l)*.43));
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = 'bold '+Math.round(H*.14)+'px sans-serif';
        ctx.fillStyle = '#78dfeb';
        ctx.fillText(compass[Math.round(heading/45)%8]+'  '+String(heading).padStart(3,'0')+'°',m,H*.17);
        ctx.font = 'bold '+size+'px sans-serif';
        ctx.fillStyle = '#f0f8ff';
        ctx.fillText(String(vel),m,H*.54);
        ctx.font = 'bold '+Math.round(H*.14)+'px sans-serif';
        ctx.fillStyle = '#b2c3cb';
        ctx.fillText(miles ? 'mph' : 'km/h',m,H*.83);
      }
      map.needsUpdate = display.visible = true;
    },
    dispose() { geo.dispose(); mat.dispose(); map.dispose(); },
  };
}
