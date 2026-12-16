/* © 2026 Yoyok Dwi Kurniarahman (@yo2dwi) */
var C='skp5d-v2',A=['./','./index.html','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./apple-touch-icon.png','./manifest.webmanifest'];
self.addEventListener('install',function(e){e.waitUntil(caches.open(C).then(function(c){return c.addAll(A)}).then(function(){return self.skipWaiting()}))});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(k){return Promise.all(k.filter(function(x){return x!==C}).map(function(x){return caches.delete(x)}))}).then(function(){return self.clients.claim()}))});
self.addEventListener('fetch',function(e){
  var r=e.request;if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
  e.respondWith(fetch(r).then(function(h){var c=h.clone();caches.open(C).then(function(x){x.put(r,c)});return h}).catch(function(){return caches.match(r)}));
});
