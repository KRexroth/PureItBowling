#!/usr/bin/env python3
"""New USBC Approved Balls - data updater.

Reads the USBC Approved Ball List (bowl.com, one brand at a time) and writes
releases.json next to this file with every ball USBC added in the last KEEP_DAYS days.
Run by .github/workflows/new-usbc-approved-balls.yml. Only rewrites the file when the
data changed, so the repo gets a commit only when USBC posts something new.
Also tags each ball US or International from the bowwwl.com ball database, then from
Bowlers Asylum's Overseas / Domestic collections (bowlersasylum.com) for balls bowwwl hasn't listed.
Read-only on bowl.com, bowwwl.com and bowlersasylum.com.
"""
import base64, difflib, html, json, os, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

BASE = "https://bowl.com"
UA = {"User-Agent": "Mozilla/5.0 (Pure It Bowling New USBC Approved Balls)"}
KEEP_DAYS = 200          # the page shows the last 6 months; keep a little extra
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "releases.json")


def get(url, tries=3):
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


page = get(BASE + "/approved-ball-list")
i = page.find("ddlApprovedBallList")
seg = page[i:page.find("</select>", i)]
brands = [html.unescape(v) for v in re.findall(r'<option[^>]*value="([^"]*)"', seg) if v != "-1"]
text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", page)))
m = re.search(r"Updated date:\s*([\d/]+)", text)
usbc_updated = m.group(1) if m else ""


def fetch(b):
    q = base64.b64encode(b.encode("utf-8")).decode()
    try:
        return b, json.loads(get(BASE + "/api/approvedballs?brandName=" + urllib.parse.quote(q)))
    except Exception:
        return b, None


balls, failed = [], []
with ThreadPoolExecutor(8) as ex:
    for b, res in ex.map(fetch, brands):
        if res is None:
            failed.append(b)
        else:
            balls.extend(res)

print(f"brands={len(brands)} balls={len(balls)} failed={len(failed)} usbcUpdated={usbc_updated}")
if len(brands) < 100 or len(balls) < 5000 or len(failed) > 10:
    sys.exit("Read looks incomplete; leaving releases.json unchanged.")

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
recent.sort(key=lambda r: (r["added"], r["brand"].lower(), r["ball"].lower()), reverse=True)

old = None
if os.path.exists(OUT):
    try:
        old = json.load(open(OUT, encoding="utf-8"))
    except Exception:
        old = None

# ---------- New-ball phone alert (v1.6.0, replaces the Claude "USBC Approved Ball Watch" tasks) ----------
# A ball is new when USBC's add time is later than the newest add time already in releases.json, so each
# ball is reported once. The alert text goes to $ALERT_FILE; the workflow sends it with ntfy only after
# releases.json is committed and pushed. No alert on the very first run (no earlier file to compare with).
ALERT_FILE = os.environ.get("ALERT_FILE")
last_added = max((b.get("added", "") for b in (old or {}).get("balls", [])), default="")
fresh = sorted((r for r in recent if last_added and r["added"] > last_added),
               key=lambda r: (r["brand"].lower(), r["ball"].lower()))
if fresh and ALERT_FILE:
    days = sorted({r["approved"] for r in fresh if r["approved"]})
    if len(fresh) > 40:   # USBC probably re-imported its data; don't flood the phone
        title = f"{len(fresh)} balls added to the USBC list at once"
        lines = ["Looks like a bulk re-import, not new approvals. First 15:"] + \
                [f"{r['brand']} - {r['ball']}" for r in fresh[:15]]
    else:
        title = f"{len(fresh)} new USBC-approved ball{'s' if len(fresh) != 1 else ''}"
        if len(days) == 1:
            title += f" (approved {days[0]})"
        lines = [f"{r['brand']} - {r['ball']}" for r in fresh]
    with open(ALERT_FILE, "w", encoding="utf-8") as f:
        f.write(title + "\n" + "\n".join(lines) + "\n")
print(f"new since last file: {len(fresh)}")


# ---------- Release region: US / International / unknown ----------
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
    b = b.lower().replace("(high score products)", "").replace("bowling", "").replace(" inc.", "")
    b = re.sub(r"\b300\b", "", b)
    return re.sub(r"[^a-z0-9]", "", b)


def norm(s):
    return re.sub(r"[^a-z0-9]", "", s)


def variants(n):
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
    squash = lambda x: re.sub(r"(.)\1+", r"\1", x)      # "bizzaro" and "bizarro" -> "bizaro"
    if {squash(a) for a in names} & {squash(b) for b in cands}:
        return True
    best = 0.0
    for a in names:
        for b in cands:
            if len(a) >= 5 and len(b) >= 5:
                best = max(best, difflib.SequenceMatcher(None, a, b).ratio())
    return best >= 0.88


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

new_balls = old is None or any((r["brand"], r["ball"]) not in prev for r in recent)
need = [r for r in recent if r.get("regionSource") not in ("bowwwl", "override")]
first_region_run = "bowlersasylum" not in (old or {}).get("regionSource", "")
if need and (new_balls or first_region_run or datetime.now(timezone.utc).hour % 6 == 0 or os.environ.get("FORCE_REGIONS")):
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

for r in recent:
    o = overrides.get(f'{r["brand"]}|{r["ball"]}'.lower())
    if o in ("US", "International"):
        r["region"], r["regionSource"] = o, "override"
    elif not r.get("region") and bkey(r["brand"]) in INTL_BRANDS:
        r["region"], r["regionSource"] = "International", "brand"
    elif not r.get("region") and ASIAN.search(r["brand"] + " " + r["ball"]):
        r["region"], r["regionSource"] = "International", "name"
print("regions:", {g: sum(1 for r in recent if r.get("region", "") == g) for g in ("US", "International", "")})

data = {
    "source": BASE + "/approved-ball-list",
    "regionSource": "https://www.bowwwl.com/bowling-ball-database ; https://bowlersasylum.com (Overseas / Domestic)",
    "usbcUpdated": usbc_updated,
    "keepDays": KEEP_DAYS,
    "count": len(recent),
    "balls": recent,
}

same = old is not None and {k: v for k, v in old.items() if k != "dataUpdated"} == data
if same:
    print("No change.")
    sys.exit(0)
data["dataUpdated"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
with open(OUT, "w", encoding="utf-8", newline="\n") as f:
    json.dump(data, f, ensure_ascii=False, indent=1)
    f.write("\n")
print(f"Wrote {OUT}: {len(recent)} balls")
