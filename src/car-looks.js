import * as T from 'three';

// 车身部位：paint 车漆，detail 其余不透明件（粗糙度、金属度、灯写在顶点上），cabin 从车外看的内衬和座椅，glass 车窗，lens 灯罩，brake 刹车灯。
const finishVertex = (shader) => {
  shader.vertexShader = 'attribute vec4 finish;varying vec3 vFinish;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFinish=finish.xyz;');
  shader.fragmentShader = 'varying vec3 vFinish;\n' + shader.fragmentShader
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vFinish.x;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vFinish.y;');
};
export const coatFinish = [
  { roughness: .25, metalness: .35, clearcoat: 1, clearcoatRoughness: .08 },
  { roughness: .16, metalness: .6, clearcoat: 1, clearcoatRoughness: .04 },
  { roughness: .83, metalness: .05, clearcoat: .04, clearcoatRoughness: .5 },
];
/** night：夜里车灯亮多少的 uniform；brake：刹车灯 uniform。 */
export function carMaterial(part, { color = 0xffffff, finish = 0, opacity = .5, night, brake } = {}) {
  if (part === 'paint') return new T.MeshPhysicalMaterial({ color, vertexColors: true, ...coatFinish[finish] });
  if (part === 'glass') return new T.MeshStandardMaterial({ color: 0x12161b, roughness: .05, metalness: 0, transparent: true, opacity, depthWrite: false });
  if (part === 'brake') {
    const m = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.lampNight = night; shader.uniforms.brakeLamp = brake;
      shader.fragmentShader = 'uniform float lampNight,brakeLamp;\n' + shader.fragmentShader.replace('#include <opaque_fragment>',
        'outgoingLight*=.5*lampNight+3.*brakeLamp;\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'car-brake';
    return m;
  }
  const lens = part === 'lens';
  const m = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, transparent: lens, depthWrite: !lens });
  m.onBeforeCompile = (shader) => {
    finishVertex(shader);
    shader.uniforms.lampNight = night || { value: 0 };
    // 灯腔夜里自己发亮；常亮件（日行灯）白天也亮
    shader.fragmentShader = 'uniform float lampNight;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance+=vColor.rgb*(smoothstep(.25,.5,vFinish.z)*lampNight*1.6+smoothstep(.75,1.,vFinish.z)*.9);');
  };
  m.customProgramCacheKey = () => lens ? 'car-lens' : 'car-detail';
  return m;
}
// 花纹坐标固定在旋转的轮胎上。角度导数在纹路小于一个像素时衰减，避免远处闪烁。
export function tyreMaterial(radius, offroad) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: .89, metalness: .015 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.wheelRadius = { value: radius };
    shader.vertexShader = 'varying vec3 rubberP;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n rubberP=position;');
    shader.fragmentShader = 'varying vec3 rubberP;uniform float wheelRadius;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 w=rubberP/wheelRadius;
      float r=length(w.yz), coord=atan(w.z,w.y)*.159155;
      float a=coord*${offroad ? '31.' : '61.'}, x=abs(w.x);
      float pitch=a+min(x,.33)*${offroad ? '4.6' : '5.9'}+.19*floor(x*14.);
      float aa=clamp(max(fwidth(w.z),fwidth(w.y))*${offroad ? '5.' : '10.'},.012,.52);
      float cuts=1.-smoothstep(.065,.065+aa,abs(fract(pitch)-.5));
      float tracks=1.-smoothstep(.055,.055+min(.44,fwidth(x)*12.),abs(fract(x*12.+.3)-.5));
      diffuseColor.rgb*=1.-.5*max(cuts*(1.-aa),tracks*.72)*smoothstep(.93,.985,r);`);
  };
  m.customProgramCacheKey = () => 'car-tyre' + (offroad ? '-allterrain' : '');
  return m;
}
export const offroad = (id) => ['D', 'box', 'B', 'buggy', 'pickup'].includes(id);

/** 展示用整车（车库、阵容图）：靠场景环境图和灯照亮。 */
export function showCar(id, model, { color, finish = 0 }) {
  const group = new T.Group(), body = new T.Group(), night = { value: .12 }, brake = { value: .05 };
  body.position.y = model.lift;
  group.add(body);
  const add = (parent, g, m) => { const mesh = new T.Mesh(g, m); parent.add(mesh); return mesh; };
  for (const [part, g] of Object.entries(model.geo)) add(body, g, carMaterial(part, { color, finish, night, brake })).renderOrder = part === 'brake' ? 2 : 0;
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
