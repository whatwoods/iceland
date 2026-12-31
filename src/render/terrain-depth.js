import { ShaderMaterial } from 'three';

// 与主画面共用顶点程序和已裁好的多段索引。补丁内侧一格由细网格覆盖，
// 底层网格不能在那里写深度，否则掠过山脊时会把细网格挡掉。
const depthFragment = `
in vec2 xy;
uniform bool patchVisible;
uniform vec4 patchRegion;
void main(){
  if(patchVisible){
    vec2 r=(xy-patchRegion.xy)/patchRegion.w;
    if(min(min(r.x,r.y),patchRegion.z-1.-max(r.x,r.y))>1.)discard;
  }
}`;

export function terrainDepth(mesh, camera, enabled) {
  const { vertexShader, glslVersion, uniforms } = mesh.material;
  const depth = new ShaderMaterial({
    vertexShader, glslVersion, uniforms, fragmentShader: depthFragment, colorWrite: false,
    polygonOffset: true, polygonOffsetUnits: 2,
  });
  // 此时主网格已按相机选好索引。水面和地面合起来覆盖整格，只裁掉补丁内部。
  mesh.material.onBeforeRender = (renderer, scene, eye, geometry, object, group) => {
    if (eye === camera && object === mesh && enabled())
      renderer.renderBufferDirect(eye, scene, geometry, depth, object, group);
  };
}
