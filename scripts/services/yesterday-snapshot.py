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
import contextlib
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


def read_only(path):
    return sqlite3.connect(f"file:{path}?mode=ro", uri=True)


def load_clients():
    with contextlib.closing(read_only(KOMARI_DB)) as db:
        return {
            uuid: {"name": name, "hidden": bool(hidden)}
            for uuid, name, hidden in db.execute("SELECT uuid, name, hidden FROM clients")
        }


def load_day_buckets(start_ms, end_ms):
    """{uuid: {metric: {bucket_milli: bytes}}}; nodes without samples keep empty dicts."""
    usage = {}
    with contextlib.closing(read_only(METRICS_DB)) as db:
        series = db.execute(
            "SELECT id, metric_name, entity_id FROM metric_series "
            "WHERE metric_name IN ('traffic.up', 'traffic.down')"
        ).fetchall()
        for series_id, metric, uuid in series:
            usage.setdefault(uuid, {})[metric] = dict(
                db.execute(
                    "SELECT bucket_milli, COALESCE(SUM(sum), 0) FROM metric_rollups "
                    "WHERE series_id = ? AND resolution_id = ? "
                    "AND bucket_milli >= ? AND bucket_milli < ? GROUP BY bucket_milli",
                    (series_id, FIVE_MIN_RESOLUTION_ID, start_ms, end_ms),
                ).fetchall()
            )
    return usage


def node_entry(uuid, client, metrics):
    up, down = metrics.get("traffic.up", {}), metrics.get("traffic.down", {})
    buckets = up.keys() | down.keys()
    return {
        "uuid": uuid,
        "name": client["name"],
        "hidden": client["hidden"],
        "trafficUp": int(round(sum(up.values()))),
        "trafficDown": int(round(sum(down.values()))),
        "sampleBuckets": len(buckets),
        "coverage": round(len(buckets) / EXPECTED_BUCKETS_PER_DAY, 4),
        "hasSamples": len(buckets) > 0,
    }


def total_bytes(node):
    return node["trafficUp"] + node["trafficDown"]


def build_payload(day):
    start = datetime.datetime(day.year, day.month, day.day, tzinfo=CST)
    end = start + datetime.timedelta(days=1)
    clients = load_clients()
    usage = load_day_buckets(int(start.timestamp() * 1000), int(end.timestamp() * 1000))
    # Series of deleted nodes linger in the metrics database; skip them.
    nodes = [
        node_entry(uuid, clients[uuid], metrics)
        for uuid, metrics in usage.items()
        if uuid in clients
    ]
    nodes.sort(key=total_bytes, reverse=True)
    return {
        "version": 1,
        "date": day.isoformat(),
        "generatedAtCst": datetime.datetime.now(CST).strftime("%Y-%m-%d %H:%M:%S"),
        "windowStartCst": start.strftime("%Y-%m-%d %H:%M:%S"),
        "windowEndCst": end.strftime("%Y-%m-%d %H:%M:%S"),
        "method": "sum of 5-minute traffic.up/traffic.down rollups, CST calendar day",
        "nodes": nodes,
    }


def write_json(path, payload):
    with open(path, "w") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)


def main():
    payload = build_payload(parse_args())
    os.makedirs(ARCHIVE_DIR, exist_ok=True)
    write_json(os.path.join(ARCHIVE_DIR, f"{payload['date']}.json"), payload)
    # Write aside then rename, so the panel never serves a half-written file.
    tmp = DIST_JSON + ".tmp"
    write_json(tmp, payload)
    os.replace(tmp, DIST_JSON)

    nodes = payload["nodes"]
    summary = "no nodes"
    if nodes:
        top = nodes[0]
        summary = (
            f"top={top['name']} {total_bytes(top) / 1e9:.3f} GB, coverage top={top['coverage']}"
        )
    print(f"snapshot {payload['date']}: {len(nodes)} nodes, {summary}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
