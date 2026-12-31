// 将草根、倒伏叶和透光的草尖绘在同一张无缝纹理上，RGB 分别记录覆盖率、枯黄程度和亮度。
let swatch;
export function* turfSwatch() {
  if (swatch) return swatch;
  const period = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = period;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, period, period);
  let seed = 67341;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let clump = 0; clump < 1230; clump++) {
    if (clump % 8 === 0) yield;
    const x = random()*period, y = random()*period;
    // 相邻草丛受风向一致，低草和宽叶在风背面留出阴影。
    const lean = .35 + .48*Math.sin(y*.049087 + Math.sin(x*.024544)) + (random()-.5)*2.4;
    const pigment = random(), growth = .46 + .54*random();
    const wrapX = x < 48 ? period : x > period-48 ? -period : 0;
    const wrapY = y < 48 ? period : y > period-48 ? -period : 0;
    for (let blade = 0; blade < 9; blade++) {
      const broad = clump % 17 < 3 && blade % 3 !== 0;
      const reach = (broad ? 10 : 7) + 30*growth*random();
      const angle = lean + (random()-.5)*(broad ? 5.4 : 2.7);
      const dx = Math.cos(angle), dy = Math.sin(angle);
      const px = x + (random()-.5)*7, py = y + (random()-.5)*7;
      const width = (.62 + .88*random())*(broad ? 2.5 : 1);
      const bend = (random()-.5)*reach*.48;
      const dry = (.68*pigment + .32*random())*(broad ? .61 : 1);
      const light = .17 + .54*random() + blade*.018;
      ctx.fillStyle = 'rgb(255,' + Math.round(255*dry) + ',' + Math.round(255*light) + ')';
      ctx.beginPath();
      for (let j = 0; j <= Number(!!wrapY); j++) for (let i = 0; i <= Number(!!wrapX); i++) {
        const sx = px+i*wrapX, sy = py+j*wrapY;
        const w = width*(broad ? .11 : .72), mid = width*(broad ? 1.66 : .73);
        const mx = sx + dx*reach*.52, my = sy + dy*reach*.52;
        ctx.moveTo(sx + dy*w, sy - dx*w);
        ctx.quadraticCurveTo(mx + dy*(bend+mid), my - dx*(bend+mid), sx + dx*reach, sy + dy*reach);
        ctx.quadraticCurveTo(mx + dy*(bend-mid), my - dx*(bend-mid), sx - dy*w, sy + dx*w);
        ctx.closePath();
      }
      ctx.fill();
    }
  }
  swatch = canvas;
  return swatch;
}
