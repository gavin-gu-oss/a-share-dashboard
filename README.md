# A 股决策台-Gavin Gu

上证指数 + 科创50 的每日复盘与决策页（四个标签：今日决策、每日复盘、未来预测、阶段复盘）：阶段判断（下跌 / 超跌 / 止跌待确认 / 右侧确认 / 上升 / 震荡）+ 三项确认分批、区间预测与台账检验、44 个中证主题指数的主线排名、估值与外部环境。

当前仓库状态：**ChatGPT / Gemini 双端统一候选代码**（模型 `v2-C`，UI `r7`，策略版本 `long-window-v1`），规划为**两端同 commit 发布**；**真实线上两站目前尚未发布**（待单独授权与线上验收后部署）。旧 **WorkBuddy / Claude** 代码与导出快照仅作**只读归档留存，不再维护**。

> **GitHub 定位**：本仓库只保存**标准**——统一源码、策略口径、校验脚本、部署说明与版本号。私有初始化 seed（`basis.json`、`market_seed.json`、`latest.json`）、每日台账与快照、定时任务、站点标识及任何云端/平台访问凭据均**不进入公开仓库**，由各平台独立持久化维护。

## 仓库结构

| 路径 | 状态 | 说明 |
|---|---|---|
| `chatgpt/` | **维护中（共享内核）** | 统一计算引擎 `calc/`（含长历史策略 `strategy.py`）、r7 前端 `ui/`、canonical Worker `server.mjs`、构建 `make.py` 与校验脚本 `scripts/` |
| `gemini/` | **维护中（Cloud Run 适配）** | Gemini Node 服务适配层，直接复用 `chatgpt/worker/index.js`，对接私有 GCS（`ifGenerationMatch: 0` 只增不改），见 [`gemini/README.md`](gemini/README.md) |
| `docs/20261227-双端统一与回测复核.md` | **维护中** | 双端统一、长历史技术层回归实测记录与剩余部署验收清单 |
| `index.html`、`data/`、`pipeline/bundle.json` | 只读归档 | 历史 Claude 版快照（代码包 `2026-12-18b`，数据截至 `2026-12-17`），不再维护 |
| `workbuddy/` | 只读归档 | 历史 WorkBuddy Python 服务与代码包快照（`2026-12-18b`），不再维护 |
| `archive/` | 只读归档 | 2026-12-18 前的历史每日存档（已停止） |
| `manifest.json`、`verify.sh` | 保持校验 | 历史 Claude / WorkBuddy 归档文件的 sha256 完整性校验（只读留存不得破坏） |

## 维护中的双端候选架构（规划同 Commit 共享内核）

| 平台 | 运行形态 | 共享内容 | 部署说明 |
|---|---|---|---|
| **ChatGPT 版** | Worker + 持久化对象存储（`BUCKET`） | `chatgpt/calc/` + `chatgpt/ui/` + `chatgpt/server.mjs` -> `chatgpt/worker/index.js` | [`chatgpt/README.md`](chatgpt/README.md) |
| **Gemini 版** | Google Cloud Run（Node 22）+ 私有 GCS | 直接加载同一份 `chatgpt/worker/index.js`，仅通过 `DESK_PLATFORM='Gemini'` 标注来源 | [`gemini/README.md`](gemini/README.md) |

- **发布状态**：当前为仓库内的统一候选代码，ChatGPT 与 Gemini 真实线上两站均**尚未发布**。
- **同一内核与每日运行**：两端使用同一份计算内核（`strategy.py` 长历史策略 `long-window-v1`、`technical.py`、`day.py`）与同一份 canonical Worker。每日运行由 `chatgpt/calc/strategy.py` 准备并校验上证指数（`000001`，`2019-01-02` 起评）与科创50（`000688`，`2020-11-02` 起评）两条公开长历史日线（均需满足至少 80 根预热、250 根评估窗口、日期严格递增、OHLCV 合法且末日收盘价与当日快照一致），任一条件不满足直接抛出 `ValueError` 阻断，不得静默回退到近一年短窗选模式。
- **源数据哈希要求**：按交易日冻结的私有长历史缓存（`chatgpt/calc/work/strategy-history-YYYY-MM-DD.json`）在复跑读取时**必须**包含匹配当前交易日与 `long-window-v1` 的 `sha256` 字段，且两项指数序列的 SHA-256 哈希均须与数据内容一致；缺失 `sha256` 字段或任一项不匹配均直接抛出 `ValueError` 且不覆写已冻结缓存。策略输出同时在 `long_sample.sha256` 记录源数据哈希。
- **不可变存档**：历史快照只增不改（create-only），同一交易日写入不同内容返回 `409 immutable`。
- **安全边界**：公开仓库不含私有 seed 或凭据；Gemini 端默认禁止匿名读取私有种子（`/api/calculator.zip`）与匿名写入，真实两站部署与验收须经单独授权。

## 本地验证入口

- **长历史公开输入回归（无需私有 seed / 无需联网）**：
  ```bash
  python3 chatgpt/scripts/check-long-window.py --data-dir .local-test --asof 2026-12-25
  ```
