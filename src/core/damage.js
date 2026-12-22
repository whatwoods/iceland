// Car damage: how hurt each part is, from the knocks the car takes. Reads the
// car's impact telemetry after each step and never changes the car: what damage
// does to the driving (less power, a pulling wheel) is for the game to decide.
//
//   const damage = createDamage();
//   damage.step(car);              // every physics step, after collideCars
//   damage.parts.bodyFront         // 0..1
//   damage.tier('bodyFront')       // 0 none, 1 yellow, 2 orange, 3 red (DAMAGE_TINTS)
//   damage.morph                   // [front, rear, left, right] dent weights, 0..1, for kit/body-damage.js
//   damage.reset();
//
// The parts follow the damage page FH6 shows (body, aero, engine, transmission,
// steering, brakes and suspension at each corner). The tint colours are FH6's; how
// fast parts fill and the tier thresholds are ours, not measured (FH6's mapping from
// a knock to a percentage was not found; docs/fh6-research/fh6-damage.md).

export const DAMAGE_PARTS = ['bodyFront', 'bodyRear', 'bodyLeft', 'bodyRight', 'aero', 'engine', 'transmission', 'steering',
  'brakeFL', 'brakeFR', 'brakeRL', 'brakeRR', 'suspensionFL', 'suspensionFR', 'suspensionRL', 'suspensionRR'];

/** Tier colours, read from FH6's damage HUD template: yellow, orange, red. */
export const DAMAGE_TINTS = [0xc0970c, 0xc0550c, 0xc00c0c];

