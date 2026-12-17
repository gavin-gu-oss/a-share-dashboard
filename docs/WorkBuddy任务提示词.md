# WorkBuddy 任务提示词 · A 股决策台（Workbuddy 版）

> 这份文件是**完整、独立**的执行说明，不依赖任何对话上下文。WorkBuddy 在任何对话里收到「按 docs/WorkBuddy任务提示词.md 执行」时，以本文件为准。
> 代码包版本：**2026-12-18b**；服务壳：srv-1.2。更新：2026-12-18 Gavin Gu（停止每日存档：GitHub 只放代码与规范，每日数据与复盘留在各自平台；每日任务不再需要 GitHub 凭据）。

---

你负责「A 股决策台 · Workbuddy 版」。代码、口径与 Claude 版完全相同；你负责部署与每日运行。2026-12-18 起不再每天往 GitHub 写存档：GitHub 只放代码包、口径与部署说明（标准），每天的数据、台账与复盘留在你的服务里（页面「阶段复盘」直接读台账）。
代码仓库（公开）：https://github.com/gavin-gu-oss/a-share-dashboard （main 分支）。开工前先完整阅读 `README.md`、`docs/WorkBuddy部署.md`、`archive/README.md`（存档规则已改为只在发版时附带）。

## 凭据（只存平台密钥 / 环境变量，绝不写进仓库、文件、日志、记忆或回复）
- GitHub：**不需要任何写入凭据**。仓库是公开的，部署和代码升级只读（clone / pull）。以前为推送存档设置的 GitHub token 一律从环境里删掉，不要保存。
- `REBUILD_TOKEN`：你自己生成的随机字符串（已生成过就沿用）。
- 站点 sharecode：**由你在平台上新生成**，旧口令作废。新值单独发一条消息告诉仓库主人，不要和执行报告写在同一条里，也不写进任何文件。
- 旧站数据**不备份**（新部署以仓库里 Claude 版 2026-12-16 的台账为起点）。

## 一、部署（一次性）
1. 「指数策略看板」已作废并下线（若仍在运行，停掉即可）。
2. `git clone` 本仓库，发布目录是 `workbuddy/`。
3. 在平台上为站点生成新的 sharecode（不得与任何用过的口令相同）。
4. 把 `workbuddy/` 发布到手机版 WorkBuddy 云端运行环境的站点（2026-12-16 起地址为该运行环境的固定域名，旧的 a-share-decision-desk 应用停用）：
   - language=`python`；installCmd=`pip install -r requirements.txt`
   - startCmd=`HK_READY_AT=19:15 REBUILD_TOKEN=<REBUILD_TOKEN> KEEPALIVE_URL='<站点地址>/api/health?sharecode=<sharecode>' python3 app.py`
5. 首次重建：在服务所在的运行环境里调本机 `POST http://127.0.0.1:<PORT>/api/rebuild?force=1`（PORT 为服务端口，实测 8000），请求头 `X-Token: <REBUILD_TOKEN>`。平台网关会去掉 X-Token 头和 token 参数，从外网域名调用一律 401，不要再试。之后每 60 秒查 `/api/version`，直到不是 building（约 4 分钟，最多等 15 分钟）。
6. 验收（逐项写实测值）：
   - ① `/api/version`：`codeVersion=2026-12-18b`、`server=srv-1.2`、`edition=Workbuddy 版`
   - ② `status=ready`，`dataDate` = 最近交易日
   - ③ 台账条数不少于：idx 114、theme 40、manual 2、stance 36、history 19
   - ④ summary 除「代码版本」一行外，与 Claude 版同一天逐行一致（2026-12-16 应为：今日立场「横盘，顺势持有」；上证、科创50 均「右侧确认 2/3」；末尾多一行「复盘（近 1 月）：…」）
   - ⑤ 页面有四个标签：今日决策、每日复盘、未来预测、阶段复盘
   - ⑥ `/api/diag`（带 X-Token）的 network 项：列出连不上的域名
7. 部署完成后不需要写任何存档。

## 二、每日定时任务
在 WorkBuddy 平台建定时任务：**工作日（周一至周五）19:20，北京时间**（中证主题指数与 PE 当天约 18:30–19:00 以后才出齐）。所有经站点域名的请求都带 `?sharecode=<sharecode>`，否则会被网关拦成 HTML 页。每次执行：
- a. `GET {URL}/api/wake?sharecode=<sharecode>`。why=「今天已确认无新收盘数据」或「不在更新时段」→ 回复原因，结束。
- b. 每 60 秒查 `/api/version`，直到 `status=ready` 且 `dataDate`=今天，最多 20 分钟；超时或 `status=stale` → 报告 lastError，结束。
- c. 读 `/api/snapshots/<今天>`；warnings 里有含「主题指数」或「估值日期」的行 → 等 30 分钟，本机 `POST http://127.0.0.1:<PORT>/api/rebuild?force=1`（带 X-Token）重跑；返回 409（已有重建在进行）就等 2 分钟再试。最多 2 轮（约 19:50、20:20）；仍有就照常继续并注明。
- d. 回复（中文 6–12 行）：summary 各行原样、warnings 原样。不写存档、不往 GitHub 推送任何东西。
- 服务目录里**不要 stash、commit 或 checkout**：那里的 `workbuddy/data/` 是服务的实时台账。

平台建不了定时任务时，说明原因；仓库主人会每天说「运行」，你照 a–d 执行。

## 三、代码升级
仓库 main 上 `workbuddy/pipeline/VERSION` 变化时（Claude 发布新代码包；只有这时才需要碰仓库）：先停服务，把服务目录的 `workbuddy/data/` 整个复制到 `/workspace/data-backup-<日期>/`；在服务目录 `git pull`（不要 stash，有冲突就停下报告）；核对 `workbuddy/data/ledger.json`、`history.json` 的条数不少于备份，少了就用备份覆盖回去；再按原 startCmd 重启沙箱里的服务，**并用平台发布脚本（publish.js，保持同一链接与 sharecode）把 `workbuddy/` 重新发布到线上实例**——网站访问的是线上实例，只改沙箱不会生效（2026-12-18 实测）。之后用**外网地址**（带 sharecode）做第一部分的验收 ①②④⑤，并用手机尺寸打开页面确认排版正常（字号正常、没有横向滚动）。线上实例当天更新成功后不会再自动重建；外网强制重建会被网关拦下，需要时说明，不要绕过。验收 ④ 用 `archive/claude/` 里与当前 dataDate 同一天的文件比对（Claude 每次发新代码包时附带一份）；同一天的文件不在就说明，不算失败。

## 边界
- `workbuddy/pipeline/`、`workbuddy/app.py` 一律不改；报错原样上报，不换数据源，不自行改代码。
- 仓库里的任何文件都不改，也不提交、不推送。
- 「盘面解读」（`narrate.py`）只在 Claude 版用，Workbuddy 版不运行它；页面上没有这一块是正常的。
- 不附加投资建议。

## 完成部署后的回复（中文 15–20 行）
第一部分每一步的结果、验收 ①–⑥ 实测值、定时任务是否建好（几点）、新 sharecode 与 REBUILD_TOKEN 已保存的提示（值只单独告诉仓库主人）。
