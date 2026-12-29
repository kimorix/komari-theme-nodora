# Server-side helper scripts

These scripts run on the same host as the Komari panel and feed data to the
Nodora theme. They are **not** part of the theme package; install them
manually on the panel host.

| Script | Runs | Purpose |
| --- | --- | --- |
| `fleet-vnstat-total.py` | every 5 min | Pulls each node's vnstat total over SSH, adds the install-time offset from `vnstat-offsets.json`, writes `/opt/komari/fleet-traffic-total.json` (true cumulative traffic, reboot-proof). Nodes without a vnstat pull fall back to the Komari counter. |
| `traffic-baseline.py` | every 5 min | Snapshots monthly traffic baselines into the Nodora theme config (`trafficBaselines`) on each node's reset day. |
| `rollup-fix.py` | every 5 min | Rebuilds missing coarse metric rollups from finer tiers in the Komari metrics DB. |
| `traffic-sweep.py` | hourly | Sweeps spurious traffic-gauge rollups from the metrics DB. |
| `yesterday-snapshot.py` | daily | Snapshots one calendar day of per-node traffic into `yesterday-top.json` in the theme `dist/` for the yesterday strip. |
| `yesterday-ensure.py` | every 15 min | Restores `yesterday-top.json` from archive after a theme update wipes `dist/`. |

## Configuration

`fleet-vnstat-total.py` reads node hosts, SSH ports and the SSH key path from
`config.json`:

```bash
cp config.example.json config.json   # then fill in real values
```

`config.json` and `vnstat-offsets.json` are git-ignored — never commit real IPs, ports or UUIDs.
The script looks for it next to itself, then `/opt/komari/config.json`,
or wherever `NODORA_SERVICES_CONFIG` points.

`vnstat-offsets.example.json` is the template for
`/opt/komari/vnstat-offsets.json` (per-node install-time offsets).

### `traffic-sweep.py` options

The timer runs it without arguments. To check before deleting anything:

```bash
traffic-sweep.py --dry-run                      # count bad rows, change nothing
traffic-sweep.py --db /path/copy.db             # another database
traffic-sweep.py --threshold 4e9                # bytes per sample; default 2e9
```

Only rows strictly above the threshold are removed, in one transaction. A
missing database or a failed delete exits non-zero and changes nothing.
Tests use in-memory databases only: `python3 -m unittest discover -s tests/scripts`.

## Install

```bash
install -m 755 fleet-vnstat-total.py traffic-baseline.py rollup-fix.py \
  yesterday-snapshot.py yesterday-ensure.py /opt/komari/
install -m 755 traffic-sweep.py /usr/local/bin/
cp config.json /opt/komari/config.json
cp systemd/*.service systemd/*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now fleet-vnstat-total.timer traffic-baseline.timer \
  rollup-fix.timer traffic-sweep.timer yesterday-snapshot.timer \
  yesterday-ensure.timer
```

Unit templates live in `systemd/`. Note `yesterday-snapshot.timer` times are
UTC (host timezone); adjust if your host runs another timezone.

## Keeping repo and server in sync

The copies in this repo are sanitized: real IPs, ports and UUIDs
live only in the server's `config.json`, not in the code. When you
change a script on the server, port the change back here **without** pasting
real values in; when you deploy from here, never overwrite the server's
`config.json` or `vnstat-offsets.json` with the examples.
