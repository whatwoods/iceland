import * as T from 'three';
import { sceneColorType } from '../render/scene-color.js';
import { baseHeightGLSL, detailInner, detailOuter } from './grid.js';
import { fineGLSL } from './fine-relief.js';
import { cloudOcclusionGLSL } from './climate.js';

const size = 160, spacing = 40, span = size * spacing;

export const localSunlightGLSL = `
uniform highp sampler2D sunVisibilityMap;
uniform vec4 sunVisibilityGrid;
vec2 sunlightUV(vec3 world){
 return (vec2(world.x,-world.z)-sunVisibilityGrid.xy)*abs(sunVisibilityGrid.z)+.5;
}
float sunlightCoverage(vec2 uv){
 vec2 r=abs(uv-.5);
 return 1.-smoothstep(.415,.495,max(r.x,r.y));
}
// 高度横跨 RG 两通道，半浮点过滤也会在阴影边界产生阶梯。只在半影内需要完整精度。
vec4 sunlightSample(vec2 uv){
 ivec2 last=textureSize(sunVisibilityMap,0)-1;
 vec2 p=clamp(uv*vec2(last+1)-.5,vec2(0.),vec2(last)),f=fract(p);
 ivec2 a=ivec2(p),b=min(a+1,last);
 vec4 lo=mix(texelFetch(sunVisibilityMap,a,0),texelFetch(sunVisibilityMap,ivec2(b.x,a.y),0),f.x);
 vec4 hi=mix(texelFetch(sunVisibilityMap,ivec2(a.x,b.y),0),texelFetch(sunVisibilityMap,b,0),f.x);
 return mix(lo,hi,f.y);
}
float mappedSunlight(vec2 uv,float height){
 if(sunVisibilityGrid.z>=0.){
   vec4 coarse=textureLod(sunVisibilityMap,uv,0.);
   float d=24000.*coarse.b*coarse.b;
   float gap=height+96.+sunVisibilityGrid.w*d-dot(coarse.rg,vec2(65280.,255.))/24.;
   if(abs(gap)>min(120.,2.5+.008*d)+2.)return gap>0.?coarse.a:0.;
 }
 vec4 sampleLight=sunlightSample(uv);
 float distanceM=24000.*sampleLight.b*sampleLight.b;
 float ceiling=dot(sampleLight.rg,vec2(65280.,255.))/24.-96.-sunVisibilityGrid.w*distanceM;
 float penumbra=min(120.,2.5+.008*distanceM);
 return sampleLight.a*smoothstep(-penumbra,penumbra,height-ceiling);
}
float localSunlight(vec3 world){
 vec2 uv=sunlightUV(world);
 return mix(1.,mappedSunlight(uv,world.y),sunlightCoverage(uv));
}`;

