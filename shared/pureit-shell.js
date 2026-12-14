/* Pure It Bowling Tools - Shared Shell JS
   Shell v1.3.0 (Dec 14, 2026): adds the Light / Dark Mode toggle (needs pureit-theme.js in <head>). Load with <script src="../shared/pureit-shell.js"></script>
   before the tool's own script. Provides:
     PIT.initToolsMenu({ current: 'MyTool/', onOpen: fn })  - the Pure It Tools dropdown
     PIT.fitPreviews(area, [canvas, canvas, ...])           - one shared preview height
   The tool list is read live from the top-level Tools Menu page (.menu a[href] + .tool-name),
   so adding a tool there adds it to every tool's dropdown. */
(function () {
  'use strict';
  var SHELL_VERSION = '1.3.0';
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
  // Side by side normally; under 1000px wide (stacked layout) each gets the full width.
  function fitPreviews(area, canvases) {
    if (!area || !canvases || !canvases.length) return;
    var gap = 28, pad = 40, capH = 26, list = canvases.filter(Boolean);
    var ratios = list.map(function (c) { return c.width / c.height; });
    var sum = ratios.reduce(function (a, b) { return a + b; }, 0), widest = Math.max.apply(null, ratios), narrowest = Math.min.apply(null, ratios);
    var availW = area.clientWidth - pad, h;
    if (window.innerWidth <= 1000) {
      h = Math.min(availW / narrowest, 900, availW / widest);
    } else {
      var availH = area.clientHeight - pad - capH;
      h = Math.max(240, Math.min(availH, (availW - gap * (list.length - 1)) / sum));
    }
    list.forEach(function (c, i) { c.style.height = Math.round(h) + 'px'; c.style.width = Math.round(h * ratios[i]) + 'px'; });
  }

  // Shop info, exactly as it should appear on every image (keep the "D" and the capitalization).
  var SHOP = { website: 'www.PureItBowling.com', phone: '(717) 679-8225', address: '114D East Main Street, Ephrata, PA 17522' };

  // Output sizes every image tool uses. Names match the download buttons and file names.
  var SIZES = { feed: { name: 'Feed', w: 1080, h: 1350 }, story: { name: 'Story', w: 1080, h: 1920 } };

  // Saves a canvas as pure-it-bowling-<name>.png (e.g. pure-it-bowling-feed.png).
  function saveCanvas(canvas, name) {
    var a = document.createElement('a');
    a.download = 'pure-it-bowling-' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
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

  window.PIT = { shellVersion: SHELL_VERSION, initToolsMenu: initToolsMenu, fitPreviews: fitPreviews, toolsBase: toolsBase, SHOP: SHOP, SIZES: SIZES, saveCanvas: saveCanvas };
})();
