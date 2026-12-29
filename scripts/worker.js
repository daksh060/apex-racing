const prefix='apex-island:'+self.registration.scope+':',name=prefix+revision;
const paths=new Set(files.map(path=>new URL(path,self.registration.scope).href));
const home=new URL('index.html',self.registration.scope).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(name);
  await cache.addAll([...paths].map(url=>new Request(url,{cache:'reload'})));
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==name)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET'||request.headers.has('Range'))return;
  const url=new URL(request.url);url.search='';
  const navigation=request.mode==='navigate'&&(url.href===home||url.href===self.registration.scope);
  const key=navigation?home:request.url;
  if(!paths.has(key))return;
  event.respondWith(caches.open(name).then(cache=>cache.match(key)).catch(()=>undefined).then(hit=>hit||fetch(request)));
});
