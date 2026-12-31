import { fitParkedWipers } from './parked-wipers.js';
import * as T from 'three';
import { cars } from './drivetrain.js';

// 车身部位：paint 车漆，detail 其余不透明件（粗糙度、金属度、灯写在顶点上），cabin 从车外看的内衬和座椅，glass 车窗，lens 灯罩，brake 刹车灯。
const finishVertex = (shader) => {
  shader.vertexShader = 'attribute vec4 finish;varying vec4 vFinish;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFinish=finish;');
  shader.fragmentShader = 'varying vec4 vFinish;\n' + shader.fragmentShader
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vFinish.x;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vFinish.y;');
};
export const coatFinish = [
  { roughness: .25, metalness: .35, clearcoat: 1, clearcoatRoughness: .08 },
  { roughness: .16, metalness: .6, clearcoat: 1, clearcoatRoughness: .04 },
  { roughness: .83, metalness: .05, clearcoat: .04, clearcoatRoughness: .5 },
];
// 灯光只在 RGB 上叠加。湿路倒影用 alpha 表示覆盖率，时域滤镜也会读取它。
export const lampBlend = {
  vertexColors: true, transparent: true, depthWrite: false,
  blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneFactor,
  blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
};
/** night：夜里车灯亮多少的 uniform；brake：刹车灯 uniform。 */
export function carMaterial(part, { color = 0xffffff, finish = 0, opacity = .5, night, brake, id } = {}) {
  if (part === 'paint') return new T.MeshPhysicalMaterial({ color, vertexColors: true, ...coatFinish[finish] });
  if (part === 'glass') return new T.MeshStandardMaterial({ color: 0x12161b, roughness: .05, metalness: 0, transparent: true, opacity, depthWrite: false });
  if (part === 'brake') {
    const m = new T.MeshBasicMaterial({ ...lampBlend, polygonOffset: true, polygonOffsetUnits: -2 });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.lampNight = night; shader.uniforms.brakeLamp = brake;
      shader.vertexShader = 'varying vec3 lampP0;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n lampP0=position;');
      shader.fragmentShader = 'varying vec3 lampP0;uniform float lampNight,brakeLamp;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
        float row=lampP0.x*62.;
        float diode=.5+.5*cos(6.283185*row)*(1.-smoothstep(.21,.54,fwidth(row)));
        float core=.46+.36*diode;
        ${id === 'D' ? `
          // 后杠两条圆角导光带，中心留给转向和倒车灯。
          vec2 q=abs(vec2(abs(lampP0.x)-.514,lampP0.y-.491))-vec2(.119,.017);
          float edge=length(max(q,0.))+min(max(q.x,q.y),0.)-.029;
          float tube=1.-smoothstep(.004,.012+fwidth(edge),abs(edge));
          float reflector=smoothstep(.047,.106,abs(lampP0.x)-.514);
          core*=lampP0.y>1. ? 1. : .05+1.38*tube+.37*reflector;
        ` : ''}
        outgoingLight*=vec3(1.,3.,1.)*(${id === 'D' ? '.24' : '.072'}+.16*lampNight+brakeLamp*1.18)*core;
        #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => id === 'D' ? 'jimny-brake' : 'car-brake';
    return m;
  }
  const lens = part === 'lens';
  const m = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, transparent: lens, depthWrite: !lens });
  m.onBeforeCompile = (shader) => {
    finishVertex(shader);
    // 双面薄片的法线有时和绕序相反，始终取朝观察者的一侧。
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\n if(dot(normal,vViewPosition)<0.)normal=-normal;');
    // 挡住远侧透窗的内衬只朝内，外侧仍能看见门板、方向盘和座席。
    if (part === 'cabin') shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>',
      '#include <clipping_planes_fragment>\n if(vFinish.w>.5&&!gl_FrontFacing)discard;');
    shader.uniforms.lampNight = night || { value: 0 };
    // 灯腔夜里自己发亮；常亮件（日行灯）白天也亮
    shader.fragmentShader = 'uniform float lampNight;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance+=vColor.rgb*(smoothstep(.25,.5,vFinish.z)*lampNight*1.6+smoothstep(.75,1.,vFinish.z)*.9);');
  };
  m.customProgramCacheKey = () => lens ? 'car-lens' : part === 'cabin' ? 'car-cabin' : 'car-detail';
  return m;
}
// 花纹坐标固定在旋转的轮胎上。角度导数在纹路小于一个像素时衰减，避免远处闪烁。
export function tyreMaterial(radius, offroad, wet = { value: 0 }) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: .89, metalness: .015 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.wheelRadius = { value: radius };
    shader.uniforms.tyreWet = wet;
    shader.vertexShader = 'varying vec3 rubberP;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n rubberP=position;');
    shader.fragmentShader = 'varying vec3 rubberP;uniform float wheelRadius,tyreWet;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 w=rubberP/wheelRadius;
      float r=length(w.yz), coord=atan(w.z,w.y)*.159155;
      float a=coord*${offroad ? '31.' : '61.'}, x=abs(w.x);
      float pitch=a+min(x,.33)*${offroad ? '4.6' : '5.9'}+.19*floor(x*14.);
      float aa=clamp(max(fwidth(w.z),fwidth(w.y))*${offroad ? '5.' : '10.'},.012,.52);
      float cuts=1.-smoothstep(.065,.065+aa,abs(fract(pitch)-.5));
      float tracks=1.-smoothstep(.055,.055+clamp(fwidth(x)*12.,.01,.44),abs(fract(x*12.+.3)-.5));
      float tread=smoothstep(.93,.985,r);
      float shoulder=smoothstep(.75,.91,r)*(1.-tread);
      float groove=max(cuts*(1.-aa),tracks*.72)*tread;
      // 各车橡胶的顶点色中位数只有 1–4/255。补上底色时保留原有的明暗差。
      diffuseColor.rgb+=vec3(.015,.017,.020);
      diffuseColor.rgb*=(.78+.54*shoulder+.19*tread)*(1.-.57*groove)*(1.-.24*tyreWet);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor-=.14*shoulder+.29*tyreWet*(1.-groove);`);
  };
  m.customProgramCacheKey = () => 'car-tyre' + (offroad ? '-allterrain' : '');
  return m;
}
export const offroad = (id) => cars[id]?.discipline === 'offroad';

/** 展示用整车（车库、阵容图）：靠场景环境图和灯照亮。 */
export function showCar(id, model, { color, finish = 0 }) {
  const group = new T.Group(), body = new T.Group(), night = { value: .12 }, brake = { value: .05 };
  group.userData.lamps={night,brake};
  body.position.y = model.lift;
  group.add(body);
  const add = (parent, g, m) => { const mesh = new T.Mesh(g, m); parent.add(mesh); return mesh; };
  for (const [part, g] of Object.entries(model.geo)) add(body, g, carMaterial(part, { color, finish, night, brake, id })).renderOrder = part === 'brake' ? 2 : 0;
  const rim = carMaterial('detail'), tyre = tyreMaterial(model.wheels[0].R, offroad(id));
  for (const w of model.wheels) {
    const at = new T.Group();
    at.position.set(w.x, w.y, w.z);
    group.add(at);
    for (const [g, m] of [[model.wheelGeo.tyre, tyre], [model.wheelGeo.rim, rim]]) if (g) add(at, g, m).scale.set(...w.scale);
    if (w.cal) add(at, w.cal, rim);
  }
  return group;
}

// 车库和上路共用内外饰的显隐、顶棚和近景裁面。
export function seatView(car, cabin) {
  if (cabin && !car.cockpit) {
    car.cockpit = cabin;
    cabin.group.position.y = car.eyeLift;
    car.body.add(cabin.group);
    fitParkedWipers(car);
  }
  const inside = !!cabin && cabin === car.cockpit;
  car.inside = inside;
  if (car.cockpit) car.cockpit.group.visible = inside;
  car.finish.inside.value = +inside;
  // 有的车顶棚没铺满，车漆又只有朝外一面，从里面会漏天：给外壳垫一层深色里子
  if (inside && !car.lining) {
    const g = new T.BufferGeometry(), paint = car.panels.paint;
    g.index = paint.geometry.index;
    g.setAttribute('position', paint.geometry.attributes.position);
    car.lining = new T.Mesh(g, new T.MeshBasicMaterial({ color: 0x0b0c0d, side: T.BackSide }));
    car.lining.position.copy(paint.position);
    car.body.add(car.lining);
  }
  if (car.lining) car.lining.visible = inside;
  // 车内只画驾驶位看得到的车身，影子仍按整车投
  for (const [part, mesh] of Object.entries(car.panels)) {
    const g = mesh.geometry, count = inside ? g.userData.inside : Infinity;
    mesh.visible = !(inside && (part === 'cabin' || part === 'glass'));
    g.setDrawRange(0, count);
    mesh.onBeforeShadow = inside ? () => g.setDrawRange(0, Infinity) : () => {};
    mesh.onAfterShadow = inside ? () => g.setDrawRange(0, count) : () => {};
  }
}
