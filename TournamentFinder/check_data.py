#!/usr/bin/env python3
"""Tournament Finder - data check. Run before committing tournaments.json:
    python3 TournamentFinder/check_data.py
Exits 1 (and changes nothing) if a record would break the page. Also lists records the page can't place
on the map (no zip / city match in places.json) so the scan can add a venue zip code.

Strict rules (Kevin, Dec 16, 2026) for every record added on or after STRICT_FROM, enforced as FAIL:
  - Venue zip: "zip" must be the bowling center's 5-digit zip, in places.json and in the record's state.
    Only when the venue isn't announced yet: leave zip out and put the reason in "zipNote"; the city must
    then still match places.json.
  - PBA check: "pbaRule" must be "none", "pba" or "limit" after reading the rules. Only when no rules can be
    read anywhere: leave pbaRule out and put the reason in "pbaNote" (e.g. "Entry form not posted yet").

Output: a summary line, then any warnings (zip in the wrong state, records the page can't place, possible duplicates),
then FAIL with every error and exit code 1, or OK. Warnings never fail the check; errors always do.
Standard library only. Comments expanded Dec 16, 2026 (no behavior change)."""
import json, os, re, sys
from datetime import date

# Files are read from this script's folder, so it works from any current directory.
HERE = os.path.dirname(os.path.abspath(__file__))
# Allowed division names (must match divOf() in index.html) and pbaRule values (None = not set).
DIVS = {"Open", "Senior", "Women", "Mixed", "PBA", "Junior-Adult", "Junior"}
RULES = {None, "none", "pba", "limit"}
STRICT_FROM = "2026-12-17"         # records whose "added" date is on or after this get the strict checks
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# Same city normalization as normCity() in index.html, so keys match places.json "c" entries ("city|ST").
def norm(c): return re.sub(r"\s+", " ", re.sub(r"[.']", "", str(c or "").lower().replace("-", " "))).strip()

data = json.load(open(os.path.join(HERE, "tournaments.json"), encoding="utf-8"))
places = json.load(open(os.path.join(HERE, "places.json"), encoding="utf-8"))
T = data.get("tournaments")
# errors fail the check; unplaced / dups / wrongstate are printed as warnings only. seen = keys for duplicate detection.
errors, unplaced, seen, dups, wrongstate = [], [], {}, [], []
strict_n = strict_zip = strict_pba = 0
# Guard against a truncated or empty file being committed (the real list is far longer than 20).
if not isinstance(T, list) or len(T) < 20:
    sys.exit("FAIL: tournaments list missing or suspiciously short (%s)" % (len(T) if isinstance(T, list) else T))
