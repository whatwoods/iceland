import * as T from 'three';

// 部分车的整张内饰图集只有一种表面参数。用转向轴和原图集的亮饰区分皮革、塑料和金属。
function cabinSurface(shader, tunnel) {
  shader.uniforms.cabinTunnel = tunnel ?? { value: new T.Vector2() };
  shader.vertexShader = 'varying vec4 cockpitPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    vec3 offset=(modelMatrix*vec4(position,1.)).xyz-cabinWorld[3].xyz;
    cockpitPoint.xyz=offset*mat3(cabinWorld);
    cockpitPoint.w=step(.1,distance(modelMatrix[3].xyz,cabinWorld[3].xyz));`);
  shader.fragmentShader = 'varying vec4 cockpitPoint;uniform vec2 cabinTunnel;\n' + shader.fragmentShader
    .replace('#include <lights_physical_fragment>', `
      vec3 pos=cockpitPoint.xyz;
      float wheel=cockpitPoint.w;
      float tone=dot(diffuseColor.rgb,vec3(.25,.6,.15));
      float headliner=smoothstep(.12,.33,-vDial.w);
      float brightTrim=smoothstep(.23,.49,tone)*(1.-headliner);
      float hard=1.-smoothstep(.017,.076,tone);
      metalnessFactor=max(metalnessFactor,.73*brightTrim);
      roughnessFactor=mix(mix(.76,.39,hard),.53,wheel);
      roughnessFactor=mix(roughnessFactor,.24,brightTrim);
      #include <lights_physical_fragment>`)
    .replace('#include <opaque_fragment>', `
      // 束光沿车窗方向衰减，反射在车身坐标系中计算，方向盘转动时光源不跟转。
      vec3 N=normal*(mat3(viewMatrix)*mat3(cabinWorld));
      vec3 R=reflect(-geometryViewDir,normal)*(mat3(viewMatrix)*mat3(cabinWorld));
      float side=smoothstep(.09,.72,abs(pos.x));
      float top=smoothstep(-.30,.14,-vDial.w);
      float windowLight=(.30+.44*top+.37*side)*(1.-.89*headliner);
      float facing=.5+.5*N.y;
      float access=smoothstep(.003,.082,tone);
      float occlusion=mix(.32,1.,access)*(.67+.33*facing);
      float openLight=daylight*(1.-.9*cabinTunnel.x);
      float rolloff=.12+.51*roughnessFactor;
      float skylight=smoothstep(.28-rolloff,.70+rolloff,R.y)*smoothstep(-.5,.65,R.z);
      float sideLight=smoothstep(.69-rolloff,1.+rolloff,abs(R.x))*smoothstep(-.32,.4,R.y);
      float windowSheen=(skylight+.83*sideLight)*(.14+.86*rim*rim);
      windowSheen*=mix(.24+.38*access,1.,wheel);
      float gloss=1.-roughnessFactor;
      vec3 fill=vec3(.72,.85,1.)*openLight*windowLight;
      outgoingLight*=.73+.27*occlusion;
      outgoingLight+=fill*(diffuseColor.rgb*(.045+.22*facing)*occlusion+
        (.005+.006*facing)*(.55+.45*access)+windowSheen*(.042+.43*gloss*gloss)*grain);
      outgoingLight+=brightTrim*fill*(.014+.29*skylight+.22*sideLight);
      float dialFalloff=.012/(.012+dot(vDial.xyz,vDial.xyz));
      outgoingLight+=vec3(.012,.026,.043)*dialFalloff*(1.-.54*daylight);
      #include <opaque_fragment>`);
}

// 复用外窗顶点，独立绘制范围。车内只映出仪表台上沿与侧窗透光，避免遮住道路。
function innerGlass(car) {
  const outer = car.panels.glass;
  if (!outer || !car.night) return;
  const geometry = new T.BufferGeometry();
  geometry.index = outer.geometry.index;
  geometry.setAttribute('position', outer.geometry.attributes.position);
  geometry.setAttribute('normal', outer.geometry.attributes.normal);
  const pane = new T.Mesh(geometry, new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.BackSide,
    uniforms: { daylight: car.night, tunnel: car.finish.tunnel },
    vertexShader: `
      varying vec3 ray;
      varying float forward;
      void main(){
        vec4 eyePoint=modelViewMatrix*vec4(position,1.);
        vec3 v=eyePoint.xyz*mat3(modelViewMatrix);
        ray=reflect(normalize(v),normalize(normal));
        forward=smoothstep(.14,.53,v.z)*smoothstep(.36,.78,abs(normal.z));
        gl_Position=projectionMatrix*eyePoint;
      }`,
    fragmentShader: `
      uniform float daylight;
      uniform vec2 tunnel;
      varying vec3 ray;
      varying float forward;
      void main(){
        float edge=smoothstep(.22,.84,abs(ray.x));
        float dash=1.-smoothstep(.015,.105,abs(ray.y+.69-.13*ray.x*ray.x));
        float light=daylight*(1.-.9*tunnel.x);
        gl_FragColor=vec4(vec3(.15,.19,.24),forward*light*(.011+.073*edge+.051*dash));
        #include <colorspace_fragment>
      }`,
  }));
  pane.position.copy(outer.position);
  car.body.add(pane);
  return pane;
}

export function lightCabin(car, cabin) {
  const materials = new Set();
  cabin.group.traverse(mesh => {
    const mat = mesh.material;
    if (!mat || materials.has(mat)) return;
    materials.add(mat);
    if (mesh.name === 'instruments') {
      mat.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          outgoingLight+=vec3(.004,.013,.021)+outgoingLight*.11;
          #include <opaque_fragment>`);
      };
    }
    // 车身饰件也带一套简化内饰，局部会穿过驾驶位网格。给整套座舱相同的深度优先级，
    // 保持表针、镜片和内饰之间的遮挡顺序，不改变投影轮廓和车外阴影。
    const compile = mat.onBeforeCompile.bind(mat);
    const key = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => key + '|cabinDepth';
    mat.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      if (mesh.geometry.attributes.finish) cabinSurface(shader, car.finish.tunnel);
      shader.vertexShader = shader.vertexShader.replace('#include <logdepthbuf_vertex>', `
        #include <logdepthbuf_vertex>
        gl_Position.z-=.12*(gl_Position.w-gl_Position.z);`);
    };
  });
  return innerGlass(car);
}
