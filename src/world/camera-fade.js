// 在追车机位的近裁面到车尾之间按像素渐隐，保留不透明物体的深度顺序。
export const cameraRange = { value: 0 };
export const ditherPhase = { value: 0 };
export const cameraDiscard = `
  if(cameraRange>0.){
    float depth=1./gl_FragCoord.w;
    float density=smoothstep(cameraRange*.63,cameraRange,depth);
    if(density<fract(dot(gl_FragCoord.xy,vec2(.7548777,.5698403))+ditherPhase))discard;
  }`;

// 只让可能挡住车身的近地物淡出，射线从车侧经过或落在轮胎下方时保留地表。
// 每组四个像素各取一个不同的阈值区间，随机交换顺序，不沿屏幕重复平铺。
export const groundDiscard = `
  if(cameraRange>0.&&(cameraRange+5.)*gl_FragCoord.w>1.){
    float density;
    if(cameraRange>=3.&&nearCar[0].w>.5){
      vec3 ray=pos-cameraPosition;
      float inv=inversesqrt(max(.0001,dot(ray.xz,ray.xz)));
      vec2 f=ray.xz*inv, delta=nearCar[0].xz-cameraPosition.xz;
      vec4 way=nearWay[0];
      vec2 forward=vec2(way.x,-way.y);
      vec2 axis=abs(vec2(dot(f,way.yx),dot(f,forward)));
      // 投影到承重轮附近，保险杠的外缘不参与压低车后地表。
      float front=smoothstep(.35,.95,-dot(f,forward));
      float leading=max(0.,dot(delta,f)-dot(way.zw*vec2(.87,.645+.18*front),axis));
      float edge=abs(dot(delta,vec2(f.y,-f.x)))-dot(way.zw*vec2(1.08+.12*front,.88),axis.yx);
      float under=nearCar[0].y+underCar.z+dot(f*leading-delta,underCar.xy)-.015-cameraPosition.y-ray.y*inv*leading;
      float behind=dot(ray.xz-delta,f)-dot(way.zw,axis);
      density=smoothstep(0.,.11,max(max(edge,under),behind));
    }else{
      density=smoothstep(.63,1.,1./(cameraRange*gl_FragCoord.w));
    }
    if(density<1.){
      vec2 px=floor(gl_FragCoord.xy), tile=floor(px*.5), bit=px-2.*tile;
      vec3 h=fract(tile.xyx*vec3(.1031,.1030,.0973));
      h+=dot(h,h.yzx+33.33);
      vec2 noise=fract((h.xx+h.yz)*h.zy);
      float order=noise.y<.3333?bit.x:noise.y>.6667?bit.y:abs(bit.x-bit.y);
      float rank=.5*order+.25*(noise.y<.3333?bit.y:bit.x);
      if(density<=fract(noise.x+rank+ditherPhase))discard;
    }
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
