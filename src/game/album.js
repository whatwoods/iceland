// 老版本在设备上实时拍摄，原版底片优先保留。新收集及换设备从打包的游戏实景取图。
// 发现记录随存档走，不把照片本身写入本地或云端存档。
export const postcardURL=(id,small=false)=>'postcards/'+(small?'small/':'')+id+'.jpg';

let database;
function localAlbum() {
  if (!database) database = new Promise((resolve,reject)=>{
    const req=indexedDB.open('iceland.postcards',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('images');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(new Error('相册被占用'));
  });
  return database;
}
async function localImage(id) {
  try {
    const db=await localAlbum();
    const image=await new Promise((resolve,reject)=>{
      const read=db.transaction('images').objectStore('images').get(id);
      read.onsuccess=()=>resolve(read.result);
      read.onerror=()=>reject(read.error);
    });
    if (image instanceof Blob && image.size) {
      const probe=new Image();
      probe.src=URL.createObjectURL(image);
      try { await probe.decode(); return image; }
      finally { URL.revokeObjectURL(probe.src); }
    }
  } catch { /* 无持久化的 WebView 也可打开相册 */ }
}
export async function albumImage(id) {
  // 已有老照片的玩家仍可放大、保存当年的原片，数据库锁住时不能卡住整个相册。
  let timer;
  const local=await Promise.race([localImage(id),new Promise(ok=>{timer=setTimeout(ok,350);})]);
  clearTimeout(timer);
  if (local) return local;
  const r=await fetch(postcardURL(id));
  if(!r.ok)throw Error('明信片未载入');
  return r.blob();
}
