import { roadStateReader, roadGripOf } from './world/road-state.js';
import * as T from 'three';
import { applyCarAppearance, wheelFinish } from './car-appearance.js';
import { lowWheel } from './fleet.js';
import { airGLSL } from './world/climate.js';
import { sunlitMaterial } from './world/sunlit-material.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
import { cars, materials, landSurface, tune, colors } from './drivetrain.js';
import { snapRoad } from './world/navigation.js';
import { fordDistance, nearBuildings, buildingHit, rail } from './world/objects.js';

// 车尾安装面的横向位置、高度和部件。房车避开爬梯，方盒越野车避开外挂备胎。
const plateMounts = {
  box: [.455, .83, 'paint'], open: [0, .51, 'paint'], pickup: [0, 1, 'paint'],
  camper: [.22, 1.20, 'metal'], awd: [0, .49, 'paint'], coupe: [0, .56, 'paint'],
  gt: [0, .50, 'trim'], buggy: [0, .56, 'trim'], ev: [0, .54, 'paint'],
  classic: [0, .52, 'paint'], super: [0, .49, 'trim'],
};

export class Vehicle {
  constructor(ground, model, id, climate) {
    this.ground = ground;
    this.spec = cars[id];
    this.id = id;
    this.coatings = [];
    this.bodyCoat={value:new T.Color(this.spec.paint)};
    this.lowDetail = false;
    this.stripes = { value: 0 };
    this.settings = { steeringAssist: true, brakeAssist: true };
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
    this.climate = climate;
    this.roadAt = roadStateReader(climate.u.field.value, climate.u.roadWx.value);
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
      return { ...w, pivot, spin, caliper, compression: 0, contact: { nearest: {} }, road: {} };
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
    this.centerContact = { nearest: {} };
    this.floorContact = { nearest: {} };
    this.km = 0;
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
    this.spec = tune(this.id, setup);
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
  reset(x, y, heading) {
    this.x = x;
    this.y = y;
    this.heading = heading;
    this.h = this.ground.contact(x, y).h + 0.055;
    this.vx = this.vy = this.vz = this.roll = this.pitch = this.rollRate = this.pitchRate = this.steer = 0;
    this.speed = this.slip = this.water = this.stall = this.flipTime = this.impact = 0;
    this.bank = [x, y, heading];
    this.solids = null;
    this.collisions = 0;
    this.righted = 0;
    this.surface = 0;
    this.depthMax = 0;
    this.splashes = 0;
    this.recoveries = 0;
    this.air = false;
    this.hit = null;
    this.minimumClearance = Infinity;
    this.finish.brakeLamp.value = 0;
    for (const w of this.wheels) w.compression = 0.19;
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
  step(dt, input) {
    const sn = Math.sin(this.heading),
      cs = Math.cos(this.heading),
      forward = this.vx * sn + this.vy * cs,
      lateral = this.vx * cs - this.vy * sn;
    const steering =
      input.steer *
      (input.pilot || !this.settings.steeringAssist ? 1 : 1 / (1 + Math.abs(forward) * 0.014));
    this.steer += (steering * 0.53 - this.steer) * Math.min(1, dt * 9);
    const ground = this.ground,
      type = ground.geo.type(this.x, this.y);
    const contact = ground.contact(this.x, this.y, this.h, this.centerContact);
    const center = contact.nearest, onRoad = !!contact.hit;
    this.surface = onRoad ? Number(contact.gravelFraction >= .5) : this.climate.u.winter.value > .5 ? 5 : landSurface[type];
    const mat = materials[this.surface],
      ford = fordDistance(this.x, this.y);
    const wasWet = this.water > 0.025;
    this.water = 0;
    if (ford < 15 && !(onRoad && center.s.edge.attr[4])) {
      this.water = 0.14 * Math.max(0, 1 - (ford / 15) ** 2);
    } else if (!onRoad && !(this.climate.u.winter.value > .5 && type === 1)) {
      this.water = ground.geo.waterDepth(this.x, this.y);
    }
    if (this.water > 0.025 && !wasWet) this.splashes++;
    this.depthMax = Math.max(this.depthMax, this.water);
    if (this.water < 0.015 && !this.air) {
      this.bank[0] = this.x;
      this.bank[1] = this.y;
      this.bank[2] = this.heading;
    }
    if (this.water > this.spec.wade) this.stall += dt;
    else this.stall = 0;
    if (this.stall > 1.25) {
      const count = this.recoveries + 1,
        bank = this.bank,
        depth = this.depthMax,
        splash = this.splashes;
      // 从水中存档恢复时可能没有上一处干地，取最近可通行的道路重新起步。
      if (ground.geo.waterDepth(bank[0], bank[1]) > this.spec.wade) {
        const dry = snapRoad(ground.roads, bank[0], bank[1]);
        this.reset(dry.x, dry.y, Math.atan2(dry.s.dx, dry.s.dy));
      } else this.reset(...bank);
      this.recoveries = count;
      this.depthMax = depth;
      this.splashes = splash;
      return;
    }
    this.impact = Math.max(0, this.impact - dt * 2);
    const bump = mat.bump * (onRoad && center.s.edge.highland ? 1.6 : 1);
    let force = 0,
      torquePitch = 0,
      torqueRoll = 0,
      contacts = 0,
      paved = 0,
      roadGrip = 0;
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      const wx = this.x - w.x * cs + w.z * sn,
        wy = this.y + w.x * sn + w.z * cs;
      const q = ground.contact(wx, wy, this.h, w.contact);
      const wheelBase = this.h + w.z * this.pitch + w.x * this.roll;
      const compression = clamp(q.h + bump * Math.sin(wx * 1.12 + wy * 0.67) + 0.19 - wheelBase, 0, 0.48);
      if (compression > 0) {
        const rate = this.vz + w.z * this.pitchRate + w.x * this.rollRate;
        const f = clamp(compression * 19 - rate * 2.7, 0, 19);
        force += f;
        torquePitch += w.z * f;
        torqueRoll += w.x * f;
        contacts++;
        if (q.hit) {
          paved++;
          const grip = this.spec.grip;
          const s = q.hit.s;
          this.roadAt(w.road, wx, wy, q.h, q.hit.d / s.half, s.edge.attr[2] ? .45 : 1, 0, s.edge.attr[5] ? 1 : 0);
          roadGrip += (grip[0] + (grip[1] - grip[0]) * q.gravelFraction) * roadGripOf(w.road, this.spec.winterTyre);
          this.hit = q.hit;
        }
      }
      w.compression = compression;
    }
    if (!paved) this.hit = null;
    this.air = contacts === 0;
    const traction = (roadGrip + (contacts - paved) * this.spec.grip[this.surface]) / 4;
    const drive =
      (this.stall ? 0 : input.gas) *
      this.spec.power *
      (1 - Math.min(1, Math.max(0, forward) / this.spec.top));
    let braking = input.brake;
    if (!input.pilot && this.settings.brakeAssist && onRoad && forward > 12) {
      const s = center.s,
        dir = sn * s.dx + cs * s.dy > 0 ? 1 : -1;
      const [, , ux, uy] = ground.roads.ahead(center, dir, forward * 1.3);
      const bend = Math.acos(clamp(ux * sn + uy * cs, -1, 1));
      braking = Math.max(
        braking,
        clamp((forward - Math.sqrt((6 * forward) / Math.max(0.03, bend))) / 8, 0, 0.85),
      );
    }
    this.finish.brakeLamp.value = Math.min(1, braking * 8);
    const brake = braking * (forward > 0.25 ? -12 : forward < -0.25 ? 8 : -2.4);
    const drag =
      (this.id === 'D' || this.id === 'C' || this.id === 'B' ? 0.003 : 0.00075) *
        forward *
        Math.abs(forward) +
      (mat.roll + this.water * (this.stall ? 5 : 1.3)) * forward;
    let longitudinal = forward + ((drive + brake) * traction - drag) * dt;
    if (input.hand && Math.abs(longitudinal) > 0)
      longitudinal = Math.sign(longitudinal) * Math.max(0, Math.abs(longitudinal) - dt * 5 * traction);
    const drifting = input.hand || (this.slip > 0.22 && Math.abs(steering) > 0.12);
    const side = lateral * Math.exp(-dt * (drifting ? (this.id === 'coupe' ? 0.72 : 1.4) : 8) * traction);
    const oldHeading = this.heading;
    this.heading +=
      clamp((longitudinal * Math.tan(this.steer)) / 2.55, -1.65, 1.65) *
      dt *
      Math.min(1, traction * 1.6) *
      (input.hand ? 1.4 : 1);
    const sin = Math.sin(this.heading),
      cos = Math.cos(this.heading);
    const transfer = drifting ? 0.12 : Math.min(0.92, traction * 0.91);
    const gripHeading = oldHeading + (this.heading - oldHeading) * transfer;
    this.vx = longitudinal * Math.sin(gripHeading) + side * cos + this.stall * 0.38 * dt;
    this.vy = longitudinal * Math.cos(gripHeading) - side * sin;
    this.slip = clamp(Math.abs(lateral) / Math.max(3, Math.abs(forward)) + (input.hand ? 0.3 : 0), 0, 1);
    const nx = this.x + this.vx * dt,
      ny = this.y + this.vy * dt,
      dist = Math.hypot(nx - this.x, ny - this.y);
    const next = ground.contact(nx, ny, this.h, this.floorContact).h;
    let blocked = false;
    if (!paved && contacts && dist > 0.001) {
      const look = 1.1,
        dx = (this.vx * dt) / dist,
        dy = (this.vy * dt) / dist;
      blocked = ground.height(this.x + look * dx, this.y + look * dy) - this.h > look * 0.91;
    }
    const cx = Math.round(nx / 48),
      cy = Math.round(ny / 48);
    if (!this.solids || cx !== this.solidX || cy !== this.solidY) {
      this.solids = nearBuildings(nx, ny);
      this.solidX = cx;
      this.solidY = cy;
    }
    let normal = this.air && this.h > next + 20 ? null : buildingHit(nx, ny, this.solids);
    if (
      center.s &&
      Math.abs(center.d - center.s.half - 0.85) < 1.05 &&
      Math.abs(this.h - ground.roadHeight(center.s, center.t)) < 1.6
    ) {
      const s = center.s,
        side = Math.sign((this.x - center.x) * -s.dy + (this.y - center.y) * s.dx);
      const wallSide = center.d < s.half + 0.85 ? -1 : 1;
      const n = [(-s.dy / s.len) * side * wallSide, (s.dx / s.len) * side * wallSide];
      if (this.vx * n[0] + this.vy * n[1] < 0 && rail(ground, s, center.t, side)) normal = n;
    }
    if (normal) {
      const vn = this.vx * normal[0] + this.vy * normal[1];
      if (vn < 0) {
        if (vn < -0.5) this.collisions++;
        this.vx -= 1.4 * vn * normal[0];
        this.vy -= 1.4 * vn * normal[1];
        this.impact = Math.min(1, -vn / 6);
      }
      this.x += normal[0] * 0.025;
      this.y += normal[1] * 0.025;
      longitudinal = this.vx * sin + this.vy * cos;
    } else if (blocked || (dist > 0.005 && next > this.h + 0.19 + dist * 0.88)) {
      this.collisions++;
      this.vx *= -0.32;
      this.vy *= -0.32;
      longitudinal *= -0.32;
      this.impact = 1;
    } else {
      this.x = nx;
      this.y = ny;
      this.km += dist / 1000;
    }
    this.vz += (force - 9.81) * dt;
    this.h += this.vz * dt;
    const floor = ground.contact(this.x, this.y, this.h, this.floorContact).h;
    if (this.h < floor) {
      this.h = floor;
      this.vz = Math.max(0, this.vz);
    }
    this.minimumClearance = Math.min(this.minimumClearance, this.h - floor);
    this.pitchRate += (torquePitch * 0.53 - this.pitchRate * 0.9) * dt;
    this.rollRate += (torqueRoll * 1.65 - this.rollRate * 1.3) * dt;
    this.pitch = clamp(this.pitch + this.pitchRate * dt, -0.8, 0.8);
    this.roll = clamp(this.roll + this.rollRate * dt, -Math.PI, Math.PI);
    if (Math.abs(this.roll) > 1.35) {
      this.flipTime += dt;
      if (this.flipTime > 2) {
        this.righted++;
        this.roll = this.rollRate = this.pitchRate = this.flipTime = 0;
        this.vx = this.vy = 0;
        this.h = floor + 0.18;
      }
    } else this.flipTime = 0;
    this.speed = longitudinal;
  }
  draw(ox, oy, dt) {
    this.body.position.set(
      this.x - ox,
      this.h + this.spec.clearance - cars[this.id].clearance,
      oy - this.y,
    );
    this.body.rotation.set(-this.pitch, Math.PI - this.heading, this.roll, 'YXZ');
    for (const w of this.wheels) {
      w.pivot.position.set(w.x, w.y + w.compression - 0.19, w.z);
      w.pivot.rotation.y = w.front ? -this.steer : 0;
      w.spin.rotation.x += (this.speed * dt) / w.R;
    }
  }
}
