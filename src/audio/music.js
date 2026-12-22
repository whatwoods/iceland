import { onAudio } from './out.js';
import { MIX } from './mix.js';
export function createMusic() {
  let ctx = null, gain = null, volume = 0.55, racing = false;
  const level = () => volume * MIX.music * (racing ? MIX.musicRace : 1);
  const apply = (tc) => { if (gain) gain.gain.setTargetAtTime(level(), ctx.currentTime, tc); };
  onAudio((c, out) => {
    ctx = c;
    const play = () => {
      const text = window.__gtMusic;
      window.__gtMusic = null;
      if (!text || gain) return;
      const raw = atob(text), bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      c.decodeAudioData(bytes.buffer, (buffer) => {
        gain = c.createGain(); gain.gain.value = 0; gain.connect(out);
        const s = c.createBufferSource();
        s.buffer = buffer; s.loop = true; s.loopStart = 0.5; s.loopEnd = Math.min(60.5, buffer.duration);
        s.connect(gain); s.start(c.currentTime + 0.05, 0.5);
        apply(1.2);
      }, () => {});
    };
    setTimeout(() => {
      const el = document.createElement('script');
      el.src = 'music/coast.js'; el.onload = play;
      document.head.appendChild(el);
    }, 400);
  });
  return {
    setVolume(v) { volume = Math.max(0, Math.min(1, v)); apply(0.05); },
    race(on) { racing = on; apply(0.18); },
  };
}
