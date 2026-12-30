#!/usr/bin/env python3
"""Traffic baseline snapshots for the Nodora theme.

The theme shows period usage as (current cumulative - baseline at period
start). The agent only reports ever-growing counters (network.totalUp /
totalDown), so a baseline must be snapshotted on every reset day and kept
in the theme config (trafficBaselines, keyed by node UUID).

Caliber: the baseline MUST be in the same caliber as the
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
import contextlib
import json
import sqlite3
import sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

KOMARI_DB = "/opt/komari/data/komari.db"
METRICS_DB = "/opt/komari/data/metrics.db"
FLEET_JSON = "/opt/komari/fleet-traffic-total.json"
OFFSETS_FILE = "/opt/komari/vnstat-offsets.json"
THEME_SHORT = "Nodora"
BACKUP_DIR = "/opt/komari/data"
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


def read_only(path):
    return sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=10)


def dict_or_empty(value):
    return value if isinstance(value, dict) else {}


def load_panel():
    """(clients, raw theme config or None) from the panel database."""
    with contextlib.closing(read_only(KOMARI_DB)) as db:
        clients = db.execute("select uuid, name, expired_at from clients").fetchall()
        row = db.execute(
            "select data from theme_configurations where short=?", (THEME_SHORT,)
        ).fetchone()
    return clients, row and row[0]


def load_agent_totals():
    """Latest agent counters per node: {uuid: (up, down)}; nodes missing either are left out."""
    counters = {}
    with contextlib.closing(read_only(METRICS_DB)) as db:
        for entity_id, metric_name, last_val in db.execute(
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
            counters.setdefault(entity_id, {})[metric_name] = last_val
    return {
        uuid: (int(values["net.total.up"]), int(values["net.total.down"]))
        for uuid, values in counters.items()
        if "net.total.up" in values and "net.total.down" in values
    }


def load_vnstat_nodes():
    """UUIDs known to run vnstat, including those whose pull failed this round."""
    try:
        with open(OFFSETS_FILE) as f:
            return set((json.load(f).get("offsets") or {}).keys())
    except (OSError, ValueError):
        return set()


def current_totals(vnstat_totals):
    """{uuid: (up, down, source)} in the caliber the theme reads.

    A vnstat machine whose pull failed this round (e.g. rebooting) is left out:
    its agent counter is a different caliber, never baseline from it.
    """
    vnstat_nodes = load_vnstat_nodes()
    totals = {
        uuid: (up, down, "komari")
        for uuid, (up, down) in load_agent_totals().items()
        if uuid not in vnstat_nodes
    }
    totals.update({uuid: (up, down, "vnstat") for uuid, (up, down) in vnstat_totals.items()})
    return totals


def rebaseline_reason(baseline, period_start, today, up, down):
    """Why a new baseline is needed now, or None to leave the node alone."""
    if baseline is None:
        # Only auto-create on the reset day itself; mid-period a missing
        # baseline must stay missing (theme falls back to cumulative).
        return "seeded baseline on reset day" if period_start == today else None
    if not isinstance(baseline, dict):
        return None
    if baseline.get("periodStart") != period_start:
        return f"period rolled to {period_start}, re-baselined"
    if up < int(baseline.get("baselineUp", 0)) or down < int(baseline.get("baselineDown", 0)):
        # Counter wrapped (reboot); re-baseline so usage restarts from 0.
        return "counter wrapped, re-baselined"
    return None


def plan_updates(clients, config, totals, now):
    """({uuid: new baseline}, [log lines]) for the nodes that need one."""
    reset_days = dict_or_empty(config.get("trafficResetDays"))
    baselines = dict_or_empty(config.get("trafficBaselines"))
    today = now.date().isoformat()
    updates, messages = {}, []
    for uuid, name, expired_at in clients:
        reset_day = reset_day_for(expired_at, reset_days.get(uuid))
        period_start = current_period_start(reset_day, now)
        if period_start is None or uuid not in totals:
            continue
        up, down, source = totals[uuid]
        reason = rebaseline_reason(baselines.get(uuid), period_start, today, up, down)
        if reason is None:
            continue
        updates[uuid] = {
            "resetDay": reset_day,
            "periodStart": period_start,
            "baselineUp": up,
            "baselineDown": down,
            "baselineAt": now.isoformat(),
        }
        messages.append(f"{name}: {reason} ({source})")
    return updates, messages


def save_baselines(updates, now):
    """Back up the config row, then merge the new baselines into it.

    The row is re-read inside the write transaction, so settings saved from the
    panel while this run was collecting data are not overwritten.
    """
    backup = f"{BACKUP_DIR}/theme-config-backup-{now.strftime('%Y%m%d%H%M%S')}.json"
    with contextlib.closing(sqlite3.connect(KOMARI_DB, timeout=15)) as db, db:
        db.execute("begin immediate")
        (raw,) = db.execute(
            "select data from theme_configurations where short=?", (THEME_SHORT,)
        ).fetchone()
        with open(backup, "w") as f:
            f.write(raw)
        config = json.loads(raw)
        config["trafficBaselines"] = {**dict_or_empty(config.get("trafficBaselines")), **updates}
        db.execute(
            "update theme_configurations set data=? where short=?",
            (json.dumps(config, ensure_ascii=False), THEME_SHORT),
        )
    return backup


def main():
    now = datetime.now(CST)
    clients, raw_config = load_panel()
    if raw_config is None:
        log("no Nodora theme configuration row, nothing to do")
        return 0
    try:
        config = json.loads(raw_config)
    except json.JSONDecodeError:
        log("theme configuration is not valid JSON, aborting")
        return 1
    # vnstat 口径优先：汇总读不到就整轮 abort，绝不给 vnstat 机器种
    # agent 口径的基线（下次 5 分钟定时重试）。
    vnstat_totals = load_vnstat_totals()
    if vnstat_totals is None:
        log(f"cannot read {FLEET_JSON}, aborting (no baselines written)")
        return 1
    updates, messages = plan_updates(clients, config, current_totals(vnstat_totals), now)
    if not updates:
        return 0
    backup = save_baselines(updates, now)
    for message in messages:
        log(message)
    log(f"wrote {len(messages)} baseline(s), backup {backup}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
