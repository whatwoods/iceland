// 从车模库的署名表生成游戏内可离线查看的名单。只列这次新增的 18 份原件。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import garage from '../src/generated/garage.js';
const root = path.resolve(process.argv.slice(2).find(arg => arg !== '--check') || path.join(import.meta.dirname, '../../car-models'));
const { originals } = await import(pathToFileURL(path.join(root, 'showroom/ring-sources.js')));
const rows = [];
for (const [id, { source }] of Object.entries(garage)) {
  const entry = originals[source];
  if (!entry) continue;
  const [title, url, author, profile] = entry;
  assert(title && author && /^https:\/\/sketchfab\.com\/3d-models\/.+[a-f0-9]{32}$/.test(url));
  assert(profile.startsWith('https://sketchfab.com/'));
  rows.push([id, title, url, author, profile]);
}
assert.equal(rows.length, 18);
assert.equal(new Set(rows.map(r => r[2])).size, rows.length);
const out = '// tools/sync-sources.mjs 生成，依次为车号、作品、原作链接、作者和主页。\nexport default [\n'
  + rows.map(row => '  ' + JSON.stringify(row) + ',\n').join('') + '];\n';
const file = new URL('../src/generated/credits.js', import.meta.url);
if (process.argv.includes('--check')) assert.equal(fs.readFileSync(file, 'utf8'), out, '车模署名有变，请运行 node tools/sync-sources.mjs');
else fs.writeFileSync(file, out);
console.log(rows.length, '份原作署名与当前车单对应');
