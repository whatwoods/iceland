import * as T from 'three';

// 部分车的整张内饰图集只有一种表面参数。用转向轴和原图集的亮饰区分皮革、塑料和金属。
function cabinSurface(shader, tunnel) {
  shader.uniforms.cabinTunnel = tunnel ?? { value: new T.Vector2() };
  shader.vertexShader = 'varying vec4 cockpitPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    vec3 offset=(modelMatrix*vec4(position,1.)).xyz-cabinWorld[3].xyz;
    cockpitPoint.xyz=offset*mat3(cabinWorld);
    cockpitPoint.w=step(.1,distance(modelMatrix[3].xyz,cabinWorld[3].xyz));`);
  // 图集里已有烘焙遮蔽。用窗户的立体角近似舱内光照，避免室外直射穿过车顶。
  shader.fragmentShader = `
    uniform sampler2D map;
    uniform vec4 leatherGrain;
    uniform mat4 cabinWorld;
    uniform float daylight;
    uniform vec2 cabinTunnel;
    varying vec2 vMapUv,vGrain,vFinish;
    varying vec3 vViewPosition,vNormal;
    varying vec4 cockpitPoint,vDial;
    #ifdef CABIN_LAMPS
      varying vec3 vCabinLight;
    #endif
    void main(){
      vec3 base=texture2D(map,vMapUv).rgb;
      vec3 V=normalize(vViewPosition);
      vec3 N=normalize(vNormal);
      if(dot(N,V)<0.)N=-N;
      vec3 p=cockpitPoint.xyz;
      float wheel=cockpitPoint.w;
      float tone=dot(base,vec3(.25,.6,.15));
      float top=smoothstep(.16,.36,-vDial.w)*(1.-wheel);
      float cloth=max(top,smoothstep(.75,.95,vFinish.x))*(1.-vFinish.y);
      float chrome=max(vFinish.y,smoothstep(.27,.57,tone))*(1.-cloth);
      float hard=(1.-smoothstep(.019,.095,tone))*(1.-wheel);
      float rough=mix(mix(mix(.69,.42,hard),.54,wheel),.92,cloth);
      rough=mix(rough,.22,chrome);

      // 图集角落的皮纹是高度场。按像素覆盖衰减，避免远处或掠射角出现亮点。
      vec2 uv=vGrain*.63;
      float fade=1.-smoothstep(.038,.116,length(fwidth(uv)));
      vec2 grainUV=leatherGrain.xy+abs(fract(uv*.5)*2.-1.)*leatherGrain.zw;
      float bump=texture2D(map,grainUV).r-.5;
      vec2 slope=vec2(dFdx(bump),dFdy(bump))*fade*(1.-chrome);
      float grain=bump*fade*(1.-chrome);
      N=normalize(N-vec3(slope,0.)*(.32-.21*hard));
      mat3 toCabin=mat3(viewMatrix)*mat3(cabinWorld);
      vec3 n=N*toCabin;
      vec3 r=reflect(-V,N)*toCabin;
      float rim=1.-clamp(dot(N,V),0.,1.);
      float side=smoothstep(.13,.79,abs(p.x));
      float height=smoothstep(-.28,.18,-vDial.w);
      float sky=daylight*(1.-.91*cabinTunnel.x);
      float window=(.19+.81*height)*(.64+.56*side);
      float up=.5+.5*n.y;
      float light=window*(.19+.81*up);
      float access=smoothstep(.001,.070,tone);
      float spread=.08+.55*rough;
      float front=smoothstep(.48-spread,.64+spread,r.y)*smoothstep(-.6,.68,r.z);
      float flank=smoothstep(.74-spread,1.+spread,abs(r.x))*smoothstep(-.32,.46,r.y);
      float sheen=(front+.83*flank)*(.26+.52*rim*rim);
      float gloss=1.-rough;
      vec3 fill=vec3(.71,.85,1.)*sky;
      vec3 skin=base*(1.+grain*mix(.15,.28,cloth));
      vec3 color=skin*(.024+fill*(.048+.47*light));
      color+=fill*window*(.003+.008*up+.005*access);
      color+=fill*sheen*(.030+.39*gloss*gloss)*(.44+.56*access);
      color=mix(color,skin*.037+fill*(.027+.23*front+.21*flank+.041*up),chrome);
      // 顶棚的漫反射由窗边向内衰减，保留纤维掠射时的微亮。
      vec3 fabric=skin*(.018+fill*(.051+.058*side+.045*up+.018*rim));
      color=mix(color,fabric,cloth);
      #ifdef CABIN_LAMPS
        color+=vCabinLight*(skin*.48+gloss*(.014+.05*rim*rim));
      #endif
      float d2=dot(vDial.xyz,vDial.xyz);
      float facing=max(0.,dot(N,vDial.xyz)*inversesqrt(.003+d2));
      float spill=smoothstep(-.33,-.08,vDial.w)*.085/(.085+d2);
      color+=vec3(.09,.15,.21)*(skin*(.46+.76*facing)+.043+.056*up)*spill*(1.-daylight);
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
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
        float edge=smoothstep(.28,.85,abs(ray.x));
        float dash=1.-smoothstep(.012,.12,abs(ray.y+.69-.13*ray.x*ray.x));
        float light=daylight*(1.-.9*tunnel.x);
        gl_FragColor=vec4(vec3(.15,.16,.18),forward*light*(.006+.029*edge+.036*dash));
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
      if (mat.isMeshStandardMaterial && mesh.geometry.attributes.finish) cabinSurface(shader, car.finish.tunnel);
      shader.vertexShader = shader.vertexShader.replace('#include <logdepthbuf_vertex>', `
        #include <logdepthbuf_vertex>
        gl_Position.z-=.12*(gl_Position.w-gl_Position.z);`);
    };
  });
  return innerGlass(car);
}
