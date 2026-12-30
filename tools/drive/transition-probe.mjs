// 只由验收脚本注入独立的临时页面，不进入运行包。
// 记录 GL 明确申请的顶点、索引及不可变纹理大小，未计驱动、程序、帧缓冲和对齐开销。
export function allocationProbe(buffersOnly, countBytes = true) {
  const gl = WebGL2RenderingContext.prototype;
  if (buffersOnly) {
    const get = gl.getExtension;
    gl.getExtension = function (name) {
      const ext = get.call(this, name);
      if (name === 'WEBGL_multi_draw' && ext) {
        for (const method of ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL'])
          ext[method] = () => {};
      }
      return ext;
    };
    for (const name of ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced', 'drawRangeElements'])
      gl[name] = () => {};
  }
  if (!countBytes) return;
  const bindings = new Map(), sizes = new WeakMap(), formats = new Map();
  for (const [size, names] of [
    [1, 'R8 R8UI R8I'], [2, 'R16F R16UI R16I RG8 RG8UI DEPTH_COMPONENT16'], [3, 'RGB8 SRGB8'],
    [4, 'RGBA8 SRGB8_ALPHA8 R32F RG16F R32UI RG16UI DEPTH_COMPONENT24 DEPTH_COMPONENT32F DEPTH24_STENCIL8'],
    [8, 'RGBA16F RG32F RGBA16UI'], [16, 'RGBA32F RGBA32UI'],
  ]) for (const name of names.split(' ')) formats.set(gl[name], size);
  let live = 0, peak = 0, unit = gl.TEXTURE0;
  const resize = (key, size) => {
    if (!key) return;
    live += size - (sizes.get(key) || 0);
    peak = Math.max(peak, live);
    sizes.set(key, size);
  };
  const watch = (name, record) => {
    const orig = gl[name];
    gl[name] = function (...args) {
      record(...args);
      return orig.apply(this, args);
    };
  };
  watch('activeTexture', n => { unit = n; });
  watch('bindTexture', (target, obj) => bindings.set(target + '/' + unit, obj));
  watch('bindBuffer', (target, obj) => bindings.set(target, obj));
  watch('deleteTexture', obj => resize(obj, 0));
  watch('deleteBuffer', obj => resize(obj, 0));
  watch('bufferData', (target, data, usage, at = 0, n = 0) => {
    const step = data?.BYTES_PER_ELEMENT || 1;
    resize(bindings.get(target), typeof data === 'number' ? data : n ? n * step : (data?.byteLength || 0) - at * step);
  });
  for (const name of ['texStorage2D', 'texStorage3D']) {
    watch(name, (target, levels, format, w, h, d = 1) => {
      if (!formats.has(format)) throw Error('未知纹理格式 ' + format);
      let bytes = 0;
      for (let i = 0; i < levels; i++) {
        const depth = target === gl.TEXTURE_3D ? Math.max(1, d >> i) : d;
        bytes += Math.max(1, w >> i) * Math.max(1, h >> i) * depth * formats.get(format);
      }
      resize(bindings.get(target + '/' + unit), target === gl.TEXTURE_CUBE_MAP ? 6 * bytes : bytes);
    });
  }
  window.readAllocation = () => {
    const result = { live, peak };
    peak = live;
    return result;
  };
}

// 仅隔离 CPU 工作时使用。保留真实的数据请求、地表生成、相机、车模解码、场景矩阵更新和界面。
export function cpuProbe() {
  window.WebGL2RenderingContext ??= class {};
  window.WebGLRenderingContext ??= class {};
  const gl = { getParameter: () => 'unknown', getExtension: () => null, fenceSync: () => null, flush() {} };
  const context = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    if (kind === 'webgl2' || kind === 'webgl') return gl;
    return context.call(this, kind, ...args);
  };
  window.CPUMarker = class {
    constructor({ canvas }) {
      this.domElement = canvas;
      this.coordinateSystem = 2000;
      this.info = { memory: { geometries: 0, textures: 0 }, render: { frame: 0, calls: 0, triangles: 0 }, programs: [] };
      this.capabilities = { maxTextureSize: 4096 };
      this.shadowMap = {};
      this.extensions = { has: () => false };
      this.ratio = this.alpha = 1;
      this.w = 720;
      this.h = 405;
      this.rt = null;
    }
    getContext() { return gl; }
    getRenderTarget() { return this.rt; }
    setRenderTarget(target) { this.rt = target; }
    setClearAlpha(a) { this.alpha = a; }
    getClearAlpha() { return this.alpha; }
    setClearColor(color, alpha = 1) { this.color = color?.clone?.() ?? color; this.alpha = alpha; }
    getClearColor(out) { return out.set(this.color ?? 0); }
    getActiveCubeFace() { return 0; }
    getPixelRatio() { return this.ratio; }
    setPixelRatio(r) { this.ratio = r; }
    setSize(w, h) {
      this.w = w;
      this.h = h;
      this.domElement.width = w * this.ratio;
      this.domElement.height = h * this.ratio;
    }
    getSize(v) { return v.set(this.w, this.h); }
    getDrawingBufferSize(v) { return v.set(this.domElement.width, this.domElement.height); }
    compile() {}
    render(scene, camera) {
      this.info.render.frame++;
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
      if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
    }
  };
}
