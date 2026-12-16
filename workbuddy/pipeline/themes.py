"""主线指数池 v3（2026-11 起）：按《主线指数池改造方案》，信号层用 44 个中证主题指数，ETF 只作执行标的和当日校验。
名单、大类、分组档位、全收益替换、执行 ETF 映射都在本地配置 theme_list.json（2026-11-05 由原监测站清单固化），日线直连中证指数官网，
这里只放两条方案里的固定规则：第一档合并后的「排名代表」，以及页面上的简称。"""
import json, subprocess, time
from concurrent.futures import ThreadPoolExecutor

UNIV = 'v3'
START = '2017-06-01'          # 取数起点：留出 R60 / R120 的暖机期；统计从上证日历起点（约 2018-07）开始
REP = {'半导体': 'H30184', '创新药': '931152'}   # 第一档（两两相关 ≥ 0.975）合并：每组只留一个排名代表
NO_DIV = {'399998': '煤炭为价格指数，不含分红'}  # 高分红方向里还没有全收益版本的
ALIAS = {'芯片产业': '芯片产业', '800银行全收益': '银行', '红利低波全收益': '红利低波', 'SSH黄金股票': '黄金股', '证券公司30': '证券', '存储芯片臻选': '存储芯片',
         '电网设备主题': '电网设备', '电力指数': '电力', '中证生科': '生物科技', '人工智能应用': 'AI 应用', 'CSSW白酒': '白酒', '中证信创': '信创'}


def short(name):
    if name in ALIAS: return ALIAS[name]
    for p in ('CSSW', 'CS', 'SSH', '中证'):
        if name.startswith(p) and len(name) > len(p) + 1: name = name[len(p):]
    for s in ('主题', '产业'):
        if name.endswith(s) and len(name) > len(s) + 1: name = name[:-len(s)]
    return name


def pool(tl):
    """把名单整理成：排名单元（kind=ETF，沿用模型里的叫法）+ 第一档同组成员（kind=MEMBER，只展示不排名）"""
    out = []
    for it in tl.get('items') or []:
        if it.get('status') != 'ok' or not it.get('code') or it['code'].startswith('LC_'): continue
        cl, tier = it.get('cluster') or '', int(it.get('tier') or 0)
        member = tier == 1 and REP.get(cl) not in (None, it['code'])
        e = it.get('etf') or {}
        out.append(dict(code=it['code'], name=short(it['name']), full=it['name'], grp=it.get('group') or '', cluster=cl, tier=tier, member=member,
                        rep=REP.get(cl) if member else None, tr=bool(it.get('total_return')), src_code=it.get('source_code') or it['code'],
                        publish=it.get('publish_date'), etf=dict(code=e.get('code'), name=e.get('name'), te=e.get('te_1y_pct')) if e.get('code') and e.get('usable') else None,
                        nodiv=NO_DIV.get(it['code'])))
    return out


def fetch(W, P):
    """全部主题指数的全历史日线（中证指数官网直连，websrc.theme_fetch 并发取、单个失败重试一次）。
    返回 {code: [[date, close, amount, backfill], ...]}（START 起）、失败列表、以及含 PE 的完整日线（PE 分位用）"""
    full, fail = W.theme_fetch([dict(code=p['code'], source_code=p['src_code'], publish_date=p['publish']) for p in P])
    rows = {c: [[x['date'], x['close'], x.get('amount_cny'), bool(x.get('backfill'))] for x in b if x['date'] >= START and x.get('close')] for c, b in full.items()}
    return rows, fail, full


def series(cal, rows):
    """按上证交易日历对齐：只保留日历上的日子（剔除黄金股的港股交易日）；日历上缺值的用前值填充并记告警"""
    m = {r[0]: r for r in rows}; c, a, bf, gaps = [], [], [], []
    last = None; first = rows[0][0] if rows else '9999'
    for d in cal:
        r = m.get(d)
        if r: last = r; c.append(r[1]); a.append(r[2]); bf.append(r[3])
        else:
            if last is not None and d > first: gaps.append(d)
            c.append(last[1] if last else None); a.append(None); bf.append(last[3] if last else False)
    extra = [r[0] for r in rows if r[0] >= cal[0] and r[0] not in set(cal)]
    return c, a, bf, gaps, extra

# 切换前后的外样本对比（2026-11-01 一次性计算，work/eval_v3.py），页面「这套排序靠不靠谱」里展示
SWITCH = {"etf": {"5": {"ex": 0.0007, "t": 0.3841, "win": 0.5311, "win_all": 0.4978, "days": 383, "indep": 153, "from": "2023-08-22", "K": 37}, "20": {"ex": 0.0017, "t": 0.2291, "win": 0.5266, "win_all": 0.4889, "days": 376, "indep": 37, "from": "2023-08-22", "K": 37}}, "idx_same": {"5": {"ex": 0.0008, "t": 0.3636, "win": 0.5123, "win_all": 0.5043, "days": 383, "indep": 153, "from": "2023-08-22", "K": 41}, "20": {"ex": 0.007, "t": 0.7074, "win": 0.5144, "win_all": 0.4929, "days": 376, "indep": 37, "from": "2023-08-22", "K": 41}}, "idx_all": {"5": {"ex": -0.0001, "t": -0.0618, "win": 0.4939, "win_all": 0.4977, "days": 848, "indep": 339, "from": "2019-10-28", "K": 41}, "20": {"ex": 0.0035, "t": 0.567, "win": 0.4986, "win_all": 0.4987, "days": 840, "indep": 84, "from": "2019-10-28", "K": 41}}, "note": "2026-11-01 切换前做的一次性对比，数字固定不再更新。同一区间里，1 周两版超额相当（t 都约 0.4），ETF 版前 5 上涨比例高出全池更多；1 个月指数版超额更高。两版 t 值都小于 1，差异在噪声范围内。按用户决定切换到指数版：数据为官方指数、历史更长，并覆盖光通信、PCB、存储芯片等新方向。"}
