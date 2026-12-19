/* Pure It Bowling Tools - Shared Shell JS
   Shell v1.5.1 (Dec 16, 2026): detailed code comments added throughout (no behavior change).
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
   so adding a tool there adds it to every tool's dropdown.

   HOW THIS FILE IS ORGANIZED
   Everything lives inside one IIFE (immediately-invoked function expression) so none of the helper
   names leak into the page's global scope; the only global it creates is window.PIT at the bottom.
   Loading order matters: the tool's page includes this script near the end of <body>, AFTER the
   header and .wrap markup exist but BEFORE the tool's own <script>. That means:
     - DOM work that only needs the header (favicon, logo, theme button) runs immediately on load.
     - The Edit / Preview tabs need .wrap; if it isn't parsed yet we wait for DOMContentLoaded.
     - The tool's own script can call PIT.* right away because window.PIT is set synchronously.
   Sections, top to bottom:
     1. Constants (version, live site URL, where this script was loaded from)
     2. Favicon, service worker and header logo (run once, automatically)
     3. Pure It Tools dropdown (initToolsMenu, called by each tool)
     4. Preview sizing (fitPreviews / refit)
     5. Shop info and output sizes (PIT.SHOP / PIT.SIZES)
     6. Saving images (download vs. share sheet)
     7. Edit / Preview tabs for narrow screens (setView)
     8. Light / Dark Mode button
     9. Startup calls and the public PIT object */
