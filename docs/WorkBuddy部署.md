# WorkBuddy 部署说明 · 代码包 2026-12-18a（srv-1.2）

> 目标：WorkBuddy 上的 A股决策台改成与 Claude 版**同一套代码、同一口径**，同一天的结论逐行一致。
> 发布目录：本仓库的 `workbuddy/`。不要改 `workbuddy/pipeline/` 里的任何代码。

## 1. 站点

| 站点 | 地址 | 处理 |
|---|---|---|
| A股决策台（Workbuddy 版） | 手机版 WorkBuddy 云端运行环境的站点（链接带 sharecode，不公开）；旧应用 a-share-decision-desk 于 2026-12-16 停用 | 发布 `workbuddy/`；**以后每次 main 上的代码包版本变化（`workbuddy/pipeline/VERSION`），都要重新发布一次** |
| ~~指数策略看板~~ | （已停用） | **2026-12-16 作废**：停用该应用，不再维护，不迁移 |

## 2. 目录

```
workbuddy/
├── app.py              # 服务壳 srv-1.2：调度 + 快照 + 页面，不做任何计算
├── requirements.txt    # numpy
├── tools/curl_shim.py  # 没有 curl 时自动启用
├── pipeline/           # 代码包 2026-12-18a 原样还原（= ../pipeline/bundle.json）
└── data/               # 起点：Claude 版 2026-12-16 的台账与资金面存档；version.json 带 override，首次启动采用它
```

## 3. 步骤

1. **取代码**：`git clone https://github.com/gavin-gu-oss/a-share-dashboard`（公开仓库）。站点的 sharecode 与 token 由仓库主人另行提供，**不要写进仓库**。
2. **备份旧数据**：`GET {URL}/api/state/export?sharecode=<sharecode>`，请求头 `X-Token: <旧 token>`，保存返回的压缩包。
3. **token**：生成一个新的随机字符串作为 `REBUILD_TOKEN`，发给仓库主人保存。不要写进仓库。
4. **发布**到原应用（链接不变）：

| 参数 | 值 |
|---|---|
| language | `python` |
| 目录 | `workbuddy/` |
| installCmd | `pip install -r requirements.txt` |
| startCmd | `HK_READY_AT=19:15 REBUILD_TOKEN=<token> KEEPALIVE_URL='<站点地址>/api/health?sharecode=<sharecode>' python3 app.py` |
| GitHub 持久化（可选） | `STATE_GH_TOKEN` + `STATE_GH_REPO`，路径默认 `workbuddy-state/a-share-desk` |

   以 Claude 版 2026-12-16 的台账为新起点（旧台账已在第 2 步备份），之后各自累积。

5. **首次重建**：在服务所在的运行环境里调本机 `POST http://127.0.0.1:<PORT>/api/rebuild?force=1`（实测 PORT=8000），请求头 `X-Token: <token>`（平台网关会去掉 X-Token，外网调用一律 401）；每 60 秒查 `/api/version`，直到 status 不是 building（实测约 4 分钟，最多等 15 分钟）。
6. **网络**：平台需要能访问以下域名：`hq.sinajs.cn`、`*.finance.sina.com.cn`、`qt.gtimg.cn`、`web.ifzq.gtimg.cn`、`www.csindex.com.cn`、`datacenter-web.eastmoney.com`、`data.eastmoney.com`、`fundf10.eastmoney.com`（2026-12-18a 起，ETF 拆分核对）、`www.chinamoney.com.cn`、`query.sse.com.cn`、`home.treasury.gov`、`markets.newyorkfed.org`、`api.bls.gov`、`data-api.ecb.europa.eu`、`www.federalreserve.gov`。`GET /api/diag`（带 token）的 network 项会逐个实测。

## 4. 验收

| # | 检查 | 预期 |
|---|---|---|
| ① | `/api/version` | `codeVersion=2026-12-18a`，`server=srv-1.2`，`edition=Workbuddy 版` |
| ② | 首次重建 | `status=ready`，`dataDate` = 最近交易日 |
| ③ | 台账条数不减（`/api/snapshots/{dataDate}`） | idx ≥ 114，theme ≥ 40，manual ≥ 2，stance ≥ 36，history ≥ 19 |
| ④ | 与 Claude 版一致 | summary 除「代码版本」一行外，与 Claude 版同一天的结论逐行相同 |
| ⑤ | 指数策略看板已停用 | 打开其链接不再提供服务 |
| ⑥ | 网络 | `/api/diag` 的 network 项：列出连不上的域名 |

Claude 在自己的沙箱里按同样方式实跑过（2026-12-16）：①–④ 全部通过，重建用时约 4 分钟，今日立场「横盘，顺势持有」，上证和科创50 均为「右侧确认 2/3」。

## 5. 每日运行

工作日 19:15（北京时间，与 Claude 版对齐；中证主题指数与 PE 约 18:30–19:00 以后才出齐）后，任意一种方式都会触发当天更新：打开页面、点页面右下角「检查更新」、或 `GET {URL}/api/wake?sharecode=<sharecode>`。服务自己跑完、自己更新页面（约 4–8 分钟）；之后每 60 秒查一次 `/api/version`，直到 `status=ready` 且 `dataDate` = 今天，再读 `/api/snapshots/{dataDate}` 的 summary 汇报。返回 why 的含义：「今天已更新」→ 直接读结果；「不在更新时段」→ 19:15 前；「等待重试间隔」→ 数据源还没出当天收盘；「今天已确认无新收盘数据」→ 休市。

## 6. 边界

- `workbuddy/pipeline/` 一律不改；报错原样上报，不要换数据源，也不要自行改代码。
- 不附加投资建议。
