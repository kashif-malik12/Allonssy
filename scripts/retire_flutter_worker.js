// Allonssy web 20261217.1. Retire legacy Flutter registrations on update.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    try {
      await Promise.all(['flutter-app-cache', 'flutter-temp-cache', 'flutter-app-manifest']
        .map(name => caches.delete(name)));
    } finally {
      await self.registration.unregister();
    }
    // Refresh only the old cached homepage. Leave open app sessions alone.
    for (const client of await self.clients.matchAll({ type: 'window' })) {
      const url = new URL(client.url);
      if (url.pathname === '/' && !url.search && !url.hash) {
        await client.navigate(client.url);
      }
    }
  })());
});
