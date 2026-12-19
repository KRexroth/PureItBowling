# Pure It Bowling Tools - Standards (read before building or changing any tool)

Repo: `KRexroth/PureItBowling` (GitHub Pages: https://krexroth.github.io/PureItBowling/).
Local project folders: `D:\Claude Projects\Pure It Bowling\<Tool>` (one per tool) plus `shared`.
Shared shell version: **1.5.1** (Dec 18, 2026: detailed code comments; 1.5.0 Dec 15, 2026: installable app). UI accent color: **#55BFE6** (was orange #f58220 until 1.1.0).

## 1. The shared shell (one source for the look)
Every image tool links two files, and does not copy their rules into itself:

```html
<script src="../shared/pureit-theme.js"></script>          <!-- first thing in <head>: applies the saved Light / Dark Mode before paint -->
<link rel="stylesheet" href="../shared/pureit-shell.css">   <!-- in <head>, before the tool's <style>; it imports pureit-colors.css -->
<script src="../shared/pureit-shell.js"></script>           <!-- before the tool's own <script> -->
```

`shared/pureit-shell.css` owns: page layout, header bar, version line, Pure It Tools dropdown,
data panel (width, padding, colors, scrolling), preview area and captions, sticky download bar,
narrow-window stacking, and the opt-in `pit-` field classes. Colors are the `--pit-*` variables.

`shared/pureit-colors.css` holds the UI accent: `--pit-accent` (#55BFE6), `--pit-accent-rgb` (85, 191, 230, for tints)
and `--pit-on-accent` (#111, text on accent buttons). The shell imports it, and the Tools Menu page links it.
Every accent-colored piece of UI in every tool (headings, version line, Download Both, toggles, focus borders,
selected items) must use `var(--pit-accent)`, never a typed color, so one edit there recolors everything.
Colors drawn into the images (card themes, post accents, the logo) are separate and set inside each tool.

`shared/pureit-shell.js` also adds the favicon (`shared/pureit-favicon.png`, the blue P) and the small full logo
at the far left of the header (`shared/pureit-logo.png`, links to the Tools Menu) to every tool automatically.
It gives `PIT.initToolsMenu({ current: '<ToolFolder>/', onOpen })`,
`PIT.fitPreviews(area, [canvases])`, `PIT.saveCanvas(canvas, name)`, `PIT.SHOP`, `PIT.SIZES`.

To change the look of every tool at once (header height, panel width, a color), edit the shared
files (the accent color: `pureit-colors.css` only), bump the shell version in both file headers and here, and check every tool (section 6).
GitHub Pages caches these files for about 10 minutes, so a change can take that long to show.
A tool never edits or overrides shell rules for itself. If a tool truly needs something
different, it gets added to the shell for everyone, or Kevin decides.

## 2. Required page structure
Start every new tool from `_template/index.html`. Keep this skeleton:

```
header.top > [logo added by the shell] + h1 + .tool-version + nav.toolsNav#toolsNav (#toolsBtn, #toolsMenu)
.wrap > aside (data panel, starts with .dlbar) + main (one .pv per output: .cap + canvas)
```

## 3. Fixed values (from the shell; do not restate them in a tool)
| Item | Value |
|---|---|
| Header Bar | 52px tall, padding 12px 20px, #0e0f12, 1px #2a2c33 bottom border; logo 44px tall at the far left |
| Title | 16px, 700, .08em letter spacing, uppercase, white |
| Version Line | 12px, 700, .03em, accent |
| Data Panel | 470px wide, 16px padding, #1b1c21, 1px #2a2c33 right border, scrolls on its own |
| Download Bar | sticky top, padding 10px 16px; Download Both (accent, #111 text, fills the row) + one button per size |
| Section Heading | 11px, 700, .12em, uppercase, accent, padding 6px 0, margin 10px 0 8px, bottom border #2a2c33 |
| Labels | 12px #aab, 8px above / 3px below |
| Fields | #101115, 1px #33353d, 6px radius, 7px 9px padding, 13px; accent border on focus |
| Boxes | #14151a, 1px #2c2e36, 8px radius, 10px padding, 10px apart |
| Preview | 20px padding, 28px gap, captions 12px uppercase #aab 6px above; all previews share one height that fits the window |
| UI Accent | `var(--pit-accent)` (#55BFE6) always; a card theme color never recolors the panel or header |
| Font | "Segoe UI", Tahoma, Arial, sans-serif for the tool UI |

## 4. Text and naming rules
- Title Case for headings, labels, buttons and column headers.
- No em dashes anywhere (tab title, header, UI, image text, comments): use a regular hyphen.
- **Every tool must have a name** (e.g. "Image Frame Builder", "New Release Builder"). The exact same name is
  the tab title (`<title>`), the header (`<h1>`), its Tools Menu button (`.tool-name`) and therefore its entry in
  every Pure It Tools dropdown. No "Pure It Bowling - " prefix: the header logo shows the brand. Ask Kevin for
  the name before building a new tool.
- Output sizes: **Feed** 1080x1350 and **Story** 1080x1920 (`PIT.SIZES`); download files
  `pure-it-bowling-feed.png` / `pure-it-bowling-story.png` (`PIT.saveCanvas`).
- Shop info exactly as `PIT.SHOP`: www.PureItBowling.com, (717) 679-8225, 114D East Main Street, Ephrata, PA 17522.
- Live preview: no Generate button; every field updates the preview (debounced ~90ms).
  Downloads always save a fresh render.

## 5. Versions, backups and shipping
- Version line format: `v<major.minor.patch> · Mon D, YYYY, H:MM AM/PM EST` (e.g. `v2.0.2 · Dec 13, 2026, 3:45 PM EST`),
  as static text in `<div class="tool-version">` (the Tools Menu reads it from the page source).
  Time from `TZ=America/New_York date "+%b %-d, %Y, %-I:%M %p %Z"`.
- Claude picks the bump: major = redesign, minor = new features or noticeable layout changes, patch = small fixes and text.
- Every shipped change also updates the code comments it affects (section 10), in the same push.
- Every shipped change: bump version + timestamp, push live via the GitHub REST API with the
  token in that project folder's `.env` (never print or commit it), read the file back and confirm
  it matches, save a timestamped copy in that project's `Backups/`, then show Kevin a screenshot
  of the tool with the preview filled in.
- Each project pushes only its own folder. The shared project pushes only `shared/` and `_template/`.
- A new tool goes live in three steps: its folder (from the template), one `<a>` in the top-level
  Tools Menu `.menu` (with `.tool-name`, `.tool-meta` and `data-version-src`), then it shows up in
  every tool's Pure It Tools dropdown automatically.

## 6. Checking for drift
`shared/dev-tools/check_shell.py` loads every tool in a headless browser and compares the header,
title, version line, Tools button, panel, download bar and previews against section 3. It also
checks that each tool links the shared files, has no copied shell rules, has the header logo, and that its
tab title and header are the same name, without the "Pure It Bowling" prefix, and listed on the Tools Menu. Run it after any
shell change and before shipping a new tool; a tool ships only when it passes.
It is built for image tools: list tools without a download bar or canvases (New USBC Approved Balls,
Tournament Finder) fail its markup checks by design, so check those by screenshot instead.

## 7. Light / Dark Mode (shell 1.3.0, Dec 14, 2026)
- Kevin's rules: every tool and the Tools Menu has a toggle; **Dark is the default** unless a visitor picks Light;
  the choice is remembered for that visitor only (this browser on this device), not for anyone else.
- `shared/pureit-theme.js` (in `<head>`, before the stylesheet) reads `localStorage["pit-theme"]` (only "light" is
  stored; no key = Dark) and sets `<html data-theme="dark|light">` before the page paints. One key covers every tool
  and the menu (same site). Open tabs follow each other (storage event). `PITTheme.get/set/toggle/bindButton/onChange`.
- `pureit-shell.js` adds the toggle button (`.pit-theme`, "Light" with a sun while dark, "Dark" with a moon while light)
  just left of the Pure It Tools button. The Tools Menu has its own `#themeBtn` in the header corner.
- Colors: every `--pit-*` variable in `pureit-shell.css` has a light value under `html[data-theme="light"]`. New ones:
  `--pit-strong` (brightest text), `--pit-soft` (#ddd text), `--pit-control` (field/button text), `--pit-faint`,
  `--pit-shadow`, `--pit-warn`, and in `pureit-colors.css` `--pit-accent-text` (#55BFE6 dark, #1679A8 light) for
  accent used AS TEXT (section headings, counts, links). Buttons, toggles and borders keep `--pit-accent`.
- The header bar stays dark in both modes (the logo's white lettering needs it), so header controls use
  `--pit-head-btn*`, which don't change.
- A tool never types a UI color: use the variables, so it follows the mode. Colors drawn into images (card themes,
  post colors, canvas thumbnails, ball photos) do not change with the mode.
- Drift check (`check_shell.py`) measures Dark Mode (the default).

## 8. Phones and tablets (shell 1.4.0, Dec 14, 2026)
- Computers (over 1000px wide, mouse) look exactly as in section 3; the drift check still measures them.
- **Under 1000px wide** the shell adds two tabs under the header (`.pit-views`), and the panel and the
  preview take turns filling the screen. Default tabs are **Edit | Preview**, starting on Edit. A list tool
  renames them and starts on the results: `<div class="wrap" data-pit-views="Filters|Results" data-pit-view="2">`
  (New USBC Approved Balls: Filters | Balls; Tournament Finder: Filters | Tournaments). `PIT.setView(1|2)` switches.
- `PIT.fitPreviews` on the Preview tab: side by side if each can be at least 380px tall (tablets), otherwise
  one above the other, each as large as fits (phones). Tools keep calling it on resize; the shell refits when the tab opens.
- **Under 700px wide** the header wraps: logo, then the title with the version line under it, then an icon-only
  Light / Dark button and a "Tools" button ("Pure It " is hidden).
- Fields use 16px text under 1000px wide or on touch screens (smaller text makes iPhones zoom in on tap).
  Touch screens also get taller buttons and menu items.
- **Saving images:** always use `PIT.saveCanvas(canvas, name)` or, for Download Both, one
  `PIT.saveCanvases([[canvas, name], ...])` call. Computers download as before; phones and tablets get one share sheet
  with every image (Save Image / Save to Photos, or post to an app), and fall back to downloads if sharing fails.
  A name ending in `.png` is used as-is; otherwise it becomes `pure-it-bowling-<name>.png`.
- A tool's own wide pieces (grids, flyouts, tables) need their own small-screen rule, usually `@media (max-width: 520px)`.
  Check every change at 390px (phone), 820px (tablet, upright) and 1180px (tablet, sideways) as well as on a computer.

## 9. Installable app (shell 1.5.0, Dec 15, 2026)
- The whole site installs as one app, **Pure It Bowling Tools** (home screen label "Pure It Tools"). Android: Chrome or
  Samsung Internet menu > Install app. iPhone/iPad: Share > Add to Home Screen. It opens full screen on the Tools Menu,
  and every tool opens inside the app.
- Files: top-level `manifest.webmanifest` and `sw.js` (pushed by the Tools Menu project); icons in `shared/`:
  `pureit-app-192.png`, `pureit-app-512.png`, `pureit-app-maskable-512.png` (P kept inside the safe zone so round and
  squircle Android icons don't clip it) and `pureit-apple-touch-icon.png` (180px, iPhone). All are the blue P on #0e0f12.
- Every tool's `<head>` has these four lines just before the theme script (the template already does):

```html
<link rel="manifest" href="../manifest.webmanifest">
<meta name="theme-color" content="#0e0f12">
<link rel="apple-touch-icon" href="../shared/pureit-apple-touch-icon.png">
<meta name="apple-mobile-web-app-title" content="Pure It Tools">
```

- `pureit-shell.js` registers `../sw.js` on every tool; the Tools Menu registers `./sw.js` itself.
- `sw.js` caches nothing, on purpose, so every tool always loads its newest version. It only shows a "You're Offline"
  page when a page can't load. Don't add caching without asking Kevin.
- Installed on an iPhone there is no address bar or Back button, so every tool must keep the header logo (back to the
  Tools Menu) and the Pure It Tools dropdown.

## 10. Code comments (Dec 18, 2026)
- Kevin's rule: every tool's code is commented in detail, written for Kevin (CS degree, not a daily developer):
  technical terms are fine, but say what the code does and why in plain sentences.
- Every file gets a header comment: what the tool or file does, where its data comes from, what it saves or
  outputs, and which shared files or other parts of the site depend on it.
- Every section gets a short intro, every function a comment (what it does, its inputs and outputs, who calls it),
  and anything non-obvious (math, layout calculations, browser quirks, workarounds) gets a line note.
- Comments are part of the change: when code changes, update or remove the comments it makes wrong in the same
  push. A wrong comment is worse than none.
- No em dashes in comments (section 4). Keep comments out of the strings other code reads: the Tools Menu scans
  each tool's source for its version line (`class="tool-version"` text, or a `VERSION = '...'` assignment), so a
  comment must never contain text matching those patterns ahead of the real version line.
- A comments-only change is a patch bump. Check that it changes no code before shipping, e.g. strip comments from
  the old and new file and compare, or compare canvas output in a headless browser.
