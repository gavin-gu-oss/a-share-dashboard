# 存档（2026-12-18 起停止每日存档）

**分工调整**：GitHub 只放代码包、口径与部署说明（标准）。每天的数据、台账和复盘留在两边平台：Claude 版在 claude.ai 页面及其附带的台账文件里，WorkBuddy 版在它的服务里；定期复盘用页面上的「阶段复盘」（直接读台账）。两版一致性只在发新代码包时验收一次。

- 下面目录里已有的文件保留，不再每天新增。
- 每次发新代码包时，Claude 在 `claude/YYYY/MM-DD.json` 附带一份当天 summary（格式同下），供 WorkBuddy 升级验收比对。
- `workbuddy/`、`compare/` 不再写入。

以下为原每日存档的格式说明，保留备查。


两边每个交易日跑完后各写一份，永久保留，供周 / 月 / 季 / 半年 / 年复盘使用。

| 目录 | 谁写 | 何时 |
|---|---|---|
| `claude/YYYY/MM-DD.json` | Claude 每日定时任务 | 工作日 19:15 运行后 |
| `workbuddy/YYYY/MM-DD.json` | WorkBuddy 每日定时任务 | 工作日 19:20 运行后 |
| `workbuddy/ledger/YYYY-MM-DD.json` | WorkBuddy | 每周五，完整台账备份 |
| `compare/YYYY/MM-DD.json` | Claude 每日定时任务 | 两边同一天的存档都在时 |

## 每日文件格式（两边相同）

```json
{
  "date": "2026-12-16",
  "edition": "Claude 版 | Workbuddy 版",
  "codeVersion": "2026-12-16a",
  "generatedAt": "2026-12-16T18:41:00+08:00",
  "summary": ["2026-12-16 收盘：…", "今日立场：…", "…"],
  "warnings": ["自检里打 ✗ 的行，原样"],
  "counts": {"idx": 114, "theme": 40, "manual": 2, "stance": 36, "history": 19}
}
```

WorkBuddy 版直接用服务的 `/api/snapshots/{date}` 返回内容（多出的 rev、sha256 等字段保留）；Claude 版用 `out/run_report.json` 的 summary 和 `out/ledger.json` 的条数生成。

## 比对文件格式

```json
{"date": "2026-12-16", "same": true, "diff": [{"line": "主线 1 周 前 5", "claude": "…", "workbuddy": "…"}]}
```

比对时忽略「代码版本」一行；其余 summary 行逐字比较。

## 约定

- 提交人一律 `Gavin Gu <gavin-gu-oss@users.noreply.github.com>`；只追加，不改旧文件（同一天重跑时覆盖当天文件）。
- 推送被拒时 `git pull --rebase` 后重推，最多 3 次。
- 不写入任何 token、sharecode、站点地址。
