import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {dirname,join,normalize} from 'node:path';
import {parseSync,transformSync} from 'rolldown/utils';

const files=readdirSync('src',{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(f.parentPath,f.name));
const read=f=>readFileSync(f,'utf8');
const graph=new Map();
const html=read('index.html');
const ids=Array.from(html.matchAll(/\bid="([^"]+)"/g),m=>m[1]);
assert.equal(new Set(ids).size,ids.length,'Duplicate HTML IDs');
for(const name of ['package.json','tsconfig.json'])JSON.parse(read(name));
for(const file of [...files,'vite.config.ts']){
  const text=read(file);
  assert(!/\bTODO\b|\bas\s+any\b|catch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(text),file);
  if(file.endsWith('.css')){assert.equal(text.split('{').length,text.split('}').length);continue}
  for(const [,id] of text.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g))assert(ids.includes(id),`${file}: missing #${id}`);
  const {program,errors}=parseSync(file,text);assert.equal(errors.length,0,file);
  const edges=[];graph.set(file,edges);
  for(const node of program.body){
    if(!node.source?.value?.startsWith('.')||node.importKind==='type'||node.exportKind==='type')continue;
    if(node.specifiers?.length&&node.specifiers.every(s=>s.importKind==='type'))continue;
    const base=normalize(join(dirname(file),node.source.value));
    const dep=files.includes(base)?base:`${base}.ts`;
    assert(files.includes(dep),`${file}: missing ${dep}`);
    if(dep.endsWith('.ts'))edges.push(dep);
  }
}
const done=new Set(),stack=new Set();
function visit(file){
  if(done.has(file))return;
  assert(!stack.has(file),`Runtime cycle: ${[...stack,file].join(' -> ')}`);
  stack.add(file);for(const dep of graph.get(file))visit(dep);stack.delete(file);done.add(file);
}
for(const file of graph.keys())visit(file);
console.log(`PASS ${files.length} source files + 4 entry/config files, ${ids.length} HTML IDs, static import graph acyclic`);

const {CAR_CATALOG}=await import('../src/assets/cars/CarCatalog.ts');
for(const c of Object.values(CAR_CATALOG)){
  const verify=o=>{for(const n of Object.values(o))if(typeof n==='number')assert(Number.isFinite(n),c.name);else if(n&&typeof n==='object')verify(n)};
  verify(c);assert(c.dimensions.wheelRadius>0&&c.dimensions.wheelbase>0&&c.massKg>0&&c.gearRatios.length>0&&c.gearRatios.every(n=>n>0));
  assert(c.torqueCurve.length>=2&&c.torqueCurve.every((p,i,a)=>!i||p.rpm>a[i-1].rpm));
}
const {ROAD_PATHS,sampleRoadPaths}=await import('../src/procedural/RoadSplineData.ts');
assert.throws(()=>sampleRoadPaths(0),RangeError);
const samples=sampleRoadPaths(7);
for(const [i,road] of ROAD_PATHS.entries()){
  const path=samples.filter(p=>p.path===i);assert(path.length>1);
  for(const [j,p] of path.entries()){
    const prev=path[j-1]??(road.closed?path.at(-1):p);
    assert(Math.abs(Math.hypot(p.tx,p.tz)-1)<1e-6&&p.width>0&&Math.hypot(prev.x-p.x,prev.z-p.z)<18,`${road.name}: ${j}`);
  }
}
console.log(`PASS ${Object.keys(CAR_CATALOG).length} car specifications and ${samples.length} samples across ${ROAD_PATHS.length} horizontal splines`);

// Node's native type stripping requires explicit file extensions.
const catalog=new URL('../src/assets/cars/CarCatalog.ts',import.meta.url);
const code=transformSync('ProfileStore.ts',read('src/ProfileStore.ts')).code.replace('./assets/cars/CarCatalog',catalog.href);
const {ProfileStore}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const key='apex.racing.profile.v1',store=new Map();
const disk={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
store.set(key,JSON.stringify({version:1,wins:3,car:'supra-a90',best:{circuit:201}}));
const first=new ProfileStore(disk);assert.equal(first.data.finishes,3);first.data.best.circuit=170;assert(first.save());
assert.equal(new ProfileStore(disk).data.best.circuit,170);
store.set(key,'{');const recovered=new ProfileStore(disk);assert.equal(recovered.data.best.circuit,201);assert(recovered.save());
store.set(key,'{"version":99}');assert(!new ProfileStore(disk).save());assert.equal(store.get(key),'{"version":99}');
store.clear();const a=new ProfileStore(disk),b=new ProfileStore(disk);assert(a.save());assert(!b.save());
const full=new ProfileStore({...disk,setItem(){throw new DOMException('Full','QuotaExceededError')}});
const warn=console.warn;let quota=false;
try{console.warn=(_,error)=>{quota=error.name==='QuotaExceededError'};assert(!full.save()&&quota&&full.notice)}finally{console.warn=warn}
console.log('PASS profile migration, round trip, backup, newer schema refusal, conflicting tab and quota error');

const carCatalog=new URL('../src/assets/cars/CarCatalog.ts',import.meta.url);
const weather=new URL('../src/world/WeatherSystem.ts',import.meta.url);
const challengeCode=transformSync('ChallengeCode.ts',read('src/ChallengeCode.ts')).code
  .replace('./assets/cars/CarCatalog',carCatalog.href).replace('./world/WeatherSystem',weather.href);
const {encodeChallenge,decodeChallenge,makeChallengeUrl}=await import('data:text/javascript;base64,'+Buffer.from(challengeCode).toString('base64'));
const source={car:'supra-a90',event:'track',hour:18.47,weather:'storm',record:8400.5};
const token=encodeChallenge(source);assert.deepEqual(decodeChallenge(token),{...source,hour:18.47});
assert.equal(decodeChallenge(token.slice(0,-1)+(token.endsWith('0')?'1':'0')),null);
assert.equal(decodeChallenge('%%%'),null);assert.throws(()=>encodeChallenge({...source,hour:24}),RangeError);
const challengeUrl=new URL(makeChallengeUrl('https://example.test/?showcase=1#old',source));
assert.equal(challengeUrl.searchParams.get('showcase'),'1');assert.equal(challengeUrl.hash,'');assert.deepEqual(decodeChallenge(challengeUrl.searchParams.get('challenge')),{...source,hour:18.47});
console.log('PASS challenge encode/decode, checksum rejection, bounds validation and query preservation');

const threeModule=new URL('../node_modules/three/build/three.module.js',import.meta.url).href;
const damageSource=transformSync('BodyDamage.ts',read('src/vehicle/BodyDamage.ts')).code.replace(/from ["']three["']/,`from '${threeModule}'`);
const {BodyDamage}=await import('data:text/javascript;base64,'+Buffer.from(damageSource).toString('base64'));
const T=await import(threeModule),root=new T.Group(),body=new T.Mesh(new T.SphereGeometry(1,24,16),new T.MeshStandardMaterial());
body.name='SM_Body_test';root.add(body);const pristine=body.geometry,damage=new BodyDamage();
assert.equal(damage.hit(root,{width:1.8,length:4.2},20,1,0,.4),'Left');
assert(damage.percent>0);assert.notEqual(body.geometry,pristine);
const damaged=body.geometry.getAttribute('position').array.slice();damage.reset();
assert.equal(body.geometry,pristine);assert.equal(damage.percent,0);assert.notDeepEqual(body.geometry.getAttribute('position').array,damaged);
console.log('PASS isolated impact deformation, severity and pristine-geometry restoration');