- **Gemini 适配层 mock 单元测试（无需 GCP 凭据）**：
  ```bash
  cd gemini && npm test
  ```
- **ChatGPT 构建与报告回归（需本地授权私有 seed）**：见 [`chatgpt/README.md`](chatgpt/README.md)。
- **历史归档完整性校验（确认只读归档未被改动）**：
  ```bash
  bash verify.sh
  ```

## 历史归档与更新记录

- 2026-12-27：统一为 ChatGPT / Gemini 双端共享内核（同 commit），策略层固定为长历史窗口 `long-window-v1`（含数据 sha256 与缺数据阻断），新增可复现公开输入校验脚本 `chatgpt/scripts/check-long-window.py` 与 Gemini Cloud Run / GCS 适配层安全加固；旧 WorkBuddy / Claude 代码保留为只读归档，不再维护。详见 [`docs/20261227-双端统一与回测复核.md`](docs/20261227-双端统一与回测复核.md)。
- 2026-12-18b：WorkBuddy 版页面补 doctype 与手机 viewport（之前手机按 980px 桌面宽度渲染）；科创50 成分涨跌家数改用沪市节点同批行情，取不到时记为缺失、按中性计（之前午夜后重建会得到 0 家，风险分显示 NaN）；升级流程加「发布到线上实例并用外网地址验收」。
- 2026-12-18（分工调整，代码包不变）：停止每日存档。GitHub 只放标准（代码包、口径、部署说明），每天的数据与复盘留在两边平台；两版一致性改为每次发版时验收一次；WorkBuddy 每日任务去掉存档与推送，不再需要 GitHub 凭据。
- 2026-12-18a：仓位方案 A——账户分两份（上证 50% + 科创50 50%），固定持有的一份满额，择时的一份按右侧三层 0 / 半仓 / 满仓；去掉 30% 占位底仓与风险分封顶（风险分只报警）。按外部评审核对修正：右侧批次映射、估值涨跌拆解的调样链接、PE 调样口径断点标注（科创50 12-14 PE 61.5→33.5）、基差按行情日期、主线 1 周 / 1 月合并、日历补 12 月会议、回测扣交易成本。新增全 A 情绪温度、立场 5 日检验、一致预期存档、宏观象限、Claude 版 AI 盘面解读（不进 summary 与存档）。说明见 `docs/仓位方案A与修正-2026-12-18a.md`。
- 2026-12-18（部署调整，代码包不变）：WorkBuddy 每日存档改在独立克隆 `/workspace/archive-repo` 里做，不再在服务目录 stash / pull；代码升级前先备份 `workbuddy/data/` 并核对台账条数。GitHub 连接器须由仓库主人在 WorkBuddy App 里授权。
- 2026-12-17（部署调整，代码包不变）：两边运行时间改为 19:15 / 19:20；WorkBuddy 强制重建改为本机 127.0.0.1 调用（平台网关会去掉 X-Token）、重试间隔 30 分钟；新增 `.gitignore` 忽略服务运行时文件；网络清单加 `fundf10.eastmoney.com`。
- 2026-12-17c：对标评估后补短板（只作信息，不进仓位规则）——复盘页新增「资金与情绪」（上交所 ETF 估算净申赎、两融与融资买入占比、股指期货年化基差、全 A 成交额分位、行业成交集中度）、「盈利」（隐含盈利 = 收盘 ÷ 中证 PE，调样日链接处理；主题盈利 × 动量交叉；业绩预告）、「政策日历与汇率」（官方 / 规则 / 惯例分开列，离岸人民币）；决策页「今日三句话」；阶段复盘页「本周周报」（另存 `out/weekly.md`）。Claude 定时任务改为工作日 19:15。说明见 `docs/补短板-2026-12-17c.md`。
- 2026-12-17b：右侧三层——三选二进入右侧确认先上半仓；质量分 4 项（量能放大、站上 MA20 且上拐、DIF > 0、布林带宽扩张）≥ 2 项加满；连续 2 日收盘跌破 MA20 全部离场。决策页新增「确认质量分」与离场线，仓位面板改为「右侧计划」，台账新增 rside 实盘跟踪；回测与依据见 `docs/右侧三层-2026-12-17.md`。上证按回测仍为固定持有，科创50 按右侧三层择时。
- 2026-12-17a：新增「阶段复盘」标签——按 1 周 / 1 月 / 3 月 / 半年 / 1 年 / 全部统计立场判对率、80% 区间命中、主线前 5 是否跑赢全池等，只读台账，不改任何预测（设计见 `docs/superpowers/specs/2026-12-16-review-design.md`）。两边运行时间对齐 18:30，每日存档到 `archive/`。
- 2026-12-16：「指数策略看板」作废，WorkBuddy 只保留 A股决策台一个站点。同步到代码包 2026-12-16a（美国与欧元区宏观改为实时取数）；新增 `workbuddy/` 发布目录与部署说明；完成「反弹强度」检验，不改模型。
- 2026-12-10：首次导出（代码包 2026-12-09a）。
