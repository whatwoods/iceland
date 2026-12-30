// 满批次树木在主视角、后视、阴影间交替绘制时，实例偏移应成组切换并恢复。
import assert from 'node:assert/strict';
import * as T from 'three';
import { farTreeCapacity, treeModels, treePlacements } from '../../src/world/birch.js';

const batches = {};
for (const [key, shape, material, size] of treeModels({ u: {} }, { add() {} }).batches) {
  const mesh = batches[key] = new T.InstancedMesh(shape, material, size);
  mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(3 * size), 3);
  mesh.position.set(215, 0, -413);
  mesh.updateMatrixWorld();
}
const lod = treePlacements(batches), tree = new T.Object3D(), color = new T.Color();
lod.begin();
let planted = 0;
for (const [kind, group] of Object.entries(lod.groups)) {
  for (let i = 0; i < farTreeCapacity(kind); i++) {
    const a = kind === 'spruce' ? .23 : i * 2.4, d = 10 + .19 * i;
    tree.position.set(d * Math.cos(a), 3, d * Math.sin(a));
    tree.scale.set(5, 6, 4.7);
    tree.rotation.y = i;
    tree.updateMatrix();
    lod.put(group, tree.matrix, color.setRGB(++planted, 1, 1), 700);
  }
}
lod.commit(0, 0, 2);
const ids = new Set(), meshes = Object.values(batches).filter(m => m.visible);
for (const m of meshes) {
  assert(m.count <= m.instanceMatrix.count);
  for (let i = 0; i < m.count; i++) ids.add(m.instanceColor.getX(i));
}
assert.equal(ids.size, planted);

const view = new T.PerspectiveCamera(52, 16 / 9, .22, 62000);
const rear = new T.PerspectiveCamera(23, 4.8, .12, 17000);
const light = new T.OrthographicCamera(-34, 34, 34, -34, .25, 200);
view.position.set(215, 3, -413);
rear.position.copy(view.position);
rear.rotateY(Math.PI);
light.position.set(215, 83, -353);
light.lookAt(215, 3, -413);
const matrix = new T.Matrix4(), frustum = new T.Frustum(), sphere = new T.Sphere();
function visible(camera, shadow = false) {
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const submitted = new Set();
  for (const mesh of meshes) {
    const state = () => [mesh.count, mesh.instanceMatrix.version, mesh.instanceColor.version,
      mesh.geometry.attributes.treeReach.version];
    const before = state();
    const { instanceMatrix, instanceColor } = mesh, reach = mesh.geometry.attributes.treeReach;
    if (shadow) mesh.onBeforeShadow(null, mesh, view, camera);
    else mesh.onBeforeRender(null, null, camera);
    const first = (mesh.instanceMatrix.offset ?? 0) / 16, end = first + mesh.count;
    assert.equal((mesh.instanceColor.offset ?? 0) / 3, first);
    assert.equal((mesh.geometry.attributes.treeReach.offset ?? 0) / 3, first);
    assert(end <= before[0]);
    for (let i = first; i < end; i++) submitted.add(instanceColor.getX(i));
    for (let i = 0; i < before[0]; i++) {
      if (i >= first && i < end) continue;
      matrix.fromArray(instanceMatrix.array, i * 16);
      sphere.center.setFromMatrixPosition(matrix).applyMatrix4(mesh.matrixWorld);
      // 该批树木的模型水平半径不超过 .55。计入最强风和矮桦变形后小于 .97。
      sphere.radius = Math.hypot(5 * .97, 6 * .54);
      assert(!frustum.intersectsSphere(sphere), '漏画视锥边缘的树冠');
    }
    if (shadow) mesh.onAfterShadow();
    else mesh.onAfterRender();
    assert.equal(mesh.instanceMatrix, instanceMatrix);
    assert.equal(mesh.instanceColor, instanceColor);
    assert.equal(mesh.geometry.attributes.treeReach, reach);
    assert.deepEqual(state(), before, '绘制相机改写了实例数量或缓冲');
  }
  assert(submitted.size && submitted.size < planted);
  return submitted;
}
const front = visible(view), back = visible(rear), shade = visible(light, true);
assert([...back].some(id => !front.has(id)), '后视镜遗漏主视角外的树');
assert([...shade].some(id => !front.has(id)), '近影遗漏主视角外的树');
assert.deepEqual(visible(light), shade);
assert.deepEqual(visible(view), front);
console.log('种植、追车、后视、近影', planted, front.size, back.size, shade.size);
