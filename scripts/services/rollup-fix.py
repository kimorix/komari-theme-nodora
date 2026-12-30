#!/usr/bin/env python3
"""Komari rollup repair: rebuild missing coarse rollups from finer tiers.

The server's FlushCoarse() stopped materializing 5-min and 1-hour rollups
after the metric_store_state was wiped by a retention cleanup on 2026-11-18.
This script backfills them from the tier below:
  5-min (res 2, 300000ms) from 1-min (res 1)
  1-hour (res 3, 3600000ms) from 5-min (res 2)
Digest is left NULL (allowed; only used for percentile sketches).
Idempotent: existing buckets are skipped via INSERT OR IGNORE.
"""
import contextlib
import sqlite3
import time

DB = "/opt/komari/data/metrics.db"
ONE_MINUTE, FIVE_MINUTES, ONE_HOUR = 1, 2, 3  # resolution ids
HOUR_MS = 3_600_000


def missing_buckets(cur, series_id, resolution, bucket_ms, start_ms, end_ms):
    """Bucket starts in [start_ms, end_ms) that the coarse tier does not have yet."""
    existing = {
        row[0]
        for row in cur.execute(
            "SELECT bucket_milli FROM metric_rollups "
            "WHERE series_id=? AND resolution_id=? AND bucket_milli >= ? AND bucket_milli < ?",
            (series_id, resolution, start_ms, end_ms),
        )
    }
    return [b for b in range(start_ms, end_ms, bucket_ms) if b not in existing]


def rebuild_bucket(cur, series_id, src_res, dst_res, bucket, bucket_ms, now_ms):
    """Aggregate one bucket from the finer tier. Returns the number of rows created (0 or 1)."""
    window = (series_id, src_res, bucket, bucket + bucket_ms)
    where = "WHERE series_id=? AND resolution_id=? AND bucket_milli >= ? AND bucket_milli < ?"
    total, count, low, high, squares = cur.execute(
        "SELECT SUM(sum), SUM(count), MIN(min_val), MAX(max_val), SUM(sum_sq) "
        f"FROM metric_rollups {where}",
        window,
    ).fetchone()
    if total is None:
        return 0
    first = cur.execute(
        "SELECT first_val, first_ts_milli, label_id "
        f"FROM metric_rollups {where} ORDER BY bucket_milli ASC LIMIT 1",
        window,
    ).fetchone()
    last = cur.execute(
        "SELECT last_val, last_ts_milli "
        f"FROM metric_rollups {where} ORDER BY bucket_milli DESC LIMIT 1",
        window,
    ).fetchone()
    cur.execute(
        """
        INSERT OR IGNORE INTO metric_rollups
        (series_id, resolution_id, label_id, bucket_milli, count, sum, sum_sq, min_val, max_val,
         first_val, first_ts_milli, last_val, last_ts_milli, digest, created_at_milli)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
        """,
        (series_id, dst_res, first[2], bucket, count, total, squares or 0.0, low, high,
         first[0], first[1], last[0], last[1], now_ms),
    )
    return max(cur.rowcount, 0)


def backfill(cur, src_res, dst_res, bucket_ms, hours_back=3):
    now_ms = int(time.time() * 1000)
    # Only look back a few hours to keep each run fast; older gaps are history.
    start_ms = ((now_ms - hours_back * HOUR_MS) // bucket_ms) * bucket_ms
    end_ms = (now_ms // bucket_ms) * bucket_ms  # last complete bucket
    series_ids = [
        row[0]
        for row in cur.execute(
            "SELECT DISTINCT series_id FROM metric_rollups WHERE resolution_id=?", (src_res,)
        )
    ]
    return sum(
        rebuild_bucket(cur, series_id, src_res, dst_res, bucket, bucket_ms, now_ms)
        for series_id in series_ids
        for bucket in missing_buckets(cur, series_id, dst_res, bucket_ms, start_ms, end_ms)
    )


def main():
    with contextlib.closing(sqlite3.connect(DB, timeout=60)) as conn, conn:
        cur = conn.cursor()
        c5 = backfill(cur, ONE_MINUTE, FIVE_MINUTES, HOUR_MS // 12, hours_back=3)
        c1h = backfill(cur, FIVE_MINUTES, ONE_HOUR, HOUR_MS, hours_back=6)
    print(f"rollup-fix: created {c5} 5-min rows, {c1h} 1-hour rows")


if __name__ == "__main__":
    main()
