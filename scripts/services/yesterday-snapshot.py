#!/usr/bin/env python3
"""Daily snapshot of one calendar day's per-node traffic for the Komari panel.

Why: Komari metrics retention is ~1 day, so a "yesterday" total computed live
from the metrics API decays during the day (morning: ~10h slice left, night:
~1h slice left) and the yesterday-top strip changes and lies. This script
freezes the day's totals while the data is still present and writes them to
yesterday-top.json, which the Nodora theme reads instead of live-computing
yesterday. Method matches the theme's own math: SUM of the 5-minute rollups
of traffic.up / traffic.down (resolution_id=2) inside the CST calendar day.

Usage:
  yesterday-snapshot.py --day today|yesterday   (day in Asia/Shanghai)
  yesterday-snapshot.py --date YYYY-MM-DD       (explicit CST date)
Exit 0 on success, 1 on failure. Safe to run twice: output is overwritten.
"""
import argparse
import datetime
import json
import os
import sqlite3
import sys

try:
    from zoneinfo import ZoneInfo
    CST = ZoneInfo("Asia/Shanghai")
except Exception:
    CST = datetime.timezone(datetime.timedelta(hours=8))

METRICS_DB = "/opt/komari/data/metrics.db"
KOMARI_DB = "/opt/komari/data/komari.db"
DIST_JSON = "/opt/komari/data/theme/Nodora/dist/yesterday-top.json"
ARCHIVE_DIR = "/opt/komari/yesterday-snapshots"
FIVE_MIN_RESOLUTION_ID = 2
EXPECTED_BUCKETS_PER_DAY = 288  # 24h * 12 five-minute buckets


def parse_args():
    p = argparse.ArgumentParser()
    g = p.add_mutually_exclusive_group()
    g.add_argument("--day", choices=["today", "yesterday", "auto"], default="auto")
    g.add_argument("--date")
    args = p.parse_args()
    now_dt = datetime.datetime.now(CST)
    now_cst = now_dt.date()
    if args.date:
        try:
            day = datetime.date.fromisoformat(args.date)
        except ValueError:
            p.error("--date must be YYYY-MM-DD")
    elif args.day == "yesterday":
        day = now_cst - datetime.timedelta(days=1)
    elif args.day == "today":
        day = now_cst
    else:  # auto: evening run snapshots today, early-morning run snapshots yesterday
        day = now_cst if now_dt.hour >= 12 else now_cst - datetime.timedelta(days=1)
    return day


def main():
    day = parse_args()
    start = datetime.datetime(day.year, day.month, day.day, tzinfo=CST)
    end = start + datetime.timedelta(days=1)
    s_ms, e_ms = int(start.timestamp() * 1000), int(end.timestamp() * 1000)

    mcon = sqlite3.connect(f"file:{METRICS_DB}?mode=ro", uri=True)
    kcon = sqlite3.connect(f"file:{KOMARI_DB}?mode=ro", uri=True)
    clients = {
        r[0]: {"name": r[1], "hidden": bool(r[2])}
        for r in kcon.execute("SELECT uuid, name, hidden FROM clients")
    }
    series = {}
    for sid, metric, eid in mcon.execute(
        "SELECT id, metric_name, entity_id FROM metric_series "
        "WHERE metric_name IN ('traffic.up', 'traffic.down')"
    ):
        series.setdefault(eid, {})[metric] = sid

    nodes = []
    for eid, ms in series.items():
        if eid not in clients:
            continue  # stale series of a deleted node
        up = down = 0.0
        buckets = set()
        for metric, key in (("traffic.up", "up"), ("traffic.down", "down")):
            sid = ms.get(metric)
            if not sid:
                continue
            rows = mcon.execute(
                "SELECT COALESCE(SUM(sum), 0), bucket_milli FROM metric_rollups "
                "WHERE series_id = ? AND resolution_id = ? "
                "AND bucket_milli >= ? AND bucket_milli < ? GROUP BY bucket_milli",
                (sid, FIVE_MIN_RESOLUTION_ID, s_ms, e_ms),
            ).fetchall()
            subtotal = sum(r[0] for r in rows)
            for r in rows:
                buckets.add(r[1])
            if key == "up":
                up = subtotal
            else:
                down = subtotal
        coverage = len(buckets) / EXPECTED_BUCKETS_PER_DAY if buckets else 0.0
        nodes.append({
            "uuid": eid,
            "name": clients[eid]["name"],
            "hidden": clients[eid]["hidden"],
            "trafficUp": int(round(up)),
            "trafficDown": int(round(down)),
            "sampleBuckets": len(buckets),
            "coverage": round(coverage, 4),
            "hasSamples": len(buckets) > 0,
        })

    nodes.sort(key=lambda n: (n["trafficUp"] + n["trafficDown"]), reverse=True)
    payload = {
        "version": 1,
        "date": day.isoformat(),
        "generatedAtCst": datetime.datetime.now(CST).strftime("%Y-%m-%d %H:%M:%S"),
        "windowStartCst": start.strftime("%Y-%m-%d %H:%M:%S"),
        "windowEndCst": end.strftime("%Y-%m-%d %H:%M:%S"),
        "method": "sum of 5-minute traffic.up/traffic.down rollups, CST calendar day",
        "nodes": nodes,
    }

    os.makedirs(ARCHIVE_DIR, exist_ok=True)
    with open(os.path.join(ARCHIVE_DIR, f"{day.isoformat()}.json"), "w") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    tmp = DIST_JSON + ".tmp"
    with open(tmp, "w") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    os.replace(tmp, DIST_JSON)
    top = nodes[0] if nodes else None
    print(
        f"snapshot {day.isoformat()}: {len(nodes)} nodes, "
        f"top={top['name'] if top else '-'} "
        f"{((top['trafficUp'] + top['trafficDown']) / 1e9 if top else 0):.3f} GB, "
        f"coverage top={top['coverage'] if top else 0}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
