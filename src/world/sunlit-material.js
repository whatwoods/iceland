import { Material, ShaderChunk } from 'three';
import { curveGLSL } from '../render/scene-color.js';
import { airPathGLSL, carShadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { lampGLSL } from './lamps.js';

// 在实例、车轮与树枝变形之后取样，保持太阳直射与已有的物体投影相乘。
const projection = ShaderChunk.project_vertex.replace('mvPosition = modelViewMatrix * mvPosition;',
  'vLampWorld=(modelMatrix * mvPosition).xyz;vLocalSunlight = localSunlight(vLampWorld);\n$&');
const directional = 'getDirectionalLightInfo( directionalLight, directLight );';
const sunlight = '$&\n  directLight.color *= vLocalSunlight;';
const lighting = ShaderChunk.lights_fragment_begin.replace(directional, sunlight);
const shadowLighting = ShaderChunk.lights_fragment_begin.replace(directional, sunlight + `
  if (receiveShadow && directLight.visible)
    directLight.color *= carVisibility(vLampWorld+inverseTransformDirection(normal,viewMatrix)*.055);`);
const shadowUniforms = ['carShadowOn', 'carProjection', 'townShadow'];

const lampAdd = `
 #ifndef NO_LAMP
 {vec3 LN=inverseTransformDirection(normal,viewMatrix);if(dot(LN,cameraPosition-vLampWorld)<0.)LN=-LN;
 vec3 E=headLight(vLampWorld,LN,.12);
 reflectedLight.directDiffuse+=E*diffuseColor.rgb*.45;
 #ifdef RETRO
 vec3 RL=headP-vLampWorld;float rr=dot(RL,RL);RL*=inversesqrt(rr);
 float mu=max(0.,dot(RL,normalize(cameraPosition-vLampWorld)));
 float back=headK.x*beamLobe(-RL)*headAtt(rr)*4200.*exp((mu-1.)*180.);
 totalEmissiveRadiance+=diffuseColor.rgb*(RETRO)*back/(1.+.8*back);
 #endif
 }
 #endif
#include <opaque_fragment>`;
// 房屋等小物件用顶点算空气透视，避免低太阳下低地薄雾只覆盖地面。
const objectAir = `
uniform vec3 airBack,airSun,airDirection;
uniform float airMist,groundMist,airCloud,airDust,airDay;
varying vec4 vAir;
${curveGLSL}
${airPathGLSL}
`;
const scatter = `{
 vec3 sight=vLampWorld-cameraPosition;
 float range=length(sight);
 vec3 air=airTint(sight/max(.01,range),airDirection,airDust*airDay);
 // Lambert 物件输出场景线性色，地形的天边色仍是显示色。
 float t=airPath(range,vLampWorld.y,airMist,airCloud);
 vAir=vec4(toScene(air*sqrt(1.-t)),t);
}`;

export function sunlitMaterial(material, climate, lamps = true, retro = '') {
  const compile = material.onBeforeCompile.bind(material);
  // 物件已有空气透视，避免 fadeScenery 再混一次 Three 的固定雾色。
  if (lamps && material.isMeshLambertMaterial) material.fog = false;
  const key = material.customProgramCacheKey.bind(material);
  const staticKey = material.customProgramCacheKey === Material.prototype.customProgramCacheKey ? key() : null;
  // 赏车室也需要日光，但没有道路场景里共用的车身投影图。
  const hasProjection = () => shadowUniforms.every(k => climate.u[k]);
  material.customProgramCacheKey = () => (staticKey ?? key()) + '|localSun' + lamps + retro + (hasProjection() ? '' : '|noCarShadow');
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    const projected = hasProjection();
    if (projected) {
      for (const k of shadowUniforms) shader.uniforms[k] = climate.u[k];
      shader.fragmentShader = carShadowGLSL + '\n' + shader.fragmentShader;
    }
    if (lamps && material.isMeshLambertMaterial) {
      for (const k of ['airBack','airSun','groundMist']) shader.uniforms[k] = climate.u[k];
      shader.uniforms.airDirection = climate.u.sun;
      shader.uniforms.airMist = climate.u.mist;
      shader.uniforms.airCloud = climate.u.cloud;
      shader.uniforms.airDust = climate.u.sand;
      shader.uniforms.airDay = climate.u.daylight;
      shader.vertexShader = objectAir + shader.vertexShader.replace('#include <project_vertex>', '$&\n' + scatter);
      shader.fragmentShader = 'varying vec4 vAir;\n' + shader.fragmentShader
        .replace('#include <opaque_fragment>', 'outgoingLight=outgoingLight*vAir.a+vAir.rgb;\n$&')
        .replace('#include <fog_fragment>', '');
    }
    if (!lamps && material.isMeshStandardMaterial) {
      // 保留清漆上的高光形状，抑制低角度日轮在粗糙车顶的极亮镜面峰值。
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `$&
        vec3 specularSun=reflectedLight.directSpecular;
        float peak=max(specularSun.r,max(specularSun.g,specularSun.b));
        reflectedLight.directSpecular/=1.+.89*peak;`);
    }
    shader.uniforms.sunVisibilityMap = climate.u.sunVisibilityMap;
    shader.uniforms.sunVisibilityGrid = climate.u.sunVisibilityGrid;
    if (lamps) for (const k of ['headP','headF','headR','headU','headK','lampP','lampC','lampN','moon']) shader.uniforms[k] = climate.u[k];
    shader.vertexShader = localSunlightGLSL + '\nvarying float vLocalSunlight;varying vec3 vLampWorld;\n' +
      shader.vertexShader.replace('#include <project_vertex>', projection);
    shader.fragmentShader = (lamps ? lampGLSL : '#define NO_LAMP\n') + (retro ? '#define RETRO ' + retro + '\n' : '') + 'varying float vLocalSunlight;varying vec3 vLampWorld;\n' +
      shader.fragmentShader.replace('#include <lights_fragment_begin>', projected ? shadowLighting : lighting).replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n'+lampAdd.replace('#include <opaque_fragment>',''));
  };
  return material;
}
