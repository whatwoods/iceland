import * as T from 'three';

// 冰岛的警告牌：黄底红边三角加一块黄色说明牌；隧道口是蓝底白图标。
// 图集 4×3 格：第一排固定的四种牌，第二排按隧道名现画，第三排是桥头斜纹板。
export const WARNING = { bridge: 0, froad: 1, ford: 2, gravel: 3, hazard: 8 };
const CELL = 256;

function triangle(ctx, draw) {
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(128, 6);
    ctx.lineTo(218, 160);
    ctx.lineTo(38, 160);
    ctx.closePath();
  };
  path();
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#f4b90f';
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = '#c8261c';
  ctx.lineWidth = 36;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = ctx.strokeStyle = '#161616';
  draw();
}

function plate(ctx, lines) {
  ctx.fillStyle = '#c8261c';
  ctx.fillRect(14, 170, 228, 80);
  ctx.fillStyle = '#f4b90f';
  ctx.fillRect(20, 176, 216, 68);
  ctx.fillStyle = '#161616';
  ctx.font = 'bold ' + (lines.length > 1 ? 29 : 34) + 'px Arial';
  lines.forEach((text, i) => ctx.fillText(text, 128, 211 + (i - (lines.length - 1) / 2) * 30, 204));
}

// 单车道桥的说明牌：两道向内收的路边，中间一辆小车。
function narrowPlate(ctx) {
  ctx.fillStyle = '#c8261c';
  ctx.fillRect(48, 108, 160, 146);
  ctx.fillStyle = '#f4b90f';
  ctx.fillRect(54, 114, 148, 134);
  ctx.strokeStyle = ctx.fillStyle = '#161616';
  ctx.lineWidth = 9;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(128 + side * 48, 120);
    ctx.lineTo(128 + side * 48, 142);
    ctx.lineTo(128 + side * 30, 166);
    ctx.lineTo(128 + side * 30, 182);
    ctx.lineTo(128 + side * 48, 208);
    ctx.lineTo(128 + side * 48, 220);
    ctx.stroke();
  }
  ctx.fillRect(111, 132, 34, 22);
  ctx.fillRect(115, 121, 26, 14);
  ctx.fillRect(112, 154, 8, 8);
  ctx.fillRect(136, 154, 8, 8);
  ctx.fillStyle = '#f4b90f';
  ctx.fillRect(119, 124, 18, 8);
  ctx.fillStyle = '#161616';
  ctx.font = 'bold 22px Arial';
  ctx.fillText('EINBREIÐ BRÚ', 128, 235, 142);
}

const exclaim = (ctx) => () => {
  ctx.fillRect(119, 62, 18, 52);
  ctx.beginPath();
  ctx.arc(128, 133, 11, 0, 7);
  ctx.fill();
};

function paint(ctx, kind) {
  if (kind === 0) {
    ctx.save();
    ctx.translate(36, 0);
    ctx.scale(.72, .66);
    triangle(ctx, exclaim(ctx));
    ctx.restore();
    narrowPlate(ctx);
  } else {
    triangle(ctx, exclaim(ctx));
    plate(ctx, [['ILLFÆR VEGUR'], ['ÓBRÚAÐAR ÁR'], ['MALBIK ENDAR']][kind - 1]);
  }
}

export function warningAtlas() {
  const c = document.createElement('canvas');
  // 按 256 一格来画，存成一半大小，省显存。
  c.width = CELL * 2;
  c.height = CELL * 3 / 2;
  const ctx = c.getContext('2d');
  ctx.scale(.5, .5);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(i * CELL, 0);
    paint(ctx, i);
    ctx.restore();
  }
  // 桥头的黄黑斜纹板：整格铺满，挂的时候压成竖长条。
  ctx.save();
  ctx.translate(0, 2 * CELL);
  ctx.beginPath();
  ctx.rect(0, 0, CELL, CELL);
  ctx.clip();
  ctx.fillStyle = '#f4b90f';
  ctx.fillRect(0, 0, CELL, CELL);
  ctx.strokeStyle = '#161616';
  ctx.lineWidth = 58;
  for (let y = -40; y < 400; y += 96) {
    ctx.beginPath();
    ctx.moveTo(-20, y + 30);
    ctx.lineTo(276, y - 90);
    ctx.stroke();
  }
  ctx.restore();
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  // 同名隧道的不同洞段未必等长。第二、三排共七格可用，第八号格留给桥头斜纹。
  // 生成时只预订位置，等路段提交才改字，避免覆盖当前画面或取消生成后留下错牌。
  const current = [], pending = [];
  function paintTunnel(i, name, length) {
    ctx.save();
    ctx.translate(i % 4 * CELL, Math.floor(i / 4) * CELL);
    ctx.clearRect(0, 0, CELL, CELL);
    ctx.fillStyle = '#1a55a8';
    ctx.fillRect(0, 36, 256, 184);
    ctx.strokeStyle = ctx.fillStyle = '#fff';
    ctx.lineWidth = 5;
    ctx.strokeRect(6, 42, 244, 172);
    // 洞口图标
    ctx.beginPath();
    ctx.moveTo(84, 134);
    ctx.lineTo(84, 84);
    ctx.quadraticCurveTo(128, 30, 172, 84);
    ctx.lineTo(172, 134);
    ctx.lineTo(152, 134);
    ctx.lineTo(152, 94);
    ctx.quadraticCurveTo(128, 66, 104, 94);
    ctx.lineTo(104, 134);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(56, 138, 144, 8);
    ctx.font = 'bold 30px Arial';
    ctx.fillText(name, 128, 169, 232);
    ctx.font = 'bold 26px Arial';
    ctx.fillText(length + ' m', 128, 199);
    ctx.restore();
    tex.needsUpdate = true;
  }
  return {
    tex,
    begin() { pending.length = 0; },
    tunnel(name, meters) {
      const length = Math.round(meters / 10) * 10;
      let i = pending.findIndex(p => p.name === name && p.length === length);
      if (i < 0) {
        if (pending.length === 7) return -1;
        i = pending.length;
        pending.push({ name, length });
      }
      return i < 4 ? i + 4 : i + 5;
    },
    commit() {
      for (let i = 0; i < pending.length; i++) {
        const p = pending[i];
        if (current[i]?.name === p.name && current[i].length === p.length) continue;
        paintTunnel(i < 4 ? i + 4 : i + 5, p.name, p.length);
        current[i] = p;
      }
    },
  };
}
