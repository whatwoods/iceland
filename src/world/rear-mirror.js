import * as T from 'three';
import { cameraRange } from './camera-fade.js';

// 以驾驶员转向轴为原点。保留已有的镜框，四角按原车镜片的倾角贴合。
// 毫米制中心、半宽高，镜面沿左右、上下的斜率。
const measured = {
  D: [-308,345,170,102,23,.04,-.14], C:[-319,346,51,74,20,0,-.2],
  box:[470,311,164,108,25,-.21,-.05], open:[-344,311,-67,128,24,.29,-.08],
  pickup:[-388,392,103,107,20,.015,-.005], awd:[346,386,-130,100,27,-.23,-.04],
  coupe:[401,322,-84,91,20,-.13,-.14], gt:[-375,299,-18,92,20,.2,.03],
  buggy:[-452,323,45,81,18,.015,-.035], super:[-350,310,110,92,20,.28,-.08],
};
const height = {
  B:.388, camper:.524,
  mini: .453, giulia: .431, delta: .5, rx7: .444, s14: .4, duster: .501,
  civic: .443, m3: .485, a45: .467, f150: .559, p959: .422, r8: .428,
  baja: .493, turbo: .423, raid: .545,
};
// 直接在镜片网格裁圆角，避免矩形反射漏到黑色胶条或框外。
function pane(w, h, corner) {
  const u = w/2, v = h/2, r = corner ? Math.min(u,v)*corner : Math.min(v*.37,.009);
  const points = [0,0,0], uv = [.5,.5], indices = [];
  for (let i=0;i<4;i++) {
    const x = (i===0 || i===3 ? 1 : -1)*(u-r), y = (i<2 ? 1 : -1)*(v-r);
    for (let j=0;j<=4;j++) {
      const a = (i+j/4)*Math.PI/2;
      const px = x+r*Math.cos(a), py = y+r*Math.sin(a);
      points.push(px,py,0); uv.push(.5+px/w,.5+py/h);
      const k = i*5+j+1;
      indices.push(0,k,k===20 ? 1 : k+1);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);
  return geo;
}
function mirrorMaterial(color) {
  const mat = new T.MeshBasicMaterial({ side: T.DoubleSide, toneMapped: false, color });
  mat.onBeforeCompile = shader => {
    // 保留镜片底色和明亮灯斑，只补偿暗处被镀膜吃掉的路面细节。
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float lum=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
      diffuseColor.rgb*=1.+.85/(1.+lum*72.);`);
  };
  return mat;
}
export function mirrorGlass(id, pivot, dash, group, mount) {
  const frame = measured[id];
  if (!height[id] && !frame && !mount) return;
  const raid = id === 'baja' || id === 'raid';
  const geo = pane(frame ? frame[3]/500 : raid ? .213 : .205, frame ? frame[4]/500 : .064);
  const uv = geo.attributes.uv;
  for (let i=0;i<uv.count;i++) uv.setX(i, 1/6+uv.getX(i)*2/3);
  const glass = new T.Mesh(geo, mirrorMaterial(0xd5e2e5));
  // S14 的陡斜前挡把镜座压向座椅，959 保留的原厂镀铬外壳比重建镜座厚。
  const offset = id === 'B' ? .08 : id === 's14' ? .258 : id === 'p959' ? .016 : 0;
  if (mount) {
    glass.position.set(pivot[0]+mount[0]/1000,pivot[1]+mount[1]/1000,pivot[2]+mount[2]/1000);
  } else if (!frame) glass.position.set(id === 'B' ? .12 : 0, pivot[1] + height[id] - (raid ? .046 : .063) + (id === 's14' ? .012 : 0),
    dash - (raid ? .173 : .158) - offset);
  if (frame) {
    const [x,y,z,,,sx,sy] = frame;
    glass.position.set(pivot[0]+x/1000,pivot[1]+y/1000,pivot[2]+z/1000);
    const pos = geo.attributes.position;
    for (let i=0;i<pos.count;i++) pos.setZ(i,pos.getX(i)*sx+pos.getY(i)*sy);
  }
  glass.name = 'rearMirror';
  glass.visible = false;
  group.add(glass);
  return glass;
}

// 原车两侧镜片的中心、可见宽高（毫米）、水平方向与垂直方向斜率（百分数）、圆角。
// 刻意退入框内几毫米。老款翼子板镜离驾驶员更远，仍用原来的位置和朝向。
const wings = {
  D:[799,1130,429,191,145,-32,0,.17],
  C:[744,924,237,125,69,-39,12,.32],
  box:[910,1376,794,110,182,-38,12,.38],
  open:[878,872,6,146,91,-38,9,.53],
  pickup:[1007,1378,701,155,133,-34,0,.36],
  camper:[861,1238,1669,229,137,-28,0,.30],
  awd:[868,930,569,154,86,-25,-3,.38],
  B:[1108,1450,590,119,231,-39,0,.31],
  coupe:[831,842,1167,62,60,0,0,1],
  gt:[962,998,106,181,102,-42,3,.76],
  buggy:[1078,1437,1055,190,149,-48,8,.27],
  ev:[997,936,650,170,108,-49,1,.41],
  classic:[780,925,223,91,90,-20,19,.98],
  super:[1030,795,444,178,84,-37,15,.61],
  mini:[838,1016,321,199,149,-31,-1,1],
  delta:[728,898,514,100,99,-1,-4,.37],
  rx7:[923,879,139,158,82,-52,3,.45],
  s14:[883,953,374,175,87,-43,0,.61],
  stratos:[813,823,338,85,68,-1,3,.94],
  duster:[915,1113,657,132,108,-35,7,.52],
  civic:[905,999,537,191,116,-56,-1,.93],
  m3:[848,959,488,151,103,-49,0,.94],
  a45:[899,982,437,157,77,-27,-6,.37],
  wrangler:[908,1777,93,102,141,-17,0,.21],
  testa:[852,835,437,145,100,-21,0,.99],
  p959:[789,961,296,134,105,-31,6,.78],
  r8:[923,882,551,176,104,-28,0,.64],
  baja:[686,1554,478,178,184,-53,43,.99],
  turbo:[924,906,272,158,105,-52,0,.78],
  raid:[977,1489,880,173,136,-56,-1,.22],
};

// 同一次广角后视绘制，内镜取中间 2/3，外镜各自对准同侧相邻车道。
export function doorMirrors(id, group) {
  const row = wings[id];
  if (!row) return [];
  const [x,y,z,w,h,sx,sy,corner] = row;
  const result = [];
  // Stratos 原模仅驾驶侧有镜座。
  for (const side of id === 'stratos' ? [1] : [1,-1]) {
    const g = pane(w/1000, h/1000, corner);
    const {position:p, uv} = g.attributes;
    const span = Math.min(.404, Math.max(.214, .21*w/h));
    for (let i=0; i<p.count; i++) {
      p.setZ(i, (side*p.getX(i)*sx + p.getY(i)*sy)*.01);
      uv.setXY(i, .5 + side*.246 + (uv.getX(i)-.5)*span, .47 + (uv.getY(i)-.5)*.90);
    }
    const glass = new T.Mesh(g, mirrorMaterial(0xc5d3de));
    glass.position.set(side*x/1000,y/1000,z/1000);
    glass.name = side > 0 ? 'leftMirror' : 'rightMirror';
    glass.visible = false;
    group.add(glass);
    result.push(glass);
  }
  return result;
}

export function showReflection(glass, texture) {
  if (glass.material.map !== texture) {
    glass.material.map = texture;
    glass.material.needsUpdate = true;
  }
  glass.visible = true;
}

// 看车身正后方，按全景的宽高比绘制。玻璃在驾驶员前方，背面 UV 自带镜像。
// 第 1、3 层是原有倒影用景物，第 6 层只有天空、车流和赛事物件，不画玩家自己。
export function rearMirror(renderer, scene, land, coarseGeometry) {
  const eye = new T.PerspectiveCamera(23, 4.8, .12, 17000);
  eye.layers.set(1); eye.layers.enable(3); eye.layers.enable(6);
  const temp = new T.Vector3(), last = new T.Vector3();
  const target = new T.WebGLRenderTarget(384, 80, {
    type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter,
  });
  let owner, next = 0;
  return function reflect(car, camera, enabled, now, jump) {
    const cab = car.cockpit, panes = cab?.mirrors;
    const changed = owner !== cab;
    if (owner && changed) for (const glass of owner.mirrors) glass.visible = false;
    owner = cab;
    if (!panes?.length) return false;
    if (!enabled || !car.inside || !car.body.visible) {
      for (const glass of panes) glass.visible = false;
      return false;
    }
    // 全部镜面都出画时停止绘制。朝侧窗转头也能单独看外镜。
    camera.updateMatrixWorld();
    let active = false, fresh = changed || jump;
    for (const glass of panes) {
      glass.getWorldPosition(temp).project(camera);
      if (temp.z > 1 || temp.z < -1 || Math.abs(temp.x) > 1.28 || Math.abs(temp.y) > 1.20) {
        glass.visible = false;
      } else {
        active = true;
        fresh ||= !glass.visible;
        showReflection(glass, target.texture);
      }
    }
    const body = car.body;
    if (!active || (!fresh && now < next && last.distanceToSquared(body.position) < 36)) return false;
    next = now + 1000 / 20;
    last.copy(body.position);
    // 镜面共用一个观察点，居中看车后。没有内镜的敞篷车按侧镜高度抬起一点。
    if (cab.mirror) cab.mirror.getWorldPosition(eye.position);
    else {
      const p = panes[0].position;
      cab.group.localToWorld(eye.position.set(0,p.y+.14,p.z));
    }
    eye.quaternion.copy(body.quaternion);
    eye.rotateX(-.05);
    const keep = renderer.getRenderTarget(), face = renderer.getActiveCubeFace();
    const shadows = renderer.shadowMap.needsUpdate, range = cameraRange.value;
    const g = land.mesh.geometry, half = land.uniforms.ringHalf;
    const radius = half.value;
    try {
      renderer.shadowMap.needsUpdate = false;
      cameraRange.value = 0;
      land.mesh.geometry = coarseGeometry;
      half.value = 12;
      renderer.setRenderTarget(target);
      renderer.render(scene, eye);
    } finally {
      renderer.setRenderTarget(keep, face);
      land.mesh.geometry = g; half.value = radius;
      cameraRange.value = range;
      renderer.shadowMap.needsUpdate = shadows;
    }
    return true;
  };
}
