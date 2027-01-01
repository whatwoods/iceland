// 辫状河：一块可平铺的水道图，加上按真实流向摆放它的取法。片元和物理（data.js 的 waterDepth）读同一块图、同一套公式，
// 看着是干滩的地方车轮就不溅水。图里顺流是 x、横过来是 y。
export const braidLayer = 14;
const size = 512, along = 1536, across = 768, reach = 32, heading = 16;
let tile;

function rng(seed) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}

/** R 离水边的米数（128 是水边，每米 4 级，向滩上为正），G 有没有水（缩小后就是水面占比），B 滩有多老。 */
function* buildTile() {
  if (tile) return tile;
  const random = rng(20411), span = (a, b) => a + (b - a) * random(), threads = [], dx = along / size;
  const wander = (low, high, gain) => {
    const parts = [];
    for (let m = low; m <= high; m++) parts.push([m, gain / m ** 1.05 * span(.5, 1.2), span(0, 6.283)]);
    return (x) => parts.reduce((sum, [m, a, p]) => sum + a * Math.sin(6.28318 * m * x / size + p), 0);
  };
  // 每一列记下经过的水道，岔流要找得到并回去的那一股。
  const columns = Array.from({ length: size }, () => []);
  const lay = (line) => { threads.push(line); for (const [x, y] of line) columns[x].push(y); };
  // 主流：三股，宽窄差好几倍，常常撞到一起。
  for (const base of [95, 360, 600]) {
    yield;
    const path = wander(1, 17, 66), wide = wander(3, 24, 13), line = [];
    for (let x = 0; x < size; x++) line.push([x, base + path(x), Math.max(1.8, (base === 360 ? 11 : 6) + wide(x))]);
    lay(line);
  }
  // 岔流：从一股上分出来，绕过心滩，并进另一股；一级比一级短、比一级细。
  const near = (x, y, aim) => {
    let best = Infinity, to = y;
    for (const b of columns[x]) {
      const d = ((b - y) % across + across * 1.5) % across - across / 2, miss = Math.abs(d - aim);
      if (miss < best) { best = miss; to = y + d; }
    }
    return to;
  };
  for (const [count, shortest, longest, thin, thick, sway, spread] of [[42, 240, 620, 1.4, 5.5, 24, 210], [120, 80, 320, .7, 2.2, 15, 90]]) {
    const parents = threads.length;
    for (let i = 0; i < count; i++) {
      yield;
      const line = threads[Math.floor(random() * parents)], [x0, y0] = line[Math.floor(random() * line.length)];
      const aim = span(-spread, spread), steps = Math.round(Math.max(span(shortest, longest), 1.7 * Math.abs(aim)) / dx);
      const y1 = near((x0 + steps) % size, y0, aim);
      if (Math.abs(y1 - y0) > steps * dx * .8) continue;
      const bend = wander(3, 21, sway), bump = span(-1, 1) * sway * 1.4, wide = wander(4, 17, thick), out = [];
      for (let k = 0; k <= steps; k++) {
        const t = k / steps, s = t * t * (3 - 2 * t), loose = Math.sin(Math.PI * t);
        out.push([(x0 + k) % size, y0 + (y1 - y0) * s + loose * (bump + bend(x0 + k)), Math.max(thin * .5, (thin + thick) / 2 + .55 * wide(x0 + k))]);
      }
      lay(out);
    }
  }
  const edge = new Float32Array(size * size).fill(reach), old = new Float32Array(size * size).fill(1), dy = across / size;
  for (const [index, line] of threads.entries()) {
    const share = index < 3 ? 1 : .45;
    for (let k = 0; k < line.length; k++) {
      if (k % 32 === 0) yield;
      const [x, y, half] = line[k], a = line[Math.max(0, k - 1)], b = line[Math.min(line.length - 1, k + 1)];
      const c = 1 / Math.hypot(1, (b[1] - a[1]) / (2 * dx)), far = (half + reach * 1.6) / c;
      for (let j = Math.floor((y - far) / dy); j <= (y + far) / dy; j++) {
        const i = (j % size + size) % size * size + x, d = Math.abs(j * dy - y) * c - half;
        if (d < edge[i]) edge[i] = d;
        old[i] = Math.min(old[i], Math.max(0, d) / (reach * 1.6 * share));
      }
    }
  }
  const result = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    if (i % 4096 === 0) yield;
    result[i * 4] = Math.round(128 + 4 * edge[i]);
    result[i * 4 + 1] = 255 * Math.min(1, Math.max(0, .5 - edge[i] / 2));
    result[i * 4 + 2] = 255 * old[i];
    result[i * 4 + 3] = 255;
  }
  tile = result;
  return tile;
}

// 物理和水文图层要同步读完整水道，画面先用到时则分帧生成。
function braidTile() {
  if (!tile) {
    const work = buildTile();
    while (!work.next().done) {}
  }
  return tile;
}
export function* braidSwatch() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }), image = ctx.createImageData(size, size);
  image.data.set(yield* buildTile());
  ctx.putImageData(image, 0, 0);
  return canvas;
}

