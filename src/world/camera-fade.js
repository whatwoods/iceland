// 在追车机位的近裁面到车尾之间按像素渐隐，保留不透明物体的深度顺序。
export const cameraRange = { value: 0 };
export const ditherPhase = { value: 0 };
export const cameraDiscard = `
  if(cameraRange>0.){
    float depth=1./gl_FragCoord.w;
    float density=smoothstep(cameraRange*.63,cameraRange,depth);
    if(density<fract(dot(gl_FragCoord.xy,vec2(.7548777,.5698403))+ditherPhase))discard;
  }`;

export function fadeScenery(material) {
  const compile = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + 'cameraFade';
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    shader.uniforms.cameraRange = cameraRange;
    shader.uniforms.ditherPhase = ditherPhase;
    shader.fragmentShader =
      'uniform float cameraRange,ditherPhase;\n' +
      shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        '#include <clipping_planes_fragment>\n' + cameraDiscard,
      ).replace(
        '#include <fog_fragment>',
        `#ifdef FOG_EXP2
           gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,1.-exp(-fogDensity*2.6*vFogDepth));
         #else
           #include <fog_fragment>
         #endif`,
      );
  };
  return material;
}
