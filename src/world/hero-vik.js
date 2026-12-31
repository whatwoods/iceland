import * as T from 'three';
import { airGLSL } from './climate.js';
import { cameraDiscard } from './camera-fade.js';
import { localSunlightGLSL } from './sunlight.js';
import { noise } from './site-mesh.js';

// 石基贴着原有基础，山墙后门和窗套按木框外缘收边。
export function* vikGarden(m, site, base, ground, fine) {
  const dark = 0x3b3733, chalk = 0xcac5b7;
  for (const side of [-1, 1]) {
    m.box(4.49 * side, -.2, -2.29, .25, .88, 18.36, 0x76736b, 61);
    for (let j = 0; j < 4; j++) {
      const z = (j * .43 - .92) * 8.8;
      m.box(4.61 * side, 1.76, z, .32, .12, 1.44, chalk);
      m.box(4.66 * side, 1.91, z, .06, 2.62, .053, chalk);
      for (const y of [2.78,3.62,4.41]) m.box(4.66 * side, y, z, .06, .047, 1.04, chalk);
    }
    m.box(side * 4.59, .63, -2.29, .122, .098, 18.47, chalk);
    m.box(side * 4.59, .65, -11.31, .133, 5.02, .18, chalk);
    m.box(side * 4.51, 5.57, -2.29, .31, .115, 18.4, dark);
    m.box(side * 2.26, -.2, -11.49, 4.54, .88, .27, 0x76736b, 61);
  }
  if (!ground) return;
  m.grid(38, 50, (u, v) => {
    const x = u * 19 - 9, z = v * 27 - 18;
    const X = site.x + x * site.cs + z * site.sn, Y = site.y + x * site.sn - z * site.cs;
    const road = ground.roads.nearest(X, Y, 16);
    const gap = Math.min(road ? road.d - road.s.half : 6, 19 * Math.min(u, 1-u), 27 * Math.min(v, 1-v));
    return [x, ground.height(X, Y) - base + .074 - .39 * (1-T.MathUtils.smoothstep(gap, .52, 1.24)), z];
  }, 0x637240, 56);
  // 只在现有草坡上种花，随路网退让。用两片交叉花序，花冠向上收细。
  for (let i = 0; i < (fine ? 1940 : 490); i++) {
    if (!(i % 72)) yield;
    const group = i % 24;
    const x = -10 + 31 * noise(group, 41) + (noise(i, 7) - .5) * 6;
    const z = -13.8 - 13 * noise(group, 37) + (noise(i, 9) - .5) * 4;
    const X = site.x + x * site.cs + z * site.sn, Y = site.y + x * site.sn - z * site.cs;
    const road = ground.roads.nearest(X, Y, 12);
    if (road && road.d < road.s.half + .78) continue;
    const y = ground.height(X, Y) - base, h = .49 + .62 * noise(i, 6);
    const color = [0x8672af, 0x7160a3, 0x554685, 0x9382bc, 0xc1b1cb][i % 5];
    for (const a of [i, i + 1.57]) {
      m.grid(1, 4, (u, v) => {
        const d = (u - .5) * (v < .5 ? .49 : v < .75 ? .25 : v < .95 ? .096 : .035);
        return [x + d * Math.cos(a) + .16 * Math.cos(i) * v, y - .07 + h * v, z + d * Math.sin(a) + .13 * Math.sin(i) * v];
      }, color, 57);
    }
  }
}

