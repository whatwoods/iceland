import { createConvoy } from './convoy.js';
import { terrainDepth } from './render/terrain-depth.js';
import { createPost } from './render/index.js';
import './compat.js';
import { cameraRange } from './world/camera-fade.js';
import { lineup } from './game/showroom.js';
import * as shellUI from './shell/index.js';
import { on } from './game/bus.js';
import { journey } from './game/journey.js';
import { animalPath, horseContacts } from './game/animal-path.js';
import { coursePoint } from './game/course.js';
import { raceWorld } from './game/race-world.js';
import { rivalSurface } from './game/rival-motion.js';
import { roadLife } from './world/road-life.js';
import { landmarks, sights } from './world/landmarks.js';
import { geothermal } from './world/geothermal.js';
import * as T from 'three';
import { forcedTier, gpuName, deviceTier, scenePixels, profiles, adaptiveTier, sceneryStep } from './quality.js';
import { project, unproject, convergence } from './world/projection.js';
import { Geography } from './world/data.js';
import { Jobs, foreground, pumpJobs, travelBudget } from './world/jobs.js';
import { Roads } from './world/roads.js';
import { Ground } from './world/ground.js';
import { landscape, atmosphere, clipmapGeometry } from './world/landscape.js';
import { pavement } from './world/pavement.js';
import { carGeometry, loadCar } from './fleet.js';
import { loadCockpit } from './cockpit.js';
import { climate } from './world/climate.js';
import { createSunlight } from './world/sunlight.js';
import { tunnelLighting } from './world/road-tunnel.js';
import { photoTextures } from './world/photo-textures.js';
import { surfaceField } from './world/surface-field.js';
import { nearGround } from './world/near-ground.js';
import { icebergs } from './world/ice.js';
import { gpuSamples } from './world/gpu-samples.js';
import { perfPanel } from './ui/perf.js';
import { alignShadow, townShadow } from './world/town-shadow.js';
import { carReflection } from './world/car-reflection.js';
import { rearMirror } from './world/rear-mirror.js';
import { carHorizon } from './world/car-horizon.js';
import { fordUniforms } from './world/ford.js';
import { waterMirror } from './world/water-mirror.js';
import { precipitation } from './world/precipitation.js';
import { createSkid } from './gt/skid.js';
import { roadCars } from './world/road-cars.js';
import { wetMirror } from './world/wet-mirror.js';
import { Vehicle } from './vehicle.js';
import { STEP } from './drive/motion.js';
import { controls, menuController } from './input/drive-input.js';
import { nearestInDirection } from './core/kit/gamepad.js';
import { createHapticOutput } from './core/kit/haptics.js';
import { createVehicleHaptics } from './core/index.js';
import { hapticSurface } from './drive/surfaces.js';
import { boom, chaseView } from './view/chase.js';
import { surfaces } from './world/classes.js';

import manifest from './generated/manifest.js';
import graph from './generated/roads.js';
import events from './generated/events.js';

import { cars, carId } from './drivetrain.js';
import { objects, nearBuildings, buildingHit } from './world/objects.js';
import { wake } from './world/wake.js';
import { snapRoad, trip, follow, aheadOnRoute } from './world/navigation.js';
import { regionName } from './shell/home.js';
import { airport, itinerary } from './world/itineraries.js';
import { pilot } from './world/pilot.js';
import { drivingUI, loadingScreen } from './ui.js';
import { tripMedals, tripRoute, settleTrip } from './game/trips.js';
import { target } from './world/advice.js';
import { cloudMist } from './game/elite.js';
import { clock } from './shell/kit.js';
import { paintAccent, theme } from './ui/theme.js';
import { onScreen, screen as device, watchScreen } from './ui/screen.js';
import { bigTitle, homeTitle } from './view/title.js';
import { around, director, gridShots } from './view/director.js';
import { rewinder } from './game/rewind.js';
import { firstOpening, opening } from './game/opening.js';
import { roam } from './game/roam.js';
import { roamWorld } from './game/roam-world.js';
import { roamChip } from './game/roam-ui.js';
import { finaleRun } from './game/finale.js';
import { thisWeek } from './game/week.js';
import { marks, stamp, stamped } from './game/career.js';
import { flushSave, initStore, trustSave, writeSave, validate, fresh } from './store.js';
import { around as spread, fresh as freshSettings, keyOf } from './settings.js';
import { keyText } from './shell/settings.js';
import { buzz, initHost, keepScreen } from './host.js';
import { surroundings, roadContact } from './audio/field.js';
import { createAudio } from './audio/index.js';
import { prepareOutput } from './audio/out.js';
import { updateLamps } from './world/lamps.js';
import { nightLights } from './world/night-lights.js';
const params = new URLSearchParams(location.search);
const online = import.meta.env.VITE_CONVOY === '1';
if (online && !params.has('opening')) params.set('home', '');
const timings = {},
  jobs = new Jobs();
