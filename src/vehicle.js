import { roadStateReader } from './world/road-state.js';
import * as T from 'three';
import { carMaterial, tyreMaterial, coatFinish, offroad } from './car-looks.js';
import { airGLSL } from './world/climate.js';
import { sunlitMaterial } from './world/sunlit-material.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
import { cars, colors } from './drivetrain.js';
import { Motion } from './drive/motion.js';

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
    this.eye = model.eye;
    this.eyeLift = model.lift;
    this.panels = {};
    const looks = { color: this.spec.paint, night: this.finish.lampNight, brake: this.finish.brakeLamp };
    for (const [name, geo] of Object.entries(model.geo)) {
      const material = carMaterial(name, looks), base = material.onBeforeCompile.bind(material), key = material.customProgramCacheKey();
      if (name === 'paint') this.coatings.push(material);
      if (name !== 'brake' && name !== 'cabin') {
        const glass = name === 'glass', paint = name === 'paint', lens = name === 'lens';
        material.onBeforeCompile = (shader) => {
          base(shader);
          shader.vertexShader =
            'varying vec3 panel,panelBend;\n' +
            shader.vertexShader.replace(
              '#include <begin_vertex>',
              '#include <begin_vertex>\n panel=position;panelBend=normalMatrix*vec3(.16*position.x,0.,.025*position.z);',
            );
          shader.fragmentShader =
            airGLSL +
            '\nvarying vec3 panel,panelBend;uniform float dirt,wetBody,stripeMode,brakeLamp,glassOpacity,inside;uniform vec2 tunnel;uniform sampler2D carHorizon;uniform samplerCube carReflection;uniform float localReflection;\n' +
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
            // 坐在车里时，身边的板件照不到天空
            env*=1.-inside*.93*(1.-smoothstep(.9,1.6,length(vViewPosition)));
            // 隧道里反射的是暗洞壁和顶上一排灯。
            vec3 tunnelLamp=vec3(1.,.87,.66)*tunnel.x*(.25+.75*tunnel.y);
            env=mix(env,vec3(.010,.010,.010)+tunnelLamp*smoothstep(.80,.97,reflected.y),tunnel.x);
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
              outgoingLight=outgoingLight*(.91+.07*fleck)+env*clearReflection;` : lens ? `
              float reflection=.05+.6*grazing;
              diffuseColor.a=mix(diffuseColor.a,1.,reflection);
              outgoingLight=mix(outgoingLight,env,reflection/max(.05,diffuseColor.a));` : `
              float polish=(1.-roughnessFactor)*(1.-roughnessFactor);
              outgoingLight+=env*mix(vec3(.04+.4*grazing),diffuseColor.rgb*1.15,metalnessFactor)*polish;`}
            float arch=exp(-pow((abs(panel.z)-1.24)*2.8,2.))*smoothstep(.48,.87,abs(panel.x));
            float grime=clamp((.74-panel.y+arch*.28+(texture2D(field,panel.zy*.38).r-.5)*.34)*2.,0.,1.);
            outgoingLight*=1.-wetBody*grime*.35;
            outgoingLight=mix(outgoingLight,vec3(.119,.096,.071)*(.11+daylight*(.47+.42*vLocalSunlight)),grime*dirt*.83);
            outgoingLight+=diffuseColor.rgb*tunnelLamp*(.14+.30*max(0.,inverseTransformDirection(normal,viewMatrix).y))*${glass ? '.2' : '1.'};
            #include <opaque_fragment>`,
            );
          if (paint) shader.fragmentShader = shader.fragmentShader.replace('#include <alphamap_fragment>', `
            if(stripeMode>.5 && panel.y>.55){
              float d=abs(abs(panel.x+(stripeMode>3.?.32:0.))-.15*mod(stripeMode,3.));
              diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72),1.-smoothstep(.045,.065,d));
            }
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
        const mesh = new T.Mesh(geo, part === 'tyre' ? (this.rubber ||= tyreMaterial(w.R, offroad(id))) : metal);
        mesh.castShadow = mesh.receiveShadow = true;
        if (part === 'cal') pivot.add(mesh);
        else { mesh.scale.set(...w.scale); spin.add(mesh); }
      }
      return { ...w, pivot, spin };
    });
    const plateCanvas = document.createElement('canvas');
    plateCanvas.width = 192;
    plateCanvas.height = 56;
    this.plateCtx = plateCanvas.getContext('2d');
    this.plateTex = new T.CanvasTexture(plateCanvas);
    this.plateTex.colorSpace = T.SRGBColorSpace;
    const plate = this.plate = new T.Mesh(
      new T.PlaneGeometry(0.44, 0.13),
      new T.MeshLambertMaterial({ map: this.plateTex, emissive: 0x393930, emissiveMap: this.plateTex }),
    );
    // 挂点由 tools/sync-cars.mjs 在车尾找最平的一块
    plate.position.set(0, model.plate[0], model.plate[1] - .012);
    plate.rotation.set(Math.atan(model.plate[2]), Math.PI, 0, 'YXZ');
    plate.receiveShadow = true;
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
      const lamps = mat.vertexColors && mesh.geometry.attributes.finish && part !== 'cabin';
      mat.customProgramCacheKey = () => this.lowDetail ? 'touring-low' + (part === 'lens' ? '-lens' : lamps ? '-lamp' : '') : key;
      mat.onBeforeCompile = (shader, renderer) => {
        // Three 会复用已编译的程序；画质来回切换时，两套程序都需要当前材质的同一组绑定。
        Object.assign(shader.uniforms, climate.u, this.finish, { stripeMode: this.stripes, panelKind });
        if (!this.lowDetail) return compile(shader, renderer);
        shader.vertexShader = `${lamps ? 'attribute vec4 finish;' : ''}varying vec3 n,p,toEye;varying vec4 c;varying float lampy;
          void main(){lampy=${lamps ? 'finish.z' : '0.'};
          #include <begin_vertex>
          p=position;c=${mat.vertexColors ? part === 'lens' ? 'color' : 'vec4(color.rgb,1.)' : 'vec4(1.)'};n=mat3(modelMatrix)*normal;
          toEye=cameraPosition-(modelMatrix*vec4(position,1.)).xyz;
          #include <project_vertex>
          }`;
        shader.fragmentShader = `uniform vec3 diffuse,sun,emissive;
          uniform float opacity,daylight,cloud,gold,winter,roughness,stripeMode,panelKind,lampNight,glassOpacity;uniform vec2 tunnel;
          varying vec3 n,p,toEye;varying vec4 c;varying float lampy;
          void main(){vec3 normal=normalize(n),base=diffuse*c.rgb,emission=emissive+c.rgb*(smoothstep(.25,.5,lampy)*lampNight*1.6+smoothstep(.75,1.,lampy)*.9);
          bool painted=panelKind==1.;
          float clearcoat=1.-smoothstep(.25,.83,roughness),alpha=opacity*c.a;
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
          gl_FragColor=vec4(light*mix(vec3(1.),vec3(.42,.39,.34),tunnel.x)+emission,alpha);
          #include <colorspace_fragment>
          }`;
      };
      sunlitMaterial(mat, climate, false);
    });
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
    if (cabin && !this.cockpit) { this.cockpit = cabin; cabin.group.position.y = this.eyeLift; this.body.add(cabin.group); }
    const inside = !!cabin && cabin === this.cockpit;
    this.inside = inside;
    if (this.cockpit) this.cockpit.group.visible = inside;
    this.finish.inside.value = +inside;
    // 有的车顶棚没铺满，车漆又只有朝外一面，从里面会漏天：给外壳垫一层深色里子
    if (inside && !this.lining) {
      const g = new T.BufferGeometry(), paint = this.panels.paint;
      g.index = paint.geometry.index;
      g.setAttribute('position', paint.geometry.attributes.position);
      this.lining = new T.Mesh(g, new T.MeshBasicMaterial({ color: 0x0b0c0d, side: T.BackSide }));
      this.lining.position.copy(paint.position);
      this.body.add(this.lining);
    }
    if (this.lining) this.lining.visible = inside;
    // 车内只画驾驶位看得到的车身，影子仍按整车投
    for (const [part, mesh] of Object.entries(this.panels)) {
      const g = mesh.geometry, count = inside ? g.userData.inside : Infinity;
      mesh.visible = !(inside && (part === 'cabin' || part === 'glass'));
      g.setDrawRange(0, count);
      mesh.onBeforeShadow = inside ? () => g.setDrawRange(0, Infinity) : () => {};
      mesh.onAfterShadow = inside ? () => g.setDrawRange(0, count) : () => {};
    }
  }
  draw(ox, oy, dt) {
    this.cockpit?.turn(this.steer);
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
