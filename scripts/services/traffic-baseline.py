#!/usr/bin/env python3
"""Traffic baseline snapshots for the Nodora theme.

The theme shows period usage as (current cumulative - baseline at period
start). The agent only reports ever-growing counters (network.totalUp /
totalDown), so a baseline must be snapshotted on every reset day and kept
in the theme config (trafficBaselines, keyed by node UUID).

Caliber (1.8.962): the baseline MUST be in the same caliber as the
cumulative the theme reads. vnstat nodes (source == "vnstat" in
/opt/komari/fleet-traffic-total.json) are snapshotted from the vnstat
cumulative in that file (vnstat + install-time offset); counter-only nodes
(source == "komari") have no vnstat and keep being snapshotted from the
agent counters in metrics.db. If the fleet JSON cannot be read, abort the
whole run instead of planting agent-caliber baselines for vnstat nodes;
the 5-minute timer retries.

Runs every 5 minutes via traffic-baseline.timer. On each run, for each node:
- No baseline yet and today IS the reset day -> snapshot now (period just
  started, current cumulative is the baseline).
- Baseline exists but its periodStart is not the current period -> the
  period rolled over, snapshot a new baseline.
- Baseline exists and the current cumulative is BELOW it (machine rebooted
  mid-period, counter wrapped) -> re-baseline to the current value so the
  period usage restarts from zero instead of clamping at zero forever.
- Otherwise: leave the baseline alone. Never invent a mid-period baseline
  from partial data; a missing baseline makes the theme fall back to the
  cumulative counters (current behaviour) instead of showing a wrong number.
"""
import json
import os
import sqlite3
import subprocess
import sys
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

KOMARI_DB = "/opt/komari/data/komari.db"
METRICS_DB = "/opt/komari/data/metrics.db"
FLEET_JSON = "/opt/komari/fleet-traffic-total.json"
OFFSETS_FILE = "/opt/komari/vnstat-offsets.json"
THEME_SHORT = "Nodora"
CST = ZoneInfo("Asia/Shanghai")
LOG = "/var/log/traffic-baseline.log"


def load_vnstat_totals():
    """vnstat cumulative per node: {uuid: (up_bytes, down_bytes)}.

    Only nodes with source == "vnstat" in the fleet JSON. Returns None if
    the file cannot be read or parsed (caller aborts the run).
    """
    try:
        with open(FLEET_JSON) as f:
            data = json.load(f)
        nodes = data.get("nodes") or {}
        totals = {}
        for uuid, node in nodes.items():
            if not isinstance(node, dict) or node.get("source") != "vnstat":
                continue
            up, down = node.get("up"), node.get("down")
            if isinstance(up, (int, float)) and isinstance(down, (int, float)):
                totals[uuid] = (int(up), int(down))
        # 汇总里一个 vnstat 节点都没有 = 文件坏了，按读不到处理。
        return totals or None
    except (OSError, ValueError):
        return None


def log(msg):
    line = f"{datetime.now(CST).strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    print(line, flush=True)
    try:
        with open(LOG, "a") as f:
            f.write(line + "\n")
    except OSError:
        pass


def reset_day_for(expired_at, override):
    """Reset day of month: theme override wins, else the expiry day."""
    if isinstance(override, int) and 1 <= override <= 31:
        return override
    if not expired_at:
        return None
    try:
        # expired_at is ISO ("2027-10-15 00:00:00+00:00") or a unix ts.
        text = str(expired_at).strip()
        if text.replace(".", "", 1).isdigit():
            dt = datetime.fromtimestamp(float(text), tz=CST)
        else:
            dt = datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(CST)
        return dt.day if 1 <= dt.day <= 31 else None
    except (ValueError, OverflowError):
        return None


def monthly_reset_date(year, month, day):
    """Clamp to month end (reset day 31 in Feb -> Feb 28/29), like the theme."""
    if month == 12:
        next_first = datetime(year + 1, 1, 1)
    else:
        next_first = datetime(year, month + 1, 1)
    last_day = (next_first - timedelta(days=1)).day
    return datetime(year, month, min(day, last_day)).date()


def current_period_start(reset_day, now):
    """Start date (YYYY-MM-DD, CST) of the current billing period."""
    if not isinstance(reset_day, int) or not 1 <= reset_day <= 31:
        return None
    today = now.date()
    candidate = monthly_reset_date(today.year, today.month, reset_day)
    if candidate.day > today.day:
        prev_month = today.month - 1 or 12
        prev_year = today.year - 1 if today.month == 1 else today.year
        start = monthly_reset_date(prev_year, prev_month, reset_day)
    else:
        start = candidate
    return start.isoformat()


