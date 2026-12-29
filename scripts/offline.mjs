import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const files=['index.html','manifest.webmanifest','apex-192.png','apex-512.png','credits.txt',
  'assets/models/hero_car.glb',...['kaze-gtr','supra-a90','dune-rally-x'].map(name=>`assets/vehicles/${name}.glb`),
  ...readdirSync('dist/assets').filter(name=>/\.(css|js)$/.test(name)).map(name=>'assets/'+name)];
const worker=readFileSync('scripts/worker.js','utf8');
const hash=createHash('sha256').update(worker);
for(const file of files)hash.update(file).update(readFileSync('dist/'+file));
writeFileSync('dist/sw.js',`const revision='${hash.digest('hex').slice(0,16)}',files=${JSON.stringify(files)};\n`+worker);
