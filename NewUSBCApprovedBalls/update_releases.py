#!/usr/bin/env python3
"""New USBC Approved Balls - data updater.

Reads the USBC Approved Ball List (bowl.com, one brand at a time) and writes
releases.json next to this file with every ball USBC added in the last KEEP_DAYS days.
Run by .github/workflows/new-usbc-approved-balls.yml. Only rewrites the file when the
data changed, so the repo gets a commit only when USBC posts something new.
Also tags each ball US or International from the bowwwl.com ball database, then from
Bowlers Asylum's Overseas / Domestic collections (bowlersasylum.com) for balls bowwwl hasn't listed.
Balls still unconfirmed are re-checked once a day for as long as they're in the file (v1.7.1); a region found by a
re-check is written to $REGION_ALERT_FILE for the workflow's phone push.
Read-only on bowl.com, bowwwl.com and bowlersasylum.com.

Flow (the script runs top to bottom; there is no main() function):
  1. Read the brand dropdown and the "Updated date" from the bowl.com Approved Ball List page.
  2. Fetch every brand's balls from bowl.com's JSON API, 8 brands at a time. Stop without writing anything
     if the read looks incomplete (protects the file from a bad or partial read).
  3. Keep balls whose createdWhen (when USBC added them) is within KEEP_DAYS, newest first.
  4. Compare with the previous releases.json to find brand-new balls.
  5. Fill in Release Region: carry over known regions, then (for new balls right away, and once a day for balls
     still unconfirmed) look up bowwwl.com and Bowlers Asylum, then apply overrides.json and the brand /
     Asian-characters rules.
  6. Write the two phone alert texts: new balls ($ALERT_FILE) and regions found or changed ($REGION_ALERT_FILE).
  7. Write releases.json only if something changed (ignoring the dataUpdated timestamp).
Standard library only, so the workflow needs no pip install.
Comments expanded Dec 16, 2026 (no behavior change).
"""
import base64, difflib, html, json, os, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

BASE = "https://bowl.com"
UA = {"User-Agent": "Mozilla/5.0 (Pure It Bowling New USBC Approved Balls)"}
KEEP_DAYS = 200          # the page shows the last 6 months; keep a little extra
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "releases.json")


# ---------- 1. Read the bowl.com page ----------

def get(url, tries=3):
    """GET a URL and return the body as text. Retries up to `tries` times, waiting 3s then 6s, and re-raises the
    last error. Invalid UTF-8 bytes are replaced instead of crashing."""
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
                return r.read().decode("utf-8", "replace")
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(3 * (i + 1))


