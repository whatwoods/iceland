import { roadStateReader } from './world/road-state.js';
import * as T from 'three';
import { applyCarAppearance, wheelFinish } from './car-appearance.js';
import { lowWheel } from './fleet.js';
import { airGLSL } from './world/climate.js';
import { sunlitMaterial } from './world/sunlit-material.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
import { cars, colors } from './drivetrain.js';
import { Motion } from './drive/motion.js';

// 车尾安装面的横向位置、高度和部件。房车避开爬梯，方盒越野车避开外挂备胎。
const plateMounts = {
  box: [.455, .83, 'paint'], open: [0, .51, 'paint'], pickup: [0, 1, 'paint'],
  camper: [.22, 1.20, 'metal'], awd: [0, .49, 'paint'], coupe: [0, .56, 'paint'],
  gt: [0, .50, 'trim'], buggy: [0, .56, 'trim'], ev: [0, .54, 'paint'],
  classic: [0, .52, 'paint'], super: [0, .49, 'trim'],
};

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
    this.finish = { glassOpacity: { value: this.spec.windowOpacity }, dirt: { value: 0 }, wetBody: { value: 0 }, brakeLamp: { value: 0 } };
    const colors = {
      paint: this.spec.paint,
      rear: this.spec.paint,
      glass: 0xa0b4b5,
      head: 0xf4f2e6,
      tail: 0xffddd5,
      lens: 0x962017,
    };
    for (const [name, geo] of Object.entries(model.geo)) {
      if (!geo.attributes.position.count) continue;
      const coated = name === 'paint' || name === 'rear';
      const Material = coated ? T.MeshPhysicalMaterial : T.MeshStandardMaterial;
      const material = new Material({
        color: colors[name] || 0xffffff,
        vertexColors: true,
        roughness: name === 'glass' ? 0.19 : coated ? 0.25 : 0.63,
        metalness: coated ? 0.3 : 0.12,
      });
      if (coated) {
        this.coatings.push(material);
        material.clearcoat = 1;
        material.clearcoatRoughness = 0.105;
        material.metalness = 0.4;
      }
      if (name === 'glass') {
        material.transparent = true;
        material.opacity = 0.57;
        material.depthWrite = false;
      }
      if (name === 'head' || name === 'tail') {
        material.emissive.setHex(name === 'tail' ? 0xc0170c : 0xfff0ba);
        material.emissiveIntensity = name === 'tail' ? 0.63 : 0.78;
        const points = geo.attributes.position;
        // 两侧灯共用一格图集，按单侧灯罩的实际宽高展开。
        geo.computeBoundingBox();
        const { min, max } = geo.boundingBox;
        let left = Infinity;
        for (let i = 0; i < points.count; i++) left = Math.min(left, Math.abs(points.getX(i)));
        const bottom = min.y, spanX = Math.max(-min.x, max.x) - left, spanY = max.y - min.y;
        const uv = new T.BufferAttribute(new Float32Array(points.count * 2), 2);
        for (let i = 0; i < points.count; i++)
          uv.setXY(i, (Math.abs(points.getX(i)) - left) / spanX, (points.getY(i) - bottom) / spanY);
        geo.setAttribute('uv', uv);
      }
      if (['cabin', 'head', 'tail'].includes(name)) {
        const cell = name === 'cabin' ? 'vec2(0.,0.)' : name === 'head' ? 'vec2(.5,.5)' : 'vec2(0.,.5)';
        material.onBeforeCompile = (shader) => {
          shader.vertexShader =
            'varying vec3 lensPoint;\n' +
            shader.vertexShader.replace(
              '#include <begin_vertex>',
              '#include <begin_vertex>\n lensPoint=' + (name === 'cabin' ? 'position;' : 'vec3(uv,0.);'),
            );
          shader.fragmentShader =
            'varying vec3 lensPoint;uniform sampler2D cabinPhoto;uniform float brakeLamp;\n' +
            shader.fragmentShader.replace(
              '#include <color_fragment>',
              `#include <color_fragment>
            vec2 cellUV=${name === 'cabin' ? 'fract(lensPoint.xy*2.8+lensPoint.zy*1.2)' : 'clamp(lensPoint.xy,.002,.998)'};
            vec3 lens=texture2D(cabinPhoto,${cell}+(.012+.476*cellUV)).rgb;
            diffuseColor.rgb*=pow(lens,vec3(1.5));`,
            );
          if (name !== 'cabin')
            shader.fragmentShader = shader.fragmentShader.replace(
              '#include <emissivemap_fragment>',
              '#include <emissivemap_fragment>\n totalEmissiveRadiance*=lens*lens;' +
                (name === 'tail' ? 'totalEmissiveRadiance*=.34+4.2*brakeLamp;' : ''),
            );
        };
        material.customProgramCacheKey = () => name;
      }
      if (['paint', 'rear', 'glass', 'trim', 'metal'].includes(name)) {
        const glass = name === 'glass',
          paint = coated;
        material.onBeforeCompile = (shader) => {
          shader.vertexShader =
            'varying vec3 panel,panelBend;\n' +
            shader.vertexShader.replace(
              '#include <begin_vertex>',
              '#include <begin_vertex>\n panel=position;panelBend=normalMatrix*vec3(.16*position.x,0.,.025*position.z);',
            );
          shader.fragmentShader =
            airGLSL +
            '\nvarying vec3 panel,panelBend;uniform float dirt,wetBody,stripeMode,brakeLamp,glassOpacity;uniform sampler2D carHorizon;uniform samplerCube carReflection;uniform float localReflection;\n' +
            shader.fragmentShader.replace(
              '#include <opaque_fragment>',
              `
            vec3 coatNormal=normalize(normal+panelBend*${glass ? '.38' : '.70'});
            vec3 reflected=inverseTransformDirection(reflect(-normalize(vViewPosition),coatNormal),viewMatrix);
            vec3 sky=skyColor(reflected,vLocalSunlight);
            vec3 groundTint=mix(vec3(.235,.241,.18),vec3(.71,.77,.85),winter)*(.12+.88*daylight);
            float az=atan(reflected.z,reflected.x);
            float ridge=texture2D(carHorizon,vec2(az/6.2831853+.5,.5)).r;
            float elevation=asin(clamp(reflected.y,-1.,1.));
            vec3 land=mix(groundTint*.63,groundTint*1.22,smoothstep(-.67,.11,reflected.y));
            vec3 env=pow(mix(land,sky,smoothstep(ridge-.021,ridge+.028,elevation)),vec3(2.2));
            if(localReflection>.5){
              vec4 sceneColor=textureCube(carReflection,reflected);
              env=mix(env,(linearOutput>.5?sceneColor.rgb:pow(max(sceneColor.rgb,vec3(0.)),vec3(2.2))),sceneColor.a*.89);
            }
            float grazing=pow(1.-max(0.,dot(normalize(vViewPosition),normal)),3.);
            float fleck=texture2D(field,panel.xz*12.+panel.xy*6.).b;
            ${glass ? `
              float rearPane=smoothstep(.65,1.38,-panel.z);
              float reflection=.065+.64*grazing;
              diffuseColor.a=mix(glassOpacity,.98,clamp(.19*rearPane+.78*grazing,0.,1.));
              outgoingLight=mix(vec3(.011,.026,.045)*(.25+.75*daylight),env,reflection/diffuseColor.a);
              outgoingLight+=reflectedLight.directSpecular*.45;
              float spacing=panel.y*24.,pixel=max(.012,fwidth(spacing));
              float wire=1.-smoothstep(.008,.008+pixel*.55,abs(fract(spacing)-.5));
              outgoingLight+=vec3(.014,.006,.003)*wire*rearPane*(1.-smoothstep(.35,.9,pixel))*daylight;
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
              float clearReflection=(.080+.46*grazing)*mix(.12,1.,gloss);
              outgoingLight=outgoingLight*(.91+.07*fleck)+env*clearReflection;` : ''}
            float arch=exp(-pow((abs(panel.z)-1.24)*2.8,2.))*smoothstep(.48,.87,abs(panel.x));
            float grime=clamp((.74-panel.y+arch*.28+(texture2D(field,panel.zy*.38).r-.5)*.34)*2.,0.,1.);
            outgoingLight*=1.-wetBody*grime*.35;
            outgoingLight=mix(outgoingLight,vec3(.119,.096,.071)*(.11+daylight*(.47+.42*vLocalSunlight)),grime*dirt*.83);
            #include <opaque_fragment>`,
            );
          if (paint) shader.fragmentShader = shader.fragmentShader.replace('#include <alphamap_fragment>', `
            if(stripeMode>.5 && panel.y>.55){
              float d=abs(abs(panel.x+(stripeMode>3.?.32:0.))-.15*mod(stripeMode,3.));
              diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72),1.-smoothstep(.045,.065,d));
            }
            #include <alphamap_fragment>`);
        };
        material.customProgramCacheKey = () => name === 'rear' ? 'paint' : name;
      }
      const mesh = new T.Mesh(geo, material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.body.add(mesh);
    }
    this.wheels = model.wheels.map((w) => {
      const pivot = new T.Group(),
        spin = new T.Group();
      pivot.scale.setScalar(this.spec.scale);
      pivot.add(spin);
      this.body.add(pivot);
      let caliper;
      for (const k of ['tyre', 'rim', 'cal']) {
        const geo = model.wheelGeo[k];
        if (!geo) continue;
        const mesh = new T.Mesh(
          geo,
          wheelFinish(k, w.R, ['box','B','buggy','pickup'].includes(id)),
        );
        if (k === 'cal') {
          caliper = mesh;
          pivot.add(mesh);
        } else spin.add(mesh);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.scale.x = Math.sign(w.x);
      }
      return { ...w, pivot, spin, caliper };
    });
    const shell = model.geo.rear || model.geo.paint;
    shell.computeBoundingBox();
    const bounds = shell.boundingBox,
      plateCanvas = document.createElement('canvas');
    plateCanvas.width = 192;
    plateCanvas.height = 56;
    this.plateCtx = plateCanvas.getContext('2d');
    this.plateTex = new T.CanvasTexture(plateCanvas);
    this.plateTex.colorSpace = T.SRGBColorSpace;
    const plate = new T.Mesh(
      new T.PlaneGeometry(0.44, 0.13),
      new T.MeshLambertMaterial({ map: this.plateTex, emissive: 0x393930, emissiveMap: this.plateTex }),
    );
    const [mountX, height, mountPart] = plateMounts[id] || [0, model.plateHeight, 'trim'];
    plate.position.set(mountX, height, bounds.min.z - 0.012);
    plate.rotation.y = Math.PI;
    const support = this.body.children.find(mesh => mesh.geometry === model.geo[mountPart]);
    const ray = new T.Raycaster(new T.Vector3(mountX, height, bounds.min.z - 2), new T.Vector3(0, 0, 1));
    const hit = ray.intersectObject(support, false)[0];
    if (hit) {
      const normal = hit.face.normal.clone();
      // 居中的牌面沿车身横轴放平，避免跟随曲面中心单个三角片左右歪斜。
      if (mountX === 0) normal.set(0, normal.y, normal.z).normalize();
      plate.position.copy(hit.point).addScaledVector(normal, .006);
      plate.quaternion.setFromUnitVectors(new T.Vector3(0, 0, -1), normal);
      plate.rotateY(Math.PI);
    }
    plate.receiveShadow = true;
    sunlitMaterial(plate.material, climate, false);
    this.body.add(plate);
    // 流畅档各车身部件共用一套轻量光照，保留车漆、条纹和刹车灯。
    this.body.traverse(mesh => {
      const mat = mesh.material;
      if (!mat || mat.map === this.plateTex) return;
      const compile = mat.onBeforeCompile.bind(mat);
      const key = mat.customProgramCacheKey();
      const part = Object.keys(model.geo).find(name => model.geo[name] === mesh.geometry);
      const panelKind = { value: ({ paint: 1, rear: 1, tail: 3, glass: 4, cabin: 5 })[part] || 0 };
      mat.customProgramCacheKey = () => this.lowDetail ? 'touring-low' : key;
      mat.onBeforeCompile = (shader, renderer) => {
        // Three 会复用已编译的程序；画质来回切换时，两套程序都需要当前材质的同一组绑定。
        Object.assign(shader.uniforms, climate.u, this.finish, { stripeMode: this.stripes, panelKind });
        if (!this.lowDetail) return compile(shader, renderer);
        shader.vertexShader = `varying vec3 n,c,p,toEye;
          void main(){
          #include <begin_vertex>
          p=position;c=color.rgb;n=mat3(modelMatrix)*normal;
          toEye=cameraPosition-(modelMatrix*vec4(position,1.)).xyz;
          #include <project_vertex>
          }`;
        shader.fragmentShader = `uniform vec3 diffuse,sun,emissive;
          uniform float opacity,daylight,cloud,gold,winter,roughness,stripeMode,panelKind,brakeLamp,glassOpacity;
          varying vec3 n,c,p,toEye;
          void main(){vec3 normal=normalize(n),base=diffuse*c,emission=emissive;
          bool painted=panelKind==1.;
          float clearcoat=1.-smoothstep(.25,.83,roughness),alpha=opacity;
          if(panelKind==3.)emission*=.34+4.2*brakeLamp;
          if(painted && stripeMode>.5 && p.y>.55){
            float d=abs(abs(p.x+(stripeMode>3.?.32:0.))-.15*mod(stripeMode,3.));
            base=mix(base,vec3(.72),1.-smoothstep(.045,.065,d));
          }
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
              vec3 fill=mix(vec3(.12,.13,.125),vec3(.24,.30,.36),up);
              light=base*(.031+daylight*(fill+(1.-.75*cloud)*direct*mix(vec3(.86),vec3(1.,.54,.27),gold)));
              light+=clearcoat*(env*(.093+.64*fres)+vec3(.35,.29,.20)*daylight*(1.-cloud)*vLocalSunlight*pow(sunward,52.));
            }else{
              float reflectance=.07+.64*fres;
              alpha=mix(glassOpacity,.98,fres);
              light=mix(vec3(.009,.020,.033)*(.2+.8*daylight),env,reflectance/alpha);
              light+=vec3(.28,.24,.18)*daylight*(1.-cloud)*vLocalSunlight*pow(sunward,96.);
            }
          }else if(panelKind==5.){
            light=base*(.018+daylight*(.035+.064*up+.023*direct));
          }
          gl_FragColor=vec4(light+emission,alpha);
          #include <colorspace_fragment>
          }`;
      };
      applyCarAppearance(mat,id,part,this.bodyCoat);
      sunlitMaterial(mat, climate, false);
    });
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
    const n = Math.floor(km);
    if (this.plateKm === n) return;
    this.plateKm = n;
    const g = this.plateCtx;
    g.fillStyle = '#2c3035';
    g.fillRect(0, 0, 192, 56);
    g.fillStyle = '#d4d8d7';
    g.fillRect(2, 2, 188, 52);
    g.fillStyle = '#1d5fb4';
    g.fillRect(2, 2, 16, 52);
    g.fillStyle = '#e8eaf0';
    g.textAlign = 'center';
    g.font = 'bold 10px sans-serif';
    g.fillText('IS', 10, 45);
    g.fillStyle = '#172126';
    g.font = 'bold 37px monospace';
    g.fillText(String(n).padStart(6, '0'), 103, 42);
    this.plateTex.needsUpdate = true;
  }
  setLowDetail(on) {
    if (this.lowDetail === on) return;
    this.lowDetail = on;
    if (on && !this.wheels[0].lowMesh) {
      const tyre = this.wheels[0].spin.children[0].geometry;
      tyre.computeBoundingBox();
      const geometry = lowWheel(this.wheels[0].R, tyre.boundingBox.max.x, this.id === 'C' ? 7 : 5);
      for (const wheel of this.wheels) {
        const mesh = wheel.spin.children[0].clone(false);
        mesh.geometry = geometry;
        wheel.spin.add(mesh);
        wheel.lowMesh = mesh;
      }
    }
    for (const wheel of this.wheels) {
      for (const mesh of wheel.spin.children) mesh.visible = (mesh === wheel.lowMesh) === on;
      if (wheel.caliper) wheel.caliper.visible = !on;
    }
    this.body.traverse(mesh => { if (mesh.material) mesh.material.needsUpdate = true; });
  }
  customize(setup = {}) {
    this.build(setup);
    this.stripes.value = setup.stripe || 0;
    this.bodyCoat.value.setHex(colors[setup.color] ?? this.spec.paint);
    for (const mat of this.coatings) {
      mat.color.copy(this.bodyCoat.value);
      mat.roughness = [0.25, 0.16, 0.83][setup.finish || 0];
      mat.metalness = [0.4, 0.62, 0.05][setup.finish || 0];
      mat.clearcoat = setup.finish === 2 ? 0.04 : 1;
      mat.clearcoatRoughness = setup.finish === 1 ? 0.045 : 0.105;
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
  draw(ox, oy, dt) {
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
