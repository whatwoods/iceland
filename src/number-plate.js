import * as T from 'three';

// 车辆、转台共用同一副里程车牌。挂点来自车模同步工具。
export function numberPlate(owner, model) {
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 384;
  plateCanvas.height = 112;
  owner.plateCtx = plateCanvas.getContext('2d');
  owner.plateCtx.scale(2,2);
  owner.plateTex = new T.CanvasTexture(plateCanvas);
  owner.plateTex.colorSpace = T.SRGBColorSpace;
  owner.plateTex.anisotropy = 4;
  // 车牌的固定座向内嵌入保险杠。用同一批几何绘制前板和深色侧面，从侧后方看不到悬空的纸片。
  const depth = owner.id === 'D' ? .094 : .036;
  const frame = new T.BoxGeometry(.44,.13,depth);
  frame.translate(0,0,-.5*depth);
  const { normal, uv } = frame.attributes, tint=new Float32Array(normal.count*3);
  for(let i=0;i<normal.count;i++) {
    const face = normal.getZ(i) > .5;
    tint.fill(face ? 1 : .36,3*i,3*i+3);
    // 侧面只取左侧 4 像素黑边。UV 缩成一点会让各向异性采样产生 NaN，沿湿路倒影的 mip 层扩散。
    if (!face) uv.setXY(i, (1 + 2 * uv.getX(i)) / plateCanvas.width, .45 + .1 * uv.getY(i));
  }
  frame.setAttribute('color', new T.BufferAttribute(tint,3));
  frame.clearGroups();
  const plate = owner.plate = new T.Mesh(
    frame,
    new T.MeshLambertMaterial({ map: owner.plateTex, vertexColors:true, emissive: 0x393930, emissiveMap: owner.plateTex }),
  );
  // 挂点由 tools/sync-cars.mjs 在车尾找最平的一块
  plate.position.set(0, model.plate[0], model.plate[1] - .012);
  plate.rotation.set(Math.atan(model.plate[2]), Math.PI, 0, 'YXZ');
  plate.receiveShadow = true;
  return plate;
}

export function mileage(owner, km) {
  const n = Math.floor(km);
  if (owner.plateKm === n) return;
  owner.plateKm = n;
  const g = owner.plateCtx;
  g.fillStyle = '#1a1c21';
  g.fillRect(0, 0, 192, 56);
  const sheet = g.createLinearGradient(0, 2, 0, 54);
  sheet.addColorStop(0, '#94a1ae'); sheet.addColorStop(.11, '#f9faf5');
  sheet.addColorStop(.84, '#dae2e5'); sheet.addColorStop(1, '#a8b6c3');
  g.fillStyle = sheet;
  g.fillRect(2, 2, 188, 52);
  g.fillStyle = '#15418c';
  g.fillRect(3, 3, 22, 50);
  // 冰岛国旗和 IS 国别标识，里程数沿用存档。
  for (const [color,w] of [['#fafafa',4],['#d42139',2]]) {
    g.fillStyle = color;
    g.fillRect(6,18-w/2,16,w); g.fillRect(12-w/2,12,w,12);
  }
  g.fillStyle = '#f6f7ef'; g.textAlign = 'center'; g.font = 'bold 13px sans-serif';
  g.fillText('IS', 14, 44);
  g.font = 'bold 41px monospace';
  const digits = String(n).padStart(6,'0');
  g.fillStyle = '#fff'; g.fillText(digits,107.6,43.2,151);
  g.fillStyle = '#101e32'; g.fillText(digits,107,42,151);
  for (const x of [29,185]) {
    g.fillStyle = '#535d68'; g.beginPath(); g.arc(x,28,1.8,0,Math.PI*2); g.fill();
    g.fillStyle = '#eee'; g.fillRect(x-1,27,1.3,1.1);
  }
  owner.plateTex.needsUpdate = true;
}
