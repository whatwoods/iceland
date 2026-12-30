// count=0 时 Three 仍会上传几何、进入主相机和后视镜排序、绑定材质。
// 只控制绘制可见性，不改 layers、投影或材质，保留 renderer.compile 的遍历预热。
const idle = new WeakMap();
const RELEASE_AFTER = 600;

// 中远档每个实例批次独占几何。只还给 WebGL，CPU 数据留下，下次露面直接上传。
export function releaseBatch(mesh) {
  idle.delete(mesh);
  mesh.visible = false;
  mesh.count = 0;
  mesh.geometry.dispose();
  mesh.dispose();
}

// 载入失败时从场景和更新列表一并移除占位批次，重试不留下空壳。
export function dropBatch(mesh, list) {
  mesh.removeFromParent();
  if (list) {
    const index = list.indexOf(mesh);
    if (index !== -1) list.splice(index, 1);
  }
  releaseBatch(mesh);
}

function range(attr, n) {
  // 镜头切换、隐藏的父组会让上一帧的更新范围尚未消费。总是用这一帧的连续前缀覆盖。
  attr.clearUpdateRanges();
  if (n < attr.count) attr.addUpdateRange(0, n * attr.itemSize);
}
export function finishBatch(mesh, vehicle = false) {
  const n = mesh.count;
  mesh.visible = n > 0 && !!mesh.geometry.attributes.position;
  if (!mesh.visible) {
    if (vehicle && idle.has(mesh)) {
      const ticks = idle.get(mesh) + 1;
      if (ticks < RELEASE_AFTER) idle.set(mesh, ticks);
      else releaseBatch(mesh);
    }
    return;
  }
  if (vehicle) {
    idle.set(mesh, 0);
    // 实例矩阵变化后 Three 不会自动重算包围球。让主镜头、后视镜和阴影相机各自裁剪。
    mesh.frustumCulled = true;
    mesh.computeBoundingSphere();
  }
  range(mesh.instanceMatrix, n);
  range(mesh.instanceColor, n);
  const signal = mesh.geometry.attributes.roadSignal;
  if (signal) range(signal, n);
  mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
}
