// 한 번 받은 노선은 인터넷이 없어도 달릴 수 있게 저장한다. 연결돼 있으면 늘 새것을 받는다
// shortcut: 아주 느린 연결에서도 저장본보다 새것을 기다린다. 느리다는 말이 나오면 시간 제한을 둔다
const BOX = 'drive-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || u.origin !== location.origin) return;
  const key = u.origin + u.pathname;
  e.respondWith(fetch(q).then(r => {
    if (r.ok && r.status === 200) { const c = r.clone(); e.waitUntil(caches.open(BOX).then(b => b.put(key, c)).catch(() => {})); }
    return r;
  }).catch(async err => { const r = await caches.match(key); if (r) return r; throw err; }));
});
