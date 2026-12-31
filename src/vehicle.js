import { lightCabin } from './car-cabin.js';
import { numberPlate, mileage } from './number-plate.js';
import { reverseLamp } from './reverse-lamp.js';
import { roadStateReader } from './world/road-state.js';
import * as T from 'three';
import { carMaterial, tyreMaterial, coatFinish, offroad, seatView } from './car-looks.js';
import { airGLSL } from './world/climate.js';
import { sunlitMaterial } from './world/sunlit-material.js';
import { coatGLSL } from './coat-art.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
import { cars, colors } from './drivetrain.js';
import { Motion } from './drive/motion.js';

// 两套画质都用车辆局部坐标。轮罩压住尾门和后窗，车身移动时接触阴影跟着安装点走。
const trimGLSL = `
uniform vec4 spareWheel;
uniform float eyeHeight;
float spareShade(vec3 p){
  if(spareWheel.w==0.)return 1.;
  vec3 d=p-spareWheel.xyz;
  float shade=1.-smoothstep(.95,1.46,length(d.xy+vec2(0.,.035))/spareWheel.w);
  return 1.-.69*shade*(1.-smoothstep(.06,.18,abs(d.z)));
}
// x 调整基色，y 控制反光。烤漆车顶、备胎罩和橡胶胎壁都在同一张饰件网格中。
vec2 trimFinish(vec3 p,float ny,float polish){
  if(spareWheel.w==0.)return vec2(1.,polish);
  vec3 d=p-spareWheel.xyz;
  float roof=smoothstep(1.51,1.57,p.y)*smoothstep(.68,.95,ny);
  float r=length(d.xy)/spareWheel.w;
  float pixel=fwidth(r);
  if(d.z<0. && r<1.05){
    float cover=1.-smoothstep(.64,.68,r);
    float shoulder=smoothstep(.80,.97,r);
    float seal=1.-smoothstep(.005,.038+pixel,abs(r-.68));
    float lip=1.-smoothstep(.004,.022+pixel,abs(r-.60));
    float seam=cover*(1.-smoothstep(.002,.006+pixel*.2,abs(d.y)));
    float shade=(.33+.40*cover+.24*shoulder)*(1.-.62*seal-.48*seam-.46*lip);
    return vec2(shade,mix(.055,.46,cover)*(1.-.67*seam));
  }
  return vec2(1.-.64*roof,mix(polish,.57,roof));
}`;

