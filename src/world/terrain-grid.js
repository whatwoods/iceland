// 每圈的外缘与上一级的内缘共用世界坐标。过渡带中的奇数顶点
// 是粗网格边或对角线的中点，粗细网格在切换覆盖范围之前已经重合。
export const terrainGridGLSL = `
float ringExtent(float s){
  if(s<16. || s>(ringHalf==12.?2048.:512.))return ringHalf;
  if(ringHalf==12.)return s>256.?16.:28.;
  return s>256.?40.:72.;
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

// 中远几圈加密：一到九公里的山脊线按 16 至 128 米的网格画。道路近处仍使用相同的米格。
export function ringExtent(s, half) {
  if (s < 16 || s > (half === 12 ? 2048 : 512)) return half;
  if (half === 12) return s > 256 ? 16 : 28;
  return s > 256 ? 40 : 72;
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
export function groundFrustum(camera, out) {
  const m = camera.matrixWorld.elements, p = camera.projectionMatrix.elements;
  const fx = -m[8], fz = -m[10];
  let left = Infinity, right = -Infinity;
  for (let i = 0; i < 4; i++) {
    const u = ((i & 1 ? 1 : -1) + p[8]) / p[0], v = ((i & 2 ? 1 : -1) + p[9]) / p[5];
    const x = fx + u*m[0] + v*m[4], z = fz + u*m[2] + v*m[6];
    const forward = x*fx + z*fz;
    if (forward <= 0 || !camera.isPerspectiveCamera) return out.set(0,0,0,0);
    const side = (fx*z - fz*x) / forward, length = Math.hypot(x,z);
    if (side < left) { left = side; out.x = -z/length; out.y = x/length; }
    if (side > right) { right = side; out.z = z/length; out.w = -x/length; }
  }
  return out;
}
