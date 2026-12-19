"""阶段复盘（综合成绩单，2026-12-17a）：只读台账与日线，按 1 周 / 1 月 / 3 月 / 半年 / 1 年 / 全部统计「准不准」。
不修改任何预测、立场或仓位；样本少于 MIN_N 条时比例给 None（页面显示「样本不足」）。
口径：立场按立场日期、其余按到期日落在周期内统计；立场只计当日生成的条目，回算单列。"""
import datetime as dt

MIN_N = 5
PERIODS = [('1w', '近 1 周', 7), ('1m', '近 1 月', 30), ('3m', '近 3 月', 91), ('6m', '近半年', 182), ('1y', '近 1 年', 365), ('all', '全部', None)]
RECALC = '按新规则回算'

def _ratio(k, n): return None if n < MIN_N else k / n
def _mean(xs): return sum(xs) / len(xs) if xs else None

def _stance(L, start):
    rows = [e for e in L.get('stance', []) if e.get('status') == '已结算' and e.get('date', '') >= start]
    live = [e for e in rows if e.get('src') == '当日生成']
    ok = sum(e.get('verdict') == '对' for e in live); bad = sum(e.get('verdict') == '错' for e in live)
    return dict(n=len(live), ok=ok, bad=bad, neu=len(live) - ok - bad, rate=_ratio(ok, ok + bad), recalc=len(rows) - len(live))

def model_rows(L, version=None):
    return [e for e in L.get('idx', []) if e.get('status') == '已结算' and e.get('kind','模型') == '模型'
            and (version is None or e.get('ver','v1') == version)]


def _idx(L, start, version=None):
    out = {}
    for H in (5, 20):
        rows = [e for e in model_rows(L, version) if e.get('H') == H and e.get('due', '') >= start]
        d = [e for e in rows if e.get('q50') is not None and e.get('close0') and e['q50'] != e['close0']]
        d = [e for e in d if e['close'] != e['close0']]
        dhit = sum((e['q50'] > e['close0']) == (e['close'] > e['close0']) for e in d)
        k = sum(bool(e.get('hit80')) for e in rows)
        out[str(H)] = dict(n=len(rows), k=k, hit80=_ratio(k, len(rows)), dir=_ratio(dhit, len(d)))
    return out

def _theme(L, start):
    out = {}
    for H in (5, 20):
        rows = [e for e in L.get('theme', []) if e.get('status') == '已结算' and e.get('H') == H and e.get('due', '') >= start
                and e.get('top_ret') is not None and e.get('all_ret') is not None]
        n = len(rows)
        out[str(H)] = dict(n=n, top=_mean([e['top_ret'] for e in rows]) if n >= MIN_N else None, all=_mean([e['all_ret'] for e in rows]) if n >= MIN_N else None,
                           beat=_ratio(sum(e['top_ret'] > e['all_ret'] for e in rows), n))
    return out

def _manual(L, start):
    rows = [e for e in L.get('manual', []) if e.get('status') == '已结算' and e.get('due', '') >= start]
    return dict(n=len(rows), hit=sum(bool(e.get('top_hit')) for e in rows))

def _market(closes, start, asof):
    out = {}
    for code, rows in closes.items():
        rows = [r for r in rows if r[0] <= asof]
        if not rows: continue
        base = [r for r in rows if r[0] <= start]
        b = base[-1] if base else rows[0]
        out[code] = {'ret': rows[-1][1] / b[1] - 1, 'from': b[0]}
    return out

def ledger_start(L, asof):
    ds = [e.get('date') for k in ('stance', 'idx', 'theme', 'manual') for e in L.get(k, []) if e.get('date')]
    return min(ds) if ds else asof

def build(L, asof, closes, version=None):
    a = dt.date.fromisoformat(asof); first = ledger_start(L, asof); periods = []
    for key, label, days in PERIODS:
        start = (a - dt.timedelta(days=days)).isoformat() if days else first
        periods.append(dict(key=key, label=label, start=start, stance=_stance(L, start), idx=_idx(L, start, version), theme=_theme(L, start),
                            manual=_manual(L, start), market=_market(closes, start, asof)))
    return dict(asof=asof, min_n=MIN_N, since=first, periods=periods)

def _pct(x): return '样本不足' if x is None else f'{x:.0%}'

def summary_line(sc, key='1m'):
    p = next(x for x in sc['periods'] if x['key'] == key); s = p['stance']; i5, i20 = p['idx']['5'], p['idx']['20']; t5 = p['theme']['5']
    n80 = i5['n'] + i20['n']
    hit = _ratio(i5['k'] + i20['k'], n80)
    return (f"复盘（{p['label']}）：立场 对 {s['ok']} · 错 {s['bad']} · 中性 {s['neu']}，判对率 {_pct(s['rate'])}；"
            f"80% 区间命中 {_pct(hit)}（{n80} 条）；主线 1 周前 5 跑赢全池 {_pct(t5['beat'])}（{t5['n']} 期）")