// 低、中档的材质图集缩到 128、256，窄水道会被邻近的干滩平均掉。
// 地图水文层的末尾另存原尺寸水边距离。多留一圈对侧的像素，跨图块也能做双线性插值。
export const braidRows = size + 2;
export function packBraidEdge(target, width) {
  if (width < braidRows || target.length < braidRows * width) throw Error('辫状河水边图超出水文图层');
  const data = braidTile(), stride = size * 4;
  for (let j = -1; j <= size; j++) {
    const from = ((j + size) % size) * stride, row = (j + 1) * width;
    target[row] = data[from + stride - 4];
    for (let i = 0; i < size; i++) target[row + i + 1] = data[from + i * 4];
    target[row + size + 1] = data[from];
  }
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const swell = (x, y) => 4.2 * Math.sin(x * .0043 + 1.7 * Math.sin(y * .0031)) + 3.4 * Math.sin(y * .0057 + 2 * Math.sin(x * .0019)) - 2.4;
/** 物理用：离水边多少米，正数在滩上。q 是减过 (500000, 400000) 的米数，codes 取流向格的一格。 */
function shoreOf(qx, qy, corners, scale) {
  const data = braidTile();
  let sum = 0, total = 0;
  for (const [code, share] of corners) {
    if (code < 1 || share <= 0) continue;
    const way = Math.floor((code % 128 - 1) * heading / 126 + .5) % heading, a = way * 2 * Math.PI / heading - Math.PI, c = Math.cos(a), s = Math.sin(a);
    const u = (qx * c + qy * s) * scale / along * size - .5, v = (qy * c - qx * s) * scale / across * size - .5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j;
    const at = (x, y) => data[((y % size + size) % size * size + (x % size + size) % size) * 4];
    sum += share * ((at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g);
    total += share;
  }
  return total ? ((sum / total - 128) / 4 + swell(qx * scale, qy * scale)) / scale : -reach;
}
// 天然河槽沿用辫流的深度坡度。过水后有浅滩，主槽足够深才能触发救援。
export function channelDepth(edge) {
  return edge > 0 ? 0 : .06 - edge * .10;
}
/** 画面上这里是露出水面的石滩时返回 0，否则返回水道里的水深上限（米）。cover 是百米水域格的占比。 */
export function braidDepth(x, y, cover, height, code) {
  const g = x / 400 - .5, h = y / 400 - .5, i = Math.floor(g), j = Math.floor(h), f = g - i, k = h - j;
  const cells = [code(i, j), code(i + 1, j), code(i, j + 1), code(i + 1, j + 1)];
  const soft = [(1 - f) * (1 - k), f * (1 - k), (1 - f) * k, f * k];
  let river = 0, silt = 0;
  cells.forEach((c, n) => { const w = soft[n] + .04; if (c > 0) river += w; if (c > 127) silt += w; });
  const wide = smooth(.12, .45, silt / Math.max(.01, river)) * smooth(.04, .16, river) * (1 - smooth(60, 130, height));
  const narrow = smooth(.12, .45, river) * (1 - smooth(.80, .93, cover)) * (1 - wide);
  if (wide + narrow < .05) return Infinity;
  const a = smooth(.3, .7, f), b = smooth(.3, .7, k), share = [(1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b].map((v) => v + .002);
  const [cx, cy] = code.origin, shore = shoreOf(x + cx - 5e5, y + cy - 4e5, cells.map((c, n) => [c, share[n]]), wide > .5 ? 1 : 2.6) - 34 * (1 - Math.max(wide, narrow));
  return channelDepth(shore);
}

// 交错浅滩和车轮水深用同一组百米水域格。植被材质会扰动格子，并用平滑曲线混色。
// 恢复实际位置的双线性权重，仅在扰动跨过格线时补读地类。
export const braidCoverGLSL = `
float braidCover(vec2 point,vec2 base,ivec4 ids){
 vec2 q=(point-gridOrigin)/100.,u=fract(q),at=gridOrigin+floor(q)*100.;
 if(any(notEqual(base,at)))ids=ivec4(classAt(at),classAt(at+vec2(100.,0.)),classAt(at+vec2(0.,100.)),classAt(at+100.));
 vec4 wet=vec4(lessThan(ids,ivec4(2)));
 return mix(mix(wet.x,wet.y,u.x),mix(wet.z,wet.w,u.x),u.y);
}`;

/** 片元用。要求前面已有 photoResponse、mapByte、gridOrigin、hydroSize。 */
export const braidGLSL = `
const vec2 braidWay[${heading}]=vec2[${heading}](${Array.from({ length: heading }, (_, k) => { const a = k * 2 * Math.PI / heading - Math.PI; return `vec2(${Math.cos(a).toFixed(9)},${Math.sin(a).toFixed(9)})`; }).join(',')});
uniform bool fineBraid;
// 河水的泥沙、坡降和水道共用同一组流向格。code 的最高位标记泥沙，其余位表示流向。
struct RiverGrid{ivec2 base;vec2 f;vec4 code,way;};
RiverGrid riverGrid(vec2 point){
 vec2 g=(point-gridOrigin)/400.-.5;ivec2 i=ivec2(floor(g));
 vec4 c=floor(255.*vec4(mapByte(i,hydroSize,0),mapByte(i+ivec2(1,0),hydroSize,0),mapByte(i+ivec2(0,1),hydroSize,0),mapByte(i+1,hydroSize,0))+.5);
 return RiverGrid(i,fract(g),c,mod(floor((mod(c,128.)-1.)*${heading}./126.+.5),${heading}.));
}
// 34 米水波格的任一角点都在当前片元的四个 400 米流向格内。
int riverCode(RiverGrid grid,vec2 at){
 ivec2 cell=ivec2(floor((at-gridOrigin)/400.))-grid.base;
 return int(grid.code[cell.x+cell.y*2]);
}
vec4 riverWeights(vec2 f){return vec4((1.-f.x)*(1.-f.y),f.x*(1.-f.y),(1.-f.x)*f.y,f.x*f.y);}
// 百米水域格也盖住两岸的坡脚。只有顺流落差能激起白水，横坡露出湿砾石。
// 凹河床留水，凸起的岸肩提前露出。方向先按四格混合，跨格时河岸不会突然换边。
float riverBank(RiverGrid grid,vec3 normal,float bend,float grain,float amount,float cover,inout float grade){
 if(amount<.01)return 0.;
 vec4 weight=riverWeights(grid.f)*step(.5,grid.code);
 vec2 dir=vec2(0.);
 for(int i=0;i<4;i++)dir+=weight[i]*braidWay[int(grid.way[i])];
 dir/=max(.01,length(dir));
 vec2 down=vec2(normal.x,-normal.z)/max(.2,normal.y);
 float along=max(0.,dot(down,dir)),across=abs(dot(down,vec2(-dir.y,dir.x)));
 grade=mix(grade,along,amount);
 float bank=across+.44*bend+.026*(grain-.5);
 // 百米格基础水深为 (cover-.48)*.82 米，横坡的岸石在约 11–21 厘米间淡出。
 // 流向格与局部河谷不一致时，缓流深水也要留在河槽里。
 float edge=1.-smoothstep(.62,.74,cover);
 return amount*edge*smoothstep(.025,.115,bank);
}
vec3 braidCell(vec2 q,float way,vec2 dx,vec2 dy){
 // 方向查表：显卡的 cos、sin 只准到千分之几度，乘上几十公里的坐标会差出好几米，和物理对不上。
 vec2 r=braidWay[int(way)];
 mat2 M=mat2(r.x,-r.y,r.y,r.x);
 const vec2 k=1./vec2(${along}.,${across}.);
 vec2 uv=M*q*k;
 vec3 tap=textureGrad(photoResponse,vec3(uv,${braidLayer}.),M*dx*k,M*dy*k).rgb;
 if(fineBraid){
   float span=max(length(dx),length(dy));
   if(span<7.){
     vec2 dim=vec2(textureSize(geoMaps,0).xy);
     vec2 pos=vec2(1.,dim.y-${size + 1}.)+fract(uv)*${size}.;
     float edge=textureLod(geoMaps,vec3(pos/dim,3.),0.).r;
     tap.x=mix(edge,tap.x,smoothstep(3.,7.,span));
   }
 }
 return tap;
}
// 返回 (离水边的米数, 水面占比, 滩有多老)。流向格 400 米一格，方向归成十六个，相邻格多半同向，水道一路接得上；只在转向的格边上过渡。
vec3 braidAt(RiverGrid grid,vec2 point,float scale,vec2 dx,vec2 dy){
 vec2 q=(point-vec2(500000.,400000.))*scale;
 vec4 w=(riverWeights(smoothstep(.3,.7,grid.f))+.002)*step(.5,grid.code);
 float total=dot(w,vec4(1.));
 if(total<.001)return vec3(-${reach}.,1.,0.);
 vec4 way=grid.way;
 vec3 sum=vec3(0.);
 for(int k=0;k<4;k++){
  float share=dot(w,vec4(lessThan(abs(way-way[k]),vec4(.5))));
  for(int n=0;n<k;n++)if(abs(way[n]-way[k])<.5&&w[n]>0.)share=0.;
  if(share<=0.||w[k]<=0.)continue;
  sum+=share*braidCell(q,way[k],dx*scale,dy*scale);
 }
 sum/=total;
 float swell=4.2*sin(q.x*.0043+1.7*sin(q.y*.0031))+3.4*sin(q.y*.0057+2.*sin(q.x*.0019))-2.4;
 return vec3(((sum.r*255.-128.)/4.+swell)/scale,clamp(sum.g*(1.-.10*swell),0.,1.),sum.b);
}`;
