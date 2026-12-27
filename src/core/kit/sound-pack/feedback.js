// Pure functions shared by the pack and the standalone Turini adapter.
const unit = n => Math.max(0, Math.min(1,n));

export function surfaceShare(w, id) {
  const mix = unit(w.mix || 0);
  return (w.surface === id ? 1-mix : 0) + (w.other === id ? mix : 0);
}

export function loadWeight(w, nominal = 2400) {
  return w.contact && w.load > 0 ? unit(w.load / nominal) : 0;
}

export function firingHz(rpm, engine) {
  return Math.max(0,rpm) * (engine.cylinders || 4) / 120;
}

// Follow throttle pedal, never a torque cut. Only a short-lived pressure
// reservoir survives the first few frames of an actual pedal release.
export function blowOff() {
  let peak = 0, armed = false, previous, last = -Infinity;
  return (pedal, boost, now, reset = false) => {
    if (reset || previous === undefined || now < previous || now-previous > .4) {
      peak = 0; armed = false; last = -Infinity;
    }
    peak *= Math.exp(-Math.max(0,now-(previous ?? now))/.12);
    previous = now;
    boost = unit(boost || 0);
    if (pedal > .55 && boost > .45) { peak = Math.max(peak,boost); armed = true; }
    if (pedal >= .25 || !armed) return 0;
    armed = false;
    const level = Math.max(boost,peak);
    peak = 0;
    if (level < .36 || now-last < .3) return 0;
    last = now;
    return level;
  };
}

// Snow and ice are separate from bare asphalt. Turini assigns its shoulder
// to snow explicitly. Other games can keep surface 3 as ordinary dirt.
export function roadLevels(wheels, snowShoulder = false) {
  let snow = 0, ice = 0, wet = 0;
  for (const w of wheels) {
    const weight = loadWeight(w);
    if (!weight) continue;
    const slip = Math.hypot(w.omega*w.R-w.vLong,w.vLat);
    const roll = weight * unit((Math.abs(w.vLong)+slip)/15);
    snow += (surfaceShare(w,6) + (snowShoulder ? surfaceShare(w,3) : 0))*roll;
    ice += weight * surfaceShare(w,7) * unit((slip-.45)/5);
    wet += surfaceShare(w,1)*roll;
  }
  return { snow, ice, wet };
}

export function audience(fans, eye, target) {
  const dx = target[0]-eye[0], dz = target[2]-eye[2], len = Math.hypot(dx,dz) || 1;
  let near = 0, side = 0;
  for (const f of fans) {
    const x = f.x-eye[0], z = f.z-eye[2], d2 = x*x+z*z;
    if (d2 >= 8100) continue;
    const weight = (f.count ?? 1)/(1+d2/90);
    near += weight;
    side += weight * (dx*z-dz*x)/(len*Math.sqrt(d2+4));
  }
  return { gain:unit(near/26), pan:near ? .8*side/near : 0 };
}
