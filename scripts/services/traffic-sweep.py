#!/usr/bin/env python3
"""Sweep spurious traffic-gauge rollups from Komari metrics.db.

Root cause: the traffic.down/up gauge occasionally records the full
cumulative net.total counter as one interval's traffic (agent loses its
baseline on restart, delta computed from 0). The panel sums these gauges,
so one bad bucket inflates the whole day by tens of GB.

This deletes only rollup rows where the traffic gauge max exceeds 2 GB in
a single sample. A sample covers ~3.5s; even at the 1 Gbps line rate that
is at most ~0.44 GB, so 2 GB leaves ~5x headroom and can never be real
usage -- not even a full-speed download, let alone video (4K is
~0.19 GB/min). The bad values are the cumulative counters recorded when
the agent reconnects or restarts (delta computed from 0); the counter can
be small -- a real node was only 7.7 GB, so bad samples were
7.21 GB each and a 10 GB threshold missed them. net.total counters and all
other metrics are untouched. Safe to run while Komari is live (busy timeout
+ single quick transaction).

Run without arguments (as the systemd timer does) to sweep; add --dry-run
to list what would be deleted without touching the database.
"""
import argparse
import math
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

DEFAULT_DB = "/opt/komari/data/metrics.db"
DEFAULT_THRESHOLD_BYTES = 2e9  # single-sample traffic above this is the cumulative counter
BUSY_TIMEOUT_MS = 30_000
TRAFFIC_METRICS = ("traffic.down", "traffic.up")


def find_traffic_series(db):
    """Return the ids of every traffic gauge series."""
    marks = ",".join("?" * len(TRAFFIC_METRICS))
    rows = db.execute(
        f"SELECT id FROM metric_series WHERE metric_name IN ({marks})", TRAFFIC_METRICS
    )
    return [row[0] for row in rows]


def bad_rollup_filter(series_ids, threshold):
    """Build the WHERE clause shared by preview and delete, so both match the same rows."""
    marks = ",".join("?" * len(series_ids))
    return f"series_id IN ({marks}) AND max_val > ?", (*series_ids, threshold)


def count_bad_rollups(db, series_ids, threshold):
    where, params = bad_rollup_filter(series_ids, threshold)
    return db.execute(f"SELECT COUNT(*) FROM metric_rollups WHERE {where}", params).fetchone()[0]


def delete_bad_rollups(db, series_ids, threshold):
    """Delete the bad rows in one transaction; any error rolls everything back."""
    where, params = bad_rollup_filter(series_ids, threshold)
    with db:
        return db.execute(f"DELETE FROM metric_rollups WHERE {where}", params).rowcount


def sweep(db, threshold=DEFAULT_THRESHOLD_BYTES, dry_run=False):
    """Sweep one database and return the summary line to print."""
    series_ids = find_traffic_series(db)
    if not series_ids:
        return "no traffic series"
    if dry_run:
        count = count_bad_rollups(db, series_ids, threshold)
        return f"dry run: {count} bad traffic rollup rows would be swept"
    return f"swept {delete_bad_rollups(db, series_ids, threshold)} bad traffic rollup rows"


def open_database(path):
    """Open an existing database; never let sqlite create an empty one for a mistyped path."""
    db_path = Path(path)
    if not db_path.is_file():
        raise FileNotFoundError(f"metrics database not found: {db_path}")
    db = sqlite3.connect(db_path, timeout=BUSY_TIMEOUT_MS / 1000)
    db.execute(f"PRAGMA busy_timeout = {BUSY_TIMEOUT_MS}")
    return db


def positive_bytes(text):
    value = float(text)
    if not math.isfinite(value) or value <= 0:
        raise argparse.ArgumentTypeError("threshold must be a positive number of bytes")
    return value


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description="Sweep spurious traffic-gauge rollups.")
    parser.add_argument("--db", default=DEFAULT_DB, help=f"metrics database (default: {DEFAULT_DB})")
    parser.add_argument(
        "--threshold",
        type=positive_bytes,
        default=DEFAULT_THRESHOLD_BYTES,
        help="bytes in one sample above which a rollup is bad (default: 2e9)",
    )
    parser.add_argument("--dry-run", action="store_true", help="count bad rows without deleting")
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    try:
        with closing(open_database(args.db)) as db:
            print(sweep(db, args.threshold, args.dry_run))
    except (OSError, sqlite3.Error) as error:
        print(f"traffic sweep failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
