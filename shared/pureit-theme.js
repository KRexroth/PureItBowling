/* Pure It Bowling Tools - Light / Dark Mode (shell v1.3.0, Dec 14, 2026; comments expanded in shell v1.5.1)
   Load in <head>, before any stylesheet paints:  <script src="../shared/pureit-theme.js"></script>
   (the Tools Menu page uses ./shared/pureit-theme.js).
   - Dark is the default. A visitor's choice is saved in this browser only (localStorage key "pit-theme"),
     so it never changes anyone else's tools. One choice covers every Pure It tool and the Tools Menu.
   - Sets <html data-theme="dark|light">; the colors live in pureit-shell.css and pureit-colors.css.
   - PITTheme.get() / set('light'|'dark') / toggle() / bindButton(button) / onChange(fn)
   No em dashes anywhere in the tools: use a regular hyphen.

   WHY IT LOADS IN <head>
   This is a normal (blocking) script, so the browser runs it before it renders the body. It sets
   data-theme on <html> immediately, and the CSS variables keyed off html[data-theme="light"] apply on the
   very first paint. Loading it later would show a dark page that then flips to light (a "flash").

   HOW STORAGE WORKS
   localStorage is per origin (krexroth.github.io), so one key is shared by every tool and the menu, but it
   lives only in this browser on this device. Only "light" is ever stored; Dark (the default) is stored as
   "no key", so clearing site data always returns to Dark. Every localStorage call is wrapped in try/catch
   because Safari private mode and some locked-down browsers throw on access; the tools then just stay Dark.

   The one global this file creates is window.PITTheme. pureit-shell.js uses it to build the header button. */
(function () {
  'use strict';
  // KEY - the localStorage key; root - <html>, where data-theme lives;
  // listeners - callbacks run on every mode change (button repaint + any tool's onChange handlers).
  var KEY = 'pit-theme', root = document.documentElement, listeners = [];

  // The saved mode: 'light' only if exactly "light" is stored, otherwise 'dark' (also when storage is blocked).
  function saved() {
    try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; }
  }
  // Puts a mode on the page (without saving it) and notifies listeners. Each listener is isolated in
  // try/catch so one tool's broken handler can't stop the others or the button from updating.
  function apply(t) {
    root.setAttribute('data-theme', t);
    listeners.forEach(function (fn) { try { fn(t); } catch (e) {} });
  }
  // Saves AND applies a mode. Any value other than 'light' is treated as 'dark'.
  // Dark removes the key instead of storing "dark" (see HOW STORAGE WORKS above).
  function set(t) {
    t = t === 'light' ? 'light' : 'dark';
    try { if (t === 'dark') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch (e) {}
    apply(t);
  }
  // The mode currently on the page (read from <html>, not storage).
  function get() { return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; }

  // Inline SVG icons so the button needs no extra files. Both draw in currentColor, so they follow the
  // button's text color. SUN = 4.5px circle plus eight rays; MOON = a crescent path.
  var SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a.6.6 0 0 0-.8-.7A9.5 9.5 0 1 0 21.2 15a.6.6 0 0 0-.7-.8z"/></svg>';

  // A button that shows the mode you'll switch TO ("Light" while dark, "Dark" while light).
  // The label sits in a <span> so the shell CSS can hide it on phones and leave just the icon.
  // title gives the hover tooltip; aria-label gives screen readers the same text.
  function paint(btn) {
    var dark = get() === 'dark';
    btn.innerHTML = (dark ? SUN : MOON) + '<span>' + (dark ? 'Light' : 'Dark') + '</span>';
    btn.title = dark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
    btn.setAttribute('aria-label', btn.title);
  }
  // Turns any <button> into a mode toggle and returns it. data-pit-theme marks it as already bound so calling
  // this twice on the same button doesn't attach two click handlers. type="button" keeps it from submitting
  // a form if one ever wraps it. A listener repaints the button whenever the mode changes from anywhere
  // (this button, another tab, or a tool calling PITTheme.set).
  function bindButton(btn) {
    if (!btn || btn.dataset.pitTheme) return btn;
    btn.dataset.pitTheme = '1';
    btn.type = 'button';
    paint(btn);
    btn.addEventListener('click', function () { set(get() === 'dark' ? 'light' : 'dark'); });
    listeners.push(function () { paint(btn); });
    return btn;
  }

  // Apply the saved mode right now, before first paint.
  apply(saved());
  // Keep other open Pure It tabs in step when the mode is changed in one of them.
  // The 'storage' event fires in OTHER tabs of the same origin when localStorage changes (not in the tab that
  // made the change). e.key === null means storage was cleared entirely, which resets to Dark.
  window.addEventListener('storage', function (e) { if (e.key === KEY || e.key === null) apply(saved()); });

  // Public API. onChange(fn) lets a tool react to a mode change (e.g. redraw a canvas thumbnail that
  // uses UI colors); fn receives 'light' or 'dark'.
  window.PITTheme = { get: get, set: set, toggle: function () { set(get() === 'dark' ? 'light' : 'dark'); },
    bindButton: bindButton, onChange: function (fn) { listeners.push(fn); } };
})();
