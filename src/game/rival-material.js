import { skyPhotoGLSL } from '../world/climate.js';
import { cameraRange } from '../world/camera-fade.js';
import * as T from 'three';

export function rivalMaterial(env) {
  const m = new T.MeshPhongMaterial({ vertexColors: true, shininess: 32, specular: 0x3c4246 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.cameraRange = cameraRange;
    shader.uniforms.cloudPhoto = env.u.cloudPhoto;
    shader.uniforms.daylight = env.u.daylight;
    shader.uniforms.sun = env.u.sun;
    shader.uniforms.cloud = env.u.cloud;
    shader.uniforms.skyK = env.u.skyK;
    shader.vertexShader =
      'attribute float bodyPaint;uniform float cameraRange;varying float visibility;varying vec3 panel;\n' +
      shader.vertexShader.replace('#include <color_vertex>', `
        #include <color_vertex>
        #if defined(USE_INSTANCING_COLOR) && defined(USE_COLOR)
          vColor.rgb = color.rgb * mix(vec3(1.), instanceColor.rgb, bodyPaint);
        #endif
      `).replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n panel=position;float depth=-(modelViewMatrix*instanceMatrix*vec4(0.,1.,0.,1.)).z;visibility=cameraRange>.1?smoothstep(cameraRange+.25,cameraRange+1.4,depth):1.;',
      );
    shader.fragmentShader =
      'uniform sampler2D cloudPhoto;uniform float daylight,cloud;uniform vec3 sun;varying float visibility;varying vec3 panel;\n' + skyPhotoGLSL +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        if(visibility<fract(dot(gl_FragCoord.xy,vec2(.7548777,.5698403))))discard;`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
          vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
          float sheen=smoothstep(.50,.8,panel.y)*(.08+.22*pow(1.-abs(dot(normalize(vViewPosition),normal)),2.));
          vec3 sky=skyPhoto(ray,0.);
          outgoingLight+=sky*sky*sheen*daylight;
          #include <opaque_fragment>`,
        );
  };
  return m;
}
