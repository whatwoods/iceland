import { canSave, canNote, saveImage, postNote } from './host.js';

export function certificateCanvas(record) {
  const image = document.createElement('canvas');
  image.width = 960;
  image.height = 630;
  const g = image.getContext('2d');
  g.fillStyle = '#10181c';
  g.fillRect(0, 0, 960, 630);
  g.fillStyle = '#1d5fb4';
  g.fillRect(32, 32, 896, 150);
  g.strokeStyle = '#eef3f5';
  g.lineWidth = 4;
  g.strokeRect(42, 42, 876, 130);
  g.fillStyle = '#eef3f5';
  g.font = 'bold 55px sans-serif';
  g.fillText('1　 Hringvegur', 78, 127);
  g.fillStyle = '#ff5a1f';
  g.font = 'bold 40px sans-serif';
  g.fillText('绕岛证书', 60, 261);
  g.fillStyle = '#eef3f5';
  g.font = 'bold 78px monospace';
  g.fillText(record.km.toFixed(1) + ' km', 60, 405);
  g.font = '34px sans-serif';
  g.fillText((record.seconds / 3600).toFixed(1) + ' 小时　' + record.days + ' 天　' + record.date, 60, 532);
  return image;
}
/** 存图或发笔记，成功回 true。 */
export async function sendImage(url, { name = '绕岛证书', action = 'save' } = {}) {
  try {
    if (action === 'note' && canNote()) await postNote(url, '冰岛环线', name);
    else if (canSave()) await saveImage(url);
    else {
      const a = document.createElement('a');
      a.download = name + '.jpg';
      a.href = url;
      a.click();
    }
    return true;
  } catch (error) {
    console.warn(error);
    return false;
  }
}
export { canNote };
