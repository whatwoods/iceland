import { snowLightGLSL } from './frozen-ground.js';
import { outputGLSL } from '../render/scene-color.js';
import { landmarkPosition, relicModels } from '../game/discovery-models.js';
import { cameraRange, ditherPhase, cameraDiscard } from './camera-fade.js';
import { basaltGLSL } from './basalt.js';
import * as T from 'three';
import records from '../../docs/data/landmarks.json';
import { project, convergence } from './projection.js';
import { farGeometry, loadCar } from '../fleet.js';
import { LandmarkMesh, SiteMesh, finish as f, noise } from './site-mesh.js';
import { architecture, architectureSurface, churchMaterial, plaza } from './site-buildings.js';
import { squareBeds, pavingContact, pavingLayers, pavingSurfaces } from './plaza-contact.js';
import { flowerAtlas } from './meadow-flowers.js';
import { skogafoss, seljalandsfoss, kirkjufellsfoss, dettifoss, hengifoss, godafoss, svartifoss, gullfoss } from './falls.js';
import { gorge, gorgeBed, stackSurface } from './site-nature.js';
import { craterLake, poolWaterGLSL } from './landmark-pools.js';
import { coastGLSL, basaltCliff, seaStacks, headland, lighthouse, stapiArch } from './coast-rocks.js';
import { blackShore, hexagonsGLSL } from './hero-banks.js';
import { bridgeEdge, fellGLSL } from './hero-kirkjufell.js';
import { vikGarden, vikSample } from './hero-vik.js';
import { plungeMaterials } from './falls-face.js';
import { fallsGLSL, mistVertex, mistFragment, plumeVertex, plumeFragment } from './falls-material.js';
import { loadHero, releaseHero } from './hero-assets.js';
import { quayBase } from './harbours.js';
import { fleetAt, boatDetailGLSL, boatFoldGLSL } from './harbour-boats.js';
import { atlasCell, civicSurface, heroSurface } from './hero-material.js';
import { airGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';

export const sights = new Map(records.filter((s) => s.kind === 'sight').map((s) => [s.id, s]));
const supplemental = [
  ['husavikurkirkja', 'building', 66.04578, -17.34215, 0, 27, 17],
  ['glaumbaer', 'building', 65.61147, -19.5047, 100, 6, 36],
  ['stykkisholmskirkja', 'building', 65.0739, -22.7218, 320, 27, 30],
  ['stykkisholmur-harbour', 'building', 65.07918, -22.7243, 75, 8, 70],
  ['reykjavik-harbour', 'building', 64.1531, -21.9392, 130, 8, 70],
  ['vikurkirkja', 'church', 63.42052, -19.00291, 207, 18, 10],
  ['halsanefshellir', 'columns', 63.4025, -19.04069, 197, 18, 48],
  ['strokkur', 'geyser', 64.3128, -20.3007, 0, 26, 10],
];
export const sites = records
  .concat(
    supplemental.map(([id, type, lat, lon, facing_deg, height_m, width_m]) => ({
      id,
      type,
      lat,
      lon,
      facing_deg,
      size: { height_m, width_m },
    })),
  )
  .map((s) => {
    const [x, y] = landmarkPosition(s);
    const angle = Math.PI - ((s.facing_deg - convergence(s.lon)) * Math.PI) / 180;
    // 两座教堂按当地小巷的边线退让。模型和碰撞都取这个位置，册页和地图保留实地坐标。
    const cs = Math.cos(angle), sn = Math.sin(angle);
    const [u, v] = s.id === 'akureyrarkirkja' ? [-.5, 9.75] : s.id === 'hallgrimskirkja' ? [3.9, 6.75] : [0, 0];
    return { ...s, x: x + cs * u + sn * v, y: y + sn * u - cs * v, angle, cs, sn };
  });
const buildings = sites.filter(
  (s) => ['church', 'lighthouse', 'building'].includes(s.type) && !s.id.endsWith('harbour'),
);
export function heroFootprint(x, y) {
  return buildings.some((s) => {
    const dx = x - s.x,
      dy = y - s.y;
    if (s.id === 'seydisfjardarkirkja' && Math.abs(dx) + Math.abs(dy) < 140) {
      const z = dx * s.sn - dy * s.cs;
      if (z > 34 && z < 87 && Math.abs(dx * s.cs + dy * s.sn) < 15) return true;
    }
    if (Math.abs(dx) + Math.abs(dy) > s.size.width_m * 2 + 30) return false;
    // 草皮屋是一组房子，连同黄屋和教堂所在的整块地。
    if (s.id === 'glaumbaer') return Math.hypot(dx, dy) < 75;
    const across = dx * s.cs + dy * s.sn,
      along = dx * s.sn - dy * s.cs;
    const half = s.size.width_m * 0.52;
    return (
      Math.abs(across) < half + 2 && Math.abs(along) < (s.type === 'church' || s.id.endsWith('kirkja') ? half * 1.8 : half * 0.55) + 2
    );
  });
}
// 这些瀑布的崖壁和水由程序长出，不读模型文件。
const grownFalls = { svartifoss, godafoss, skogafoss, seljalandsfoss, kirkjufellsfoss, dettifoss, hengifoss, gullfoss };
function rockArray(data, size) {
  const map = new T.DataArrayTexture(data, size, size, 4);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = size > 1 ? T.LinearMipmapLinearFilter : T.LinearFilter;
  map.generateMipmaps = size > 1;
  map.anisotropy = size > 1 ? 4 : 1;
  map.needsUpdate = true;
  return map;
}
// 崖壁的扫描岩纹，走近瀑布或峡谷才下载，解码后逐渐接替地表贴图。
function loadRock(uniforms, ready) {
  const img = new Image();
  img.onload = () => img.decode().catch(() => {}).then(() => {
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    uniforms.fallRock.value.dispose();
    uniforms.fallRock.value = rockArray(canvas, img.width);
    ready(performance.now());
  });
  img.src = './tex/fall-rock.webp';
}
function siteMaterial(env) {
  const atlas = new T.TextureLoader().load('./tex/landmarks.webp');
  const loader = new T.TextureLoader();
  return new T.ShaderMaterial({
    uniforms: {
      ...env.u, cameraRange, ditherPhase,
      atlas: { value: atlas },
      heroAtlas: { value: loader.load('./tex/hero-surfaces.webp') },
      siteOrigin: { value: new T.Vector2() },
      fleetFocus: { value: new T.Vector2() },
      waterAtlas: { value: loader.load('./tex/hero-water-metal.webp') },
      bakedFace: { value: atlas },
      flowerMap: { value: atlas },
      fallRock: { value: rockArray(new Uint8Array(16), 1) },
      fallReady: { value: 0 },
    },
    vertexColors: true,
    side: T.DoubleSide,
    vertexShader: `${boatDetailGLSL}
    attribute vec3 surface; varying vec3 st,p,local,n,objectNormal,axisX,c;uniform float seconds,winter;
    void main(){st=surface;c=color;vec3 q=position;
      if(surface.z==75.&&winter>.5){gl_Position=vec4(2.,2.,2.,1.);return;}
      vec3 shadingNormal=normal;
      // 港里的船按实例摆（harbour-boats.js）：品红顶点色换成实例色。
      #ifdef USE_INSTANCING_COLOR
      ${boatFoldGLSL}
      if(color.r>.99&&color.g<.01&&color.b>.99)c=instanceColor;
      #endif
      #ifdef USE_INSTANCING
      q=(instanceMatrix*vec4(q,1.)).xyz;shadingNormal=mat3(instanceMatrix)*shadingNormal;
      #endif
      if(st.z>10.5&&st.z<11.5){float phase=mod(seconds+41.,421.);float strength=smoothstep(0.,1.4,phase)*(1.-smoothstep(3.,7.,phase));
        q.y*=strength;q.x+=strength*sin(q.y*.3+seconds*4.)*q.y*.025;}
      axisX=modelMatrix[0].xyz;objectNormal=shadingNormal;local=q;p=(modelMatrix*vec4(q,1.)).xyz;n=mat3(modelMatrix)*shadingNormal;
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    fragmentShader:
      airGLSL + localSunlightGLSL +
      `
    uniform float cameraRange,ditherPhase;uniform sampler2D atlas,heroAtlas,waterAtlas,bakedFace;uniform highp sampler2DArray photoGround;uniform vec2 siteOrigin;varying vec3 st,p,local,n,objectNormal,axisX,c;
    uniform sampler2D flowerMap;
    vec3 tile(vec2 cell,vec2 uv){return texture2D(atlas,(cell+.018+.964*fract(uv))*.5).rgb;}
    ${basaltGLSL}
    ${snowLightGLSL}
    ${heroSurface}
    ${architectureSurface}
    ${civicSurface}
    ${fallsGLSL}
    ${poolWaterGLSL}
    ${coastGLSL}
    void main(){
      ${cameraDiscard}
      vec3 norm=normalize(n);norm=faceforward(norm,normalize(p-cameraPosition),norm);
      vec3 view=normalize(cameraPosition-p);vec3 color=c;
      if(abs(st.z-78.)<.25){
        vec3 lamp=c*(.93+.07*daylight);
        gl_FragColor=vec4(emitColor(haze(lamp,-view,length(p-cameraPosition),p.y)),1.);
        return;
      }
      float sunshine=localSunlight(p);
      #if !defined(HARPA) && !defined(HALLGRIM)
      if(st.z>74.5&&st.z<77.5){
        // 黑瀑布的落叶与挂苔沿着枝头打散，溪岸的细枝保留到冬季。
        if(st.z<76.5){
          vec2 v=st.xy-.5;
          float tuft=min(dot(v+vec2(.16,-.055),v+vec2(.16,-.055)),dot(v-vec2(.14,.10),v-vec2(.14,.10)));
          tuft=min(tuft,dot(v-vec2(.035,-.16),v-vec2(.035,-.16)));
          if(tuft>.086)discard;
          color*=.76+.31*st.y;
          color=mix(color,color*vec3(1.45,1.,.55),.85*autumn);
          norm=normalize(norm*.47+vec3(0.,.72,0.));
        }
        color=mix(color,vec3(.24,.20,.16),winter*.67);
        vec3 lit=illuminate(color,.27+.69*max(0.,dot(norm,sun)),sunshine);
        if(winter>.5){
          float frost=smoothstep(.37,.78,texture2D(field,local.xz*.27).r+.46*(st.y-.5));
          lit=mix(lit,snowLight(vec3(.75,.81,.84),lit,norm,sunshine,.86),frost*(st.z>76.5?.39:.67));
        }
        gl_FragColor=vec4(emitColor(haze(lit,-view,length(p-cameraPosition),p.y)),1.);
        return;
      }
      if(abs(st.z-5.)<.3){
        float d=length(p-cameraPosition);
        vec3 water=poolWater(local.xz,view,sunshine,d,c,false);
        gl_FragColor=vec4(emitColor(haze(water,-view,d,p.y)),1.);
        return;
      }
      if(st.z>78.5||abs(st.z-47.)<.3){
        vec3 world=p+vec3(siteOrigin.x,0.,-siteOrigin.y);
        float range=length(p-cameraPosition),level=floor(st.z+.5);
        vec4 seen=vec4(0.,0.,0.,1.);
        if(level<78.5){
          float bank=min(st.x,1.-st.x);
          seen.rgb=creekWater(world,view,vec2(0.,1.),.05+1.1*smoothstep(0.,.33,bank),.08+.42*exp(-abs(local.z)*(local.z<0.?.12:.035))*(c.r>.8?1.:smoothstep(-.05,.28,c.b)),c.r>.8?1.:0.,sunshine,range);
          seen.a=smoothstep(0.,.06,bank);
          if(c.r>.3 && c.r<.5) seen.a=smoothstep(0.,.3,bank+.22*(texture2D(field,local.xz*.19).r-.5))*smoothstep(0.,.06,st.y)*smoothstep(0.,.02,bank);
        }else if(level<90.){
          vec3 plain=norm;
          if(level<79.5)color=coastColumn(world,norm,c,range);
          else if(abs(level-86.)<.5){
            // 草帽山顶：水平岩阶之间长草，颜色和下面的山坡同一来源。
            float ledge=smoothstep(.30,.62,norm.y+.22*(texture2D(field,world.xz*.013).r-.5));
            color=mix(fallCliff(world,norm,vec3(.9,0.,0.),range,3.),slopeTurf(world,range),ledge);
          }else if(level>88.5){color=shingle(world,norm,range);
          }else if(level>87.5)color=fallCliff(world,norm,c,range,-1.);
          else if(abs(level-87.)<.5)color=fallCliff(world,norm,c,range,3.)*vec3(.84,.81,.74);
          else if(level>84.5)color=columnFace(local,norm,c,range);
          else color=abs(level-84.)<.5?desertGravel(vec3(.4,.37,.3),vec2(world.x,-world.z),vec2(local.x,-local.z),range,0.,world.y):level>83.5?barrenCap(world,range):level==81.?rockyTurf(world,norm,c.g,range):fallCliff(world,norm,c,range,level-80.);
          // 柱状玄武岩上的风雪沿断面破碎，松脱的小块和山体使用不同的积雪尺度。
          bool basalt=level==85.;
          vec2 driftUV=basalt?local.xz+vec2(.15,-.21)*local.y:world.xz;
          vec2 pitch=basalt?vec2(.13,.57):vec2(.017,.11);
          float drift=texture2D(field,driftUV*pitch.x).r+.35*(texture2D(field,driftUV*pitch.y).a-.5);
          // 平处盖实，越陡越靠风吹出来的斑块；雪和周围地面用同一套雪光，崖顶才不会发黄。
          float cover=winter*smoothstep(.30,.72,plain.y)*mix(smoothstep(.22,.50,drift),1.,max(smoothstep(60.,320.,world.y),smoothstep(.74,.92,plain.y)));
          if(abs(st.z-79.25)<.10){
            float spray=smoothstep(1.6,5.5,world.y+2.*(drift-.5));
            cover=winter*spray*rockSnow(plain.y,drift);
          }
          if(basalt){
            // 断面以实际倾角承雪。风化噪声控制薄雪边缘，朝天面保留完整粉雪。
            vec3 face=normalize(cross(dFdx(p),dFdy(p)));
            if(dot(face,plain)<0.)face=-face;
            plain=normalize(mix(plain,face,.72));
            float speck=drift+.13*(norm.y-plain.y);
            cover=winter*smoothstep(.29,.83,plain.y+.51*(speck-.5))*smoothstep(.13,.61,speck+.19*plain.y);
          }
          // 崖面凹凸多，背光面也有天光和对岸反上来的光。
          // 冬天的苔和草发暗发褐，只留一点绿。
          color=mix(color,dot(color,vec3(.3,.56,.14))*vec3(1.12,1.0,.70),winter*.55*smoothstep(.0,.05,color.g-color.b));
          seen.rgb=illuminate(color,.55+.55*max(0.,dot(norm,sun)),mix(1.,sunshine,.6));
          if(cover>0.){
            vec3 pale=illuminate(vec3(.80,.84,.88),.55+.55*max(0.,dot(norm,sun)),mix(1.,sunshine,.6));
            seen.rgb=mix(seen.rgb,snowLight(vec3(.80,.84,.87),pale,plain,sunshine,1.),cover*.95);
          }
        }else if(level<92.5)seen=fallingWater(level-90.,c,sunshine);
        else if(level<93.5){
          float churn=texture2D(field,local.xz*.06-normalize(local.xz-vec2(0.,4.))*seconds*.05).r;
          float lace=sampleCell(waterAtlas,vec2(1,0),local.xz*.11-normalize(local.xz-vec2(0.,4.))*seconds*.09).g;
          seen=vec4(illuminate(vec3(.945,.925,.885)*(.82+.2*lace),.6,sunshine),
            smoothstep(st.y*st.y*1.05,st.y*st.y*1.05+.45,.30+.45*lace+.45*churn));
        }else if(level>95.5){
          seen=rapidsWater(c,norm,view,sunshine);
        }else if(level>94.5){
          seen.rgb=poolWater(local.xz,view,sunshine,range,c,true);
          seen.a=1.-smoothstep(.82,1.,st.y);
        }else{
          vec2 away=local.xz-vec2(0.,5.);float far=length(away);
          seen.rgb=creekWater(world,view,away/max(.1,far),1.5*(1.-st.y),.72*exp(-far*.055),0.,sunshine,range);
          seen.a=1.-smoothstep(.90,1.,st.y);
        }
        // 让白水在日光下仍然分得出亮沫和背光的水帘。
        if(level>=90.){
          vec3 bright=max(vec3(0.),seen.rgb-.78);
          seen.rgb-=bright*bright/(.20+bright);
        }
        gl_FragColor=vec4(emitColor(haze(seen.rgb,-view,range,p.y)),seen.a);
        return;
      }
      #endif
      vec3 projectionNormal=abs(normalize(objectNormal));
      vec2 face=projectionNormal.y>.64?local.xz:vec2(projectionNormal.x>projectionNormal.z?local.z:local.x,local.y);
      float grain=texture2D(field,face*.071).r;
      float kind=floor(st.z+.5);
      #ifndef HARPA
      if(kind>.5 && kind<1.5) color*=.43+tile(vec2(0,1),face*.072)*1.23;
      if(kind>1.5 && kind<2.5 || (kind>10.5 && kind<11.5)){
        vec2 uv=vec2(local.x*.083,local.y*.042+seconds*.67);
        vec3 streak=tile(vec2(1,1),uv);
        float density=texture2D(field,vec2(uv.x*.36,uv.y*.21)).g;
        color=mix(color*vec3(.45,.56,.60),color*1.08,smoothstep(.13,.85,streak.g*.69+density*.38));
        if(kind<2.5){
          float edge=min(st.x,1.-st.x);
          if(edge<.043*(1.-st.y)*(.35+density)*(.3+.7*grain))discard;
          color*=.84+.16*smoothstep(.04,.23,edge);
        }
        color+=.08*sin(uv.x*45.+streak.r*3.)*(1.-smoothstep(.02,.4,fwidth(uv.x)));
      }
      if(kind>2.5&&kind<4.5)color*=.4+1.3*tile(vec2(step(3.5,kind),0),face*(kind<3.5?.44:.82));
      if(kind>2.5&&kind<3.5){
        float scale=texture2D(field,face*.15+vec2(.2,.4)).a;
        color*=.60+.50*smoothstep(.25,.68,scale);
        color=mix(color,vec3(.22,.16,.11),.38*smoothstep(.49,.77,scale)*smoothstep(.39,.78,grain));
      }
      if(kind==4.){
        vec3 metal=tile(vec2(1.,0.),face*1.24);
        float spots=.58*texture2D(field,face*.22).a+.42*metal.r+.15*(.8-local.y);
        spots+=.10*texture2D(field,face*3.7).g;
        color=mix(c*(.66+.44*metal.g),vec3(.32,.164,.09)*(.33+1.48*metal.r),smoothstep(.49,.64,spots));
      }
      float fres=pow(1.-max(0.,dot(norm,view)),3.);
      if(kind>5.5&&kind<6.5){
        float fissure=abs(sin(dot(local,vec3(2.1,1.4,-1.7))+grain*3.));
        vec3 refl=reflect(-view,norm);
        color=mix(color*.86,vec3(.20,.49,.58),.45*(1.-abs(norm.y)))+.19*fres;
        color+=.16*(1.-smoothstep(.02,.09,fissure))+.30*sunshine*pow(max(0.,dot(sun,refl)),22.);
      }
      if(kind>6.5&&kind<7.5)color*=.60+.48*texture2D(field,local.xz*.12+vec2(0,seconds*.13)).r;
      if(kind>7.5&&kind<8.5){
        color=mix(color,skyColor(reflect(-view,norm)),.21+.36*fres);
        color*=.80+.22*texture2D(field,vec2(local.x+local.z,local.y*4.)*.84).r;
      }
      if(kind>8.5&&kind<9.5)color=mix(color*(.94+.06*cos(face.x*26.)),vec3(.87,.89,.90),winter*smoothstep(.2,.75,norm.y));
      // 绿叶按季节换色：秋天转黄，冬天只剩灰褐的枝。
      if(kind>9.5&&kind<10.5 && c.g>c.r*1.04)color=mix(mix(color,color*vec3(1.45,1.0,.55),.85*autumn),vec3(.20,.165,.13),winter);
      if(kind>9.5&&kind<10.5)color*=.71+.49*grain;
      if(kind==12.){
        vec2 uv=vec2(atan(local.z,local.x)*3.7,local.y);
        float rainMark=texture2D(field,uv*vec2(.46,.033)).r;
        float grit=texture(photoGround,vec3(face*.56,11.)).r;
        float rim=smoothstep(17.4,18.62,local.y)*(1.-smoothstep(18.7,19.42,local.y));
        float foot=1.-smoothstep(.72,3.4,local.y+.56*grain);
        color=vec3(.79,.766,.696)*(.78+.27*grit+.14*rainMark-.25*foot-.39*rim);
      }
      if(kind>12.5)color*=.69+.43*grain;
      #endif
      float alpha=1.;
      #ifndef HARPA
      if(kind==7. || kind==17.){
        vec3 rapids=sampleCell(waterAtlas,vec2(1,0),local.xz*vec2(.083,.054)+vec2(grain*.87,-seconds*.11));
        color=kind==7.?mix(vec3(.50,.60,.58),vec3(.94,.96,.93),rapids.g):mix(vec3(.13,.22,.23),rapids*.77,smoothstep(.34,.82,rapids.g));
      }
      if(kind==46.){
        float jet=sampleCell(waterAtlas,vec2(1),vec2(local.x*.18,local.y*.069+seconds*.56)).g;
        float torn=texture2D(field,vec2(local.x*.09,local.y*.13+seconds*.25)).r;
        alpha=smoothstep(.33,.84,jet+.16*torn)*smoothstep(0.,.26,st.y)*(1.-smoothstep(.89,1.,st.y))*(.18+.48*st.y);
        color=mix(vec3(.72,.71,.66),vec3(.96,.95,.91),jet);
      }
      if(kind==53.)color=streetStone(local.xz,c,false,grain);
      #endif
      if(kind>=54. && st.z<55.1)color=forecourt(kind,c,kind==54.?face:local.xz,grain);
      #ifndef HARPA
      if(kind==56.){
        // 外沿下接实地时常有两米高差。压顶石之下用错缝的玄武岩挡土，苔沿石缝攀上来。
        bool outer=st.x>.8, inner=st.x<.2, cap=st.x>=.6&&!outer;
        if(outer||inner||cap){
          vec2 uv=vec2(local.z+.3*abs(local.x),local.y);
          vec4 detail=texture2D(field,uv*.61);
          float course=cap?1.5:local.y*3.46+.14*(detail.r-.5);
          float shift=fract(floor(course)*.71);
          vec2 brick=vec2(uv.x*(1.14+.37*shift)+shift+.06*(detail.a-.5),course);
          vec2 joint=abs(fract(brick)-.5);
          vec2 filterSize=min(vec2(.48),fwidth(uv)*vec2(.89,1.73));
          vec2 edge=smoothstep(vec2(.46,.44)-filterSize,vec2(.493,.49)+filterSize,joint);
          float seam=max(edge.x,edge.y);
          float block=fract(37.31*fract(dot(floor(brick),vec2(.1387,.2391))));
          color=mix(vec3(.265,.274,.264),vec3(.405,.383,.337),block);
          color*=(.63+.37*detail.b+.35*detail.g)*(cap?1.18:.96);
          color=mix(color,vec3(.137,.133,.115),seam*.73);
          float moss=smoothstep(.52,.86,grain*.75+.33*detail.a+.16*seam);
          color=mix(color,vec3(.245,.276,.139)*(1.-.24*autumn),moss*(1.-.82*winter));
          if(!cap){
            vec3 rock=cross(dFdx(p),dFdy(p));
            if(dot(rock,rock)>1e-13)norm=normalize(rock);
          }
        }else{
          float leaves=texture2D(field,local.xz*.56).b;
          color*=.68+.64*leaves;
          color=mix(color,color*vec3(1.34,.90,.64),autumn);
        }
      }
      if(kind==61.&&st.z>61.2)color=streetStone(local.xz,c,true,grain);
      else if(kind==61.){
        color*=.72+.34*grain+.27*texture2D(field,face*.69).g;
        if(st.z<61.2&&local.z>69.57&&norm.y>.3){
          vec2 slab=local.xz*vec2(1.12,1.94);
          slab.x+=.5*mod(floor(slab.y),2.);
          float seam=max(architectureJoint(slab.x,.014),architectureJoint(slab.y,.023));
          color*=.70+.49*texture(photoGround,vec3(local.xz*.39,11.)).r-.36*seam;
        }
      }
      if(kind>=57.&&kind<=60.){
        if(winter>.5)discard;
        vec2 tileUV=vec2(mod(kind-57.,2.),floor((kind-57.)*.5));
        vec4 flower=texture2D(flowerMap,(tileUV+vec2(.017+.966*st.x,.985-.97*st.y))*.5);
        if(flower.a<.39)discard;
        color=c*flower.rgb/flower.a*(.64+.46*st.y);
        color=mix(color,color*vec3(1.26,.79,.60),autumn*.74);
        norm=normalize(norm*.36+vec3(0.,.66,0.));
      }
      if(kind>=20. && kind!=46. && (kind<50. || kind>=62.)){
        if(kind==43. || kind==45.){
          vec3 outward=normalize(n);
          if(kind==45. && outward.y<0.)outward=-outward;
          color=basaltFace(p,outward,siteOrigin);
          // 峡谷陡壁是灰褐的柱状岩，苔只留在平处。
          color=mix(color,vec3(dot(color,vec3(.3,.56,.14)))*vec3(2.20,1.78,1.30),1.-smoothstep(.40,.78,abs(outward.y)));
        }else if(kind==62.||kind==73.||kind==74.)color=castStone(kind,face,grain);
        else if(kind>=62.)color=churchFinish(kind,face,norm,view,grain);
        else color=heroColor(kind,face,norm,local,view,grain);
        if(kind!=43. && kind!=74. && st.x>0. && st.y>0. && st.x<1. && st.y<1.){
          vec3 bake=texture2D(bakedFace,st.xy).rgb;
          float facing=smoothstep(.12,.65,abs(normalize(objectNormal).z));
          norm=normalize(norm+facing*(axisX*(bake.r-.5)*.56+vec3(0.,(bake.g-.5)*.65,0.)));
          color*=1.-.45*facing*(1.-bake.b);
        }
        color=fallsAutumn(color,vec2(p.x+siteOrigin.x,siteOrigin.y-p.z),1.-abs(norm.y),p.y,winter);
      }
      #endif
      bool glass=(kind>=50. && kind<=52.) || kind==69.;
      vec3 lit=glass ? buildingGlass(kind,face,norm,view,sunshine) : illuminate(color,max(0.,dot(norm,sun)),sunshine);
      if(kind==62.||kind==73.||kind==74.){
        float shade=1.-max(0.,dot(norm,sun))*sunshine;
        lit+=color*vec3(.19,.15,.096)*daylight*shade;
      }
      if(winter>0. && (kind==55. || kind==53.) && (norm.y>.45 || st.z>55.1)){
        // 铲雪车从门廊通向南端和接送区，扫到两侧的雪在路缘和灯座旁堆起。
        vec2 q=local.xz-vec2(-18.5,26.);
        float mainWalk=abs(q.x+.16*q.y)-3.15;
        float crossWalk=max(abs(q.y-29.-.21*q.x)-1.95,-q.x-5.);
        float edge=min(mainWalk,crossWalk);
        float bank=min(abs(abs(q.x)-16.4)+max(0.,abs(q.y-32.)-20.),abs(q.y));
        #ifndef HARPA
        if(kind==53.){
          q=local.xz-vec2(-5.,42.);
          float r=length(q);
          edge=min(abs(r-12.),abs(sin(6.*atan(q.x,q.y+.001)+.42))*r/6.)-1.22;
          bank=abs(r-3.5);
        }
        #endif
        float dust=texture2D(field,local.xz*.37).r-.5;
        float drift=grain-.5+.66*dust;
        edge+=drift*1.3;
        float pile=1.-smoothstep(.12,1.55,min(abs(edge-.83),bank+drift));
        float packed=smoothstep(-.65,.48,edge);
        float coat=mix(.21+.41*dust,.84+.23*drift,packed);
        coat=mix(coat,.99,smoothstep(52.,69.,q.y+drift*6.));
        vec3 snow=vec3(.78,.82,.86)*(.91+.15*drift+.19*pile);
        // 55.25 是临街侧面，雪沿路缘向下包覆，底部仍露出石头。
        vec3 up=norm;
        if(st.z>55.1){
          up=vec3(0.,1.,0.);
          coat=1.-smoothstep(.24,.71,st.y+.28*drift);
        }
        vec3 white=snowLight(snow,illuminate(snow,max(0.,dot(up,sun)),sunshine),up,sunshine,1.);
        lit=mix(lit,white,winter*clamp(coat+.14*pile,0.,1.));
      }
      if(kind==55. && st.z<55.1)lit=plazaLight(local.xz,lit,color,view);
      if(daylight<.53 && (glass || kind==62.))
        lit+=buildingLight(kind,face)*(1.-smoothstep(.05,.53,daylight));
      #ifndef HARPA
      if(kind==48.){
        // 池子是个浅碟：离岸线（tools/heroes/spring.py 的 shore）越远越深，水色只由深度决定，边上薄到看得见白色的硅华和池岸。
        float around=atan(st.y,st.x),rim=length(st.xy)/(1.+.11*sin(3.*around+.6)+.085*cos(5.*around)+.045*sin(9.*around));
        float uneven=texture2D(field,local.xz*.23+.4).r-.5,deep=max(0.,1.-rim*rim+.07*uneven)*1.5;
        // 两层错开走的细波：池水只被热气和风轻轻推着，不是一圈圈的同心纹。
        vec2 ripple=texture2D(field,local.xz*.31+vec2(seconds*.021,-seconds*.013)).ra-texture2D(field,local.zx*.47-vec2(seconds*.017,seconds*.024)).ra;
        vec3 reflection=reflect(-view,normalize(vec3(ripple.x*.16,1.,ripple.y*.16)));reflection.y=max(.02,reflection.y);
        vec3 mineral=texture(photoGround,vec3(local.xz*.92,2.)).rgb;
        vec3 through=exp(-vec3(3.0,.80,.70)*deep);
        vec3 bed=mix(vec3(.62,.60,.53),vec3(.46,.37,.25),smoothstep(.25,.02,deep)*(.5+uneven))*(.72+.55*mineral);
        vec3 bath=mix(vec3(.07,.33,.39),bed*(1.+.25*ripple.x),through);
        lit=mix(bath*(.41+.59*daylight),skyColor(reflection,sunshine),.03+.80*pow(1.-max(0.,view.y),5.));
        alpha=smoothstep(1.,.90,rim+.07*uneven);
      }
      if(kind==49.)lit=mix(vec3(.19,.14,.10),vec3(.55,.46,.34),texture(photoGround,vec3(local.xz*1.1,2.)).g)*(.8+.4*grain)*(.43+.57*daylight);
      if(kind==6.)lit+=color*.13*(1.-daylight);
      // 白教堂墙背光时也该是白的：补一层天光和雪地、路面的反光。
      if(kind==28. || kind==72. || (kind>=63. && kind<67.))lit+=color*.24*daylight;
      if(winter>0.&&(kind==56.||kind==61.)&&norm.y>.12){
        float drift=texture2D(field,local.xz*.24).r;
        float walked=(1.-smoothstep(2.4,3.3,abs(local.x)))*smoothstep(.3,.72,drift);
        if(kind==61.&&(st.z>61.2||local.z>69.57))walked+=.91*(1.-smoothstep(1.37,2.35,abs(local.x)));
        float coat=smoothstep(.13,.69,norm.y+drift*.20)*(.92-.40*walked);
        lit=mix(lit,snowLight(vec3(.77,.81,.84),lit,norm,sunshine,1.),winter*coat);
      }
      if(kind==61.&&st.z<61.2&&daylight<.58){
        float lamp=clamp(floor((local.z-14.975)/13.65+.5),0.,4.);
        float offset=lamp>2.&&local.x<0.?3.555:4.975;
        vec2 d=vec2(abs(local.x)-offset,local.z-14.975-13.65*lamp);
        lit+=vec3(.30,.19,.10)*(1.-smoothstep(.06,.58,daylight))/(1.+.21*dot(d,d));
      }
      if(winter>0.&&kind>=63.&&kind<75.&&abs(objectNormal.y)>.19)
        lit=mix(lit,snowLight(vec3(.80,.84,.87),lit,norm,sunshine,1.),winter*smoothstep(.23,.70,norm.y)*.9);
      #endif
      gl_FragColor=vec4(emitColor(haze(lit,-view,length(p-cameraPosition),p.y)),alpha);
    }`,
  });
}
function mistGeometry(env) {
  const g = new T.InstancedBufferGeometry(),
    size = 400;
  g.setAttribute(
    'position',
    new T.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3),
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const pos = new T.InstancedBufferAttribute(new Float32Array(size * 3), 3);
  const seeds = new T.InstancedBufferAttribute(new Float32Array(size * 3), 3);
  g.setAttribute('sprayOrigin', pos);
  g.setAttribute('sprayInfo', seeds);
  g.instanceCount = 0;
  const mat = new T.ShaderMaterial({
    uniforms: env.u,
    transparent: true,
    depthWrite: false,
    vertexShader: mistVertex,
    fragmentShader: outputGLSL + mistFragment,
  });
  const mesh = new T.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return { mesh, pos, seeds };
}
// 遗车：车漆锈掉、玻璃发灰，缺左前轮，朝一侧歪着。用减面版整车。
function* relic(m, { geometry, ends }) {
  const at = geometry.attributes.position, color = geometry.attributes.color, paint = geometry.attributes.bodyPaint.array;
  const indices = geometry.index.array, b = m.positions.length / 3, used = new Uint8Array(at.count);
  for (let i = 0; i < ends[2]; i++) {
    m.indices.push(b + indices[i]);
    used[indices[i]] = 1;
    if (i % 4608 === 4607) yield;
  }
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), z = at.getZ(i);
    m.positions.push(x, used[i] ? at.getY(i) * .97 - .37 - x * .14 - z * .054 : 0, z);
    if (paint[i]) m.colors.push(.54, .61, .53);
    else m.colors.push(color.getX(i), color.getY(i), color.getZ(i));
    m.surfaces.push(0, 0, paint[i] ? f.rust : f.solid);
    if (i % 512 === 511) yield;
  }
  geometry.dispose();
}
const isWater = (kind) => (kind >= 14 && kind <= 16) || kind === 46 || kind === 47 || kind >= 90;
export function* makeSite(s, level, geo, model, ground) {
  const m = new LandmarkMesh(),
    fine = level === 2;
  const elev = (u, v) => geo.base(s.x + s.cs * u + s.sn * v, s.y + s.sn * u - s.cs * v);
  let base = elev(0, 0);
  const h = s.size.height_m,
    w = s.size.width_m;
  if (s.type === 'waterfall') {
    base = Math.min(base, elev(0, h * 0.5 + 4), elev(0, h * 0.9 + 6), elev(0, h * 0.28 + 4));
    grownFalls[s.id]?.(m, s, fine, (u, v) => elev(u, v) - base);
    if (s.id === 'kirkjufellsfoss' && ground) bridgeEdge(m, s, ground, base);
  } else if (['church', 'building', 'lighthouse'].includes(s.type)) {
    if (s.type === 'church') base = Math.min(base, elev(0, w * 0.34));
    if (s.id.endsWith('harbour')) base = quayBase;
    if (s.id === 'harpa') yield* plaza(m, elev, base);
    if (s.id === 'reykjanesviti') {
      // 灯室的挑檐、观察台底圈和立面小窗。
      for (const [y, r] of [[18.65, 3.61], [20.36, 3.98], [23.93, 3.23]])
        m.rings(0, y, 0, [[0,r,r],[.18,r,r]], 24, 0x323332);
      for (const side of [-1, 1]) for (const y of [4.3, 9.6, 14.9]) {
        const x = side * (3.93 - .046 * (y - 1.5));
        m.box(x, y, 0, .28, 1.54, 1.04, 0x999586);
        m.box(x + side * .15, y + .12, 0, .06, 1.27, .82, 0x222928);
        m.box(x + side * .19, y + .7, 0, .04, .06, .82, 0x908f85);
      }
    }
    yield* architecture(m, s, fine, (x,z)=>elev(x,z)-base, geo);
    if (s.id === 'vikurkirkja') yield* vikGarden(m, s, base, ground, fine);
    if (s.id === 'hallgrimskirkja') squareBeds(m, (x, z) => elev(x, z) - base);
  } else if (s.type === 'arch') {
    base = 0;
    if (s.id === 'dyrholaey') {
      headland(m, fine, elev);
      const [lx, ly] = project(63.4025, -19.13028), dx = lx - s.x, dy = ly - s.y;
      const u = dx * s.cs + dy * s.sn, v = dx * s.sn - dy * s.cs;
      lighthouse(m, u, v, elev(u, v));
    } else stapiArch(m, fine);
  } else if (s.type === 'sea_stack') {
    base = 0;
    // 石柱按滩上看过去的位置摆（视线朝向 125°），不挪地标坐标。
    const [tx, ty] = project(63.40054, -19.03811), aim = 125 * Math.PI / 180;
    seaStacks(m, fine, (right, away) => {
      // 外柱沿黑沙滩的视线向海伸出，错开维克一侧遮住柱顶的岬角。
      if (right > 50) { right += 32; away += 128; }
      else if (away > 50) away += 26;
      const dx = tx + Math.cos(aim) * right + Math.sin(aim) * away - s.x, dy = ty - Math.sin(aim) * right + Math.cos(aim) * away - s.y;
      return [dx * s.cs + dy * s.sn, dx * s.sn - dy * s.cs];
    });
  } else if (s.type === 'columns') {
    const grade = (u, v) => elev(u, v) - base;
    basaltCliff(m, fine, grade);
    blackShore(m, grade);
  } else if (s.id === 'solheimasandur-dc3') {
    // 残骸底板的最低点原先仍离沙面约 9 厘米。把机腹埋入黑沙，舷窗与破口保持在地表以上。
    base -= .30;
    // 裸露的机舱隔框，留出贯通的舷窗和断口。
    for (const x of [-5.3, -3.64, -1.98, -.32, 1.34, 3.0, 4.66]) {
      m.grid(1, 18, (u, v) => {
        const a = v * Math.PI * 2, r = .95 + u * .16;
        return [x, 1.39 + x * .024 + r * Math.cos(a), r * Math.sin(a)];
      }, 0x302b26);
    }
    m.box(-.2, .54, 0, 13.6, .42, 1.24, 0x201d19);
    m.box(7.1, 1.33, 0, 2.05, .38, 1.12, 0x1d1a17);
  } else if (s.type === 'relic') {
    yield* relic(m, yield* farGeometry(model));
    model = null; // 车包已写入 m，不能再按地标网格拼接。
  } else if (s.kind === 'hotspring') {
    base = elev(0,0);
  } else if (s.id === 'svartsengi-geothermal-lagoon') { /* 蓝湖在 lagoon.js */ }
  else if (s.type === 'geyser') { /* 间歇泉在 geothermal.js */ }
  else if (s.type === 'rift') { /* 裂谷岩墙在 rift.js */ }
  else if (s.type === 'canyon') {
    const grade = (u, v) => elev(u, v) - base;
    gorge(m, s, grade, fine);
    gorgeBed(m, grade);
  }
  else if (s.id === 'kerid') craterLake(m, (u, v) => elev(u, v) - base, fine);
  else if (s.id === 'skutustadagigar') { /* 假火山口在 craters.js */ }
  yield;
  const g = yield* m.build();
  if (!model) {
    const land = [], wet = [], q = m.indices;
    for (let j = 0; j < q.length; j += 3) {
      (isWater(m.surfaces[q[j] * 3 + 2]) ? wet : land).push(q[j], q[j + 1], q[j + 2]);
      if (j % 6144 === 0) yield;
    }
    q.set(land);
    q.set(wet, land.length);
    g.addGroup(0, land.length, 0);
    if (wet.length) g.addGroup(land.length, wet.length, 1);
  }
  if (model) {
    const offset = g.attributes.position.count,
      count = model.position.length / 3;
    const surface = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      if (i % 512 === 0) yield;
      const cliff = s.type === 'waterfall';
      const kind = model.mat[i];
      surface[i * 3 + 2] = cliff && kind === 20 ? 43
        : cliff && kind === 26 ? 45
        : s.type === 'church' ? churchMaterial(s.id, kind, model.normal[i*3+2], model.position[i*3+2]) : kind;
      if (model.bake && (s.type !== 'waterfall' || model.mat[i] === 20 || model.mat[i] === 21)) {
        const [x, y, w, h] = model.bake;
        surface[i * 3] = (model.position[i * 3] - x) / w;
        surface[i * 3 + 1] = (model.position[i * 3 + 1] - y) / h;
      }
    }
    // 阿库雷里的扶壁塔与蓝教堂的彩虹步道均有贴地模型，删除原有重复的平面。
    if (s.id === 'akureyrarkirkja' || s.id === 'seydisfjardarkirkja') {
      const blue = s.id === 'seydisfjardarkirkja';
      const p = model.position, index = [];
      for (let i = 0; i < model.index.length; i += 3) {
        const face = [model.index[i], model.index[i + 1], model.index[i + 2]];
        const replaced = blue ? face.every(v => p[v * 3 + 2] > 9 && p[v * 3 + 1] < .2)
          : face.every(v => Math.abs(p[v * 3]) > 4.35 && p[v * 3 + 2] > 6.9) && face.some(v => p[v * 3 + 2] > 10.3);
        if (!replaced) index.push(...face);
        if (i % 1536 === 0) yield;
      }
      model = { ...model, index: new model.index.constructor(index) };
    }
    let positions = model.position;
    if (s.id === 'hallgrimskirkja') {
      positions = positions.slice();
      // 教堂本堂山墙退到钟塔侧翼后方，斜屋面和外墙在相同的接缝收口。
      for (let i=0;i<count;i++) {
        if (i%512===0) yield;
        const k=i*3, z=positions[k+2];
        if ((model.mat[i]===30 && Math.abs(z-11)<.06) ||
            (model.mat[i]===22 && Math.abs(z-10.5)<.06 && Math.abs(Math.abs(positions[k])-9)<.06))
          positions[k+2]-=5.1;
      }
    }
    if (s.kind === 'hotspring') {
      positions = positions.slice();
      const scale = Math.max(2,s.size.width_m*.5)/5;
      for(let i=0;i<count;i++) {
        if (i % 128 === 0) yield;
        const j=i*3;
        const radius=Math.hypot(positions[j],positions[j+2]/.76)/5;
        if (model.mat[i]===48) {
          surface[j]=positions[j]/5;
          surface[j+1]=positions[j+2]/3.8;
        }
        if (model.mat[i]===20) positions[j+1]*=Math.min(1,scale);
        const x=positions[j]*=scale, z=positions[j+2]*=scale;
        const blend=Math.min(1,Math.max(0,(radius-1.0)/.50));
        positions[j+1]+=blend*(elev(x,z)-base-.17);
      }
    }
    if (model.mat.includes(37) || model.mat.includes(41)) {
      positions = positions.slice();
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        if ([34, 37, 41, 42].includes(model.mat[i])) {
          positions[k + 1] += elev(positions[k], positions[k + 2]) - base;
          if (i % 256 === 0) yield;
        }
      }
    }
    if (s.id === 'kirkjufell') {
      positions = model.position.slice();
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        const shell = Math.min(1, positions[k + 1] / 35);
        positions[k + 1] = Math.max(positions[k + 1], elev(positions[k], positions[k + 2]) + shell * 5 - 1);
        surface[k + 2] = 86;
        if (i % 256 === 0) yield;
      }
    }
    if (!offset) {
      g.setAttribute('position', new T.BufferAttribute(positions, 3));
      g.setAttribute('normal', new T.BufferAttribute(model.normal, 3));
      g.setAttribute('surface', new T.BufferAttribute(surface, 3));
      g.setAttribute('color', new T.BufferAttribute(new Uint8Array(count * 3).fill(255), 3, true));
      g.setIndex(new T.BufferAttribute(model.index, 1));
      g.addGroup(0, model.index.length, 0);
      return { geometry: g, base };
    }
    for (const [key, extra] of [
      ['position', positions],
      ['normal', model.normal],
      ['surface', surface],
    ]) {
      const array = new Float32Array(offset * 3 + extra.length);
      array.set(g.attributes[key].array);
      array.set(extra, offset * 3);
      g.setAttribute(key, new T.BufferAttribute(array, 3));
    }
    const colors = new Uint8Array((offset + count) * 3);
    const baseColors = g.attributes.color.array;
    for (let i = 0; i < baseColors.length; i++) colors[i] = Math.round(255 * baseColors[i]);
    colors.fill(255, baseColors.length);
    g.setAttribute('color', new T.BufferAttribute(colors, 3, true));
    const waterFace = (j) => {
      const kind = m.surfaces[m.indices[j] * 3 + 2];
      return isWater(kind);
    };
    let waterCount = 0;
    for (let j = 0; j < m.indices.length; j += 3) if (waterFace(j)) waterCount += 3;
    const modelAt = m.indices.length - waterCount;
    const indexCount = modelAt + model.index.length;
    const Index = offset + count > 65535 ? Uint32Array : Uint16Array;
    const indices = new Index(indexCount + waterCount);
    let opaqueAt = 0, waterAt = indexCount;
    for (let j = 0; j < m.indices.length; j += 3) {
      if (j % 1536 === 0) yield;
      const wet = waterFace(j), target = wet ? waterAt : opaqueAt;
      indices[target] = m.indices[j];
      indices[target + 1] = m.indices[j + 1];
      indices[target + 2] = m.indices[j + 2];
      if (wet) waterAt += 3;
      else opaqueAt += 3;
    }
    for (let i = 0; i < model.index.length; i++) {
      indices[modelAt + i] = model.index[i] + offset;
      if (i % 2048 === 0) yield;
    }
    g.setIndex(new T.BufferAttribute(indices, 1));
    g.addGroup(0, indexCount, 0);
    if (waterCount) g.addGroup(indexCount, waterCount, 1);
  }
  const paving = pavingSurfaces[s.id] ? yield* pavingContact(s, g, base) : null;
  return { geometry: g, base, paving, fixtures: m.siteFixtures(s, base) };
}
// 各瀑布水雾：落点处的宽、向下游的长、离落点前移多少、雾头高度、浓度（米）。
const sprays = {
  skogafoss: { width: 55, length: 28, out: 5, height: 9.5, strength: .44, mode: 1 },
  seljalandsfoss: { width: 32, length: 25, out: 6, height: 13.5, strength: .76, lift: -.5, mode: -1 },
  gullfoss: { width: 94, length: 14, out: 10, height: 12.6, strength: 1.19, lift: 9, mode: -1 },
  kirkjufellsfoss: { width: 19, length: 5, out: -1.7, height: 1.55, strength: .54, lift: 1.86, mode: -1 },
  svartifoss: { width: 6, length: 10, out: -8, height: 4, strength: .7 },
  hengifoss: { width: 16, length: 18, out: -8, height: 10, strength: .7 },
  dettifoss: { width: 92, length: 34, out: 10, height: 10.6, strength: .48 },
  godafoss: { width: 44, length: 26, out: -19, height: 5.5, strength: .75 },
};
function plumeGeometry(env) {
  const g = new T.InstancedBufferGeometry(), size = 8;
  // x 在 -1..1，y 和 z 在 0..1。
  g.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0, -1, 0, 1, 1, 0, 1, 1, 1, 1, -1, 1, 1], 3));
  g.setIndex([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5]);
  const at = new T.InstancedBufferAttribute(new Float32Array(size * 4), 4);
  const shape = new T.InstancedBufferAttribute(new Float32Array(size * 4), 4);
  const axis = new T.InstancedBufferAttribute(new Float32Array(size * 2), 2);
  g.setAttribute('plumeAt', at);
  g.setAttribute('plumeShape', shape);
  g.setAttribute('plumeAxis', axis);
  g.instanceCount = 0;
  const mat = new T.ShaderMaterial({
    uniforms: env.u,
    transparent: true,
    depthWrite: false,
    side: T.BackSide,
    vertexShader: plumeVertex,
    fragmentShader: outputGLSL + plumeFragment,
  });
  const mesh = new T.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return { mesh, at, shape, axis };
}
const decorated = sites.filter(
  (s) =>
    // 教会山直接用实测高程，冰河湖的冰由 ice-shapes.js 现算，都不放地标模型
    (s.id !== 'jokulsarlon' && !['mountain', 'glacier', 'geothermal'].includes(s.type) &&
      (!['lagoon', 'beach'].includes(s.type) || s.id === 'svartsengi-geothermal-lagoon')),
);
function relicLevel(distance, current) {
  return distance < (current === 2 ? 110 : 80) ? 2 : 1;
}
function reliefMaterial({ uniforms, vertexShader }, surface) {
  return new T.ShaderMaterial({
    uniforms, vertexShader, vertexColors: true, side: T.DoubleSide,
    fragmentShader: airGLSL + localSunlightGLSL + snowLightGLSL + `
      uniform highp sampler2DArray photoGround;
      uniform sampler2D waterAtlas;
      uniform vec2 siteOrigin;
      uniform float cameraRange,ditherPhase;
      varying vec3 st,p,local,n,objectNormal,axisX,c;
      ${atlasCell}
      ${fallsGLSL}
      ${surface}
      void main(){
        ${cameraDiscard}
        vec3 ray=p-cameraPosition;
        float dist=length(ray);
        vec3 view=ray/dist,N=normalize(n);
        N=faceforward(N,view,N);
        vec3 albedo=relief(N,view);
        float light=localSunlight(p);
        vec3 lit=illuminate(albedo,.40+.65*max(0.,dot(N,sun)),light);
        if(winter>0.){
          vec3 ice=vec3(.80,.84,.87);
          float drift=texture(field,local.xz*.08).a;
          float snow=smoothstep(.37,.78,N.y+.41*(drift-.5))*smoothstep(1.,5.,p.y);
          lit=mix(lit,snowLight(ice,illuminate(ice,.78,light),N,light,1.),snow*winter);
        }
        gl_FragColor=vec4(emitColor(haze(lit,view,dist,p.y)),1.);
      }`,
  });
}
export function landmarks(scene, geo, env, jobs, ground, land) {
  const material = siteMaterial(env),
    root = new T.Group(),
    mist = mistGeometry(env),
    plume = plumeGeometry(env);
  const plunge = plungeMaterials(material);
  const vik = vikSample(material);
  // Harpa 只用素色、玻璃、广场和灯带，避免 4× MSAA 下近景执行整套地标程序。
  const hall = new T.ShaderMaterial({
    uniforms: material.uniforms, vertexShader: material.vertexShader, fragmentShader: material.fragmentShader,
    vertexColors: true, side: T.DoubleSide, defines: { HARPA: 1 },
  });
  const harpa = new T.Mesh(vik.geometry, hall);
  harpa.frustumCulled = false;
  // 教堂广场几乎铺满近景，4× MSAA 下不能携带瀑布和水潭分支。
  const church = new T.Mesh(vik.geometry, new T.ShaderMaterial({
    uniforms: material.uniforms, vertexShader: material.vertexShader, vertexColors: true, side: T.DoubleSide,
    fragmentShader: '#define HALLGRIM\n' + material.fragmentShader,
  }));
  church.frustumCulled = false;
  const columns = reliefMaterial(material, hexagonsGLSL);
  const fell = reliefMaterial(material, fellGLSL);
  const { lakeMirror, mirrorMatrix, mirrorValid, mirrorHeight, reflecting } = land;
  fell.uniforms = { ...material.uniforms, lakeMirror, mirrorMatrix, mirrorValid, mirrorHeight, reflecting };
  const stacks = new T.ShaderMaterial({
    uniforms: material.uniforms, vertexShader: material.vertexShader,
    vertexColors: true, side: T.DoubleSide,
    fragmentShader: airGLSL + localSunlightGLSL + atlasCell + snowLightGLSL + `
      uniform highp sampler2DArray photoGround;
      uniform sampler2D waterAtlas;
      uniform vec2 siteOrigin;
      varying vec3 p,n,st,c,local;
      ${basaltGLSL}
      ${stackSurface}
    `,
  });
  const water = material.clone();
  water.uniforms = material.uniforms;
  water.transparent = true;
  water.depthWrite = false;
  water.forceSinglePass = true;
  scene.add(root, mist.mesh, plume.mesh);
  let pending = 0;
  const pool = new Map();
  const paving = pavingLayers();
  let fixtures = new Map();
  function setFixtures(s, parts) {
    if (!parts?.length && !fixtures.has(s)) return;
    fixtures = new Map(fixtures);
    if (parts?.length) fixtures.set(s, parts);
    else fixtures.delete(s);
    if (root.visible) geo.siteFixtures = fixtures;
  }
  let last = '',
    version = 0,
    rock = false, rockAt = Infinity;
  const warm = new T.Mesh(new SiteMesh().geometry(), material);
  const warmWater = new T.Mesh(warm.geometry, water);
  warm.layers.enable(3);
  warmWater.layers.enable(3);
  const materials = new T.Group();
  materials.add(warm, warmWater);
  root.add(materials);
  return {
    materials, vik, harpa, church,
    get pending() {
      return pending;
    },
    update(x, y, ox, oy, tier, active) {
      material.uniforms.siteOrigin.value.set(ox, oy);
      if (rockAt < Infinity && material.uniforms.fallReady.value < 1)
        material.uniforms.fallReady.value = T.MathUtils.smoothstep(performance.now(), rockAt, rockAt + 360);
      root.visible = mist.mesh.visible = plume.mesh.visible = active;
      geo.siteFixtures = active ? fixtures : null;
      geo.cityPaving = active ? paving.contact : null;
      root.position.set(-ox, 0, oy);
      mist.mesh.position.copy(root.position);
      plume.mesh.position.copy(root.position);
      for (const slot of pool.values()) slot.fleet?.update(x,y);
      const key = [Math.floor(x / 150), Math.floor(y / 150), tier, geo.version].join(',');
      if (key === last) {
        let changed = false;
        for (const [s, slot] of pool) {
          if (s.type === 'relic' && slot.level !== relicLevel(Math.hypot(s.x - x, s.y - y), slot.level)) {
            changed = true;
            break;
          }
        }
        if (!changed) return;
      }
      last = key;
      const wanted = new Set();
      for (const s of decorated) {
        const dist = Math.hypot(s.x - x, s.y - y),
          limit = s.type === 'relic' || s.kind === 'hotspring' ? 650 : 4700;
        if (dist > limit) continue;
        wanted.add(s);
        if (!rock && (s.type === 'waterfall' || s.type === 'canyon') && dist < 2600) {
          rock = true;
          loadRock(material.uniforms, at => { rockAt = at; });
        }
        let slot = pool.get(s);
        const level = s.type === 'relic' ? relicLevel(dist, slot?.level) : tier > 0 && dist < 1450 ? 2 : 1;
        if (!slot) {
          slot = { level: 0, version: -1, token: 0, mesh: null };
          pool.set(s, slot);
          if (
            s.kind === 'hotspring' || s.type === 'relic' ||
            s.type === 'church' ||
            [
              'solheimasandur-dc3',
              'kirkjufell',
            ].includes(s.id)
          ) {
            pending++;
            slot.loading = true;
            (s.type === 'relic' ? loadCar(relicModels.get(s.id), '-far') : loadHero(s.kind === 'hotspring' ? 'spring-basin' : s.id))
              .then(async (model) => {
                if (pool.get(s) !== slot) return;
                slot.model = model;
                if (model.bake) {
                  const bake = await new T.TextureLoader().loadAsync('./hero/' + s.id + '.webp');
                  if (pool.get(s) !== slot) {
                    bake.dispose();
                    return;
                  }
                  slot.paint = new T.ShaderMaterial({
                    uniforms: { ...material.uniforms, bakedFace: { value: bake } },
                    vertexShader: material.vertexShader,
                    fragmentShader: s.id === 'vikurkirkja' ? vik.material.fragmentShader :
                      s.id === 'hallgrimskirkja' ? church.material.fragmentShader : material.fragmentShader,
                    side: T.DoubleSide,
                    vertexColors: true,
                  });
                  if (s.id === 'akureyrarkirkja' || s.id === 'hallgrimskirkja') slot.paint.uniforms.flowerMap = { value: flowerAtlas() };
                }
              })
              .catch((error) => console.error(error))
              .finally(() => {
                if (!pool.has(s) && s.type !== 'relic') releaseHero(s.kind === 'hotspring' ? 'spring-basin' : s.id);
                pending--;
                slot.loading = false;
                last = '';
              });
          }
        }
        if (slot.loading) continue;
        if (s.type === 'relic' && slot.level === level) {
          if (slot.mesh) slot.mesh.position.y = geo.base(s.x, s.y);
          continue;
        }
        const radius = Math.min(36, s.size.width_m * 0.44);
        const heights = [geo.base(s.x, s.y), geo.base(s.x + radius, s.y), geo.base(s.x, s.y - radius)];
        if (
          slot.level === level &&
          (slot.version === geo.version ||
            (slot.relief === geo.relief.active && heights.every((h, i) => Math.abs(h - slot.heights[i]) < 0.2)))
        )
          continue;
        slot.level = level;
        slot.version = geo.version;
        slot.relief = geo.relief.active;
        slot.heights = heights;
        const token = ++version;
        slot.token = token;
        jobs.add(
          (function* () {
            for (const lod of !slot.mesh && !slot.model && s.type !== 'relic' && level === 2 ? [1, 2] : [level]) {
              if (slot.token !== token) return;
              const asset = yield* makeSite(s, lod, geo, slot.model, ground);
              if (slot.token !== token) {
                asset.geometry.dispose();
                return;
              }
              if (!slot.mesh) {
                const river = s.id === 'seljalandsfoss' || s.id === 'gullfoss' || s.id === 'skogafoss' || s.id === 'dettifoss' || s.id === 'fjadrargljufur';
                const solid = s.id === 'harpa' ? hall : s.type === 'sea_stack' ? stacks : s.type === 'columns' ? columns : slot.paint || material;
                const cascade = s.id === 'kirkjufellsfoss';
                slot.mesh = new T.Mesh(asset.geometry, river ? plunge : cascade ? [fell, plunge[1]] : [solid, water]);
                // 先让街区写深度，避免在 4× MSAA 下反复着色被遮住的 Harpa 双面玻璃。
                if (s.id === 'harpa') slot.mesh.renderOrder = 1;
                slot.mesh.layers.enable(3);
                if (['church', 'building', 'lighthouse'].includes(s.type)) slot.mesh.layers.enable(1);
                root.add(slot.mesh);
                if (s.id.endsWith('harbour')) {
                  slot.fleet = fleetAt(s.id, material);
                  slot.fleet.update(x, y);
                  root.add(slot.fleet.group);
                }
              } else {
                slot.mesh.geometry.dispose();
                slot.mesh.geometry = asset.geometry;
              }
              slot.mesh.rotation.y = s.angle;
              slot.mesh.position.set(s.x, asset.base, -s.y);
              setFixtures(s, asset.fixtures);
              if (asset.paving) {
                paving.set(s, asset.paving);
                if (root.visible) geo.cityPaving = paving.contact;
              }
              yield;
            }
          })(),
          0,
          'landmark',
        );
      }
      for (const [s, slot] of pool)
        if (!wanted.has(s)) {
          slot.token = 0;
          setFixtures(s, null);
          if (pavingSurfaces[s.id]) {
            paving.set(s, null);
            if (root.visible) geo.cityPaving = paving.contact;
          }
          if (slot.mesh) {
            root.remove(slot.mesh);
            slot.mesh.geometry.dispose();
          }
          if (slot.fleet) {
            root.remove(slot.fleet.group);
            slot.fleet.dispose();
          }
          if (slot.model && !slot.loading && s.type !== 'relic') releaseHero(s.kind === 'hotspring' ? 'spring-basin' : s.id);
          if (slot.paint) {
            slot.paint.uniforms.bakedFace.value.dispose();
            if (s.id === 'akureyrarkirkja' || s.id === 'hallgrimskirkja') slot.paint.uniforms.flowerMap.value.dispose();
            slot.paint.dispose();
          }
          pool.delete(s);
        }
      let k = 0, falls = 0;
      for (const s of wanted) {
        const fall = s.type === 'waterfall';
        if (!fall && s.kind !== 'hotspring' && s.type !== 'geyser' && s.id !== 'svartsengi-geothermal-lagoon')
          continue;
        const h = s.size.height_m;
        if (fall) {
          if (falls >= plume.at.count) continue;
          const spray = { width: Math.min(150, s.size.width_m) * .9, length: h * .5, out: h * .12, height: h * .2, strength: .8, ...sprays[s.id] };
          const at = z => geo.base(s.x + s.sn * z, s.y - s.cs * z);
          // 深槽的最低点在两岸之间，与地标网格取同一基准。
          const base = Math.min(at(0), at(h * .9 + 6), spray.mode < 0 ? Math.min(at(h * .5 + 4), at(h * .28 + 4)) : Infinity);
          plume.at.setXYZW(falls, s.x + s.sn * spray.out, base + (spray.lift ?? .3), -s.y + s.cs * spray.out, spray.mode ?? 0);
          plume.shape.setXYZW(falls, spray.width / 2, spray.length, spray.height, spray.strength);
          plume.axis.setXY(falls++, s.cs, s.sn);
          continue;
        }
        const base = geo.base(s.x, s.y);
        for (let i = 0; i < 22 && k < mist.pos.count; i++, k++) {
          const a = (noise(i) - .5) * s.size.width_m * .23;
          const z = noise(i, 2) * Math.max(1, s.size.width_m * .37);
          mist.pos.setXYZ(k, s.x + s.cs * a + s.sn * z, base + .5, -s.y - s.sn * a + s.cs * z);
          mist.seeds.setXYZ(k, noise(i, 4), 1.35 + noise(i, 6) * 2.2, 0);
        }
      }
      plume.mesh.geometry.instanceCount = falls;
      plume.at.needsUpdate = plume.shape.needsUpdate = plume.axis.needsUpdate = true;
      mist.mesh.geometry.instanceCount = k;
      mist.pos.needsUpdate = mist.seeds.needsUpdate = true;
    },
  };
}
