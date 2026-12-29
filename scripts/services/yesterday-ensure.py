#!/usr/bin/env python3
"""Guard: restore Komari yesterday-top snapshot after a theme update wipes dist.

Why: Komari replaces the whole theme dist directory on update, so
dist/yesterday-top.json disappears; the panel then falls back to live-computing
yesterday (which decays and lies). The frozen archive in
/opt/komari/yesterday-snapshots/ lives outside dist and survives updates.

This guard never recomputes: yesterday raw data expires after ~25h, so a late
recompute would overwrite a good frozen snapshot with a partial one. It only
copies the archive for the CST yesterday date into dist, and only when dist
is missing or holds a different date. No-op otherwise (no write, no log spam).
Exit 0 on ok/no-op/no-archive, 1 on error (archive corrupt etc.).
"""
import datetime
import json
import os
import sys

try:
    from zoneinfo import ZoneInfo
    CST = ZoneInfo("Asia/Shanghai")
except Exception:
    CST = datetime.timezone(datetime.timedelta(hours=8))

DIST_JSON = "/opt/komari/data/theme/Nodora/dist/yesterday-top.json"
ARCHIVE_DIR = "/opt/komari/yesterday-snapshots"
LOG = "/opt/komari/yesterday-ensure.log"


def log(msg):
    with open(LOG, "a") as f:
        f.write(datetime.datetime.now(CST).isoformat(timespec="seconds") + " " + msg + "\n")


def read_date(path):
    try:
        with open(path) as f:
            return json.load(f).get("date")
    except Exception:
        return None


def main():
    yesterday = (datetime.datetime.now(CST) - datetime.timedelta(days=1)).strftime("%Y-%m-%d")
    if read_date(DIST_JSON) == yesterday:
        return 0
    archive = os.path.join(ARCHIVE_DIR, yesterday + ".json")
    if not os.path.exists(archive):
        log(f"no archive for {yesterday}, leaving dist as-is")
        return 0
    try:
        with open(archive) as f:
            data = json.load(f)
    except Exception as e:
        log(f"ERROR corrupt archive {archive}: {e}")
        return 1
    if data.get("date") != yesterday:
        log(f"ERROR archive date mismatch {archive}: {data.get('date')}")
        return 1
    tmp = DIST_JSON + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f)
    os.replace(tmp, DIST_JSON)
    os.chmod(DIST_JSON, 0o644)
    log(f"restored dist yesterday-top.json from archive {yesterday}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
