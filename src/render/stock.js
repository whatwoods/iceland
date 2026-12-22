const unit=x=>Math.min(1,Math.max(0,x));
const bump=x=>x*x*(3-2*x);
function print(x) {
  const k=x/(x+.189),w=1-k;
  return k + (.37*k*(k-.36)+.016*w*w*w)*w;
}

export function emulsion(r,g,b,out,i) {
  const grey=.24*r+.67*g+.09*b;
  const l=print(grey);
  const tr=print(.969*r+.031*grey);
  const tg=print(.966*g+.034*grey);
  const tb=print(.948*b+.052*grey);
  const density=.24*tr+.67*tg+.09*tb;
  const dark=bump(unit(1-l*1.98));
  const pale=bump(unit((l-.45)*2.1))*(1-bump(unit((l-.82)/.18)));
  const chrome=1.023-.208*Math.max(tr-tg,tg-tr,tb-tr,tr-tb,tg-tb,tb-tg);
  const grass=Math.max(0,Math.min(tg-tr,tg-tb));
  const blue=Math.max(0,Math.min(tb-tg,tb-tr));
  const red=Math.max(0,Math.min(tr-tb,tr-tg));
  const value=.48*l+.52*density;
  out[i]=Math.round(255*unit(value+chrome*(tr-density)-.18*grass-.105*blue-.005*dark+.015*pale+.085*red));
  out[i+1]=Math.round(255*unit(value+chrome*(tg-density)-.07*grass+.046*blue-.085*red+.008*dark+.007*pale));
  out[i+2]=Math.round(255*unit(value+chrome*(tb-density)+.066*grass-.040*red+.096*blue+.017*dark-.011*pale));
  out[i+3]=255;
}
