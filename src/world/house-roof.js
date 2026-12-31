import { snowLightGLSL } from './frozen-ground.js';
import { curveGLSL } from '../render/scene-color.js';
import * as T from 'three';
import { skyPhotoGLSL } from './climate.js';
import { buildingShadow } from './building-material.js';
import { claddingGLSL } from './building-style.js';

export function roofGeometry(profile, distant = false) {
  const points = [], parts = [], indices = [];
  function face(part, a, b, c, d) {
    const i = parts.length;
    indices.push(i, i+1, i+2);
    if (d) indices.push(i, i+2, i+3);
    for (const p of d ? [a, b, c, d] : [a, b, c]) {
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
    // 卷边从钢板外沿折向内缩的山墙。不能与拱面共面，否则斜看会露出跳动的亮斑。
    const segments=18;
    for (let i=0;i<segments;i++) {
      const t0=i*Math.PI/segments, t1=(i+1)*Math.PI/segments;
      const y0=Math.sin(t0), z0=-.5*Math.cos(t0), y1=Math.sin(t1), z1=-.5*Math.cos(t1);
      face(9,[-.5,y0,z0],[-.5,y1,z1],[.5,y1,z1],[.5,y0,z0]);
      for (const end of [-1,1]) {
        const x=.486*end, outer=.5*end;
        const a=[x,y0*.972,z0*.972], b=[x,y1*.972,z1*.972];
        face(5,[x,0,0],a,b);
        face(1,a,[outer,y0,z0],[outer,y1,z1],b);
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
    face(0, eave[0], lo, hi, eave[1]);
    face(0, eave[3], eave[2], hi, lo);
    // 远处保留原屋脊、坡面和山墙，省掉不足一个像素的封檐和檐底。
    if (!distant) for (let i = 0; i < 4; i++) {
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
        const x = sign * (distant ? .5 : .485);
        face(2, [x, 0, -0.5], [x, 0, 0.5], [x, 1, 0]);
        if (distant) continue;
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
  g.setIndex(indices);
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  g.setAttribute('roofPart', new T.Float32BufferAttribute(parts, 1));
  g.computeVertexNormals();
  if (profile === 'barrel' || profile === 'tank') {
    const normal=g.getAttribute('normal'), point=g.getAttribute('position');
    const n=new T.Vector3();
    for(let i=0;i<point.count;i++){
      if(profile==='barrel'&&parts[i]===9) n.set(0,point.getY(i),4*point.getZ(i));
      else if(profile==='tank'&&parts[i]===8)n.set(point.getX(i),0,point.getZ(i));
      else continue;
      n.normalize();
      normal.setXYZ(i,n.x,n.y,n.z);
    }
  }
  return g;
}

// 与 building-style.js 的 roofs 同序。
const finishes = [0x7f342b, 0x8f4a36, 0x2f3335, 0x676e70, 0x3a5b4a, 0x3d5a6d, 0xa3a9aa, 0x5f332d, 0xbfc2bd, 0x5c6b33]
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
      linearOutput: climate.u.linearOutput,
      winter: climate.u.winter,
      wetness: climate.u.wetness,
      field: climate.u.field,
      sun: climate.u.sun,
      cloud: climate.u.cloud,
      skyK: climate.u.skyK,
      cloudPhoto: climate.u.cloudPhoto,
      daylight: climate.u.daylight,
      beamTint: climate.u.beamTint,
    });
    const vary = 'varying vec3 roofCoord;varying float part,finishPhase,roofRise,gableHalf;flat varying float roofLook;\n';
    shader.vertexShader =
      vary +
      'attribute float roofPart,roofStyle;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vec3 sz=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      roofLook=mod(roofStyle,512.);
      part=roofPart;
      if(roofStyle>=1024.&&(part==0.||part==2.))part=6.;
      else if(roofStyle>=512.&&part==2.)part=5.;
      // 山墙按固定的挑檐退进去，长楼不会露出一米多的屋面背面。
      if((part==1.||part==2.||part==5.)&&abs(position.x)<.495)transformed.x=sign(position.x)*(.5-min(.22/sz.x,.03));
      roofCoord=position*sz;roofRise=sz.y;gableHalf=.5*sz.z;
      // 拱顶按弧长排板，垂直的下缘也有与屋脊相同的接缝和锈蚀密度。
      if(roofPart==9.){
        part=0.;
        roofCoord.z=atan(2.*position.z,position.y)*(.5*(gableHalf+roofRise));
      }
      // 实例原点按 192 米平移，街区换批时仍取同一块屋面颜色。
      finishPhase=fract(instanceMatrix[3].x/48.+instanceMatrix[3].z/64.+sz.x*.043+sz.z*.088);
    `,
      );
    shader.fragmentShader =
      vary +
      'uniform float linearOutput,winter,wetness,daylight,cloud;uniform vec3 sun,beamTint;uniform sampler2D field,cloudPhoto;\n' +
      curveGLSL + snowLightGLSL +
      skyPhotoGLSL + claddingGLSL +
      shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',buildingShadow)
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        const vec3 paints[10]=vec3[10](${finishes});
        float tone=mod(roofLook,16.),skin=mod(floor(roofLook/16.),8.),whiteTrim=mod(floor(roofLook/128.),2.),skylight=step(256.,roofLook);
        bool turf=tone>8.5;
        bool upright=(part>1.5&&part<2.5)||(part>4.5&&part<5.5);
        vec2 flatUV=upright?roofCoord.zy:roofCoord.xz;
        vec2 sheetUV=flatUV*vec2(.088,.055)+finishPhase;
        vec4 patina=texture2D(field,sheetUV);
        vec4 run=texture2D(field,flatUV*vec2(.47,.052)+finishPhase*3.);
        vec4 grit=texture2D(field,flatUV*1.3+finishPhase);
        // 积雪按板面原始坡度留存，铆钉和波纹的法线扰动不影响雪线。
        float snowBase=winter>0.?winter*smoothstep(.22,.68,abs(dot(normalize(vNormal),viewMatrix[1].xyz))+.24*(patina.g-.5)+.15*(grit.b-.5)):0.;
        float snow=0., coating=0., glaze=0.;
        vec2 wallTilt=vec2(0.);
        if(part<.5&&turf){
          // 草顶：草丛成簇，坡脚更密更湿。
          float tuft=texture2D(field,roofCoord.xz*.43+finishPhase).r;
          float pixel=max(fwidth(roofCoord.x),fwidth(roofCoord.z));
          vec3 lush=mix(vec3(.060,.092,.022),vec3(.155,.170,.052),smoothstep(.2,.8,patina.a));
          lush=mix(lush,vec3(.20,.175,.075),.55*smoothstep(.55,.9,run.a));
          diffuseColor.rgb=lush*(.62+.55*tuft+.35*(grit.b-.5)*(1.-smoothstep(.01,.06,pixel)));
          coating=(.05*tuft+.012*grit.r)*(1.-smoothstep(.02,.2,pixel));
          snow=snowBase*(.55+.4*patina.r);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.82,.86),snow);
        }else if(part<.5){
          float pixel=fwidth(roofCoord.x),age=fract(finishPhase*5.7);
          float ribFade=1.-smoothstep(.018,.055,pixel);
          float ribs=sin(roofCoord.x*68.3)*ribFade;
          float seam=abs(fract(roofCoord.x/.83)-.5)*.83;
          float lap=1.-smoothstep(.006,.023+pixel,seam);
          float ridge=1.-smoothstep(.10,.13+fwidth(roofCoord.z),abs(roofCoord.z));
          float panel=floor(roofCoord.x/.83+.5);
          float finish=roomSeed(vec2(panel,finishPhase*91.));
          float panelFade=1.-smoothstep(.09,.72,pixel);
          lap*=panelFade;
          // 横向搭接下缘先锈，钉孔往下淌。
          float down=abs(roofCoord.z)+finishPhase*2.,course=fract(down/2.2)*2.2;
          float joint=(1.-smoothstep(.012,.03+fwidth(down),course))*(1.-smoothstep(.02,.12,fwidth(down)));
          float bleed=exp(-course*2.2);
          ridge*=1.-smoothstep(.07,.36,fwidth(roofCoord.z));
          coating=(.0034*ribs+.006*lap-.006*joint)*panelFade;
          vec3 paint=paints[int(tone)];
          float luma=dot(paint,vec3(.25,.60,.15));
          paint=mix(paint,vec3(luma)*.5+paint*.62,(.12+.42*age)*smoothstep(.30,.75,run.r*.5+patina.a*.5));
          paint*=.90+.18*patina.r+.11*(finish-.5)*panelFade+.10*ribs-.20*lap-.26*joint+.08*ridge;
          float loss=run.r*.72+patina.a*.24+.16*bleed;
          float rust=smoothstep(.90-.30*age*age,1.10-.24*age*age,loss)*(tone==6.?.95:.75);
          paint=rustOn(paint,rust,grit.b);
          paint=mix(paint,vec3(luma),.27);
          float edgeShade=smoothstep(.58,1.,abs(roofCoord.z)/max(gableHalf,.1));
          paint*=1.06-.31*edgeShade+.11*(finishPhase-.5);
          paint*=1.-.22*ridge*step(.5,fract(finishPhase*13.));
          diffuseColor.rgb=paint*(1.-.24*wetness);
          if(skylight>.5&&gableHalf>2.4){
            // 天窗：一侧坡面两扇，深色窗框高出瓦面。
            vec2 lead=vec2(abs(roofCoord.x-1.35)-1.15,abs(roofCoord.z*(fract(finishPhase*37.)>.5?1.:-1.)-gableHalf*.56));
            float aaL=clamp(max(pixel,fwidth(roofCoord.z))*.6,.003,.2);
            vec2 rim=abs(lead)-vec2(.39,.50);
            float curb=1.-smoothstep(-aaL,aaL,max(rim.x,rim.y)),pane=1.-smoothstep(-aaL,aaL,max(rim.x,rim.y)+.065);
            diffuseColor.rgb=mix(mix(diffuseColor.rgb,vec3(.055,.058,.058),curb),vec3(.022,.027,.030),pane);
            coating*=1.-curb;glaze=pane;
          }
          snow=snowBase*(1.-glaze*.6)*(.65+.28*patina.r+.052*cos(roofCoord.z*.46+finishPhase*12.)-.15*ridge-.044*lap-.058*joint);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.82,.86),snow);
        }else if(part<1.5){
          diffuseColor.rgb=mix(mix(vec3(.16,.175,.178),diffuseColor.rgb,.40),vec3(.60,.595,.565),whiteTrim)*(.84+.22*patina.r);
        }else if(part<2.5){
          vec2 gable=roofCoord.zy;
          float rafter=max(0.,roofRise*(1.-abs(gable.x)/max(.5,gableHalf))-gable.y);
          diffuseColor.rgb=cladding(skin,gable,diffuseColor.rgb,finishPhase,gable.y+3.,patina,run,grit,wetness,wallTilt);
          diffuseColor.rgb*=1.-.42*exp(-rafter*3.4);
          if(roofRise>1.5){
            vec2 attic=roofCoord.zy-vec2(0.,min(1.04,roofRise*.43));
            vec2 edge=abs(attic)-vec2(clamp(roofRise*.13,.24,.40),.32);
            float aa=clamp(max(fwidth(attic.x),fwidth(attic.y))*.64,.004,.16);
            float casing=1.-smoothstep(-aa,aa,max(edge.x,edge.y));
            float pane=1.-smoothstep(-aa,aa,max(edge.x+.055,edge.y+.056));
            float mullion=smoothstep(.012-aa,.022+aa,min(abs(attic.x),abs(attic.y)));
            vec3 glass=mix(vec3(.060,.088,.106),vec3(.11,.137,.15),smoothstep(-.24,.25,attic.y));
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.63,.60),casing);wallTilt*=1.-casing;
            diffuseColor.rgb=mix(diffuseColor.rgb,glass,pane*mullion);
          }
        }else if(part<3.5){
          diffuseColor.rgb=vec3(.15,.16,.154);
        }else if(part<4.5){
          float joint=abs(fract(roofCoord.z/1.32)-.5)*1.32;
          float overlap=(1.-smoothstep(.009,.024+fwidth(roofCoord.z),joint))*(1.-smoothstep(.16,.51,fwidth(roofCoord.z)));
          snow=snowBase*(.74+.25*patina.a);
          diffuseColor.rgb=mix(vec3(.092,.104,.102)*(.83+.32*patina.r+.22*overlap),vec3(.80,.84,.86),snow);
        }else if(part<5.5){
          diffuseColor.rgb=cladding(skin,roofCoord.zy,diffuseColor.rgb,finishPhase,roofCoord.y+3.,patina,run,grit,wetness,wallTilt);
        }else if(part<6.5){
          vec2 panel=vec2(roofCoord.x,(abs(roofCoord.z)+roofCoord.y)*.86);
          vec2 joint=abs(fract(panel/vec2(1.19,1.64)+.5)-.5)*vec2(1.19,1.64);
          vec2 bar=1.-smoothstep(vec2(.014),vec2(.026)+fwidth(panel),joint);
          bar*=1.-smoothstep(vec2(.11),vec2(.54),fwidth(panel));
          glaze=1.-max(bar.x,bar.y);
          diffuseColor.rgb=mix(vec3(.30,.33,.30),vec3(.145,.206,.180)*(.84+.32*patina.r),glaze);
          snow=snowBase*(.42+.34*patina.a);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.73,.79,.79),snow);
        }else{
          float sheet=part<7.5?atan(roofCoord.x,roofCoord.z)*4.45:roofCoord.y*3.86;
          float dist=abs(fract(sheet+.5)-.5);
          float hoop=(1.-smoothstep(.025,.073+fwidth(sheet),dist))*(1.-smoothstep(.11,.41,fwidth(sheet)));
          diffuseColor.rgb*=.78+.17*patina.a+.22*hoop;
          if(part<7.5){snow=snowBase*.72;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.77,.81,.81),snow);}

        }`,
        )
        .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
        vec3 gx=cross(dy,normal),gy=cross(normal,dx);
        float det=dot(dx,gx);
        vec3 gradient=(gx*dFdx(coating)+gy*dFdy(coating))*sign(det)/max(abs(det),.000001);
        normal=normalize(normal-clamp(gradient,vec3(-.34),vec3(.34))*(1.-snow));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(.26,.60,.14))),.12);
        if(upright)normal=tiltWall(normal,wallTilt,viewMatrix);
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
        // 地形的雪是显示色，屋顶的 Lambert 材质在场景线性空间合成。
        float cover=smoothstep(.15,.92,snow)*snowWeight();
        if(cover>0.){
          float roofSun=0.;
          #if NUM_DIR_LIGHTS > 0
            roofSun=vLocalSunlight;
          #endif
          float grain=.855+.17*(patina.r-.5)+.08*(run.g-.5)+.13*(grit.a-.5);
          vec3 white=snowDay(vec3(.76,.80,.84)*grain,inverseTransformDirection(normal,viewMatrix),roofSun,1.);
          outgoingLight=mix(outgoingLight,linearOutput>.5?toScene(white):eotf(white),cover);
        }
        #include <opaque_fragment>`,
        );
  };
  return material;
}
