import * as T from 'three';
import { SiteMesh } from '../world/site-mesh.js';

export function aircraft() {
  const m = new SiteMesh();
  m.ellipsoid(0, 0, 0, 0.86, 0.85, 4.8, 0xdcc6a0);
  m.ellipsoid(0, 0.6, 0.85, 0.73, 0.67, 1.35, 0x304954);
  for (const s of [-1, 1]) {
    m.grid(
      5,
      2,
      (u, v) => [s * u * 7.1, 1.02 + 0.2 * u, 0.7 + (v - 0.5) * (2.25 - 0.77 * u) - 0.45 * u],
      0xeac25a,
    );
    m.grid(1, 1, (u, v) => [s * (5.3 + u * 0.48), 1.28, -0.7 + v * 1.64], 0x79352a);
    m.grid(
      2,
      1,
      (u, v) => [s * u * 2.8, 0.44 + 0.12 * u, -3.26 - u * 0.59 + (v - 0.5) * (1.38 - 0.46 * u)],
      0xeec95e,
    );
    m.grid(1, 1, (u, v) => [s * (0.5 + u * 3.3), -0.41 + u * 1.57, 0.1 + v * 0.1], 0x53534a);
    m.ellipsoid(s * 0.87, -0.92, 0.67, 0.19, 0.38, 0.37, 0x2d3030);
  }
  m.grid(2, 1, (u, v) => [0, 0.4 + u * 2.02, -3.23 - u * 0.8 + (v - 0.5) * (1.7 - 0.84 * u)], 0xcc5b32);
  return m.geometry();
}

export function lavaFlow() {
  const m = new SiteMesh();
  const spine = (x) => Math.sin(x * 0.16) * 2.5;
  const bank = (x, z) => {
    const across = Math.abs(z - spine(x));
    const shoulder = Math.exp(-((across / 18) ** 2));
    const hill = Math.max(0, x - 8) * 0.24 * Math.min(1, (90 - x) / 20);
    return Math.max(
      -0.2,
      hill * shoulder -
        0.19 +
        0.65 * Math.sin(x * 0.31 + z * 0.47) * shoulder * Math.min(1, Math.max(0, (x - 8) / 10)),
    );
  };
  m.grid(
    42,
    24,
    (u, v) => {
      const x = 4 + 86 * u,
        z = (v - 0.5) * 60;
      return [x, bank(x, z), z];
    },
    0x34302f,
  );
  m.grid(
    68,
    20,
    (u, v) => {
      const x = -12 + u * 92;
      const width = 5.8 + 3.9 * Math.sin(u * 2.6) + 0.8 * Math.cos(u * 17);
      const z = (v - 0.5) * 2 * width + spine(x);
      return [x, bank(x, z) + 0.29 + 0.61 * Math.sin(Math.PI * v), z];
    },
    0xffffff,
  );
  return m.geometry();
}

export function magmaMaterial() {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    uniforms: { heat: { value: 0 }, clock: { value: 0 }, front: { value: 13 } },
    vertexShader: `varying vec3 p;varying float melt;void main(){p=position;melt=color.r;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);}`,
    fragmentShader: `uniform float heat,clock,front;varying vec3 p;varying float melt;
      vec2 hash(vec2 a){return fract(sin(vec2(dot(a,vec2(27.1,91.1)),dot(a,vec2(81.3,43.7))))*4375.1);}
      void main(){
        if(melt<.8){
          float rock=fract(sin(dot(floor(p.xz*3.),vec2(17.1,61.7)))*1763.);
          gl_FragColor=vec4(vec3(.15,.135,.13)*(.68+rock*.31+.2*sin(p.x*.21+p.z*.34)),1.);return;
        }
        if(p.x<front+.8*sin(p.z*.85)+.09*p.z*p.z)discard;
        vec2 q=p.xz*vec2(.39,.61)+vec2(clock*.105,0.);
        q+=.26*vec2(sin(q.y*3.2+q.x),cos(q.x*1.7));
        vec2 k=floor(q),f=fract(q);float d1=10.,d2=10.;
        for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
          vec2 g=vec2(float(i),float(j));float d=length(g+.16+.69*hash(k+g)-f);
          if(d<d1){d2=d1;d1=d;}else{d2=min(d2,d);}
        }
        float seam=d2-d1;float flare=1.-smoothstep(.018,.24+heat*.12,seam);
        vec3 crust=mix(vec3(.036,.025,.031),vec3(.20,.085,.067),d1);
        vec3 liquid=mix(vec3(.93,.085,.006),vec3(1.,.84,.19),pow(flare,3.));
        gl_FragColor=vec4(mix(crust,liquid,flare*(.70+.30*heat)),1.);
      }`,
  });
}
