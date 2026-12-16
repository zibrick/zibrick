// Loaded into the service worker (quasar.config.js → importScripts). Android's "Share → ZiBrick"
// POSTs files and text to /share-target (manifest share_target): keep them in a cache and open the
// app, which picks them up (src/lib/incoming.js).
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.origin !== self.location.origin || url.pathname !== '/share-target') return;
  event.respondWith(
    (async () => {
      try {
        const form = await event.request.formData();
        await caches.delete('zibrick-share');
        const cache = await caches.open('zibrick-share');
        const text = ['title', 'text', 'url'].map((k) => form.get(k) || '').join('\n');
        await cache.put('/shared/text', new Response(text));
        let i = 0;
        for (const f of form.getAll('files')) {
          // programs are small: anything over 5 MB is not one of ours
          if (!(f instanceof File) || f.size > 5 * 1024 * 1024) continue;
          await cache.put(`/shared/file-${i++}`, new Response(f, { headers: { 'x-name': encodeURIComponent(f.name) } }));
        }
      } catch {
        // nothing usable: just open the app
      }
      // only an installed app gets shares: like the Play app's start URL, no analytics (index.html)
      return Response.redirect('/?shared&src=twa', 303);
    })(),
  );
});
