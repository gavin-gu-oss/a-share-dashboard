# 阶段复盘（综合成绩单）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 代码包 2026-12-17a：页面新增「阶段复盘」标签，按 1 周 / 1 月 / 3 月 / 半年 / 1 年 / 全部统计台账成绩，不影响任何预测。

**Architecture:** pipeline 新增纯函数模块 `review.py`，从台账与日线算出 `FC['scorecard']`；前端新增 `web/scorecard.js` 渲染第 4 个标签；`pipeline.py` 接入并在 run_report 增加一行。

**Tech Stack:** Python 3 + numpy（现有），原生 JS（现有页面框架）。

**Spec:** `docs/superpowers/specs/2026-12-16-review-design.md`

## Global Constraints
- 预测、立场、阶段、仓位的计算一行不动；只读台账。
- 样本少于 5 条：显示「样本不足」，比例给 None。
- 立场只计当日生成的条目（`src != '按新规则回算'`），回算单列计数。
- 代码版本 `2026-12-17a`（VERSION、bundle.json 的 version、README 更新记录）。
- 公开仓库里的文件署名用 Gavin Gu；artifact 里的代码包保持原署名。

## Review Focus
- 台账某类为空（如人工研判全部过期、主线无已结算）→ 该块显示「样本不足」，页面不报错。
- 日线不足以覆盖「全部」周期起点 → 背景涨跌幅取可得的最早收盘，并标注起始日。
- `q50 == close0`（无方向）→ 该条不计入方向命中。
- 浏览器禁用本地存储 → 周期切换照常工作，只是不记住选择。
- 台账日期跨年 → 周期按日历天数比较 ISO 日期字符串，跨年正常。

---

### Task 1: `review.py` 统计模块

**Files:**
- Create: `review.py`
- Test: `tests/test_review.py`

**Interfaces:**
- Produces: `build(L: dict, asof: str, closes: dict[str, list[tuple[str, float]]]) -> dict`
  返回 `{asof, periods: [{key, label, start, stance, idx, theme, manual, market}]}`；
  `stance = {n, ok, bad, neu, rate, recalc}`；`idx = {'5': {n, hit80, dir}, '20': {...}}`；
  `theme = {'5': {n, top, all, beat}, '20': {...}}`；`manual = {n, hit}`；`market = {'000001': {ret, from}, '000688': {...}}`。
- Produces: `summary_line(sc: dict, key: str = '1m') -> str`

- [ ] Step 1: 测试 `test_periods_and_min_sample`：构造 6 条已结算立场（4 对 2 错，其中 1 条回算）与 3 条区间预测；断言 `'1w','1m','3m','6m','1y','all'` 六个周期齐全，立场 `ok=3, bad=2, recalc=1, rate=0.6`，区间 `n=3` 时 `hit80 is None`。
- [ ] Step 2: 测试 `test_empty_ledger` 与 `test_no_direction`（q50 == close0 不计方向）。
- [ ] Step 3: 运行 `python3 -m pytest tests/test_review.py -q`，预期失败（模块不存在）。
- [ ] Step 4: 实现 `build` / `summary_line`。
- [ ] Step 5: 测试通过；提交。

### Task 2: 接入 pipeline 与页面

**Files:**
- Modify: `pipeline.py`（`main` 中 `ledger_update` 之后：`FC['scorecard'] = review.build(L, snap['date'], closes)`，closes 取 `T['idx'][c]['kd']` 的日期与收盘；summary 在「立场复盘」行后追加 `review.summary_line`；`build_page` 注入 `/*SCORECARD*/`）
- Create: `web/scorecard.js`（`window.renderScorecard()` 渲染 `#view-scorecard`）
- Modify: `web/template.html`（第 4 个标签 `tab-scorecard`、`view-scorecard`、脚本占位）、`web/app.js`（`show` 的视图列表、标题、hash 路由）
- Modify: `VERSION`、`README.md`

- [ ] Step 1: 离线跑 `python3 pipeline.py --offline`，预期退出码 0，页面含 `id="view-scorecard"`，run_report 有「复盘（近 1 月）」行。
- [ ] Step 2: 用无头浏览器打开页面，点「阶段复盘」与周期按钮，截图检查无脚本错误。
- [ ] Step 3: 联网实跑一次（Claude 版、Workbuddy 版各一次），比对 summary 除版本行外逐行一致。
- [ ] Step 4: 打包 bundle（version 2026-12-17a），发布 artifact；仓库同步 `pipeline/bundle.json`、`workbuddy/pipeline/`、`index.html`（署名替换），更新 manifest，推 main。
