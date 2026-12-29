# 流媒体解锁检测（IP 画像 · 流媒体解锁）

Nodora 1.8.951 起，IP 画像里 C 段画像下方有「流媒体解锁」板块：Netflix、YouTube Premium、Disney+、Prime Video、HBO Max、TikTok、ChatGPT、Claude、Gemini、Spotify，每项显示 解锁 / 原生解锁 / 仅自制剧 / 不可用 / 未检测 与地区。

## 为什么要节点自己测

解锁与否取决于**发请求的那个 IP**。在浏览器里测，测到的是访客自己的网络，不是节点。所以检测必须在节点上跑，再把结果交给主题显示。Komari 本身没有存这类数据的字段，主题也不能访问节点，于是用下面这条数据通道。

## 数据通道

```
节点：scripts/stream-check.sh（curl 检测，输出一行 JSON；节点上不需要仓库，也不保存任何面板凭据）
   ▲ Komari 远程执行：POST /api/admin/task/exec 下发内联脚本，GET /api/admin/task/:id/result 收回输出
GitHub Actions：.github/workflows/stream-check.yml 每 6 小时运行 scripts/stream-sync.sh（持有 Komari 管理 API 密钥）
   │  POST /api/admin/client/:uuid/edit，只传 public_remark：替换末尾的标记块，保留原备注
Komari 面板 → 访客浏览器：主题解析标记块显示；所有展示备注的地方先把标记块剥掉
```

1.8.953 起首选上面这条 **Actions + Komari 远程执行** 的通道：配好两个仓库密钥就自动跑，不需要 SSH、不需要常开的机器。旧的 **SSH 收集器**（`scripts/stream-collect.sh`）保留为备选，见文末。

选 `public_remark` 的原因：访客本来就能读到、不需要新接口、不用改 Komari；节点上不放管理密钥。

### 标记块格式

追加在公开备注末尾，单独一行：

```
[nodora-stream:v1]{"v":1,"t":1731100000,"4":{"nf":"n:US","yt":"y:US","hb":"x"},"6":{"nf":"o:US"}}[/nodora-stream]
```

- `t`：检测时间（Unix 秒）。超过 48 小时主题会标“可能已过期”。
- `"4"` / `"6"`：IPv4 / IPv6 的结果；节点没有该族出口就不写。
- 每项 `状态码[:地区]`：`y` 解锁、`n` 原生解锁、`o` 仅自制剧、`x` 不可用；测不出（超时、页面改版）不写，显示“未检测”。
- 服务键：`nf` Netflix、`yt` YouTube Premium、`dp` Disney+、`pv` Prime Video、`hb` HBO Max、`tt` TikTok、`gpt` ChatGPT、`cl` Claude、`gm` Gemini、`sp` Spotify。
- “原生解锁”= 服务给出的地区与节点出口在 Cloudflare 看到的地区一致；不一致但能用记为“解锁”（常见于 DNS 解锁）。

主题侧解析 / 剥离在 `src/utils/streamCheck.ts`（`parseStreamCheck`、`stripStreamCheck`，有单测）。卡片副标题、实例页头部的备注、三网线路关键词识别、隐藏/计费忽略的身份匹配，都用剥离后的备注。

## 配置（首选：GitHub Actions，不需要 SSH）

1. **生成 API 密钥**：Komari 后台「设置 → API 密钥」，生成后**点保存**（至少 12 位）。
2. **添加仓库密钥**：在本仓库（或你的 fork）Settings → Secrets and variables → Actions：
   - Secret `KOMARI_API_KEY`：上一步的密钥。
   - Secret `KOMARI_URL`：面板根地址，例如 `https://panel.example.com`（不带结尾斜杠也行）。已经为「Deploy to Komari」配过 Variable `KOMARI_URL` 的可以直接沿用；放 Secret 更好，日志里会自动打码（工作流也会对 Variable 手动打码）。
   - 可选 Variable `STREAM_NODES`：只检测这些节点，填名称或 uuid，逗号分隔；不填 = 全部节点。
3. **确认 agent 允许远程执行**：节点的 komari-agent 启动参数里**不能带 `--disable-web-ssh`**，否则远程执行会返回 “Remote control is disabled.”，该节点记为失败（旧数据保留）。
4. **立即跑一次**：仓库 Actions → 「Stream unlock check」→ Run workflow。可以先勾“试运行”（只打印新备注、不写面板），确认无误后再正式跑一次。之后每 6 小时（UTC 每天 00:17、06:17、12:17、18:17）自动运行。

没配密钥时工作流直接跳过并以成功结束（fork 或未启用时不会报红）。面板必须能从公网（GitHub Actions 的机器）访问到。

### 二次验证（2FA）

远程执行在 Komari 里属于“敏感操作”，网页登录的账号开了 2FA 时要额外带 `X-2FA-Code`。但**用 API 密钥调用时 Komari 不要求 2FA**（源码 `web/api/AuthSensitive.go`：API Key 豁免），所以开不开 2FA 都不影响本方案。如果你的 Komari 版本仍报 “2FA code is required”，脚本会给出明确提示：定时任务无法输入动态码，只能升级 Komari，或改用文末的 SSH 方案。

### 运行行为

