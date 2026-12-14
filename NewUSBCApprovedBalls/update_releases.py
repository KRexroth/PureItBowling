#!/usr/bin/env python3
"""New USBC Approved Balls - data updater.

Reads the USBC Approved Ball List (bowl.com, one brand at a time) and writes
releases.json next to this file with every ball USBC added in the last KEEP_DAYS days.
Run by .github/workflows/new-usbc-approved-balls.yml. Only rewrites the file when the
data changed, so the repo gets a commit only when USBC posts something new.
Read-only on bowl.com.
"""
import base64, html, json, os, re, sys, time, urllib.parse, urllib.request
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

data = {
    "source": BASE + "/approved-ball-list",
    "usbcUpdated": usbc_updated,
    "keepDays": KEEP_DAYS,
    "count": len(recent),
    "balls": recent,
}

old = None
if os.path.exists(OUT):
    try:
        old = json.load(open(OUT, encoding="utf-8"))
    except Exception:
        old = None
same = old is not None and {k: v for k, v in old.items() if k != "dataUpdated"} == data
if same:
    print("No change.")
    sys.exit(0)
data["dataUpdated"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
with open(OUT, "w", encoding="utf-8", newline="\n") as f:
    json.dump(data, f, ensure_ascii=False, indent=1)
    f.write("\n")
print(f"Wrote {OUT}: {len(recent)} balls")