def ts(s):
    # createdWhen like 2026-12-08T22:25:43.4620091 (UTC) -> datetime
    return datetime.strptime(str(s)[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)


# The brand list is the <select id="...ddlApprovedBallList"> on the page. Its option values are brand names
# ("-1" is the "choose a brand" placeholder). The page's footer text has "Updated date: 12/8/2026".
page = get(BASE + "/approved-ball-list")
i = page.find("ddlApprovedBallList")
seg = page[i:page.find("</select>", i)]
brands = [html.unescape(v) for v in re.findall(r'<option[^>]*value="([^"]*)"', seg) if v != "-1"]
text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", page)))
m = re.search(r"Updated date:\s*([\d/]+)", text)
usbc_updated = m.group(1) if m else ""


# ---------- 2. Fetch every brand ----------

def fetch(b):
    """Return (brand, list of ball dicts) from bowl.com's API, or (brand, None) on failure.
    The API expects the brand name base64-encoded (then URL-encoded) in ?brandName=, which is how bowl.com's own
    page calls it."""
    q = base64.b64encode(b.encode("utf-8")).decode()
    try:
        return b, json.loads(get(BASE + "/api/approvedballs?brandName=" + urllib.parse.quote(q)))
    except Exception:
        return b, None


# 8 worker threads: the work is waiting on the network, so threads speed it up a lot. ex.map keeps brand order.
balls, failed = [], []
with ThreadPoolExecutor(8) as ex:
    for b, res in ex.map(fetch, brands):
        if res is None:
            failed.append(b)
        else:
            balls.extend(res)

print(f"brands={len(brands)} balls={len(balls)} failed={len(failed)} usbcUpdated={usbc_updated}")
# Sanity check against a partial read (site changed, outage, blocked): the real list has well over 100 brands and
# 5,000 balls. sys.exit with a message exits with code 1, which fails the workflow run so it shows in Actions.
if len(brands) < 100 or len(balls) < 5000 or len(failed) > 10:
    sys.exit("Read looks incomplete; leaving releases.json unchanged.")

# ---------- 3. Keep recent balls ----------
cutoff = datetime.now(timezone.utc) - timedelta(days=KEEP_DAYS)
recent = []
for x in balls:
    if not x.get("createdWhen"):
        continue
    added = ts(x["createdWhen"])
    if added < cutoff:
        continue
    recent.append({
        "brand": (x.get("brandName") or "").strip(),
        "ball": re.sub(r"\s+", " ", x.get("name") or "").strip(),
        "approved": (x.get("dateApproved") or "").strip(),
        "added": added.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "image": (x.get("image") or "").strip(),
    })
# ISO timestamps sort correctly as text. (The page re-sorts A to Z within each day; this order keeps the file stable.)
recent.sort(key=lambda r: (r["added"], r["brand"].lower(), r["ball"].lower()), reverse=True)

# The previous file (None on the first run or if unreadable). Used for alerts, carried-over regions and "changed?".

old = None
if os.path.exists(OUT):
    try:
        old = json.load(open(OUT, encoding="utf-8"))
    except Exception:
        old = None

# ---------- 4. New-ball phone alert (v1.6.0, replaces the Claude "USBC Approved Ball Watch" tasks) ----------
# A ball is new when USBC's add time is later than the newest add time already in releases.json, so each
# ball is reported once. The alert text goes to $ALERT_FILE; the workflow sends it with ntfy only after
# releases.json is committed and pushed. No alert on the very first run (no earlier file to compare with).
# (v1.7.0) The alert text is written after the region lookup below, so each line can show the region.
ALERT_FILE = os.environ.get("ALERT_FILE")
last_added = max((b.get("added", "") for b in (old or {}).get("balls", [])), default="")
fresh = sorted((r for r in recent if last_added and r["added"] > last_added),
               key=lambda r: (r["brand"].lower(), r["ball"].lower()))
print(f"new since last file: {len(fresh)}")


# ---------- 5. Release region: US / International / unknown ----------
# Source: bowwwl.com ball database (its "US/Overseas Release" column shows a US flag or a globe).
# Read every 6 hours, or right away when USBC added balls this run. A ball keeps a region once found.
# overrides.json (optional, next to this file): {"Brand|Ball Name": "US" | "International"} beats everything.
# INTL_BRANDS: brands whose balls are international releases (not sold through US distribution).
BWL = "https://www.bowwwl.com/bowling-ball-database?overseas=All&order=field_release_date&sort=desc&page={}"
BWL_PAGES = 3                       # 100 balls a page, newest first; 3 pages reach back past the 200-day window
INTL_BRANDS = {"abs"}               # ABS (Japan); add more brand keys here if needed
# Kevin's rule (Dec 14, 2026): a ball named in Chinese, Japanese or Korean characters is an international release.
ASIAN = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\uff66-\uff9f]")


def bkey(b):
    """Brand key for matching the same brand across sites: lower-case, drop words that differ between sites
    ("bowling", "inc.", "(high score products)", a standalone "300"), then keep only letters and digits."""
    b = b.lower().replace("(high score products)", "").replace("bowling", "").replace(" inc.", "")
    b = re.sub(r"\b300\b", "", b)
    return re.sub(r"[^a-z0-9]", "", b)


def norm(s):
    """Keep only a-z and 0-9 (input is already lower-case)."""
    return re.sub(r"[^a-z0-9]", "", s)


def variants(n):
    """Set of normalized spellings of a ball name to compare across sites: as is, "+" spelled "plus", without
    parenthesized parts, cut after the first ")", and color lists abbreviated to initials. "!Q" becomes "iq"
    (Storm writes IQ as !Q). Empty results are dropped."""
    n = html.unescape(n).lower().replace("!q", "iq")
    v = {norm(n), norm(n.replace("+", " plus")), norm(re.sub(r"\([^)]*\)", "", n))}
    m = re.match(r"^(.*?\))", n)          # USBC style: "Hustle (SNY) Salmon/Navy/Yellow" -> "Hustle (SNY)"
    if m:
        v.add(norm(m.group(1)))
    if "/" in n:                          # "Ion Max Purple/Navy/Pink" -> "Ion Max PNP"
        v.add(norm(re.sub(r"[a-z]+(?:\s*/\s*[a-z]+)+", lambda g: "".join(w.strip()[0] for w in g.group(0).split("/")), n)))
    v.discard("")
    return v