export const DAMAGE = {
  threshold: 2.5, // m/s of closing speed below which a knock leaves no mark (a nudge)
  rate: 0.022, // share of a part's life taken per m/s over the threshold, at the part facing the knock
  tiers: [0.1, 0.3, 0.6], // yellow from 10%, orange from 30%, red from 60% (our choice)
  // How much of a knock facing a part reaches the parts behind it.
  reach: { body: 1, aero: 0.9, suspension: 0.45, brake: 0.3, steering: 0.35, engine: 0.25, transmission: 0.1 },
  propScale: 0.25, // props are light: their knock counts this much
};

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** options: anything in DAMAGE, e.g. { rate: 0.01 } for tougher cars, { threshold: 5 }. */
export function createDamage(options = {}) {
  const o = Object.assign({}, DAMAGE, options);
  o.reach = Object.assign({}, DAMAGE.reach, options.reach);
  const parts = Object.fromEntries(DAMAGE_PARTS.map((k) => [k, 0]));
  const morph = new Float32Array(4); // front, rear, left, right
  let last = { speed: 0, forward: 0, left: 0 };
  const add = (k, v) => { parts[k] = clamp01(parts[k] + v); };

  const dents = [];
  const damage = {
    parts, morph, dents, options: o,
    /** The last knock that did damage: closing speed m/s and its direction in the car's axes (unit, forward and left). */
    get last() { return last; },
    /** Whole-car condition, 0 (new) to 1 (wrecked): the mean of the parts. */
    get total() { let t = 0; for (const k of DAMAGE_PARTS) t += parts[k]; return t / DAMAGE_PARTS.length; },
    tier(part) {
      const v = parts[part], t = o.tiers;
      return v >= t[2] ? 3 : v >= t[1] ? 2 : v >= t[0] ? 1 : 0;
    },
    /** A knock by hand: closing speed (m/s) from a direction in the car's axes (where the blow comes from: forward +, left +). */
    hit(speed, forward, left) {
      const over = speed - o.threshold;
      if (!(over > 0)) return false;
      const n = Math.hypot(forward, left) || 1, f = forward / n, l = left / n;
      const amount = over * o.rate, r = o.reach;
      const front = Math.max(0, f), rear = Math.max(0, -f), lside = Math.max(0, l), rside = Math.max(0, -l);
      add('bodyFront', amount * r.body * front);
      add('bodyRear', amount * r.body * rear);
      add('bodyLeft', amount * r.body * lside);
      add('bodyRight', amount * r.body * rside);
      add('aero', amount * r.aero * Math.max(front, rear));
      add('engine', amount * r.engine * front);
      add('transmission', amount * r.transmission * rear);
      add('steering', amount * r.steering * Math.max(front, 0.5 * (lside + rside)));
      // Corners: a corner takes what comes at it from the front or back and from its side.
      // A knock straight on the nose shares between both front corners.
      const corner = (end, side, other) => end * (0.5 + 0.5 * side - 0.5 * other) + side * (1 - end) * 0.7;
      const fl = corner(front, lside, rside), fr = corner(front, rside, lside), rl = corner(rear, lside, rside), rr = corner(rear, rside, lside);
      add('suspensionFL', amount * r.suspension * fl); add('suspensionFR', amount * r.suspension * fr);
      add('suspensionRL', amount * r.suspension * rl); add('suspensionRR', amount * r.suspension * rr);
      add('brakeFL', amount * r.brake * fl); add('brakeFR', amount * r.brake * fr);
      add('brakeRL', amount * r.brake * rl); add('brakeRR', amount * r.brake * rr);
      morph[0] = parts.bodyFront; morph[1] = parts.bodyRear; morph[2] = parts.bodyLeft; morph[3] = parts.bodyRight;
      last = { speed, forward: f, left: l };
      return true;
    },
    /** Read this step's knocks off car.tel. Call after car.step and collideCars. */
    step(car) {
      const tel = car.tel, h = tel.heading, sh = Math.sin(h), ch = Math.cos(h);
      // Impulse on the car points away from what hit it; the blow comes from the opposite way.
      const knock = (speed, jx, jz) => {
        if (!(speed > o.threshold)) return;
        if (!jx && !jz) return; // no direction: nothing to place it on
        // forward is (sin h, cos h), left is (cos h, -sin h)
        damage.hit(speed, -(jx * sh + jz * ch), -(jx * ch - jz * sh));
      };
      let wall = false, pair = false, prop = false;
      for (const e of tel.contacts || []) {
        if (e.prop) prop = true;
        else if (e.material === 'car') pair = true;
        else wall = true;
        if (e.closing <= o.threshold || e.energy <= 0 || !o.rate) continue;
        // Partition damage by work so dividing a hit into substeps cannot multiply it.
        const before = e.priorEnergy || 0;
        const equivalent = work => Math.max(0,Math.sqrt(2*work/car.spec.mass)-o.threshold);
        const speed = (equivalent(before+e.energy)-equivalent(before)) * (e.prop ? o.propScale : 1);
        if (!speed) continue;
        const amount = speed * o.rate;
        const dz = -(e.nx*sh+e.nz*ch), dx = -(e.nx*ch-e.nz*sh);
        damage.hit(o.threshold + speed, dz, dx);
        let dent = dents.find(d => (d.x-e.left)**2+(d.z-e.forward)**2 < .36);
        if (!dent) {
          if (dents.length === 24) dents.shift();
          dent = { x:e.left, z:e.forward, dx, dz, depth:0, radius:Math.min(1.85,1+e.width*.45) };
          dents.push(dent);
        }
        dent.depth = Math.min(.38, dent.depth + amount*(.55+.4*e.compression));
      }
      if (!wall) knock(tel.worldHit, tel.worldImpulseX, tel.worldImpulseZ);
      if (!pair) knock(tel.carHit, tel.carImpulseX, tel.carImpulseZ);
      // A prop leaves at about the closing speed; it counts for less, being light.
      if (!prop && tel.propImpulse > 0 && tel.propMass > 0) knock(o.propScale * tel.propImpulse / tel.propMass, tel.propImpulseX, tel.propImpulseZ);
    },
    reset() { dents.length = 0; for (const k of DAMAGE_PARTS) parts[k] = 0; morph.fill(0); last = { speed: 0, forward: 0, left: 0 }; },
  };
  return damage;
}
