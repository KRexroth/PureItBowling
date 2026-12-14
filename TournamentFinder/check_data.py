#!/usr/bin/env python3
"""Tournament Finder - data check. Run before committing tournaments.json:
    python3 TournamentFinder/check_data.py
Exits 1 (and changes nothing) if a record would break the page. Also lists records the page can't place
on the map (no zip / city match in places.json) so the scan can add a venue zip code."""
import json, os, re, sys
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
DIVS = {"Open", "Senior", "Women", "Mixed", "PBA", "Junior-Adult", "Junior"}
RULES = {None, "none", "pba", "limit"}
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
def norm(c): return re.sub(r"\s+", " ", re.sub(r"[.']", "", str(c or "").lower().replace("-", " "))).strip()

data = json.load(open(os.path.join(HERE, "tournaments.json"), encoding="utf-8"))
places = json.load(open(os.path.join(HERE, "places.json"), encoding="utf-8"))
T = data.get("tournaments")
errors, unplaced, seen, dups = [], [], {}, []
if not isinstance(T, list) or len(T) < 20:
    sys.exit("FAIL: tournaments list missing or suspiciously short (%s)" % (len(T) if isinstance(T, list) else T))
for i, t in enumerate(T):
    tag = "#%d %s" % (i, t.get("name", "?"))
    if not t.get("name"): errors.append(tag + ": no name")
    for k in ("start", "end", "deadline"):
        v = t.get(k)
        if v is None: continue
        if not DATE.match(str(v)): errors.append(tag + ": bad %s %r" % (k, v)); continue
        try: date.fromisoformat(v)
        except ValueError: errors.append(tag + ": impossible %s %r" % (k, v))
    if not t.get("start"): errors.append(tag + ": no start")
    if t.get("end") and t.get("start") and t["end"] < t["start"]: errors.append(tag + ": end before start")
    if not re.match(r"^[A-Z]{2}$", str(t.get("state", ""))): errors.append(tag + ": state must be 2 capital letters")
    if t.get("division") not in DIVS: errors.append(tag + ": division %r not in %s" % (t.get("division"), sorted(DIVS)))
    if t.get("pbaRule") not in RULES: errors.append(tag + ": pbaRule %r" % t.get("pbaRule"))
    if t.get("pbaRule") == "limit" and not t.get("pbaNote"): errors.append(tag + ": limit needs pbaNote with the rule's wording")
    for k in ("regLink", "sourceUrl"):
        if t.get(k) and not re.match(r"^https?://", t[k]): errors.append(tag + ": %s must start with http(s)://" % k)
    for k, v in t.items():
        if isinstance(v, str) and ("—" in v or "–" in v): errors.append(tag + ": em/en dash in %s (use a hyphen)" % k)
        if isinstance(v, str) and re.search(r"\bkevin\b", v, re.I): errors.append(tag + ": personal wording in %s" % k)
    if t.get("zip") and t["zip"] not in places["z"]: unplaced.append(tag + " (zip %s not in places.json)" % t["zip"])
    elif not t.get("zip") and not (t.get("city") and norm(t["city"]) + "|" + str(t.get("state")) in places["c"]) and not ("lat" in t and "lng" in t):
        unplaced.append(tag + " (%s, %s)" % (t.get("city"), t.get("state")))
    key = (t.get("start"), norm(t.get("name")), norm(t.get("center")))
    if key in seen: dups.append(tag)
    seen[key] = 1
if data.get("count") != len(T): errors.append("count is %r but there are %d tournaments" % (data.get("count"), len(T)))
print("Tournaments: %d | Junior: %d | Junior-Adult: %d | PBA limits: %d" % (len(T),
      sum(t.get("division") == "Junior" for t in T), sum(t.get("division") == "Junior-Adult" for t in T), sum(t.get("pbaRule") == "limit" for t in T)))
if unplaced: print("Can't place (add a venue zip if possible):\n  " + "\n  ".join(unplaced))
if dups: print("Possible duplicates (same date, name and center):\n  " + "\n  ".join(dups))
if errors:
    print("FAIL:\n  " + "\n  ".join(errors)); sys.exit(1)
print("OK")