const loading = document.querySelector('#loading'),
  canvas = document.querySelector('canvas'),
  output = document.querySelector('output');
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const spawn = [...airport, 90];
const rad = Math.PI / 180;
watchScreen();
async function startGame() {
  const drawProgress = loadingScreen(manifest);
  if (!window.WebGL2RenderingContext) throw Error('此设备无法使用 WebGL 2');
  initHost();
  const edgeCount = graph.edges.length;
  const stored = await initStore(edgeCount);
  let firstScene = firstOpening(stored, params);
  let settings = stored.settings,
    id = firstScene?.car || carId(params.get('car') || stored.car);
  let visited = Uint8Array.from(atob(stored.visited), (s) => s.charCodeAt(0));
  await frame();
  const geo = new Geography(manifest, jobs),
    roads = new Roads();
  let boot = true,
    transferring = false;
  pumpJobs(jobs, () => boot, () => transferring);
  const at = params.has('at') ? params.get('at').split(',').map(Number) : stored.at;
  const requested = forcedTier(params.get('quality')) || settings.quality;
  const renderAt = performance.now();
  // 抗锯齿在后处理里做，画布自己不开多重采样。
  const antialias = false;
  const context = canvas.getContext('webgl2', { antialias, alpha: false, powerPreference: 'high-performance' });
  if (!context) throw Error('此设备无法使用 WebGL 2');
  const renderer = new T.WebGLRenderer({
    context,
    canvas,
    antialias,
    alpha: false,
    powerPreference: 'high-performance',
  });
  timings.contextMs = performance.now() - renderAt;
  const gpu = gpuSamples(renderer.getContext()),
    adaptive = adaptiveTier();
  const chip = gpuName(context), deviceProfile = deviceTier(chip);
  let profile = requested === 'auto' ? deviceProfile : requested;
  const focus = profile === 'low' && !params.has('event')
    ? firstScene?.focus || project(...(at?.length === 3 && at.every(Number.isFinite) ? at : spawn)) : null;
  async function initialModel() {
    const assemble = async () => jobs.add(carGeometry(await loadCar(id)), foreground, 'car');
    if (!firstScene) return assemble();
    try {
      return await assemble();
    } catch {
      // 借车读取失败时仍能进机场。开场流程会再试一次，失败后直接交车。
      firstScene = null;
      id = stored.car;
      return assemble();
    }
  }
  const uploads = [];
  const assetsAt = timings.assetsStartMs = performance.now();
  const [, , model, field, photos, coarseGeometry, terrainGeometry] = await Promise.all([
    geo.start((p) => {
      drawProgress(0.05 + 0.78 * p);
    }, focus),
    jobs.add(roads.build(graph, events.events), 0, 'roads'),
    initialModel(),
    jobs.add(surfaceField(), 0, 'surfaceField'),
    photoTextures(jobs, renderer, resolve => uploads.push(resolve)),
    jobs.add(clipmapGeometry(12), 0, 'terrainLow'),
    jobs.add(clipmapGeometry(), 0, 'terrain'),
  ]);
  graph.nodes = null;
  graph.edges = null;
  const resources = performance
    .getEntriesByType('resource')
    .filter((r) => r.name.includes('/data/') && r.responseEnd > 0);
  let lastEnd = 0,
    activeMs = 0;
  for (const r of resources.sort((a, b) => a.startTime - b.startTime)) {
    activeMs += Math.max(0, r.responseEnd - Math.max(r.startTime, lastEnd));
    lastEnd = Math.max(lastEnd, r.responseEnd);
  }
  timings.downloadMs = activeMs;
  drawProgress(0.87);
  timings.coreReadyMs = performance.now() - assetsAt;
  timings.decodeMs = jobs.totals.pixels;
  timings.bootGenerationPeakMs = jobs.peak;
  timings.bootSlices = { ...jobs.slowest };
  timings.coreWorkMs = { ...jobs.totals };
  timings.queueAndIoMs = timings.coreReadyMs - Object.values(jobs.totals).reduce((sum, v) => sum + v, 0);
  const sharpness = () => Math.min(1.5, devicePixelRatio) * profiles[profile].scale * { low: 0.75, normal: 1, high: 1.25 }[settings.sharp];
  renderer.setPixelRatio(sharpness());
  renderer.outputColorSpace = T.SRGBColorSpace;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(61, 1, 0.22, 62000);
  // 场景根始终是单位矩阵。车漆、后视镜、水面和主画面共用这一帧的世界变换。
  scene.matrixWorldAutoUpdate = false;
  scene.matrixAutoUpdate = false;
  scene.fog = new T.FogExp2(0x9daeb9, 0.000045);
  const sun = new T.Vector3(),
    light = new T.DirectionalLight(0xffe0ae, 2.1);
  const ambient = new T.HemisphereLight();
  // 湿路和后视镜里的车身共用主视角的日光和环境光。
  for (const layer of [2, 4, 6]) {
    light.layers.enable(layer);
    ambient.layers.enable(layer);
  }
  scene.add(light, light.target, ambient);
  renderer.shadowMap.enabled = profile !== 'low';
  renderer.shadowMap.type = T.BasicShadowMap;
  renderer.shadowMap.autoUpdate = false;
  light.castShadow = true;
  Object.assign(light.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 0.25, far: 200 });
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.mapSize.set(768, 768);
  // 在约 9 厘米的近景阴影像素上，避免斜屋面采到自身的深度。
  light.shadow.normalBias = .055;
  light.shadow.bias = -.00008;
  const env = climate(field, sun, light, ambient);
  const post = createPost(renderer);
  const postTier = (tier) => ({
    on: tier !== 'low' && post.supported, taa: tier === 'high',
    samples: tier === 'high' ? 0 : 4, bloom: tier === 'high' ? 5 : 4,
    pixels: scenePixels(chip, settings.sharp, adaptive.limited),
  });
  post.setTier(postTier(profile));
  const sunlight = createSunlight(renderer, geo, env);
  Object.assign(env.u, photos.u);
  const { setTime, setSeason, setWeather } = env;
  const fixedClock = params.has('still') && params.has('at');
  setSeason(params.get('season') || 'summer');
  if (params.has('weather')) setWeather(params.get('weather'));
  setTime(params.has('t') ? Number(params.get('t')) : 20.5);
  const ground = new Ground(geo, roads, jobs);
  const horizon = carHorizon(geo);
  env.u.carHorizon = { value: horizon.tex };
  const ford = fordUniforms(ground);
  Object.assign(env.u, ford.u);
  const markCars = roadCars(env.u);
  const sceneryLevel = env.u.sceneryLevel = { value: profiles[profile].detail };
  Object.assign(env.u, { roadMirror: { value: null }, roadMatrix: { value: new T.Matrix4() }, roadPlane: { value: new T.Vector4(0, 1, 0, 0) }, roadMirrorOn: { value: 0 } });
  const land = landscape(scene, geo, ground, env, terrainGeometry, renderer.extensions.has('WEBGL_multi_draw'), renderer),
    road = pavement(scene, ground, jobs, env);
  // 车身和街景先写深度，被它们挡住的路面无需计算车辙和倒影。地形在第 8 层。
  road.mesh.renderOrder = 7;
  // 只有低视点座舱和涉水区的遮挡收益抵得上重画网格。
  let depthWarm = false;
  terrainDepth(land.mesh, camera, () => {
    if (profile === 'low') return false;
    // 和河槽一起预热均衡档的 MSAA 深度管线。
    if (profile === 'mid' && !depthWarm) { depthWarm = true; return true; }
    const p = ford.u.fordCenter.value;
    return (profile === 'high' && mode === 'cockpit') || (camera.position.x - p.x) ** 2 + (camera.position.z - p.y) ** 2 <= 52 ** 2;
  });
  land.lowDetail(profile === 'low');
  atmosphere(scene, env);
  const life = roadLife(scene, ground, env, jobs);
  const sites = landmarks(scene, geo, env, jobs, ground, land.uniforms);
  const scenery = objects(scene, ground, jobs, env),
    particles = wake(scene, env);
  const detail = nearGround(scene, ground, env, jobs),
    bergs = icebergs(scene, ground, env),
    steam = geothermal(scene, ground, env);
  const rearGlass = rearMirror(renderer, scene, land, coarseGeometry);
  const wetRoad = wetMirror(renderer, scene, env.u, land.uniforms, road.mesh);
  const mirror = waterMirror(renderer, scene, land, geo),
    weatherParticles = precipitation(scene, env);
  const lights = nightLights(scene, env, scenery.lamps), tunnelLight = tunnelLighting(env, light, ambient);
  const villageShadow = townShadow(renderer, scene, scenery, env.u);
  const reflections = carReflection(renderer, scene, [land.mesh, land.patch, road.mesh, scenery.root, light, ambient]);
  Object.assign(env.u, reflections.uniforms);
  const skid = createSkid(env.u);
  scene.add(skid.marks);
  const film = director(ground, (x, y) => [nearBuildings(x, y), landmarkPosts(x, y)]), title = bigTitle(scene), rewind = rewinder();
  // 冲线后的慢镜头还剩几秒；传送完要放的镜头；正在放的开场。
  let finale = 0, waiting = null, intro = null;
  const curtain = {
    el: document.querySelector('#wipe'),
    timer: 0,
    show(text = '') {
      clearTimeout(this.timer);
      // 换场的地名别被中途的传送清掉。
      if (text || !this.held) this.el.querySelector('b').textContent = text;
      if (this.el.hidden || this.el.classList.contains('out')) {
        this.el.className = '';
        this.el.hidden = false;
      }
    },
    hide() {
      if (this.el.hidden || this.held) return;
      this.el.classList.add('out');
      clearTimeout(this.timer);
      this.timer = setTimeout(() => (this.el.hidden = true), 620);
    },
  };
  function endFilm(seconds = 0.9) {
    if (['hood', 'cockpit'].includes(settings.camera)) film.stop();
    else film.release(camera, seconds);
    view(settings.camera);
    snap = false;
  }
  const effects = {
    shadows: true,
    reflection: true,
    groundCover: true,
    precipitation: true,
    cloudShadows: true,
  };
  let convoy, game, roadside = null, drawRoam = null;
  let drawRace = profile === 'low' ? null : raceWorld(scene, ground, jobs, env, life.animals, post);
  let car = new Vehicle(ground, model, id, env);
  car.setLowDetail(profile === 'low');
  car.settings = settings;
  car.customize(stored.progress.setup[id]);
  let nav = null,
    tripRun = null,
    homeCam = false,
    homeBearing = 0,
    homeArc = null,
    drive = null,
    ui,
    audio,
    routeRequest = 0;
  const sound = { mode: 'menu', surf: 0, stream: 0, fall: 0 };
  let gyro = 0,
    gyroActive = false,
    gyroAt = 0;
  const tiltReading = (e) => {
    const a = window.screen.orientation?.angle ?? window.orientation ?? 90,
      v = a === 270 || a === -90 ? -(e.beta || 0) : e.beta || 0;
    gyro = Math.max(-1, Math.min(1, (v / 30) * spread(settings.tiltSpeed, 0.5, 2)));
  };
  function gyroChange({ z }) {
    const now = performance.now(),
      dt = Math.min(0.25, (now - gyroAt) / 1000);
    gyroAt = now;
    gyro = Math.max(-1, Math.min(1, gyro * Math.exp(-dt * 0.08) - z * dt * 1.9 * spread(settings.tiltSpeed, 0.5, 2)));
  }
  function tiltControl() {
    const mt = window.xhs?.miniTool,
      on = settings.tilt;
    if (on === gyroActive) return;
    gyroActive = on;
    gyro = 0;
    gyroAt = performance.now();
    if (mt?.startGyroscope) {
      if (on) {
        mt.onGyroscopeChange(gyroChange);
        mt.startGyroscope({ interval: 'ui' }).catch(() => {});
      } else {
        mt.offGyroscopeChange?.(gyroChange);
        mt.stopGyroscope().catch(() => {});
      }
    } else if (on) addEventListener('deviceorientation', tiltReading);
    else removeEventListener('deviceorientation', tiltReading);
  }
  function attachCar() {
    car.body.traverse(o => o.layers.enable(4));
    post.carBox(car);
    post.reset();
    scene.add(car.body);
  }
  attachCar();
  const input = controls(canvas, { engage, settings: () => settings, driving: () => ui?.screen === 'drive' && !transferring && !postcardSession && !modal(), act: (name) => press[name]() }),
    cam = input.state,
    chase = chaseView(ground, (x, y) => [nearBuildings(x, y), landmarkPosts(x, y)]),
    herdCenter = {};
  let ox = 0,
    oy = 0,
    snap = true,
    mode = settings.camera,
    alt = 600,
    viewHeading = 270,
    photoDistance = 6,
    photoPitch = -5,
    photoLat = 0,
    photoFov = 61,
    driveFov = 61,
    auto = params.has('auto');
  let generateMs = 0,
    generatePeak = 0;
  let restingFrames = 0;
  let previous = 0,
    dtMs = 0,
    frameCount = 0,
    debugAt = 0,
    accumulator = 0,
    misses = 0,
    aheadMisses = 0,
    routeMaxError = 0;
  let playRate = 1,
    teleportAt = 0,
    readyMs = null;
  let postcardSession = false,
    postcardCamera = null,
    postcardSave = null;
  function teleport(lat, lon, heading = 90) {
    if (![lat, lon, heading].every(Number.isFinite) || Math.abs(lat) >= 90 || Math.abs(lon) > 180)
      throw Error('坐标必须为有限数');
    const [x, y] = project(lat, lon);
    if (!boot) {
      transferring = true;
      ui?.clearSign();
      curtain.show();
      drawProgress(0.12);
      input.reset();
    }
    game?.resetPosition();
    clearRewind();
    life.clear();
    geo.stream(x, y);
    car.reset(x, y, (heading - convergence(lon)) * rad);
    post.reset();
    snap = true;
    accumulator = 0;
    teleportAt = performance.now();
    readyMs = null;
  }
  // 舱内要的座舱文件用到才下载；没到之前先用车头镜头。
  let seat = null;
  async function sitInside() {
    const owner = car;
    if (mode !== 'cockpit') {
      owner.setInside(null);
      return;
    }
    if (!owner.cabin) {
      if (seat === owner) return;
      seat = owner;
      try {
        const cabin = await loadCockpit(owner.id, jobs, env);
        if (car !== owner) return cabin.dispose();
        cabin.group.traverse((o) => o.layers.enable(4));
        owner.cabin = cabin;
      } catch (error) {
        console.error(error);
        return;
      } finally {
        if (seat === owner) seat = null;
      }
    }
    if (mode !== 'cockpit') return;
    post.reset();
    owner.setInside(owner.cabin);
    owner.cabin.turn(owner.steer, owner.core, owner.speed);
    owner.body.visible = snap = true;
  }
  function view(v = 'chase', h = 600, bearing = 270, distance = 6, pitch = -5, lateral = 0) {
    if (mode !== v) post.reset();
    mode = v;
    alt = h;
    viewHeading = bearing;
    photoDistance = distance;
    photoPitch = pitch;
    photoLat = lateral;
    snap = true;
    land.uniforms.debugMap.value = v === 'surface';
    car.body.visible = ['chase', 'near'].includes(v) || (v === 'photo' && distance > 0);
    sitInside();
    scenery.root.visible = v !== 'surface';
    road.mesh.visible = v !== 'surface';
  }
  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    post.resize();
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    snap = true;
  }
  resize();
  addEventListener('resize', resize);
  function place(hit, dir = 1) {
    const ll = unproject(hit.x, hit.y);
    teleport(...ll, Math.atan2(hit.s.dx * dir, hit.s.dy * dir) / rad + convergence(ll[1]));
  }
  function putOpening(x, y, heading) {
    const [lat, lon] = unproject(x, y);
    teleport(lat, lon, heading / rad + convergence(lon));
  }
  if (firstScene) putOpening(...firstScene.point(roads));
  else if (at?.length === 3 && at.every(Number.isFinite)) teleport(...at);
  else place(snapRoad(roads, ...project(...airport)));
  view(mode);
  let litCars = [];
  function updateView(dt, simulatedTime = 0, wheelTime = 0, raceOffset = 0) {
    const nx = Math.round(car.x / 1024) * 1024,
      ny = Math.round(car.y / 1024) * 1024;
    camera.position.x += ox - nx;
    camera.position.z += ny - oy;
    if (ox !== nx || oy !== ny) {
      light.target.position.x += ox - nx;
      light.target.position.z += ny - oy;
      skid.shift(ox - nx, ny - oy);
      post.shift(ox - nx, ny - oy);
      film.shift(ox - nx, ny - oy);
    }
    ox = nx;
    oy = ny;
    if (!dt || transferring) env.update(0, car.x, car.y);
    const x = car.x - ox,
      z = oy - car.y;
    car.odometer(game?.progress.km || 0);
    car.draw(ox, oy, wheelTime);
    const tier = profiles[profile].detail;
    env.u.detailLevel.value = tier;
    land.update(car.x, car.y, ox, oy, car.heading);
    gpu.trace?.('terrain');
    const roadStart = performance.now();
    road.update(car.x, car.y, ox, oy, car.h, car.heading, car.wheels[0], car.body.visible || mode === 'hood' || mode === 'cockpit', car.speed, car);
    gpu.trace?.('road');
    sceneryLevel.value = boot || transferring || settings.quality !== 'auto' ? tier
      : sceneryStep(sceneryLevel.value, tier, Math.min(.075,dt));
    scenery.update(car.x, car.y, ox, oy, tier);
    gpu.trace?.('town');
    generateMs += performance.now() - roadStart;
    const active = mode !== 'surface';
    scene.fog.density = env.u.mist.value * 0.83;
    scene.fog.color.setRGB(
      0.34 * env.u.daylight.value + 0.008,
      0.4 * env.u.daylight.value + 0.014,
      0.46 * env.u.daylight.value + 0.023,
    );
    env.u.movingClouds.value = +effects.cloudShadows;
    detail.update(car.x, car.y, ox, oy, tier, active, effects.groundCover, boot || transferring || (fixedClock && !auto && Math.abs(car.speed) < .01));
    gpu.trace?.('cover');
    life.render(car, ox, oy, postcardSession ? 0 : dt, tier, active, env.season(), 0);

    gpu.trace?.('traffic');
    // 交车前让附近地标进入场景，避免起步时才上传图集、编译建筑和海蚀柱。
    sites.update(car.x, car.y, ox, oy, tier, active);
    bergs(car.x, car.y, ox, oy, active, boot || transferring ? 0 : Math.min(.075, dt));
    steam(car.x, car.y, ox, oy, active);
    gpu.trace?.('sites');
    const wet = car.water > 0.025;
    car.finish.wetBody.value = wet
      ? 1
      : Math.max(env.u.rain.value * 0.67, car.finish.wetBody.value - dt * 0.015);
    const soil = car.surface === 1 ? 0.009 : car.surface === 2 ? 0.014 : 0;
    car.finish.dirt.value = T.MathUtils.clamp(
      car.finish.dirt.value +
        dt *
          (soil * Math.min(1, Math.abs(car.speed) * 0.09) +
            (wet && car.surface === 1 && ground.geo.type(car.x, car.y) !== 1 ? 0.02 : 0) -
            env.u.rain.value * 0.027 -
            (wet && (car.surface !== 1 || ground.geo.type(car.x, car.y) === 1) ? 0.14 : 0)),
      0,
      1,
    );
    ford.update(car, ox, oy);
    horizon.update(car.x, car.y, car.h);
    skid.update(car, ox, oy, simulatedTime, active, tier, snap);
    convoy?.draw(ox, oy, dt, tier);
    const others = nearCars(raceOffset);
    // 队友只参与可见车辆的灯光和接地，不进入本地交通及物理模拟。
    litCars = convoy?.visibleCars.length ? others.concat(convoy.visibleCars) : others;
    const dir = env.u.keyDir.value;
    alignShadow(light.target.position, car.body.position, dir, light.shadow.camera, light.shadow.mapSize.x);
    light.position.copy(light.target.position).addScaledVector(dir, 90);
    updateLamps(env.u, car, highBeam(litCars, dt));
    env.u.nearShadow.value = +(active && tier > 0 && effects.shadows && env.u.keyDir.value.y > 0);
    env.u.shadowDepth.value = light.shadow.map?.depthTexture || null;
    lights(car, litCars, ox, oy, tier, active);
    tunnelLight(car, ox, oy);

    // 暂停和切换面板期间不推进开赛、冲线镜头。
    const filmTime = ui?.screen === 'drive' ? dt : 0;
    const cinema = film.frame(camera, ox, oy, filmTime);
    if (cinema) {
      car.body.visible = true;
      if (car.inside) car.setInside(null);
      if (film.cut) { snap = true; post.reset(); }
    } else if (mode === 'surface') {
      camera.up.set(0, 0, -1);
      camera.position.set(x, car.h + alt, z);
      camera.lookAt(x, car.h, z);
    } else if (mode === 'photo') {
      const bearing = (viewHeading - convergence(unproject(car.x, car.y)[1])) * rad;
      const dx = Math.sin(bearing),
        dz = -Math.cos(bearing);
      camera.up.set(0, 1, 0);
      camera.position.set(
        x - dx * photoDistance + dz * photoLat,
        car.h + alt,
        z - dz * photoDistance - dx * photoLat,
      );
      camera.lookAt(
        camera.position.x + dx * 20,
        camera.position.y + Math.tan(photoPitch * rad) * 20,
        camera.position.z + dz * 20,
      );
    } else if (mode === 'overview') {
      camera.up.set(0, 1, 0);
      camera.position.set(x, car.h + alt, z);
      camera.lookAt(
        x + Math.sin(viewHeading * rad) * alt * 3,
        car.h + alt * 0.04,
        z - Math.cos(viewHeading * rad) * alt * 3,
      );
    } else {
      const race = game?.race, special = race?.event.special;
      let turn = 0;
      if (special === 'horses') {
        const q = animalPath(race.course, race.rival + race.coastTime * race.horseSpeed - 7, 23, 24, herdCenter);
        const target = Math.atan2(q.x - car.x, q.y - car.y);
        turn = Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(target - car.heading), Math.cos(target - car.heading))));
      }
      driveFov = film.blend(camera, chase.update(camera, car, ox, oy, filmTime, {
        mode: mode === 'cockpit' && !car.inside ? 'hood' : mode, snap, turn, look: cam.orbit, tilt: cam.tilt, rear: cam.rear,
        route: race?.course || nav, rewind: rewind.on,
        count: race?.phase === 'countdown', high: !!race?.ai.length, wide: (settings.fov - 0.5) * 24, far: spread(settings.cameraFar, 0.8, 1.35), shake: settings.shake, fov: special === 'plane' ? 14 : 0,
        aim: special === 'plane' ? 11 * Math.min(.55, 28 / Math.max(20, race.rival - race.course.progress + 9)) : 0,
      }), filmTime);
    }
    const fov = postcardCamera
      ? (2 * Math.atan(36 / (2 * postcardCamera.focal_mm * (720 / 405)))) / rad
      : cinema || (mode === 'photo' ? photoFov : driveFov);
    if (Math.abs(camera.fov - fov) > 0.1) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    if (car.animalKick && !rewind.on && mode==='chase' && !film.on)
      camera.rotateX(.038*settings.shake*car.animalKick*Math.sin(42*car.animalKick));
    title.update(camera, car, ox, oy, dt);
    cameraRange.value = cinema || ['near','chase'].includes(mode) ? Math.max(3,Math.hypot(camera.position.x-x,camera.position.z-z)-1.5) : mode === 'hood' || mode === 'cockpit' ? 2 : 0;
    if (!drawRace && (game?.race || game?.beacon)) drawRace = raceWorld(scene, ground, jobs, env, life.animals, post);
    rivalShadow = drawRace?.(game?.race, car, ox, oy, game?.beacon, camera, others, raceOffset);
    if (roadside?.scene || drawRoam) (drawRoam ||= roamWorld(scene, ground, jobs, env, renderer, life.animals))(roadside.scene, car, ox, oy, dt, camera, active);
    animalShadow = life.animals.finish(camera);
    particles(car, others, ox, oy, simulatedTime, active, tier, snap, life.animals.nearby);
    weatherParticles(camera, car, tier, active && effects.precipitation, ox, oy, dt, snap);
    if (snap || !env.u.nearShadow.value) shadowRevision = -1;
    snap = false;
  }
  function streetReflection() {
    return profile === 'high' && effects.reflection && (car.body.visible ||
      (mode === 'photo' && alt < 32 && scenery.hasBuildings));
  }
  const shadowAt = new T.Vector3(), shadowDir = new T.Vector3(), shadowView = new T.Quaternion();
  let shadowRevision = -1, shadowMoving = false, hadAnimal = false, animalShadow = false, rivalShadow = false;
  function updateSunlight(phase = 0) {
    scene.updateMatrixWorld();
    // 玩家车影单独跟车。其余近影只在静态路段短暂复用，最后一个动态物体离开也要清图。
    const moving = !!(rivalShadow || roadside?.scene || convoy?.visibleCars.length);
    const dir = env.u.keyDir.value;
    renderer.shadowMap.needsUpdate = !!env.u.nearShadow.value && (moving || shadowMoving ||
      shadowRevision !== scenery.revision || animalShadow !== hadAnimal ||
      ((animalShadow || scenery.hasWoodland) && (phase % 2 === (env.u.roadMirrorOn.value ? 1 : 0) || dtMs > 25)) ||
      shadowAt.distanceToSquared(car.body.position) > 2.25 || shadowDir.distanceToSquared(dir) > .000001 ||
      Math.abs(shadowView.dot(camera.quaternion)) < .9998);
    if (renderer.shadowMap.needsUpdate) {
      shadowRevision = scenery.revision;
      shadowMoving = moving;
      hadAnimal = animalShadow;
      shadowAt.copy(car.body.position);
      shadowDir.copy(dir);
      shadowView.copy(camera.quaternion);
    }
    sunlight.update(car.x, car.y, ox, oy);
    villageShadow(car, ox, oy, profile === 'high' && effects.shadows && mode !== 'surface');
  }
  // 周围的车：平时是车流，赛事里是对手，字段一样。
  const rivals = [];
  function nearCars(offset) {
    const race = game?.race;
    if (!race) return roadside?.scene?.actors.length ? life.list().concat(roadside.scene.actors.filter(a => a.cover !== 0)) : life.list();
    let n = 0;
    for (const d of race.ai) {
      const p = race.rivalView(d, ground.roads, offset);
      if (!p) continue;
      const at = (rivals[n++] ||= { type: 0 });
      Object.assign(at, {
        x: p.x, y: p.y, ux: p.ux, uy: p.uy, speed: d.speed, brake: d.brake || 0, fade: p.fade,
        model: d.model, index: d.index, width: d.pose.bounds.width * 2, length: d.pose.bounds.length * 2,
      });
      if (offset != null) {
        // 套圈和发卡弯用车身之间的直线距离，里程差可能很大。
        at.distance = Math.hypot(p.x - car.x, p.y - car.y);
        rivalSurface(race, p, ground, at.distance < 1200);
        at.h = p.h;
        at.pitch = -p.pitch;
      }
    }
    rivals.length = n;
    return rivals;
  }
  // 夜里 45 km/h 以上、前方没有车时自动开远光。
  let farBeam = false, highLevel = 0;
  function highBeam(others, dt) {
    const sn = Math.sin(car.heading), cs = Math.cos(car.heading);
    const clear = others.every((c) => {
      if ((c.cover ?? c.fade ?? 1) <= 0) return true;
      const dx = c.x - car.x, dy = c.y - car.y, d = Math.hypot(dx, dy);
      return d > 260 || dx * sn + dy * cs < d * .8;
    });
    farBeam = clear && Math.abs(car.speed) > (farBeam ? 10 : 12.5);
    // 会车时迅速收光，驶离后稍慢恢复。反复掠过探测边界时从当前亮度接续。
    highLevel = !dt || transferring ? +farBeam
      : Math.min(1, Math.max(0, highLevel + dt * (farBeam ? 3.6 : -7.2)));
    return highLevel * highLevel * (3 - 2 * highLevel);
  }
  let reflectionFrame = 0, waterDue = false;
  const wetAt = new T.Vector3(Infinity, 0, 0), wetView = new T.Quaternion();
  let wetNext = 0;
  function wetPass(refresh, now) {
    const show = car.body.visible;
    markCars(car, litCars, ox, oy, camera.position, show || mode === 'hood' || mode === 'cockpit');
    const hit = car.hit, on = effects.reflection && profile !== 'low' && hit && env.u.wetness.value > .12 && env.u.winter.value < .5 && car.surface < 2 && !hit.s.edge.attr[5];
    // 镜像矩阵随纹理保存。低速直行复用，急转、换镜头和纵坡变化立即刷新。
    refresh = transferring || !env.u.roadMirrorOn.value || (refresh && now >= wetNext) ||
      wetAt.distanceToSquared(camera.position) > 1.44 || Math.abs(wetView.dot(camera.quaternion)) < .99995;
    if (on && refresh) {
      wetNext = now + 28;
      wetAt.copy(camera.position);
      wetView.copy(camera.quaternion);
    }
    let slope = 0, tx = 0, tz = -1, h = car.h;
    if (on) {
      const s = hit.s, dt = Math.min(.5, 6 / s.len), a = Math.max(0, hit.t - dt), b = Math.min(1, hit.t + dt);
      slope = (ground.roadHeight(s, b) - ground.roadHeight(s, a)) / Math.max(.1, (b - a) * s.len);
      tx = s.dx / s.len; tz = -s.dy / s.len; h = ground.roadHeight(s, hit.t) + .04;
    }
    wetRoad(camera, { h, tx, tz, slope }, car.x - ox, oy - car.y, on, profile === 'high' ? 720 : 420, refresh);
  }
  function terrainGrid(coarse) {
    land.mesh.geometry = coarse ? coarseGeometry : terrainGeometry;
    land.uniforms.ringHalf.value = coarse ? 12 : 32;
  }
  function renderWorld(still = 0) {
    terrainGrid(profile === 'low');
    detail.cull(camera);
    gpu.trace?.('cull');
    post.render(scene, camera, car.body, { dt: Math.min(.1, dtMs / 1000), time: performance.now() / 1000, daylight: env.u.daylight.value, still, sun,
      sunlight: 1 - T.MathUtils.smoothstep(env.u.cloud.value, .45, .95),
      photo: mode === 'photo' && settings.sharp !== 'high',
      shutter: mode === 'photo' ? 0 : .13 * settings.shake * T.MathUtils.smoothstep(Math.abs(car.speed), 12, 33) });
  }
  function stats() {
    const [lat, lon] = unproject(car.x, car.y),
      q = roads.nearest(car.x, car.y, 12);
    const onRoad = q && q.d <= q.s.half + 0.8 ? q : null;
    const info = renderer.info;
    return {
      traffic: { ...life.metrics },
      frames: frameCount,
      frameMs: dtMs,
      drawCalls: post.info.calls,
      sceneSize: [post.target?.width ?? canvas.width, post.target?.height ?? canvas.height],
      triangles: post.info.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      photoSize: photos.u.photoGround.value.image.width,
      cloudSize: photos.u.cloudPhoto.value.image.width,
      roadHD: photos.u.roadHD.value,
      texturesReady: photos.loaded === profile,
      atlasSliceMs: jobs.slowest.atlas || 0,
      programs: info.programs.length,
      environment: env.read(),
      heapBytes: performance.memory ? performance.memory.usedJSHeapSize : null,
      lat,
      lon,
      east: car.x,
      north: car.y,
      altitude: car.h,
      heading: (((car.heading / rad + convergence(lon)) % 360) + 360) % 360,
      ref: onRoad ? onRoad.s.edge.attr[0] : null,
      surface: onRoad ? (onRoad.s.edge.attr[2] ? '砂石' : '柏油') : surfaces[geo.type(car.x, car.y)],
      pendingTiles: geo.pending.size,
      failedTiles: Array.from(geo.failed.values()),
      verifiedPNGs: geo.verified,
      pngFallbacks: geo.fallback,
      generationMs: generateMs,
      generationPeakMs: generatePeak,
      km: car.km,
      speedKmh: car.speed * 3.6,
      air: car.air,
      minBodyClearance: car.minimumClearance,
      missingDetailFrames: misses,
      missingAheadFrames: aheadMisses,
      maxRoadOffset: routeMaxError,
      teleportReadyMs: readyMs,
      quality: profile,
      simulationRate: playRate,
      car: id,
      waterDepth: car.water,
      splashes: car.splashes,
      recoveries: car.recoveries,
      collisions: car.collisions,
      righted: car.righted,
      routeKm: nav ? nav.progress / 1000 : null,
      routeRemainingKm: nav ? (nav.length - nav.progress) / 1000 : null,
      ui: ui?.screen,
      timings: { ...timings },
    };
  }
  // 拍照模式：相机绕车取景，快门按当前画面尺寸出图
  let photoBack = null;
  let photoClimate = null;
  const photoCam = {
    enter() {
      photoBack = [mode, alt, viewHeading, photoDistance, photoPitch, photoLat];
      photoClimate = env.checkpoint();
      return car.heading / rad + convergence(unproject(car.x, car.y)[1]);
    },
    get hour() { return env.hour(); },
    setHour: setTime,
    aim(bearing, distance, height, focal = 24, side = 0) {
      // 焦段越长退得越远，车在画面里一样大。
      photoFov = 2 * Math.atan(12 / focal) / rad;
      const b = (bearing - convergence(unproject(car.x, car.y)[1])) * rad, want = distance * focal / 24;
      const free = boom(car.x, car.y, car.x - Math.sin(b) * want, car.y - Math.cos(b) * want, nearBuildings(car.x, car.y), landmarkPosts(car.x, car.y));
      const far = free < 1 ? Math.max(2.5, want * free - .4) : want, lift = height * Math.min(3, focal / 24);
      view('photo', lift, bearing, far, -Math.atan2(lift - 0.9, far) / rad, side);
    },
    // 出图另开大画布，和屏幕大小、画质档无关。
    capture() {
      audio?.chime('shutter');
      const dpr = renderer.getPixelRatio(), aspect = camera.aspect, wide = Math.min(renderer.capabilities.maxTextureSize, profile === 'low' ? 1600 : 1920);
      try {
        renderer.setPixelRatio(1);
        renderer.setSize(wide, Math.round(wide * 9 / 16), false);
        post.resize(true);
        camera.aspect = 16 / 9;
        camera.updateProjectionMatrix();
        updateSunlight();
        mirror(camera, car.x, car.y, profile === 'high' && effects.reflection, true);
        renderWorld(12);
        return canvas.toDataURL('image/jpeg', 0.95);
      } finally {
        camera.aspect = aspect;
        renderer.setPixelRatio(dpr);
        resize();
      }
    },
    exit() {
      photoClimate?.();
      photoClimate = null;
      if (photoBack) view(...photoBack);
      photoBack = null;
    },
  };
  async function shot(name, album = false, width=720, samples=12) {
    if (
      !/^[a-z0-9_-]+$/.test(name) ||
      (import.meta.env.DEV && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname))
    )
      throw Error('仅本地测量服务支持存图');
    const dpr = renderer.getPixelRatio(), aspect = camera.aspect;
    let jpg;
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(width, Math.round(width*9/16), false);
      post.resize(true);
      camera.aspect = 16 / 9;
      camera.updateProjectionMatrix();
      updateSunlight();
      mirror(camera, car.x, car.y, profile === 'high' && effects.reflection && mode !== 'surface', true);
      renderWorld(samples);
      jpg=canvas.toDataURL('image/jpeg', .94);
      if (!jpg.startsWith('data:image/jpeg')) throw Error('图像导出失败');
    } finally {
      camera.aspect = aspect;
      renderer.setPixelRatio(dpr);
      resize();
    }
    if (import.meta.env.PROD || album) return jpg;
    const r = await fetch('/__shot/' + name, { method: 'POST', body: jpg });
    if (!r.ok) throw Error('存图失败 ' + r.status);
    return jpg;
  }
  // 只供离线出图。复用已编译的着色器，下一景从上一景直接移动，避免多一次跨岛加载。
  async function printSite(id, config = {}) {
    if (!params.has('postcards') || !params.has('debug')) throw Error('请从明信片出图工具进入');
    const site=sights.get(id);
    if (!site) throw Error('明信片机位不存在 '+id);
    const c=config.camera || site.camera;
    const [x,y]=project(c.lat,c.lon);
    postcardSession=true;
    document.body.classList.add('postcard');
    postcardCamera=c;
    view('photo', c.height_m, c.heading_deg, 0, 0);
    setSeason(config.season || 'summer');
    setWeather(config.weather || 'clear');
    setTime(c.hour);
    // 固定动画相位，不让云层、浪花和喷泉随着离线机器的速度改变。
    env.u.seconds.value = config.seconds ?? 48;
    env.u.cloudObserver.value.set(x-500000,y-400000);
    teleport(c.lat,c.lon,c.heading_deg);
    const waitReady = async () => {
      while (readyMs===null || transferring) await frame();
    };
    await waitReady();
    composeSite(site,c,x,y);
    const start=frameCount;
    while (frameCount < start+3) await frame();
    await waitReady();
    composeSite(site,c,x,y);
    const width=Math.max(720,Math.min(1920,config.width||1280));
    const samples=Math.max(1,Math.min(12,config.samples||4));
    return shot('collect_'+id,true,width,samples);
  }
  function composeSite(site,c,x,y,close=false) {
      car.h = close ? ground.height(x,y) : geo.base(x, y);
      const [tx, ty] = project(site.lat, site.lon);
      const distance = Math.max(1, Math.hypot(tx - x, ty - y));
      const h = site.size.height_m,
        type = site.type;
      let focus = geo.base(tx, ty);
      if (['church', 'building', 'lighthouse', 'wreck', 'sea_stack'].includes(type)) focus += h * 0.44;
      if (type === 'waterfall') {
        const angle = (site.facing_deg - convergence(site.lon)) * rad;
        const feet = geo.base(tx + Math.sin(angle) * (h * 0.9 + 6), ty + Math.cos(angle) * (h * 0.9 + 6));
        focus = Math.min(focus, feet) + h * 0.49;
      }
      if (type === 'mountain' || type === 'glacier') focus = car.h + (focus - car.h) * 0.63;
      if (type === 'arch') focus = h * 0.62;
      photoPitch = c.pitch_deg ?? (site.id === 'kirkjufell' ? -2 : Math.atan2(focus - car.h - c.height_m, distance) / rad);
      updateView(0);
  }
  async function postcard(id, cameraOverride, album=false) {
    const site = sights.get(id);
    if (!site) throw Error('未知明信片 ' + id);
    if (postcardSession || transferring) throw Error('相机正在切换');
    const c = cameraOverride || site.camera,
      [x, y] = project(c.lat, c.lon);
    const previousCar = [car.x, car.y, car.h, car.heading];
    const previousView = [mode, alt, viewHeading, photoDistance, photoPitch, photoLat];
    const restoreClimate = env.checkpoint();
    const carry = accumulator;
    async function settle() {
      transferring = true;
      readyMs = null;
      teleportAt = performance.now();
      geo.stream(car.x, car.y);
      ground.update(car.x, car.y);
      updateView(0);
      while (readyMs === null || transferring) await frame();
    }
    postcardSave = snapshot();
    postcardSession = true;
    document.body.classList.add('postcard');
    accumulator = 0;
    try {
      car.x = x;
      car.y = y;
      car.heading = (c.heading_deg - convergence(c.lon)) * rad;
      postcardCamera = c;
      view('photo', c.height_m, c.heading_deg, 0, 0);
      setSeason('summer');
      setWeather('clear');
      setTime(c.hour);
      await settle();
      composeSite(site,c,x,y,!!cameraOverride);
      return await shot((cameraOverride ? 'm2b3_close_' : 'm2b3_postcard_') + id,album);
    } finally {
      [car.x, car.y, car.h, car.heading] = previousCar;
      postcardCamera = null;
      restoreClimate();
      view(...previousView);
      try {
        await settle();
      } finally {
        postcardSession = false;
        postcardSave = null;
        document.body.classList.remove('postcard');
        accumulator = carry;
      }
    }
  }

  function setNav(value) {
    if (tripRun && value !== tripRun.route) {
      tripRun = null;
      tripBar.hidden = true;
      document.body.classList.remove('touring');
    }
    nav = value;
    rewind.navigate(value);
    road.navigate(settings.guideLine ? value : null);
  }
  function navigate(hit, outing = null) {
    if (drive || game?.race) throw Error('赛事或预设路线正在运行');
    const value = trip(roads, [snapRoad(roads, car.x, car.y), hit]);
    if (outing) value.outing = outing;
    setNav(value);
    return { distanceKm: value.length / 1000 };
  }
  // 借用只在本次驾驶有效，存档始终保留最近一台自己的车。
  let homeCar = stored.car;
  function snapshot() {
    if (postcardSave) return JSON.parse(JSON.stringify(postcardSave));
    const progress = game?.prepareSave() || stored.progress;
    if (progress.owned.includes(id)) homeCar = id;
    if (!progress.owned.includes(homeCar)) homeCar = 'D';
    return {
      version: 3,
      progress,
      car: homeCar,
      at: [...unproject(car.x, car.y), stats().heading],
      settings: { ...settings },
      visited: btoa(String.fromCharCode(...visited)),
    };
  }
  function save() {
    const obj = snapshot();
    // 开场里开的是借来的车，不写进存档。
    if (firstScene || intro) return obj;
    writeSave(obj);
    return obj;
  }
  let restoreSettings = false;
  // 回到路上：有路线时退 15 m 沿路线放好，没有就放到最近的路上，都靠右。
  let recoverAt = -Infinity;
  function recover() {
    const now = performance.now();
    if (drive || transferring || now - recoverAt < 3000 || game.race && game.race.phase !== 'running') return;
    if (rewind.on) stopRewind();
    clearRewind();
    recoverAt = now;
    if (game.race) game.race.rescue(car);
    else {
      let x, y, ux, uy, half;
      if (nav && nav.parts.length) {
        const q = coursePoint(nav, Math.max(0, nav.progress - 15));
        ({ x, y, ux, uy } = q);
        half = roads.nearest(x, y, 12)?.s.half || 2;
      } else {
        const hit = snapRoad(roads, car.x, car.y), s = hit.s, k = (Math.sin(car.heading) * s.dx + Math.cos(car.heading) * s.dy < 0 ? -1 : 1) / s.len;
        ({ x, y } = hit);
        [ux, uy, half] = [s.dx * k, s.dy * k, s.half];
      }
      const side = half > 2.4 ? Math.min(1.5, half - 1.25) : 0;
      car.reset(x + uy * side, y - ux * side, Math.atan2(ux, uy));
      save();
    }
    snap = true;
    accumulator = 0;
  }
  function restart() {
    if (game.race) {
      setNav(null);
      game.start(game.race.event, true, true);
    } else if (tripRun) return startTrip(tripRun.t);
    ui.show('drive');
  }
  // 倒带：按住一直倒，松手从那里接着开。
  function clearRewind() {
    rewind.clear();
    input.discard();
    document.body.classList.remove('rewinding');
    accumulator = 0;
  }
  function startRewind() {
    if (drive || transferring || film.on || game.busy || (intro && !intro.driving) || (game.race && game.race.phase !== 'running')) return;
    if (!rewind.start(car, game.race, game.combo, nav)) return;
    // 手柄在本帧累计时间之后触发。先清积压，避免倒放时又向前补算五步。
    accumulator = 0;
    input.discard();
    document.body.classList.add('rewinding');
    audio?.chime('rewind');
  }
  function stopRewind() {
    roadside.scrub(rewind.back, true);
    rewind.finish(car, game.race, game.combo);
    input.discard();
    document.body.classList.remove('rewinding');
    snap = true;
    accumulator = 0;
  }
  const press = {
    horn() { if (!rewind.on && !car.horn) car.horn = .45; },
    recover,
    rewind: startRewind,
    restart: () => game.race || tripRun ? restart() : recover(),
    pause: () => ui.show('pause'),
    map: () => game.race || ui.show('map'),
    photo: () => game.race || ui.openPhoto(),
    camera() {
      const modes = ['chase', 'near', 'hood', 'cockpit'];
      changeSetting('camera', modes[(modes.indexOf(settings.camera) + 1) % 4]);
    },
  };
  function runActions() {
    const go = (f) => () => { f(); ui.show('drive'); };
    return {
      recover: go(recover),
      ...(game.race ? { restart, leave: go(() => game.leave()) } : tripRun ? { restart, leave: go(() => setNav(null)) } : {}),
    };
  }
  const landmarkPosts = (x, y) => [...sights.values()]
    .filter((m) => m.size?.width_m)
    .map((m) => [...project(m.lat, m.lon), m.size.width_m * .55 + 1])
    .filter(([a, b, r]) => Math.hypot(a - x, b - y) < r + 90);
  function startTrip(t) {
    if (game.race) game.leave();
    title.hide();
    routeRequest++;
    const route = tripRoute(roads, t),
      first = route.parts[0],
      s = first.s;
    setNav(null);
    game.progress.ring = null;
    place({ s, x: s.x + s.dx * first.a, y: s.y + s.dy * first.a }, first.dir);
    setNav(route);
    tripRun = { t, route, time: 0, target: target(route, tripMedals(t, route.length).reverse(), game.progress.trips[t.id]) };
    tripBar.hidden = false;
    document.body.classList.add('touring');
    ui.show('drive');
  }
  // 第一次视锥裁剪会按距离改换材质，先记下渐隐版本。
  const warmMeshes = new Map();
  scene.traverse(mesh => {
    if (!mesh.isInstancedMesh) return;
    // 流畅档跳过全场景编译。起步时视锥里可能还没有草簇、草墩或岩块。
    const { geometry, material } = mesh;
    if (profile === 'low' && (geometry.hasAttribute('tuftRank') || geometry.hasAttribute('bladeWidth') || geometry.hasAttribute('rockTrait')))
      warmMeshes.set(material, geometry);
    if (geometry.hasAttribute('lavaTrait') && material.defines.FADE && !material.defines.FLEECE)
      warmMeshes.set(material, geometry);
  });
  // 涉水口离开视野后可能直接切回干路。三种程序共用同一批道路顶点。
  function prepareRoad(draw) {
    const mesh = road.mesh, material = mesh.material;
    for (const [noFord, dry] of [[false, false], [true, false], [true, true]]) {
      material.defines.WINTER_ROAD = env.u.winter.value > .5;
      material.defines.NO_FORD = noFord;
      material.defines.DRY_ROAD = dry;
      material.needsUpdate = true;
      if (draw) renderer.renderBufferDirect(camera, scene, mesh.geometry, material, mesh, null);
      else renderer.compile(mesh, camera, scene);
    }
  }
  function prepareWorld(root) {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(post.target);
    try {
      if (post.target || root !== scene) renderer.compile(root, camera, scene);
      if (root === scene) {
        // Metal 首次绘制才建立管线。保留主场景的灯光、雾和顶点布局，避免预热出不同程序。
        const warm = new T.Scene();
        warm.fog = scene.fog;
        warm.add(light.clone(), ambient.clone());
        warm.add(sites.vik, sites.harpa, sites.church);
        for (const [material, geometry] of warmMeshes) {
          const sample = new T.InstancedMesh(geometry, material, 1);
          sample.frustumCulled = false;
          warm.add(sample);
        }
        if (profile === 'high') {
          const tree = scenery.root.children.find(m => m.geometry?.hasAttribute('treeSurface'));
          for (const mesh of [tree, ...animals]) {
            const sample = new T.InstancedMesh(mesh.geometry, mesh === tree ? mesh.customDepthMaterial : mesh.material, 1);
            sample.instanceColor = new T.InstancedBufferAttribute(new Float32Array(3), 3);
            sample.frustumCulled = false;
            warm.add(sample);
          }
          // 借主场景实际裁出的批次预热，后续正常绘制会按天气和河心重新选程序。
          warm.children.push(road.mesh);
          warm.onAfterRender = () => prepareRoad(true);
        }
        renderer.render(warm, camera);
        for (const mesh of warm.children) if (mesh.isInstancedMesh) mesh.dispose();
        // 流畅档在非熔岩地区不常驻预热用的顶点缓冲和占位图。
        if (profile === 'low') for (const [material, geometry] of warmMeshes) {
          const { mossMap, rockMap, pillows } = material.uniforms;
          if (!mossMap || mossMap.value.image.width > 1) continue;
          geometry.dispose();
          for (const map of [mossMap, rockMap, pillows]) map.value.dispose();
        }
      }
    } finally {
      renderer.setRenderTarget(previous);
    }
  }
  function prepareSiteTextures() {
    // 地标可能先出现在水面。编译材质不会上传贴图，趁交车前提交已经解码的图集。
    const uniforms = sites.materials.children[0].material.uniforms;
    for (const key of ['atlas', 'heroAtlas', 'waterAtlas', 'fallRock']) {
      const texture = uniforms[key].value;
      if (texture.image) renderer.initTexture(texture);
    }
  }
  // 低档画到 sRGB 画布，中档画到线性 MSAA 目标。地形的水面程序只在实绘时提交。
  let alternate = null;
  function prepareAlternate() {
    if (requested !== 'auto' || !post.supported) return;
    const low = profile === 'low';
    const target = low ? new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 }) : null;
    const warm = new T.Scene();
    warm.fog = scene.fog;
    warm.add(light.clone(), ambient.clone());
    warm.matrixWorldAutoUpdate = false;
    warm.onBeforeRender = scene.onBeforeRender;
    terrainGrid(true);
    warm.children.push(land.mesh, road.mesh);
    renderer.setRenderTarget(target);
    renderer.shadowMap.enabled = low;
    land.lowDetail(!low);
    try {
      if (low) land.update(car.x, car.y, ox, oy, car.heading);
      renderer.render(warm, camera);
    } finally {
      renderer.setRenderTarget(null);
      renderer.shadowMap.enabled = !low;
      land.lowDetail(low);
    }
    // 降档时植被和岩石仍在淡出，离屏的材质也需要下一档的程序。
    const queue = [], seen = new Set();
    scene.traverse(o => {
      if (!o.material || seen.has(o.material) || o === land.mesh || o === land.patch) return;
      seen.add(o.material);
      queue.push(o);
    });
    const driver = car;
    if (low) post.prepareBloom(target);
    alternate = () => {
      if (queue.length && driver === car && low === (profile === 'low')) {
        renderer.setRenderTarget(target);
        renderer.shadowMap.enabled = low;
        const mesh = queue.pop();
        let vehicle = false;
        mesh.traverseAncestors(object => { if (object === car.body) vehicle = true; });
        if (vehicle) car.setLowDetail(!low);
        try {
          renderer.compile(mesh, camera, scene);
        } finally {
          renderer.setRenderTarget(null);
          renderer.shadowMap.enabled = !low;
          if (vehicle) car.setLowDetail(low);
        }
      } else {
        target?.dispose();
        alternate = null;
      }
    };
  }
  function resolution(tier) {
    if (!boot) photos.change(tier).catch(console.error);
    profile = tier;
    renderer.shadowMap.enabled = tier !== 'low';
    if (!boot && tier === 'high') reflections.prepare(sites.materials, camera);
    land.lowDetail(tier === 'low');
    car.setLowDetail(tier === 'low');
    renderer.setPixelRatio(sharpness());
    post.setTier(postTier(tier));
    // 自动换档在旧帧提交后执行。先分配主目标，下一帧绘制时再分配泛光链。
    if (!boot && post.on) {
      renderer.initRenderTarget(post.target);
      // 交车后才出现的动物也需要线性目标下的蒙皮程序。
      if (tier === 'mid') {
        renderer.setRenderTarget(post.target);
        try {
          scene.traverseVisible(mesh => {
            if (mesh.customDepthMaterial) renderer.compile(mesh, camera, scene);
          });
        } finally {
          renderer.setRenderTarget(null);
        }
      }
    }
    snap = true;
  }
  /** 一项设置怎么生效；读存档时逐项再走一遍。 */
  let perf = null;
  function applySetting(key) {
    const value = settings[key];
    if (key === 'quality') {
      profile =
        (restoreSettings && forcedTier(params.get('quality'))) || (value === 'auto' ? deviceProfile : value);
      adaptive.reset();
    }
    if (key === 'quality' || key === 'sharp') resolution(profile);
    if (key === 'camera') view(value);
    if (key === 'volume') audio?.setVolume(value);
    if (key === 'music') audio?.setMusicVolume?.(value);
    if (key === 'musicMode') audio?.setMusicMode(value);
    if (key === 'recordings') audio?.setRecordings(value);
    if (['engine', 'tyres', 'nature', 'effects'].includes(key)) audio?.setLevel(key, value);
    if (key === 'perf') perf?.level(value);
    if (key === 'tilt') tiltControl();
    if (key in effects) effects[key] = value;
    if (key === 'brightness') canvas.style.filter = value === 0.5 ? '' : 'brightness(' + spread(value, 0.7, 1.4).toFixed(2) + ')';
    if (key === 'guideLine') road.navigate(value ? nav : null);
  }
  function changeSetting(key, value) {
    settings[key] = value;
    applySetting(key);
    ui?.sync();
    if (!restoreSettings) save();
  }
  const applyAll = () => {
    restoreSettings = true;
    try {
      for (const k of Object.keys(settings)) applySetting(k);
    } finally {
      restoreSettings = false;
    }
    ui?.sync();
  };
  function resetSettings() {
    Object.assign(settings, freshSettings());
    applyAll();
    save();
  }
  async function switchCar(target,request=routeRequest) {
    if (target !== id) {
      const file = await loadCar(target);
      const m = await jobs.add(carGeometry(file), foreground, 'car');
      if (request !== routeRequest) return snapshot();
      const replacement = new Vehicle(ground, m, target, env);
      replacement.reset(car.x, car.y, car.heading);
      replacement.settings = settings;
      replacement.km = car.km;
      replacement.body.visible = mode !== 'cockpit' && car.body.visible;
      replacement.setLowDetail(profile === 'low');
      prepareWorld(replacement.body);
      clearRewind();
      scene.remove(car.body);
      car.cabin?.group.removeFromParent();
      car.plateTex.dispose();
      car.cabin?.dispose();
      const disposed = new Set();
      car.body.traverse((o) => {
        for (const resource of [o.geometry, o.material])
          if (resource && !disposed.has(resource)) {
            resource.dispose();
            disposed.add(resource);
          }
      });
      car = replacement;
      id = target;
      attachCar();
      sitInside();
    }
  }
  async function load(obj) {
    const next = validate(obj, edgeCount);
    trustSave();
    const request = ++routeRequest;
    if (drive) finishDrive('读取存档');
    await switchCar(next.car,request);
    if (request !== routeRequest) return snapshot();
    game.init(next.progress);
    car.customize(next.progress.setup[next.car]);
    setNav(null);
    settings = next.settings;
    car.settings = settings;
    visited = Uint8Array.from(atob(next.visited), (s) => s.charCodeAt(0));
    if (next.at) teleport(...next.at);
    else place(snapRoad(roads, ...project(...airport)));
    applyAll();
    ui.show('drive');
    return save();
  }
  ui = drivingUI({
    shellUI,
    roads,
    geo,
    jobs,
    getCar: () => car,
    visited: () => visited,
    settings: () => settings,
    changeSetting,
    route: () => nav,
    journey: () => game,
    photo: () => photoCam,
    selectNav: navigate,
    travel(hit) {
      if(!game.travelRoad(hit))return false;
      routeRequest++;
      if (drive) finishDrive('传送');
      setNav(null);
      place(hit);
      save();
    },
    startEvent(e, direct = false, plan = null) {
      if (game.race) game.leave();
      routeRequest++;
      setNav(null);
      ui.show('drive');
      if (!game.start(e, direct, false, true, plan)) ui.show('home');
    },
    // 本周活动换车：不用回营地。
    async takeCar(target) {
      if (game.race) game.leave();
      const p = game.progress;
      if (!p.owned.includes(target) && thisWeek(p).car !== target) return false;
      if (target === id) return true;
      if (p.owned.includes(id)) homeCar = id;
      curtain.show(cars[target].name);
      curtain.held = true;
      try {
        await switchCar(target);
        if (id !== target) return false;
        car.customize(p.owned.includes(target) ? p.setup[target] : undefined);
        save();
        return true;
      } finally {
        curtain.held = false;
        if (!transferring) curtain.hide();
      }
    },
    startTrip,
    startFinale: finaleShow,
    replayOpening: openingShow,
    trackTitle: () => audio?.trackTitle(),
    skipTrack: () => audio?.skipTrack(),
    resetSettings,
    wipeSave: async () => { const kept = settings; await load({ ...fresh(edgeCount), settings: kept }); flushSave(); openingShow(); },
    runActions,
    others: () => game?.race ? rivals : nearCars(),
    changeScreen(name) {
      restingFrames = 0;
      if (rewind.on && name !== 'drive') stopRewind();
      input.reset();
      accumulator = 0;
      keepScreen(name === 'drive');
      if (!boot && name === 'pause') {
        save();
        flushSave();
      }
      // 离开首页时把绕车镜头换回驾驶镜头
      if (homeCam && name !== 'home') view(settings.camera);
      homeCam = name === 'home';
      if (homeCam) {
        homeArc = null;
        film.stop();
        title.show(placeName(), { ...homeTitle(), glow: 1.5 });
      } else if (name === 'drive' && game?.race?.shown && game.race.success) {
        reveal(game.race);
      } else title.hide();
    },
  });
  // 首页大字：五公里内最近的地标，没有就用地区名。
  function placeName() {
    let best = null, d = 5000;
    for (const s of sights.values()) {
      if (!s.name_zh || s.name_zh.length > 6) continue;
      const [x, y] = project(s.lat, s.lon), dd = Math.hypot(x - car.x, y - car.y);
      if (dd < d) [best, d] = [s.name_zh, dd];
    }
    if (best) return best;
    const near = game.content.camps.map((c) => [Math.hypot(c.start[0] - car.x, c.start[1] - car.y), c.id]).sort((a, b) => a[0] - b[0])[0];
    return regionName[near[1]];
  }
  onScreen(() => homeCam && title.show(placeName(), { ...homeTitle(), glow: 1.5 }));
  // 首页绕车机位：每 5° 查一次车到机位的连线有没有穿过房子或地面，取最大的空扇区
  function orbitArc() {
    const conv = convergence(unproject(car.x, car.y)[1]),
      solids = nearBuildings(car.x, car.y),
      // 地标模型不在房屋碰撞表里，按占地宽度当圆柱挡
      marks = [...sights.values()]
        .filter((m) => m.size?.width_m)
        .map((m) => [...project(m.lat, m.lon), m.size.width_m * 0.55 + 2])
        .filter(([x, y, r]) => Math.hypot(x - car.x, y - car.y) < r + 20),
      base = car.h,
      dist = 7.6,
      height = 2.1;
    const clear = [];
    for (let i = 0; i < 72; i++) {
      const b = (i * 5 - conv) * rad;
      let ok = true;
      for (let d = 1.5; d <= dist + 1.5 && ok; d += 1) {
        const x = car.x - Math.sin(b) * d,
          y = car.y - Math.cos(b) * d;
        if (buildingHit(x, y, solids) || marks.some(([mx, my, r]) => Math.hypot(x - mx, y - my) < r) || ground.contact(x, y).h > base + (height * d) / dist - 0.4) ok = false;
      }
      clear.push(ok);
    }
    const front = car.heading / rad + conv + 150;
    if (clear.every(Boolean)) {
      homeBearing = front;
      return { full: true, dist, height };
    }
    let best = null;
    for (let i = 0; i < 72; i++) {
      if (!clear[i] || clear[(i + 71) % 72]) continue;
      let n = 0;
      while (n < 72 && clear[(i + n) % 72]) n++;
      if (!best || n > best[1]) best = [i, n];
    }
    if (!best || best[1] < 8) {
      // 四周都挡着：升到屋顶以上俯拍
      homeBearing = front;
      return { full: true, dist: 11, height: 13 };
    }
    const from = best[0] * 5 + 10,
      to = (best[0] + best[1] - 1) * 5 - 10;
    homeBearing = (from + to) / 2;
    return { full: false, from, to, dir: 1, dist, height };
  }
  const tripBar = document.createElement('div');
  tripBar.id = 'tripbar';
  tripBar.className = 'panel sign';
  tripBar.hidden = true;
  tripBar.innerHTML = '<b class="num">0:00.0</b><span class="num"></span><div class="gap" hidden><b class="medal"></b><strong></strong></div><button aria-label="结束公路之旅">×</button>';
  tripBar.querySelector('button').onclick = () => setNav(null);
  document.querySelector('#hud').append(tripBar);
  function finishTrip() {
    const run = tripRun;
    tripRun = null;
    tripBar.hidden = true;
    document.body.classList.remove('touring');
    const area = run.t.region, was = marks(game.progress, area).have;
    const r = settleTrip(game.progress, run.t, run.route.length, run.time, car.id);
    const now = marks(game.progress, area).have;
    audio?.chime('finish');
    if (r.medal) audio?.chime('medal', r.medal, 0.54);
    game.screen.notify(run.t.name + '  ' + clock(run.time), [['', '铜牌', '银牌', '金牌'][r.medal], '+' + r.money.toLocaleString('en').replaceAll(',', ' ') + ' 克朗', stamped(game.progress, area) || now === was ? '' : '印记 +' + (now - was)].filter(Boolean).join('　'), 4, null, { rank: 3 });
    save();
    flushSave();
  }
  function finishDrive(reason) {
    if (!drive) return;
    const run = drive;
    drive = null;
    auto = false;
    playRate = run.oldRate;
    const ordered = run.frames.sort((a, b) => a - b);
    const result = {
      name: run.name,
      traffic: { ...life.metrics },
      arrived: !reason,
      reason,
      routeKm: nav.length / 1000,
      drivenKm: car.km - run.km,
      quality: profile,
      peakSlices: { ...jobs.slowest },
      wallMs: performance.now() - run.time,
      frames: ordered.length,
      medianMs: ordered[ordered.length >> 1],
      p95Ms: ordered[Math.floor(ordered.length * 0.95)],
      maxMs: ordered[ordered.length - 1],
      over33: ordered.filter((n) => n > 33).length,
      minBodyClearance: car.minimumClearance,
      missingDetailFrames: misses,
      missingAheadFrames: aheadMisses,
      generationPeakMs: generatePeak,
      maxRoadOffset: routeMaxError,
      splashes: car.splashes,
      depthMax: car.depthMax,
      recoveries: car.recoveries,
      collisions: car.collisions,
      righted: car.righted,
      latLon: unproject(car.x, car.y),
      ...(reason ? { nearby: life.nearby(car), heading: car.heading, speed: car.speed, edge: car.hit?.s.edge.id, stuck: run.stuck, waiting: run.waiting, progress: nav.progress } : {}),
    };
    setNav(null);
    run.resolve(result);
  }
  async function runRoute(name) {
    if (drive) throw Error('已有路线正在运行');
    const request = ++routeRequest;
    const value = itinerary(roads, name),
      first = value.parts[0],
      s = first.s;
    auto = false;
    setNav(null);
    life.reset();
    place({ s, x: s.x + s.dx * first.a, y: s.y + s.dy * first.a }, first.dir);
    ui.show('drive');
    while (readyMs === null && request === routeRequest) await frame();
    if (request !== routeRequest) throw Error('预设路线已取消');
    car.reset(car.x, car.y, car.heading);
    setNav(value);
    generatePeak = misses = aheadMisses = routeMaxError = 0;
    jobs.slowest = {};
    return new Promise((resolve) => {
      drive = {
        name,
        resolve,
        oldRate: playRate,
        time: performance.now(),
        km: car.km,
        frames: [],
        mark: 0,
        stuck: 0,
        waiting: 0,
      };
      auto = true;
    });
  }
  let ambientAt = -Infinity;
  game = journey({
    audition: stand => audio?.audition(stand),
    chime: (...args) => audio?.chime(...args),
    raceMix: active => audio?.race(active),
    roads,
    ground,
    env,
    progress: stored.progress,
    car: () => car,
    settings: () => settings,
    rock: (x, y) => detail.rock(x, y),
    clearTraffic: () => life.clear(),
    others: nearCars,
    quiet: () => !!intro,
    roam: (...args) => roadside.step(...args),
    onRoad: () => roadside.onstage,
    touring: () => !!tripRun?.t.arrive,
    freeRoad: () => !drive && !tripRun && !intro && !film.on && !last && !transferring,
    raceStarted(race) {
      clearRewind();
      finale = 0;
      title.hide();
      film.stop();
      waiting = race.phase === 'grid' ? () => game.race === race && race.phase === 'grid' && film.play(gridShots(race, () => car, ground)) : null;
    },
    raceGo() {
      waiting = null;
      endFilm(1.3);
    },
    raceLeft(race) {
      clearRewind();
      waiting = null;
      finale = 0;
      title.hide();
      if (race.phase === 'result' && race.success && film.on) endFilm(.8);
      else { film.stop(); snap = true; }
    },
    // 冲线：放慢，镜头绕到车前，然后才出名次。自动驾驶和加速验收时直接出。
    raceDone(race) {
      const quick = auto || playRate > 1;
      finale = quick || !race.success ? 0 : 2.8;
      if (quick) return reveal(race);
      film.play([around(() => car, { finish: true, rank: race.rank, success: race.success, shake: settings.shake, bearing: 128, sweep: -78, near: 6, height: 0.8, look: device.pc ? 0.75 : 0.4, fov: 44, seconds: 9, side: device.pc ? 1.2 : 1.3 })]);
      if (!finale) reveal(race);
    },
    // 盖章：离开比赛，镜头绕着车，章砸下来的那一下出声。
    ceremony,
    passport: (log) => ui.openShell('journal', 'drive', log ? 'log' : undefined),
    finaleLeft: () => last?.quit(),
    legDone() {
      last?.next();
    },
    // 领奖：换上新车，镜头贴着车转。
    async prize(what = 'C') {
      curtain.show(cars[what].name);
      curtain.held = true;
      try {
        await new Promise((r) => setTimeout(r, 380));
        title.hide();
        game.leave();
        await switchCar(what);
        car.customize(game.progress.setup[what]);
        view(settings.camera);
        save();
        film.play([around(() => car, { bearing: 40, sweep: 64, near: 4.9, height: 0.62, look: 0.6, fov: 42, seconds: 11, side: device.pc ? 0.7 : 0 })]);
        title.show(cars[what].name, { color: '#ffffff', y: 0.42, w: 0.9, h: 0.5 });
        game.screen.prize(cars[what], () => {
          title.hide();
          // 传送有遮罩。绕车过渡不能带到几公里外，否则开走时会先朝车尾看。
          endFilm(game.progress.intro === 4 ? 0 : 1.1);
          // 头一台车领到手，直接放到第一个营地附近，别空开四分多钟。
          if (game.progress.intro === 4) game.actions.hop('capital', 2000);
        });
        audio?.chime('medal', 3);
      } finally {
        curtain.held = false;
        curtain.hide();
      }
    },
    route: () => nav,
    setNav,
    navigate,
    save, flushSave,
    switchCar,
    driveUI: () => ui.show('drive'),
    startTrip,
    place([x, y], angle) {
      const [lat, lon] = unproject(x, y);
      teleport(lat, lon, angle === undefined ? 90 : angle / rad + convergence(lon));
    },
    near(c) {
      return life.closePass(c);
    },
    async look(site) {
      const angle = Math.atan2(site.start[0] - car.x, site.start[1] - car.y) / rad + convergence(site.lon);
      view('photo', 1.7, angle, 0, -6);
      await new Promise((resolve) => setTimeout(resolve, 800));
      view(settings.camera);
    },
  });
  // 路遇：自由驾驶时路上突发的小事。
  roadside = roam({
    roads, ground, env, setNav, save,
    car: () => car,
    settings: () => settings,
    progress: () => game.progress,
    traffic: () => life.list(),
    route: () => nav,
    chime: (...args) => audio?.chime(...args),
    rock: (x, y) => detail.rock(x, y),
    // 进区路上照常来事，公路之旅不来。
    staged: () => !!((tripRun && !tripRun.t.arrive) || last || intro || drive || film.on || ui.screen === 'home'),
    tour: () => !!tripRun?.t.arrive,
    say: (...args) => game.screen.notify(...args),
    chip: roamChip(() => document.querySelector('#hud')),
    sign: () => !document.querySelector('#toast')?.hidden,
    sites: game.sites,
    camps: game.content.camps,
  });
  let last = null;
  function ceremony(s) {
    title.hide();
    if (game.race) game.leave();
    save();
    film.play([around(() => car, { bearing: 150, sweep: 60, near: 7.2, height: 1, look: device.pc ? 0.3 : 0.5, fov: 42, seconds: 12, side: device.pc ? -0.9 : -1.2 })]);
    setTimeout(() => audio?.chime('medal', 3), 1030);
    game.screen.stamp(s, (drive) => {
      if (drive) return game.actions.prize(s.car);
      endFilm(1.1);
      save();
    });
  }
  /** 终章：八段连跑，跑完盖最后一枚章。 */
  function finaleShow(from) {
    if (last || intro) return;
    if (game.race) game.leave();
    routeRequest++;
    setNav(null);
    title.hide();
    const back = env.checkpoint(), home = [car.x, car.y, car.heading];
    const close = () => {
      last = null;
      document.body.classList.remove('finale');
      curtain.held = false;
      curtain.hide();
      if (game.race) game.leave();
      back();
    };
    last = finaleRun({
      roads, events: game.content.events, car: () => car, game: () => game,
      ready: async () => { while (transferring) await frame(); },
      climate(season, weather, hour) { setSeason(season); setWeather(weather); setTime(hour); },
      curtain: (text) => { curtain.show(text); curtain.held = true; },
      uncover() { curtain.held = false; curtain.hide(); },
      async done(seconds) {
        close();
        const p = game.progress, first = stamp(p, 'finale');
        p.career.finale = Math.min(p.career.finale || Infinity, seconds);
        save();
        // 教堂前出片名，再回到出发的机场盖章、交车。
        document.body.classList.add('ending');
        title.show('冰岛环线', { y: device.pc ? 0.4 : 0.36, w: 0.88, h: 0.52 });
        await new Promise((then) => film.play([around(() => car, { bearing: 166, sweep: 22, near: 6.6, height: 0.9, look: 1.5, fov: 48, seconds: 6.5 })], { hold: false, then }));
        curtain.show('凯夫拉维克');
        curtain.held = true;
        title.hide();
        await new Promise((r) => setTimeout(r, 380));
        place(snapRoad(roads, ...project(...airport)));
        while (transferring) await frame();
        document.body.classList.remove('ending');
        curtain.held = false;
        curtain.hide();
        ceremony(first ? { ...first, seconds } : { id: 'finale', money: 0, seconds });
      },
      quit() {
        close();
        const [lat, lon] = unproject(home[0], home[1]);
        teleport(lat, lon, home[2] / rad + convergence(lon));
      },
    });
    document.body.classList.add('finale');
    ui.show('drive');
    last.start(typeof from === 'number' ? from : 0);
  }
  // 名次摆在车后面，和结算页一起出来。
  function reveal(race) {
    race.shown = true;
    if (!race.success) return;
    title.show(String(race.rank), { digits: true, color: theme.y, x: -0.62, y: device.pc ? 0.12 : 0.02, w: 0.7, h: 1.4, glow: 1.25 });
  }
  function openingShow() {
    if (intro) return;
    const kept = JSON.stringify(game.prepareSave()), roadsSeen = visited.slice(), restore = env.checkpoint();
    // 旅途中重看，先收起导航和计时。借车的里程、位置和路线都不应写回玩家的行程。
    const resume = !game.race && !drive && (game.progress.intro >= 3 || game.progress.races || game.progress.ring || nav)
      ? { id, homeCar, point: [car.x, car.y, car.heading], km: car.km, nav, tripRun } : null;
    if (resume) setNav(null);
    if (game.race) game.leave();
    const settled = async () => { while (transferring) await frame(); };
    let tip = '';
    intro = opening({
      roads, film, events: game.content.events, returnCar: resume?.id,
      car: () => car,
      // 键位和左右手都能改，提示跟着说。
      words(t) {
        const kind = input.state.kind === 'touch' && device.pc ? 'key' : input.state.kind;
        return ((kind === 'touch' && settings.lefty && t.lefty) || t[kind]).replace(/\{(\w+)\}/g, (_, act) => keyText(keyOf(settings, act)));
      },
      touched(u = input.read()) {
        return u.enabled !== false && !!(u.gas || u.brake || u.hand || u.steer || u.shift || (settings.tilt && Math.abs(gyro) > .12));
      },
      switchCar: async (target) => { await switchCar(target); view(settings.camera); },
      put: putOpening,
      ready: settled,
      setNav,
      auto: (on) => { auto = on; },
      climate(season, weather, hour) { setSeason(season); setWeather(weather); setTime(hour); },
      release: () => endFilm(0.8),
      title: (text) => (text ? title.show(text, { y: device.pc ? 0.4 : 0.36, w: 0.88, h: 0.52 }) : title.hide()),
      curtain: (text) => { curtain.show(text); curtain.held = true; },
      uncover() { curtain.held = false; curtain.hide(); },
      caption: (text) => { if (text !== tip) game.screen.caption((tip = text)); },
      finish() {
        restore();
        setNav(null);
        const p = JSON.parse(kept);
        p.intro = Math.max(3, p.intro);
        if (resume) {
          homeCar = resume.homeCar;
          car.km = resume.km;
          car.customize(p.owned.includes(id) ? p.setup[id] : undefined);
        }
        game.init(p);
        visited = roadsSeen;
        if (resume) {
          putOpening(...resume.point);
          setNav(resume.nav);
          tripRun = resume.tripRun;
          if (tripRun) {
            tripBar.hidden = false;
            document.body.classList.add('touring');
          }
        } else {
          // 提车点恰在两段路的接缝，按出口前十米的方向交车。
          const hit = snapRoad(roads, ...project(...airport));
          const [x, y] = roads.ahead(hit, 1, 10);
          putOpening(hit.x, hit.y, Math.atan2(x - hit.x, y - hit.y));
        }
        document.body.classList.add('landed');
      },
      done() {
        intro = null;
        document.body.classList.remove('opening', 'landed');
        save();
      },
    });
    document.body.classList.add('opening');
    ui.show('drive');
    intro.start();
  }
  game.screen.skip(() => intro?.skip());
  if (params.has('season')) setSeason(params.get('season'));
  if (params.has('t')) setTime(Number(params.get('t')));
  if (params.has('event') && !game.start(params.get('event'), true)) throw Error('未知赛事');
  output.hidden = !params.has('debug');
  // 震动：手柄四路，手机走宿主的短震。菜单里手柄移焦点。
  const haptics = createVehicleHaptics(hapticSurface), feel = createHapticOutput(true, () => haptics.reset(), window.xhs ? { buzz } : {});
  // 赛前、结算、领车这些页在驾驶界面里，开着的时候只在它里面移焦点。
  function modal() { return ui?.screen === 'drive' ? document.querySelector('#hud .modal:not([hidden])') : null; }
  const focusable = () => {
    const box = modal();
    return [...(box || document).querySelectorAll('button, input[type=range]')].filter((b) => !b.disabled && b.offsetParent !== null && (box || !b.closest('#hud')));
  };
  // 开车时 A 和空格是手刹，保留给驾驶。十字键上和未改绑的回车按当前可见动作。
  function engage() {
    if (game.busy || game.race || drive || rewind.on || !loading.hidden) return;
    const button = intro ? document.getElementById('skip') : game.entry && document.querySelector('#entry .go:enabled');
    if (!button?.offsetParent || getComputedStyle(button).visibility !== 'visible') return;
    button.click();
    return true;
  }
  const menu = {
    move(dx, dy) {
      const list = focusable(), at = document.activeElement;
      if (!list.includes(at)) return (list.find((b) => b.matches('.go')) || list[0])?.focus();
      if (at.type === 'range' && dx) {
        at.value = Number(at.value) + dx * (at.max - at.min) / 20;
        return at.dispatchEvent(new Event('input'));
      }
      const to = nearestInDirection(list, at, dx, dy);
      to?.focus();
      to?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
    confirm() {
      const list = focusable();
      (list.includes(document.activeElement) ? document.activeElement : list.find((b) => b.matches('.go')))?.click();
    },
    back: () => ui.back(),
    start() {
      if (ui.screen === 'pause') ui.show('drive');
      else if (ui.screen === 'home') {
        const go = document.querySelector('#home .home-menu .go');
        if (go?.offsetParent) go.click();
      }
    },
    page: (dir) => ui.page(dir),
  };
  const menuPad = menuController(menu);
  // 键盘走菜单：方向键移，回车定。
  const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  addEventListener('keydown', (e) => {
    const inside = ui.screen !== 'drive' || modal();
    if (!inside || !loading.hidden) return;
    if (arrows[e.code]) {
      e.preventDefault();
      menu.move(...arrows[e.code]);
    } else if ((e.code === 'Enter' || e.code === 'Space') && !focusable().includes(document.activeElement)) {
      e.preventDefault();
      if (!e.repeat) menu.confirm();
    }
  });
  function padFeel(now) {
    const pad = input.pad, driving = ui.screen === 'drive' && !modal();
    if (driving) menuPad.idle(pad);
    else menuPad.poll(pad, now, ui.screen === 'home');
    if (feel.selectGamepad(pad)) haptics.reset();
    feel.flush(now, pad, driving && !transferring && pad ? settings.rumblePower : settings.vibrate ? 1 : 0);
  }
  // 帧数上限：按固定节拍排下一帧，屏幕是 144 赫兹时平均下来也是 60。
  let frameDue = 0, submitMs = 0;
  perf = perfPanel({
    root: document.getElementById('perf'), gl: renderer.getContext(), gpu,
    read: () => ({
      physics: timings.physicsMs || 0, generate: generateMs, submit: submitMs, calls: post.info.calls || 0, triangles: post.info.triangles || 0,
      width: canvas.width, height: canvas.height, scene: post.target,
      quality: { high: '精致', mid: '均衡', low: '流畅' }[profile],
      textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, programs: renderer.info.programs.length,
    }),
  });
  perf.level(settings.perf);
  let frameInterval = 0;
  const tickChannel = new MessageChannel();
  tickChannel.port1.onmessage = tick;
  const scheduleTick = () => tickChannel.port2.postMessage(0);
  function waitForGPU() {
    // 空的动画回调可能让浏览器休眠一整个刷新周期。队列满时按近期帧间隔估算下次检查时间。
    const delay = Math.max(1, frameInterval - (performance.now() - previous) - 1);
    // 用消息结束嵌套定时器链，避免第二次检查被浏览器强制推迟四毫秒。
    setTimeout(scheduleTick, delay);
  }
  function tick() {
    const free = !document.hidden && settings.frameCap === 'max';
    if (!gpu.ready()) {
      if (free) waitForGPU();
      else requestAnimationFrame(tick);
      return;
    }
    const now = performance.now();
    if (settings.frameCap !== 'max') {
      const beat = 1000 / +settings.frameCap;
      if (now < frameDue - 2) return void requestAnimationFrame(tick);
      frameDue = Math.max(frameDue + beat, now);
    }
    const tickAt = performance.now();
    gpu.trace?.('start', tickAt, now);
    dtMs = previous ? now - previous : 0;
    previous = now;
    if (dtMs > 0) frameInterval += .08 * (Math.min(dtMs, 40) - frameInterval);
    const dt = Math.min(0.09, dtMs / 1000);
    const generationStart = performance.now();
    geo.stream(car.x, car.y);
    ground.update(car.x, car.y);
    gpu.trace?.('stream');
    // 长帧后不把积压一次补完，给最后一段不可拆开的生成工作留余量。
    jobs.run(Math.min(1.6, travelBudget(car.speed, dt)));
    gpu.trace?.('jobs', jobs.totals, geo);
    generateMs = performance.now() - generationStart;
    // 加速验收时限制跨瓦片的积压，画面里的常驻生成任务不能挡住赛事时钟。
    const streamingRace = game.race && playRate > 1 && geo.pending.size > 9;
    let wheelTime = 0;
    if (
      !streamingRace &&
      !postcardSession &&
      !game.busy &&
      ui.screen === 'drive' &&
      !transferring &&
      !rewind.on &&
      (game.race?.phase !== 'result' || finale > 0)
    ) {
      wheelTime = dt * playRate * (finale > 0 ? 0.3 : 1);
      accumulator += wheelTime;
    }
    if (finale > 0 && ui.screen === 'drive' && (finale -= dt) <= 0 && game.race) reveal(game.race);
    input.poll(now);
    padFeel(now);
    if (rewind.on && ui.screen === 'drive') {
      const before = rewind.back;
      const stop = rewind.play(dt, input.rewinding, car, game.race);
      wheelTime = before - rewind.back;
      if (!stop) roadside.scrub(rewind.back);
      car.mark();
      game.screen.rewind(rewind.back, rewind.left);
      if (stop) stopRewind();
    }
    gpu.trace?.('input');
    const physicsAt = performance.now();
    let simulatedTime = 0;
    while (accumulator >= STEP) {
      const sampleAt = now - (accumulator - STEP) * 1000;
      const user = input.read(sampleAt);
      // 交车与实际驾驶取同一份输入。短按不会被代驾吞掉，自动油门也不会跳过片名。
      if (intro) {
        user.shift = input.shift(sampleAt);
        const driving = intro.driving;
        intro.step(STEP, user);
        if (intro && !driving) {
          accumulator = wheelTime = 0;
          break;
        }
      }
      if (user.enabled !== false && settings.autoGas && !user.brake) user.gas = 1;
      if (user.enabled !== false && settings.tilt && !user.steer) {
        user.steer = gyro;
        user.analog = true;
      }
      simulatedTime += STEP;
      car.mark();
      car.horn = Math.max(0,(car.horn || 0)-STEP);
      car.animalKick = Math.max(0,(car.animalKick || 0)-STEP);
      const over = game.race?.phase === 'result';
      const command = over ? { gas: 0, brake: 0.12, steer: 0, hand: 0 } : drive
        ? pilot(car, nav)
        : game.race
          ? user
          : auto && nav
            ? pilot(car, nav)
            : auto
              ? { ...car.automatic(), pilot: true }
              : user;
      if (command === user) user.shift ??= input.shift(sampleAt);
      if (over) game.race.coast(STEP);
      if (!game.race || over || (game.race.phase === 'running' && !auto)) {
        car.step(STEP, !game.race && (drive || auto) ? life.assist(car, command) : command);
        audio?.step(car.core);
        chase.step(car.core);
        if (feel.listening) feel.capture(haptics.step(car.core, STEP));
      }
      if (!game.race) life.step(car, STEP, profiles[profile].detail, intro?.lesson);
      if (!drive) game.step(STEP, auto && !intro);
      if (!over && !postcardSession) {
        life.wildlifeStep(car,env.season(),STEP);
        if (game.race?.event.special==='horses') horseContacts(game.race,car,ground,STEP);
      }
      if (!drive && !film.on && (!game.race || game.race.phase === 'running')) rewind.record(STEP, car, game.race, game.combo, nav);
      if (game.race?.phase === 'result' && finale <= 0) {
        accumulator = 0;
        break;
      }
      if (car.hit) {
        const e = car.hit.s.edge.id;
        visited[e >> 3] |= 1 << e % 8;
      }
      if (drive) {
        if (nav.progress > drive.mark + 1) {
          drive.mark = nav.progress;
          drive.stuck = drive.waiting = 0;
        } else if (command.waitingForTraffic) {
          drive.stuck = 0;
          drive.waiting += STEP;
        } else drive.stuck += STEP;
        // 停车让行和未沿路线前进分别计时，放行后车辆有时间从静止起步。
        const stalled = drive.stuck > 18 || drive.waiting > 120;
        if (nav.length - nav.progress < 3 || stalled) {
          finishDrive(stalled ? '车辆未继续沿路线前进' : null);
          accumulator = 0;
          break;
        }
      }
      accumulator -= STEP;
    }
    gpu.trace?.('physics');
    timings.physicsMs=performance.now()-physicsAt;
    if (!postcardSession && nav && !drive && !game.race && !rewind.on && simulatedTime > 0) {
      follow(nav, car.x, car.y);
      const end = nav.parts[nav.parts.length - 1];
      if (!end || Math.hypot(car.x - end.s.x - end.b * end.s.dx, car.y - end.s.y - end.b * end.s.dy) < 15) {
        if(auto){auto=false;car.vx=car.vy=car.speed=0;}
        if (tripRun && end) finishTrip();
        setNav(null);
      }
    }
    if (drive) drive.frames.push(dtMs);
    if (tripRun) {
      if (Math.abs(car.speed) > 1) tripRun.moving = true;
      if (tripRun.moving) tripRun.time += simulatedTime;
      if (frameCount % 6 === 0) {
        tripBar.querySelector('b').textContent = clock(tripRun.time);
        tripBar.querySelector('span').textContent =
          (Math.max(0, tripRun.route.length - tripRun.route.progress) / 1000).toFixed(1) + ' 公里';
        game.screen.gap(tripBar.querySelector('.gap'), tripRun.target, tripRun.time, tripRun.route.progress);
      }
    }
    if (ui.screen === 'home' && !transferring) {
      if (!homeArc) homeArc = orbitArc();
      const a = homeArc;
      if (a.full) homeBearing += dt * 5;
      else {
        // 只在没被房子、坡挡住的扇区里来回摆
        homeBearing += dt * 4 * a.dir;
        if (homeBearing > a.to) a.dir = -1;
        if (homeBearing < a.from) a.dir = 1;
      }
      photoCam.aim(homeBearing, a.dist, a.height, 24, device.pc ? 1.5 : 0);
    }
    if (!postcardSession && (ui.screen === 'drive' || ui.screen === 'home') && !transferring) {
      // 锁屏回来、首帧编译及临时挂起不应让太阳快进数小时。机位验收时也保持同一时刻。
      env.update(fixedClock ? 0 : Math.max(0, dt), car.x, car.y);
      if (!fixedClock) roadside.sky();
    }
    const race = game.race;
    if (race?.event.special === 'aurora') env.u.curtain.value = race.brightness;
    if (race?.event.cloud) env.u.mist.value = cloudMist(race.event.cloud, car.h);
    if (race?.event.special === 'storm') {
      env.u.mist.value = .00040 + race.stormDensity ** 1.5 * .021;
      env.u.sand.value = .16 + race.stormDensity * .84;
    }
    if (race?.event.special === 'sunset') {
      env.setTime(17.6 + 1.6 * (1 - race.sunAltitude / 13));
      const azimuth = car.heading + .105;
      sun.set(Math.sin(azimuth), Math.tan(race.sunAltitude * rad), -Math.cos(azimuth)).normalize();
      env.colour();
    }
    sound.planeGap = race?.event.special === 'plane' ? race.rival - race.course.progress : Infinity;
    if (audio && now >= ambientAt) {
      ambientAt = now + 150;
      const i = Math.round((car.x - geo.x) / 200), j = Math.round((car.y - geo.y) / 200);
      const distance = (geo.coast[i + j * geo.w] - 127) * 3;
      const shore = geo.relief.coastal.value ? geo.relief.sample(car.x, car.y, distance, 1) : distance;
      sound.surf = Math.max(0, 1 - Math.abs(shore) / 370) ** 2;
      surroundings(sound, car, ground, env.season());
      sound.stream = land.riverVolume(car.x, car.y);
    }
    roadContact(sound, car);
    Object.assign(sound, {
      mode: rewind.on ? 'quiet' : ui.screen !== 'drive' ? (ui.screen === 'pause' || ui.screen === 'map' ? 'quiet' : 'menu') : transferring || postcardSession ? 'quiet' : 'drive',
      car: car.core, x: car.x, y: car.y, race: game.race, roads: ground.roads, traffic: game.race ? life.list() : nearCars(), splashes: car.splashes,
      animals: life.animals.nearby, heading: car.heading, horn:car.horn,
      stalled: !!car.stall, cabin: mode === 'cockpit', wiper: car.wiperSound, seconds: env.u.seconds.value,
      wet: env.u.wetness.value, flakes: env.u.flakes.value, snow: env.u.roadWx.value.y,
      wind: env.u.wind.value, rain: env.u.rain.value, sand: env.u.sand.value,
    });
    audio?.frame(dt, sound);
    // 地图和暂停页的世界时钟已停。等时域抗锯齿收敛一轮后保留末帧，
    // 手柄、音乐、后台加载和地图操作仍跟随浏览器刷新。
    const frozen = ui.screen === 'pause' || ui.screen === 'map' ||
      (ui.screen === 'shell' && document.body.classList.contains('opaque'));
    if (!frozen || snap || transferring || postcardSession || geo.pending.size || sites.pending || jobs.queue.length) restingFrames = 0;
    else if (++restingFrames > 8) {
      ui.tick(now);
      frameCount++;
      requestAnimationFrame(tick);
      return;
    }
    gpu.trace?.('game');
    const remainder = Math.min(STEP, accumulator);
    const raceOffset = !rewind.on && race ? race.viewOffset(remainder, STEP) : 0;
    car.beginView(remainder / STEP);
    if (!auto && race?.viewer === car) race.playerView(ground.roads, raceOffset);
    if (auto && race?.phase === 'running' && !race.auto.finish && race.auto.viewYaw != null) {
      const p = race.rivalView(race.auto, ground.roads, raceOffset);
      car.x = p.x;
      car.y = p.y;
      rivalSurface(race, p, ground, false);
      car.h = p.h;
      if (race.event.special !== 'aurora') car.heading = Math.atan2(p.ux, p.uy);
    }
    // 轮辋跟模拟时间转动。暂停时停，倒带时按实际退回的秒数反转。
    updateView(game.race && auto ? dt * playRate : dt, simulatedTime, ui.screen === 'drive' ? wheelTime : 0, raceOffset);
    gpu.trace?.('view');
    if (frameCount % 4 === 0 && !postcardSession) game.draw(), roadside.draw();
    if (frameCount % 20 === 0) paintAccent(car.bodyCoat.value.getHex());
    document.body.classList.toggle('film', film.on);
    ui.tick(now, !transferring && ['chase', 'near', 'hood', 'cockpit'].includes(mode));
    generatePeak = Math.max(generatePeak, generateMs);
    const measureScene = free && profile === 'high' && post.on && ui.screen === 'drive' && !transferring && !postcardSession;
    if (adaptive.limitScene(measureScene ? dtMs : 0)) post.setTier(postTier(profile));
    if (!transferring || (!geo.pending.size && !sites.pending && !jobs.queue.length)) {
      if (transferring) {
        car.endView();
        if (profile === 'high') prepareSiteTextures();
        if (!postcardSession) car.reset(car.x, car.y, car.heading);
        snap = true;
        car.beginView(1);
        updateView(0);
      }
      // 车库等不透明页面盖住世界时，省掉整帧世界渲染
      if (!document.body.classList.contains('opaque')) {
        gpu.trace?.('ui');
        alternate?.();
        const drawAt = performance.now();
        gpu.begin();
        // 湿路使用偶数帧，树影与动物近影在湿路时改到奇数帧。
        const cycle = reflectionFrame++ % 72, phase = cycle % 24;
        updateSunlight(phase);
        gpu.trace?.('shadows');
        // 倒影共用后视镜网格，局部地形补丁照常绘制。
        terrainGrid(true);
        // 停车时探针仍按整轮更新六面，避免固定跳帧饿死其中一面。
        const parked = Math.abs(car.speed) < .3 && mode !== 'photo';
        reflections.update(car.body, streetReflection(), transferring, parked && cycle >= 24 ? 0 : phase);
        const rear = rearGlass(car, camera, profile === 'high' && post.on && effects.reflection && mode === 'cockpit', performance.now(), transferring);
        // 后视镜按时间到期，撞上水面刷新时把水面顺延一帧，湿路急转仍可立即刷新。
        const water = waterDue || (phase % 6 === 3 && !rear);
        waterDue = phase % 6 === 3 && rear;
        wetPass(phase % 2 === 0 && !rear && !water, now);
        mirror(
          camera,
          car.x,
          car.y,
          profile === 'high' && effects.reflection && mode !== 'surface',
          transferring || water,
        );
        gpu.trace?.('mirrors');
        renderWorld();
        gpu.trace?.('render', renderWorld);
        gpu.end();
        submitMs = performance.now() - drawAt;
      }
      if (
        !transferring &&
        settings.quality === 'auto' &&
        settings.frameCap !== '30' &&
        !forcedTier(params.get('quality')) &&
        dtMs > 0 &&
        ui.screen === 'drive'
      ) {
        const next = adaptive.sample(profile, dtMs / 1000);
        if (next !== profile) resolution(next);
      }
      if (transferring) {
        transferring = false;
        // 地形和地标已就绪。本帧更新视角新增的车流任务不应拖延下一段旅程。
        readyMs = performance.now() - teleportAt;
        drawProgress(1);
        curtain.hide();
        const done = waiting;
        waiting = null;
        done?.();
        previous = 0;
      }
    } else {
      drawProgress(geo.pending.size ? 0.35 : 0.84);
      jobs.wake();
    }
    car.endView();
    perf.frame(now, dtMs, performance.now() - tickAt, settings.frameCap === 'max' ? 60 : +settings.frameCap);
    frameCount++;
    if (auto && Math.abs(car.speed) > 1) {
      const k = geo.key(Math.floor(car.x / 3840), Math.floor(car.y / 3840));
      if ((drive || geo.detailFiles.has(k)) && !geo.loaded.has(k)) misses++;
      if (drive) {
        const [x, y] = aheadOnRoute(nav, Math.max(30, Math.abs(car.speed) * 2));
        if (!geo.loaded.has(geo.key(Math.floor(x / 3840), Math.floor(y / 3840)))) aheadMisses++;
      }
      const q = roads.nearest(car.x, car.y, 14) || roads.nearest(car.x, car.y, 100);
      routeMaxError = Math.max(routeMaxError, q ? q.d : 100);
    }
    if (!output.hidden && now - debugAt > 250) {
      const s = stats();
      output.textContent =
        Math.round(s.speedKmh) +
        ' km/h   ' +
        (s.ref || '') +
        ' ' +
        s.surface +
        '\n' +
        s.lat.toFixed(4) +
        '  ' +
        s.lon.toFixed(4) +
        '\n' +
        dtMs.toFixed(1) +
        ' ms   ' +
        s.drawCalls +
        ' draw';
      debugAt = now;
    }
    // 浏览器可能在两帧驾驶之间回调多次，按游戏帧放行一张图。
    if (uploads.length) uploads.shift()();
    gpu.trace?.('end');
    if (free && !gpu.ready()) waitForGPU();
    // 不限帧驾驶时队列已空也不等屏幕下一拍，避免起步时多等一次刷新。
    else if (free && ui.screen === 'drive' && !transferring && !postcardSession) setTimeout(scheduleTick, 1);
    else requestAnimationFrame(tick);
  }
  const leave = () => { save(); flushSave(); };
  addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leave();
    audio?.suspend(document.hidden);
    previous = 0;
    accumulator = 0;
  });

  // 让当前档着色器的编译和地块的生成重叠。
  const animals = profile === 'high' ? ['sheep','horse'].map(life.animals.warm) : [];
  if (profile === 'high') {
    renderer.setRenderTarget(post.target);
    prepareRoad(false);
    for (const mesh of animals) renderer.compile(mesh, camera, scene);
    renderer.setRenderTarget(null);
  } else {
    renderer.setRenderTarget(post.target);
    if (profile === 'mid' || requested === 'auto') renderer.compile(scene, camera);
    else for (const root of [land.mesh, road.mesh, car.body]) renderer.compile(root, camera, scene);
    renderer.setRenderTarget(null);
  }
  drawProgress(0.94);
  // 地形瓦片可能在两帧之间全部到齐，先前排队的道路会取消。最新版本至少构建一轮再交车。
  let bootTerrain;
  do {
    bootTerrain = geo.version;
    ground.update(car.x, car.y);
    updateView(0);
    await frame();
  } while (bootTerrain !== geo.version || geo.pending.size || sites.pending || jobs.queue.length);
  car.reset(car.x, car.y, car.heading);
  snap = true;
  boot = false;

  timings.bootGenerationPeakMs = jobs.peak;
  timings.bootSlices = { ...jobs.slowest };
  timings.pixelSlices = { ...geo.pixelSlices };
  jobs.peak = generatePeak = 0;
  updateView(0);
  timings.sceneReadyMs = performance.now();
  updateSunlight();
  prepareAlternate();
  prepareWorld(scene);
  // 倒影目标使用线性颜色；在交出操控前编译水中和街窗中可见的地标材质。
  if (profile === 'high') {
    reflections.prepare(sites.materials, camera);
    prepareSiteTextures();
  }
  timings.firstDrawStartMs = performance.now();
  terrainGrid(true);
  reflections.update(car.body, streetReflection(), false);
  renderWorld();
  timings.firstDrawMs = performance.now() - timings.firstDrawStartMs;
  const gl = renderer.getContext(),
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  // 趁首帧 GPU 提交期间初始化连击分数的本地数字格式。
  (0).toLocaleString();
  if (device.pc) prepareOutput();
  if (fence) {
    let status;
    while ((status = gl.clientWaitSync(fence, 0, 0)) === gl.TIMEOUT_EXPIRED) await frame();
    gl.deleteSync(fence);
    if (status === gl.WAIT_FAILED) throw Error('首帧 GPU 同步失败');
  }
  await frame();
  timings.gpuPresentWaitMs = performance.now() - timings.firstDrawStartMs - timings.firstDrawMs;
  timings.firstFrameMs = performance.now();
  // 出生点在首帧前已经等过地形队列，后续路牌和导航任务不应推迟就绪读数。
  readyMs = timings.firstFrameMs - teleportAt;
  photos.change(profile).catch(console.error);
  console.info('M1 加载', timings);
  drawProgress(1);
  loading.hidden = true;
  // 开机进首页；测量脚本和调试参数直接开车
  const straight = ['auto', 'event', 'at', 'drive', 'debug'].some((k) => params.has(k)) || game.race;
  if (params.has('opening') || (!straight && !params.has('home') && !game.progress.intro && !game.progress.races)) openingShow();
  else ui.show(straight ? 'drive' : 'home');
  firstScene = null;
  if (online) {
    convoy = createConvoy({
      scene, jobs, env, ui, car: () => car, invitation: params.get('room'),
      allowed: () => !game.race && !game.progress.ring && !game.busy && !tripRun && !intro &&
        !drive && !film.on && !transferring && !rewind.on && !postcardSession && !last,
      meet(peer, slot) {
        const gap = 7 * (slot > peer.slot ? slot - 1 : slot);
        const x = peer.x - Math.sin(peer.heading) * gap, y = peer.y - Math.cos(peer.heading) * gap;
        const hit = roads.nearest(x,y,35);
        if (!hit) return false;
        routeRequest++;
        setNav(null);
        place(hit, hit.s.dx * Math.sin(peer.heading) + hit.s.dy * Math.cos(peer.heading) >= 0 ? 1 : -1);
        return true;
      }
    });
    game.convoy = convoy.peers;
  }
  tiltControl();
  audio = createAudio(window);
  on('bump', audio.bump);
  document.addEventListener('click', event => {
    if (event.target.closest?.('button:not([data-key]):not(.shutter)')) audio?.chime('click');
  });
  audio?.race(!!game.race);
  audio?.setVolume(settings.volume);
  audio?.setMusicVolume?.(settings.music ?? 0.55);
  audio?.setMusicMode(settings.musicMode);
  audio?.setRecordings(settings.recordings);
  for (const k of ['engine', 'tyres', 'nature', 'effects']) audio?.setLevel(k, settings[k]);
  for (const k of ['brightness', 'tilt', ...Object.keys(effects)]) applySetting(k);
  window.__g = {
    stats,
    renderer,
    game,
    lineup,
    vehicle: () => car,
    car: (target) => switchCar(target),
    event: (key) => game.start(key, true),
    traceFrame(mark) { gpu.trace = mark; },
    gpuFrames: gpu.request,
    traffic: () => life.nearby(car),
    save,
    load,
    reset: () => load(fresh(edgeCount)),
    ui: ui.show,
    route: runRoute,
    trip: () => tripRun,
    roam: (kind, rare) => (kind ? roadside.raise(kind, !!rare) : 0, roadside),
    opening: () => intro,
    replay: openingShow,
    film,
    finale: finaleShow,
    ceremony,
    shell: (name) => ui.openShell(name, "home"),
    rewind: () => { startRewind(); return rewind; },
    navigate: (lat, lon) => {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw Error('坐标无效');
      return navigate(snapRoad(roads, ...project(lat, lon)));
    },
    teleport: (...args) => {
      game.progress.ring = null;
      if (game.race) game.leave();
      routeRequest++;
      if (drive) finishDrive('传送');
      setNav(null);
      teleport(...args);
    },
    setTime,
    setSeason,
    setWeather,
    setEffect(name, on) {
      if (!Object.prototype.hasOwnProperty.call(effects, name)) throw Error('未知画面效果');
      effects[name] = !!on;
      return { ...effects };
    },
    auto: (on) => {
      if (!on) {
        routeRequest++;
        if (drive) finishDrive('已取消自动驾驶');
      }
      auto = !!on;
    },
    shot,
    printSite,
    postcard,
    view,
    measureRate: (n) => {
      playRate = Math.max(1, Math.min(160, Number(n) || 1));
    },
    resetMetrics: () => {
      life.reset();
      jobs.peak = generatePeak = 0;
      car.minimumClearance = Infinity;
      misses = aheadMisses = routeMaxError = 0;
    },
  };
  timings.driveReadyMs = performance.now();
  requestAnimationFrame(tick);
}
startGame().catch((error) => {
  console.error(error);
  output.hidden = false;
  loading.hidden = true;
  output.textContent = '加载失败 · ' + error.message;
});
