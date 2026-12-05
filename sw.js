// Lets BayBoard open on the iPad even when the shop Wi-Fi drops.
// Network first (so updates show up right away), falling back to the last copy.
const CACHE = 'bayboard-v1';
const CDN = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// "Share → BayBoard" from a scan tool (Android): park the report, then open the inbox.
async function receiveShare(request) {
  const form = await request.formData();
  const cache = await caches.open('bayboard-share');
  for (const f of form.getAll('report')) {
    if (!(f instanceof File)) continue;
    const key = new URL('./shared/' + Date.now() + Math.random().toString(36).slice(2) + '?name=' + encodeURIComponent(f.name), self.registration.scope);
    await cache.put(key, new Response(f, { headers: { 'Content-Type': f.type || 'application/pdf' } }));
  }
  return Response.redirect(new URL('./#/scans', self.registration.scope).href, 303);
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) { e.respondWith(receiveShare(e.request)); return; }
  if (e.request.method !== 'GET') return;
  const appFile = url.origin === location.origin;
  if (!appFile && !CDN.includes(url.hostname)) return; // never cache database/API calls
  e.respondWith(
    // App files skip the browser's 10-minute cache so an update shows on the next refresh.
    (appFile ? fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(e.request))
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
