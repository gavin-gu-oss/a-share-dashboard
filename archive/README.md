# 每日存档

两边每个交易日跑完后各写一份，永久保留，供周 / 月 / 季 / 半年 / 年复盘使用。

| 目录 | 谁写 | 何时 |
|---|---|---|
| `claude/YYYY/MM-DD.json` | Claude 每日定时任务 | 工作日 18:30 运行后 |
| `workbuddy/YYYY/MM-DD.json` | WorkBuddy 每日定时任务 | 工作日 18:35 运行后 |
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
