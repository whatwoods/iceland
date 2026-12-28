import { build } from 'vite';
import { cp } from 'node:fs/promises';
await build({configFile:false,publicDir:false,build:{
  lib:{entry:'worker/index.js',formats:['es'],fileName:()=>'index.js'},
  outDir:'dist/server',target:'es2022',minify:false
}});
for (const dir of ['.openai','drizzle']) await cp(dir,'dist/'+dir,{recursive:true});
