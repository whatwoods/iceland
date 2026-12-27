import codec from '../car-codec.js';
import { crcPart } from '../world/png.js';

// B 站 Toy：云存档、横屏安全区、存相册。window.toy 只在 B 站产物里有，别处全部跳过。
const CHUNK = 1000, MOST = 120;
export const toy = () => {
  const t = window.toy;
  return t && typeof t.isSupport === 'function' ? t : null;
};
const seen = new Map();
export function can(name) {
  if (!toy()) return Promise.resolve(false);
  if (!seen.has(name)) seen.set(name, Promise.resolve().then(() => toy().isSupport(name)).then(Boolean, () => false));
  return seen.get(name);
}
const within = async (job, ms) => {
  let timer;
  try {
    return await Promise.race([job, new Promise((_,no)=>{ timer=setTimeout(()=>no(Error('超时')),ms); })]);
  } finally { clearTimeout(timer); }
};

const ascii = s => s.replace(/[\u0080-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4,'0'));
const bytes = s => Uint8Array.from(s,c=>c.charCodeAt(0));
function text(data) {
  let s='';
  for(let i=0;i<data.length;i+=8192) s+=String.fromCharCode(...data.subarray(i,i+8192));
  return s;
}
const checksum = data => (~crcPart(-1,data))>>>0;
// 旧云档是纯 ASCII JSON，继续直接读写。进度、拉力幽灵和车库增长后在提交时
// 压缩一次，避免每次自动保存都压缩。上限按解压后的 ASCII 字节数计算。
const MAX_RAW = 512000;
function encode(value) {
  const raw=ascii(value);
  if(raw.length>MAX_RAW) throw Error('云存档太大');
  if(raw.length>CHUNK*MOST) {
    const data=bytes(raw);
    const packed=btoa(text(codec.deflateSync(data,{level:3})));
    if(packed.length<raw.length) return { body:packed, tag:':z1:'+data.length+':'+checksum(data) };
  }
  return { body:raw, tag:'' };
}
function decode(body,head) {
  if(!head[3])return body;
  const n=Number(head[3]);
  if(!(n>0 && n<=MAX_RAW)) throw Error('云存档解压长度无效');
  const raw=codec.inflateSync(bytes(atob(body)),{out:new Uint8Array(n)});
  if(raw.length!==n || checksum(raw)!==Number(head[4]))throw Error('云存档校验失败');
  return text(raw);
}

/** 每块最多一千字节。原有块数、写入时刻后可附带编码、原始长度和 CRC。 */
export function toyCloud(name) {
  let ready=false, blocks=0, next=null, busy=false, again=false, wait=15000, until=0;
  return {
    async read() {
      ready=false;
      if (!(await can('getCloudStorage')) || !(await can('setCloudStorage'))) return null;
      const all = await within(toy().getCloudStorage(), 4000);
      if(!all || typeof all!=='object')throw Error('未能读取云存档');
      const meta=all[name+'-m'];
      if(meta==null){ ready=true; blocks=0; return null; }
      const head=/^(\d+):(\d+)(?::z1:(\d+):(\d+))?$/.exec(meta);
      if (!head || !(+head[1]>0 && +head[1]<=MOST) || !Number.isSafeInteger(+head[2]))throw Error('云存档目录无效');
      blocks=+head[1];
      let body='';
      for(let i=0;i<blocks;i++){
        const part=all[name+'-'+i];
        if(typeof part!=='string'||!part.length||part.length>CHUNK)throw Error('云存档分块不完整');
        body+=part;
      }
      const value=decode(body,head);
      ready=true;
      return { value, at:+head[2] };
    },
    write(value, at) { next={value,at}; },
    /** 只在离开、暂停、结算时调用。重叠的提交只再送最新一份。 */
    async flush() {
      if(!ready || !next || Date.now()<until)return;
      if(busy){ again=true; return; }
      busy=true;
      try {
        do {
          again=false;
          const item=next;
          const {body,tag}=encode(item.value);
          const n=Math.ceil(body.length/CHUNK), items={};
          if(n>MOST)throw Error('云存档分块超限');
          for(let i=0;i<n;i++)items[name+'-'+i]=body.slice(i*CHUNK,(i+1)*CHUNK);
          items[name+'-m']=n+':'+item.at+tag;
          await toy().setCloudStorage(items);
          if(next===item)next=null;
          const old=[];
          for(let i=n;i<blocks;i++)old.push(name+'-'+i);
          blocks=n;
          wait=15000;
          if(old.length && await can('removeCloudStorage'))await toy().removeCloudStorage(old).catch(()=>{});
        } while (again && next);
      } catch (e) {
        if(e?.code===307044)until=Date.now()+(wait=Math.min(wait*2,600000));
        return false;
      } finally {
        busy=false;
      }
      return true;
    },
  };
}
/** 横屏沉浸，并把安全区交给 apply({ top, right, bottom, left })。右上角有平台按钮。 */
export async function toyScreen(apply) {
  if (await can('setContainerMode')) await toy().setContainerMode({ orientation: 'landscape', immersive: true }).catch(() => {});
  if (!(await can('getContainerState'))) return;
  const use = (s) => {
    const a = s?.safeArea;
    if (!a) return;
    const k = s.viewport?.width ? innerWidth / s.viewport.width : 1;
    apply({ top: (a.top || 0) * k, right: (a.right || 0) * k, bottom: (a.bottom || 0) * k, left: (a.left || 0) * k });
  };
  use(await toy().getContainerState().catch(() => null));
  if (await can('onContainerChange')) toy().onContainerChange(use);
}
export const toySave = (url) => toy().saveImageToAlbum({ base64Data: url });
