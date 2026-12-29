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
"""
import sqlite3
import sys

DB = "/opt/komari/data/metrics.db"
THRESHOLD = 2e9  # bytes; single-sample traffic above this is the cumulative counter

db = sqlite3.connect(DB, timeout=30)
db.execute("PRAGMA busy_timeout = 30000")
cur = db.cursor()
cur.execute("SELECT id FROM metric_series WHERE metric_name IN ('traffic.down','traffic.up')")
sids = [r[0] for r in cur.fetchall()]
if not sids:
    print("no traffic series")
    sys.exit(0)
ph = ",".join(["?"] * len(sids))
cur.execute(
    f"DELETE FROM metric_rollups WHERE series_id IN ({ph}) AND max_val > ?",
    (*sids, THRESHOLD),
)
n = cur.rowcount
db.commit()
db.close()
print(f"swept {n} bad traffic rollup rows")