// 外观。怎么动在 Motion。
export class Vehicle extends Motion {
  constructor(ground, model, id, climate) {
    super();
    this.spec = cars[id];
    this.id = id;
    this.coatings = [];
    this.bodyCoat={value:new T.Color(this.spec.paint)};
    this.lowDetail = false;
    this.stripes = { value: 0 };
    this.body = new T.Group();
    this.body.rotation.order = 'YXZ';
    this.finish = { glassOpacity: { value: this.spec.windowOpacity }, dirt: { value: 0 }, wetBody: { value: 0 }, brakeLamp: { value: 0 }, lampNight: { value: 0 }, inside: { value: 0 }, tunnel: { value: new T.Vector2() } };
    // 每辆车按自己的轴距、胎肩和轮胎半径挂泥。不能假设轮子都在前后 1.24 米处。
    const [front,,rear] = model.wheels;
    this.finish.axles = { value: new T.Vector4(front.z, rear.z,
      (Math.abs(front.x) + Math.abs(rear.x)) * .5, (front.R + rear.R) * .5) };
    // Jimny 的外挂备胎和车顶都在饰件网格中。xyz 为备胎安装面圆心，w 为外半径。
    this.finish.spareWheel = { value: id === 'D' ? new T.Vector4(0, .90, -1.56, .327) : new T.Vector4() };
    this.finish.eyeHeight = { value: model.eye[1] };
    this.eye = model.eye;
    this.eyeLift = model.lift;
    this.panels = {};
    const looks = { id, color: this.spec.paint, night: this.finish.lampNight, brake: this.finish.brakeLamp };
    for (const [name, geo] of Object.entries(model.geo)) {
      const material = carMaterial(name, looks), base = material.onBeforeCompile.bind(material), key = material.customProgramCacheKey();
      if (name === 'paint') this.coatings.push(material);
      if (name !== 'brake' && name !== 'cabin') {
        const glass = name === 'glass', paint = name === 'paint', lens = name === 'lens';
        material.onBeforeCompile = (shader) => {
          base(shader);
          shader.vertexShader =
            'varying vec3 panel,panelBend;uniform vec4 spareWheel;uniform float eyeHeight;\n' +
            shader.vertexShader.replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
              panel=position;
              // 简化后的直立尾窗只剩几块共面的三角形。按腰线补回反射面弧度。
              vec3 bend=vec3(.15*position.x,0.,.025*position.z)*${glass ? '1.' : '.7'};
              ${glass ? `
                bend.y=.48*(position.y-.82*eyeHeight)*max(0.,-normal.z);
              ` : paint ? `
                bend.y=.22*(position.y/eyeHeight-.59)*(1.-abs(normal.y));
              ` : lens ? '' : `
                if(spareWheel.w>0.){
                  // 车顶大三角形的顶点法线折出尖角。用平缓弧面反射，保留边缘倒角。
                  float roof=smoothstep(1.54,1.58,position.y)*smoothstep(.76,.93,normal.y);
                  bend.xz+=roof*(vec2(.083*position.x,.058*(position.z+.50))-normal.xz);
                  if(position.z<spareWheel.z && length(position.xy-spareWheel.xy)<.35)
                    bend.xy=(position.xy-spareWheel.xy)*1.23;
                }
              `}
              panelBend=normalMatrix*bend;`,
            );
          shader.fragmentShader =
            airGLSL + trimGLSL + (paint ? coatGLSL : '') +
            '\nvarying vec3 panel,panelBend;uniform vec4 axles;uniform float dirt,wetBody,stripeMode,brakeLamp,glassOpacity,inside;uniform vec2 tunnel;uniform sampler2D carHorizon;uniform samplerCube carReflection;uniform float localReflection;\n' +
            shader.fragmentShader.replace(
              '#include <opaque_fragment>',
              `
            vec3 view=normalize(vViewPosition);
            vec3 coatNormal=normalize(normal+panelBend);
            vec3 reflected=inverseTransformDirection(reflect(-view,coatNormal),viewMatrix);
            vec3 worldNormal=inverseTransformDirection(normal,viewMatrix);
            vec3 groundTint=mix(vec3(.254,.258,.203),vec3(.71,.77,.85),winter)*(.12+.88*daylight);
            float az=atan(reflected.z,reflected.x);
            float ridge=texture2D(carHorizon,vec2(az/6.2831853+.5,.5)).r;
            float elevation=reflected.y-sin(ridge);
            vec3 land=mix(groundTint*.63,groundTint*1.32,smoothstep(-.51,.11,reflected.y));
            // 小倒角上相邻像素能跨过整朵云。按法线变化和材质粗糙度选云图层级。
            skyBlur=clamp(.45+2.6*roughnessFactor+9.*geometryRoughness,0.,3.8);
            float blurRidge=.009+.066*roughnessFactor+.11*min(1.,geometryRoughness);
            float above=smoothstep(-blurRidge,blurRidge,elevation);
            land*=mix(vec3(1.),vec3(.83,.96,1.18),smoothstep(-.085,.15,elevation));
            // 地平线以下和隧道深处看不到天空。夜空星点用相邻像素的导数，须在一致的分支计算。
            vec3 sky=land;
            if(tunnel.x<1. && (above>0. || daylight<.999))sky=skyColor(reflected,vLocalSunlight);
            vec3 env=toScene(mix(land,sky,above));
            if(localReflection>.5){
              vec4 sceneColor=textureCube(carReflection,reflected);
              env=mix(env,(linearOutput>.5?sceneColor.rgb:pow(max(sceneColor.rgb,vec3(0.)),vec3(2.2))),sceneColor.a*.89);
            }
            // 坐在车里时，身边的板件照不到天空
            env*=1.-inside*.93*(1.-smoothstep(.9,1.6,length(vViewPosition)));
            // 隧道里反射的是暗洞壁和顶上一排灯。
            vec3 tunnelLamp=vec3(1.,.87,.66)*tunnel.x*(.25+.75*tunnel.y);
            env=mix(env,vec3(.010,.010,.010)+tunnelLamp*smoothstep(.80,.97,reflected.y),tunnel.x);
            float grazing=pow(1.-clamp(dot(view,coatNormal),0.,1.),3.);
            ${glass ? `
              float rearPane=smoothstep(.65,1.38,-panel.z);
              float reflection=.125+.69*grazing;
              diffuseColor.a=mix(.89*glassOpacity,.98,clamp(.38*rearPane+.98*grazing,0.,1.));
              outgoingLight=mix(vec3(.006,.016,.024)*(.25+.75*daylight),env,reflection/diffuseColor.a);
              outgoingLight+=reflectedLight.directSpecular*.45;
              float spacing=panel.y*24.,pixel=max(.012,fwidth(spacing));
              float wire=1.-smoothstep(.008,.008+pixel*.55,abs(fract(spacing)-.5));
              outgoingLight+=vec3(.048,.029,.014)*wire*rearPane*(1.-smoothstep(.35,.9,pixel))*daylight;
              if(wetBody>.04){
                vec2 uv=vec2(panel.x+.78*panel.z,panel.y)*vec2(52.,33.);
                vec4 seed=textureLod(field,(mod(floor(uv),256.)+.5)/256.,0.);
                vec2 bead=(fract(uv)-(.24+.52*seed.ga))/vec2(.13+.09*seed.b,.135+.13*seed.b);
                float blur=max(.16,3.*max(fwidth(uv.x),fwidth(uv.y)));
                float coverage=(1.-smoothstep(1.-blur,1.+blur,length(bead)))*smoothstep(.36,.86,seed.b);
                coverage*=wetBody*(1.-smoothstep(.76,2.2,blur));
                float top=clamp(dot(bead,vec2(-.32,.95)),0.,1.);
                outgoingLight=outgoingLight*(1.-coverage*.28)+vec3(.15,.17,.19)*top*coverage*(.18+.82*daylight);
              }`
              : paint ? `
              float gloss=1.-smoothstep(.22,.83,roughness);
              // 清漆的掠射反光、环境倒影和金属漆的细小闪点。湿润时水膜增加光泽。
              float film=wetBody*mix(.53,.24,gloss);
              vec3 f0=vec3(.11)+diffuseColor.rgb*(.34*metalnessFactor);
              vec3 fresnel=mix(f0,vec3(.91),grazing)*mix(.11,1.,gloss+film*(1.-gloss));
              vec2 chips=vec2(panel.x+.71*panel.z,panel.y+.46*panel.z);
              float fleck=texture2D(field,chips*1.24).b;
              float flakes=mix(.966,1.034,fleck);
              // 路面吸收向下的反射，肩线接到天空。暗侧保留有色的漫反射。
              float belt=smoothstep(.22,.86,panel.y/eyeHeight);
              float openSky=smoothstep(-.54,.28,worldNormal.y)*(1.-tunnel.x);
              float direct=max(dot(worldNormal,sun),0.)*vLocalSunlight;
              vec3 base=outgoingLight-reflectedLight.directDiffuse;
              base+=reflectedLight.directDiffuse*(.65+.18*belt);
              base+=diffuseColor.rgb*openSky*(reflectedLight.indirectDiffuse*.18+
                fillTint*daylight*(.14+.22*belt+.14*direct));
              base*=mix(.62,1.,belt)*mix(1.,flakes,gloss);
              vec3 coat=mix(env,vec3(dot(env,vec3(.25,.6,.15))),.55*inside)*(.52+.48*smoothstep(-.46,.04,reflected.y));
              outgoingLight=base*(1.-.54*fresnel)+coat*fresnel*(1.+.24*wetBody);` : lens ? `
              float redLens=step(.12,diffuseColor.r-2.*diffuseColor.g);
              outgoingLight*=1.-.61*redLens;
              float rib=.5+.5*cos(panel.x*410.)*(1.-smoothstep(.9,3.,fwidth(panel.x)*410.));
              outgoingLight+=diffuseColor.rgb*redLens*(.07+.13*rib)*daylight;
              float reflection=.046+.53*grazing;
              outgoingLight+=redLens*vec3(.16,.055,.038)*smoothstep(.05,.62,worldNormal.y)*daylight;
              diffuseColor.a=mix(diffuseColor.a,1.,reflection);
              outgoingLight=mix(outgoingLight,env,reflection/max(.05,diffuseColor.a));` : `
              float polish=(1.-roughnessFactor)*(1.-roughnessFactor);
              vec3 spec=mix(vec3(.04+.50*grazing),diffuseColor.rgb*1.15,metalnessFactor);
              vec2 trim=trimFinish(panel,worldNormal.y,polish);
              float matte=smoothstep(.27,.56,roughnessFactor)*(1.-metalnessFactor);
              float roof=spareWheel.w>0. ? smoothstep(1.51,1.57,panel.y)*smoothstep(.68,.95,worldNormal.y) : 0.;
              // 黑顶有独立的弧面法线，太阳已在天空倒影中，避免再叠一层平面直射高光。
              outgoingLight-=reflectedLight.directSpecular*max(roof,.67*matte);
              float bumper=spareWheel.w>0. && panel.z< -1.42 ? 1.-smoothstep(.55,.68,panel.y) : 0.;
              outgoingLight*=trim.x*(1.-.66*matte)*(1.-.53*bumper);
              outgoingLight+=env*spec*mix(trim.y,1.,.28*wetBody)*(1.-.62*matte);
              outgoingLight=mix(outgoingLight,env*vec3(.114,.123,.136)*(.75+grazing)+vec3(.006,.009,.014)*daylight,roof);
              outgoingLight+=metalnessFactor*diffuseColor.rgb*fillTint*.18*(1.-roof)*daylight*(1.-tunnel.x);
              // Jimny 的圆灯和格栅共用饰件，按灯腔半径分出导光圈和内侧透镜。
              if(spareWheel.w>0. && panel.z>1.63){
                vec2 bulb=vec2(abs(panel.x)-.46,panel.y-.84);
                float radius=length(bulb);
                float ring=1.-smoothstep(.003,.009,abs(radius-.073));
                float projector=1.-smoothstep(.017,.032,radius);
                float glint=smoothstep(-.012,.018,bulb.y);
                outgoingLight+=vec3(.86,.94,1.)*(ring*(.58+.42*glint)+projector*(.11+.26*glint));
              }
              if(spareWheel.w>0. && panel.x<-.50 && panel.z< -1.48 && panel.y>.65 && panel.y<1.18){
                vec2 center=panel.y>1. ? vec2(-.543,1.134) : vec2(-.552,.741);
                vec2 q=panel.xy-center;
                float edge=length(max(abs(q)-vec2(.022,.021),0.));
                float cap=1.-smoothstep(.011,.021,edge);
                float bevel=cap*smoothstep(.005,.016,edge)*smoothstep(.0,.016,q.y);
                outgoingLight+=vec3(.024,.026,.030)*(.35*cap+bevel)*daylight*(1.-tunnel.x);
              }`}
            // 水和泥痕以轮胎为起点沿车侧向后抛，纹理锁定车身。干净时直接跳过。
            if(dirt>.002||wetBody>.002){
              float radius=max(.24,axles.w),level=panel.y/radius;
              vec2 rel=(panel.z-axles.xy)/radius;
              float side=smoothstep(.58,1.,abs(panel.x)/axles.z);
              float dz=min(abs(rel.x+.72*level),abs(rel.y+.72*level));
              float arch=exp(-.64*dz*dz)*side;
              vec2 dirtUV=vec2(panel.z+.87*panel.x,.9*panel.y);
              vec4 spatter=texture2D(field,dirtUV*.34);
              float wash=.54*spatter.r+.46*spatter.a;
              float height=1.36+arch*1.25+.86*(wash-.5);
              float edge=height-level;
              float splash=smoothstep(.47,.79,spatter.b)*smoothstep(-1.,.01,edge);
              float mist=smoothstep(.59,.80,texture2D(field,dirtUV*1.1).r);
              float mud=max(smoothstep(-.32,1.32,edge),splash*(.47+.53*mist))*dirt;
              outgoingLight*=1.-wetBody*.21*smoothstep(-.38,1.34,edge);
              vec3 clay=mix(vec3(.063,.045,.034),vec3(.188,.143,.095),wash);
              clay*=.07+daylight*(.48+.5*vLocalSunlight);
              outgoingLight=mix(outgoingLight,clay*(1.-.28*wetBody),mud*.92);
            }
            outgoingLight+=diffuseColor.rgb*tunnelLamp*(.14+.30*max(0.,worldNormal.y))*${glass ? '.2' : '1.'};
            ${paint || glass ? 'outgoingLight*=spareShade(panel);' : ''}
            #include <opaque_fragment>`,
            );
          if (paint) shader.fragmentShader = shader.fragmentShader.replace('#include <alphamap_fragment>', `
            diffuseColor.rgb=coatArt(diffuseColor.rgb,panel,stripeMode);
            #include <alphamap_fragment>`);
        };
        material.customProgramCacheKey = () => key + '|' + name;
      }
      const mesh = this.panels[name] = new T.Mesh(geo, material);
      mesh.position.y = model.lift;
      mesh.castShadow = name === 'paint' || name === 'detail' || name === 'glass';
      mesh.receiveShadow = name !== 'brake';
      if (name === 'brake') mesh.renderOrder = 2;
      this.body.add(mesh);
    }
    const metal = carMaterial('detail', looks);
    this.wheels = model.wheels.map((w) => {
      const pivot = new T.Group(), spin = new T.Group();
      pivot.add(spin);
      this.body.add(pivot);
      for (const part of ['tyre', 'rim', 'cal']) {
        const geo = part === 'cal' ? w.cal : model.wheelGeo[part];
        if (!geo) continue;
        const mesh = new T.Mesh(geo, part === 'tyre' ? (this.rubber ||= tyreMaterial(w.R, offroad(id), this.finish.wetBody)) : metal);
        mesh.castShadow = mesh.receiveShadow = true;
        if (part === 'cal') pivot.add(mesh);
        else { mesh.scale.set(...w.scale); spin.add(mesh); }
      }
      return { ...w, pivot, spin };
    });
    const plate = numberPlate(this, model);
    // 挂点斜率按车身 +Z 记录，牌面已绕 Y 轴翻转。
    plate.rotation.x = -Math.atan(model.plate[2]);
    if (id === 'f150') plate.position.y -= .035;
    if (id === 'stratos') plate.position.z -= .016;
    sunlitMaterial(plate.material, climate, false);
    this.body.add(plate);
    // 流畅档各车身部件共用一套轻量光照，保留车漆、条纹和刹车灯。
    const done = new Set();
    this.body.traverse(mesh => {
      const mat = mesh.material;
      if (!mat || mat.map === this.plateTex || mesh === this.panels.brake || done.has(mat)) return;
      done.add(mat);
      const compile = mat.onBeforeCompile.bind(mat);
      const key = mat.customProgramCacheKey();
      const part = Object.keys(model.geo).find(name => model.geo[name] === mesh.geometry);
      const panelKind = { value: ({ paint: 1, detail: 2, lens: 3, glass: 4, cabin: 5 })[part] || (mat === metal ? 2 : 0) };
      const lamps = mat.vertexColors && mesh.geometry.attributes.finish;
      mat.customProgramCacheKey = () => this.lowDetail ? 'touring-low' + (part === 'paint' ? '-paint' : part === 'lens' ? '-lens' : part === 'cabin' ? '-cabin' : lamps ? '-lamp' : '') : key;
      mat.onBeforeCompile = (shader, renderer) => {
        // Three 会复用已编译的程序；画质来回切换时，两套程序都需要当前材质的同一组绑定。
        Object.assign(shader.uniforms, climate.u, this.finish, { stripeMode: this.stripes, panelKind });
        if (!this.lowDetail) return compile(shader, renderer);
        shader.vertexShader = `${lamps ? 'attribute vec4 finish;' : ''}varying vec3 n,p,toEye;varying vec4 c;varying float lampy;uniform float eyeHeight;
          void main(){lampy=${part === 'cabin' ? '-finish.w' : lamps ? 'finish.z' : '0.'};
          #include <begin_vertex>
          p=position;c=${mat.vertexColors ? part === 'lens' ? 'color' : 'vec4(color.rgb,1.)' : 'vec4(1.)'};n=mat3(modelMatrix)*normal;
          ${part === 'glass' ? 'n.y+=.48*(position.y-.82*eyeHeight)*max(0.,-normal.z);' : ''}
          toEye=cameraPosition-(modelMatrix*vec4(position,1.)).xyz;
          #include <project_vertex>
          }`;
        shader.fragmentShader = trimGLSL + (part === 'paint' ? coatGLSL : '') + `uniform vec3 diffuse,sun,emissive;
          uniform float opacity,daylight,cloud,gold,winter,roughness,stripeMode,panelKind,lampNight,glassOpacity,wetBody,dirt;uniform vec2 tunnel;uniform vec4 axles;
          varying vec3 n,p,toEye;varying vec4 c;varying float lampy;
          void main(){if(lampy<-.5&&!gl_FrontFacing)discard;vec3 normal=normalize(n),base=diffuse*c.rgb,emission=emissive+c.rgb*(smoothstep(.25,.5,lampy)*lampNight*1.6+smoothstep(.75,1.,lampy)*.9);
          bool painted=panelKind==1.;
          float clearcoat=1.-smoothstep(.25,.83,roughness),alpha=opacity*c.a;
          ${part === 'paint' ? 'base=coatArt(base,p,stripeMode);' : ''}
          float direct=max(0.,dot(normal,sun))*vLocalSunlight,up=.5+.5*normal.y;
          vec3 light=base*(.17+daylight*(.55+.66*direct));
          if(painted || panelKind==4.){
            vec3 view=normalize(toEye),ray=reflect(-view,normal);
            float fres=pow(1.-clamp(dot(normal,view),0.,1.),3.);
            float sunward=max(0.,dot(ray,sun)),warm=gold*(.69+.31*sunward);
            vec3 horizon=mix(vec3(.49,.60,.72),vec3(.94,.38,.125),warm);
            vec3 zenith=mix(vec3(.15,.32,.58),vec3(.48,.19,.12),warm);
            vec3 sky=mix(horizon,zenith,smoothstep(.02,.82,ray.y));
            float bands=.5+.25*sin(8.*ray.z+4.*ray.x+9.*ray.y)+.25*sin(7.*ray.x-13.*ray.y);
            sky=mix(sky,vec3(.44,.47,.50),cloud*cloud*.67)*(1.-(.13+.21*cloud)*bands);
            vec3 land=mix(vec3(.042,.048,.038),vec3(.35,.40,.44),winter)*(.76+.24*ray.y);
            vec3 env=mix(land,sky,smoothstep(-.035,.10,ray.y))*(.038+.962*daylight);
            if(painted){
              float bounce=smoothstep(.13,1.,p.y/eyeHeight);
              vec3 fill=mix(vec3(.12,.13,.125),vec3(.32,.40,.47),up)*(.65+.78*bounce);
              light=base*(.031+daylight*(fill+(1.-.75*cloud)*direct*mix(vec3(.86),vec3(1.,.54,.27),gold)));
              light+=(clearcoat+.4*wetBody*(1.-clearcoat))*(env*(.097+.64*fres)+vec3(.35,.29,.20)*daylight*(1.-cloud)*vLocalSunlight*pow(sunward,52.));
            }else{
              float reflectance=.14+.64*fres;
              alpha=mix(glassOpacity,.98,clamp(.27*smoothstep(.65,1.38,-p.z)+.78*fres,0.,1.));
              light=mix(vec3(.009,.020,.033)*(.2+.8*daylight),env,reflectance/alpha);
              light+=vec3(.28,.24,.18)*daylight*(1.-cloud)*vLocalSunlight*pow(sunward,96.);
            }
            light*=spareShade(p);
          }else if(panelKind==2.){
            vec2 trim=trimFinish(p,normal.y,0.);
            light=base*trim.x*(.034+daylight*(.095+.18*up+.53*direct));
            light+=vec3(.068,.089,.12)*trim.y*up*daylight;
          }else if(panelKind==0.){
            light=(base+vec3(.011,.013,.016))*(.025+daylight*(.085+.21*up+.45*direct))*(1.-.22*wetBody);
          }else if(panelKind==5.){
            light=base*(.018+daylight*(.035+.064*up+.023*direct));
          }
          if(painted){
            vec2 offset=(p.z-axles.xy)/axles.w;
            float arch=(1.-smoothstep(.68,2.65,min(abs(offset.x+.85),abs(offset.y+.85))))*smoothstep(.5,1.,abs(p.x)/axles.z);
            float grime=1.-smoothstep(.53,1.91,p.y/axles.w-arch*.78);
            light=mix(light*(1.-wetBody*grime*.17),vec3(.1,.081,.054)*(.12+.73*daylight),grime*dirt*.78);
          }
          gl_FragColor=vec4(light*mix(vec3(1.),vec3(.42,.39,.34),tunnel.x)+emission,alpha);
          #include <colorspace_fragment>
          }`;
      };
      sunlitMaterial(mat, climate, false);
    });
    this.reverseLamp = reverseLamp(id,model.lift);
    if (this.reverseLamp) this.body.add(this.reverseLamp);
    this.night = climate.u.daylight;
    this.odometer(0);
    const { winter, wetness, roadWx, field } = climate.u;
    this.setupMotion({
      ground, id, hubs: model.wheels.map((w) => [w.x, w.y, w.z]),
      climate: { winter: () => winter.value > .5, wet: () => wetness.value, cold: () => roadWx.value.x < 7 },
      roadAt: roadStateReader(field.value, roadWx.value),
    });
    this.reset(0, 0, 0);
  }
  odometer(km) {
    mileage(this, km);
  }
  setLowDetail(on) {
    if (this.lowDetail === on) return;
    this.lowDetail = on;
    this.body.traverse(mesh => { if (mesh.material) mesh.material.needsUpdate = true; });
  }
  customize(setup = {}) {
    this.build(setup);
    this.stripes.value = setup.stripe || 0;
    this.bodyCoat.value.setHex(colors[setup.color] ?? this.spec.paint);
    for (const mat of this.coatings) {
      mat.color.copy(this.bodyCoat.value);
      Object.assign(mat, coatFinish[setup.finish || 0]);
    }
  }
  automatic() {
    const hit = this.ground.roads.nearest(this.x, this.y, 80);
    if (!hit) return { steer: 0, gas: 0, brake: 1 };
    const s = hit.s,
      dir = Math.sin(this.heading) * s.dx + Math.cos(this.heading) * s.dy >= 0 ? 1 : -1;
    const look = clamp(6 + Math.abs(this.speed) * 0.57, 6, 25);
    const [x, y, dx, dy] = this.ground.roads.ahead(hit, dir, look);
    const aim = Math.atan2(x + dy * 1.3 - this.x, y - dx * 1.3 - this.y);
    const error = Math.atan2(Math.sin(aim - this.heading), Math.cos(aim - this.heading));
    const bend = Math.abs(
      Math.atan2(Math.sin(Math.atan2(dx, dy) - this.heading), Math.cos(Math.atan2(dx, dy) - this.heading)),
    );
    const target = Math.min(s.edge.attr[2] ? 19 : 32, Math.sqrt((5.8 * look) / Math.max(0.04, bend)));
    return {
      steer: clamp(Math.atan2(5.1 * Math.sin(error), look) / 0.53, -1, 1),
      gas: clamp((target - this.speed) / 3, 0, 1),
      brake: clamp((this.speed - target) / 4, 0, 1),
    };
  }
  /** 舱内视角：装上座舱，收起从车外看的内衬和玻璃。cabin 为空就是在车外。 */
  setInside(cabin) {
    if (cabin && !this.cockpit) this.innerGlass = lightCabin(this, cabin);
    seatView(this, cabin);
    if (this.innerGlass) this.innerGlass.visible = this.inside;
  }
  draw(ox, oy, dt) {
    if (this.inside) this.cockpit.turn(this.steer, this.core, this.speed);
    if (this.reverseLamp) this.reverseLamp.visible = !this.inside && !!this.core.controls.reverse;
    this.finish.lampNight.value = this.night ? 1 - .96 * this.night.value : 0;
    this.body.position.set(this.x - ox, this.h + this.lift, oy - this.y);
    this.body.rotation.set(-this.pitch, Math.PI - this.heading, this.roll, 'YXZ');
    this.wheels.forEach((w, i) => {
      const core = this.core.wheels[i];
      w.pivot.position.set(w.x, w.y + this.travel[i] - this.lift, w.z);
      w.pivot.rotation.y = w.front ? -this.steer : 0;
      w.spin.rotation.x += (this.own ? core.omega : this.speed / w.R) * dt;
    });
  }
}
