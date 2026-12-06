// Cache simple pour que l'app s'ouvre aussi hors connexion.
// Réseau d'abord, sans passer par le cache HTTP du navigateur : la dernière version est toujours prise quand il y a du réseau.
const CACHE='sticker-velo-v14';
const CORE=['./','index.html','manifest.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE.map(u=>new Request(u,{cache:'reload'})))));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const own=new URL(r.url).origin===location.origin;
  e.respondWith(fetch(own?new Request(r,{cache:'no-cache'}):r).then(res=>{
    if(res.ok||res.type==='opaque'){const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c))}
    return res}).catch(()=>caches.match(r,{ignoreSearch:true})));
});
