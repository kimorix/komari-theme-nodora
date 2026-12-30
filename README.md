<div align="center">

简体中文 | [English](README.en.md)

# Komari-Theme-Nodora

**为 [Komari](https://github.com/komari-monitor/komari) 服务器监控面板打造的现代化主题**

简洁克制的浅色 / 深色界面 · 多视图节点总览 · 流量与可用率洞察 · 桌面与移动端一致体验

[最新 Release](https://github.com/kimorix/komari-theme-nodora/releases/latest) · [MIT 许可证](LICENSE) · [Komari ≥ 1.6](https://github.com/komari-monitor/komari) · [React 19](https://react.dev/) · [Vite 8](https://vite.dev/) · [TypeScript 5](https://www.typescriptlang.org/)

<img src="docs/images/theme-preview.png" alt="Komari-Theme-Nodora 首页预览" width="92%">

</div>

## 目录

- [功能特性](#功能特性)
- [界面预览](#界面预览)
- [安装](#安装)
- [主题设置](#主题设置)
- [本地开发](#本地开发)
- [发布流程](#发布流程)
- [许可证](#许可证)

## 功能特性

### 总览与筛选

- **概览看板**用一圈圆环显示每台节点是正常、告警还是离线，旁边是近一小时上下行趋势、平均 CPU、内存、磁盘、累计流量和连接数。点圆环上的一格看是哪台，点状态数量只看那一类节点，点累计流量查看明细。
- **告警**：CPU、内存或磁盘到 90%，或丢包到 1% 的节点归为告警，卡片上直接写出原因，丢包会写明是哪条线路。
- **流量曲线联动**。在总览或经典卡片上悬停或点按，可按同一分钟对比各节点的上下行速率。大图也支持左右方向键，按 Esc 返回实时读数。
- **提醒汇总**：有离线、流量即将用尽或已超额、即将到期的节点时，顶栏的铃铛出现红点，点开列表直达节点详情；没有事项时不显示。
- **搜索与筛选**：按名称、标签、分组、地区搜索（<kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>K</kbd> 或 <kbd>/</kbd> 聚焦），可只看正常、告警或离线的节点；筛选条件写入 URL，刷新、分享或从详情页返回时自动保留。
- **五种视图**包括大卡、小卡、迷你卡、列表与分栏（分栏仅桌面）。可按名称、实时网速、累计流量、价格等排序。

### 节点洞察

- **24 小时可用率**：卡片角标显示可用率与丢包率，展开为 48 格（每格 30 分钟）时间条，可逐格查看可用率、丢包、最高延迟与离线状态。
- **流量统计**：今日 / 昨日上下行流量与“较昨日”对比、今日峰值速率与出现时刻；独立的流量统计页提供全部节点汇总与明细。
- **三网延迟与回程路线**：电信 / 联通 / 移动延迟与丢包条形图；回程线路（如 CN2 GIA、9929、CMIN2）按等级配色展示，可从节点标签、公开备注自动识别，或在主题设置中手动指定。
- **离线感知**：离线卡片显示离线时长与最后上报时间，指标保留最后已知值并置灰。
- **节点详情页**：可搜索的节点栏、单机面板、信息卡，以及负载、Ping（按线路分色并标注丢包）与 IP 信息图表；标签页与时间范围写入 URL，<kbd>J</kbd> / <kbd>K</kbd> 切换上一台 / 下一台。手机上首屏一张卡看完资源、流量、线路与账单，底部可换上一台、下一台或直接选节点。
- **IP 画像**：主信息卡上的「IP 画像」打开检查器（手机为底部面板），查看原生 / 广播、ASN 与运营商、宣告前缀、RIR 与注册国家、多源定位对比和 C 段 PTR 抽样；IPv4 / IPv6 可切换。只用免 key 的公开数据源（RIPEstat、ipinfo、ipwho.is、ipapi.co、Cloudflare DNS），点开才查询并在本机缓存 24 小时；拿不到 IP 时不显示入口，可在主题设置关闭。首页 V4 / V6 标签可直达。

- **流媒体解锁**（可选）：由 GitHub Actions 定时让节点自行检测，结果显示在 IP 画像里。配置方法见 [docs/stream-check.md](docs/stream-check.md)。

### 体验与外观

- **默认深色**，可随时切换浅色并记住选择；支持彩色与单色指标与自定义配色。
- **首页操作**集中在顶栏和筛选行。顶栏直接显示实时最忙与昨日用量最多的节点（手机上位于筛选行上方），悬停或点按看前三名与今日最多。右上角的更多菜单登录后可调整主题设置和卡片配色。手机上地区、排序、视图与风格都在「筛选与布局」抽屉里。
- **性能与可访问性**：页面隐藏时暂停轮询、请求批量化并缓存；遵循“减少动态效果”系统设置，完整的键盘操作与 ARIA 语义。

## 界面预览

<table>
  <tr>
    <td width="50%"><img src="docs/images/readme-home-light.png" alt="首页 · 浅色"></td>
    <td width="50%"><img src="docs/images/theme-preview.png" alt="首页 · 深色"></td>
  </tr>
  <tr>
    <td align="center">首页 · 浅色</td>
    <td align="center">首页 · 深色</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/readme-list.png" alt="列表视图"></td>
    <td width="50%"><img src="docs/images/readme-detail.png" alt="节点详情"></td>
  </tr>
  <tr>
    <td align="center">列表视图</td>
    <td align="center">节点详情</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/readme-mobile.png" alt="移动端首页" width="30%">
  &nbsp;&nbsp;
  <img src="docs/images/readme-mobile-drawer.png" alt="移动端筛选与布局" width="30%">
  &nbsp;&nbsp;
  <img src="docs/images/readme-mobile-detail.png" alt="移动端节点详情" width="30%">
</p>
<p align="center">移动端首页 · 筛选与布局 · 节点详情</p>

## 安装

**环境要求**：Komari 1.6 或更高版本。

1. 在 [Releases](https://github.com/kimorix/komari-theme-nodora/releases/latest) 下载最新的 `Komari-Theme-Nodora-vX.Y.Z.zip`。
2. 登录 Komari 后台，进入 **设置 → 主题管理**，上传该 ZIP。
3. 选择 **Nodora** 并启用，刷新首页即可。

后续升级 Nodora 时，上传新版本 ZIP 覆盖即可，主题设置会保留。

> **关于 V4 / V6 标识**：Komari 默认不向访客下发节点 IP。若希望访客也能看到 IPv4 / IPv6 标识，请在 Komari 后台的站点设置中开启向访客发送 IP 的选项（`send_ip_addr_to_guest`）。

## 主题设置

登录管理员账号后，从首页右上角的更多菜单打开「主题设置」。指标配色和深色背景深度在同一菜单的「卡片配色」里调整。

| 分类 | 说明 |
| --- | --- |
| 外观 | 浅色与深色、桌面与手机的默认视图、各视图的卡片风格、是否允许访客自选、卡片预览 |
| 首页 | 总览、分组与地区筛选、未登录时是否隐藏后台入口 |
| 节点展示 | 今日与昨日流量、24h 可用率、连接数、小卡显示内容、详情页的 IP 画像入口 |
| 网络监控 | 单线路绑定，或三网模式的全局任务与按服务器覆盖（显示名、回程路线） |
| 流量管理 | 按服务器设置每月重置日，未设置的按账单日推算 |
| 资产管理 | 费用是否公开、资产页、汇率来源、忽略节点、收购价与购入日期 |
| 高级设置 | 隐藏节点（从首页和所有统计中移除）、站点信息 |

各分类的修改一起保存；某一类有填错的项时，导航上会标红点。

**回程路线写法**：在节点标签或公开备注中写入 `CN2 GIA`、`CN2 GT`、`9929`、`4837`、`CMIN2`、`CMI`、`163` 等关键字即可自动识别；也可在「网络监控」的按服务器覆盖中按电信、联通、移动分别填写，填 `-` 表示隐藏该网。

## 本地开发

```bash
git clone https://github.com/kimorix/komari-theme-nodora.git
cd komari-theme-nodora
pnpm install --frozen-lockfile
pnpm dev
```

在开发地址后追加 `?mock=1` 即可在不连接 Komari 后端的情况下预览完整界面。模拟数据放在 `mock/`，覆盖正常、高负载、临近到期、离线、数据不完整、多地区与多币种等场景，仅在开发环境生效，不会进入生产构建。

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 启动开发服务器 |
| `pnpm typecheck` | TypeScript 类型检查 |
| `pnpm lint` | ESLint 检查 |
| `pnpm check:structure` | 检查循环依赖与超长文件 |
| `pnpm build` | 生产构建，输出到 `dist/` |
| `pnpm package` | 构建并生成预览图与主题 ZIP |
| `pnpm run release` | 维护者发版前的完整检查，含本地测试 |

源码按功能归在 `src/features/<领域>/`（节点、流量、延迟、IP 画像、资产、详情、设置等），`src/pages/` 只做组合；跨领域的组件、请求与工具分别在 `src/components/`、`src/services/`、`src/utils/`。

测试代码由维护者保存在本地，不在仓库里，所以克隆后运行 `pnpm test` 与 `pnpm run release` 会报错。提交 PR 前请跑通类型检查、ESLint、结构检查与构建，CI 执行的也是这四项；测试由维护者在合并前于本地运行。

**技术栈**：React 19 · TypeScript · Vite · TanStack Query · Vitest

## 发布流程

1. 同步更新 `package.json` 与 `komari-theme.json` 中的版本号。
2. 在 `.github/release-notes/` 下新增 `vX.Y.Z.md` 版本说明。
3. 推送 `vX.Y.Z` 标签后，GitHub Actions 自动构建并发布 Release（附主题 ZIP）。
4. 如配置了 `KOMARI_URL`（变量或密钥）与 `KOMARI_API_KEY` 密钥，构建成功后会自动安装并启用到对应 Komari 面板。

## 反馈

欢迎通过 [Issues](https://github.com/kimorix/komari-theme-nodora/issues) 提交问题反馈、功能建议或交互改进意见。

## 许可证

[MIT](LICENSE)

## Star History

[在 Star History 查看 Star 增长曲线](https://www.star-history.com/?repos=kimorix%2Fkomari-theme-nodora&type=timeline&legend=bottom-right)
