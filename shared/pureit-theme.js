/* Pure It Bowling Tools - Light / Dark Mode (shell v1.3.0, Dec 14, 2026)
   Load in <head>, before any stylesheet paints:  <script src="../shared/pureit-theme.js"></script>
   (the Tools Menu page uses ./shared/pureit-theme.js).
   - Dark is the default. A visitor's choice is saved in this browser only (localStorage key "pit-theme"),
     so it never changes anyone else's tools. One choice covers every Pure It tool and the Tools Menu.
   - Sets <html data-theme="dark|light">; the colors live in pureit-shell.css and pureit-colors.css.
   - PITTheme.get() / set('light'|'dark') / toggle() / bindButton(button) / onChange(fn)
   No em dashes anywhere in the tools: use a regular hyphen. */
(function () {
  'use strict';
  var KEY = 'pit-theme', root = document.documentElement, listeners = [];

  function saved() {
    try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; }
  }
  function apply(t) {
    root.setAttribute('data-theme', t);
    listeners.forEach(function (fn) { try { fn(t); } catch (e) {} });
  }
  function set(t) {
    t = t === 'light' ? 'light' : 'dark';
    try { if (t === 'dark') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch (e) {}
    apply(t);
  }
  function get() { return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; }

  var SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a.6.6 0 0 0-.8-.7A9.5 9.5 0 1 0 21.2 15a.6.6 0 0 0-.7-.8z"/></svg>';

  // A button that shows the mode you'll switch TO ("Light" while dark, "Dark" while light).
  function paint(btn) {
    var dark = get() === 'dark';
    btn.innerHTML = (dark ? SUN : MOON) + '<span>' + (dark ? 'Light' : 'Dark') + '</span>';
    btn.title = dark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
    btn.setAttribute('aria-label', btn.title);
  }
  function bindButton(btn) {
    if (!btn || btn.dataset.pitTheme) return btn;
    btn.dataset.pitTheme = '1';
    btn.type = 'button';
    paint(btn);
    btn.addEventListener('click', function () { set(get() === 'dark' ? 'light' : 'dark'); });
    listeners.push(function () { paint(btn); });
    return btn;
  }

  apply(saved());
  // Keep other open Pure It tabs in step when the mode is changed in one of them.
  window.addEventListener('storage', function (e) { if (e.key === KEY || e.key === null) apply(saved()); });

  window.PITTheme = { get: get, set: set, toggle: function () { set(get() === 'dark' ? 'light' : 'dark'); },
    bindButton: bindButton, onChange: function (fn) { listeners.push(fn); } };
})();
