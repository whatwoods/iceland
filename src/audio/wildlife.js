import { note, unit } from './voices.js';

// 平静、警戒、同伴应答。单独留出幼羊的音色。
const speciesOf = a => a.kind || a.bird || (a.horse ? 'horse' : a.lamb ? 'lamb' : 'sheep');
const calls = {
  horse:['nicker','neigh','whinny'], sheep:['ewe','baa','herd'], lamb:['lamb','lamb','lamb'],
  gull:['gull','flock','gull2'], puffin:['puffin','puffin2','puffin'],
  plover:['plover','trill','plover2'], deer:['deer','stag','deer2'],
  fox:['fox','bark','vixen'], swan:['swan','honk','swan2'],
  seal:['seal','seal2','seal'], whale:['whale','whalereply','whalereply'],
};

export function wildlife(ctx, room, get) {
  let next=0, alarmAt=0, horn=false, caller, start, duration, reply, replyAt;
  let voice;
  function stop(now) {
    voice.gain.setTargetAtTime(0,now,.025);
    voice.source.stop(now+.12);
    if (caller) caller.call=0;
    caller=voice=null;
  }
  const startled = new WeakSet();
  const honk = ctx.createBuffer(1, 5760, 16000);
  const samples = honk.getChannelData(0);
  for (let i=0; i<samples.length; i++) {
    const t = i/16000, phase = 2*Math.PI*t;
    const wave = Math.sin(phase*406)+.8*Math.sin(phase*508)+.4*Math.sin(phase*812)+.16*Math.sin(phase*1524);
    samples[i] = Math.tanh(wave)*unit(t*64)*unit((.36-t)*18);
  }
  return (f, level) => {
    const now = ctx.currentTime, honking = f.horn>0 && f.mode==='drive';
    if (honking && !horn) note(ctx,room,honk,.21,1);
    horn = honking;
    if (voice && (level<.03 || f.mode!=='drive' || (caller && (!f.animals?.includes(caller) ||
        (caller.swim && caller.kind!=='swan' && caller.dive>.32))))) stop(now);
    if (voice) {
      const t = (now-start)/duration;
      if (caller) caller.call = t>0 && t<1 ? Math.sin(Math.PI*t) : 0;
      if (t>=1) caller=voice=null;
    }
    if (level<.03 || f.mode!=='drive') {
      reply = null;
      return;
    }
    let best=0, actor, kind, pan, alarm=false;
    for (const a of f.animals || []) {
      const dx=a.x-f.x, dy=a.y-f.y, d=Math.hypot(dx,dy);
      const species = speciesOf(a);
      const range = species==='whale' ? 400 : 108;
      if (d>=range || (a.swim && species!=='swan' && a.dive>.32)) continue;
      const alert = a.fear>.55 || a.jump>.3 || (honking && d<60) || (!!a.launching && a.phase<.08 && d<28);
      if (!alert) startled.delete(a);
      const urgent = alert && !startled.has(a) && now>=alarmAt;
      if (alert && now<alarmAt) startled.add(a);
      if (urgent && !alarm) { alarm=true; best=0; }
      if (urgent!==alarm) continue;
      const gain = 1-d/range;
      if (gain<=best) continue;
      actor=a; kind=species; best=gain;
      pan=.86*(dx*Math.cos(f.heading || 0)-dy*Math.sin(f.heading || 0))/Math.max(d,1);
    }
    if (!kind) {
      if (f.puffin>.08) { kind='puffin'; best=f.puffin; }
      else if (f.cliff>.08) { kind='gull'; best=f.cliff; }
      else if (f.meadow) { kind='plover'; best=f.meadow; }
      else { reply=null; return; }
      pan=0;
    }
    const bank = calls[kind];
    get(bank[0]);
    if (actor) get(bank[1]);
    if (reply && (now>replyAt+1 || !f.animals?.includes(reply) || alarm)) reply=null;
    const answer = reply && now>=replyAt;
    if (!alarm && !answer && now<next) return;
    if (answer) {
      actor=reply;
      const dx=actor.x-f.x, dy=actor.y-f.y, d=Math.hypot(dx,dy);
      if (d>(actor.kind==='whale'?400:95) || (actor.swim && actor.kind!=='swan' && actor.dive>.32)) { reply=null; return; }
      best=1-d/(actor.kind==='whale'?400:108);
      pan=.86*(dx*Math.cos(f.heading)-dy*Math.sin(f.heading))/Math.max(1,d);
      kind=speciesOf(actor);
    }
    const variation = kind==='fox' || kind==='whale';
    const index = alarm ? 1 : answer || (variation && actor?.seed>.5) ? 2 : 0;
    const sample = get(calls[kind][index]);
    if (!sample) return;
    const rate=.93+.14*Math.random();
    const gain = (alarm ? .43 : kind==='fox' ? .48 : .29)*best*level;
    // 短促的狐叫和鸥鸣容易被刚起步的环境总线吞掉。
    const delay = !alarm && sample.duration<.5 ? .18 : 0;
    if (voice) stop(now);
    voice=note(ctx,room,sample,gain,rate,pan,delay);
    caller=actor;
    start=now+delay;
    duration=sample.duration/rate;
    next=now+8+Math.random()*13;
    reply=null;
    if (alarm) {
      startled.add(actor);
      alarmAt=now+3;
    } else if (actor && !answer && Math.random()<.52) {
      let count = 0;
      for (const other of f.animals) {
        if (other===actor) continue;
        const peer = speciesOf(other);
        if (peer!==kind && !(['lamb','sheep'].includes(peer) && ['lamb','sheep'].includes(kind))) continue;
        if (Math.hypot(other.x-actor.x,other.y-actor.y)>(kind==='whale'?280:26)) continue;
        if (Math.random()<1/++count) reply=other;
      }
      if (reply) {
        get(calls[speciesOf(reply)][2]);
        replyAt=start+duration+.3+Math.random()*.85;
      }
    }
  };
}
