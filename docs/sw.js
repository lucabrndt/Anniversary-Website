// Entschlüsselt Seiten und Fotos im Browser, sobald das Passwort eingegeben wurde.
var BASE = new URL('./', self.location).href;
var cache = null; // { id, key, manifest }
var lastError = '';

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('message', function (e) {
  if (e.data === 'claim') e.waitUntil(self.clients.claim());
  if (e.data === 'status' && e.ports[0]) e.ports[0].postMessage(lastError || 'no key');
});

function readKey() {
  return new Promise(function (resolve, reject) {
    var open = indexedDB.open('site-lock', 1);
    open.onupgradeneeded = function () { open.result.createObjectStore('keys'); };
    open.onerror = function () { reject(open.error); };
    open.onsuccess = function () {
      var db = open.result;
      var get = db.transaction('keys').objectStore('keys').get('key');
      get.onsuccess = function () { db.close(); resolve(get.result); };
      get.onerror = function () { db.close(); reject(get.error); };
    };
  });
}

async function decrypt(key, path) {
  var res = await fetch(BASE + path, { cache: 'no-cache' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  var data = await res.arrayBuffer();
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12));
}

async function loadManifest(key) {
  return JSON.parse(new TextDecoder().decode(await decrypt(key, 'enc/manifest.bin')));
}

async function handle(request, path) {
  try {
    var stored = await readKey();
    if (!stored || !stored.raw) return fetch(request);
    // Beim Seitenaufruf immer das aktuelle Manifest holen (neuer Build).
    if (!cache || cache.id !== stored.id || request.mode === 'navigate') {
      var key = await crypto.subtle.importKey('raw', stored.raw, 'AES-GCM', false, ['decrypt']);
      cache = { id: stored.id, key: key, manifest: await loadManifest(key) };
    }
    var entry = cache.manifest[path];
    if (!entry) return fetch(request);
    return new Response(await decrypt(cache.key, entry.file), {
      headers: { 'Content-Type': entry.type, 'Cache-Control': 'no-store' }
    });
  } catch (err) {
    lastError = String(err && (err.name + ' ' + err.message));
    return fetch(request); // falscher oder veralteter Schlüssel: Sperrseite
  }
}

self.addEventListener('fetch', function (e) {
  var url = e.request.url.split('#')[0].split('?')[0];
  if (e.request.method !== 'GET' || url.indexOf(BASE) !== 0) return;
  var path = decodeURIComponent(url.slice(BASE.length)) || 'index.html';
  if (path.indexOf('enc/') === 0) return;
  if (!/\.(html|jpe?g|png|webp|gif|mp4)$/i.test(path) && path !== 'preloader.js') return;
  e.respondWith(handle(e.request, path));
});
