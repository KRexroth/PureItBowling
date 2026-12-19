/* Pure It Bowling Tools - service worker (v1.0.0, Dec 15, 2026; comments expanded Dec 16, 2026)
   Makes the site installable as an app ("Install app" / "Add to Home Screen").
   It saves NOTHING: every page and file still comes straight from the site, so staff always get
   the newest version of every tool. The only thing it adds is a friendly page when there's no signal.

   Why a worker at all: Chrome/Android only offer "Install app" for a site that has a manifest AND a service
   worker with a fetch handler. This one is the minimum that qualifies, plus the offline page.
   Scope: it lives at the site root, so it controls the Tools Menu and every tool folder below it.
   Registered by index.html (./sw.js) and by shared/pureit-shell.js (../sw.js) on every tool.
   Don't add caching without asking Kevin (see the standards doc, section 9). */

// The whole offline page as one inline HTML string (a template literal), so it needs no other files,
// which matters because nothing can be downloaded while offline. Colors match the dark tools; "Try Again" reloads.
const OFFLINE_PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Pure It Bowling Tools</title>
<style>html,body{margin:0;height:100%;background:#0e0f12;color:#e6e6e9;font-family:"Segoe UI",Tahoma,Arial,sans-serif}
.box{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px}
h1{font-size:18px;letter-spacing:.08em;text-transform:uppercase;margin:0 0 10px}p{color:#aab;margin:0 0 20px;font-size:15px}
button{background:#55BFE6;color:#111;border:0;border-radius:8px;padding:12px 22px;font-size:15px;font-weight:700;cursor:pointer}</style>
</head><body><div class="box"><h1>You're Offline</h1><p>Pure It Tools need an internet connection.<br>Check your signal or Wi-Fi and try again.</p>
<button onclick="location.reload()">Try Again</button></div></body></html>`;

// Lifecycle: a new version of this file normally waits until every open tab is closed before taking over.
// skipWaiting() activates it immediately, and clients.claim() makes it control already-open pages right away,
// so an update to this file applies on the next page load instead of days later.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Every request from a controlled page passes through here. Only page navigations (opening a tool or the menu)
// are handled: they go to the network as normal, and if the network fails the offline page is returned instead.
// Returning without calling respondWith lets the browser handle the request itself, untouched.
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;          // files, images and data: straight from the site
  e.respondWith(fetch(e.request).catch(() =>
    new Response(OFFLINE_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
