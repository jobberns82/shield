'use strict';
// Service worker van Shield: ontvangt meldingen (Web Push) en zet het getal op het pictogram.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch { /* geen geldige inhoud */ }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.titel || 'Shield', { body: d.tekst || '', tag: d.tag, icon: 'icon-192.png', badge: 'icon-192.png', data: { url: d.url || './' } });
    try { if (self.navigator.setAppBadge && d.badge) await self.navigator.setAppBadge(d.badge); } catch { /* niet ondersteund */ }
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    for (const c of l) if ('focus' in c) return c.focus();
    return self.clients.openWindow(url);
  }));
});