export function createSunlight(renderer, geo, climate) {
  const u = climate.u;
  const type = sceneColorType(renderer);
  // z 的绝对值仍是网格缩放。负号通知所有共用材质走 RGBA8 的手动插值。
  const scale = (type === T.HalfFloatType ? 1 : -1) / span;
  const target = new T.WebGLRenderTarget(size, size, {
    type,
    minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false,
  });
  const grid = new T.Vector4(0, 0, scale, 0);
  u.sunVisibilityMap = { value: null };
  u.sunVisibilityGrid = { value: grid };
  const uniforms = {
    field: u.field, sun: u.keyDir, cloud: u.cloud, movingClouds: u.movingClouds, windTravel: u.windTravel,
    baseMap: { value: geo.heightTex }, detailMap: { value: geo.detailTex },
    reliefMap: { value: geo.relief.texture }, reliefRegion: geo.relief.region,
    gridOrigin: { value: new T.Vector2(geo.x, geo.y) }, detailCell: { value: new T.Vector2() },
    center: { value: new T.Vector2() }, focus: { value: new T.Vector2() },
    geoMaps: { get value() { return geo.mapTexture; } }, fineCenter: geo.fine.center,
  };
  const material = new T.ShaderMaterial({
    uniforms, glslVersion: T.GLSL3, depthTest: false, depthWrite: false,
    vertexShader: `out vec2 coord;
    void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
    in vec2 coord;out vec4 pixel;
    uniform highp usampler2D baseMap;
    uniform sampler2D detailMap,reliefMap,field;
    uniform vec4 reliefRegion;uniform vec2 detailCell,center,gridOrigin,focus;
    uniform float windTravel,movingClouds,cloud;uniform vec3 sun;
    ${baseHeightGLSL}
    ${cloudOcclusionGLSL}
    uniform highp sampler2DArray geoMaps;
    ${fineGLSL('focus')}
    float nearDelta(ivec2 cell){
      if(any(greaterThan(abs(floor(vec2(cell)/128.)-detailCell),vec2(1.))))return 0.;
      return texelFetch(detailMap,cell%512,0).r;
    }
    float occluder(vec2 p,float reach){
      float h=baseHeight((p-gridOrigin)/200.);
      if(reach<=1800.){
        vec2 d=abs(p-focus);
        float weight=1.-smoothstep(${detailInner}.,${detailOuter}.,max(d.x,d.y));
        if(weight>0.){
          vec2 uv=p/30.,f=fract(uv);ivec2 i=ivec2(floor(uv));
          h+=weight*mix(mix(nearDelta(i),nearDelta(i+ivec2(1,0)),f.x),
                        mix(nearDelta(i+ivec2(0,1)),nearDelta(i+1),f.x),f.y);
        }
      }
      if(reach<=3600.){
        float far=fineHeight(p);
        if(far!=0.){
          vec2 d=abs(p-focus);
          far*=1.-slopeOverlap(p,h)*(1.-smoothstep(${detailInner}.,${detailOuter}.,max(d.x,d.y)));
          h+=far;
        }
      }
      vec2 rp=(p-reliefRegion.xy)/reliefRegion.w;
      float edge=min(min(rp.x,rp.y),reliefRegion.z-1.-max(rp.x,rp.y));
      if(edge>0.){
        ivec2 i=ivec2(floor(rp));vec2 f=fract(rp);
        float a=mix(texelFetch(reliefMap,i,0).r,texelFetch(reliefMap,i+ivec2(1,0),0).r,f.x);
        float b=mix(texelFetch(reliefMap,i+ivec2(0,1),0).r,texelFetch(reliefMap,i+1,0).r,f.x);
        h=mix(h,mix(a,b,f.y),smoothstep(0.,6.,edge));
      }
      return h;
    }
    void main(){
      vec2 xy=center+(coord-.5)*${span}.;
      vec2 ray=vec2(sun.x,-sun.z)/max(.01,length(sun.xz));
      float tangent=sun.y/max(.01,length(sun.xz)),ceiling=-96.,blocker=0.;
      // 每个像素存遮挡物沿阳光投下的高度，车顶、屋面和路面可在同一位置判断是否见光。
      const float ranges[15]=float[15](75.,135.,225.,350.,500.,720.,1000.,1370.,1800.,2550.,3600.,5300.,8200.,13600.,24000.);
      for(int i=0;i<15;i++){
        float d=ranges[i],h=occluder(xy+ray*d,d)-d*tangent;
        if(h>ceiling){ceiling=h;blocker=d;}
      }
      float encoded=round(clamp((ceiling+96.)*24.,0.,65535.));
      pixel=vec4(floor(encoded/256.)/255.,mod(encoded,256.)/255.,sqrt(blocker/24000.),cloudShade(xy));
    }`,
  });
  const scene = new T.Scene(), camera = new T.Camera();
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  const lastSun = new T.Vector3();
  let cx, cy, lastTangent = 0, lastWind = 0, lastCloud = 0, lastMoving, version;
  return {
    update(x, y, ox, oy) {
      const centerX = Math.round(x / 320) * 320, centerY = Math.round(y / 320) * 320;
      const sun = u.keyDir.value, tangent = sun.y / Math.max(.01, Math.hypot(sun.x, sun.z));
      const moving = u.movingClouds.value, wind = u.windTravel.value, cloud = u.cloud.value;
      grid.set(centerX - ox, centerY - oy, scale, tangent - lastTangent);
      if (cx === centerX && cy === centerY && version === geo.version && moving === lastMoving &&
          lastSun.distanceToSquared(sun) < .000005 &&
          (!moving || (Math.abs(cloud-lastCloud) < .008 && Math.abs(wind-lastWind) < 3))) return;
      cx = centerX; cy = centerY; version = geo.version; lastMoving = moving;
      lastSun.copy(sun); lastTangent = tangent; lastWind = wind; lastCloud = cloud; grid.w = 0;
      uniforms.center.value.set(cx, cy);
      uniforms.focus.value.set(x, y);
      uniforms.detailCell.value.set(geo.tx, geo.ty);
      const previous = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        u.sunVisibilityMap.value = target.texture;
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
  };
}