def main():
    now = datetime.now(CST)
    today = now.date().isoformat()
    k = sqlite3.connect(f"file:{KOMARI_DB}?mode=ro", uri=True, timeout=10)
    clients = k.execute("select uuid, name, expired_at from clients").fetchall()
    row = k.execute(
        "select data from theme_configurations where short=?", (THEME_SHORT,)
    ).fetchone()
    k.close()
    if row is None:
        log("no Nodora theme configuration row, nothing to do")
        return 0
    try:
        cfg = json.loads(row[0])
    except json.JSONDecodeError:
        log("theme configuration is not valid JSON, aborting")
        return 1
    reset_days = cfg.get("trafficResetDays") or {}
    if not isinstance(reset_days, dict):
        reset_days = {}
    baselines = cfg.get("trafficBaselines") or {}
    if not isinstance(baselines, dict):
        baselines = {}

    m = sqlite3.connect(f"file:{METRICS_DB}?mode=ro", uri=True, timeout=10)
    totals = {}
    for entity_id, metric_name, last_val in m.execute(
        """
        select s.entity_id, s.metric_name, r.last_val
        from metric_series s
        join metric_rollups r on r.series_id = s.id
        where s.metric_name in ('net.total.up','net.total.down')
          and r.resolution_id = (select id from metric_resolutions where resolution_milli=60000)
          and r.bucket_milli = (
            select max(bucket_milli) from metric_rollups r2
            where r2.series_id = s.id and r2.resolution_id = r.resolution_id)
        """
    ):
        totals.setdefault(entity_id, {})[metric_name] = last_val
    m.close()

    # vnstat 口径优先：汇总读不到就整轮 abort，绝不给 vnstat 机器种
    # agent 口径的基线（下次 5 分钟定时重试）。
    vnstat_totals = load_vnstat_totals()
    try:
        with open(OFFSETS_FILE) as f:
            vnstat_nodes = set((json.load(f).get("offsets") or {}).keys())
    except (OSError, ValueError):
        vnstat_nodes = set()
    if vnstat_totals is None:
        log(f"cannot read {FLEET_JSON}, aborting (no baselines written)")
        return 1

    changed = []
    for uuid, name, expired_at in clients:
        reset_day = reset_day_for(expired_at, reset_days.get(uuid))
        if reset_day is None:
            continue
        period_start = current_period_start(reset_day, now)
        if period_start is None:
            continue
        if uuid in vnstat_totals:
            cur_up, cur_down = vnstat_totals[uuid]
            source = "vnstat"
        elif uuid in vnstat_nodes:
            # vnstat machine whose pull failed this round (e.g. rebooting):
            # agent counter is a different caliber, never baseline from it.
            continue
        else:
            cur = totals.get(uuid)
            if not cur or "net.total.up" not in cur or "net.total.down" not in cur:
                continue
            cur_up, cur_down = int(cur["net.total.up"]), int(cur["net.total.down"])
            source = "komari"
        baseline = baselines.get(uuid)
        if baseline is None:
            # Only auto-create on the reset day itself; mid-period a missing
            # baseline must stay missing (theme falls back to cumulative).
            if period_start == today:
                baselines[uuid] = {
                    "resetDay": reset_day,
                    "periodStart": period_start,
                    "baselineUp": cur_up,
                    "baselineDown": cur_down,
                    "baselineAt": now.isoformat(),
                }
                changed.append(f"{name}: seeded baseline on reset day ({source})")
            continue
        if not isinstance(baseline, dict):
            continue
        if baseline.get("periodStart") != period_start:
            baselines[uuid] = {
                "resetDay": reset_day,
                "periodStart": period_start,
                "baselineUp": cur_up,
                "baselineDown": cur_down,
                "baselineAt": now.isoformat(),
            }
            changed.append(f"{name}: period rolled to {period_start}, re-baselined ({source})")
        elif cur_up < int(baseline.get("baselineUp", 0)) or cur_down < int(
            baseline.get("baselineDown", 0)
        ):
            # Counter wrapped (reboot); re-baseline so usage restarts from 0.
            baselines[uuid] = {
                "resetDay": reset_day,
                "periodStart": period_start,
                "baselineUp": cur_up,
                "baselineDown": cur_down,
                "baselineAt": now.isoformat(),
            }
            changed.append(f"{name}: counter wrapped, re-baselined ({source})")

    if not changed:
        return 0
    # Back up the theme config row, then write back.
    backup = f"/opt/komari/data/theme-config-backup-{now.strftime('%Y%m%d%H%M%S')}.json"
    with open(backup, "w") as f:
        json.dump(cfg, f)
    cfg["trafficBaselines"] = baselines
    w = sqlite3.connect(KOMARI_DB, timeout=15)
    w.execute(
        "update theme_configurations set data=? where short=?",
        (json.dumps(cfg, ensure_ascii=False), THEME_SHORT),
    )
    w.commit()
    w.close()
    for c in changed:
        log(c)
    log(f"wrote {len(changed)} baseline(s), backup {backup}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
