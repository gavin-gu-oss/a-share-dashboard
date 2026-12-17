# WorkBuddy 任务提示词 · A 股决策台（Workbuddy 版）

> 这份文件是**完整、独立**的执行说明，不依赖任何对话上下文。WorkBuddy 在任何对话里收到「按 docs/WorkBuddy任务提示词.md 执行」时，以本文件为准。
> 代码包版本：**2026-12-18a**；服务壳：srv-1.2。更新：2026-12-18 Gavin Gu（存档改在独立克隆里做；代码升级前备份台账；GitHub 连接器由仓库主人在 App 里授权）。

---

你负责「A 股决策台 · Workbuddy 版」。代码、口径与 Claude 版完全相同；你负责部署、每日运行、每日存档到 GitHub。
代码仓库（公开）：https://github.com/gavin-gu-oss/a-share-dashboard （main 分支）。开工前先完整阅读 `README.md`、`docs/WorkBuddy部署.md`、`archive/README.md`。

## 凭据（只存平台密钥 / 环境变量，绝不写进仓库、文件、日志、记忆或回复）
- GitHub 推送凭据：优先用平台的 GitHub 连接器。授权只能由仓库主人在 WorkBuddy App 的连接器设置里完成，任务会话里发起不了（2026-12-17 实测）；授权后定时任务直接可用。连接器不可用时，用仓库主人单独给你的 `GITHUB_TOKEN`（只授权本仓库、Contents 可读写）。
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
   - ① `/api/version`：`codeVersion=2026-12-18a`、`server=srv-1.2`、`edition=Workbuddy 版`
   - ② `status=ready`，`dataDate` = 最近交易日
   - ③ 台账条数不少于：idx 114、theme 40、manual 2、stance 36、history 19
   - ④ summary 除「代码版本」一行外，与 Claude 版同一天逐行一致（2026-12-16 应为：今日立场「横盘，顺势持有」；上证、科创50 均「右侧确认 2/3」；末尾多一行「复盘（近 1 月）：…」）
   - ⑤ 页面有四个标签：今日决策、每日复盘、未来预测、阶段复盘
   - ⑥ `/api/diag`（带 X-Token）的 network 项：列出连不上的域名
7. 按第二部分 d–e 写入第一份存档 `archive/workbuddy/<YYYY>/<MM-DD>.json`（用 dataDate），推送，验证存档流程能走通。

## 二、每日定时任务
在 WorkBuddy 平台建定时任务：**工作日（周一至周五）19:20，北京时间**（中证主题指数与 PE 当天约 18:30–19:00 以后才出齐）。所有经站点域名的请求都带 `?sharecode=<sharecode>`，否则会被网关拦成 HTML 页。每次执行：
- a. `GET {URL}/api/wake?sharecode=<sharecode>`。why=「今天已确认无新收盘数据」或「不在更新时段」→ 回复原因，结束。
- b. 每 60 秒查 `/api/version`，直到 `status=ready` 且 `dataDate`=今天，最多 20 分钟；超时或 `status=stale` → 报告 lastError，结束。
- c. 读 `/api/snapshots/<今天>`；warnings 里有含「主题指数」或「估值日期」的行 → 等 30 分钟，本机 `POST http://127.0.0.1:<PORT>/api/rebuild?force=1`（带 X-Token）重跑；返回 409（已有重建在进行）就等 2 分钟再试。最多 2 轮（约 19:50、20:20）；仍有就照常继续并注明。
- d. 存档：一律在**独立的存档克隆**里做（固定目录 `/workspace/archive-repo`，没有就先 `git clone` 本仓库到这里）。**不要在服务运行的目录里 pull、stash 或提交**：那里的 `workbuddy/data/` 是服务的实时台账，stash 之后 pop 失败会把台账退回仓库里的种子。在存档克隆里先 `git pull --rebase`，再把 `/api/snapshots/<今天>` 的完整 JSON 写成 `archive/workbuddy/<YYYY>/<MM-DD>.json`；每周五另把 `/api/ledger/export`（带 X-Token）写成 `archive/workbuddy/ledger/<YYYY-MM-DD>.json`。
- e. 只 `git add archive/workbuddy/`，提交人 `Gavin Gu <gavin-gu-oss@users.noreply.github.com>`，提交说明「Workbuddy 版存档 <日期>」，推到 main；被拒就 `git pull --rebase` 后重推，最多 3 次。只改 `archive/workbuddy/`；提交前 `git grep` 确认没有 token、sharecode、站点地址。
- f. 回复（中文 6–10 行）：summary 各行原样、warnings 原样、存档提交号。

平台建不了定时任务时，说明原因；仓库主人会每天说「运行」，你照 a–f 执行。

## 三、代码升级
仓库 main 上 `workbuddy/pipeline/VERSION` 变化时（Claude 发布新代码包）：先停服务，把服务目录的 `workbuddy/data/` 整个复制到 `/workspace/data-backup-<日期>/`；在服务目录 `git pull`（不要 stash，有冲突就停下报告）；核对 `workbuddy/data/ledger.json`、`history.json` 的条数不少于备份，少了就用备份覆盖回去；再按原 startCmd 重新发布 `workbuddy/`，做一次第一部分的验收 ①②④⑤。

## 边界
- `workbuddy/pipeline/`、`workbuddy/app.py` 一律不改；报错原样上报，不换数据源，不自行改代码。
- 仓库里除 `archive/workbuddy/` 外的文件都不改。
- 「盘面解读」（`narrate.py`）只在 Claude 版用，Workbuddy 版不运行它；页面上没有这一块是正常的。
- 不附加投资建议。

## 完成部署后的回复（中文 15–20 行）
第一部分每一步的结果、验收 ①–⑥ 实测值、第一份存档的提交号、定时任务是否建好（几点）、新 sharecode 与 REBUILD_TOKEN 已保存的提示（值只单独告诉仓库主人）。
