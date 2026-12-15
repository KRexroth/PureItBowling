/* Pure It Bowling Tools - Shared Shell JS
   Shell v1.5.0 (Dec 15, 2026): installable app - registers the site's ../sw.js on every tool (each page also links
   ../manifest.webmanifest in its <head>; see TOOL-STANDARDS section 9).
   Shell v1.4.0 (Dec 14, 2026): phones and tablets - Edit / Preview tabs under 1000px wide, previews sized for
   small screens, and on phones/tablets downloads open the share sheet (Save Image / Save to Photos).
   v1.3.0 added the Light / Dark Mode toggle (needs pureit-theme.js in <head>). Load with <script src="../shared/pureit-shell.js"></script>
   before the tool's own script. Provides:
     PIT.initToolsMenu({ current: 'MyTool/', onOpen: fn })  - the Pure It Tools dropdown
     PIT.fitPreviews(area, [canvas, canvas, ...])           - one shared preview height
     PIT.saveCanvas(canvas, name) / PIT.saveCanvases([[canvas, name], ...]) - downloads (share sheet on phones)
     PIT.setView(1|2)                                       - Edit / Preview tab under 1000px wide
   The tool list is read live from the top-level Tools Menu page (.menu a[href] + .tool-name),
   so adding a tool there adds it to every tool's dropdown. */
