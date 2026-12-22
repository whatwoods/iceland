import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { deflateRawSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, defineConfig } from 'vite';

// 开发时的存图接口：页面把画布 POST 过来，存到 shots/<name>.jpg，用来核对各代画面
function devShots() {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
  return {
    name: 'dev-shots',
    configureServer(server) {
      // 测量发行版时直接返回构建出的入口，避免开发热更新中断检查点复测。
      server.middlewares.use((req, res, next) => {
        const pathname = req.url.split('?')[0];
        if (!/^\/(?:dist|data-raw\/(?:m2a2?|m2b2?)-r[12])\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+$/.test(pathname)) return next();
        const file = path.join(dir, '..', pathname.slice(1));
        if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return next();
        const mime = {
          '.html': 'text/html; charset=utf-8',
          '.js': 'application/javascript',
          '.css': 'text/css',
          '.png': 'image/png',
          '.webp': 'image/webp',
          '.json': 'application/json',
        };
        res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(file).pipe(res);
      });
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'POST' || !req.url.startsWith('/__shot/')) return next();
        const name = req.url.slice(8);
        if (!/^[0-9a-z_-]+$/.test(name)) {
          res.statusCode = 400;
          return res.end('bad name');
        }
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, `${name}.jpg`), Buffer.from(body.split(',')[1], 'base64'));
          res.end('ok');
        });
      });
    },
  };
}

// GLSL 需要保留预处理指令的换行；普通的 JS 压缩器会完整保留模板内的注释和缩进。
function shaderSource() {
  return {
    name: 'compact-game-shaders',
    apply: 'build',
    transform(source, id) {
      if (!id.includes('/src/') || !id.endsWith('.js') || !source.includes('`')) return;
      const replacements = [];
      function visit(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'TemplateLiteral' &&
            node.quasis.some(q => /\b(?:vec[234]|mat[234]|uniform|gl_Position)\b/.test(q.value.raw))) {
          for (const q of node.quasis) {
            const raw = q.value.raw;
            const compact = raw.replace(/^[ \t]*\/\/[^\n]*$/gm, '').replace(/^[ \t]+/gm, '').replace(/\n{2,}/g, '\n');
            if (compact !== raw) replacements.push([q.start, q.end, compact]);
          }
        }
        for (const child of Object.values(node)) {
          if (Array.isArray(child)) child.forEach(visit);
          else if (child && typeof child.type === 'string') visit(child);
        }
      }
      visit(this.parse(source));
      for (const [start, end, text] of replacements.sort((a, b) => b[0] - a[0]))
        source = source.slice(0, start) + text + source.slice(end);
      return replacements.length ? source : null;
    },
  };
}

// 小工具容器要求 Chrome 61 能跑的普通脚本：输出 iife，去掉 type=module
function classicScript() {
  return {
    name: 'classic-script',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) =>
        html
          .replace(
            /<script type="module" crossorigin src="([^"]+)"><\/script>/,
            '<script defer src="$1"></script>',
          )
          .replace(/ crossorigin/g, ''),
    },
  };
}

// 先压每辆车的二进制流，再放入发行脚本。切换车辆时只展开所选车型。
function packCarStreams(source) {
  const records=JSON.parse(source.trim().slice('export default '.length,-1));
  for (const model of Object.values(records)) {
    const groups=model.parts ? Object.values(model.parts) : model.proxy ? [model.proxy] : [];
    if (!groups.length) continue;
    const chunks=[], shared=new Map();
    let offset=0;
    for (const streams of groups) {
      for (let i=0;i<streams.length;i++) {
        const encoded=streams[i];
        if (!shared.has(encoded)) {
          if (offset%2) { chunks.push(Buffer.alloc(1)); offset++; }
          const bytes=Buffer.from(encoded,'base64');
          shared.set(encoded,[offset,bytes.length]);
          chunks.push(bytes);
          offset+=bytes.length;
        }
        streams[i]=shared.get(encoded);
      }
    }
    model.packed=deflateRawSync(Buffer.concat(chunks),{level:9}).toString('base64');
  }
  return 'export default '+JSON.stringify(records)+';';
}

// 单独的普通脚本由宿主按序执行，归档中可以分别计量代码与路网。
function dataScripts() {
  const names = ['manifest', 'roads', 'places', 'rivers', 'landuse', 'woodland', 'fleet', 'touring', 'rivals', 'events', 'settlements'],
    urls = {};
  return {
    name: 'island-data',
    apply: 'build',
    enforce: 'pre',
    async buildStart() {
      const codec=await build({configFile:false, publicDir:false, logLevel:'silent',
        build:{write:false, target:['es2017','chrome61'],lib:{entry:fileURLToPath(new URL('./src/car-codec.js',import.meta.url)),
          name:'__island_carInflate',formats:['iife']}}});
      const source=(Array.isArray(codec)?codec[0]:codec).output[0].code;
      urls.codec='js/car-codec-'+createHash('sha256').update(source).digest('hex').slice(0,10)+'.js';
      this.emitFile({type:'asset',fileName:urls.codec,source});
      for (const name of names) {
        const data = fs.readFileSync(new URL('./src/generated/' + name + '.js', import.meta.url), 'utf8');
        const source = ['fleet','touring','rivals'].includes(name) ? packCarStreams(data) : data;
        urls[name] =
          'js/' + name + '-' + createHash('sha256').update(source).digest('hex').slice(0, 10) + '.js';
        this.emitFile({
          type: 'asset',
          fileName: urls[name],
          source: source.replace('export default ', 'window.__island_' + name + '='),
        });
      }
    },
    transform(code, id) {
      if (id.endsWith('/src/car-codec.js')) return 'export default window.__island_carInflate;';
      const name = path.basename(id, '.js');
      if (id.includes('/src/generated/') && names.includes(name))
        return 'export default window.__island_' + name + ';';
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html.replace(
          /(?=<script (?:defer|type="module"))/,
          ['codec',...names].map((name) => '<script defer src="./' + urls[name] + '"></script>').join(''),
        );
      },
    },
  };
}
// 画面里程碑打包时复制 public（含音乐）。
function visualAssets() {
  const source = fileURLToPath(new URL('./public/', import.meta.url));
  return {
    name: 'visual-assets',
    writeBundle({ dir }) {
      fs.cpSync(source, dir, { recursive: true });
      execFileSync('python3',[fileURLToPath(new URL('./tools/data/pack-tiles.py',import.meta.url)),path.join(dir,'data')]);
    },
  };
}
export default defineConfig(({ mode }) => ({
  base: './',
  server: { port: 5351, strictPort: true },
  plugins: [devShots(), shaderSource(), classicScript(), dataScripts(), mode === 'm3' && visualAssets()],
  // 让渲染器直接用页面画布，同时关闭音频模块的音乐和调试入口。
  define: { OffscreenCanvas: 'undefined', __TRACK__: '""', __DEBUG__: 'false' },
  build: {
    copyPublicDir: mode !== 'm3',
    target: ['es2017', 'chrome61'],
    assetsDir: 'js', // 小工具平台会延后加载 assets/ 里的文件，入口脚本不能放那里
    modulePreload: false,
    rolldownOptions: { output: { format: 'iife', codeSplitting: false } },
  },
}));
