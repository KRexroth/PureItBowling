/* Pure It Bowling Tools - service worker (v1.0.0, Dec 15, 2026)
   Makes the site installable as an app ("Install app" / "Add to Home Screen").
   It saves NOTHING: every page and file still comes straight from the site, so staff always get
   the newest version of every tool. The only thing it adds is a friendly page when there's no signal. */
const OFFLINE_PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Pure It Bowling Tools</title>
<style>html,body{margin:0;height:100%;background:#0e0f12;color:#e6e6e9;font-family:"Segoe UI",Tahoma,Arial,sans-serif}
.box{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px}
h1{font-size:18px;letter-spacing:.08em;text-transform:uppercase;margin:0 0 10px}p{color:#aab;margin:0 0 20px;font-size:15px}
button{background:#55BFE6;color:#111;border:0;border-radius:8px;padding:12px 22px;font-size:15px;font-weight:700;cursor:pointer}</style>
</head><body><div class="box"><h1>You're Offline</h1><p>Pure It Tools need an internet connection.<br>Check your signal or Wi-Fi and try again.</p>
<button onclick="location.reload()">Try Again</button></div></body></html>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;          // files, images and data: straight from the site
  e.respondWith(fetch(e.request).catch(() =>
    new Response(OFFLINE_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
