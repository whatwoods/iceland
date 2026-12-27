// 四台旧车的刹车件缺失，或只留一条不到两毫米宽的线。
// 在车模已有灯面里挑红区，保留原车灯形状、曲率和左右对称关系。单位为毫米。
import { MIRROR, COLOR, GRID, decodeIndex } from '../src/car-mesh.js';

const rear = {
  D: (x, y, z) => z < -1400 && (y > 1450 && x < 90 || x > 331 && x < 710 && y > 419 && y < 564),
  open: (x, y, z) => z < -1550 && x > 320 && x < 710 && y > 639 && y < 814,
  coupe: (x, y, z) => z < -2000 && x > 310 && x < 705 && y > 462 && y < 683,
  buggy: (x, y, z) => z < -2550 && x > 810 && x < 1020 && y > 880 && y < 1340,
};

export function tailLights(id, chunks, encoder, far) {
  const pick = rear[id];
  if (!pick) return chunks;
  const result = chunks.filter(m=>m.part!=='brake');
  let total = 0;
  for (const m of chunks) {
    if (m.part !== 'detail' && m.part !== 'lens') continue;
    const ids = new Map(), pos = [], tris = [], xyz = m.pos;
    const tint = m.look.slice(3,6).map(v=>Math.pow(v/255,1/2.2));
    function color(a,b,c,k) {
      const avg = m.flags & COLOR ? (m.rgb[a+k]+m.rgb[b+k]+m.rgb[c+k])/3 : 63;
      return avg*tint[k];
    }
    const step = GRID*1000/3;
    for (let t=0;t<m.ni;t+=3) {
      const a=m.idx[t]*3,b=m.idx[t+1]*3,c=m.idx[t+2]*3;
      const z=(xyz[a+2]+xyz[b+2]+xyz[c+2])*step;
      if(z>-1350)continue;
      const y=(xyz[a+1]+xyz[b+1]+xyz[c+1])*step, x=Math.abs(xyz[a]+xyz[b]+xyz[c])*step;
      if(!pick(x,y,z))continue;
      const r=color(a,b,c,0);
      if (r<12 || color(a,b,c,1)>r*.52 || color(a,b,c,2)>r*.55) continue;
      const area = (xyz[b]-xyz[a])*(xyz[c+1]-xyz[a+1])-(xyz[b+1]-xyz[a+1])*(xyz[c]-xyz[a]);
      if (!area) continue;
      for (const k of (area < 0 ? [a,b,c] : [a,c,b])) {
        if (!ids.has(k)) {
          ids.set(k,ids.size);
          pos.push(xyz[k],xyz[k+1],xyz[k+2]-(far ? 6 : 3));
        }
        tris.push(ids.get(k));
      }
    }
    if (!tris.length) continue;
    // meshopt 可以循环轮换三角形的起点，重读后再交给压缩预测器。
    const nv=ids.size, temp=Uint32Array.from(tris), ni=tris.length, idx=new Uint32Array(ni);
    const si=encoder.encodeIndexBuffer(new Uint8Array(temp.buffer),ni,4);
    decodeIndex(idx,ni,si);
    const nor = new Int32Array(nv*2).fill(63);
    result.push({part:'brake',flags:m.flags & MIRROR,nv,ni,idx,si,pos:Int32Array.from(pos),nor,
      ao:new Uint8Array(nv).fill(31),rgb:new Uint8Array(nv*3),look:[64,0,0,255,2,1,255]});
    total += ni/3;
  }
  if(!total) throw Error(id+' 未找到红色尾灯');
  return result;
}
