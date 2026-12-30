<div align="center">

[简体中文](README.md) | English

# Komari-Theme-Nodora

**A modern theme for the [Komari](https://github.com/komari-monitor/komari) server monitoring panel**

Calm light / dark UI · multi-view node overview · traffic and uptime insights · consistent on desktop and mobile

[Latest Release](https://github.com/kimorix/komari-theme-nodora/releases/latest) · [MIT License](LICENSE) · [Komari ≥ 1.6](https://github.com/komari-monitor/komari) · [React 19](https://react.dev/) · [Vite 8](https://vite.dev/) · [TypeScript 5](https://www.typescriptlang.org/)

<img src="docs/images/theme-preview.png" alt="Komari-Theme-Nodora home preview" width="92%">

</div>

> The theme UI itself is in Simplified Chinese. This page is an English guide to installing and configuring it.

## Contents

- [Features](#features)
- [Charts, rankings and motion](#charts-rankings-and-motion)
- [Screenshots](#screenshots)
- [Installation](#installation)
- [Theme settings](#theme-settings)
- [Local development](#local-development)
- [Release process](#release-process)
- [Feedback](#feedback)
- [License](#license)

## Features

### Overview and filtering

- **Overview board**: a ring shows whether each node is healthy, alerting or offline, next to the last hour of upload and download, average CPU, memory, disk, total traffic and connections. Click a ring segment to see which node it is, a status count to see only those nodes, or total traffic for details.
- **Alerts**: only nodes that need attention, and the card says why: CPU averaging 80% over 5 minutes, memory or disk at 90%, or two or more routes that have all been almost unreachable for 10 minutes. Ordinary packet loss is shown with the routes on the card and does not count as an alert.
- **Linked traffic charts** help you trace a spike in total traffic to individual nodes. [See how to compare samples](#charts-rankings-and-motion).
- **Alerts at a glance**: when nodes are offline, close to or over their traffic quota, or about to expire, the bell in the top bar gets a red dot. Tap it for a list that links straight to each node. It stays hidden when there is nothing to report.
- **Search and filters**: search by name, tag, group or region (<kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>K</kbd> or <kbd>/</kbd> to focus), and show only healthy, alerting or offline nodes. Filters live in the URL, so they survive refreshes, sharing and coming back from a detail page.
- **Five views**: large cards, compact cards, mini cards, list and split view (list on the left, summary on the right); split view is desktop only. Sort by name, live speed, total traffic, price and more.

### Node insights

- **24-hour uptime**: a badge on each card shows uptime and packet loss and expands into a 48-slot timeline (30 minutes per slot) with uptime, loss, peak latency and offline state per slot.
- **Traffic statistics**: today's and yesterday's upload/download with a day-over-day comparison, today's peak rate and when it happened, and a dedicated traffic page with totals and per-node details.
- **China carrier latency and return routes**: latency and loss bars for China Telecom, Unicom and Mobile. Return routes (such as CN2 GIA, 9929, CMIN2) are colour-coded by tier and detected from node tags or public remarks, or set manually in the theme settings.
- **Offline awareness**: offline cards show how long the node has been down and when it last reported; metrics keep their last known values, greyed out.
- **Node detail page**: searchable node list, single-node board, info card, and load, ping (coloured per route, with loss marked) and IP charts. Tabs and time range are kept in the URL; <kbd>J</kbd> / <kbd>K</kbd> jump to the previous / next node. On phones, one card covers resources, traffic, latency and billing, with previous / next and a node picker at the bottom.
- **IP profile**: the "IP 画像" chip on the summary card opens an inspector (a bottom sheet on phones) with native / broadcast type, ASN and operator, announced prefix, RIR and registered country, multi-source geolocation and a sampled PTR scan of the /24; switch between IPv4 and IPv6. It only uses free, key-less public sources (RIPEstat, ipinfo, ipwho.is, ipapi.co, Cloudflare DNS), queries only when opened and caches locally for 24 hours; the entry is hidden when no IP is available and can be turned off in theme settings. The V4 / V6 badges on the home page link straight to it.

- **Streaming unlock** (optional): GitHub Actions periodically asks each node to run the check itself, and the result appears in the IP profile. Setup guide (Chinese): [docs/stream-check.md](docs/stream-check.md).

### Look and feel

- **Appearance** defaults to dark mode and remembers your choice. Switch to light mode in the header. Administrators can customise metric colours and adjust the dark background shade.
- **Mobile controls**: switch between large, compact, mini and list views right above the nodes. Tap the current view again to pick a card style (classic, clean or data) and apply it to every view if you like. When groups are shown, both choices sit behind a single icon. Region and sorting live in the “筛选与排序” (Filters and sorting) drawer.
- **Data updates** use batched requests and caching. Polling pauses while the page is hidden.

## Charts, rankings and motion

**Find the source of a traffic spike.** Hover over a peak in the overview chart or tap it on a phone. Classic cards show the upload and download rates for that minute. A dash means the node has history but no sample for the selected minute. Live charts without timestamps stay independent. Move the pointer away or tap outside to return to live readings.

| Action | How to use it |
| --- | --- |
| Inspect samples | Focus a large traffic chart. Use ← and → to step through samples, Home and End to jump to either end, and Esc to return to live readings. |
| Check the busiest nodes | Hover over or tap “实时最忙” in the header, or above the filters on a phone. The top three online nodes are ranked by combined upload and download speed. Rates refresh immediately, while the order changes only after it stabilises. |
| Compare daily totals | Open “昨日最多” to see which nodes used the most traffic yesterday and today. On phones, use the same panel as the live ranking. If yesterday’s data is missing, the entry shows “今日最多” (today’s leader). |
| Locate the leader on a phone | Close the ranking. If the leader’s name is visible on a classic card, a light trail points to it without scrolling the page. |
| Inspect a node | Select its name to open details. On desktop, hover over a latency bar or focus the chart and use the arrow keys to inspect latency and packet loss. |

On first load, the status ring lights up and the traffic lines draw across the charts. When you change the view or style, supported browsers morph each card from its old position to the new one, and quick taps pick up from the latest choice. They also expand a node into its detail view and reveal the new colour scheme diagonally. Light mode spreads from the upper right to the lower left. Dark mode travels in the opposite direction. Enable **Reduce Motion** in your system settings to skip these effects. Navigation and theme switching also work without the View Transition API.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/readme-home-light.png" alt="Home · light"></td>
    <td width="50%"><img src="docs/images/theme-preview.png" alt="Home · dark"></td>
  </tr>
  <tr>
    <td align="center">Home · light</td>
    <td align="center">Home · dark</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/readme-list.png" alt="List view"></td>
    <td width="50%"><img src="docs/images/readme-detail.png" alt="Node detail"></td>
  </tr>
  <tr>
    <td align="center">List view</td>
    <td align="center">Node detail</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/readme-mobile.png" alt="Mobile home" width="30%">
  &nbsp;&nbsp;
  <img src="docs/images/readme-mobile-drawer.png" alt="Mobile card style switch" width="30%">
  &nbsp;&nbsp;
  <img src="docs/images/readme-mobile-detail.png" alt="Mobile node detail" width="30%">
</p>
<p align="center">Mobile home · card style switch · node detail</p>

## Installation

**Requirement**: Komari 1.6 or later.

1. Download the latest `Komari-Theme-Nodora-vX.Y.Z.zip` from [Releases](https://github.com/kimorix/komari-theme-nodora/releases/latest).
2. Sign in to the Komari admin panel, open **Settings → Themes** and upload the ZIP.
3. Select **Nodora**, enable it and reload the home page.

To upgrade, upload the new ZIP over the old one. Theme settings are kept.

> **About the V4 / V6 badges**: by default Komari does not send node IPs to visitors. If you want visitors to see the IPv4 / IPv6 badges, enable the option that sends IP addresses to guests (`send_ip_addr_to_guest`) in Komari's site settings.

## Theme settings

Sign in as an administrator and open "主题设置" (Theme settings) from the top-right menu on the home page. Metric colours and dark background depth are under "卡片配色" (Card colours) in the same menu.

| Section | What it covers |
| --- | --- |
| 外观 (Appearance) | Light and dark, default view on desktop and mobile, card style per view, whether visitors may choose their own, card preview |
| 首页 (Home) | Overview board, group and region filters, hiding the admin entry from guests |
| 节点展示 (Nodes) | Today's and yesterday's traffic, 24-hour uptime, connections, compact-card content, IP profile entry |
| 网络监控 (Network) | One ping task per node, or three-carrier mode with global tasks and per-server overrides (names and return routes) |
| 流量管理 (Traffic) | Monthly reset day per server; falls back to the billing day |
| 资产管理 (Assets) | Public visibility of costs, assets page, exchange-rate source, ignored nodes, price paid and purchase date |
| 高级设置 (Advanced) | Hidden nodes (removed from the home page and all statistics), site information |

Changes in every section are saved together; a section with an invalid field gets a red dot in the navigation.

**Writing return routes**: put keywords such as `CN2 GIA`, `CN2 GT`, `9929`, `4837`, `CMIN2`, `CMI` or `163` in a node's tags or public remark and they are detected automatically. You can also fill them in per carrier in the per-server overrides under 网络监控; use `-` to hide a carrier.

## Local development

```bash
git clone https://github.com/kimorix/komari-theme-nodora.git
cd komari-theme-nodora
pnpm install --frozen-lockfile
pnpm dev
```

Append `?mock=1` to the dev URL to preview the full UI without a Komari backend. The mock data lives in `mock/` and covers normal, high-load, expiring, offline, incomplete-data, multi-region and multi-currency cases. It only exists in development and never ships in a production build.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the dev server |
| `pnpm typecheck` | TypeScript type check |
| `pnpm lint` | ESLint |
| `pnpm check:structure` | Check for import cycles and oversized files |
| `pnpm build` | Production build into `dist/` |
| `pnpm package` | Build, then generate the preview image and theme ZIP |
| `pnpm run release` | The maintainer's full pre-release check, including the local tests |

Source is grouped by feature under `src/features/<area>/` (nodes, traffic, ping, IP profile, billing, instance, settings and so on); `src/pages/` only composes them. Shared components, requests and helpers live in `src/components/`, `src/services/` and `src/utils/`.

The tests are kept locally by the maintainer and are not in this repository, so `pnpm test` and `pnpm run release` fail in a fresh clone. Before opening a PR, run the type check, ESLint, the structure check and the build; CI runs those same four. The maintainer runs the tests locally before merging.

**Stack**: React 19 · TypeScript · Vite · TanStack Query · Vitest

## Release process

1. Bump the version in `package.json` and `komari-theme.json`.
2. Add release notes at `.github/release-notes/vX.Y.Z.md`.
3. Run `pnpm run release` locally to check, test and package the theme. This command does not publish it.
4. Merge the PR, fetch `origin/main` and verify the merge commit. Tag that commit as `vX.Y.Z` and push the tag. GitHub Actions builds the theme and publishes a Release with the ZIP attached.
5. If `KOMARI_URL` (variable or secret) and the `KOMARI_API_KEY` secret are configured, a successful build is installed and enabled on that Komari panel automatically.

## Feedback

Bug reports, feature ideas and UX suggestions are welcome in [Issues](https://github.com/kimorix/komari-theme-nodora/issues).

## License

[MIT](LICENSE)
