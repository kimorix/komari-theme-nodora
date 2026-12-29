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
- [Screenshots](#screenshots)
- [Installation](#installation)
- [Theme settings](#theme-settings)
- [Local development](#local-development)
- [Release process](#release-process)
- [License](#license)

## Features

### Overview and filtering

- **Overview board**: online health, the last hour of upload and download, average CPU, memory, disk, total traffic and connections. Click the offline count to filter nodes, or total traffic for details.
- **Readable traffic charts**: hover or tap to see upload and download speed at any moment; large charts also respond to the arrow keys.
- **Alerts at a glance**: when nodes are offline, close to or over their traffic quota, or about to expire, a small bell with a count appears on the online card. Tap it for a list that links straight to each node. It stays hidden when there is nothing to report.
- **Search and filters**: search by name, tag, group or region (<kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>K</kbd> or <kbd>/</kbd> to focus), with an "offline only" filter. Filters live in the URL, so they survive refreshes, sharing and coming back from a detail page.
- **Five views**: large cards, compact cards, mini cards, list and split view (list on the left, summary on the right); the last two are desktop only. Sort by name, live speed, total traffic, price and more.

### Node insights

- **24-hour uptime**: a badge on each card shows uptime and packet loss and expands into a 48-slot timeline (30 minutes per slot) with uptime, loss, peak latency and offline state per slot.
- **Traffic statistics**: today's and yesterday's upload/download with a day-over-day comparison, today's peak rate and when it happened, and a dedicated traffic page with totals and per-node details.
- **China carrier latency and return routes**: latency and loss bars for China Telecom, Unicom and Mobile. Return routes (such as CN2 GIA, 9929, CMIN2) are colour-coded by tier and detected from node tags or public remarks, or set manually in the theme settings.
- **Offline awareness**: offline cards show how long the node has been down and when it last reported; metrics keep their last known values, greyed out.
- **Node detail page**: searchable node list, single-node board, info card, and load, ping (coloured per route, with loss marked) and IP charts. Tabs and time range are kept in the URL; <kbd>J</kbd> / <kbd>K</kbd> jump to the previous / next node.
- **IP profile**: the "IP 画像" chip on the summary card opens an inspector (a bottom sheet on phones) with native / broadcast type, ASN and operator, announced prefix, RIR and registered country, multi-source geolocation and a sampled PTR scan of the /24; switch between IPv4 and IPv6. It only uses free, key-less public sources (RIPEstat, ipinfo, ipwho.is, ipapi.co, Cloudflare DNS), queries only when opened and caches locally for 24 hours; the entry is hidden when no IP is available and can be turned off in theme settings. The V4 / V6 badges on the home page link straight to it.

- **Streaming unlock** (optional): GitHub Actions periodically asks each node to run the check itself, and the result appears in the IP profile. Setup guide (Chinese): [docs/stream-check.md](docs/stream-check.md).

### Look and feel

- **Dark by default**, with a light theme one click away that is remembered. Colour or monochrome metrics, custom metric colours, background images and card opacity.
- **Home controls** sit beside the site name and in the filter row. The top-right menu holds assets, busiest nodes and traffic rankings, plus theme settings and card colours once signed in. On phones, "布局" (Layout) opens the view and card-style sheet.
- **Performance and accessibility**: polling pauses when the page is hidden; requests are batched and cached. The theme honours "reduce motion" and has full keyboard support and ARIA semantics.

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
  <img src="docs/images/readme-mobile-drawer.png" alt="Mobile display settings" width="30%">
</p>
<p align="center">Mobile home · layout and card styles</p>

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
| 默认卡片视图 (Default view) | Default view on desktop and mobile, card style per view, whether visitors may choose their own |
| 背景与透明度 (Background) | Desktop and mobile background images, alignment, card opacity |
| 首页巡检 (Home) | Overview board, group and region filters, hiding the admin entry from guests |
| 隐藏节点 (Hidden nodes) | Remove nodes from the home page and all statistics |
| 卡片显示项 (Card fields) | Today's and yesterday's traffic, 24-hour uptime, connections, compact-card content |
| 节点详情 (Node detail) | IP profile entry |
| 流量重置日 (Traffic reset day) | Monthly reset day per server; falls back to the billing day |
| 服务器花费 (Costs) | Public visibility, assets page, exchange-rate source, ignored nodes |
| 收购溢价 (Acquisition premium) | Price paid and purchase date per node |
| 主页延迟检测 (Home latency) | One ping task per node, or three-carrier mode with global tasks and per-server overrides (names and return routes) |

**Writing return routes**: put keywords such as `CN2 GIA`, `CN2 GT`, `9929`, `4837`, `CMIN2`, `CMI` or `163` in a node's tags or public remark and they are detected automatically. You can also fill them in per carrier in the per-server overrides under 主页延迟检测; use `-` to hide a carrier.

## Local development

```bash
git clone https://github.com/kimorix/komari-theme-nodora.git
cd komari-theme-nodora
pnpm install --frozen-lockfile
pnpm dev
```

Append `?mock=1` to the dev URL to preview the full UI without a Komari backend. The mock data covers normal, high-load, expiring, offline, incomplete-data, multi-region and multi-currency cases. It only exists in development and never ships in a production build.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the dev server |
| `pnpm typecheck` | TypeScript type check |
| `pnpm lint` | ESLint |
| `pnpm test` | Vitest unit and whole-app behaviour tests |
| `pnpm test:coverage` | Same, plus the coverage floor |
| `pnpm test:scripts` | Test the Python scripts in `scripts/services/` against temporary databases |
| `pnpm check:structure` | Check for import cycles and oversized files |
| `pnpm build` | Production build into `dist/` |
| `pnpm package` | Build, then generate the preview image and theme ZIP |
| `pnpm run release` | Check version numbers match, then check, build and package |

Source is grouped by feature under `src/features/<area>/` (nodes, traffic, ping, IP profile, billing, instance, settings and so on); `src/pages/` only composes them. Shared components, requests and helpers live in `src/components/`, `src/services/` and `src/utils/`. Run the checks above before opening a PR; CI runs the same set.

**Stack**: React 19 · TypeScript · Vite · TanStack Query · Vitest

## Release process

1. Bump the version in `package.json` and `komari-theme.json`.
2. Add release notes at `.github/release-notes/vX.Y.Z.md`.
3. Push the `vX.Y.Z` tag. GitHub Actions builds the theme and publishes a Release with the ZIP attached.
4. If `KOMARI_URL` (variable or secret) and the `KOMARI_API_KEY` secret are configured, a successful build is installed and enabled on that Komari panel automatically.

## Feedback

Bug reports, feature ideas and UX suggestions are welcome in [Issues](https://github.com/kimorix/komari-theme-nodora/issues).

## License

[MIT](LICENSE)
