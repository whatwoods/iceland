import * as T from 'three';
import { skyPhotoGLSL } from './climate.js';
import { buildingShadow } from './building-material.js';

export function roofGeometry(profile) {
  const points = [],
    parts = [];
  function face(part, a, b, c, d) {
    for (const p of d ? [a, b, c, a, c, d] : [a, b, c]) {
      points.push(...p);
      parts.push(part);
    }
  }
  const eave = [
    [-0.5, 0, -0.5],
    [0.5, 0, -0.5],
    [0.5, 0, 0.5],
    [-0.5, 0, 0.5],
  ];
  if (profile === 'tank' || profile === 'spire') {
    const tank = profile === 'tank', sides = tank ? 20 : 4;
    const deck = tank ? .91 : 0;
    for (let i = 0; i < sides; i++) {
      const phi = (i + (tank ? 0 : .5)) * Math.PI * 2 / sides;
      const next = phi + Math.PI * 2 / sides;
      const radius = tank ? .5 : Math.SQRT1_2;
      const a = [Math.cos(phi)*radius, deck, Math.sin(phi)*radius];
      const b = [Math.cos(next)*radius, deck, Math.sin(next)*radius];
      face(tank ? 7 : 0,a,[0,1,0],b);
      if(tank) face(8,[a[0],0,a[2]],a,b,[b[0],0,b[2]]);
    }
  } else if (profile === 'barrel') {
    // 薄钢拱顶由连续拱带封闭，山墙退在卷边之后。
    const segments=12;
    for (let i=0;i<segments;i++) {
      const t0=i*Math.PI/segments, t1=(i+1)*Math.PI/segments;
      const y0=Math.sin(t0), z0=-.5*Math.cos(t0), y1=Math.sin(t1), z1=-.5*Math.cos(t1);
      face(0,[-.5,y0,z0],[-.5,y1,z1],[.5,y1,z1],[.5,y0,z0]);
      for (const end of [-1,1]) {
        const x=.486*end, outer=.5*end;
        face(5,[x,0,0],[x,y0,z0],[x,y1,z1]);
        face(1,[x,y0,z0],[outer,y0,z0],[outer,y1,z1],[x,y1,z1]);
      }
    }
  } else if(profile === 'mono'){
    const lo=[[-.5,0,-.5],[.5,0,-.5]], hi=[[-.5,1,.5],[.5,1,.5]];
    face(0,lo[0],hi[0],hi[1],lo[1]);
    face(5,hi[0],hi[1],eave[2],eave[3]);
    for(const i of [0,1])face(5,lo[i],hi[i],[hi[i][0],0,.5]);
    for(const [a,b] of [[lo[0],lo[1]],[lo[1],hi[1]],[hi[1],hi[0]],[hi[0],lo[0]]])
      face(1,a,b,[b[0],b[1]-.046,b[2]],[a[0],a[1]-.046,a[2]]);
  } else if (profile === 'flat') {
    const inner = eave.map(([x, , z]) => [x * 0.982, 0.72, z * 0.974]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4,
        a = eave[i],
        b = eave[j];
      const topA = [a[0], 1, a[2]],
        topB = [b[0], 1, b[2]];
      face(1, a, b, topB, topA);
      face(3, topA, topB, inner[j], inner[i]);
    }
    face(4, inner[0], inner[3], inner[2], inner[1]);
  } else {
    const end = profile === 'hip' ? 0.3 : 0.5;
    const lo = [-end, 1, 0],
      hi = [end, 1, 0];
    const paint = profile === 'glass' ? 6 : 0;
    face(paint, eave[0], lo, hi, eave[1]);
    face(paint, eave[3], eave[2], hi, lo);
    for (let i = 0; i < 4; i++) {
      const a = eave[i],
        b = eave[(i + 1) % 4];
      const lowerA = [a[0], -0.054, a[2]],
        lowerB = [b[0], -0.054, b[2]];
      face(1, a, b, lowerB, lowerA);
      face(3, lowerA, lowerB, [b[0] * 0.94, -0.054, b[2] * 0.94], [a[0] * 0.94, -0.054, a[2] * 0.94]);
    }
    for (const sign of [-1, 1]) {
      const peak = sign < 0 ? lo : hi;
      const a = [sign * 0.5, 0, -0.5],
        b = [sign * 0.5, 0, 0.5];
      if (profile === 'hip') {
        face(0, a, b, peak);
      } else {
        // 山墙退到瓦边后方，斜封檐和墙之间有可见的阴面。
        const x = sign * 0.485;
        face(profile==='glass' ? 6 : profile==='utility' ? 5 : 2, [x, 0, -0.5], [x, 0, 0.5], [x, 1, 0]);
        for (const edge of [a, b]) {
          const tip = [peak[0], 0.944, 0],
            low = [edge[0], -0.054, edge[2]];
          face(1, peak, edge, low, tip);
          face(3, low, tip, [x, tip[1], 0], [x, low[1], low[2]]);
        }
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  g.setAttribute('roofPart', new T.Float32BufferAttribute(parts, 1));
  g.computeVertexNormals();
  if (profile === 'barrel' || profile === 'tank') {
    const normal=g.getAttribute('normal'), point=g.getAttribute('position');
    const n=new T.Vector3();
    for(let i=0;i<point.count;i++){
      if(profile==='barrel'&&parts[i]===0) n.set(0,point.getY(i),4*point.getZ(i));
      else if(profile==='tank'&&parts[i]===8)n.set(point.getX(i),0,point.getZ(i));
      else continue;
      n.normalize();
      normal.setXYZ(i,n.x,n.y,n.z);
    }
  }
  return g;
}

const finishes = [0x465055, 0xa65649, 0x899496, 0x54726a, 0x723c36, 0x66696b, 0xb7b8ad, 0x3f575c]
  .map(
    (hex) =>
      'vec3(' +
      new T.Color(hex)
        .toArray()
        .map((v) => v.toFixed(4))
        .join(',') +
      ')',
  )
  .join(',');

export function roofMaterial(climate) {
  const material = new T.MeshLambertMaterial({ side: T.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      winter: climate.u.winter,
      wetness: climate.u.wetness,
      field: climate.u.field,
      sun: climate.u.sun,
      cloud: climate.u.cloud,
      skyK: climate.u.skyK,
      cloudPhoto: climate.u.cloudPhoto,
      daylight: climate.u.daylight,
    });
    const vary = 'varying vec3 roofCoord;varying float part,finishPhase,roofRise;\n';
    shader.vertexShader =
      vary +
      'attribute float roofPart;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vec3 sz=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      roofCoord=position*sz;part=roofPart;roofRise=sz.y;
      // 实例原点按 192 米平移，街区换批时仍取同一块屋面颜色。
      finishPhase=fract(instanceMatrix[3].x/48.+instanceMatrix[3].z/64.+sz.x*.043+sz.z*.088);
    `,
      );
    shader.fragmentShader =
      vary +
      'uniform float winter,wetness,daylight,cloud;uniform vec3 sun;uniform sampler2D field,cloudPhoto;\n' +
      skyPhotoGLSL +
      shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',buildingShadow)
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        const vec3 paints[8]=vec3[8](${finishes});
        vec2 sheetUV=roofCoord.xz*vec2(.088,.055)+finishPhase;
        vec4 patina=texture2D(field,sheetUV);
        float snow=0., coating=0., glaze=0.;
        if(part<.5){
          float pixel=fwidth(roofCoord.x);
          float ribs=sin(roofCoord.x*71.)*(1.-smoothstep(.016,.060,pixel));
          float seam=abs(fract(roofCoord.x/.83)-.5)*.83;
          float lap=1.-smoothstep(.006,.023+pixel,seam);
          float ridge=1.-smoothstep(.035,.092+fwidth(roofCoord.z),abs(roofCoord.z));
          float panel=floor(roofCoord.x/.83+.5);
          float finish=.5+.5*sin(panel*15.37+finishPhase*51.);
          float panelFade=1.-smoothstep(.09,.72,pixel);
          lap*=panelFade;
          ridge*=1.-smoothstep(.07,.36,fwidth(roofCoord.z));
          coating=(.0013*ribs+.005*lap)*panelFade;
          diffuseColor.rgb=paints[int(finishPhase*8.)]*(.93+.12*patina.a+.065*(finish-.5)*panelFade+.056*ribs-.14*lap+.13*ridge);
          diffuseColor.rgb*=1.-.20*wetness;
          snow=winter*(.65+.28*patina.r+.052*cos(roofCoord.z*.46+finishPhase*12.)-.15*ridge);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.82,.86),snow);
        }else if(part<1.5){
          diffuseColor.rgb=mix(vec3(.24,.263,.268),diffuseColor.rgb,.40);
        }else if(part<2.5){
          float boards=sin(roofCoord.y*47.)*(1.-smoothstep(.025,.105,fwidth(roofCoord.y)));
          diffuseColor.rgb*=.82+.058*boards;
          if(roofRise>1.5){
            vec2 attic=roofCoord.zy-vec2(0.,min(1.04,roofRise*.43));
            vec2 edge=abs(attic)-vec2(clamp(roofRise*.13,.24,.40),.32);
            float aa=clamp(max(fwidth(attic.x),fwidth(attic.y))*.64,.004,.16);
            float casing=1.-smoothstep(-aa,aa,max(edge.x,edge.y));
            float pane=1.-smoothstep(-aa,aa,max(edge.x+.055,edge.y+.056));
            float mullion=smoothstep(.012-aa,.022+aa,min(abs(attic.x),abs(attic.y)));
            vec3 glass=mix(vec3(.060,.088,.106),vec3(.11,.137,.15),smoothstep(-.24,.25,attic.y));
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.63,.60),casing);
            diffuseColor.rgb=mix(diffuseColor.rgb,glass,pane*mullion);
          }
        }else if(part<3.5){
          diffuseColor.rgb=vec3(.15,.16,.154);
        }else if(part<4.5){
          float joint=abs(fract(roofCoord.z/1.32)-.5)*1.32;
          float overlap=(1.-smoothstep(.009,.024+fwidth(roofCoord.z),joint))*(1.-smoothstep(.16,.51,fwidth(roofCoord.z)));
          snow=winter*(.74+.25*patina.a);
          diffuseColor.rgb=mix(vec3(.092,.104,.102)*(.83+.32*patina.r+.22*overlap),vec3(.80,.84,.86),snow);
        }else if(part<5.5){
          float ripple=cos(roofCoord.z*54.)*(1.-smoothstep(.022,.10,fwidth(roofCoord.z)));
          diffuseColor.rgb*=.80+.067*ripple+.12*patina.g;
        }else if(part<6.5){
          vec2 panel=vec2(roofCoord.x,(abs(roofCoord.z)+roofCoord.y)*.86);
          vec2 joint=abs(fract(panel/vec2(1.19,1.64)+.5)-.5)*vec2(1.19,1.64);
          vec2 bar=1.-smoothstep(vec2(.014),vec2(.026)+fwidth(panel),joint);
          bar*=1.-smoothstep(vec2(.11),vec2(.54),fwidth(panel));
          glaze=1.-max(bar.x,bar.y);
          diffuseColor.rgb=mix(vec3(.30,.33,.30),vec3(.145,.206,.180)*(.84+.32*patina.r),glaze);
          snow=winter*(.42+.34*patina.a);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.73,.79,.79),snow);
        }else{
          float sheet=part<7.5?atan(roofCoord.x,roofCoord.z)*4.45:roofCoord.y*3.86;
          float dist=abs(fract(sheet+.5)-.5);
          float hoop=(1.-smoothstep(.025,.073+fwidth(sheet),dist))*(1.-smoothstep(.11,.41,fwidth(sheet)));
          diffuseColor.rgb*=.78+.17*patina.a+.22*hoop;
          if(part<7.5){snow=winter*.72;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.77,.81,.81),snow);}

        }`,
        )
        .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
        vec3 gx=cross(dy,normal),gy=cross(normal,dx);
        float det=dot(dx,gx);
        vec3 gradient=(gx*dFdx(coating)+gy*dFdy(coating))*sign(det)/max(abs(det),.000001);
        normal=normalize(normal-clamp(gradient,vec3(-.18),vec3(.18))*(1.-snow));
        `)
        .replace(
          '#include <opaque_fragment>',
          `
        if(part<.5||(part>3.5&&part<4.5)||part>5.5){
          vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
          float fres=pow(1.-abs(dot(normalize(vViewPosition),normal)),3.);
          vec3 sky=skyPhoto(ray,0.);
          outgoingLight=mix(outgoingLight,sky*sky*(.06+.94*daylight),glaze*(1.-snow)*(.18+.61*fres));
          outgoingLight+=daylight*(1.-snow)*(.032+.16*wetness)*(.23+fres)*sky*sky;
          #if NUM_DIR_LIGHTS > 0
            float glint=pow(max(0.,dot(ray,sun)),31.+41.*wetness)*(.17+.25*wetness)*(1.-snow);
            outgoingLight+=vec3(.76,.73,.64)*directionalLights[0].color*(.29*vLocalSunlight*glint);
          #endif
        }
        #include <opaque_fragment>`,
        );
  };
  return material;
}
