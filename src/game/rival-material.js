import { skyPhotoGLSL } from '../world/climate.js';
import { cameraRange } from '../world/camera-fade.js';
import { MIRROR } from '../car-mesh.js';
import * as T from 'three';

// 和 farGeometry 的合并顺序一致。沿用车漆那一个字节，0 细节、1 车漆、2 原车尾灯。
// 没有独立灯罩的小模，用车尾表面的两块区域发光，不挂悬空的灯片，也不加一遍绘制。
export function signalGeometry(geometry, file, count) {
  let start = 0, lights = 0;
  for (const [part, flags, n] of file.chunks) {
    const size = n * (flags & MIRROR ? 2 : 1);
    if (part === 'paint' || part === 'detail') start += size;
    if (part === 'brake') lights += size;
  }
  if (lights) geometry.attributes.bodyPaint.array.fill(2, start, start + lights);
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const signal = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  signal.setUsage(T.DynamicDrawUsage);
  const side = (max.x - min.x) * (lights ? .5 : -.5);
  for (let i = 0; i < count; i++) signal.setXYZW(i, 0, 1, side, -min.z);
  geometry.setAttribute('roadSignal', signal);
  return geometry;
}

/** 一次连写本次实例的制动和覆盖率。负覆盖率保留同一组像素中另一档车身没有画的那半。 */
export function signals(mesh, brake = 0, cover = 1, history = 0) {
  const attr = mesh.geometry.attributes.roadSignal;
  if (!attr) return;
  // 刹车灯亮度在 0–1，空出的整数位存放对手车的历史帧编号。
  attr.setXY(mesh.count, brake + 2 * history, cover);
  if (!mesh.count) attr.needsUpdate = true;
}

// 远近车身共用，所有零件都按整车中心给跟车镜头让位。
export const rivalCoverGLSL = `
float rivalCover(vec3 center,float range){
  float depth=-center.z;
  float cover=smoothstep(range*.57,range+.65,depth);
  return range>.1?smoothstep(.55,1.8,depth)*mix(cover,1.,smoothstep(1.1,2.55,abs(center.x))):1.;
}
`;
export function rivalMaterial(env, detail) {
  const m = new T.MeshPhongMaterial({ vertexColors: true, shininess: 32, specular: 0x3c4246 });
  m.defaultAttributeValues = { roadSignal: [0, 1, 0, 0] };
  if (detail) m.customProgramCacheKey = () => 'convoy-far';
  m.onBeforeCompile = (shader) => {
    if (detail) shader.uniforms.convoyDetail = detail;
    shader.uniforms.cameraRange = cameraRange;
    shader.uniforms.cloudPhoto = env.u.cloudPhoto;
    shader.uniforms.daylight = env.u.daylight;
    shader.uniforms.sun = env.u.sun;
    shader.uniforms.cloud = env.u.cloud;
    shader.uniforms.skyK = env.u.skyK;
    shader.vertexShader =
      (detail ? 'uniform float convoyDetail;\n' : '') +
      'attribute float bodyPaint;attribute vec4 roadSignal;uniform float cameraRange;varying vec3 panel;varying vec4 lamps;varying vec3 mask;\n' +
      rivalCoverGLSL + shader.vertexShader.replace('#include <color_vertex>', `
        #include <color_vertex>
        #if defined(USE_INSTANCING_COLOR) && defined(USE_COLOR)
          vColor.rgb = color.rgb * mix(vec3(1.), instanceColor.rgb, float(bodyPaint==1.));
        #endif
      `).replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
          panel=position;
          vec3 center=(modelViewMatrix*instanceMatrix*vec4(0.,1.,0.,1.)).xyz;
          mask.x=rivalCover(center,cameraRange);
          mask.y=roadSignal.y${detail ? '*(1.-convoyDetail)' : ''};
          mask.z=floor(roadSignal.x*.5);
          lamps=vec4(step(1.5,bodyPaint),roadSignal.x-2.*mask.z,roadSignal.zw);`,
      );
    shader.fragmentShader =
      'uniform sampler2D cloudPhoto;uniform float daylight,cloud;uniform vec3 sun;varying vec3 panel;varying vec4 lamps;varying vec3 mask;\n' + skyPhotoGLSL +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float cell=fract(dot(gl_FragCoord.xy,vec2(.7548777,.5698403)));
          if(mask.x<cell || (mask.y<0. ? cell<=-mask.y : cell>mask.y))discard;`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
          vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
          float sheen=smoothstep(.50,.8,panel.y)*(.08+.22*pow(1.-abs(dot(normalize(vViewPosition),normal)),2.));
          vec3 sky=skyPhoto(ray,0.);
          outgoingLight+=sky*sky*sheen*daylight;
          float lens=lamps.x;
          if(lamps.z<0.){
            float span=-lamps.z;
            float dx=abs(abs(panel.x)/span-.70);
            float dy=abs(panel.y-clamp(span*.78,.53,1.1));
            lens=(1.-smoothstep(.10,.16,dx))*(1.-smoothstep(.045,.079,dy))*smoothstep(.78,.93,-panel.z/lamps.w);
          }
          outgoingLight+=lens*vec3(1.,.036,.012)*(.48*(1.-daylight)+2.3*lamps.y);
          #include <opaque_fragment>
          if(mask.z>.5)gl_FragColor.a=-4.*mask.z;`,
        );
  };
  return m;
}