def read_bowwwl():
    """Scrape BWL_PAGES pages of the bowwwl.com database (newest releases first). Each row gives the brand (logo alt
    text), name variants, release date, and region: a globe icon (fa-globe) = International, a US flag
    (fa-flag-usa) = US. Rows missing a name, brand or date are skipped. Regex on HTML is fragile; if bowwwl changes
    its markup this returns nothing useful and regions simply stay as they were."""
    rows = []
    for p in range(BWL_PAGES):
        t = get(BWL.format(p))
        body = t[t.find("<tbody>"):t.find("</tbody>")]
        for tr in body.split("<tr")[1:]:
            name = re.search(r'<div class="text-nowrap[^"]*"><a [^>]*>([^<]+)</a>', tr)
            brand = re.search(r'views-field-field-brand-logo[^>]*>\s*<img[^>]*alt="([^"]*)"', tr)
            when = re.search(r'<time datetime="([^"]+)"', tr)
            cell = re.search(r'views-field-field-international[^>]*>(.*?)</td>', tr, re.S)
            if not (name and brand and when):
                continue
            c = cell.group(1) if cell else ""
            region = "International" if "fa-globe" in c else "US" if "fa-flag-usa" in c else ""
            rows.append({"brand": bkey(html.unescape(brand.group(1))), "names": variants(name.group(1)),
                         "date": datetime.strptime(when.group(1)[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc),
                         "region": region, "label": html.unescape(name.group(1)).strip()})
    return rows


# Bowlers Asylum (Shopify store): Overseas / Domestic collections list new releases within days, often before bowwwl.
BA = "https://bowlersasylum.com/collections/{}/products.json?limit=250&page={}"
BA_COLLECTIONS = {"overseas-bowling-balls": "International", "overseas-2nds": "International", "domestic-balls": "US"}


def read_bowlers_asylum():
    """Read Bowlers Asylum's collections through Shopify's public products.json (up to 4 pages of 250 each).
    The region comes from which collection a product is in. The vendor prefix is cut off the title, and words that
    aren't part of the ball name (Pre-Order, weights like "15 lbs", Pro-Pins, X-Comp) are removed."""
    rows = []
    for handle, region in BA_COLLECTIONS.items():
        for p in range(1, 5):
            items = json.loads(get(BA.format(handle, p))).get("products", [])
            for it in items:
                vendor, title = (it.get("vendor") or "").strip(), html.unescape(it.get("title") or "").strip()
                if (it.get("product_type") or "").lower() not in ("bowling ball", ""):
                    continue
                name = title[len(vendor):].strip() if vendor and title.lower().startswith(vendor.lower()) else title
                name = re.sub(r"\(pre-?order\)|\b1[0-6]\s*-?\s*lbs?\b|\bpro-?pins?\b|\bx-?comps?\b", "", name, flags=re.I).strip(" -")
                if not name:
                    continue
                created = datetime.strptime((it.get("created_at") or "1970-01-01")[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
                rows.append({"brand": bkey(vendor), "names": variants(name), "date": created, "region": region, "label": name})
            if len(items) < 250:
                break
    return rows


def fuzzy_hit(names, cands):
    """Loose name match, used only when there's no exact variant match: first with repeated letters squashed, then a
    similarity ratio of at least 0.88 (difflib) between names of 5+ characters."""
    squash = lambda x: re.sub(r"(.)\1+", r"\1", x)      # "bizzaro" and "bizarro" -> "bizaro"
    if {squash(a) for a in names} & {squash(b) for b in cands}:
        return True
    best = 0.0
    for a in names:
        for b in cands:
            if len(a) >= 5 and len(b) >= 5:
                best = max(best, difflib.SequenceMatcher(None, a, b).ratio())
    return best >= 0.88


# A ball keeps a region once found: copy region and its source over from the previous file.
prev = {(b["brand"], b["ball"]): b for b in (old or {}).get("balls", [])}
for r in recent:
    pb = prev.get((r["brand"], r["ball"]))
    if pb and pb.get("region"):
        r["region"] = pb["region"]
        if pb.get("regionSource"):
            r["regionSource"] = pb["regionSource"]

overrides = {}
OVR = os.path.join(os.path.dirname(OUT), "overrides.json")
if os.path.exists(OVR):
    try:
        overrides = {k.lower(): v for k, v in json.load(open(OVR, encoding="utf-8")).items()}
    except Exception as e:
        print("overrides.json unreadable:", e)

# Re-check schedule (v1.7.0, Kevin, Dec 18, 2026): a ball without a confirmed region is looked up right away
# when USBC adds it, then once a day (first run after 8 AM Eastern) until it's RECHECK_DAYS old. After that
# it's left as Not Yet Confirmed. v1.7.1: RECHECK_DAYS = KEEP_DAYS, so every ball the tool shows (6 months)
# keeps getting checked, to catch balls that release long after approval. Same cost: the sources are read once. Balls tagged from Bowlers Asylum are re-checked the same way, so bowwwl can
# confirm them later. Any region found or changed by a re-check sends a push (REGION_ALERT_FILE).
RECHECK_DAYS = KEEP_DAYS
DAILY_HOUR_ET = 8
NOW = datetime.now(timezone.utc)
try:
    from zoneinfo import ZoneInfo
    ET = ZoneInfo("America/New_York")
except Exception:
    ET = timezone(timedelta(hours=-5))
now_et = NOW.astimezone(ET)
region_checked = (old or {}).get("regionChecked", "")
last_check_day = ""
if region_checked:
    last_check_day = datetime.strptime(region_checked, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).astimezone(ET).strftime("%Y-%m-%d")
daily_due = now_et.hour >= DAILY_HOUR_ET and last_check_day != now_et.strftime("%Y-%m-%d")
before = {(r["brand"], r["ball"]): r.get("region", "") for r in recent}


def age_days(r):
    return (NOW - datetime.strptime(r["added"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)).days


# Look regions up only when something needs one (not already from bowwwl or an override) AND either new balls
# arrived, this is the first run since Bowlers Asylum was added, the daily re-check is due (daily_due: the first
# run after 8 AM Eastern each day), or FORCE_REGIONS is set. This keeps the hourly runs from scraping both sites
# every time. `need` only includes balls within RECHECK_DAYS of being added (plus any ball new this run).
# Matching rules: same brand key, a shared name variant, and release dates within 150 days of the USBC add date.
# A region is only set when all matches agree (exactly one distinct region). bowwwl wins over Bowlers Asylum.
# Each site is wrapped in try/except, so one site being down never stops the update.
new_balls = old is None or any((r["brand"], r["ball"]) not in prev for r in recent)
need = [r for r in recent if r.get("regionSource") not in ("bowwwl", "override")
        and (age_days(r) <= RECHECK_DAYS or (r["brand"], r["ball"]) not in prev)]
first_region_run = "bowlersasylum" not in (old or {}).get("regionSource", "")
if need and (new_balls or first_region_run or daily_due or os.environ.get("FORCE_REGIONS")):
    region_checked = NOW.strftime("%Y-%m-%dT%H:%M:%SZ")
    print(f"region check: {len(need)} balls (new={new_balls}, daily={daily_due})")
    try:
        bw = read_bowwwl()
        print(f"bowwwl: {len(bw)} balls read, {sum(1 for x in bw if x['region'] == 'International')} international")
        for r in need:
            k, names, added = bkey(r["brand"]), variants(r["ball"]), datetime.strptime(r["added"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            hits = {x["region"] for x in bw if x["region"] and x["brand"] == k and x["names"] & names
                    and abs((x["date"] - added).days) <= 150}
            if len(hits) == 1:
                r["region"], r["regionSource"] = hits.pop(), "bowwwl"
    except Exception as e:
        print("bowwwl read failed; keeping earlier regions:", e)
    try:
        ba = read_bowlers_asylum()
        print(f"bowlersasylum: {len(ba)} listings read, {sum(1 for x in ba if x['region'] == 'International')} overseas")
        for r in need:
            if r.get("regionSource") in ("bowwwl", "override"):
                continue
            k, names, added = bkey(r["brand"]), variants(r["ball"]), datetime.strptime(r["added"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            near = [x for x in ba if x["brand"] == k and abs((x["date"] - added).days) <= 150]
            hits = {x["region"] for x in near if x["names"] & names}
            if not hits:
                hits = {x["region"] for x in near if fuzzy_hit(names, x["names"])}
            if len(hits) == 1:
                r["region"], r["regionSource"] = hits.pop(), "bowlersasylum"
    except Exception as e:
        print("bowlersasylum read failed; keeping earlier regions:", e)

# Final rules, in priority order: an overrides.json entry always wins; a ball whose override was removed from the
# file goes back to Not Yet Confirmed; otherwise, if still unknown, a brand in INTL_BRANDS or a name in
# Chinese/Japanese/Korean characters means International.
for r in recent:
    o = overrides.get(f'{r["brand"]}|{r["ball"]}'.lower())
    if o in ("US", "International"):
        r["region"], r["regionSource"] = o, "override"
        continue
    if r.get("regionSource") == "override":    # override removed: back to Not Yet Confirmed until a source confirms it
        r.pop("region", None)
        r.pop("regionSource", None)
    if not r.get("region") and bkey(r["brand"]) in INTL_BRANDS:
        r["region"], r["regionSource"] = "International", "brand"
    elif not r.get("region") and ASIAN.search(r["brand"] + " " + r["ball"]):
        r["region"], r["regionSource"] = "International", "name"
print("regions:", {g: sum(1 for r in recent if r.get("region", "") == g) for g in ("US", "International", "")})

# ---------- 6. Phone alert texts ----------
# SOURCE_NAMES: how each regionSource is described in the region push. REGION_TAG: the region shown after a ball name.
SOURCE_NAMES = {"bowwwl": "bowwwl.com", "bowlersasylum": "Bowlers Asylum", "override": "manual override",
                "brand": "brand rule", "name": "Asian-character name"}
REGION_TAG = {"US": "US", "International": "International"}

# New-ball push (one per batch). Each line shows the region when it's already known.
if fresh and ALERT_FILE:
    fresh_keys = {(r["brand"], r["ball"]) for r in fresh}
    fresh = [r for r in recent if (r["brand"], r["ball"]) in fresh_keys]
    fresh.sort(key=lambda r: (r["brand"].lower(), r["ball"].lower()))
    days = sorted({r["approved"] for r in fresh if r["approved"]})
    line = lambda r: f"{r['brand']} - {r['ball']}" + (f" ({REGION_TAG[r['region']]})" if r.get("region") in REGION_TAG else "")
    if len(fresh) > 40:   # USBC probably re-imported its data; don't flood the phone
        title = f"{len(fresh)} balls added to the USBC list at once"
        lines = ["Looks like a bulk re-import, not new approvals. First 15:"] + [line(r) for r in fresh[:15]]
    else:
        title = f"{len(fresh)} new USBC-approved ball{'s' if len(fresh) != 1 else ''}"
        if len(days) == 1:
            title += f" (approved {days[0]})"
        lines = [line(r) for r in fresh]
    with open(ALERT_FILE, "w", encoding="utf-8") as f:
        f.write(title + "\n" + "\n".join(lines) + "\n")

# Region push (v1.7.0): a ball already on the list got a region, or its region changed. New balls are left out
# (their region rides along in the new-ball push above).
REGION_ALERT_FILE = os.environ.get("REGION_ALERT_FILE")
fresh_keys = {(r["brand"], r["ball"]) for r in fresh}
changed = [r for r in recent if (r["brand"], r["ball"]) in prev and (r["brand"], r["ball"]) not in fresh_keys
           and r.get("region", "") and r.get("region", "") != before.get((r["brand"], r["ball"]), "")]
changed.sort(key=lambda r: (r["region"], r["brand"].lower(), r["ball"].lower()))
print(f"region found or changed: {len(changed)}")
if changed and REGION_ALERT_FILE and len(changed) <= 40:
    n_us = sum(1 for r in changed if r["region"] == "US")
    n_int = len(changed) - n_us
    parts = ([f"{n_us} US"] if n_us else []) + ([f"{n_int} International"] if n_int else [])
    title = f"Release region confirmed: {' / '.join(parts)}"
    lines = []
    for r in changed:
        was = before.get((r["brand"], r["ball"]), "")
        lines.append(f"{r['brand']} - {r['ball']}: {r['region']}"
                     + (f" (was {was})" if was else "")
                     + f" - via {SOURCE_NAMES.get(r.get('regionSource', ''), r.get('regionSource', ''))}")
    with open(REGION_ALERT_FILE, "w", encoding="utf-8") as f:
        f.write(title + "\n" + "\n".join(lines) + "\n")

# ---------- 7. Write releases.json if anything changed ----------
data = {
    "source": BASE + "/approved-ball-list",
    "regionSource": "https://www.bowwwl.com/bowling-ball-database ; https://bowlersasylum.com (Overseas / Domestic)",
    "usbcUpdated": usbc_updated,
    "keepDays": KEEP_DAYS,
    "recheckDays": RECHECK_DAYS,
    "regionChecked": region_checked,
    "count": len(recent),
    "balls": recent,
}

# Compare everything except dataUpdated (which would always differ). No change = exit 0 with the file untouched,
# so the workflow's "Commit if changed" step finds nothing to commit.
same = old is not None and {k: v for k, v in old.items() if k != "dataUpdated"} == data
if same:
    print("No change.")
    sys.exit(0)
data["dataUpdated"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
# ensure_ascii=False keeps names like accented or Asian characters readable in the file; indent=1 keeps git diffs
# line by line; newline="\n" avoids Windows line endings if it's ever run on Windows.
with open(OUT, "w", encoding="utf-8", newline="\n") as f:
    json.dump(data, f, ensure_ascii=False, indent=1)
    f.write("\n")
print(f"Wrote {OUT}: {len(recent)} balls")