- 节点列表取自 `GET /api/admin/client/list`；Windows 节点（远程执行走 PowerShell）跳过；离线节点由面板直接记 “Client offline!”，本次跳过、旧数据保留，不算失败。
- 下发的命令是自包含的：`stream-check.sh` 以 base64 内联，在节点上解码后用 `bash`（没有则 `sh`）执行，不从网上下载任何脚本，没有供应链风险；有 `timeout` 命令时整体限时（默认 170 秒），单个请求限时 8 秒。
- 轮询任务结果直到全部完成或 180 秒超时；只接受约定格式的 JSON（状态码 + 两位地区码），格式不对、超时、被禁用远程执行的节点记为失败，**不改备注**。
- 写回前重新读一次该节点，只把 `public_remark` 末尾的旧标记块换成新块，编辑请求体里只有 `public_remark` 一个字段（Komari 编辑接口按传入字段部分更新），其他字段不受影响。
- 有失败节点时退出码为 1（Actions 里显示失败，便于发现），配置或接口错误为 2；日志里不出现密钥、面板地址和隐藏节点的名称。
- 每次运行会在 Komari 审计日志里留下一条 “REC, task id: …” 与每个节点一条 “edit client:…”，任务记录里能看到下发的命令。

### 本地运行与测试

```bash
# 试运行（只打印新备注，不写面板）；去掉 --dry-run 即正式写入
KOMARI_URL=https://panel.example.com KOMARI_API_KEY_FILE=~/.config/komari/api-key \
  scripts/stream-sync.sh --dry-run

# 端到端测试：本地假 Komari（python http.server）跑试运行、写回、白名单、离线、密钥错误与 2FA
bash scripts/stream-sync.test.sh
```

需要 bash 4+、curl、jq（测试另需 python3）。可选环境变量：`STREAM_NODES`、`STREAM_SYNC_TIMEOUT`（默认 180 秒）、`STREAM_SYNC_POLL`（默认 5 秒）、`STREAM_CHECK_TIMEOUT`（默认 8 秒）。

## 备选：SSH 收集器

适合节点 agent 带了 `--disable-web-ssh`、或不想开放远程执行的情况。

1. **准备可信机器**：能 ssh 到各节点（建议用专用密钥、`BatchMode`），装好 `bash`、`curl`、`jq`。
2. **管理 API 密钥**：Komari 后台「设置 → API 密钥」生成并保存。放进权限 600 的文件，例如：
   ```bash
   install -m 600 /dev/null ~/.config/komari/api-key
   printf '%s' '<你的 API 密钥>' > ~/.config/komari/api-key
   ```
3. **节点清单** `nodes.txt`，每行 `<节点 uuid> <ssh 目标>`：
   ```
   # uuid 在 Komari 后台节点详情里看
   00000000-0000-0000-0000-000000000000 root@node1.example.com
   ```
4. **先试运行**（只打印新备注，不写面板）：
   ```bash
   KOMARI_URL=https://panel.example.com KOMARI_API_KEY_FILE=~/.config/komari/api-key \
     scripts/stream-collect.sh nodes.txt --dry-run
   ```
5. 确认无误后去掉 `--dry-run` 正式写入，再加定时任务（每天一次足够，检测本身约 1 分钟/节点）：
   ```cron
   17 4 * * * cd /path/to/komari-theme-nodora && KOMARI_URL=https://panel.example.com KOMARI_API_KEY_FILE=$HOME/.config/komari/api-key scripts/stream-collect.sh nodes.txt >> $HOME/stream-collect.log 2>&1
   ```

节点上只需要 `bash` + `curl`，不需要安装任何东西：收集器每次用 `ssh <节点> 'bash -s' < scripts/stream-check.sh` 把脚本送过去执行。也可以在节点上直接运行 `bash scripts/stream-check.sh` 看输出。

收集器会：
- 只接受约定格式的 JSON（状态码 + 两位地区码），格式不对的结果不写入，防止节点被篡改后往备注里塞内容；
- 读出该节点当前的备注、只替换 `public_remark` 里的旧标记块（保留你原来的备注文字），编辑请求只传 `public_remark`；
- 有节点失败时以非 0 退出，方便在定时任务里报警。

## 副作用与注意事项

- **其他主题会把标记块当原文显示**：切换到别的主题（或 Komari 默认主题）后，节点备注末尾会多出一行 `[nodora-stream:v1]{…}[/nodora-stream]`。不再使用时，删掉备注里这一行即可（先在仓库 Actions 里停用「Stream unlock check」工作流，再手动编辑备注）。
- 在 Komari 后台手动编辑备注时，请保留或整行删除标记块，不要改其中内容；下次收集会整块替换。
- 检测是对各服务公开页面的启发式判定，服务改版后可能失准；Disney+、HBO Max 的地区需要登录接口，脚本只判断能否访问、不给地区。
- 检测请求从节点发出，会访问上述服务的公开页面；不上传任何数据到第三方。
- 仓库与文档里只写占位符（`example.com`、全 0 uuid）；真实面板地址、密钥只放在仓库 Secrets 或可信机器的 600 权限文件里。
- 远程执行等于让持有 API 密钥的人能在节点上跑任意命令：API 密钥要当作节点 root 权限保管，泄露后立即在 Komari 后台重新生成。
- GitHub 对长期没有提交的公开仓库会自动停用定时工作流（约 60 天），届时到 Actions 页面重新启用即可。