# ---------- Per-record checks ----------
for i, t in enumerate(T):
    tag = "#%d %s" % (i, t.get("name", "?"))        # "#12 Some Open" - identifies the record in messages
    # Dates: must look like YYYY-MM-DD AND be a real calendar date (fromisoformat rejects 2026-02-30).
    if not t.get("name"): errors.append(tag + ": no name")
    for k in ("start", "end", "deadline"):
        v = t.get(k)
        if v is None: continue
        if not DATE.match(str(v)): errors.append(tag + ": bad %s %r" % (k, v)); continue
        try: date.fromisoformat(v)
        except ValueError: errors.append(tag + ": impossible %s %r" % (k, v))
    if not t.get("start"): errors.append(tag + ": no start")
    if t.get("end") and t.get("start") and t["end"] < t["start"]: errors.append(tag + ": end before start")
    # Field values the page relies on (state code, division, pbaRule, safe http(s) links).
    if not re.match(r"^[A-Z]{2}$", str(t.get("state", ""))): errors.append(tag + ": state must be 2 capital letters")
    if t.get("division") not in DIVS: errors.append(tag + ": division %r not in %s" % (t.get("division"), sorted(DIVS)))
    if t.get("pbaRule") not in RULES: errors.append(tag + ": pbaRule %r" % t.get("pbaRule"))
    if t.get("pbaRule") == "limit" and not t.get("pbaNote"): errors.append(tag + ": limit needs pbaNote with the rule's wording")
    for k in ("regLink", "sourceUrl"):
        if t.get(k) and not re.match(r"^https?://", t[k]): errors.append(tag + ": %s must start with http(s)://" % k)
    # House style in every text field: no em or en dashes, and no personal wording (the page is for shop staff).
    for k, v in t.items():
        if isinstance(v, str) and ("—" in v or "–" in v): errors.append(tag + ": em/en dash in %s (use a hyphen)" % k)
        if isinstance(v, str) and re.search(r"\bkevin\b", v, re.I): errors.append(tag + ": personal wording in %s" % k)
    # Can the page place it? A zip in places.json, or (with no zip) a city match or explicit lat/lng.
    if t.get("zip") and t["zip"] not in places["z"]: unplaced.append(tag + " (zip %s not in places.json)" % t["zip"])
    elif not t.get("zip") and not (t.get("city") and norm(t["city"]) + "|" + str(t.get("state")) in places["c"]) and not ("lat" in t and "lng" in t):
        unplaced.append(tag + " (%s, %s)" % (t.get("city"), t.get("state")))
    # places.json zip entries are [lat, lng, "Town, ST"]; the ST part must match the record's state.
    zp = places["z"].get(t.get("zip") or "")
    if zp and not str(zp[2]).endswith(", " + str(t.get("state"))):
        wrongstate.append(tag + " (zip %s is %s, record says %s)" % (t["zip"], zp[2], t.get("state")))
    # Strict rules for newer records (see the docstring). Counts feed the "Added since" summary line.
    if str(t.get("added") or "") >= STRICT_FROM:
        strict_n += 1
        city_ok = bool(t.get("city")) and norm(t["city"]) + "|" + str(t.get("state")) in places["c"]
        if zp and str(zp[2]).endswith(", " + str(t.get("state"))):
            strict_zip += 1
        elif t.get("zip"):
            errors.append(tag + ": venue zip %s is not a %s zip in places.json; look up the center's address" % (t["zip"], t.get("state")))
        elif not t.get("zipNote"):
            errors.append(tag + ": no venue zip; look up the bowling center's address (zipNote only if the venue isn't announced)")
        elif not city_ok:
            errors.append(tag + ": no zip and the city doesn't match places.json, so the page can't place it")
        if t.get("pbaRule") in ("none", "pba", "limit"):
            strict_pba += 1
        elif not t.get("pbaNote"):
            errors.append(tag + ": PBA rules not checked; read the rules and set pbaRule (pbaNote with the reason only if no rules can be read)")
    # Same start date, name and center = probably listed twice (warning only; series can legitimately repeat).
    key = (t.get("start"), norm(t.get("name")), norm(t.get("center")))
    if key in seen: dups.append(tag)
    seen[key] = 1
# ---------- File-level checks and report ----------
if data.get("count") != len(T): errors.append("count is %r but there are %d tournaments" % (data.get("count"), len(T)))
print("Tournaments: %d | Junior: %d | Junior-Adult: %d | PBA limits: %d" % (len(T),
      sum(t.get("division") == "Junior" for t in T), sum(t.get("division") == "Junior-Adult" for t in T), sum(t.get("pbaRule") == "limit" for t in T)))
if strict_n:
    print("Added since %s: %d | venue zip: %d | PBA rule checked: %d" % (STRICT_FROM, strict_n, strict_zip, strict_pba))
if wrongstate: print("Zip in a different state than the record (fix the zip or state):\n  " + "\n  ".join(wrongstate))
if unplaced: print("Can't place (add a venue zip if possible):\n  " + "\n  ".join(unplaced))
if dups: print("Possible duplicates (same date, name and center):\n  " + "\n  ".join(dups))
if errors:
    print("FAIL:\n  " + "\n  ".join(errors)); sys.exit(1)
print("OK")
