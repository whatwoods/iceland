import { cars } from '../src/drivetrain.js';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), n => alphabet[n % alphabet.length]).join('');
const reply = (data, status = 200) => Response.json(data, {status, headers:{'Cache-Control':'no-store'}});

function position(s) {
  if (!s || typeof s.model !== 'string' || !Object.hasOwn(cars, s.model)) return;
  const { model, paint, x, y, h, heading, pitch, roll, brake, speed, active } = s;
  if (![x,y,h,heading,pitch,roll,brake,speed].every(Number.isFinite) ||
    !Number.isInteger(paint) || paint < 0 || paint > 0xffffff || typeof active !== 'boolean' ||
    x < 0 || x > 1000000 || y < 0 || y > 1000000 || Math.abs(h) > 4000 ||
    Math.abs(heading) > 2*Math.PI || Math.abs(pitch) > 3.2 || Math.abs(roll) > 3.2 ||
    brake < 0 || brake > 1 || Math.abs(speed) > 250) return;
  return JSON.stringify({ model, paint, x, y, h, heading, pitch, roll, brake, speed, active });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/convoy') return env.ASSETS.fetch(request);
    if (request.method !== 'POST') return reply({error:'method'},405);
    if (!request.headers.get('Content-Type')?.startsWith('application/json') ||
        request.headers.get('Sec-Fetch-Site') === 'cross-site') return reply({error:'request'},403);
    if (+request.headers.get('Content-Length') > 2048) return reply({error:'size'},413);
    const data = await request.json().catch(() => null);
    const action = data?.action;
    if (!['create','join','sync','leave'].includes(action)) return reply({error:'action'},400);
    const enter = action === 'create' || action === 'join';
    const room = action === 'create' ? code() : data.room;
    const token = enter ? crypto.randomUUID() : data.token;
    if (typeof room !== 'string' || !/^[A-HJ-NP-Z2-9]{6}$/.test(room) ||
        typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token)) return reply({error:'code'},400);
    const sql = (q,...args) => env.DB.prepare(q).bind(...args);
    if (action === 'leave') {
      await sql('DELETE FROM drivers WHERE room=? AND token=?',room,token).run();
      return reply({left:true});
    }
    const state = position(data.state);
    if (!state) return reply({error:'state'},400);
    const now = Date.now(), cutoff = now - 20000;
    const batch = [];
    if (action === 'create') {
      batch.push(sql('DELETE FROM drivers WHERE seen < ?', cutoff),
        sql('INSERT INTO drivers SELECT ?,?,1,?,? WHERE NOT EXISTS(SELECT 1 FROM drivers WHERE room=?)',
          room,token,state,now,room));
    } else if (action === 'join') {
      // 选座和写入在同一批事务里，避免两台设备同时抢到最后一个位置。
      batch.push(sql('DELETE FROM drivers WHERE room=? AND seen < ?', room, cutoff),
        sql(`INSERT INTO drivers SELECT ?,?,n,?,? FROM
          (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4)
          WHERE EXISTS(SELECT 1 FROM drivers WHERE room=?)
          AND NOT EXISTS (SELECT 1 FROM drivers WHERE room=? AND slot=n) ORDER BY n LIMIT 1`,
          room,token,state,now,room,room));
    } else {
      batch.push(sql('UPDATE drivers SET state=?,seen=? WHERE room=? AND token=? AND seen>=?',
        state,now,room,token,cutoff));
    }
    batch.push(sql('SELECT slot, state, seen, token=? AS self FROM drivers WHERE room=? AND seen>=? ORDER BY slot',
      token,room,cutoff));
    const results = await env.DB.batch(batch);
    const rows = results.at(-1).results;
    const self = rows.find(r => r.self);
    if (!self) return enter && rows.length ? reply({error:action === 'join' ? 'full':'retry'},409)
                                         : reply({error:'expired'},404);
    const peers = rows.filter(r => !r.self).map(r => ({slot:r.slot,seen:r.seen,...JSON.parse(r.state)}));
    return reply({room,token,slot:self.slot,peers});
  }
};