(function () {
  'use strict';
  var SHELL_VERSION = '1.5.0';
  var TOOLS_HOME = 'https://krexroth.github.io/PureItBowling/';
  var SHELL_SRC = (document.currentScript && document.currentScript.src) || '';

  // Favicon: the blue Pure It "P" (shared/pureit-favicon.png), added to every tool that loads this script.
  // A tool that sets its own <link rel="icon"> keeps it.
  function setFavicon() {
    if (document.querySelector('link[rel~="icon"]')) return;
    var l = document.createElement('link'); l.rel = 'icon'; l.type = 'image/png';
    l.href = new URL('pureit-favicon.png', SHELL_SRC || location.href).href;
    document.head.appendChild(l);
  }
  setFavicon();

  // Installable app (shell v1.5.0): register the site-wide service worker (top-level sw.js). It saves nothing,
  // so every tool always loads its newest version; it only shows a friendly page when there's no signal.
  function registerAppWorker() {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol) || !SHELL_SRC) return;
    var url = new URL('../sw.js', SHELL_SRC).href;
    window.addEventListener('load', function () { navigator.serviceWorker.register(url).catch(function () {}); });
  }
  registerAppWorker();

  // Small full Pure It logo at the far left of every tool's header; links to the Tools Menu.
  function addHeaderLogo() {
    var h = document.querySelector('header.top');
    if (!h || h.querySelector('.pit-logo')) return;
    var a = document.createElement('a'); a.className = 'pit-logo'; a.href = toolsBase(); a.title = 'All Pure It Tools';
    var img = document.createElement('img'); img.alt = 'Pure It Bowling'; img.src = new URL('pureit-logo.png', SHELL_SRC || location.href).href;
    a.appendChild(img); h.insertBefore(a, h.firstChild);
  }
  // Used when the menu page can't be read (offline, or opened as a local file).
  var TOOLS_FALLBACK = [['Image Frame Builder', 'ImageFrame/'], ['New Release Builder', 'NewReleaseFlyerBuilder/'], ['New Release Builder (Original)', 'NewReleaseFlyerBuilderOriginal/']];

  function toolsBase() { return /github\.io$/.test(location.hostname) ? new URL('../', location.href).href : TOOLS_HOME; }

  function fillToolsMenu(menu, list, cur) {
    var base = toolsBase();
    menu.innerHTML = '';
    var home = document.createElement('a'); home.href = base; home.innerHTML = 'All Tools <span class="tag">Menu</span>'; home.setAttribute('role', 'menuitem'); menu.appendChild(home);
    menu.appendChild(document.createElement('hr'));
    list.forEach(function (t) {
      var a = document.createElement('a'), path = t[1].replace(/^\.\//, ''); a.setAttribute('role', 'menuitem');
      a.textContent = t[0];
      if (path === cur) { a.className = 'cur'; a.removeAttribute('href'); a.setAttribute('aria-current', 'page'); var tg = document.createElement('span'); tg.className = 'tag'; tg.textContent = 'Current'; a.appendChild(tg); }
      else a.href = new URL(path, base).href;
      menu.appendChild(a);
    });
  }

  function initToolsMenu(opts) {
    opts = opts || {};
    var nav = document.getElementById('toolsNav'), btn = document.getElementById('toolsBtn'), menu = document.getElementById('toolsMenu');
    if (!nav || !btn || !menu) return;
    var cur = opts.current || '';
    // Phones show just "Tools" (the "Pure It " part is hidden by the shell CSS under 700px)
    var first = btn.firstChild;
    if (first && first.nodeType === 3 && /^\s*Pure It Tools/.test(first.nodeValue)) {
      var lg = document.createElement('span'); lg.className = 'pit-long'; lg.textContent = 'Pure It ';
      first.nodeValue = first.nodeValue.replace(/Pure It /, '');
      btn.insertBefore(lg, first);
    }
    function setOpen(o) { nav.classList.toggle('open', o); btn.setAttribute('aria-expanded', o ? 'true' : 'false'); }
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var opening = !nav.classList.contains('open');
      if (opening && typeof opts.onOpen === 'function') opts.onOpen(); // e.g. close the tool's own pickers
      setOpen(opening);
    });
    document.addEventListener('click', function (e) { if (!nav.contains(e.target)) setOpen(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
    fillToolsMenu(menu, TOOLS_FALLBACK, cur);
    try {
      fetch(toolsBase() + 'index.html', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.text(); }).then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html'), list = [];
        Array.prototype.forEach.call(doc.querySelectorAll('.menu a[href]'), function (a) {
          var n = a.querySelector('.tool-name'), name = (n ? n.textContent : a.textContent).trim(), href = a.getAttribute('href');
          if (name && href && !/^(https?:|mailto:|tel:)/.test(href)) list.push([name, href]);
        });
        if (list.length) fillToolsMenu(menu, list, cur);
      }).catch(function () {});
    } catch (e) {}
  }

  // Sizes every preview canvas to one shared on-screen height that fits the preview area,
  // keeping each canvas's own aspect ratio (from its width/height attributes).
  // Computers: side by side, one shared height. Under 1000px wide (Preview tab): side by side if they
  // can still be a good size (tablets), otherwise one above the other, each as big as fits (phones).
  var lastFit = null;
  function fitPreviews(area, canvases) {
    if (!area || !canvases || !canvases.length) return;
    lastFit = [area, canvases];
    if (!area.clientWidth) return; // hidden (Edit tab showing); refit when the Preview tab opens
    var gap = 28, pad = 40, capH = 26, list = canvases.filter(Boolean);
    var ratios = list.map(function (c) { return c.width / c.height; });
    var sum = ratios.reduce(function (a, b) { return a + b; }, 0);
    var availW = area.clientWidth - pad, h;
    if (window.innerWidth <= 1000) {
      gap = 18; availW = area.clientWidth - 28;
      var availH = area.clientHeight - 28 - capH;
      var side = Math.min(availH, (availW - gap * (list.length - 1)) / sum);
      if (side >= 380) {
        list.forEach(function (c, i) { c.style.height = Math.round(side) + 'px'; c.style.width = Math.round(side * ratios[i]) + 'px'; });
      } else {
        list.forEach(function (c, i) {
          var hh = Math.min(availW / ratios[i], Math.max(availH, 300));
          c.style.height = Math.round(hh) + 'px'; c.style.width = Math.round(hh * ratios[i]) + 'px';
        });
      }
      return;
    }
    var availH2 = area.clientHeight - pad - capH;
    h = Math.max(240, Math.min(availH2, (availW - gap * (list.length - 1)) / sum));
    list.forEach(function (c, i) { c.style.height = Math.round(h) + 'px'; c.style.width = Math.round(h * ratios[i]) + 'px'; });
  }
  function refit() { if (lastFit) fitPreviews(lastFit[0], lastFit[1]); }

  // Shop info, exactly as it should appear on every image (keep the "D" and the capitalization).
  var SHOP = { website: 'www.PureItBowling.com', phone: '(717) 679-8225', address: '114D East Main Street, Ephrata, PA 17522' };

  // Output sizes every image tool uses. Names match the download buttons and file names.
  var SIZES = { feed: { name: 'Feed', w: 1080, h: 1350 }, story: { name: 'Story', w: 1080, h: 1920 } };

  // Saves canvases as pure-it-bowling-<name>.png (e.g. pure-it-bowling-feed.png).
  // Computers: normal downloads. Phones and tablets: one share sheet with every image, so people can
  // tap Save Image / Save to Photos or post straight to an app. Falls back to downloads if sharing isn't possible.
  function fileName(name) { if (/\.png$/i.test(name)) return String(name); return 'pure-it-bowling-' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.png'; }
  function download(canvas, name) {
    var a = document.createElement('a');
    a.download = fileName(name);
    a.href = canvas.toDataURL('image/png');
    document.body.appendChild(a); a.click(); setTimeout(function () { a.remove(); }, 500);
  }
  function downloadAll(items) {
    items.forEach(function (it, i) { setTimeout(function () { download(it[0], it[1]); }, i * 400); });
  }
  function toFile(canvas, name) {
    var url = canvas.toDataURL('image/png'), bin = atob(url.split(',')[1]), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new File([arr], fileName(name), { type: 'image/png' });
  }
  function isTouch() { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); }
  function saveCanvases(items) {
    items = (items || []).filter(function (it) { return it && it[0]; });
    if (!items.length) return;
    if (isTouch() && navigator.share && navigator.canShare) {
      try {
        var files = items.map(function (it) { return toFile(it[0], it[1]); });
        if (navigator.canShare({ files: files })) {
          navigator.share({ files: files }).catch(function (e) { if (!e || e.name !== 'AbortError') downloadAll(items); });
          return;
        }
      } catch (e) {}
    }
    downloadAll(items);
  }
  function saveCanvas(canvas, name) { saveCanvases([[canvas, name]]); }

  // Edit / Preview tabs under 1000px wide (hidden on computers by the shell CSS).
  // A tool can rename them and choose the first one: <div class="wrap" data-pit-views="Filters|Results" data-pit-view="2">
  var viewBtns = [];
  function setView(v) {
    v = v === 2 ? 2 : 1;
    document.body.setAttribute('data-pit-view', String(v));
    viewBtns.forEach(function (b, i) { b.setAttribute('aria-selected', i + 1 === v ? 'true' : 'false'); });
    if (v === 2) refit();
    try { window.dispatchEvent(new Event('resize')); } catch (e) {}
  }
  function addViewTabs() {
    var wrap = document.querySelector('.wrap');
    if (!wrap || document.querySelector('.pit-views')) return;
    var kids = Array.prototype.filter.call(wrap.children, function (el) { return /^(ASIDE|MAIN)$/.test(el.tagName); });
    if (kids.length < 2) return;
    var labels = (wrap.getAttribute('data-pit-views') || 'Edit|Preview').split('|');
    var nav = document.createElement('nav'); nav.className = 'pit-views'; nav.setAttribute('role', 'tablist');
    [0, 1].forEach(function (i) {
      var b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab');
      b.textContent = (labels[i] || (i ? 'Preview' : 'Edit')).trim();
      b.addEventListener('click', function () { setView(i + 1); });
      viewBtns.push(b); nav.appendChild(b);
    });
    wrap.parentNode.insertBefore(nav, wrap);
    setView(wrap.getAttribute('data-pit-view') === '2' ? 2 : 1);
  }

  // Light / Dark Mode toggle, just left of the Pure It Tools button. pureit-theme.js (loaded in <head>)
  // applies the saved mode before the page paints; if a tool forgot it, load it now (may flash once).
  function addThemeToggle() {
    var h = document.querySelector('header.top');
    if (!h || h.querySelector('.pit-theme')) return;
    function place() {
      if (!window.PITTheme || h.querySelector('.pit-theme')) return;
      var btn = window.PITTheme.bindButton(document.createElement('button'));
      btn.className = 'pit-theme';
      var nav = document.getElementById('toolsNav');
      if (nav && nav.parentNode === h) h.insertBefore(btn, nav); else h.appendChild(btn);
    }
    if (window.PITTheme) return place();
    var s = document.createElement('script'); s.src = new URL('pureit-theme.js', SHELL_SRC || location.href).href;
    s.onload = place; document.head.appendChild(s);
  }

  addHeaderLogo();
  addThemeToggle();
  if (document.querySelector('.wrap')) addViewTabs(); else document.addEventListener('DOMContentLoaded', addViewTabs);
  window.addEventListener('resize', function () { if (document.body.hasAttribute('data-pit-view')) refit(); });

  window.PIT = { shellVersion: SHELL_VERSION, initToolsMenu: initToolsMenu, fitPreviews: fitPreviews, refit: refit, toolsBase: toolsBase,
    SHOP: SHOP, SIZES: SIZES, saveCanvas: saveCanvas, saveCanvases: saveCanvases, setView: setView };
})();