// 使用与正式模型相同的归一化顶点色，启动预热才会命中同一条绘制管线。
export function vikSample({ uniforms, vertexShader }) {
  const geometry = new T.PlaneGeometry(1, 1);
  geometry.setAttribute('surface', new T.Float32BufferAttribute(new Float32Array(12), 3));
  geometry.setAttribute('color', new T.Uint8BufferAttribute(new Uint8Array(12), 3, true));
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms, vertexShader, vertexColors: true, side: T.DoubleSide,
    fragmentShader: airGLSL + localSunlightGLSL + `
    uniform float cameraRange,ditherPhase;
    uniform sampler2D bakedFace;
    uniform highp sampler2DArray photoGround;
    varying vec3 p,n,local,objectNormal,st,c,axisX;
    float rib(float at,float width){
      float px=max(.001,fwidth(at));
      return (1.-smoothstep(width-.5*px,width+.5*px,abs(fract(at+.5)-.5)))*(1.-smoothstep(.32,.86,px));
    }
    void main(){
      ${cameraDiscard}
      vec3 ray=p-cameraPosition;
      vec3 norm=faceforward(normalize(n),ray,n);
      float kind=floor(st.z+.5);
      vec3 color=c;
      vec2 face=vec2(abs(objectNormal.x)>abs(objectNormal.z)?local.z:local.x,local.y);
      float grain=texture(field,face*.61).a;
      float sunshine=localSunlight(p);
      if(kind==56.){
        float turf=texture(photoGround,vec3(local.xz*.244,3.)).g;
        color=mix(vec3(.225,.316,.125),vec3(.526,.49,.253),grain)*(.48+turf);
        color=mix(color,vec3(.74,.79,.82),winter);
      }else if(kind==57.){
        if(winter>.1)discard;
        float across=abs(st.x-.5)*2.;
        float leaf=texture(field,local.xz*2.+local.y*.33).a;
        float row=cos(st.y*91.+st.x*5.);
        float flower=smoothstep(.54,.69,st.y);
        float width=mix(.66+.51*leaf,.57+.14*row+.34*leaf,flower);
        if(across>width||st.y<.57&&across>.12&&leaf<.34)discard;
        color=mix(vec3(.24,.324,.125)*(.62+.82*leaf),c*(.82+.39*leaf+.19*row+.19*st.y),flower);
        color=mix(color,vec3(.37,.29,.13),autumn*.83);
        norm=normalize(norm*.25+vec3(0.,.76,0.));
      }else if(kind==61.){
        vec2 course=face*vec2(1.54,3.65);
        course.x+=.5*mod(floor(course.y),2.);
        float mortar=max(rib(course.x,.027),rib(course.y,.058));
        color=vec3(.36,.344,.31)*(.62+texture(photoGround,vec3(face*.51,2.)).g+.32*grain-.44*mortar);
      }else if(kind==28.)color=vec3(.86);
      else if(kind==33.)color=vec3(.31,.22,.14);

      // 维克白墙的竖板和红色波纹铁皮。高频沟槽远处收成板幅接缝。
      else if(kind==72.||kind==67.){
        bool roof=kind==67.;
        float run=roof&&local.y<10.5?local.z:face.x;
        float panel=run*(roof?1.58:4.25);
        vec2 metal=vec2(run,local.y);
        float wash=texture(field,metal*vec2(.35,.041)).a;
        float seam=rib(panel,.054);
        float rim=rib(panel-.117,.07);
        float corrugation=cos(run*54.)*(1.-smoothstep(.032,.104,fwidth(run)));
        float rain=texture(field,metal*vec2(1.1,.083)).r;
        float low=1.-smoothstep(.5,2.8,local.y+.67*wash);
        if(roof){
          color=mix(vec3(.35,.072,.063),vec3(.686,.224,.173),.56*wash+.44*rain);
          color*=.94+.14*corrugation-.28*seam+.14*rim+.09*grain;
          color=mix(color,vec3(.82,.84,.87),winter*smoothstep(.24,.78,norm.y));
        }else{
          float edge=abs(local.x)*.93+local.y;
          float eave=smoothstep(9.43,10.28,edge)*(1.-smoothstep(10.26,10.48,edge));
          color=vec3(.855,.849,.812)*(.906+.112*wash+.059*rain+.025*cos(floor(panel)*2.78));
          color*=1.-.14*seam+.071*rim-.17*low-.23*eave;
        }
        if(st.x>0.&&st.x<1.&&st.y>0.&&st.y<1.)color*=.84+.16*texture(bakedFace,st.xy).b;
      }
      vec3 lit=illuminate(color,.14+.86*max(0.,dot(norm,sun)),sunshine);
      if(kind==72.||kind==28.)lit+=color*.139*daylight;
      if(kind==52.||kind==69.) {
        vec3 R=reflect(normalize(ray),norm);
        lit=mix(vec3(.062,.09,.113)*daylight,horizonColor(R),.16+.15*max(0.,R.y));
      }
      gl_FragColor=vec4(emitColor(haze(lit,normalize(ray),length(ray),p.y)),1.);
    }`,
  }));
  mesh.frustumCulled = false;
  return mesh;
}
