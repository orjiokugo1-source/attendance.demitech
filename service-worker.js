const CORE='dt-core-v1', LIB='dt-lib-v1';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(
  caches.keys().then(k=>Promise.all(k.filter(x=>x!==CORE&&x!==LIB).map(x=>caches.delete(x)))).then(()=>self.clients.claim())
));
self.addEventListener('fetch',e=>{
  const r=e.request; if(r.method!=='GET') return;
  const u=new URL(r.url);
  if(u.origin===location.origin){
    e.respondWith(fetch(r).then(res=>{
      if(res.ok){const c=res.clone();caches.open(CORE).then(x=>x.put(r,c))}
      return res;
    }).catch(()=>caches.match(r).then(m=>m||caches.match('index.html'))));
  }else if(/jsdelivr|unpkg/.test(u.hostname)){
    e.respondWith(caches.open(LIB).then(async c=>{
      const m=await c.match(r); if(m) return m;
      const res=await fetch(r);
      if(res.ok||res.type==='opaque') c.put(r,res.clone());
      return res;
    }));
  }
});
