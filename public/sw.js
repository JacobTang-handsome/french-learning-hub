const CACHE='french-hub-shell-v2.1.0';
const ASSETS=['/','/index.html','/bootstrap.js','/app.js','/core.js','/styles.css','/manifest.webmanifest','/data/history.json','/icons/icon-192.png','/icons/icon-512.png','/icons/maskable-512.png','/icons/apple-touch-icon.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('french-hub-shell-')&&k!==CACHE)await caches.delete(k);await self.clients.claim();})()));
self.addEventListener('message',event=>{if(event.data==='ACTIVATE_UPDATE')self.skipWaiting();});
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 // Never cache API responses or authorized requests. Saved curriculum lives in local storage.
 if(event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')||event.request.headers.has('Authorization'))return;
 event.respondWith((async()=>{
   const cached=await caches.match(event.request);
   if(cached)return cached;
   try{return await fetch(event.request);}catch(e){if(event.request.mode==='navigate')return await caches.match('/index.html');throw e;}
 })());
});
