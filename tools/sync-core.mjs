// 把驾驶内核拷进 src/core/（不直接引用：内核改了，游戏的手感不跟着变）。
// 用法：node tools/sync-core.mjs   内核目录默认 ../drive-core，分支用 main。
// 拷完记下内核的提交号到 src/core/VERSION；之后跑 pnpm check:drive 复核台架。
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const from = new URL('../../drive-core/', import.meta.url);
const to = new URL('../src/core/', import.meta.url);
const kit = ['camera.js', 'audio.js', 'haptics.js', 'gamepad.js', 'engine-audio/index.js', 'engine-audio/engine-model.js', 'sound-pack/feedback.js'];
for (const f of ['package.json','src/index.js',...kit.map(k=>'kit/'+k)]) readFileSync(new URL(f, from));
const git = (c) => execSync('git ' + c, { cwd: from }).toString().trim();
git('rev-parse --verify HEAD');
rmSync(to, { recursive: true, force: true });
mkdirSync(new URL('kit/', to), { recursive: true });
for (const f of kit) mkdirSync(new URL('./', new URL('kit/' + f, to)), { recursive: true });
for (const f of readdirSync(new URL('src/', from))) if (f.endsWith('.js')) cpSync(new URL('src/' + f, from), new URL(f, to));
for (const f of kit) cpSync(new URL('kit/' + f, from), new URL('kit/' + f, to));
const dirty = git('status --porcelain -- src kit') ? '（有未提交的改动）' : '';
const ver = JSON.parse(readFileSync(new URL('package.json', from), 'utf8')).version;
writeFileSync(new URL('VERSION', to), `${ver} ${git('rev-parse --abbrev-ref HEAD')} ${git('rev-parse --short HEAD')}${dirty}\n`);
console.log('✓ src/core ←', git('rev-parse --abbrev-ref HEAD'), git('rev-parse --short HEAD'), dirty);
