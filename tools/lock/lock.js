(function () {
  var form = document.getElementById('lock-form');
  var input = document.getElementById('lock-password');
  var button = document.getElementById('lock-button');
  var message = document.getElementById('lock-message');
  var RELOADED = 'lockReloaded';

  if (!('serviceWorker' in navigator) || !window.crypto || !crypto.subtle) {
    button.disabled = true;
    message.textContent = 'This browser can’t open the page. Try a normal (not private) window.';
    return;
  }

  function store(mode, run) {
    return new Promise(function (resolve, reject) {
      var open = indexedDB.open('site-lock', 1);
      open.onupgradeneeded = function () { open.result.createObjectStore('keys'); };
      open.onerror = function () { reject(open.error); };
      open.onsuccess = function () {
        var db = open.result;
        var tx = db.transaction('keys', mode);
        var req = run(tx.objectStore('keys'));
        tx.oncomplete = function () { db.close(); resolve(req.result); };
        tx.onerror = function () { db.close(); reject(tx.error); };
      };
    });
  }

  async function opens(raw) {
    var key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    var res = await fetch('enc/manifest.bin', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var data = await res.arrayBuffer();
    try {
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12));
      return true;
    } catch (e) { return false; }
  }

  async function ready() {
    await navigator.serviceWorker.register('sw.js');
    var registration = await navigator.serviceWorker.ready;
    // Neue Version erst fertig laden lassen, bevor die Seite neu geladen wird.
    await registration.update().catch(function () {});
    var next = registration.installing || registration.waiting;
    if (next) await new Promise(function (resolve) {
      next.addEventListener('statechange', function () {
        if (next.state === 'activated' || next.state === 'redundant') resolve();
      });
    });
    registration = await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise(function (resolve) {
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
      registration.active.postMessage('claim'); // z. B. nach hartem Neuladen
    });
  }

  async function enter() {
    await ready();
    sessionStorage.setItem(RELOADED, '1');
    location.reload();
  }

  async function derive(password) {
    var config = await (await fetch('lock-config.json', { cache: 'no-cache' })).json();
    var salt = Uint8Array.from(atob(config.salt), function (c) { return c.charCodeAt(0); });
    var material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    // Rohe Schlüsselbytes: Safari kann CryptoKey-Objekte nicht überall wieder lesen.
    return crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: config.iterations },
      material, 256
    );
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    button.disabled = true;
    message.textContent = 'Opening…';
    try {
      var raw = await derive(input.value);
      if (!(await opens(raw))) {
        message.textContent = 'Wrong password.';
        input.select();
        button.disabled = false;
        return;
      }
      await store('readwrite', function (s) { return s.put({ id: Date.now(), raw: raw }, 'key'); });
      await enter();
    } catch (err) {
      message.textContent = 'Something went wrong. Please reload and try again.';
      button.disabled = false;
    }
  });

  // Gerät wurde schon entsperrt: direkt weiter (nur einmal, gegen Schleifen).
  (async function () {
    var tried = sessionStorage.getItem(RELOADED);
    sessionStorage.removeItem(RELOADED);
    var stored = await store('readonly', function (s) { return s.get('key'); });
    if (!stored || !stored.raw || !(await opens(stored.raw))) return;
    if (!tried) return enter();
    // Entsperrt, aber trotzdem wieder hier: Grund anzeigen.
    message.textContent = 'Unlocked, but the page did not load (' + await why() + ').';
  })().catch(function () {});

  function why() {
    var worker = navigator.serviceWorker.controller;
    if (!worker) return Promise.resolve('no service worker');
    return new Promise(function (resolve) {
      var channel = new MessageChannel();
      channel.port1.onmessage = function (e) { resolve(e.data); };
      setTimeout(function () { resolve('no answer'); }, 3000);
      worker.postMessage('status', [channel.port2]);
    });
  }
})();
