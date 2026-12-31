// 每圈的外缘与上一级的内缘共用世界坐标。过渡带中的奇数顶点
// 是粗网格边或对角线的中点，粗细网格在切换覆盖范围之前已经重合。
export const terrainGridGLSL = `
float ringExtent(float s){
  if(s<16. || s>(ringHalf==12.?2048.:512.))return ringHalf;
  if(ringHalf==12.)return s==512.?20.:s>256.?16.:28.;
  return s<=32.?56.:s<=64.?48.:40.;
}
float gridRadius(vec2 v){return max(abs(v.x),abs(v.y));}
vec2 ringCenter(float stepSize){return floor(center/stepSize+.5)*stepSize;}
vec2 gridVertex(vec2 index,float stepSize){
  vec2 parent=ringCenter(2.*stepSize);
  float radius=ringExtent(stepSize)*stepSize;
  return clamp(ringCenter(stepSize)+index*stepSize,parent-radius,parent+radius);
}
float cellStep(vec2 p){
  float s=1.;
  for(int i=0;i<12;i++){
    if(gridRadius(p-ringCenter(2.*s))<=ringExtent(s)*s)break;
    s*=2.;
  }
  return s;
}
float gridHeight(vec2 p,float s){
  float edge=gridRadius(p-center)/s;
  float halfExtent=ringExtent(s);
  float w=smoothstep(halfExtent-min(5.,halfExtent*.25),halfExtent-1.,edge);
  vec2 d=mod(p,2.*s)*vec2(1.,-1.);
  if(all(equal(d,vec2(0.))))w=0.;
  float h=0.;
  int first=w==1.?1:0, end=w==0.?1:3;
  for(int i=first;i<end;i++){
    vec2 at=i==0?p:i==1?p+d:p-d;
    h+=terrain(at)*(i==0?1.-w:.5*w);
  }
  return h;
}`;

// 近处保留米格，过九百米后逐圈减小角分辨率。各环半径须为偶数，才能与父网格共边。
export function ringExtent(s, half) {
  if (s < 16 || s > (half === 12 ? 2048 : 512)) return half;
  // 256 米环的外缘到达 512 米环第 14 格，计入半格中心偏移后，第 15 格才能开始向外混合。
  if (half === 12) return s === 512 ? 20 : s > 256 ? 16 : 28;
  return s <= 32 ? 56 : s <= 64 ? 48 : 40;
}

export function cellStep(x, y, cx, cy, half) {
  let s = 1;
  for (let i = 0; i < 12; i++, s *= 2) {
    const parent = 2 * s;
    const px = Math.abs(x - Math.round(cx / parent) * parent), py = Math.abs(y - Math.round(cy / parent) * parent);
    if (Math.max(px, py) <= ringExtent(s, half) * s) break;
  }
  return s;
}

export function gridHeight(ground, x, y, cx, cy, s, ringHalf) {
  const half = ringExtent(s,ringHalf);
  const edge = Math.max(Math.abs(x-cx), Math.abs(y-cy)) / s;
  const band = Math.min(5,half*.25);
  const dx = Math.abs(x % (2*s)), dy = -Math.abs(y % (2*s));
  if (edge <= half-band || (!dx && !dy)) return ground.height(x,y);
  const parent = .5 * (ground.height(x+dx,y+dy) + ground.height(x-dx,y-dy));
  if (edge >= half-1) return parent;
  const w = (edge-half+band)/(band-1);
  const h = ground.height(x,y);
  return h + (parent-h)*w*w*(3-2*w);
}

// 将视锥的四条边投到水平面。俯瞰、仰视时若看得到正下方或正上方，保留整圈。
export function groundFrustum(camera, out, minAspect = 0) {
  const m = camera.matrixWorld.elements, p = camera.projectionMatrix.elements;
  const px = minAspect ? Math.min(p[0], p[5]/minAspect) : p[0];
  const fx = -m[8], fz = -m[10];
  let left = Infinity, right = -Infinity;
  for (let i = 0; i < 4; i++) {
    const u = ((i & 1 ? 1 : -1) + p[8]) / px, v = ((i & 2 ? 1 : -1) + p[9]) / p[5];
    const x = fx + u*m[0] + v*m[4], z = fz + u*m[2] + v*m[6];
    const forward = x*fx + z*fz;
    if (forward <= 0 || !camera.isPerspectiveCamera) return out.set(0,0,0,0);
    const side = (fx*z - fz*x) / forward, length = Math.hypot(x,z);
    if (side < left) { left = side; out.x = -z/length; out.y = x/length; }
    if (side > right) { right = side; out.z = z/length; out.w = -x/length; }
  }
  return out;
}

// 圆心常驻。各带按方位连续排列，跨零度时拆成开头和结尾两段。
export function selectTerrain(geometry, cone, gap) {
  const { sectors, margins } = geometry.userData;
  const n = (sectors.length - 1) / margins.length, turn = 2 * Math.PI;
  const left = Math.atan2(-cone.x, cone.y), right = Math.atan2(cone.z, -cone.w);
  const width = (right - left + turn) % turn;
  // 两个外扩半平面在相机背后也有交集。带内缘落入交集时要保留整圈。
  const rear = cone.x || cone.y ? Math.sin(width * .5) : 0;
  for (let b = 0; b < margins.length; b++) {
    let pad = 0;
    for (const { step, distance } of margins[b]) {
      // 格心到顶点含网格对齐与外缘钳位，每轴至多 1.5 格。岸浪另留 4 米。
      pad = Math.max(pad, (gap + 4 + 2.13 * step) / distance);
    }
    const base = b*n, head = geometry.groups[2*b+1], tail = geometry.groups[2*b+2];
    head.count = 0;
    tail.start = sectors[base];
    tail.count = sectors[base+n] - tail.start;
    if (pad >= rear) continue;
    const margin = Math.asin(pad);
    const start = ((left - margin) / turn + 1) % 1 * n;
    const first = Math.floor(start), end = Math.ceil(start + (width + 2*margin) / turn * n);
    if (end - first >= n) continue;
    if (end > n) head.count = sectors[base+end-n] - head.start;
    tail.start = sectors[base+first];
    tail.count = sectors[base+Math.min(end,n)] - tail.start;
  }
}

// 实测网格按横带分组，带内的索引逐列排列。相机两侧裁面与每带的交集是连续的列区间。
export function selectPatch(grid, cone, region, x, y) {
  const bands = grid.groups.length, n = grid.userData.segments;
  const step = (region.z-1)*region.w/n;
  const dx = region.x-x, dz = y-region.y;
  for (let b = 0; b < bands; b++) {
    const first = Math.floor(n*b/bands), last = Math.floor(n*(b+1)/bands);
    let left = 0, right = n;
    for (let i = 0; i < 2; i++) {
      const u = i ? cone.z : cone.x, v = i ? cone.w : cone.y;
      // 与主网格一样，海浪位移和取整误差留四米。
      const side = u*dx + v*(dz - (v > 0 ? first : last)*step) + 4;
      if (u > 0) left = Math.max(left, Math.floor(-side/(u*step)));
      else if (u < 0) right = Math.min(right, Math.ceil(-side/(u*step)));
      else if (side < 0) right = 0;
    }
    const range = grid.groups[b];
    range.start = (first*n + Math.min(n,left)*(last-first))*6;
    range.count = Math.max(0,right-left)*(last-first)*6;
  }
}
