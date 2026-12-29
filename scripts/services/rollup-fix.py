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
import sqlite3, time, sys

DB = "/opt/komari/data/metrics.db"

def backfill(cur, src_res, dst_res, bucket_ms, hours_back=3):
    now_ms = int(time.time() * 1000)
    # Only look back a few hours to keep each run fast; older gaps are history.
    start_ms = ((now_ms - hours_back * 3600 * 1000) // bucket_ms) * bucket_ms
    end_ms = (now_ms // bucket_ms) * bucket_ms  # last complete bucket
    cur.execute("SELECT DISTINCT series_id FROM metric_rollups WHERE resolution_id=?", (src_res,))
    series_ids = [r[0] for r in cur.fetchall()]
    created = 0
    for sid in series_ids:
        b = start_ms
        while b < end_ms:
            # skip if dst bucket already exists
            cur.execute(
                "SELECT 1 FROM metric_rollups WHERE series_id=? AND resolution_id=? AND bucket_milli=? LIMIT 1",
                (sid, dst_res, b),
            )
            if cur.fetchone():
                b += bucket_ms
                continue
            cur.execute("""
                SELECT COUNT(*), SUM(sum), SUM(count), MIN(min_val), MAX(max_val), SUM(sum_sq)
                FROM metric_rollups
                WHERE series_id=? AND resolution_id=? AND bucket_milli >= ? AND bucket_milli < ?
            """, (sid, src_res, b, b + bucket_ms))
            cnt, s, c, mn, mx, ssq = cur.fetchone()
            if cnt and cnt > 0 and s is not None:
                cur.execute("""
                    SELECT first_val, first_ts_milli FROM metric_rollups
                    WHERE series_id=? AND resolution_id=? AND bucket_milli >= ? AND bucket_milli < ?
                    ORDER BY bucket_milli ASC LIMIT 1
                """, (sid, src_res, b, b + bucket_ms))
                frow = cur.fetchone()
                cur.execute("""
                    SELECT last_val, last_ts_milli FROM metric_rollups
                    WHERE series_id=? AND resolution_id=? AND bucket_milli >= ? AND bucket_milli < ?
                    ORDER BY bucket_milli DESC LIMIT 1
                """, (sid, src_res, b, b + bucket_ms))
                lrow = cur.fetchone()
                cur.execute("SELECT label_id FROM metric_rollups WHERE series_id=? AND resolution_id=? LIMIT 1", (sid, src_res))
                lab = cur.fetchone()
                label_id = lab[0] if lab else 1
                cur.execute("""
                    INSERT OR IGNORE INTO metric_rollups
                    (series_id, resolution_id, label_id, bucket_milli, count, sum, sum_sq, min_val, max_val, first_val, first_ts_milli, last_val, last_ts_milli, digest, created_at_milli)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
                """, (sid, dst_res, label_id, b, c, s, ssq or 0.0, mn, mx,
                      frow[0], frow[1], lrow[0], lrow[1], now_ms))
                if cur.rowcount:
                    created += 1
            b += bucket_ms
    return created

def main():
    conn = sqlite3.connect(DB, timeout=60)
    cur = conn.cursor()
    c5 = backfill(cur, 1, 2, 300000, hours_back=3)
    c1h = backfill(cur, 2, 3, 3600000, hours_back=6)
    conn.commit()
    conn.close()
    print(f"rollup-fix: created {c5} 5-min rows, {c1h} 1-hour rows")

if __name__ == "__main__":
    main()
