// sw.js - MC-Lite phone: receives Web Push and opens the right screen. iOS web push has NO action buttons, so the deep link
// travels in the notification's data/tag and a tap opens the app there.
const BUILD = 'mclite-667ce69ba1';   // build.mjs stamps a hash of every phone-web file here: a deploy changes it, so the new worker installs on the next open
const SHELL = ['./', 'index.html', 'app.js', 'ui.js', 'projects.js', 'tabs.js', 'subs.js', 'mobs.js', 'runs.js', 'home.js', 'controls.js', 'requests.js', 'inbox.js', 'bugs.js', 'monster.js', 'manifest.webmanifest'];
// Pages lets the browser keep files for 10 minutes: a new build re-fetches them past that cache before it takes over, so the reload gets the new files.
self.addEventListener('install', (e) => e.waitUntil(Promise.all(SHELL.map((f) => fetch(f, { cache: 'reload' }).catch(() => {}))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== BUILD).map((k) => caches.delete(k)))).then(() => caches.open(BUILD)).then(() => self.clients.claim())));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Projects', { body: d.body || '', tag: d.tag || d.url || 'mclite', data: { url: d.url || '/' }, icon: 'icon-192.png', badge: 'icon-192.png' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => x.url.startsWith(self.registration.scope));
    return c && c.focus ? c.navigate(url).then((n) => (n || c).focus()).catch(() => self.clients.openWindow(url)) : self.clients.openWindow(url);
  }));
});
