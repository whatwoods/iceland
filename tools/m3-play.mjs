import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { withBrowser } from './cdp.mjs';
import { unproject, convergence } from '../src/world/projection.js';
import { Roads } from '../src/world/roads.js';
import { snapRoad } from '../src/world/navigation.js';
import { coursePoint, buildCourse } from '../src/game/course.js';
import graph from '../src/generated/roads.js';
import data from '../src/generated/events.js';
const roads = new Roads();
for (const _ of roads.build(graph)) {
}
const sights = JSON.parse(await fs.readFile('docs/data/landmarks.json'));
const args = process.argv.slice(2),
  screens = args.includes('portrait')
    ? [[390, 844]]
    : args.includes('landscape')
      ? [[844, 390]]
      : [
          [390, 844],
          [844, 390],
        ];
const only = args
  .find((a) => a.startsWith('only='))
  ?.slice(5)
  .split(',');
process.env.M2B_AUDIT = '1';
const report = {};
for (const [width, height] of screens)
  await withBrowser(async ({ send, evaluate, sleep }) => {
    const wait = async (expr, limit = 90000) =>
      evaluate(
        `(async()=>{const start=performance.now();while(!(${expr})){if(performance.now()-start>${limit})throw Error(${JSON.stringify(expr)});await new Promise(r=>setTimeout(r,20))}})()`,
        limit + 2000,
      );
    const ready = () =>
      wait('window.__g && __g.stats().teleportReadyMs!==null && document.querySelector("#loading").hidden');
    {
      const portrait = width < height,
        type = portrait ? 'portrait' : 'landscape',
        shot = async (name) => {
          const { data } = await send('Page.captureScreenshot', {
            format: 'jpeg',
            quality: 90,
            fromSurface: true,
          });
          await fs.writeFile('shots/m3_' + type + '_' + name + '.jpg', Buffer.from(data, 'base64'));
          console.log(type, name);
        };
      const enabled = (n) => !only || only.includes(n);
      async function captureNotice(name, selector, condition) {
        // 保留实际弹层的一帧，避免软件渲染截图返回前两秒提示已经收起。
        await evaluate(`(async()=>{
          let el;
          const start = performance.now();
          do {
            await new Promise(requestAnimationFrame);
            el = document.querySelector(${JSON.stringify(selector)});
            if (performance.now() - start > 45000) throw Error('等待驾驶提示超时');
          } while (el.hidden || !(${condition}));
          const still = el.cloneNode(true);
          still.dataset.shot = 'still';
          still.classList.remove('exit');
          still.style.animation = 'none';
          el.after(still);
          await new Promise(requestAnimationFrame);
        })()`, 50000);
        try {
          if (name === 'sign') await ready();
          await shot(name);
        }
        finally { await evaluate("document.querySelector('[data-shot=still]').remove()"); }
      }
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await send('Page.navigate', { url: (process.env.M3_RUN_PAGE || 'http://127.0.0.1:' + (process.env.LONGROAD_PORT || '5351') + '/dist/index.html') + '?quality=high' });
      await ready();
      report[type] = await evaluate(
        '({quality:__g.stats().quality,cold:__g.stats().timings.firstFrameMs,heap:__g.stats().heapBytes,programs:__g.stats().programs})',
      );
      assert.equal(report[type].quality, 'high');
      const first = data.events[0];
      async function place(x, y, h) {
        const ll = unproject(x, y);
        await evaluate(
          '__g.teleport(' + [...ll, h ?? 90].join(',') + ');__g.measureRate(1);__g.auto(false)',
        );
        await ready();
      }
      if (enabled('sign')) {
        const q = coursePoint(buildCourse(roads, data.events[1]), 500),
          ll = unproject(q.x, q.y);
        const heading = (Math.atan2(q.ux, q.uy) * 180) / Math.PI + convergence(ll[1]);
        await evaluate('__g.teleport(' + [...ll, heading].join(',') + ')');
        await captureNotice('sign', '#toast', "el.querySelector('.dist').textContent.includes('公里')");
      }
      if (enabled('intro')) {
        await evaluate('__g.reset()');
        await ready();
        await evaluate('__g.measureRate(75);__g.auto(true)');
        await wait('__g.game.entry?.id==="road-01"', 130000);
      } else if (enabled('entry') || enabled('race')) await place(...first.start);
      if (enabled('entry') || enabled('intro')) {
        await wait('!document.querySelector("#entry").hidden');
        await shot('entry');
      }
      if (enabled('race') || enabled('intro')) {
        await evaluate('document.querySelector("#entry button").click();__g.auto(true);__g.measureRate(1)');
        await ready();
        await wait('!document.querySelector("#grid").hidden');
        await shot('grid');
        await evaluate('document.querySelector("#grid .go").click()');
        await wait('__g.game.race?.phase==="countdown"&&!document.querySelector("#count").hidden');
        await shot('countdown');
        await evaluate('__g.measureRate(16)');
        await wait('__g.game.race?.course.progress>100');
        await evaluate('__g.measureRate(1)');
        await sleep(300);
        await shot('race');
        await evaluate('__g.measureRate(30)');
        await wait(
          '__g.game.race.next===0&&__g.game.race.course.progress>__g.game.race.checks[0]-105 || __g.game.race.next>0',
        );
        await evaluate('__g.measureRate(1)');
        await shot('checkpoint');
        await evaluate('__g.measureRate(90)');
        await wait('__g.game.race.phase==="result"');
        await sleep(1000);
        await shot('result');
        report[type].firstRace = await evaluate(
          '({win:__g.game.race.success,rank:__g.game.race.rank,unlocked:__g.game.progress.owned})',
        );
        await evaluate('__g.game.leave();__g.measureRate(70);__g.auto(true)');
        await wait('__g.game.progress.camps.includes("capital")', 120000);
        report[type].camp = true;
        assert.equal(report[type].firstRace.win, true);
        assert.equal(report[type].firstRace.rank, 1);
        assert(report[type].firstRace.unlocked.includes('C'));
        await evaluate('__g.auto(false);__g.measureRate(1)');
      }
      if (enabled('challenge') || enabled('combo')) {
        const c = data.challenges.find((c) => c.type === 'speed'),
          q = snapRoad(roads, ...c.start),
          s = q.s,
          h = Math.atan2(s.dx, s.dy);
        await place(
          c.start[0] - (s.dx / s.len) * 7,
          c.start[1] - (s.dy / s.len) * 7,
          (h * 180) / Math.PI + convergence(unproject(...c.start)[1]),
        );
        await evaluate(
          '(()=>{const c=__g.vehicle();c.speed=37;c.vx=Math.sin(c.heading)*37;c.vy=Math.cos(c.heading)*37;})()',
        );
        await wait('document.querySelector("#activity").innerText.includes("PB")');
        if (enabled('challenge')) await captureNotice('challenge', '#activity', "el.innerText.includes('PB')");
        if (enabled('combo')) {
          await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Space', key: ' ' });
          await wait('!document.querySelector("#chain").hidden');
          await shot('combo');
          await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Space', key: ' ' });
        }
      }
      for (const [key, id] of [
        ['postcard', 'skogafoss'],
        ['hotspring', 'kualaug'],
        ['relic', 'relic-selatangar'],
      ]) {
        if (!enabled(key)) continue;
        const site = sights.find((s) => s.id === id),
          v = { ...(key === 'postcard' ? site.camera : site) };
        if (key !== 'postcard') {
          const angle = (site.camera.heading_deg * Math.PI) / 180;
          v.lat -= (Math.cos(angle) * 16) / 111320;
          v.lon -= (Math.sin(angle) * 16) / (111320 * Math.cos((v.lat * Math.PI) / 180));
        }
        await evaluate(
          `__g.game.progress.discoveries=__g.game.progress.discoveries.filter(id=>id!==${JSON.stringify(id)});__g.teleport(${v.lat},${v.lon},${site.camera.heading_deg});__g.measureRate(1);__g.auto(false)`,
        );
        if (key === 'postcard') await captureNotice(key, '#freeze', 'el.querySelector("img").complete');
        else {
          await wait('__g.game.progress.discoveries.includes(' + JSON.stringify(id) + ')');
          await shot(key);
        }
        if (key === 'postcard') {
          const photo = await evaluate(`(async()=>{
          const db=await new Promise((ok,no)=>{const r=indexedDB.open('iceland.postcards',1);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
          const blob=await new Promise((ok,no)=>{const r=db.transaction('images').objectStore('images').get('skogafoss');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
          const img=await createImageBitmap(blob);const out={bytes:blob.size,width:img.width,height:img.height};img.close();db.close();return out;
        })()`);
          assert.equal(photo.width, 720);
          assert.equal(photo.height, 405);
          assert(photo.bytes <= 60000);
          report[type].postcard = photo;
        }
      }
      for (const e of data.events.filter((e) => e.special)) {
        if (!enabled(e.id)) continue;
        const instant = { plane: 6.5, horses: 2.8, lava: 4.2, storm: 110, sunset: 1050, aurora: 9 }[e.id];
        await evaluate(`__g.event('${e.id}');__g.auto(true);__g.measureRate(${instant > 100 ? 100 : 4})`);
        await ready();
        await wait('__g.game.race.phase==="running"&&__g.game.race.elapsed>' + instant, 150000);
        await evaluate('__g.measureRate(1)');
        await sleep(120);
        await shot(e.id);
        await evaluate('__g.game.leave()');
        await ready();
      }
      if (enabled('garage')) {
        await evaluate('__g.lineup()');
        await wait('document.querySelectorAll(".lineup figure").length===14');
        await shot('garage');
      }
      report[type].end = await evaluate(
        '({heap:__g.stats().heapBytes,programs:__g.stats().programs,save:JSON.stringify(__g.save()).length})',
      );
      const suffix = only ? '-' + only.join('-') : '';
      await fs.writeFile('data-raw/m3-play-' + type + suffix + '.json', JSON.stringify(report[type], null, 2));
    }
  });
