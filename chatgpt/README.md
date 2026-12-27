# A 股决策台 · ChatGPT / Gemini 统一内核（`chatgpt/`）

当前为 **ChatGPT / Gemini 双端统一候选代码**（UI `r7`，模型 `v2-C`，策略版本 `long-window-v1`），规划两端同 commit 发布；**真实线上两站目前尚未发布**（待单独授权与验收后部署）。此目录独立于仓库根目录的 Claude 只读归档和 `workbuddy/`。正式看板网页会按可见区域在桌面与手机布局间切换。

| 目录 | 内容 |
| --- | --- |
| `ui/` | 今日决策、每日复盘、未来预测、阶段复盘，含图表和内嵌窗口适配 |
| `calc/` | 上证指数与科创50、44 条主题行情和 41 项排名、长历史策略 `strategy.py`（`long-window-v1`）、近一年技术指标、5 日及 20 日预测 |
| `server.mjs` | 页面和存档接口，存储绑定名为 BUCKET（同时供 `gemini/` 适配层复用） |
| `make.py` | 组合界面、计算包和本地初始化数据，生成 Worker |
| `scripts/` | 构建、产物校验、长历史离线校验（`check-long-window.py`）、布局与复盘回归测试 |

## 本地验证

需要 Python 3.12、Node.js 22 或更高版本。计算行情另需 NumPy 和 curl。

- **长历史策略与失败保护离线校验（无需私有 seed / 无需联网）**：

```sh
python3 scripts/check-long-window.py --data-dir ../.local-test --asof 2026-12-25
```

- **完整构建与报告回归（需有权限的维护者从私有站点导出初始数据）**：仓库只维护源码，首次构建需按以下步骤准备本地数据：

1. 从站内 `/api/calculator.zip` 取出 `basis.json` 与 `market_seed.json`，从 `/api/day?date=2026-12-18` 获取初始化快照并保存为 `latest.json`。三份文件均放入本目录的 `calc/`，无需覆盖仓库中的脚本。
2. 进入本目录执行以下命令。

```sh
python3 make.py
node scripts/check-report.mjs
```

使用授权导出的初始化快照时，测试会验证双指数、主题覆盖、收盘价、到期结算、交易费用、手机窗口和嵌入式裁切。仅运行界面测试和构建无需在线取数。

如需打包，在本地恢复项目自己的 `.openai/hosting.json`，再执行 `npm run build` 和 `npm run validate`。部署时保留站点身份验证和存储绑定。生成的 Worker 和网页包含数据，勿提交到公开仓库。

## 运行约定

- 正式数据由各平台独立维护。定时任务、每日台账、存储内容、站点标识和访问凭据均不随本目录发布；当前候选代码尚未发布到真实线上两站。
- 取数脚本 `python3 calc/market.py YYYY-MM-DD` 接收交易日。完整日更还需独立采集市场宽度、资金、情绪、估值等输入并准备增量记录，再由 `calc/day.py`（调用 `calc/technical.py` 与 `calc/strategy.py`）计算。
- **新策略每日运行与源数据哈希要求**：`calc/strategy.py`（`long-window-v1`）在每个交易日通过 `prepare` / `assess` 校验上证指数（`000001`，`2019-01-02` 起评）与科创50（`000688`，`2020-11-02` 起评）两条公开长历史日线（至少 80 根预热、250 根评估窗口、日期严格递增、OHLCV 合法且末日收盘价与当日快照一致），并在 `long_sample.sha256` 记录源数据 SHA-256。长历史缺失或异常时直接抛出 `ValueError` 阻断发布，不得静默回退到近一年短窗选模式。
- **冻结缓存哈希校验**：每日私有缓存 `calc/work/strategy-history-YYYY-MM-DD.json` 首次拉取后落盘冻结（不入 Git）。复跑读取已存在缓存时，必须同时匹配 `version`（`long-window-v1`）、`asof` 以及包含 `000001` 与 `000688` 两项的 `sha256` 字段且与序列实际 SHA-256 一致；缺 `sha256` 或任一项不匹配均直接抛出 `ValueError`，且绝不隐式覆写原缓存。
- 12 月 18 日的初始化记录不计入正式成绩。正式信号按下一交易日收盘模拟执行，模拟组合与等权基准均按单边 0.1% 计费。
