#!/usr/bin/env python3
"""Fleet true-cumulative traffic total from vnstat + offsets.

Nodes without a vnstat pull (or whose pull fails) fall back to the Komari
net.total counter from metrics.db. Node list, hosts and SSH key come from
config.json (see config.example.json).
- Output: /opt/komari/fleet-traffic-total.json
"""
import json
import sqlite3
import subprocess
import sys
from datetime import datetime, timezone


import os as _os
def _load_config():
    _here = _os.path.dirname(_os.path.abspath(__file__))
    for _p in (_os.environ.get("NODORA_SERVICES_CONFIG"),
               _os.path.join(_here, "config.json"),
               "/opt/komari/config.json"):
        if _p and _os.path.exists(_p):
            with open(_p) as _f:
                return json.load(_f)
    raise SystemExit("config.json not found: copy config.example.json to config.json next to this script and fill it in")
CONFIG = _load_config()
KEY = CONFIG["ssh_key"]
OFFSETS_FILE = "/opt/komari/vnstat-offsets.json"
METRICS_DB = "/opt/komari/data/metrics.db"
OUT_FILE = "/opt/komari/fleet-traffic-total.json"
SSH_TIMEOUT = 20

# uuid -> (name, host, port); host None = local machine
NODES = {u: (n["name"], n.get("host"), n.get("port"))
         for u, n in CONFIG["vnstat_nodes"].items()}
# nodes that use the Komari counter directly (no vnstat pull)
KOMARI_NODES = CONFIG.get("komari_nodes", {})


def vnstat_up_down(host, port):
    """Return (up_bytes, down_bytes) from vnstat --json, or None on failure.
    vnstat tx = upload = up; rx = download = down."""
    try:
        if host is None:
            proc = subprocess.run(["vnstat", "--json"],
                                  capture_output=True, timeout=SSH_TIMEOUT)
        else:
            cmd = ["ssh", "-i", KEY, "-p", str(port),
                   "-o", "ConnectTimeout=10", "-o", "StrictHostKeyChecking=accept-new",
                   "root@%s" % host, "vnstat --json"]
            proc = subprocess.run(cmd, capture_output=True, timeout=SSH_TIMEOUT)
        if proc.returncode != 0:
            return None
        data = json.loads(proc.stdout.decode())
        ifaces = data.get("interfaces", [])
        if not ifaces:
            return None
        iface = next((i for i in ifaces if i.get("name") == "eth0"), ifaces[0])
        tot = iface.get("traffic", {}).get("total", {})
        return (int(tot.get("tx", 0)), int(tot.get("rx", 0)))
    except Exception as e:
        print("vnstat failed for %s: %s" % (host, e), file=sys.stderr)
        return None


def komari_totals():
    """Return {uuid: (up, down)} from metrics.db latest 60s bucket."""
    con = sqlite3.connect("file:%s?mode=ro" % METRICS_DB, uri=True)
    q = """
    SELECT s.entity_id, s.metric_name, r.last_val
    FROM metric_series s JOIN metric_rollups r ON r.series_id = s.id
    WHERE s.metric_name IN ('net.total.up','net.total.down')
      AND r.resolution_id = 1
      AND r.bucket_milli = (
        SELECT MAX(r2.bucket_milli) FROM metric_rollups r2
        WHERE r2.series_id = s.id AND r2.resolution_id = 1)
    """
    out = {}
    for eid, name, val in con.execute(q).fetchall():
        out.setdefault(eid, {})[name] = val
    con.close()
    res = {}
    for eid, d in out.items():
        res[eid] = (int(d.get("net.total.up", 0)), int(d.get("net.total.down", 0)))
    return res


def main():
    with open(OFFSETS_FILE) as f:
        offsets = json.load(f)["offsets"]
    komari = komari_totals()
    try:
        with open(OUT_FILE) as f:
            prev_nodes = json.load(f).get("nodes") or {}
    except (OSError, ValueError):
        prev_nodes = {}
    nodes = {}
    fleet_up = fleet_down = 0
    for uuid, (name, host, port) in NODES.items():
        off = offsets.get(uuid, {"up": 0, "down": 0})
        v = vnstat_up_down(host, port)
        if v is None and isinstance(prev_nodes.get(uuid), dict) and prev_nodes[uuid].get("source") == "vnstat":
            # Pull failed (e.g. rebooting): keep last vnstat caliber value
            # instead of dropping to the agent counter (different caliber).
            nodes[uuid] = prev_nodes[uuid]
        elif v is None:
            k = komari.get(uuid, (0, 0))
            nodes[uuid] = {"name": name, "source": "komari_fallback",
                           "up": k[0], "down": k[1], "total": k[0] + k[1]}
        else:
            up = v[0] + int(off["up"])
            down = v[1] + int(off["down"])
            nodes[uuid] = {"name": name, "source": "vnstat",
                           "up": up, "down": down, "total": up + down,
                           "vnstat_up": v[0], "vnstat_down": v[1],
                           "offset_up": int(off["up"]), "offset_down": int(off["down"])}
        fleet_up += nodes[uuid]["up"]
        fleet_down += nodes[uuid]["down"]
    for uuid, name in KOMARI_NODES.items():
        k = komari.get(uuid, (0, 0))
        nodes[uuid] = {"name": name, "source": "komari",
                       "up": k[0], "down": k[1], "total": k[0] + k[1]}
        fleet_up += k[0]
        fleet_down += k[1]
    gib = 1024 ** 3
    result = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "fleet": {"up": fleet_up, "down": fleet_down, "total": fleet_up + fleet_down,
                  "up_gib": round(fleet_up / gib, 2),
                  "down_gib": round(fleet_down / gib, 2),
                  "total_gib": round((fleet_up + fleet_down) / gib, 2)},
        "nodes": nodes,
    }
    with open(OUT_FILE, "w") as f:
        json.dump(result, f, indent=1)
    print("fleet total: %.2f GiB (up %.2f, down %.2f)" % (
        result["fleet"]["total_gib"], result["fleet"]["up_gib"], result["fleet"]["down_gib"]))
    for uuid, n in nodes.items():
        print("  %s: %.2f GiB (%s)" % (n["name"], n["total"] / gib, n["source"]))


if __name__ == "__main__":
    main()
