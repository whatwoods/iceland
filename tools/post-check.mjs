// node tools/post-check.mjs。用真实 WebGL2 对照独立提交和连续提交，覆盖历史帧、测光与泛光。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');

function check() {
  const renderer = new T.WebGLRenderer({ antialias: false, alpha: false });
  renderer.setSize(193, 107);
  const gl = renderer.getContext(), scene = new T.Scene(), camera = new T.PerspectiveCamera(61, 193 / 107, .22, 62000);
  const body = new T.Mesh(new T.BoxGeometry(2, 1.6, 4), new T.MeshBasicMaterial({ color: 0x485d77 }));
  const lamp = new T.Mesh(new T.BoxGeometry(.2, .1, .1), new T.MeshBasicMaterial({ color: new T.Color(8, .18, .06) }));
  body.position.set(0, -.7, -6);
  lamp.position.set(.75, -.1, 2);
  body.add(lamp);
  scene.add(body);
  scene.background = new T.Color(.08, .12, .25);
  const normal = renderer.render, direct = renderer.renderBufferDirect;
  let separate = false, renders = 0, resolved;
  renderer.render = function (object, camera) {
    renders++;
    normal.call(this, object, camera);
  };
  // 对照组用独立的全屏面，强制每一步重新建立相机和材质状态。
  const single = new T.Mesh();
  single.frustumCulled = false;
  renderer.renderBufferDirect = function (cam, world, geometry, material, object, group) {
    if (material.uniforms?.uHistory) resolved = this.getRenderTarget();
    if (separate && material !== object.material) {
      single.geometry = geometry;
      single.material = material;
      this.render(single, cam);
    } else direct.call(this, cam, world, geometry, material, object, group);
  };
  const posts = [createPost(renderer),createPost(renderer)];
  for (const post of posts) post.carBox({ panels: { body }, wheels: [] });
  const images = posts.map(() => new Uint8Array(193 * 107 * 4));
  const high = { on:true, taa:true, samples:0, bloom:5, pixels:193 * 107 };
  const counts = [0,0];
  let frames = 0, changed = 0, maxDelta = 0;
  for (const tier of [high, { ...high, pixels:12000 }, { ...high, taa:false, samples:4, bloom:4 }, { ...high, on:false }, high]) {
    for (const post of posts) post.setTier(tier);
    for (let i = 0; i < 8; ++i) {
      camera.position.x = Math.sin(i * .3) * .45;
      scene.background.multiplyScalar(i === 1 ? .06 : i === 5 ? 1/.06 : 1);
      const daylight = i > 0 && i < 5 ? .08 : 1;
      const sun = i % 2 ? null : new T.Vector3(.28, .12, -1);
      for (const [k,post] of posts.entries()) {
        if (i === 4) post.reset();
        renders = 0;
        separate = k === 0;
        post.render(scene, camera, body, { daylight, time:i/60, dt:1/60, sun, still:i === 7 ? 4 : 0 });
        if (renderer.getRenderTarget() || !renderer.autoClear) throw Error('后期未释放目标或恢复清屏');
        counts[k] += renders;
        gl.readPixels(0, 0, 193, 107, gl.RGBA, gl.UNSIGNED_BYTE, images[k]);
      }
      for (let p = 0; p < images[0].length; p+=4) {
        const a = images[0], b = images[1];
        if (a[p] > a[p+2] * 1.4) changed++;
        for (let j = p; j < p + 3; ++j) maxDelta = Math.max(maxDelta, Math.abs(a[j] - b[j]));
      }
      frames++;
    }
  }
  // 相机和另一台车一起走，屏幕上的车应与静止机位一致。对照组只用道路运动，必然取错历史。
  scene.remove(body);
  const sample = new T.Mesh(new T.PlaneGeometry(3.5, 2), new T.ShaderMaterial({
    vertexShader:'varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec2 p;uniform float alpha;
      void main(){float bands=.5+.45*sin(p.x*104.+p.y*25.);
        gl_FragColor=vec4(bands,.21,1.-bands,alpha);}`,
    uniforms:{ alpha:{value:1} }
  }));
  scene.add(sample);
  // 用实车尾雾的混合配置叠一层已知浓度的雾。普通透明混合会把第六辆改写成第五辆。
  const trail = new T.Scene();
  wake(trail, { u:{} });
  const mist = new T.Mesh(sample.geometry, trail.children[0].material);
  mist.material.vertexShader = sample.material.vertexShader;
  mist.material.fragmentShader = 'void main(){gl_FragColor=vec4(.42,.48,.52,.16);}';
  mist.frustumCulled = false;
  scene.add(mist);
  scene.background.setRGB(.18,.17,.16);
  const test = [posts[0],posts[1],createPost(renderer)];
  const capture = test.map(() => new Uint8Array(193*107*4)), drivers = [{},{}];
  for(const post of test) { post.setTier(high); post.reset(); }
  let correct = 0, untracked = 0, maximum = 0;
  for (let i = 0; i < 16; i++) {
    mist.visible = i > 9;
    for (const [k,post] of test.entries()) {
      const x = k ? i*.18 : 0, z = k ? -i*.25 : 0;
      camera.position.set(x,0,z);
      sample.position.set(x,0,z-4);
      sample.updateMatrix();
      const slot = k === 1 ? post.rival(drivers[+(i>=8)], i<8?0:5, sample.matrix) : 0;
      sample.material.uniforms.alpha.value = slot ? -4*slot : 1;
      mist.position.set(x,0,z-3.99);
      if(i===8)post.reset();
      separate=false;
      post.render(scene,camera,null,{dt:1/60,time:0,daylight:1});
      gl.readPixels(0,0,193,107,gl.RGBA,gl.UNSIGNED_BYTE,capture[k]);
    }
    for(let j=0;j<capture[0].length;++j) {
      const d=Math.abs(capture[1][j]-capture[0][j]);
      maximum=Math.max(maximum,d);
      correct+=d;
      untracked+=Math.abs(capture[2][j]-capture[0][j]);
    }
  }
  if(!untracked || correct > untracked*.02)throw Error('对手车重投影残差 '+correct+' / '+untracked+' 最大值 '+maximum);
  // 车向右驶过。左缘外侧的第一列已露出路面，邻像素仍是亮车身，单靠颜色范围无法排除上一帧的车。
  scene.remove(mist);
  scene.background.setRGB(.1,.1,.1);
  camera.position.set(0,0,0);
  sample.material.fragmentShader = `uniform float edge;
    void main(){if(gl_FragCoord.x<edge)discard;gl_FragColor=vec4(.82,.38,.15,-4.);}`;
  sample.material.uniforms.edge = {value:0};
  sample.material.needsUpdate = true;
  const post = test[1], pixel = new Uint16Array(8);
  post.reset();
  let exposed = 0, surface = 1;
  for (let i=0; i<12; ++i) {
    const edge = 80+i*3;
    sample.position.set(i*.13,0,-4);
    sample.updateMatrix();
    sample.material.uniforms.edge.value = edge;
    post.rival(drivers[0],0,sample.matrix);
    post.render(scene,camera,null,{dt:1/60,time:0,daylight:1});
    renderer.readRenderTargetPixels(resolved,edge-1,53,2,1,pixel);
    exposed = Math.max(exposed,T.DataUtils.fromHalfFloat(pixel[0]));
    surface = Math.min(surface,T.DataUtils.fromHalfFloat(pixel[4]));
  }
  if (!(exposed < .18 && surface > .48)) throw Error('露出的路面和车身亮度 '+exposed+' / '+surface);
  // 轮廓在半像素上，只有取样相位变动时仍需抗锯齿。
  const edgeValues = [];
  sample.position.x = 0;
  sample.updateMatrix();
  sample.onBeforeRender = (_, __, cam) => {
    sample.material.uniforms.edge.value = 96.5-cam.projectionMatrix.elements[8]*193/2;
  };
  post.reset();
  for (let i=0; i<24; ++i) {
    post.rival(drivers[0],0,sample.matrix);
    post.render(scene,camera,null,{dt:1/60,time:0,daylight:1});
    if (i<16) continue;
    renderer.readRenderTargetPixels(resolved,96,53,1,1,pixel);
    edgeValues.push(T.DataUtils.fromHalfFloat(pixel[0]));
  }
  const shimmer = Math.max(...edgeValues) - Math.min(...edgeValues);
  if (shimmer > .25) throw Error('亚像素边缘抖动 '+shimmer+' '+edgeValues);
  // 关闭暗角和颗粒，纯色画面的四角与中心只应剩下输出抖动。锐化邻点越界取零会产生亮边。
  scene.remove(sample);
  scene.background.setRGB(.25,.25,.25);
  post.uniforms.uK.value.z = post.uniforms.uK.value.w = 0;
  post.setTier({ ...high, pixels:12000 });
  post.reset();
  for (let i=0; i<4; ++i) post.render(scene,camera,null);
  const flat = capture[0];
  gl.readPixels(0,0,193,107,gl.RGBA,gl.UNSIGNED_BYTE,flat);
  const center = flat[4*(53*193+96)];
  const corners = Math.max(...[0,192,106*193,107*193-1].map(p => Math.abs(flat[4*p]-center)));
  if (corners > 2) throw Error('低分辨率重建后四角亮度偏差 '+corners);
  return { frames, counts, maxDelta, changed, correct, untracked, maximum, exposed, surface, shimmer, corners, error:gl.getError(), supported:posts[0].supported };
}

const server = await createServer({ configFile:false, appType:'custom', logLevel:'error',
  server:{ host:'127.0.0.1', port:0, hmr:false, watch:null } });
server.middlewares.use('/post.html', async (_,res) => {
  const html = `<!doctype html><link rel="icon" href="data:,"><script type="module">
    import * as T from 'three';
    import { createPost } from '/src/render/index.js';
    import { wake } from '/src/world/wake.js';
    window.check = ${check};
  </script>`;
  res.setHeader('Content-Type','text/html');
  res.end(await server.transformIndexHtml('/post.html',html));
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath:process.env.CHROME_BIN, args:['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(server.resolvedUrls.local[0] + 'post.html');
  await page.waitForFunction(() => window.check);
  const result = await page.evaluate(() => window.check());
  console.log(result);
  assert.deepEqual(errors, []);
  assert.ok(result.supported && !result.error && result.changed > 0);
  assert.ok(result.counts[1] < result.counts[0] / 2);
  assert.equal(result.maxDelta, 0);
} finally {
  await browser?.close();
  await server.close();
}