(function () {
  'use strict';

  /* ---------- 1. Constants ---------- */

  // Shell version, exposed as PIT.shellVersion so a tool (or the console) can confirm which shell it got.
  // Bump this and the header comment above (and in pureit-shell.css + the standards doc) on any shell change.
  var SHELL_VERSION = '1.5.1';
  // The live GitHub Pages root. Used when a tool is opened somewhere other than github.io (a local file,
  // a preview server) so the logo and the "All Tools" link still go to the real menu.
  var TOOLS_HOME = 'https://krexroth.github.io/PureItBowling/';
  // Absolute URL of this script (e.g. https://.../PureItBowling/shared/pureit-shell.js). document.currentScript
  // is only set while the script is first executing, so it is captured here once. Every shared asset
  // (favicon, logo, theme script, sw.js) is resolved relative to it, which keeps the paths right no matter
  // which tool folder loaded the shell. Empty string if unavailable (very old browsers).
  var SHELL_SRC = (document.currentScript && document.currentScript.src) || '';

  /* ---------- 2. Favicon, service worker, header logo ---------- */

  // Favicon: the blue Pure It "P" (shared/pureit-favicon.png), added to every tool that loads this script.
  // A tool that sets its own <link rel="icon"> keeps it.
  // [rel~="icon"] matches any rel list containing the word "icon" (e.g. "icon" or "shortcut icon").
  function setFavicon() {
    if (document.querySelector('link[rel~="icon"]')) return;
    var l = document.createElement('link'); l.rel = 'icon'; l.type = 'image/png';
    l.href = new URL('pureit-favicon.png', SHELL_SRC || location.href).href;
    document.head.appendChild(l);
  }
  setFavicon();

  // Installable app (shell v1.5.0): register the site-wide service worker (top-level sw.js). It saves nothing,
  // so every tool always loads its newest version; it only shows a friendly page when there's no signal.
  // Skipped when service workers aren't supported, when the page is a file:// URL (browsers refuse them there),
  // or when SHELL_SRC is unknown (we couldn't build the sw.js URL). '../sw.js' relative to shared/ is the site root,
  // which gives the worker scope over every tool folder. Registration waits for 'load' so it never competes with
  // the tool's first render, and a failed registration is silently ignored (the tool works fine without it).
  function registerAppWorker() {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol) || !SHELL_SRC) return;
    var url = new URL('../sw.js', SHELL_SRC).href;
    window.addEventListener('load', function () { navigator.serviceWorker.register(url).catch(function () {}); });
  }
  registerAppWorker();

  // Small full Pure It logo at the far left of every tool's header; links to the Tools Menu.
  // Inserted as the header's first child so it sits left of the <h1>. Guarded so a second call (or a tool
  // that already has one) doesn't add a duplicate. Size and spacing come from .pit-logo in pureit-shell.css.
  function addHeaderLogo() {
    var h = document.querySelector('header.top');
    if (!h || h.querySelector('.pit-logo')) return;
    var a = document.createElement('a'); a.className = 'pit-logo'; a.href = toolsBase(); a.title = 'All Pure It Tools';
    var img = document.createElement('img'); img.alt = 'Pure It Bowling'; img.src = new URL('pureit-logo.png', SHELL_SRC || location.href).href;
    a.appendChild(img); h.insertBefore(a, h.firstChild);
  }

  /* ---------- 3. Pure It Tools dropdown ---------- */

  // Used when the menu page can't be read (offline, or opened as a local file).
  // Format: [display name, folder path relative to the site root]. Shown first, then replaced by the live list
  // once the Tools Menu page has been fetched, so this only matters if that fetch fails.
  var TOOLS_FALLBACK = [['Image Frame Builder', 'ImageFrame/'], ['New Release Builder', 'NewReleaseFlyerBuilder/'], ['New Release Builder (Original)', 'NewReleaseFlyerBuilderOriginal/']];

  // Site root URL for links. On github.io every tool lives one folder down (/PureItBowling/<Tool>/), so '../'
  // from the current page is the root. Anywhere else (local file, preview server) fall back to the live site.
  function toolsBase() { return /github\.io$/.test(location.hostname) ? new URL('../', location.href).href : TOOLS_HOME; }

  // Rebuilds the dropdown's contents from a list of [name, path] pairs.
  //   menu - the #toolsMenu element; list - [[name, path], ...]; cur - this tool's own folder ('ImageFrame/').
  // Layout: "All Tools" link to the menu page, a divider, then one link per tool. The current tool is shown
  // but not clickable (href removed, aria-current set) and gets a "Current" tag so staff can see where they are.
  // role="menuitem" on each link is for screen readers (the container is the dropdown menu).
  function fillToolsMenu(menu, list, cur) {
    var base = toolsBase();
    menu.innerHTML = '';
    var home = document.createElement('a'); home.href = base; home.innerHTML = 'All Tools <span class="tag">Menu</span>'; home.setAttribute('role', 'menuitem'); menu.appendChild(home);
    menu.appendChild(document.createElement('hr'));
    list.forEach(function (t) {
      // Strip a leading "./" so "./ImageFrame/" and "ImageFrame/" compare equal to cur.
      var a = document.createElement('a'), path = t[1].replace(/^\.\//, ''); a.setAttribute('role', 'menuitem');
      a.textContent = t[0];
      if (path === cur) { a.className = 'cur'; a.removeAttribute('href'); a.setAttribute('aria-current', 'page'); var tg = document.createElement('span'); tg.className = 'tag'; tg.textContent = 'Current'; a.appendChild(tg); }
      else a.href = new URL(path, base).href;
      menu.appendChild(a);
    });
  }

  // Wires up the Pure It Tools dropdown. Each tool calls this once from its own script:
  //   PIT.initToolsMenu({ current: 'ImageFrame/', onOpen: closeMyPickers });
  //   opts.current - the tool's folder, used to mark it "Current" in the list.
  //   opts.onOpen  - optional callback run just before the menu opens (tools use it to close their own popups
  //                  so two overlays are never open at once).
  // Expects the markup from _template/index.html: nav#toolsNav > button#toolsBtn + div#toolsMenu.
  // Open/closed state is a CSS class ('open') on the nav; aria-expanded on the button mirrors it for accessibility.
  function initToolsMenu(opts) {
    opts = opts || {};
    var nav = document.getElementById('toolsNav'), btn = document.getElementById('toolsBtn'), menu = document.getElementById('toolsMenu');
    if (!nav || !btn || !menu) return;
    var cur = opts.current || '';
    // Phones show just "Tools" (the "Pure It " part is hidden by the shell CSS under 700px)
    // The button's first child is its text node "Pure It Tools ..."; split "Pure It " into its own
    // <span class="pit-long"> so the CSS can hide just that part. nodeType 3 = text node.
    var first = btn.firstChild;
    if (first && first.nodeType === 3 && /^\s*Pure It Tools/.test(first.nodeValue)) {
      var lg = document.createElement('span'); lg.className = 'pit-long'; lg.textContent = 'Pure It ';
      first.nodeValue = first.nodeValue.replace(/Pure It /, '');
      btn.insertBefore(lg, first);
    }
    function setOpen(o) { nav.classList.toggle('open', o); btn.setAttribute('aria-expanded', o ? 'true' : 'false'); }
    // stopPropagation keeps this click from reaching the document listener below, which would close it again.
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var opening = !nav.classList.contains('open');
      if (opening && typeof opts.onOpen === 'function') opts.onOpen(); // e.g. close the tool's own pickers
      setOpen(opening);
    });
    // Click anywhere outside the dropdown, or press Escape, to close it.
    document.addEventListener('click', function (e) { if (!nav.contains(e.target)) setOpen(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
    // Fill immediately with the fallback list so the menu is never empty, then try to load the real list.
    fillToolsMenu(menu, TOOLS_FALLBACK, cur);
    // Live list: fetch the Tools Menu page and read every link inside .menu. The name comes from the
    // link's .tool-name element (the button title), falling back to the link text. External links
    // (http/https, mailto, tel) are skipped so only tool folders appear. cache: 'no-cache' makes the browser
    // revalidate with GitHub Pages, so a newly added tool shows up without a hard refresh.
    // Errors (offline, file://, 404) are swallowed and the fallback list simply stays.
    // The outer try/catch covers browsers without fetch/DOMParser.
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

  /* ---------- 4. Preview sizing ---------- */

  // Sizes every preview canvas to one shared on-screen height that fits the preview area,
  // keeping each canvas's own aspect ratio (from its width/height attributes).
  // Computers: side by side, one shared height. Under 1000px wide (Preview tab): side by side if they
  // can still be a good size (tablets), otherwise one above the other, each as big as fits (phones).
  //
  // Only the CSS display size (style.width/height) changes; the canvas's pixel buffer (width/height
  // attributes, e.g. 1080x1350) is untouched, so downloads are always full resolution.
  //
  // The math for side-by-side: with a shared height h, each canvas is h * ratio wide, so the row is
  // h * sum(ratios) + gaps wide. Solving for the widest row that fits gives h = (availW - gaps) / sum(ratios);
  // the final h is the smaller of that and the available height, so nothing overflows either way.
  //
  // lastFit remembers the most recent call so refit() can redo it on window resize or when the Preview tab opens.
  var lastFit = null;
  function fitPreviews(area, canvases) {
    if (!area || !canvases || !canvases.length) return;
    lastFit = [area, canvases];
    if (!area.clientWidth) return; // hidden (Edit tab showing); refit when the Preview tab opens
    // gap = space between canvases (matches the CSS gap), pad = the area's left+right padding (20px each),
    // capH = room for the caption above each canvas. filter(Boolean) drops any null canvas a tool passes.
    var gap = 28, pad = 40, capH = 26, list = canvases.filter(Boolean);
    var ratios = list.map(function (c) { return c.width / c.height; });
    var sum = ratios.reduce(function (a, b) { return a + b; }, 0);
    var availW = area.clientWidth - pad, h;
    // Narrow screens (phones/tablets): tighter gap and padding to match the shell CSS under 1000px.
    if (window.innerWidth <= 1000) {
      gap = 18; availW = area.clientWidth - 28;
      var availH = area.clientHeight - 28 - capH;
      var side = Math.min(availH, (availW - gap * (list.length - 1)) / sum);
      // 380px tall is the smallest side-by-side size that still reads well (about a tablet held upright).
      if (side >= 380) {
        list.forEach(function (c, i) { c.style.height = Math.round(side) + 'px'; c.style.width = Math.round(side * ratios[i]) + 'px'; });
      } else {
        // Stacked: each canvas gets the full width, but never taller than the screen; the minimum of 300px
        // keeps it usable in a short landscape phone window (the area scrolls if needed).
        list.forEach(function (c, i) {
          var hh = Math.min(availW / ratios[i], Math.max(availH, 300));
          c.style.height = Math.round(hh) + 'px'; c.style.width = Math.round(hh * ratios[i]) + 'px';
        });
      }
      return;
    }
    // Computers: one shared height, never below 240px (in a tiny window the area scrolls rather than shrinking further).
    var availH2 = area.clientHeight - pad - capH;
    h = Math.max(240, Math.min(availH2, (availW - gap * (list.length - 1)) / sum));
    list.forEach(function (c, i) { c.style.height = Math.round(h) + 'px'; c.style.width = Math.round(h * ratios[i]) + 'px'; });
  }
  // Re-runs the last fitPreviews call (no-op if a tool never called it).
  function refit() { if (lastFit) fitPreviews(lastFit[0], lastFit[1]); }

  /* ---------- 5. Shop info and output sizes ---------- */

  // Shop info, exactly as it should appear on every image (keep the "D" and the capitalization).
  var SHOP = { website: 'www.PureItBowling.com', phone: '(717) 679-8225', address: '114D East Main Street, Ephrata, PA 17522' };

  // Output sizes every image tool uses. Names match the download buttons and file names.
  // Feed is Instagram/Facebook's 4:5 portrait post; Story is the 9:16 full-screen format.
  var SIZES = { feed: { name: 'Feed', w: 1080, h: 1350 }, story: { name: 'Story', w: 1080, h: 1920 } };

  /* ---------- 6. Saving images ---------- */

  // Saves canvases as pure-it-bowling-<name>.png (e.g. pure-it-bowling-feed.png).
  // Computers: normal downloads. Phones and tablets: one share sheet with every image, so people can
  // tap Save Image / Save to Photos or post straight to an app. Falls back to downloads if sharing isn't possible.

  // Builds the file name. A name that already ends in .png is used as-is (lets a tool pick a custom name);
  // otherwise it is lowercased, every run of non-alphanumerics becomes one hyphen, and the prefix is added.
  function fileName(name) { if (/\.png$/i.test(name)) return String(name); return 'pure-it-bowling-' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.png'; }
  // Classic download: a temporary <a download> pointing at the canvas as a PNG data URL, clicked programmatically.
  // The link is added to the page first because Firefox ignores clicks on detached links; it is removed after
  // half a second, once the browser has started the download.
  function download(canvas, name) {
    var a = document.createElement('a');
    a.download = fileName(name);
    a.href = canvas.toDataURL('image/png');
    document.body.appendChild(a); a.click(); setTimeout(function () { a.remove(); }, 500);
  }
  // Several downloads, 400ms apart. Browsers (Chrome especially) block or prompt on rapid back-to-back
  // downloads from one click, and spacing them out avoids that.
  function downloadAll(items) {
    items.forEach(function (it, i) { setTimeout(function () { download(it[0], it[1]); }, i * 400); });
  }
  // Converts a canvas into a File object for the Web Share API. toDataURL gives base64 text; atob decodes it
  // to a binary string, which is copied byte by byte into a Uint8Array. (canvas.toBlob would be cleaner, but it is
  // asynchronous, and navigator.share must be called inside the user's click handler without awaiting anything,
  // or iOS Safari rejects it as not user-initiated.)
  function toFile(canvas, name) {
    var url = canvas.toDataURL('image/png'), bin = atob(url.split(',')[1]), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new File([arr], fileName(name), { type: 'image/png' });
  }
  // True on touch-first devices (phones, tablets): the primary pointer is a finger ("coarse"), not a mouse.
  // Touch laptops with a trackpad report "fine", so they keep normal downloads.
  function isTouch() { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); }
  // Main save entry point. items = [[canvas, name], ...]; entries with no canvas are dropped.
  // On touch devices that support sharing files, open ONE share sheet with every image (iOS can't do multiple
  // downloads well, and Save to Photos is what staff want). If the person cancels the sheet (AbortError) do
  // nothing; any other share error falls back to downloads. Non-touch devices go straight to downloads.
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
  // Convenience wrapper for a single image.
  function saveCanvas(canvas, name) { saveCanvases([[canvas, name]]); }

  /* ---------- 7. Edit / Preview tabs (narrow screens) ---------- */

  // Edit / Preview tabs under 1000px wide (hidden on computers by the shell CSS).
  // A tool can rename them and choose the first one: <div class="wrap" data-pit-views="Filters|Results" data-pit-view="2">
  // Which pane is visible is controlled entirely by CSS reading body[data-pit-view="1|2"]; this code only
  // sets that attribute and the tabs' aria-selected state.
  var viewBtns = [];
  // Shows tab 1 (the data panel) or tab 2 (the preview / results). Anything other than 2 means 1.
  // Opening the preview refits the canvases (they couldn't be measured while hidden), and a synthetic
  // resize event lets each tool's own resize handlers re-layout too.
  function setView(v) {
    v = v === 2 ? 2 : 1;
    document.body.setAttribute('data-pit-view', String(v));
    viewBtns.forEach(function (b, i) { b.setAttribute('aria-selected', i + 1 === v ? 'true' : 'false'); });
    if (v === 2) refit();
    try { window.dispatchEvent(new Event('resize')); } catch (e) {}
  }
  // Builds the two tab buttons and inserts them just above .wrap. Only runs when .wrap holds both an
  // <aside> and a <main> (the standard tool layout); the Tools Menu page has neither, so it gets no tabs.
  // The body attribute is set even on computers (CSS ignores it there), which is also what tells the
  // resize listener below that this page uses previews.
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

  /* ---------- 8. Light / Dark Mode button ---------- */

  // Light / Dark Mode toggle, just left of the Pure It Tools button. pureit-theme.js (loaded in <head>)
  // applies the saved mode before the page paints; if a tool forgot it, load it now (may flash once).
  // PITTheme.bindButton (in pureit-theme.js) fills in the icon/label and the click handler; this function only
  // creates the element and places it. place() is guarded so it can't add two buttons.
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

  /* ---------- 9. Startup and public API ---------- */

  // Run the automatic pieces. The header already exists when this script runs (it's above the script tag).
  addHeaderLogo();
  addThemeToggle();
  // .wrap normally exists too, but if a page loads this script in <head> wait until the DOM is parsed.
  if (document.querySelector('.wrap')) addViewTabs(); else document.addEventListener('DOMContentLoaded', addViewTabs);
  // Keep previews fitted on resize/rotation. Only pages that set up view tabs (tool pages) have the
  // body attribute, so the Tools Menu page skips this.
  window.addEventListener('resize', function () { if (document.body.hasAttribute('data-pit-view')) refit(); });

  // The public API every tool uses. Anything not listed here is private to this file.
  window.PIT = { shellVersion: SHELL_VERSION, initToolsMenu: initToolsMenu, fitPreviews: fitPreviews, refit: refit, toolsBase: toolsBase,
    SHOP: SHOP, SIZES: SIZES, saveCanvas: saveCanvas, saveCanvases: saveCanvases, setView: setView };
})();
