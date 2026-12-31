import * as T from 'three';

// 以格内位置取色，同一根桩跨过 192 米的加载边界时保持原样。
const weather = `
  varying vec4 post;
  float patina(){
    vec2 p=mod(instanceMatrix[3].xz,192.);
    return fract(dot(floor(p*8.),vec2(.15237,.3471)));
  }
`;

export function fenceMaterial(climate) {
  const material = new T.MeshLambertMaterial();
  material.onBeforeCompile = s => {
    s.uniforms.winter = climate.u.winter;
    s.uniforms.field = climate.u.field;
    s.vertexShader = weather + s.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      bool wire=length(instanceMatrix[2].xyz)>1.;
      float seed=patina();
      if(wire){
        // 同一条铁丝仍占一个实例，抛物线两头正好钉在桩上。
        transformed.y-=(.25-position.z*position.z)*(9.+seed*12.);
      }else{
        transformed.x+=position.y*(seed-.5)*.78;
        transformed.y-=max(position.y,0.)*(.027+.05*fract(seed*13.)+.024*position.x);
        transformed.z*=.83+.17*seed;
      }
      post=vec4(position.x+position.z,position.y,seed,float(wire));
    `);
    s.fragmentShader = 'uniform float winter;uniform sampler2D field;varying vec4 post;\n' +
      s.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        if(post.w<.5){
          vec4 grain=texture2D(field,post.xy*vec2(.62,.19)+post.z);
          float damp=1.-smoothstep(-.45,-.15,post.y+.09*grain.r);
          diffuseColor.rgb*=.61+.54*post.z+.43*(grain.a-.5)-.29*damp;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.23,.212,.19),.48*grain.r*post.z);
        }else diffuseColor.rgb*=.48+.22*post.z;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.84,.88),winter*smoothstep(.40,.46,post.y));
      `);
  };
  return material;
}

export function markerMaterial(climate) {
  const material = new T.MeshLambertMaterial({ vertexColors:true });
  material.onBeforeCompile = s => {
    s.uniforms.field = climate.u.field;
    s.vertexShader = weather + s.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      float seed=patina();
      transformed.x+=(seed-.5)*.57*position.y*position.y;
      post=vec4(position.xy,seed,abs(normal.z));
    `);
    s.fragmentShader = 'uniform sampler2D field;varying vec4 post;\n' +
      s.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec4 dirt=texture2D(field,post.xy*vec2(.26,2.5)+post.z);
        vec2 aa=max(fwidth(post.xy),vec2(.002));
        float mud=1.-smoothstep(.03,.48,post.y+.24*(dirt.a-.5));
        float rim=smoothstep(.35-aa.x,.45+aa.x,abs(post.x));
        diffuseColor.rgb*=.84+.26*post.z+.13*(dirt.r-.5)-.21*rim;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.095,.077,.05),mud*(.38+.56*smoothstep(.43,.62,dirt.r)));
        float band=1.-smoothstep(.078-aa.y,.078+aa.y,abs(post.y-.81));
        float strip=1.-smoothstep(.053-aa.y,.053+aa.y,abs(post.y-.81));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.08,.068,.05),band*post.w);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.80,.79),strip*(1.-rim)*post.w);
      `);
  };
  return material;
}

export function weatherSign(s, climate) {
  s.uniforms.field = climate.u.field;
  s.vertexShader = 'varying vec2 plateUV;\n' + s.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    plateUV=uv;
  `);
  s.fragmentShader = 'uniform sampler2D field;varying vec2 plateUV;\n' +
    s.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec4 scuff=texture2D(field,plateUV*vec2(2.,.63));
      float low=1.-smoothstep(.0,.19,plateUV.y+.11*(scuff.r-.5));
      diffuseColor.rgb*=.89+.16*(scuff.a-.5)-low*.28;
      vec2 bolt=(plateUV-.5)*vec2(3.,1.);
      bolt.y=abs(bolt.y)-.26;
      float aa=max(.001,fwidth(plateUV.y));
      float pin=(1.-smoothstep(.013,.016+aa,length(bolt)))*(1.-smoothstep(.01,.05,aa));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.35,.36,.35),pin);
    `);
}

export function tunnelLightMaterial() {
  const material = new T.MeshBasicMaterial();
  material.onBeforeCompile = s => {
    s.vertexShader = 'varying vec3 housing;\n' + s.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      housing=position;
    `);
    s.fragmentShader = 'varying vec3 housing;\n' + s.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 edge=abs(housing.xz);
      vec2 aa=max(fwidth(housing.xz),vec2(.001));
      vec2 lens=1.-smoothstep(vec2(.39,.44)-aa,vec2(.39,.44)+aa,edge);
      float split=smoothstep(.018-aa.x,.042+aa.x,edge.x);
      diffuseColor.rgb=mix(vec3(.083,.084,.078),vec3(1.15,1.01,.81),lens.x*lens.y*(.49+.51*split));
    `);
  };
  return material;
}
