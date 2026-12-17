# A 股决策台-Gavin Gu

上证指数 + 科创50 的每日复盘与决策页（四个标签：今日决策、每日复盘、未来预测、阶段复盘）：阶段判断（下跌 / 超跌 / 止跌待确认 / 右侧确认 / 上升 / 震荡）+ 三项确认分批、区间预测与台账检验、44 个中证主题指数的主线排名、估值与外部环境。

当前版本：**代码包 2026-12-17c**，数据截至 **2026-12-17 收盘**。

## 仓库结构

| 路径 | 说明 |
|---|---|
| `index.html` | Claude 版页面（claude.ai artifact「A 股决策台 · Claude 版」的导出，署名已替换） |
| `data/ledger.json`、`data/history.json` | Claude 版台账与资金面存档（截至 2026-12-16） |
| `pipeline/bundle.json` | 每日任务代码包：全部源码打成一个 JSON（`files` 字段：路径 → 内容），`version` 字段为版本号 |
| `workbuddy/` | **WorkBuddy 版的发布目录**：服务壳 `app.py`（srv-1.2）+ 代码包原样还原的 `pipeline/` + 起点数据 `data/` |
| `docs/WorkBuddy任务提示词.md` | **给 WorkBuddy 的完整执行说明**（部署 + 每日定时任务 + 升级），不依赖对话上下文 |
| `docs/WorkBuddy部署.md` | WorkBuddy 部署、验收与每日运行说明 |
| `docs/右侧三层-2026-12-17.md` | 右侧交易规则（触发 → 质量分定仓位 → MA20 离场）与回测依据 |
| `docs/强度检验-2026-12-16.md` | 「弱势里的反弹强度能否提升准确度」的检验记录（结论：不改模型） |
| `archive/` | 两边的每日存档与比对结果（格式见 `archive/README.md`） |
| `manifest.json`、`verify.sh` | 文件清单与 sha256 校验 |

## 两个版本

| 版本 | 谁来跑 | 页面 |
|---|---|---|
| Claude 版 | Claude 的每日任务（工作日 19:15），结果发布到 claude.ai artifact | `index.html` 是它的导出 |
| Workbuddy 版 | WorkBuddy 平台上的 Python 服务（`workbuddy/app.py`），工作日 19:15 后自动或手动触发（与 Claude 版对齐） | A股决策台（WorkBuddy 平台，链接带访问口令，不公开） |

两版用同一份代码包，计算完全相同，只有标题与版本标注不同；台账各自累积。同一天的结论应逐行一致，不一致视为故障。

## 本地运行

```bash
cd workbuddy
pip install -r requirements.txt
PORT=8000 REBUILD_TOKEN=<任意字符串> python3 app.py        # 打开 http://localhost:8000
# 强制重建一次（约 4 分钟）：
curl -X POST -H "X-Token: <同上>" "http://localhost:8000/api/rebuild?force=1"
```

只跑计算、不起服务：在 `workbuddy/pipeline/` 下建 `work/`，放入 `ledger_prev.json`、`history_prev.json`，运行 `python3 pipeline.py`。退出码 0 = 成功（产出 `out/hk-dashboard.html` 等），3 = 无新收盘数据，1 = 失败。

## 更新记录

- 2026-12-18（部署调整，代码包不变）：WorkBuddy 每日存档改在独立克隆 `/workspace/archive-repo` 里做，不再在服务目录 stash / pull；代码升级前先备份 `workbuddy/data/` 并核对台账条数。GitHub 连接器须由仓库主人在 WorkBuddy App 里授权。
- 2026-12-17（部署调整，代码包不变）：两边运行时间改为 19:15 / 19:20；WorkBuddy 强制重建改为本机 127.0.0.1 调用（平台网关会去掉 X-Token）、重试间隔 30 分钟；新增 `.gitignore` 忽略服务运行时文件；网络清单加 `fundf10.eastmoney.com`。
- 2026-12-17c：对标评估后补短板（只作信息，不进仓位规则）——复盘页新增「资金与情绪」（上交所 ETF 估算净申赎、两融与融资买入占比、股指期货年化基差、全 A 成交额分位、行业成交集中度）、「盈利」（隐含盈利 = 收盘 ÷ 中证 PE，调样日链接处理；主题盈利 × 动量交叉；业绩预告）、「政策日历与汇率」（官方 / 规则 / 惯例分开列，离岸人民币）；决策页「今日三句话」；阶段复盘页「本周周报」（另存 `out/weekly.md`）。Claude 定时任务改为工作日 19:15。说明见 `docs/补短板-2026-12-17c.md`。
- 2026-12-17b：右侧三层——三选二进入右侧确认先上半仓；质量分 4 项（量能放大、站上 MA20 且上拐、DIF > 0、布林带宽扩张）≥ 2 项加满；连续 2 日收盘跌破 MA20 全部离场。决策页新增「确认质量分」与离场线，仓位面板改为「右侧计划」，台账新增 rside 实盘跟踪；回测与依据见 `docs/右侧三层-2026-12-17.md`。上证按回测仍为固定持有，科创50 按右侧三层择时。
- 2026-12-17a：新增「阶段复盘」标签——按 1 周 / 1 月 / 3 月 / 半年 / 1 年 / 全部统计立场判对率、80% 区间命中、主线前 5 是否跑赢全池等，只读台账，不改任何预测（设计见 `docs/superpowers/specs/2026-12-16-review-design.md`）。两边运行时间对齐 18:30，每日存档到 `archive/`。

- 2026-12-16：「指数策略看板」作废，WorkBuddy 只保留 A股决策台一个站点。同步到代码包 2026-12-16a（美国与欧元区宏观改为实时取数）；新增 `workbuddy/` 发布目录与部署说明；完成「反弹强度」检验，不改模型。
- 2026-12-10：首次导出（代码包 2026-12-09a）。
