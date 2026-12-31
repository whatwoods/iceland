import { Material, ShaderChunk } from 'three';
import { carShadowGLSL } from './climate.js';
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
export function sunlitMaterial(material, climate, lamps = true, retro = '') {
  const compile = material.onBeforeCompile.bind(material);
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
